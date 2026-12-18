import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

// UI-VS-P0b · integración final, fase 2 (Inicio y Alertas/ficha). Cada prueba falla sin su arreglo.

type Table = Record<string, string>;
type Lang = "es" | "en";

const ROOT = resolve(process.cwd(), "..");
const read = (rel: string) => readFileSync(resolve(ROOT, rel), "utf8");

const mods = import.meta.glob<Table>(["../i18n/*.{es,en}.ts", "../i18n/es.ts", "../i18n/en.ts"], { import: "default", eager: true });
const DICT: Record<Lang, Table> = { es: {}, en: {} };
for (const [file, table] of Object.entries(mods)) Object.assign(DICT[/(^|[./])en\.ts$/.test(file) ? "en" : "es"], table);

/** Claves cuyo valor (sin marcas) casa con la expresión. */
const hits = (lang: Lang, re: RegExp, skip: (k: string) => boolean = () => false) =>
  Object.entries(DICT[lang]).filter(([k, v]) => !skip(k) && re.test(v)).map(([k]) => k);

const glosario = read("docs/copy/glosario.md");
const checkTable = glosario.slice(glosario.indexOf("## Comprobación automática"), glosario.indexOf("### Excepciones"));
const exceptions = glosario.slice(glosario.indexOf("### Excepciones"));

describe("P0b · tarea 1: un solo nombre para el agente en la ficha", () => {
  it("alert.ai.title es «El agente de IA» / «The AI agent»", () => {
    expect(DICT.es["alert.ai.title"]).toBe("El agente de IA");
    expect(DICT.en["alert.ai.title"]).toBe("The AI agent");
  });

  it("ningún diccionario usa el nombre antiguo", () => {
    expect(hits("es", /investigaci[oó]n con IA/i)).toEqual([]);
    expect(hits("en", /\bAI research\b/i)).toEqual([]);
  });

  it("el glosario vigila el nombre antiguo en la tabla comprobada y ya no lo trata como excepción", () => {
    expect(checkTable).toMatch(/`investigación con IA`/);
    expect(checkTable).toMatch(/`AI research`/);
    expect(exceptions).not.toMatch(/«Investigación con IA» sigue en la ficha/);
  });
});

describe("P0b · tarea 2: home.sim.agent", () => {
  it("el producto simulado no se llama «agente» (no es el agente de IA) y no tiene el acento perdido", () => {
    expect(DICT.es["home.sim.agent"]).not.toMatch(/agente|gestion/i);
    expect(DICT.en["home.sim.agent"]).not.toMatch(/agent/i);
    expect(DICT.es["home.sim.agent"]).toBe("herramienta de gestión remota");
    expect(DICT.en["home.sim.agent"]).toBe("remote management tool");
  });
});

describe("P0b · tarea 3: textos de Inicio", () => {
  it("un solo término para el estado de la API: «Responde» / «Up», nunca «estado OK»", () => {
    expect(DICT.es["home.kpi.sources.allOk"]).toBe("todas responden");
    expect(DICT.en["home.kpi.sources.allOk"]).toBe("all up");
    expect(DICT.es["home.month.ok"]).toBe("responde");
    expect(DICT.en["home.month.ok"]).toBe("up");
    expect(hits("es", /estado OK/i, (k) => !k.startsWith("home."))).toEqual([]);
    expect(hits("en", /OK status/i, (k) => !k.startsWith("home."))).toEqual([]);
  });

  it("el monitor no conoce inventario: «productos afectados», no «equipos afectados»", () => {
    expect(hits("es", /equipos? afectados?/i)).toEqual([]);
    expect(hits("en", /devices? affected/i)).toEqual([]);
    expect(DICT.es["home.hero.none"]).toBe("Ningún producto afectado hoy");
    expect(DICT.en["home.hero.none"]).toBe("No products affected today");
  });

  it("la cadencia no es «cada pocos minutos»: cada fuente tiene la suya", () => {
    expect(DICT.es["home.how.src.title"]).toBe("Leemos todas las fuentes, periódicamente");
    expect(DICT.en["home.how.src.title"]).toBe("We read every source on a schedule");
    expect(hits("es", /cada pocos minutos/i)).toEqual([]);
    expect(hits("en", /every few minutes/i)).toEqual([]);
  });

  it("nadie sabe que «nadie la usa»: se habla de probabilidad de uso", () => {
    expect(hits("es", /nadie (la )?usa/i)).toEqual([]);
    expect(hits("en", /(nobody|hardly anyone|no one) uses/i)).toEqual([]);
    expect(DICT.es["home.gravity.highScore"]).toBe("Nota alta, uso poco probable");
    expect(DICT.en["home.gravity.highScore"]).toBe("High score, use unlikely");
  });

  it("«Desde dónde se está atacando» se fue: no hay dato geográfico real", () => {
    expect(Object.keys(DICT.es).filter((k) => k.startsWith("home.globe."))).toEqual([]);
    expect(Object.keys(DICT.en).filter((k) => k.startsWith("home.globe."))).toEqual([]);
    expect(hits("es", /desde d[oó]nde se est[aá] atacando/i)).toEqual([]);
    expect(hits("en", /where attacks are coming from/i)).toEqual([]);
  });
});

