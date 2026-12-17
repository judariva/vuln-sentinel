import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes } from "react-router";
import { describe, expect, it, vi } from "vitest";
import { App } from "@/App";
import { AlertDetailView } from "@/pages/AlertDetail";
import { MetricsView, PeriodCards } from "@/pages/Metrics";
import { CHANGES, LATEST, METRICS, RECORD, fakeFetch } from "./data";

function renderAt(path: string) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route path="*" element={<App />} />
      </Routes>
    </MemoryRouter>,
  );
}

const ROUTES = {
  "/v1/feed/alerts/changes": CHANGES,
  "/v1/feed/alerts/latest.json": LATEST,
  "/v1/vulns/VS-CVE-2099-1001.json": RECORD,
  "/v1/metrics/daily.json": METRICS,
};

describe("Hoy", () => {
  it("agrupa las alertas del día por nivel actual y lista los cambios", async () => {
    const calls: string[] = [];
    vi.stubGlobal("fetch", vi.fn(fakeFetch(ROUTES, calls)));
    renderAt("/hoy");
    // Sin documento del día (el fake responde 404), las alertas salen del feed de alertas.
    const a = await screen.findByTestId("level-A");
    expect(within(a).getByRole("link", { name: /ficha de VS-CVE-2099-1001/ })).toBeInTheDocument();
    expect(within(screen.getByTestId("level-B")).getByText("Ninguna hoy.")).toBeInTheDocument();
    const c = screen.getByTestId("level-C");
    expect(within(c).getByRole("link", { name: /ficha de VS-CVE-2099-1004/ })).toBeInTheDocument();
    // Cabecera de grupo: la letra en su insignia y el plazo, sin repetir el nombre del nivel.
    expect(document.getElementById("hoy-nivel-A")).toHaveTextContent(/^AActúa hoy · 1 alerta$/);
    expect(document.getElementById("hoy-nivel-B")).toHaveTextContent(/^BActúa esta semana · 0 alertas$/);
    expect(document.getElementById("hoy-nivel-C")).toHaveTextContent(/^CPlanifica la actualización · 1 alerta$/);
    // Bloque L: antetítulo `today.blocks.title`, de CVE.
    expect(screen.getByText("CVE por tipo de equipo")).toHaveClass("vs-eyebrow");
    expect(screen.queryByText("Dónde cae el trabajo")).not.toBeInTheDocument();
    // La alerta de ayer no sale en Hoy.
    expect(screen.queryByText("VS-CVE-2099-0001")).not.toBeInTheDocument();
    // Solo GET a rutas públicas de la API.
    expect(calls.every((u) => u.startsWith("/v1/"))).toBe(true);
  });

  it("si la API falla lo dice y no muestra «sin novedades» (fail-closed)", async () => {
    vi.stubGlobal("fetch", vi.fn(fakeFetch({})));
    renderAt("/hoy");
    expect(await screen.findByRole("alert")).toHaveTextContent("Mientras tanto, no sabemos si hay alertas: no significa que no las haya.");
    expect(screen.queryByText("Ninguna hoy.")).not.toBeInTheDocument();
  });
});

