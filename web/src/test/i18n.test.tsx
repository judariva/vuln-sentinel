import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { afterEach, describe, expect, it, vi } from "vitest";
import { App } from "@/App";
import { fmtDay, fmtNum, getLang, langOf, ready, register, setLang, t, tk, tp } from "@/i18n";
import "@/i18n/alerts";
import { rich } from "@/i18n/rich";
import { altPath, collidesWithApi, PATHS, PATHS_EN, pathsFor, titleFor } from "@/routes";
import { DAY, fakeFetch, HEADER_SOURCES_URL, LATEST, RECORD } from "./data";

/**
 * Textos por idioma (VS-I18N-1): los dos idiomas tienen las mismas claves, variables y marcas; cada
 * módulo que usa claves de un espacio de nombres lo importa; y las pantallas salen en inglés bajo
 * `/en/`.
 */

type Table = Record<string, string>;
/** `x.es.ts` y `x.en.ts` de cada pantalla. */
const mods = import.meta.glob<Table>("../i18n/*.{es,en}.ts", { import: "default", eager: true });
/** `es.ts` y `en.ts`: lo común y la portada. */
const base = import.meta.glob<Table>(["../i18n/es.ts", "../i18n/en.ts"], { import: "default", eager: true });

/** Espacios de nombres: `common` (es.ts/en.ts) y uno por `x.es.ts`. */
function namespaces(): Record<string, { es: Table; en: Table }> {
  const out: Record<string, { es: Table; en: Table }> = {
    common: { es: base["../i18n/es.ts"], en: base["../i18n/en.ts"] },
  };
  for (const [file, table] of Object.entries(mods)) {
    const m = /\/(\w+)\.(es|en)\.ts$/.exec(file);
    if (!m) continue;
    out[m[1]] ??= { es: {}, en: {} };
    out[m[1]][m[2] as "es" | "en"] = table;
  }
  return out;
}

const NS = namespaces();
const vars = (s: string) => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();
const tags = (s: string) => [...s.matchAll(/<(\w+)\/?>/g)].map((m) => m[1]).sort();

afterEach(async () => {
  await setLang("es");
  vi.unstubAllGlobals();
});

describe("diccionarios", () => {
  it("hay un espacio de nombres común y varios de pantalla", () => {
    expect(Object.keys(NS)).toEqual(expect.arrayContaining(["common", "shared", "today", "alerts", "live", "trends", "transparency", "howto", "sources"]));
  });

  it.each(Object.keys(NS))("«%s»: el inglés tiene exactamente las claves del español", (ns) => {
    const { es, en } = NS[ns];
    expect(Object.keys(es).length).toBeGreaterThan(0);
    expect(Object.keys(en).sort()).toEqual(Object.keys(es).sort());
  });

  it.each(Object.keys(NS))("«%s»: cada clave tiene las mismas variables y marcas en los dos idiomas", (ns) => {
    const { es, en } = NS[ns];
    for (const k of Object.keys(es)) {
      expect({ k, vars: vars(en[k] ?? "") }).toEqual({ k, vars: vars(es[k]) });
      expect({ k, tags: tags(en[k] ?? "") }).toEqual({ k, tags: tags(es[k]) });
    }
  });

  it("ninguna clave está en dos espacios de nombres", () => {
    const seen = new Map<string, string>();
    for (const [ns, { es }] of Object.entries(NS)) {
      for (const k of Object.keys(es)) {
        expect({ k, en: seen.get(k) }).toEqual({ k, en: undefined });
        seen.set(k, ns);
      }
    }
  });

  it("ningún texto en inglés se ha quedado vacío ni igual a su clave", () => {
    for (const { en } of Object.values(NS)) for (const [k, v] of Object.entries(en)) expect({ k, ok: v.trim() !== "" && v !== k }).toEqual({ k, ok: true });
  });

  it("una clave que falta en un idioma hace fallar la prueba (no sale la clave en pantalla)", () => {
    expect(() => t("no.existe" as never)).toThrow(/falta la clave/);
  });
});

