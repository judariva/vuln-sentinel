import { render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { AlertsLatest, VulnRecord } from "@/api/types";
import { App } from "@/App";
import { setLang } from "@/i18n";
import { DAY, fakeFetch, RECORD } from "./data";

/** UI-VS-P4 · Alertas y ficha (A1–A8, A11, A13; brief 9). Todo ficticio (CVE-2099-*). */

type Ext = VulnRecord["database_specific"]["vuln_sentinel"] & { vendor?: string; product?: string };

function rec(id: string, patch: (r: VulnRecord, ext: Ext) => void): VulnRecord {
  const r = structuredClone(RECORD);
  r.id = id;
  r.aliases = [id.replace("VS-", "")];
  patch(r, r.database_specific.vuln_sentinel as Ext);
  return r;
}

// Tres registros: (1) fabricante canónico distinto del primero de los productos y con EPSS;
// (2) sin EPSS; (3) sin fabricante en el registro.
const R1 = rec("VS-CVE-2099-2001", (r, ext) => {
  ext.vendor = "canon corp";
  ext.product = "gateway";
  r.affected![0].database_specific!.vendor = "Otro Fabricante";
  ext.cwe = ["CWE-787", "CWE-79"];
  r.severity = [{ type: "CVSS_V3", score: "CVSS:3.1/AV:N/AC:L/PR:N/UI:N/S:U/C:H/I:H/A:H" }];
  ext.signals.epss = { score: 0.94, percentile: 0.99, date: "2099-02-27", delta_7d: 0.021 };
  ext.signals.vendor_exploited = [{ url: "https://vendor.example.invalid/advisory", observed_at: `${DAY}T16:05:00Z` }];
  ext.level_reason = ["A.kev_cisa", "A.vendor_exploited"];
});
const R2 = rec("VS-CVE-2099-2002", (r, ext) => {
  ext.vendor = "examplesoft";
  ext.level = "B";
  ext.level_reason = ["B.exposed_product:vpn", "B.impact:rce", "B.exploit:E1"];
  delete ext.signals.epss;
  ext.signals.kev = { cisa: false };
  ext.signals.exploits = [];
  ext.signals.fix = { available: false, versions: [] };
  ext.cwe = [];
  r.severity = [];
});
const R3 = rec("VS-CVE-2099-2003", (r, ext) => {
  ext.level = "C";
  ext.level_reason = ["C.exposed_product:firewall", "C.impact:rce", "C.rce_unauth"];
  r.affected![0].database_specific!.vendor = "Otro Fabricante";
  delete ext.vendor;
  delete ext.signals.epss;
});
const RECORDS = [R1, R2, R3];

const LATEST: AlertsLatest = {
  schema_version: "1.1.0",
  generated_at: `${DAY}T18:00:00Z`,
  alerts: RECORDS.map((r) => {
    const e = r.database_specific.vuln_sentinel as Ext;
    return {
      id: r.id,
      modified: r.modified,
      level: e.level as "A" | "B" | "C",
      sha256: "a".repeat(64),
      vendor: e.vendor ?? null,
      product: e.product ?? null,
      device_type: "server",
      cvss_score: 9.8,
      kev_due_date: null,
      first_alerted_at: `${DAY}T13:05:00Z`,
      level_changed_at: `${DAY}T13:05:00Z`,
      withdrawn: false,
      withdrawn_at: null,
    };
  }),
};

const ROUTES: Record<string, unknown> = {
  "/v1/feed/alerts/latest.json": LATEST,
  ...Object.fromEntries(RECORDS.map((r) => [`/v1/vulns/${r.id}.json`, r])),
};

function renderAt(path: string) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <App />
    </MemoryRouter>,
  );
}

beforeEach(() => vi.stubGlobal("fetch", vi.fn(fakeFetch(ROUTES))));
afterEach(async () => {
  vi.unstubAllGlobals();
  await setLang("es");
});

describe("lista (A2)", () => {
  it("no tiene columna de nota CVSS ni la pinta", async () => {
    renderAt("/alertas");
    const table = await screen.findByRole("table");
    const heads = within(table).getAllByRole("columnheader").map((h) => h.textContent);
    expect(heads).not.toContain("CVSS");
    expect(heads).toHaveLength(7);
    expect(table).not.toHaveTextContent("9.8");
  });
});

