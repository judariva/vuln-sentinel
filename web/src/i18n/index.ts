/**
 * Textos del portal por idioma (VS-I18N-1), sin dependencias.
 *
 * - Claves del catálogo (`docs/copy/04-catalogo-pantallas.md`). El español es la referencia: cada
 *   espacio de nombres tiene `x.es.ts` (con `as const`) y `x.en.ts`, que tiene que traer las mismas
 *   claves (`satisfies Messages<...>`): una clave que falte, o que sobre, hace fallar `tsc`.
 * - `t(key, vars)` está tipado: la clave es una unión de literales y las variables `{x}` del texto
 *   en español son obligatorias.
 * - Plurales con `Intl.PluralRules` y claves `.one`/`.other` (`tp`).
 * - Espacios de nombres por pantalla: el texto viaja con el bloque de JS que lo usa. `es.ts` (común
 *   y portada) va en el JS inicial; el de cada pantalla, en su bloque diferido. Cada módulo que usa
 *   claves de un espacio importa su registro (`import "@/i18n/today"`); un test lo comprueba.
 * - El inglés se carga con `import()`: no pesa nada en el portal en español.
 */
import es from "./es";

export type Lang = "es" | "en";
export const LANGS: readonly Lang[] = ["es", "en"];

/** Forma que tiene que tener la traducción de un espacio: las mismas claves, texto libre. */
export type Messages<T> = { readonly [K in keyof T]: string };

type Dicts = typeof es &
  typeof import("./shared.es").default &
  typeof import("./today.es").default &
  typeof import("./live.es").default &
  typeof import("./trends.es").default &
  typeof import("./alerts.es").default &
  typeof import("./transparency.es").default &
  typeof import("./howto.es").default &
  typeof import("./reference.es").default &
  typeof import("./sources.es").default;

export type Key = keyof Dicts & string;

/** Variables `{x}` de un texto. */
type VarsOf<S> = S extends `${string}{${infer V}}${infer R}` ? V | VarsOf<R> : never;
export type Vars = Record<string, string | number>;
/** Claves sin variables: las que se pueden guardar en tablas y pasar a `t` sin más. */
export type PlainKey = { [K in Key]: [VarsOf<Dicts[K]>] extends [never] ? K : never }[Key];
export type Args<K extends Key> = [VarsOf<Dicts[K]>] extends [never] ? [] : [vars: Record<VarsOf<Dicts[K]>, string | number>];

/** Claves con plural: las que tienen `.one` y `.other`. */
export type PluralKey = { [K in Key]: K extends `${infer B}.other` ? (`${B}.one` extends Key ? B : never) : never }[Key];
type PluralArgs<B extends PluralKey> = [Exclude<VarsOf<Dicts[`${B}.other` & Key]> | VarsOf<Dicts[`${B}.one` & Key]>, "n">] extends [never]
  ? []
  : [vars: Record<Exclude<VarsOf<Dicts[`${B}.other` & Key]> | VarsOf<Dicts[`${B}.one` & Key]>, "n">, string | number>];

type Table = Record<string, string>;
type Loader = () => Promise<{ default: Table }>;

const tables: Record<Lang, Table> = { es: { ...es }, en: {} };
const loaders = new Map<string, Loader>();
const loadedEn = new Set<string>();
let lang: Lang = "es";
const listeners = new Set<() => void>();
let inflight: Promise<void> | null = null;

/** En los tests, una clave que falta rompe; en el portal, cae al español y, si tampoco, a la clave. */
const STRICT = import.meta.env.MODE === "test";

/** Registra un espacio de nombres: su español (ya en el bloque) y cómo cargar el inglés. */
export function register(ns: string, esTable: Table, loadEn: Loader): void {
  Object.assign(tables.es, esTable);
  loaders.set(ns, loadEn);
  if (lang === "en" && !loadedEn.has(ns)) void ready();
}

register("common", es, () => import("./en"));

async function loadEn(): Promise<void> {
  const todo = [...loaders].filter(([ns]) => !loadedEn.has(ns));
  if (!todo.length) return;
  const mods = await Promise.all(todo.map(([, load]) => load()));
  todo.forEach(([ns], i) => {
    Object.assign(tables.en, mods[i].default);
    loadedEn.add(ns);
  });
}

const pending = () => lang === "en" && [...loaders.keys()].some((ns) => !loadedEn.has(ns));

/**
 * Espera a que el idioma activo tenga cargados todos los espacios registrados. Repite mientras
 * quede alguno: un bloque de JS registra varios espacios seguidos, y la carga que arrancó el
 * primero no incluye los que se registran mientras está en curso (en el build salía en español).
 */