describe("Detalle de alerta", () => {
  it("marca una CVE disputada y conserva su nivel", () => {
    const record = structuredClone(RECORD);
    record.database_specific.vuln_sentinel.disputed = true;
    const { container } = render(<MemoryRouter><AlertDetailView record={record} /></MemoryRouter>);
    expect(screen.getByTestId("disputed")).toHaveTextContent("Disputada por el CNA");
    expect(container.querySelector('[data-level="A"]')).toBeInTheDocument();
  });
  it("muestra productos y rangos, señales, fuentes y la línea de tiempo con las dos marcas", () => {
    render(
      <MemoryRouter>
        <AlertDetailView record={RECORD} />
      </MemoryRouter>,
    );
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent("VS-CVE-2099-1001");
    expect(screen.getByText(">= 1.0.0, < 1.4.2 · >= 1.5.0, < 1.5.3")).toBeInTheDocument();
    const timeline = screen.getByTestId("timeline");
    expect(within(timeline).getByText("Publicado en la fuente")).toBeInTheDocument();
    expect(within(timeline).getByText(/^Visto por /)).toBeInTheDocument();
    // La fuente: publicada a las 12:05 y observada a las 13:05.
    const row = within(timeline).getByText("Fuente: cvelistv5").closest("tr")!;
    expect(row).toHaveTextContent("2099-03-01 12:05 UTC");
    expect(row).toHaveTextContent("2099-03-01 13:05 UTC");
    expect(within(timeline).getByText(/Nivel B → A/)).toBeInTheDocument();
  });

  it("nunca pone en un href un enlace que no sea https", () => {
    const { container } = render(
      <MemoryRouter>
        <AlertDetailView record={RECORD} />
      </MemoryRouter>,
    );
    const hrefs = [...container.querySelectorAll("a[href]")].map((a) => a.getAttribute("href")!);
    expect(hrefs.some((h) => h.startsWith("javascript:"))).toBe(false);
    expect(screen.getAllByText("javascript:alert(1)").every((el) => el.tagName !== "A")).toBe(true);
    for (const a of container.querySelectorAll('a[target="_blank"]')) {
      expect(a.getAttribute("rel")).toContain("noopener");
    }
  });

  it("pide el registro a la API con el id de la ruta", async () => {
    const calls: string[] = [];
    vi.stubGlobal("fetch", vi.fn(fakeFetch(ROUTES, calls)));
    renderAt("/alertas/VS-CVE-2099-1001");
    expect(await screen.findByText("Productos y rangos")).toBeInTheDocument();
    // El registro, y su firma y la clave para comprobarla sobre los mismos bytes (V9, VS-FRONT-IA-2).
    expect(calls.sort()).toEqual(["/.well-known/vuln-sentinel/keys.json", "/v1/vulns/VS-CVE-2099-1001.json", "/v1/vulns/VS-CVE-2099-1001.json.jws"]);
    // Sin firma servida (el fetch falso da 404): «sin comprobar», nunca «comprobada».
    expect(await screen.findByTestId("signature-note")).toHaveAttribute("data-verdict", "unavailable");
  });

  it("un id mal formado no llega a la API, y sale la ficha inexistente sin enlaces fuera", async () => {
    const calls: string[] = [];
    vi.stubGlobal("fetch", vi.fn(fakeFetch(ROUTES, calls)));
    renderAt("/alertas/..%2F..%2Fadmin");
    const nf = await screen.findByTestId("alert-not-found");
    expect(calls).toEqual([]);
    // Sin ID de CVE no hay a dónde mandarla fuera.
    expect(within(nf).queryByRole("link", { name: /cve\.org|OSV/ })).not.toBeInTheDocument();
  });

  it("ficha inexistente (404): texto propio, salidas a Hoy, Inicio, cve.org y OSV, y sin «Reintentar» (cambio 5)", async () => {
    vi.stubGlobal("fetch", vi.fn(fakeFetch(ROUTES)));
    renderAt("/alertas/VS-CVE-2099-9999");
    const nf = await screen.findByTestId("alert-not-found");
    expect(nf).toHaveTextContent("CVE-2099-9999 no tiene ficha");
    // A10 (VS-DATA-2): la API sirve ficha de toda CVE del feed; un 404 es que no está en el feed.
    expect(nf).toHaveTextContent("no está en el feed");
    expect(nf).toHaveTextContent("Puede que todavía no haya llegado de ninguna fuente o que el identificador esté mal");
    expect(within(nf).getByRole("link", { name: "Ver las alertas con novedad hoy" })).toHaveAttribute("href", "/hoy");
    expect(within(nf).getByRole("link", { name: "Ir a Inicio" })).toHaveAttribute("href", "/");
    expect(within(nf).getByRole("link", { name: /cve\.org/ }).getAttribute("href")).toMatch(/^https:\/\/www\.cve\.org\/CVERecord\?id=CVE-2099-9999$/);
    expect(within(nf).getByRole("link", { name: /OSV/ }).getAttribute("href")).toMatch(/^https:\/\/osv\.dev\/vulnerability\/CVE-2099-9999$/);
    expect(screen.queryByRole("button", { name: "Reintentar" })).not.toBeInTheDocument();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("arriba, qué hacer: versión, plazo del nivel y fecha límite de KEV; tipo de equipo y fabricante (cambio 4)", () => {
    const rec = structuredClone(RECORD);
    rec.database_specific.vuln_sentinel.signals.kev.due_date = "2099-03-22";
    rec.database_specific.vuln_sentinel.device_type = "firewall_vpn";
    // El fabricante de la ficha es `vuln_sentinel.vendor`, el mismo campo que la lista (A11).
    (rec.database_specific.vuln_sentinel as { vendor?: string }).vendor = "Examplesoft";
    render(
      <MemoryRouter>
        <AlertDetailView record={rec} />
      </MemoryRouter>,
    );
    const todo = screen.getByTestId("alert-do");
    expect(todo).toHaveTextContent("Actualiza Examplesoft Exampled a una versión corregida: 1.4.2, 1.5.3, o posterior en su rama.");
    expect(todo).toHaveTextContent("Actúa hoy.");
    expect(todo).toHaveTextContent("Fecha límite de KEV: 22-03-2099 (CISA, agencias federales civiles de EE. UU.).");
    // Tipo y fabricante enlazan a Alertas filtrada (VS-FRONT-IA-2): el texto para lectores de pantalla dice adónde.
    expect(screen.getByTestId("alert-device")).toHaveTextContent(
      "Tipo de equipo: Cortafuegos y VPN (Ver todas las alertas de este tipo de equipo) · Fabricante: Examplesoft (Ver todas las alertas de este fabricante)",
    );
    // «Qué hacer» va antes que los productos y rangos.
    const h2 = screen.getAllByRole("heading", { level: 2 }).map((h) => h.textContent);
    expect(h2.indexOf("Qué hacer")).toBeLessThan(h2.indexOf("Productos y rangos"));
  });

  it("tira de historia C → B → A enlazada a la línea de tiempo, y el JSON firmado (cambio 8)", () => {
    render(
      <MemoryRouter>
        <AlertDetailView record={RECORD} />
      </MemoryRouter>,
    );
    const strip = screen.getByTestId("level-strip");
    expect(strip).toHaveAttribute("href", "#historia");
    expect(strip.textContent).toMatch(/C→B→A/);
    expect(document.getElementById("historia")).toContainElement(screen.getByTestId("timeline"));
    expect(screen.getByRole("link", { name: "JSON" })).toHaveAttribute("href", "/v1/vulns/VS-CVE-2099-1001.json");
    expect(screen.getByRole("link", { name: "firma JWS" })).toHaveAttribute("href", "/v1/vulns/VS-CVE-2099-1001.json.jws");
  });

  it("«Volver» lleva a la página de origen; sin origen, a Hoy (cambio 8)", async () => {
    vi.stubGlobal("fetch", vi.fn(fakeFetch(ROUTES)));
    const { unmount } = render(
      <MemoryRouter initialEntries={[{ pathname: "/alertas/VS-CVE-2099-1001", state: { from: "/en-vivo" } }]}>
        <Routes>
          <Route path="*" element={<App />} />
        </Routes>
      </MemoryRouter>,
    );
    expect(await screen.findByRole("link", { name: "← Volver a En vivo" })).toHaveAttribute("href", "/en-vivo");
    unmount();
    // Un origen que no es una ruta propia no se usa.
    render(
      <MemoryRouter initialEntries={[{ pathname: "/alertas/VS-CVE-2099-1001", state: { from: "//malo.invalid/x" } }]}>
        <Routes>
          <Route path="*" element={<App />} />
        </Routes>
      </MemoryRouter>,
    );
    expect(await screen.findByRole("link", { name: "← Hoy" })).toHaveAttribute("href", "/hoy");
  });
});

describe("Métricas", () => {
  it("embudo y tipos de cambio, en Tendencias (PeriodCards, VS-FRONT-IA-2, 11)", () => {
    render(<PeriodCards doc={METRICS} />);
    for (const t of ["Embudo del periodo", "Tipos de cambio"]) {
      expect(screen.getByRole("heading", { name: t })).toBeInTheDocument();
    }
    // Embudo: 1100 ingeridas (es-ES no agrupa los números de 4 cifras) y 3 alertas.
    expect(screen.getByText("1100")).toBeInTheDocument();
  });

  it("Transparencia: detección y ventaja sobre KEV; sin embudo ni tipos", () => {
    render(
      <MemoryRouter>
        <MetricsView doc={METRICS} />
      </MemoryRouter>,
    );
    for (const t of ["Tiempo de detección, en minutos", "Ventaja de la primera alerta B o C sobre CISA KEV, en horas"]) {
      expect(screen.getByRole("heading", { name: t })).toBeInTheDocument();
    }
    expect(screen.queryByRole("heading", { name: /Embudo|Tipos de cambio/ })).not.toBeInTheDocument();
    // Detección del último día con datos (35, no 99).
    expect(screen.getByText("35")).toBeInTheDocument();
    expect(screen.queryByText("99")).not.toBeInTheDocument();
  });
});

describe("Pantallas restringidas", () => {
  // Fuentes es pública desde VS-FRONT-IA-2 (punto 10): sus tests están en sources.test.tsx.
  it("/gestion se marca como «Acceso restringido» y la pantalla no llama a la API", async () => {
    const calls: string[] = [];
    vi.stubGlobal("fetch", vi.fn(fakeFetch({}, calls)));
    renderAt("/gestion");
    // La pantalla se carga aparte (lazy, T8b): se espera a que aparezca.
    expect(await screen.findByRole("heading", { level: 1 })).toHaveTextContent("Administración");
    expect(screen.getByTestId("access-notice")).toHaveTextContent("Acceso restringido");
    expect(screen.getByTestId("access-notice")).toHaveTextContent("datos de ejemplo");
    // Solo la cabecera (indicador de fuentes), que `fakeFetch` no apunta.
    expect(calls).toEqual([]);
  });
});

describe("Tema", () => {
  it("oscuro por defecto y cambia a claro", async () => {
    vi.stubGlobal("fetch", vi.fn(fakeFetch(ROUTES)));
    document.documentElement.classList.add("dark");
    window.localStorage.clear();
    renderAt("/fuentes");
    const btn = screen.getByRole("button", { name: "Cambiar a tema claro" });
    await userEvent.click(btn);
    expect(document.documentElement.classList.contains("dark")).toBe(false);
    expect(window.localStorage.getItem("vs-theme")).toBe("light");
    await userEvent.click(screen.getByRole("button", { name: "Cambiar a tema oscuro" }));
    expect(document.documentElement.classList.contains("dark")).toBe(true);
  });
});