describe("pie de Alertas (A7)", () => {
  it("separa fuente, nota, obligación de la fecha de KEV y ausencia de fecha en párrafos distintos", async () => {
    renderAt("/alertas");
    await screen.findByRole("table");
    const foot = screen.getByTestId("alerts-foot");
    const ps = foot.querySelectorAll("p");
    expect(ps.length).toBeGreaterThanOrEqual(3);
    for (const p of ps) expect((p.textContent ?? "").split(/[.:](\s|$)/).length).toBeLessThan(8);
    expect(foot).not.toHaveTextContent(/nota CVSS/);
    expect(foot).toHaveTextContent("agencias federales civiles de EE. UU.");
    expect(foot).toHaveTextContent("«Sin fecha»");
  });
});

describe("ficha: nivel, motivo en una frase (A4)", () => {
  it("traduce los códigos a una frase y no pinta el código", async () => {
    renderAt(`/alertas/${R1.id}`);
    const why = await screen.findByTestId("alert-reasons");
    expect(why).toHaveTextContent("Por qué tiene este nivel: está en CISA KEV; el fabricante confirma que se explota.");
    expect(why).not.toHaveTextContent("A.kev_cisa");
  });

  it("B y C: producto expuesto, impacto y exploit o falta de credenciales", async () => {
    renderAt(`/alertas/${R2.id}`);
    expect(await screen.findByTestId("alert-reasons")).toHaveTextContent(
      "Por qué tiene este nivel: es un producto que suele estar expuesto a Internet (vpn); su impacto es ejecución remota de código; hay un exploit público (módulo de Metasploit).",
    );
  });

  it("un código que no conoce sale tal cual, nunca inventado", async () => {
    const r = rec("VS-CVE-2099-2004", (_r, ext) => {
      ext.level_reason = ["X.nuevo"];
    });
    vi.stubGlobal("fetch", vi.fn(fakeFetch({ [`/v1/vulns/${r.id}.json`]: r })));
    renderAt(`/alertas/${r.id}`);
    expect(await screen.findByTestId("alert-reasons")).toHaveTextContent("X.nuevo");
  });
});

describe("ficha: fabricante igual que la lista (A11, brief 9 · T)", () => {
  it.each(RECORDS.map((r) => [r.id]))("%s: el fabricante de la ficha es el de la fila de la lista", async (id) => {
    const { unmount } = renderAt("/alertas");
    const table = await screen.findByRole("table");
    const row = table.querySelector(`[data-alert="${id}"]`) as HTMLElement;
    const cell = row.querySelectorAll("td")[2];
    const listParam = new URLSearchParams((cell.querySelector("a")?.getAttribute("href") ?? "").split("?")[1] ?? "").get("fabricante");
    const listText = cell.textContent ?? "";
    unmount();

    renderAt(`/alertas/${id}`);
    const line = await screen.findByTestId("alert-device");
    const link = within(line).queryAllByRole("link").find((a) => a.getAttribute("href")?.includes("fabricante="));
    const detailParam = new URLSearchParams((link?.getAttribute("href") ?? "").split("?")[1] ?? "").get("fabricante");
    expect(detailParam).toBe(listParam);
    if (id === R3.id) {
      expect(listText).toContain("fabricante sin dato");
      expect(line).toHaveTextContent("Sin datos");
      expect(line).not.toHaveTextContent("Otro Fabricante");
    } else {
      expect(line).toHaveTextContent(listText.split(" · ")[0].replace(" (filtrar por este fabricante)", ""));
    }
  });

  it("R1: el fabricante canónico, no el del primer producto", async () => {
    renderAt(`/alertas/${R1.id}`);
    const line = await screen.findByTestId("alert-device");
    expect(line).toHaveTextContent("canon corp");
    expect(line).not.toHaveTextContent("Otro Fabricante");
  });
});

