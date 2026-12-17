import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router";
import { afterEach, describe, expect, it, vi } from "vitest";
import { App } from "@/App";
import { setLang } from "@/i18n";
import { CHANGES, LATEST, METRICS, RECORD, fakeFetch } from "./data";
import flow11 from "./fixtures/today-flow-1.1.0.json";

/**
 * Vocabulario y promesas del portal (VS-VOCAB-1).
 *
 * - CA-1: ningún término de la columna «No usar» de `docs/copy/glosario.md` en el texto pintado de
 *   las 10 rutas, en `es` ni en `en`. La lista que se comprueba es la tabla «Comprobación
 *   automática» del glosario; cada término de «No usar» está en ella o en la tabla de excepciones.
 * - CA-2: el agente de IA está apagado (`src/vs/jobs/investigate.py`). Ninguna frase sobre la IA en
 *   presente sin «todavía no está activo» / «not active yet».
 * - CA-3: los tres nombres de cifra están en el glosario y la web los usa.
 * - CA-4: el H1 de Inicio es el del mensaje base, en los dos idiomas.
 */

type Lang = "es" | "en";
type Table = Record<string, string>;

const ROOT = resolve(process.cwd(), "..");
const read = (rel: string) => readFileSync(resolve(ROOT, rel), "utf8");
const glosario = read("docs/copy/glosario.md");
const mensajeBase = read("docs/copy/00-mensaje-base.md");
const coreMessage = read("docs/copy/en/00-core-message.md");

// -- glosario: lista que se comprueba ----------------------------------------------------------------

/** Filas de las tablas markdown de un trozo de texto, ya partidas en celdas. */
function rows(md: string): string[][] {
  return md
    .split("\n")
    .filter((l) => l.startsWith("|") && !/^\|[-| ]+\|$/.test(l.trim()))
    .map((l) => l.trim().slice(1, -1).split("|").map((c) => c.trim()));
}

/** Texto de una sección `## título` del glosario (hasta la siguiente `## `). */
function section(title: string): string {
  const start = glosario.indexOf(`## ${title}`);
  if (start < 0) throw new Error(`el glosario no tiene la sección «${title}»`);
  const next = glosario.indexOf("\n## ", start + 3);
  return glosario.slice(start, next < 0 ? undefined : next);
}