describe("cada módulo importa el espacio de nombres de sus claves", () => {
  const owner = new Map<string, string>();
  for (const [ns, { es }] of Object.entries(NS)) for (const k of Object.keys(es)) owner.set(k, ns);
  const sources = import.meta.glob<string>(["../**/*.ts", "../**/*.tsx", "!../test/**", "!../i18n/**"], { query: "?raw", import: "default", eager: true });

  it.each(Object.keys(sources))("%s", (file) => {
    const src = sources[file];
    const used = new Set<string>();
    for (const m of src.matchAll(/["`]([a-zA-Z]+(?:\.[\w]+)+)["`]/g)) {
      const k = m[1];
      const ns = owner.get(k) ?? owner.get(`${k}.one`);
      if (ns && ns !== "common") used.add(ns);
    }
    for (const ns of used) expect({ file, imports: src.includes(`import "@/i18n/${ns}";`) }).toEqual({ file, imports: true });
  });
});

describe("formatos y plurales por idioma", () => {
  it("español: 1.234 no agrupa (es-ES), 12.345 sí; fecha dd-mm-aaaa", () => {
    expect(fmtNum(1234)).toBe("1234");
    expect(fmtNum(12345)).toBe("12.345");
    expect(fmtDay("2026-11-29")).toBe("29-11-2026");
    expect(tp("alerts.count", 1)).toBe("1 alerta vigente.");
    expect(tp("alerts.count", 2)).toBe("2 alertas vigentes.");
  });

  it("inglés: 1,234; fecha aaaa-mm-dd; plural con Intl.PluralRules", async () => {
    await setLang("en");
    expect(getLang()).toBe("en");
    expect(fmtNum(1234)).toBe("1,234");
    expect(fmtDay("2026-11-29")).toBe("2026-11-29");
    expect(tp("alerts.count", 1)).toBe("1 current alert.");
    expect(tp("alerts.count", 1234)).toBe("1,234 current alerts.");
    expect(t("nav.today")).toBe("Today");
  });

  it("dos espacios registrados seguidos en inglés: ready() espera a los dos (el segundo no se queda en español)", async () => {
    await setLang("en");
    register("zz1", { "zz1.k": "uno" }, async () => ({ default: { "zz1.k": "one" } }));
    register("zz2", { "zz2.k": "dos" }, async () => ({ default: { "zz2.k": "two" } }));
    await ready();
    expect([tk("zz1.k"), tk("zz2.k")]).toEqual(["one", "two"]);
  });

  it("las marcas se separan antes de rellenar: un dato con <b> sale como texto", () => {
    const { container } = render(<p>{rich("Hola <b>{x}</b>", {}, { x: "<b>no</b>" })}</p>);
    expect(container.querySelectorAll("b")).toHaveLength(1);
    expect(container.textContent).toBe("Hola <b>no</b>");
  });
});

describe("rutas por idioma", () => {
  it("el idioma sale del prefijo /en", () => {
    expect(langOf("/en")).toBe("en");
    expect(langOf("/en/today")).toBe("en");
    expect(langOf("/en-vivo")).toBe("es");
    expect(langOf("/hoy")).toBe("es");
  });

  it.each(Object.entries(PATHS_EN))("en: %s (%s) no invade ningún prefijo de la API", (_k, p) => {
    expect(collidesWithApi(p)).toBe(false);
  });

  it("los slugs en inglés son los del brief", () => {
    expect(pathsFor("en")).toMatchObject({
      home: "/en",
      today: "/en/today",
      alerts: "/en/alerts",
      live: "/en/live",
      trends: "/en/trends",
      transparency: "/en/transparency",
      howto: "/en/how-it-works",
      docs: "/en/docs",
    });
  });

  it("la misma pantalla en el otro idioma, también la ficha", () => {
    expect(altPath("/hoy", "en")).toBe("/en/today");
    expect(altPath("/en/today", "es")).toBe("/hoy");
    expect(altPath("/alertas/VS-CVE-2099-1001", "en")).toBe("/en/alerts/VS-CVE-2099-1001");
    expect(altPath("/en/how-it-works", "es")).toBe(PATHS.howto);
    expect(altPath("/metricas", "en")).toBe("/en/transparency");
    expect(altPath("/no-existe", "en")).toBe("/en");
  });

  it("título de pestaña en inglés", async () => {
    await setLang("en");
    expect(titleFor("/en/today", "vs")).toBe("Today · vs");
    expect(titleFor("/en", "vs")).toBe("Prioritize exploited vulnerabilities | vs");
    expect(titleFor("/en/nope", "vs")).toBe("Page not found · vs");
  });
});

describe("pantallas en inglés", () => {
  function renderAt(path: string) {
    return render(
      <MemoryRouter initialEntries={[path]}>
        <App />
      </MemoryRouter>,
    );
  }

  it("/en/alerts: textos, plural, fecha y selector de idioma", async () => {
    vi.stubGlobal("fetch", fakeFetch({ "/v1/feed/alerts/latest.json": LATEST, [HEADER_SOURCES_URL]: { generated_at: `${DAY}T18:00:00Z`, modified: `${DAY}T18:00:00Z`, entries: [] } }));
    renderAt("/en/alerts");
    expect(await screen.findByRole("heading", { level: 1, name: "Alerts" })).toBeInTheDocument();
    expect(await screen.findByTestId("alerts-count")).toHaveTextContent(/current alerts?\./);
    expect(screen.getByRole("link", { name: "Leer esta página en español" })).toHaveAttribute("href", "/alertas");
    expect(document.documentElement.lang).toBe("en");
    const alt = [...document.head.querySelectorAll('link[rel="alternate"]')].map((l) => `${l.getAttribute("hreflang")} ${new URL(l.getAttribute("href") ?? "").pathname}`);
    expect(alt).toEqual(["es /alertas", "en /en/alerts", "x-default /alertas"]);
  });

  it("/en/alerts/{id}: la ficha en inglés", async () => {
    vi.stubGlobal("fetch", fakeFetch({ [`/v1/vulns/${RECORD.id}.json`]: RECORD }));
    renderAt(`/en/alerts/${RECORD.id}`);
    expect(await screen.findByRole("heading", { level: 2, name: "What to do" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { level: 2, name: "Timeline" })).toBeInTheDocument();
  });

  it("/en/today con datos de ejemplo", async () => {
    vi.stubGlobal("fetch", fakeFetch({}));
    renderAt("/en/today?ejemplo");
    expect(await screen.findByRole("heading", { level: 1, name: "Today" })).toBeInTheDocument();
    expect(screen.getByText("Alerts new or changed today, out of the CVEs reviewed")).toBeInTheDocument();
    expect(screen.getByRole("navigation", { name: "Main" })).toHaveTextContent(
      "ProductHow it worksLiveTransparencyExecutive dashboardTodayAlertsTrendsFor technical teamsDocumentation",
    );
  });

  it("volver al español desde el inglés: /hoy en español", async () => {
    vi.stubGlobal("fetch", fakeFetch({}));
    renderAt("/hoy?ejemplo");
    expect(await screen.findByRole("heading", { level: 1, name: "Hoy" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Read this page in English" })).toHaveAttribute("href", "/en/today?ejemplo");
    expect(document.documentElement.lang).toBe("es");
  });
});