describe("ficha: evidencia (A3, A5, A8, A13)", () => {
  it("R1: EPSS con su unidad, CWE, vector y explotación del fabricante, plegados", async () => {
    renderAt(`/alertas/${R1.id}`);
    const tech = await screen.findByTestId("alert-technical");
    expect(tech.tagName).toBe("DETAILS");
    expect(tech.hasAttribute("open")).toBe(false);
    expect(tech).toHaveTextContent("CWE-787, CWE-79");
    expect(tech).toHaveTextContent("CVSS:3.1/AV:N/AC:L/PR:N/UI:N/S:U/C:H/I:H/A:H");
    const epss = within(tech).getByTestId("alert-epss");
    expect(epss).toHaveTextContent("Probabilidad EPSS de explotación en 30 días: 94 % (percentil 99, 2099-02-27)");
    expect(epss).toHaveTextContent("+2,1 puntos en 7 días");
    expect(tech).toHaveTextContent("https://vendor.example.invalid/advisory");
  });

  it("R2: sin EPSS ni CWE ni vector, lo dice con «Sin datos» y no pinta un 0", async () => {
    renderAt(`/alertas/${R2.id}`);
    const tech = await screen.findByTestId("alert-technical");
    expect(within(tech).getByTestId("alert-epss")).toHaveTextContent("Sin datos");
    expect(within(tech).getByTestId("alert-epss")).not.toHaveTextContent("0");
    expect(within(tech).getByTestId("alert-cwe")).toHaveTextContent("Sin datos");
    expect(within(tech).getByTestId("alert-vector")).toHaveTextContent("Sin datos");
  });

  it("una sola etiqueta para lo que falta: «Sin datos»; adiós «No disponible»", async () => {
    renderAt(`/alertas/${R2.id}`);
    await screen.findByTestId("alert-technical");
    const body = document.body.textContent ?? "";
    expect(body).not.toMatch(/No disponible/);
    // R2 no trae EPSS: eso sí es un dato que falta.
    expect(screen.getByTestId("alert-technical")).toHaveTextContent("Sin datos");
  });

  it("una lista de exploits vacía y una fuente sin versión corregida son hechos, no «Sin datos»", async () => {
    renderAt(`/alertas/${R2.id}`);
    const signals = await screen.findByTestId("alert-signals");
    if (R2.database_specific.vuln_sentinel.signals.exploits.length === 0) expect(signals).toHaveTextContent("Ninguno conocido");
    if (!R2.database_specific.vuln_sentinel.signals.fix.available) expect(signals).toHaveTextContent("Sin versión corregida publicada");
    expect(R2.database_specific.vuln_sentinel.signals.exploits.length === 0 || !R2.database_specific.vuln_sentinel.signals.fix.available).toBe(true);
  });

  it("SSVC con valores explicados, no en crudo", async () => {
    renderAt(`/alertas/${R1.id}`);
    const ssvc = await screen.findByTestId("alert-ssvc");
    expect(ssvc).toHaveTextContent("explotación: ninguna conocida");
    expect(ssvc).toHaveTextContent("automatizable: sí");
    expect(ssvc).toHaveTextContent("impacto técnico: total");
    expect(ssvc).not.toHaveTextContent(/explotación none|automatizable yes/);
  });
});

describe("ficha: Investigación con IA (A1)", () => {
  it("con el agente apagado no hay tarjeta de IA", async () => {
    renderAt(`/alertas/${R1.id}`);
    await screen.findByTestId("alert-do");
    expect(screen.queryByText(/Investigación con IA|Expediente de IA|Sin expediente/)).toBeNull();
  });
});

describe("inglés (A6 y paridad)", () => {
  it("la ficha es «alert page», no «record», y el motivo y el EPSS dicen lo mismo", async () => {
    await setLang("en");
    renderAt(`/en/alerts/${R1.id}`);
    const why = await screen.findByTestId("alert-reasons");
    expect(why).toHaveTextContent("Why it has this level: it is in CISA KEV; the vendor confirms it is being exploited.");
    expect(screen.getByTestId("alert-epss")).toHaveTextContent("EPSS probability of exploitation in 30 days: 94% (percentile 99, 2099-02-27)");
    expect(screen.getByTestId("alert-epss")).toHaveTextContent("+2.1 points in 7 days");
    expect(screen.getByTestId("alert-ssvc")).toHaveTextContent("exploitation: none known");
    expect(screen.getByTestId("alert-device")).toHaveTextContent("canon corp");
  });

  it("la lista dice «alert page» al abrir la ficha", async () => {
    await setLang("en");
    renderAt("/en/alerts");
    const table = await screen.findByRole("table");
    expect(table).toHaveTextContent("open the alert page");
    expect(table.textContent).not.toMatch(/record/i);
  });
});