/** Los términos entre comillas invertidas de una celda. */
const ticks = (cell: string) => [...cell.matchAll(/`([^`]+)`/g)].map((m) => m[1]);

const CHECK = section("Comprobación automática");
const [checkPart, exceptPart] = CHECK.split("### ");
const BANNED: Record<Lang, string[]> = { es: [], en: [] };
for (const [es, en] of rows(checkPart).slice(1)) {
  BANNED.es.push(...ticks(es));
  BANNED.en.push(...ticks(en));
}
const EXCEPTIONS = rows(exceptPart ?? "").slice(1).flatMap(([term]) => ticks(term));

/**
 * Expresión de un término: sin distinguir mayúsculas salvo que el término vaya entero en mayúsculas
 * («UNKNOWN»); `*` al final = cualquier terminación («parche*» → parche, parches, parchear).
 */
function termRe(term: string): RegExp {
  const prefix = term.endsWith("*");
  const body = (prefix ? term.slice(0, -1) : term).replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/ /g, "\\s+");
  const caseSensitive = term === term.toUpperCase() && /[A-Z]/.test(term);
  return new RegExp(`(?<![\\p{L}\\p{N}])${body}${prefix ? "\\p{L}*" : "(?![\\p{L}\\p{N}])"}`, caseSensitive ? "u" : "iu");
}

/**
 * Términos vetados en un texto. Los nombres de campo y las rutas de la API (`signals.fix.first_fixed_at`,
 * `/v1/vulns/{id}.json`) no son prosa: se quitan antes de mirar.
 */
function bannedIn(text: string, lang: Lang): string[] {
  const prose = text.replace(/[\w/{}-]+(?:\.[\w{}-]+)+/g, " ");
  return BANNED[lang].filter((term) => termRe(term).test(prose));
}

/** Términos de la columna «No usar» de las tablas del glosario (sin paréntesis ni comillas). */
function noUsarTerms(): string[] {
  const body = glosario.slice(0, glosario.indexOf("## Comprobación automática"));
  const out: string[] = [];
  const sep = (l: string) => /^\|[-| ]+\|$/.test(l.trim());
  const lines = body.split("\n");
  let col: number | null = null; // null: fuera de tabla; -1: tabla sin «No usar»
  lines.forEach((line, i) => {
    const l = line.trim();
    if (!l.startsWith("|")) return void (col = null);
    if (sep(l)) return;
    const cells = l.slice(1, -1).split("|").map((c) => c.trim());
    if (col === null) return void (col = sep(lines[i + 1] ?? "") ? cells.indexOf("No usar") : -1);
    if (col < 0) return;
    for (const raw of (cells[col] ?? "").split(/,(?![^(]*\))/)) {
      const term = raw.replace(/\([^)]*\)/g, "").replace(/[«»*]/g, "").replace(/\s+/g, " ").trim();
      if (term && term !== "—") out.push(term);
    }
  });
  return out;
}

// -- estados crudos de fuente ------------------------------------------------------------------------

/** El estado tal como lo da la API (`unknown`, `partial`), en minúsculas, sin pasar por el glosario. */
const RAW_STATE = /(?<![\p{L}\p{N}_])(unknown|partial)(?![\p{L}\p{N}_])/u;
/** Nombres de fuente que no salen en ningún texto: así un bloque que los lleve habla de esa fuente. */
const DEGRADED = [
  { name: "zzfuente-alfa", status: "partial", since: "2099-03-01T10:00:00Z" },
  { name: "zzfuente-beta", status: "unknown", since: "2099-03-01T10:00:00Z" },
];

/** El nombre de una fuente de las pruebas, tal como lo da la API (no «KEV», el catálogo). */
const SOURCE_NAME = /zzfuente|cvelistv5|(?<!\p{L})kev(?!\p{L})/u;

/**
 * Lo pintado por bloque y, además, por fila de tabla (el nombre de la fuente y su estado van en
 * celdas distintas). Los nodos de texto se separan con un espacio: dos `span` hermanos no se pegan.
 */
const statePieces = (root: HTMLElement) => [
  ...paintedBlocks(root, " "),
  ...[...withoutLiterals(root).querySelectorAll("tr")].map((tr) => [...tr.children].map((c) => c.textContent ?? "").join(" ")),
];

/**
 * En la referencia de la API, lo que va en `code` son valores literales del contrato (`unknown`,
 * `seal`, nombres de campo), no prosa: se quitan antes de mirar, igual que las rutas.
 */
function withoutLiterals(source: HTMLElement): HTMLElement {
  if (!source.querySelector('[data-testid="reference"]')) return source;
  const copy = source.cloneNode(true) as HTMLElement;
  for (const el of copy.querySelectorAll('[data-testid="reference"] code')) el.remove();
  return copy;
}

/**
 * Bloques con un estado crudo. En `es` «unknown» y «partial» no salen en ningún texto propio: valen
 * en cualquier bloque. En `en` son palabras corrientes («device type unknown»): solo se miran los
 * bloques que nombran una fuente.
 */
function rawStates(blocks: string[], lang: Lang): string[] {
  return blocks.filter((b) => RAW_STATE.test(b) && (lang === "es" || SOURCE_NAME.test(b)));
}

// -- IA: frases que la mencionan -------------------------------------------------------------------

const AI: Record<Lang, { mention: RegExp; ignore: RegExp; planned: RegExp }> = {
  es: {
    mention: /(?<![\p{L}])(IA|[Aa]gente)(?![\p{L}])/u,
    // «sin IA» habla de las reglas; «agente de gestión» es un tipo de equipo de la demo. Los
    // sustantivos en «-ería» no son condicionales: se quitan antes de buscar el futuro.
    ignore: /\bsin IA\b|agente de gesti[oó]n|(?<!\p{L})(bater|tuber|ingenier|galer|mensajer|librer)[ií]as?(?!\p{L})/giu,
    // «todavía no está activo», «Ejemplo: …» o «(ejemplo)», «cuando», o un verbo en futuro
    // (hará, leerá, podrá, tendrá) o condicional (haría, leería, podría). «categoría» no lo es.
    planned: /todav[ií]a no est[aá] activo|(^|\()\s*ejemplo(?!\p{L})|\p{L}*(ar|er|ir|dr|br|rr|har)(á|án|ía|ían)(?!\p{L})|(?<!\p{L})cuando(?!\p{L})/iu,
  },
  en: {
    mention: /\b(AI|[Aa]gents?)\b/,
    ignore: /\b(no|without) AI\b|management agent/gi,
    planned: /not active yet|(^|\()\s*example\b|\b(will|would|could|once)\b/i,
  },
};

/**
 * ¿Habla de la IA en presente? Un rótulo («Agente acotado», «Coste de IA por día») no es una frase:
 * hasta 6 palabras y sin punto final.
 */
function aiInPresent(text: string, lang: Lang): boolean {
  const { mention, ignore, planned } = AI[lang];
  const clean = text.replace(ignore, "").trim();
  if (!mention.test(clean)) return false;
  if (clean.split(/\s+/).length <= 6 && !/[.:;]$/.test(clean)) return false;
  return !planned.test(clean);
}

/**
 * Claves que solo se pintan cuando un dato dice que el agente actuó (un evento del documento del
 * día o `ai.used` de la ficha). Con el agente apagado ese dato solo existe en el ejemplo: cada una
 * lo dice en su propio texto, también las cortas que la heurística tomaría por rótulos. Ninguna
 * queda exenta de CA-2.
 */
const AGENT_EVENT_KEYS = [
  "alert.ai.done",
  "live.top.queue",
  "live.top.agent",
  "live.why.raised",
  "live.why.blocked",
  "live.why.human",
  "live.agent.busy",
  "live.agent.reads",
  "live.step.agent",
  "live.step.propose",
  "live.step.human",
  "live.log.proposes",
  "live.step.dossier",
  "live.step.e5",
  "live.step.confirm",
  "live.log.blockedUrls",
  "live.log.deniedTools",
  "live.log.human",
  "live.log.cites",
  "live.log.e5",
  "live.step.propose.unknown",
  "live.log.proposes.unknown",
];
const SAYS_NOT_REAL: Record<Lang, RegExp> = {
  es: /(^|\()\s*ejemplo(?!\p{L})|todav[ií]a no est[aá] activo/iu,
  en: /(^|\()\s*example\b|not active yet/i,
};

// -- diccionarios ----------------------------------------------------------------------------------

const mods = import.meta.glob<Table>(["../i18n/*.{es,en}.ts", "../i18n/es.ts", "../i18n/en.ts"], { import: "default", eager: true });
const DICT: Record<Lang, Table> = { es: {}, en: {} };
for (const [file, table] of Object.entries(mods)) {
  const lang: Lang = /(^|[./])en\.ts$/.test(file) ? "en" : "es";
  Object.assign(DICT[lang], table);
}

/**
 * El valor sin marcas ni variables: «Actualiza <b>{fix}</b>» → «Actualiza x». Tras quitar las
 * etiquetas se quitan los `<` y `>` sueltos: así no queda ninguna marca a medias.
 */
const plain = (v: string) =>
  v
    .replace(/<\/?\w+\/?>/g, "")
    .replace(/[<>]/g, "")
    .replace(/\{\w+\}/g, "x");

// -- páginas pintadas ------------------------------------------------------------------------------

const ROUTES: Record<Lang, Record<string, string>> = {
  es: {
    Inicio: "/",
    "Cómo funciona": "/como-funciona",
    Referencia: "/docs/referencia",
    "En vivo": "/en-vivo",
    // Redirige a la sección Fuentes de En vivo (VS-NAV-1).
    Fuentes: "/fuentes",
    Documentación: "/docs",
    Hoy: "/hoy",
    Alertas: "/alertas",
    Ficha: "/alertas/VS-CVE-2099-1001",
    Tendencias: "/tendencias",
    Transparencia: "/transparencia",
    Gestión: "/gestion",
  },
  // Gestión no tiene versión inglesa (`PATHS_EN.admin` lleva a la de español).
  en: {
    Home: "/en",
    "How it works": "/en/how-it-works",
    Reference: "/en/docs/reference",
    Live: "/en/live",
    Sources: "/en/sources",
    Documentation: "/en/docs",
    Today: "/en/today",
    Alerts: "/en/alerts",
    Record: "/en/alerts/VS-CVE-2099-1001",
    Trends: "/en/trends",
    Transparency: "/en/transparency",
  },
};

/** Una fuente responde y otra no: así sale también el aviso de «Sin datos». */
const SOURCES = [
  { name: "cvelistv5", status: "ok", since: "2099-03-01T00:00:00Z" },
  { name: "kev", status: "unknown", since: "2099-03-01T10:00:00Z" },
];

/**
 * API de prueba con todo lo que leen las pantallas, también el documento del día. La cabecera de
 * fuentes (`/v1/feed/all/changes?limit=1`) cae en la misma ruta que el feed completo.
 */
const API = {
  "/v1/feed/alerts/changes": CHANGES,
  "/v1/feed/all/changes": { ...CHANGES, feed: "all", sources: SOURCES },
  "/v1/feed/alerts/latest.json": LATEST,
  "/v1/vulns/VS-CVE-2099-1001.json": RECORD,
  "/v1/metrics/daily.json": METRICS,
  "/v1/today/flow.json": flow11,
};

const BLOCK = "p,li,td,th,h1,h2,h3,h4,h5,h6,dd,dt,caption,figcaption,button,label,summary,option,legend,text,title,div,section,article";

/** Lo que se pinta, por bloque: el texto de cada párrafo, celda o rótulo, y sus atributos leíbles. */
function paintedBlocks(source: HTMLElement, glue = ""): string[] {
  const root = withoutLiterals(source);
  const groups = new Map<Element, string[]>();
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  for (let n = walker.nextNode(); n; n = walker.nextNode()) {
    const el = n.parentElement?.closest(BLOCK) ?? n.parentElement;
    if (!el || el.closest("script,style")) continue;
    (groups.get(el) ?? groups.set(el, []).get(el)!).push(n.textContent ?? "");
  }
  const out = [...groups.values()].map((parts) => parts.join(glue).replace(/\s+/g, " ").trim()).filter(Boolean);
  for (const el of root.querySelectorAll("[aria-label],[title],[alt],[placeholder]")) {
    for (const a of ["aria-label", "title", "alt", "placeholder"]) {
      const v = el.getAttribute(a);
      if (v) out.push(v);
    }
  }
  out.push(document.title);
  return out;
}

const LOADING = /Cargando…|Loading…|Cargando (el|las|los) |Loading (today|alerts|the year|source)|Comprobando la firma|Checking the signature/;

async function paint(path: string): Promise<{ blocks: string[]; states: string[] }> {
  const { container, unmount } = render(
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route path="*" element={<App />} />
      </Routes>
    </MemoryRouter>,
  );
  await screen.findByRole("heading", { level: 1 }, { timeout: 15_000 });
  // Que terminen las cargas (pantalla diferida, datos y firma). Si no terminan, la prueba falla:
  // mirar una pantalla a medio cargar no prueba nada. Las escenas 3D no cuentan (jsdom no tiene WebGL).
  await waitFor(() => expect(container.textContent ?? "").not.toMatch(LOADING), { timeout: 15_000 });
  const painted = { blocks: paintedBlocks(document.body), states: statePieces(document.body) };
  unmount();
  return painted;
}

afterEach(async () => {
  vi.unstubAllGlobals();
  await setLang("es");
});

// -- pruebas ---------------------------------------------------------------------------------------

describe("glosario: la lista que se comprueba", () => {
  it("tiene términos en los dos idiomas", () => {
    expect(BANNED.es.length).toBeGreaterThan(20);
    expect(BANNED.en.length).toBeGreaterThan(20);
  });

  it("cada término de «No usar» está en la lista o en las excepciones", () => {
    const missing = noUsarTerms().filter((term) => !EXCEPTIONS.some((e) => e.toLowerCase() === term.toLowerCase()) && bannedIn(term, "es").length === 0);
    expect(missing).toEqual([]);
  });

  it("ningún término de la lista choca con el término aprobado del mismo concepto", () => {
    for (const approved of ["versión corregida", "Mientras tanto", "Sin datos", "en CISA KEV", "alertas vigentes", "alertas con novedad hoy", "evaluaciones con alerta por día", "CVE revisadas", "Fecha límite de KEV"]) {
      expect({ approved, hits: bannedIn(approved, "es") }).toEqual({ approved, hits: [] });
    }
    for (const approved of ["fixed version", "Until you can update", "No data", "in CISA KEV", "current alerts", "alerts new or changed today", "alerting evaluations per day", "CVEs reviewed", "KEV due date"]) {
      expect({ approved, hits: bannedIn(approved, "en") }).toEqual({ approved, hits: [] });
    }
  });

  it("«alertas de hoy» y «today's alerts» no sirven de nombre de cifra", () => {
    for (const es of ["Ver las alertas de hoy", "Ninguna alerta de hoy", "estado de las fuentes, alertas del día", "una alerta del día"]) {
      expect({ es, hit: bannedIn(es, "es").length > 0 }).toEqual({ es, hit: true });
    }
    for (const en of ["View today's alerts", "View today’s alerts", "No today's alert", "the alerts of the day", "No alert today includes", "alert pages for today"]) {
      expect({ en, hit: bannedIn(en, "en").length > 0 }).toEqual({ en, hit: true });
    }
  });

  it("el detector de estados crudos salta con el valor de la API y no con la etiqueta", () => {
    expect(rawStates(["zzfuente-beta · unknown", "kev: partial"], "es")).toHaveLength(2);
    expect(rawStates(["zzfuente-beta · Sin datos", "zzfuente-alfa · Parcial"], "es")).toEqual([]);
    expect(rawStates(["zzfuente-alfa partial"], "en")).toHaveLength(1);
    expect(rawStates(["zzfuente-alfa Partial", "device type unknown"], "en")).toEqual([]);
  });

  it("CA-3: los tres nombres de cifra están en el glosario, en los dos idiomas", () => {
    const figures = rows(section("Cifras de alertas"));
    const names = figures.slice(1).map((r) => [r[1], r[2]].join(" | "));
    expect(names).toEqual([
      "**alertas vigentes** | **current alerts**",
      "**alertas con novedad hoy** | **alerts new or changed today**",
      "**evaluaciones con alerta por día** | **alerting evaluations per day**",
    ]);
  });
});

describe("diccionarios (todas las claves, también las que solo salen en un estado)", () => {
  it.each(["es", "en"] as const)("CA-1 · %s: ningún término vetado", (lang) => {
    const hits = Object.entries(DICT[lang])
      .map(([k, v]) => ({ k, terms: bannedIn(plain(v), lang) }))
      .filter((x) => x.terms.length);
    expect(hits).toEqual([]);
  });

  it.each(["es", "en"] as const)("CA-2 · %s: ninguna frase sobre la IA en presente", (lang) => {
    const hits = Object.entries(DICT[lang])
      .filter(([, v]) => aiInPresent(plain(v), lang))
      .map(([k]) => k);
    expect(hits).toEqual([]);
  });

  it.each(["es", "en"] as const)("CA-2 · %s: lo que cuenta un hecho del agente dice que es un ejemplo o que no está activo", (lang) => {
    const hits = AGENT_EVENT_KEYS.filter((k) => !SAYS_NOT_REAL[lang].test(plain(DICT[lang][k] ?? "")));
    expect(hits).toEqual([]);
  });

  it("la heurística no toma «categoría» ni «batería» por un futuro", () => {
    for (const present of ["El agente revisa cada categoría de la lista.", "El agente cambia la batería del equipo cada día."]) {
      expect({ present, hit: aiInPresent(present, "es") }).toEqual({ present, hit: true });
    }
    for (const planned of ["El agente revisará cada categoría de la lista.", "El agente podría revisar cada categoría de la lista."]) {
      expect({ planned, hit: aiInPresent(planned, "es") }).toEqual({ planned, hit: false });
    }
  });

  it("CA-3: la web usa los tres nombres de cifra", () => {
    const all = (lang: Lang) => Object.values(DICT[lang]).join("\n");
    for (const name of ["alertas vigentes", "alertas con novedad hoy", "evaluaciones con alerta por día"]) expect(all("es")).toContain(name);
    for (const name of ["current alerts", "alerts new or changed today", "alerting evaluations per day"]) expect(all("en").toLowerCase()).toContain(name);
  });
});

describe("CA-4: el H1 de Inicio es el del mensaje base", () => {
  it("es y en", () => {
    const h1 = (md: string) => /\*\*H1:\*\*\s*(.+)/.exec(md)?.[1].trim();
    expect(DICT.es["home.h1"]).toBe(h1(mensajeBase));
    expect(DICT.en["home.h1"]).toBe(h1(coreMessage));
  });
});

/** Monta una ruta y la deja en pantalla, con sus datos ya cargados. */
async function show(path: string, api: Record<string, unknown> = API): Promise<void> {
  // Una ruta con valor `undefined` responde 404 (sin documento del día).
  vi.stubGlobal("fetch", vi.fn(fakeFetch(Object.fromEntries(Object.entries(api).filter(([, v]) => v !== undefined)))));
  render(
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route path="*" element={<App />} />
      </Routes>
    </MemoryRouter>,
  );
  await screen.findByRole("heading", { level: 1 }, { timeout: 15_000 });
  await waitFor(() => expect(document.body.textContent ?? "").not.toMatch(LOADING), { timeout: 15_000 });
}

/** «alerta» o «alertas» sin más: ni «evaluaciones con alerta» ni un nombre de cifra del glosario. */
const BARE_ALERTS = /(?<!evaluaci(ón|ones) con )(?<![\p{L}])alertas?(?![\p{L}])(?! (con novedad|vigentes))/iu;

describe("CA-3: el título que pinta una cifra lleva su nombre del glosario", () => {
  it("Tendencias: cada cifra de funnel.alerted y sus desgloses son evaluaciones con alerta", async () => {
    await show("/tendencias");
    const figure = (id: string) => document.querySelector<HTMLElement>(`[data-chart="${id}"]`)!;
    await waitFor(() => expect(figure("ondas")).toHaveAttribute("data-status", "real"));
    const heading = (id: string) => figure(id).querySelector("h2,h3,figcaption")!.textContent ?? "";
    for (const id of ["ondas", "anio", "ranking", "radar"]) {
      expect({ id, text: heading(id) }).toEqual({ id, text: expect.stringMatching(/evaluaciones con alerta/i) });
    }
    const summary = screen.getByTestId("trends-summary").textContent ?? "";
    expect(summary).toContain("3 evaluaciones con alerta");
    const texts = [summary, screen.getByTestId("year-summary").textContent ?? "", ...[...document.querySelectorAll("th, caption")].map((e) => e.textContent ?? "")];
    expect(texts.filter((x) => BARE_ALERTS.test(x))).toEqual([]);
  });

  it("Hoy: el título de la lista dice «alertas con novedad hoy»", async () => {
    await show("/hoy");
    expect(screen.getAllByRole("heading", { level: 2 }).map((h) => h.textContent).join(" | ")).toMatch(/alertas? con novedad hoy/i);
  });

  it("Inicio: las tarjetas, los tipos y la firma dicen «con novedad hoy»; la serie dice qué es la columna de hoy", async () => {
    await show("/");
    // El título de espera ya dice «con novedad hoy»: se espera al del día, con sus alertas.
    await waitFor(() => expect(document.getElementById("h-hoy")).toHaveTextContent("con novedad hoy, por urgencia"));
    const text = document.body.textContent ?? "";
    expect(text).toContain("Alertas con novedad hoy por tipo de equipo");
    expect(text).toContain("Evaluaciones con alerta por día, últimos 30 días; hoy, alertas con novedad hoy");
    expect(screen.getByTestId("signature")).toHaveTextContent("alertas con novedad hoy");
    // El globo de la columna de hoy (la escena 3D no se monta en jsdom) no la llama «evaluaciones».
    expect(DICT.es["home.days3d.todayAlerts"]).toContain("con novedad hoy");
    expect(DICT.en["home.days3d.todayAlerts"]).toContain("new or changed today");
  });

  it("Inicio sin ninguna alerta vigente: lo dice así y no que no haya nada que actuar", async () => {
    await show("/", { ...API, "/v1/today/flow.json": undefined, "/v1/feed/alerts/changes": { ...CHANGES, entries: [] }, "/v1/feed/alerts/latest.json": { ...LATEST, alerts: [] } });
    await waitFor(() => expect(document.getElementById("h-hoy")).toHaveTextContent("Ninguna alerta vigente hoy"));
    const text = document.body.textContent ?? "";
    expect(text).toContain("El feed de alertas no tiene ninguna alerta vigente.");
    expect(text).not.toContain("nada que actuar");
    expect(text).toContain("Las alertas sin tipo de equipo conocido salen en «Sin clasificar».");
  });

  it("En vivo: la cifra de «Decisiones» son alertas con novedad hoy", async () => {
    await show("/en-vivo");
    expect(document.getElementById("bay-dec")).toHaveTextContent(/alertas con novedad hoy/i);
  });
});

describe("En vivo con el agente apagado", () => {
  const off = structuredClone(flow11) as unknown as {
    controls: { id: string; state: string; events: number; evidence: string }[];
    cves: { agent: unknown }[];
    agent_day: { investigations: number; cost_usd: number; blocked_downgrades: number };
    in_progress: unknown[];
  };
  // Lo que publica la API con `VS_AGENT_ENABLED` sin poner (`src/vs/feed/today.py`, `controls`).
  const agentControls = ["CTL-001", "CTL-002", "CTL-003", "CTL-004", "CTL-006", "CTL-022", "CTL-028"];
  off.controls = off.controls.map((c) => (agentControls.includes(c.id) ? { id: c.id, state: "planned", events: 0, evidence: "agent_disabled" } : c));
  for (const c of off.cves) c.agent = null;
  off.in_progress = [];
  Object.assign(off.agent_day, { investigations: 0, cost_usd: 0, blocked_downgrades: 0 });

  it.each([
    ["con el documento del día", { ...API, "/v1/today/flow.json": off }],
    ["sin documento del día", { ...API, "/v1/today/flow.json": undefined }],
  ] as const)("%s, no hay tarjeta del agente (UI-VS-P6, V1) y nada dice que investiga", async (_name, api) => {
    await show("/en-vivo", api);
    expect(document.getElementById("bay-ag")).toBeNull();
    expect(document.body).not.toHaveTextContent(/en espera|Investigaciones hoy|El agente investiga/);
    // La escena, para quien no la ve, sigue diciendo que el agente no está activo.
    expect(screen.getByTestId("live-scene")).toHaveAttribute("aria-label", expect.stringContaining("todavía no está activo"));
  });
});

describe("fuentes sin datos y parciales: ningún estado crudo en lo pintado", () => {
  const flow = structuredClone(flow11) as unknown as { sources: unknown[]; source_runs: unknown[] };
  flow.sources = DEGRADED.map((s) => ({ ...s, runs: 1, unknown_windows: [] }));
  flow.source_runs = DEGRADED.map((s) => ({ source: s.name, status: s.status, started_at: s.since, finished_at: s.since, items_seen: 0, items_new: 0, error_class: null }));
  const head = { ...CHANGES, feed: "all", sources: DEGRADED };
  const withDoc = { ...API, "/v1/feed/all/changes": head, "/v1/today/flow.json": flow };
  const withoutDoc = { ...withDoc, "/v1/today/flow.json": undefined };

  const cases = (["es", "en"] as const).flatMap((lang) =>
    Object.entries(ROUTES[lang])
      .filter(([, path]) => !path.includes("VS-CVE"))
      .flatMap(([name, path]) => [
        { lang, name, path, mode: "con documento del día", api: withDoc },
        { lang, name, path, mode: "sin documento del día", api: withoutDoc },
      ]),
  );

  it.each(cases)("$lang · $name, $mode", async ({ lang, path, api }) => {
    await show(path, api);
    expect(rawStates(statePieces(document.body), lang)).toEqual([]);
  }, 40_000);

  // Sin esto las pruebas de arriba podrían pasar sin haber pintado ninguna fuente.
  it.each(["/fuentes", "/en/sources"])("%s pinta las fuentes de la prueba", async (path) => {
    await show(path, withDoc);
    const text = paintedBlocks(document.body).join("\n");
    for (const s of DEGRADED) expect(text).toContain(s.name);
  });
});

describe("las 10 rutas pintadas (CA-1 y CA-2)", () => {
  const cases = (["es", "en"] as const).flatMap((lang) =>
    Object.entries(ROUTES[lang]).flatMap(([name, path]) => [
      { lang, name, path, mode: "datos" },
      { lang, name, path: `${path}?ejemplo`, mode: "ejemplo" },
    ]),
  );

  it.each(cases)("$lang · $name ($mode)", async ({ lang, path, mode }) => {
    vi.stubGlobal("fetch", vi.fn(fakeFetch(API)));
    const { blocks, states } = await paint(path);
    // Cabecera, avisos y pie dan unos 17 bloques: con menos de 25 la pantalla no se ha pintado.
    expect(blocks.length).toBeGreaterThan(25);
    const banned = blocks.flatMap((b) => bannedIn(b, lang).map((term) => `${term} ← ${b.slice(0, 140)}`));
    expect(banned).toEqual([]);
    expect(rawStates(states, lang)).toEqual([]);
    // En «?ejemplo» se cuenta el documento de ejemplo, donde el agente sí actúa: cada uno de sus
    // textos dice que es un ejemplo (ver AGENT_EVENT_KEYS).
    if (mode === "datos") {
      const ai = blocks.filter((b) => aiInPresent(b, lang)).map((b) => b.slice(0, 160));
      expect(ai).toEqual([]);
    }
  }, 40_000);
});