describe("P0b · tarea 4: «Gravedad» no nombra la nota CVSS", () => {
  it("ninguna clave visible dice «gravedad» (es) ni «severity» (en), salvo la referencia técnica de la API", () => {
    const skip = (k: string) => k.startsWith("reference.") || k.startsWith("ref.");
    expect(hits("es", /gravedad/i, skip)).toEqual([]);
    expect(hits("en", /\bseverity\b/i, skip)).toEqual([]);
  });
});

describe("P0b · tarea 5: «productos con categoría» donde el dato es category IS NOT NULL", () => {
  it.each([
    "docs/copy/03-como-funciona.md",
    "docs/copy/00-mensaje-base.md",
    "docs/producto/00-propuesta-portal.md",
    "PLAN.md",
  ])("%s: las altas de KEV sin alerta previa hablan de productos con categoría", (f) => {
    const text = read(f);
    expect(text).not.toMatch(/altas (en|de) KEV[^\n|]*productos expuestos/i);
    expect(text).toMatch(/altas (en|de) KEV[^\n|]*productos con categoría/i);
  });
});

describe("P0b · tarea 6: el contrato del día usa los nombres de la pantalla", () => {
  it("«Avisos de hoy» y «Piden actuar» ya no están en today-flow-1.x.md", () => {
    const doc = read("docs/feed/today-flow-1.x.md");
    expect(doc).not.toMatch(/«Avisos de hoy»|«Piden actuar»/);
    expect(doc).toMatch(/«CVE revisadas hoy» \(total del día\) = `counts\.ingested`/);
    expect(doc).toMatch(/«Alertas con novedad hoy» = `discard_counts\.alerted`/);
  });
});

describe("P0b · tarea 7: el catálogo de pantallas lleva todas las claves home.* y alert.*", () => {
  const cat = { es: read("docs/copy/04-catalogo-pantallas.md"), en: read("docs/copy/en/04-screens.en.md") };
  it.each([
    ["es", "home."],
    ["es", "alert."],
    ["en", "home."],
    ["en", "alert."],
  ] as const)("%s · %s: cada clave tiene fila", (lang, prefix) => {
    const keys = Object.keys(DICT[lang]).filter((k) => k.startsWith(prefix));
    expect(keys.length).toBeGreaterThan(20);
    expect(keys.filter((k) => !cat[lang].includes(`\`${k}\``))).toEqual([]);
  });
  it.each([
    ["es", "home."],
    ["es", "alert."],
    ["en", "home."],
    ["en", "alert."],
  ] as const)("%s · %s: ninguna fila del catálogo sobra", (lang, prefix) => {
    const re = new RegExp(`^\\| \`(${prefix.replace(".", "\\.")}[\\w.]+)\``, "gm");
    const rows = [...cat[lang].matchAll(re)].map((m) => m[1]);
    const retired = cat[lang].slice(cat[lang].search(/### (Claves retiradas|Retired keys)/));
    expect(rows.filter((k) => !(k in DICT[lang]) && !retired.includes(`\`${k}\``))).toEqual([]);
  });
});

describe("P0b · tarea 8: captura de Hoy a 1280×800", () => {
  it("shots.spec.ts tiene el tamaño 1280×800 para Hoy", () => {
    const spec = readFileSync(resolve(process.cwd(), "e2e/shots.spec.ts"), "utf8");
    expect(spec).toMatch(/width: 1280, height: 800/);
    expect(spec).toMatch(/only: \/\^hoy\$\//);
  });
});
