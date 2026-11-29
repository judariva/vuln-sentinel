import { afterEach, describe, expect, it, vi } from "vitest";
import { resetSceneTier, scenesAllowed } from "@/home/useScenes";
import {
  liteScene,
  sceneForced,
  shouldLoadScene,
  SOFTWARE_RENDERER,
  webglTier,
} from "@/lib/capabilities";

/**
 * T8d: con WebGL por software (sin GPU) las escenas three no se cargan; solo con GPU o si se fuerza
 * con el parámetro de prueba. Desde VS-FRONT-5 (tramo 3) lo aplican las escenas de la portada y las
 * miniaturas de los equipos (`home/useScenes.ts`); el embudo R3F de Hoy ya no existe.
 */

const DEBUG_RENDERER = 0x9246;

/** Contexto WebGL falso: nombre de renderizador y si sale con `failIfMajorPerformanceCaveat`. */
function fakeGL(renderer: string, lost: { n: number }) {
  return {
    RENDERER: 0x1f01,
    getExtension: (name: string) =>
      name === "WEBGL_debug_renderer_info"
        ? { UNMASKED_RENDERER_WEBGL: DEBUG_RENDERER }
        : name === "WEBGL_lose_context"
          ? { loseContext: () => (lost.n += 1) }
          : null,
    getParameter: (p: number) => (p === DEBUG_RENDERER ? renderer : "WebKit WebGL"),
  };
}

function fakeDoc(opts: { renderer?: string; caveat?: boolean; none?: boolean }) {
  const lost = { n: 0 };
  const doc = {
    createElement: () => ({
      getContext: (_type: string, attrs?: WebGLContextAttributes) => {
        if (opts.none) return null;
        if (opts.caveat && attrs?.failIfMajorPerformanceCaveat) return null;
        return fakeGL(opts.renderer ?? "ANGLE (NVIDIA GeForce)", lost);
      },
    }),
  } as unknown as Document;
  return { doc, lost };
}

describe("nivel de WebGL", () => {
  it("con GPU es hardware y se suelta el contexto de prueba", () => {
    const { doc, lost } = fakeDoc({ renderer: "ANGLE (Intel, Intel(R) UHD Graphics 620, D3D11)" });
    expect(webglTier(doc)).toBe("hardware");
    expect(lost.n).toBe(1);
  });

  it.each([
    "ANGLE (Google, Vulkan 1.3.0 (SwiftShader Device (Subzero) (0x0000C0DE)), SwiftShader driver)",
    "Google SwiftShader",
    "llvmpipe (LLVM 15.0.7, 256 bits)",
    "Mesa softpipe",
    "Microsoft Basic Render Driver",
    "Software Rasterizer",
  ])("por software: %s", (renderer) => {
    expect(SOFTWARE_RENDERER.test(renderer)).toBe(true);
    expect(webglTier(fakeDoc({ renderer }).doc)).toBe("software");
  });

  it("si solo sale sin `failIfMajorPerformanceCaveat`, es software", () => {
    const { doc, lost } = fakeDoc({ caveat: true });
    expect(webglTier(doc)).toBe("software");
    expect(lost.n).toBe(1);
  });

  it("sin contexto o sin documento, none", () => {
    expect(webglTier(fakeDoc({ none: true }).doc)).toBe("none");
    expect(webglTier(undefined)).toBe("none");
  });

  it("la escena se carga con GPU; con software, solo forzada; sin WebGL, nunca", () => {
    expect(shouldLoadScene("hardware", false)).toBe(true);
    expect(shouldLoadScene("software", false)).toBe(false);
    expect(shouldLoadScene("software", true)).toBe(true);
    expect(shouldLoadScene("none", true)).toBe(false);
  });

  it("el parámetro de prueba es exacto", () => {
    expect(sceneForced({ search: "?escena=forzar" })).toBe(true);
    expect(sceneForced({ search: "?x=1&escena=forzar" })).toBe(true);
    expect(sceneForced({ search: "?escena=1" })).toBe(false);
    expect(sceneForced({ search: "" })).toBe(false);
    expect(sceneForced(undefined)).toBe(false);
  });
});

describe("escena ligera", () => {
  it("pantalla pequeña o ≤ 4 núcleos", () => {
    expect(liteScene({ innerWidth: 390, navigator: { hardwareConcurrency: 8 } })).toBe(true);
    expect(liteScene({ innerWidth: 1280, navigator: { hardwareConcurrency: 4 } })).toBe(true);
    expect(liteScene({ innerWidth: 1280, navigator: { hardwareConcurrency: 8 } })).toBe(false);
    expect(liteScene({ innerWidth: 1280, navigator: {} })).toBe(false);
  });

});

describe("escenas three de la portada según el WebGL (VS-FRONT-5)", () => {
  afterEach(() => {
    vi.restoreAllMocks();
    resetSceneTier();
    window.history.replaceState({}, "", "/");
  });

  function stubCanvas(renderer: string) {
    const lost = { n: 0 };
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockImplementation(
      // jsdom no tiene WebGL: se le da uno falso con el renderizador que toque.
      ((type: string) => (type.startsWith("webgl") ? fakeGL(renderer, lost) : null)) as never,
    );
  }

  it("con SwiftShader no se cargan (ni las miniaturas)", () => {
    stubCanvas("ANGLE (Google, Vulkan 1.3.0 (SwiftShader Device (Subzero)), SwiftShader driver)");
    expect(scenesAllowed()).toBe(false);
  });

  it("con SwiftShader y `?escena=forzar`, sí (solo para medir y capturar)", () => {
    stubCanvas("Google SwiftShader");
    window.history.replaceState({}, "", "/?escena=forzar");
    expect(scenesAllowed()).toBe(true);
  });

  it("con GPU, sí; sin WebGL, nunca", () => {
    stubCanvas("ANGLE (NVIDIA, NVIDIA GeForce RTX 3060, D3D11)");
    expect(scenesAllowed()).toBe(true);
    resetSceneTier();
    vi.restoreAllMocks();
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockImplementation((() => null) as never);
    window.history.replaceState({}, "", "/?escena=forzar");
    expect(scenesAllowed()).toBe(false);
  });
});