export async function ready(): Promise<void> {
  while (pending()) {
    inflight ??= loadEn().finally(() => {
      inflight = null;
      emit();
    });
    await inflight;
  }
}

function emit() {
  for (const l of listeners) l();
}

/** Cambia el idioma activo. En español no hay nada que cargar: el cambio es inmediato. */
export async function setLang(next: Lang): Promise<void> {
  if (next === "en") await loadEn();
  if (lang === next) return;
  lang = next;
  emit();
}

export function getLang(): Lang {
  return lang;
}

export function subscribe(fn: () => void): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

/** Idioma de una ruta: `/en` y `/en/...` son inglés; el resto, español. */
export function langOf(pathname: string): Lang {
  return pathname === "/en" || pathname.startsWith("/en/") ? "en" : "es";
}

/** Locale de `Intl` para cada idioma. */
export const LOCALE: Record<Lang, string> = { es: "es-ES", en: "en-GB" };

export function locale(): string {
  return LOCALE[lang];
}

const numFmt = new Map<string, Intl.NumberFormat>();

/** Número con el formato del idioma activo (`1234` y `12.345` en es; `1,234` en en). */
export function fmtNum(n: number, opts?: Intl.NumberFormatOptions): string {
  const k = `${lang}|${JSON.stringify(opts ?? {})}`;
  let f = numFmt.get(k);
  if (!f) numFmt.set(k, (f = new Intl.NumberFormat(locale(), opts)));
  return f.format(n);
}

/** Día del calendario: `29-11-2026` en es, `2026-11-29` en en (catálogo de textos). */
export function fmtDay(day: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(day);
  if (!m) return day;
  return lang === "en" ? `${m[1]}-${m[2]}-${m[3]}` : `${m[3]}-${m[2]}-${m[1]}`;
}

/** Fecha con nombres de día o mes, en UTC y en el idioma activo. */
export function fmtDate(d: Date, opts: Intl.DateTimeFormatOptions): string {
  return d.toLocaleDateString(locale(), { timeZone: "UTC", ...opts });
}

function lookup(key: string): string {
  const s = tables[lang][key] ?? (lang === "en" && !STRICT ? tables.es[key] : undefined);
  if (s !== undefined) return s;
  if (STRICT) throw new Error(`i18n: falta la clave «${key}» en «${lang}» (¿falta importar su espacio de nombres?)`);
  return key;
}

/** Texto de una clave sin rellenar las variables (para `rt`, que separa antes las marcas). */
export function raw(key: Key): string {
  return lookup(key);
}

export function fill(s: string, vars?: Vars): string {
  if (!vars) return s;
  return s.replace(/\{(\w+)\}/g, (all, v: string) => {
    const x = vars[v];
    return x === undefined ? all : typeof x === "number" ? fmtNum(x) : x;
  });
}

/** Texto de una clave en el idioma activo, con sus variables (los números, con formato del idioma). */
export function t<K extends Key>(key: K, ...args: Args<K>): string {
  return fill(lookup(key), args[0] as Vars | undefined);
}

/** Igual que `t`, para claves que se calculan (`level.${l}.name`). Falla en tests si no existe. */
export function tk(key: string, vars?: Vars): string {
  return fill(lookup(key), vars);
}

const plural = new Map<Lang, Intl.PluralRules>();

/** Plural: `${base}.one` u `${base}.other` según `Intl.PluralRules`; `{n}` sale con formato. */
export function tp<B extends PluralKey>(base: B, n: number, ...args: PluralArgs<B>): string {
  let r = plural.get(lang);
  if (!r) plural.set(lang, (r = new Intl.PluralRules(locale())));
  const form = r.select(n) === "one" ? "one" : "other";
  return fill(lookup(`${base}.${form}`), { ...(args[0] as Vars | undefined), n });
}

/**
 * Objeto de etiquetas que se leen al usarlas: `LABEL[x]` da el texto del idioma activo. Sirve para
 * las tablas de etiquetas de módulo (`DEVICE_KIND_LABEL`, `LEVEL_ACTION`) sin cambiar quién las usa.
 */
export function labels<T extends string>(keys: Record<T, PlainKey>): Record<T, string> {
  const o = {} as Record<T, string>;
  for (const k of Object.keys(keys) as T[]) Object.defineProperty(o, k, { enumerable: true, get: () => lookup(keys[k]) });
  return o;
}

/** Solo para tests: todas las tablas cargadas de un idioma. */
export async function allMessages(l: Lang): Promise<Table> {
  if (l === "en") await loadEn();
  return { ...tables[l] };
}
