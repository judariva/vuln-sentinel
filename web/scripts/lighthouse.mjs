#!/usr/bin/env node
/**
 * Lighthouse sobre el build (T8b; umbrales de T8c, ADR-0024). Arranca la API de T6 con fixtures
 * sirviendo `dist` en 127.0.0.1 (como la prueba de humo), pasa Lighthouse (CLI fijada, con el
 * Chromium de Playwright) por las 5 pantallas en los perfiles móvil y escritorio, toma la MEDIANA
 * de 3 pasadas por pantalla y perfil, deja un resumen JSON y falla si no se cumplen los umbrales.
 *
 * Umbrales (decisión de Juan, T8c): móvil ≥ 90 en Detalle, Fuentes y Administración y ≥ 85 en Hoy
 * y Métricas; escritorio ≥ 90 en las 5. La medida que vale es la de CI (máquina estable); en WSL
 * solo orienta.
 *
 * Calibración de la CPU (UI-VS-P0, tarea 11). La nota de rendimiento depende de la máquina: la ficha
 * sacaba 93 en `main` (benchmarkIndex ~2800) y 88-90 en un PR (~2100), con la misma página. Lighthouse
 * expresa la ralentización de CPU respecto a la máquina que mide (`cpuSlowdownMultiplier`, 4× por
 * defecto en móvil, 1× en escritorio), así que en una máquina más lenta el mismo 4× ralentiza de más.
 * Aquí se mide el `benchmarkIndex` de la máquina una vez, antes de las pasadas, y se escala el
 * multiplicador para que el dispositivo emulado sea siempre el mismo:
 *
 *     multiplicador = base_del_perfil × benchmarkIndex / BENCHMARK_REF
 *
 * acotado entre un suelo por perfil (móvil 3×, escritorio 1×) y 10×. El suelo impide que una máquina
 * lenta o una lectura con ruido quite el throttling: como mucho se relaja un 25 % en móvil y nada en
 * escritorio. El índice es la mediana de tres lecturas, y si toca el suelo se avisa en el log.
 *
 * `base_del_perfil` es el de Lighthouse (móvil 4, escritorio 1) y `BENCHMARK_REF` = 2800, el índice del
 * ejecutor de `main`: en él el multiplicador es el de siempre y el emulado queda en 2800 / 4 = 700, dentro
 * de la gama «móvil de nivel medio» (125-800) de la tabla de Lighthouse. Un ejecutor más lento (2100)
 * recibe 3× en vez de 4×. Fuentes:
 * - Lighthouse, `docs/throttling.md`, «Benchmarking CPU Power» y «Calibrating the CPU slowdown»:
 *   https://github.com/GoogleChrome/lighthouse/blob/main/docs/throttling.md#calibrating-the-cpu-slowdown
 *   (el `benchmarkIndex` aproxima la CPU del anfitrión; en una máquina más débil se baja el 4× por defecto;
 *   la tabla da 4× con rango 2-10 de escritorio de gama alta a móvil de nivel medio).
 * - Lighthouse, `docs/variability.md`, sobre la variabilidad entre máquinas:
 *   https://github.com/GoogleChrome/lighthouse/blob/main/docs/variability.md
 * Los umbrales no cambian. `VS_PERF_CALIBRATE=0` lo desactiva (multiplicadores por defecto) y
 * `VS_PERF_BENCHMARK_INDEX=<n>` fija el índice sin medirlo. `summary.json` lleva `calibration` y, en
 * cada fila, `cpuSlowdown`.
 *
 * Uso: `npm run build && npm run perf [-- dir_de_salida]`. Los informes y `summary.json` van a ese
 * directorio (por defecto `../local/tmp/lighthouse`, ignorado por git).
 *
 * Variables (todas opcionales):
 * - `VS_PERF_PROFILES`: `mobile,desktop` (por defecto) o uno de los dos.
 * - `VS_PERF_RUNS`: pasadas por pantalla (3).
 * - `VS_PERF_VOLUME`: CVE sintéticas extra del fixture (0 = montaje base, como T8b).
 * - `VS_PERF_CHROME_FLAGS`: banderas extra del navegador, separadas por espacios. Siempre va
 *   `--enable-unsafe-swiftshader`: sin GPU hay WebGL, pero por software.
 * - `VS_PERF_FORCED=0`: no hacer la medida extra de Hoy móvil con la escena forzada.
 * - `VS_PERF_SCREENS`: pantallas a medir, por `slug` y separadas por comas (por defecto, todas). La
 *   CI lanza una pantalla por job, en paralelo (VS-CI-1).
 * - `VS_PERF_CONFIRM`: pasadas de confirmación (por defecto, igual a `VS_PERF_RUNS`: sin
 *   confirmación). Con `VS_PERF_RUNS=1 VS_PERF_CONFIRM=3`, si la pasada única no llega al umbral, se
 *   completan hasta 3 y vale la mediana: el mismo criterio que en `main`, con el mismo umbral.
 * - `VS_PERF_PASS_TIMEOUT_S`: tope de cada pasada de Lighthouse en segundos (90). Una página que
 *   nunca se queda quieta falla aquí, con su nombre, en vez de agotar el tiempo del job. Medido en
 *   CI el 29-11: una pasada normal tarda ~11 s y la más lenta que pasa (En vivo), ~54 s.
 * - `VS_PERF_FAIL_FAST=1`: para en el primer fallo (ya confirmado) sin medir lo que queda. En PR,
 *   para avisar antes; en `main` y de noche se mide todo.
 *
 * Escena o SVG (T8d, decisión de Juan): con WebGL por software (SwiftShader en CI, sin GPU) Hoy se
 * queda en SVG, como lo vería una persona sin GPU, y eso es lo que se mide con umbral. `summary.json`
 * anota en cada fila de Hoy con qué se midió (`render`: `escena 3D` o `SVG`). Además, si el perfil
 * móvil está incluido, se mide Hoy móvil con `?escena=forzar` (parámetro de prueba): solo como dato,
 * en `forced`, **sin umbral**.
 */
import { spawn, spawnSync } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { chromium } from "@playwright/test";
import { isMain } from "./is-main.mjs";

const LIGHTHOUSE = "lighthouse@13.6.0";
const PORT = Number(process.env.VS_PERF_PORT ?? 8788);
const BASE = `http://127.0.0.1:${PORT}`;
const CDP_PORT = Number(process.env.VS_PERF_CDP_PORT ?? 9333);
const RUNS = Number(process.env.VS_PERF_RUNS ?? 3);
const VOLUME = Number(process.env.VS_PERF_VOLUME ?? 0);
const PROFILES = (process.env.VS_PERF_PROFILES ?? "mobile,desktop").split(",").map((p) => p.trim());
// SwiftShader (WebGL por software) solo entra si no hay GPU. El portal lo detecta y se queda en SVG;
// la medida forzada lo usa para pintar la escena sin GPU.
const CHROME_FLAGS = ["--enable-unsafe-swiftshader", ...(process.env.VS_PERF_CHROME_FLAGS ?? "").split(/\s+/).filter(Boolean)];
const FORCED = process.env.VS_PERF_FORCED !== "0";
const CONFIRM = Math.max(RUNS, Number(process.env.VS_PERF_CONFIRM ?? RUNS));
const PASS_TIMEOUT_MS = Number(process.env.VS_PERF_PASS_TIMEOUT_S ?? 90) * 1000;
const FAIL_FAST = process.env.VS_PERF_FAIL_FAST === "1";
const CALIBRATE = process.env.VS_PERF_CALIBRATE !== "0";
/** `benchmarkIndex` del ejecutor de `main` (la ficha, 93): con él, el multiplicador de cada perfil es el de Lighthouse. */
export const BENCHMARK_REF = 2800;
/** Multiplicador de CPU de Lighthouse sin calibrar: móvil 4×, escritorio 1× (`--preset=desktop`). */
const BASE_SLOWDOWN = { mobile: 4, desktop: 1 };
/** Suelo por perfil: nunca menos de esto, por lenta que sea la máquina. Techo común: 10×. */
const SLOWDOWN_FLOOR = { mobile: 3, desktop: 1 };
const SLOWDOWN_CEIL = 10;
/** Lecturas del índice; se usa la mediana. */
const CALIBRATION_READS = 3;
/** Parámetro de prueba del portal (`web/src/lib/capabilities.ts`): carga la escena aunque no haya GPU. */
const FORCE_QUERY = "?escena=forzar";
const ROOT = path.resolve(import.meta.dirname, "..", "..");
const OUT = path.resolve(process.argv[2] ?? path.join(ROOT, "local", "tmp", "lighthouse"));

const SCREENS = [
  { slug: "portada", path: "/" },
  { slug: "hoy", path: "/hoy" },
  // Lista de alertas (VS-FRONT-IA-2, punto 12).
  { slug: "alertas", path: "/alertas" },
  { slug: "detalle", path: "/alertas/VS-CVE-2099-1001" },
  { slug: "tendencias", path: "/tendencias" },
  // Antes «metricas» (`/metricas` redirige aquí, VS-FRONT-IA-1).
  { slug: "transparencia", path: "/transparencia" },
  { slug: "como-funciona", path: "/como-funciona" },
  // VS-NAV-1: `/fuentes` redirige a En vivo (ya medida) y Gestión sale del portal público.
  { slug: "documentacion", path: "/docs" },
  // Referencia de la API (VS-DOCREF-1): la pantalla con más DOM.
  { slug: "referencia", path: "/docs/referencia" },
  { slug: "en-vivo", path: "/en-vivo" },
];

/** Pantallas de `VS_PERF_SCREENS` (todas si no se da). Un slug desconocido es un error, no un verde. */
export function selectScreens(value) {
  if (!value?.trim()) return SCREENS;
  const wanted = value.split(",").map((s) => s.trim()).filter(Boolean);
  const unknown = wanted.filter((w) => !SCREENS.some((s) => s.slug === w));
  if (unknown.length) throw new Error(`pantalla desconocida: ${unknown.join(", ")}`);
  return SCREENS.filter((s) => wanted.includes(s.slug));
}

/**
 * Rendimiento mínimo por perfil y pantalla (T8c; «En vivo», los de Hoy, ADR-0028; la portada, los
 * de Hoy, y Tendencias, los de Métricas, ADR-0030).
 */
export const THRESHOLDS = {
  mobile: { portada: 85, hoy: 85, alertas: 90, detalle: 90, tendencias: 85, transparencia: 85, "como-funciona": 90, documentacion: 90, referencia: 90, "en-vivo": 85 },
  desktop: { portada: 90, hoy: 90, alertas: 90, detalle: 90, tendencias: 90, transparencia: 90, "como-funciona": 90, documentacion: 90, referencia: 90, "en-vivo": 90 },
};

/**
 * Multiplicador de CPU de un perfil para una máquina de `benchmarkIndex` dado: el del perfil escalado
 * por lo rápida que es respecto al ejecutor de referencia. Sin índice válido, el de Lighthouse.
 */
/** Mediana de una lista de números (vacía: 0). */
export function median(xs) {
  const v = [...xs].sort((a, b) => a - b);
  if (!v.length) return 0;
  const k = Math.floor(v.length / 2);
  return v.length % 2 ? v[k] : Math.round((v[k - 1] + v[k]) / 2);
}

export function cpuSlowdown(profile, benchmarkIndex) {
  const base = BASE_SLOWDOWN[profile];
  if (base === undefined) throw new Error(`perfil desconocido: ${profile}`);
  if (!Number.isFinite(benchmarkIndex) || benchmarkIndex <= 0) return base;
  const m = (base * benchmarkIndex) / BENCHMARK_REF;
  return Math.round(Math.min(SLOWDOWN_CEIL, Math.max(SLOWDOWN_FLOOR[profile], m)) * 100) / 100;
}

async function waitFor(url, ms = 60_000) {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    try {
      if ((await fetch(url)).ok) return;
    } catch {
      /* todavía no */
    }
    await new Promise((r) => setTimeout(r, 500));
  }
  throw new Error(`el servidor no respondió en ${url}`);
}

/** ¿Pidió la página el bloque de la escena 3D? (sin GPU o sin WebGL no se pide y se mide el SVG). */
function sceneLoaded(report) {
  const items = report.audits["network-requests"]?.details?.items ?? [];
  return items.some((i) => /FunnelScene-/.test(i.url ?? ""));
}

/** Multiplicadores de CPU por perfil, fijados en `main()` tras medir la máquina (vacío = los de Lighthouse). */
const slowdown = {};

function lighthouse(url, profile, out) {
  const r = spawnSync(
    "npx",
    [
      "--yes",
      LIGHTHOUSE,
      url,
      "--hostname=127.0.0.1",
      `--port=${CDP_PORT}`,
      "--only-categories=performance,accessibility",
      ...(profile === "desktop" ? ["--preset=desktop"] : []),
      ...(slowdown[profile] !== undefined ? [`--throttling.cpuSlowdownMultiplier=${slowdown[profile]}`] : []),
      "--output=json",
      `--output-path=${out}`,
      "--quiet",
    ],
    { stdio: ["ignore", "ignore", "inherit"], timeout: PASS_TIMEOUT_MS, killSignal: "SIGKILL" },
  );
  if (r.error?.code === "ETIMEDOUT") {
    throw new Error(`Lighthouse no terminó en ${PASS_TIMEOUT_MS / 1000} s en ${url} (${profile}): la página no se queda quieta`);
  }
  if (r.status !== 0) throw new Error(`Lighthouse falló en ${url} (${profile})`);
  return JSON.parse(readFileSync(out, "utf8"));
}

/** Pasadas de Lighthouse sobre `url` hasta tener `n` en `reports` (las que ya hay se conservan). */
function collect(url, profile, dir, slug, n, reports = []) {
  while (reports.length < n) {
    reports.push(lighthouse(url, profile, path.join(dir, `${slug}-${reports.length + 1}.json`)));
  }
  return reports;
}

/**
 * Fila de la pasada mediana por rendimiento (Lighthouse varía de una pasada a otra). En Hoy anota
 * si se midió la escena 3D o el SVG.
 */
function summarize(collected, profile, slug) {
  const reports = [...collected].sort((a, b) => a.categories.performance.score - b.categories.performance.score);
  const report = reports[Math.floor(reports.length / 2)];
  const m = (id) => report.audits[id]?.displayValue ?? "?";
  const scene3d = slug.startsWith("hoy") ? sceneLoaded(report) : undefined;
  return {
    profile,
    screen: slug,
    performance: Math.round(report.categories.performance.score * 100),
    accessibility: Math.round(report.categories.accessibility.score * 100),
    cpuSlowdown: slowdown[profile] ?? BASE_SLOWDOWN[profile],
    // benchmarkIndex: cuánto corre la CPU al medir (más alto, más rápida). Si baja mucho, la
    // máquina está ocupada y la puntuación no es comparable.
    runs: reports.map((x) => ({
      performance: Math.round(x.categories.performance.score * 100),
      benchmarkIndex: Math.round(x.environment?.benchmarkIndex ?? 0),
    })),
    scene3d,
    render: scene3d === undefined ? undefined : scene3d ? "escena 3D" : "SVG",
    fcp: m("first-contentful-paint"),
    lcp: m("largest-contentful-paint"),
    tbt: m("total-blocking-time"),
    cls: m("cumulative-layout-shift"),
    // Avisos de Lighthouse de la pasada mediana; p. ej., que la página no terminó de cargar en su
    // tiempo máximo (algo sigue animando o pidiendo red).
    warnings: report.runWarnings ?? [],
  };
}

/**
 * Mide `url` con `RUNS` pasadas. Si no llega al umbral y hay confirmación (`CONFIRM` > `RUNS`),
 * completa hasta `CONFIRM` pasadas y vale la mediana de todas, con el mismo umbral.
 */
function measure(url, profile, dir, slug, min = null) {
  const reports = collect(url, profile, dir, slug, RUNS);
  let row = summarize(reports, profile, slug);
  if (min !== null && row.performance < min && CONFIRM > RUNS) {
    console.log(`... ${profile} ${slug}: ${row.performance} < ${min} en ${RUNS} pasada(s); confirmo con ${CONFIRM}`);
    collect(url, profile, dir, slug, CONFIRM, reports);
    row = { ...summarize(reports, profile, slug), confirmed: true };
  }
  return row;
}

function line(row) {
  return (
    `${row.profile.padEnd(7)} ${row.screen.padEnd(15)} rendimiento ${row.performance} (pasadas ` +
    `${row.runs.map((r) => `${r.performance}@bi${r.benchmarkIndex}`).join(" ")}) · accesibilidad ${row.accessibility} · ` +
    `FCP ${row.fcp} · LCP ${row.lcp} · TBT ${row.tbt} · CLS ${row.cls}` +
    (row.render ? ` · con ${row.render}` : "") +
    ` · CPU ×${row.cpuSlowdown}` +
    (row.confirmed ? " · confirmada" : "") +
    row.warnings.map((w) => `\n     aviso de Lighthouse: ${w}`).join("")
  );
}

/**
 * Mide el `benchmarkIndex` de la máquina con una pasada de Lighthouse sin calibrar y fija los
 * multiplicadores de CPU de `PROFILES`. Fuera de las pasadas que valen: su nota no cuenta.
 */
function calibrate(screen, profiles, out) {
  const reference = BENCHMARK_REF;
  if (!CALIBRATE) return { enabled: false, reference };
  let benchmarkIndex = Number(process.env.VS_PERF_BENCHMARK_INDEX ?? NaN);
  const fixed = Number.isFinite(benchmarkIndex);
  if (!fixed) {
    const dir = path.join(out, "calibration");
    mkdirSync(dir, { recursive: true });
    const reads = [];
    for (let i = 0; i < CALIBRATION_READS; i++) {
      const report = lighthouse(`${BASE}${screen.path}`, "desktop", path.join(dir, `${screen.slug}-${i}.json`));
      reads.push(Math.round(report.environment?.benchmarkIndex ?? 0));
    }
    benchmarkIndex = median(reads);
    console.log(`calibración de CPU: lecturas del índice ${reads.join(", ")} → mediana ${benchmarkIndex}`);
  }
  const multipliers = {};
  for (const p of profiles) slowdown[p] = multipliers[p] = cpuSlowdown(p, benchmarkIndex);
  const floored = profiles.filter((p) => multipliers[p] === SLOWDOWN_FLOOR[p] && (BASE_SLOWDOWN[p] * benchmarkIndex) / reference < SLOWDOWN_FLOOR[p]);
  if (floored.length) console.warn(`AVISO: máquina lenta (índice ${benchmarkIndex}): ${floored.join(", ")} en el suelo; la nota puede salir por debajo de la real`);
  console.log(`calibración de CPU: benchmarkIndex ${benchmarkIndex}${fixed ? " (fijado)" : ""}, referencia ${reference} → ${Object.entries(multipliers).map(([p, m]) => `${p} ×${m}`).join(", ")}`);
  return { enabled: true, reference, benchmarkIndex, fixed, multipliers };
}

async function main() {
  for (const p of PROFILES) if (!THRESHOLDS[p]) throw new Error(`perfil desconocido: ${p}`);
  const screens = selectScreens(process.env.VS_PERF_SCREENS);
  mkdirSync(OUT, { recursive: true });
  const server = spawn(
    "uv",
    ["run", "python", "-m", "tests.portal_fixture", "--port", String(PORT), "--static", "web/dist", "--volume", String(VOLUME)],
    { cwd: ROOT, stdio: ["ignore", "ignore", "inherit"] },
  );
  // El navegador lo arranca este script y Lighthouse solo se conecta (`--port`): así no entra
  // chrome-launcher, que en WSL busca el Chrome de Windows aunque se le dé otra ruta.
  const profileDir = path.join(OUT, "profile");
  const browser = spawn(
    chromium.executablePath(),
    [
      "--headless=new",
      "--no-sandbox",
      `--remote-debugging-port=${CDP_PORT}`,
      `--user-data-dir=${profileDir}`,
      ...CHROME_FLAGS,
      "about:blank",
    ],
    { stdio: "ignore" },
  );
  const summary = {
    lighthouse: LIGHTHOUSE,
    runs: RUNS,
    confirm: CONFIRM,
    screens: screens.map((s) => s.slug),
    volume: VOLUME,
    chromeFlags: CHROME_FLAGS,
    thresholds: THRESHOLDS,
    calibration: null,
    results: [],
    // Hoy móvil con la escena forzada: solo dato, sin umbral (T8d).
    forced: null,
  };
  let failed = false;
  try {
    await waitFor(`${BASE}/v1/feed/alerts/latest.json`);
    await waitFor(`http://127.0.0.1:${CDP_PORT}/json/version`);
    summary.calibration = calibrate(screens[0], PROFILES, OUT);
    measuring: for (const profile of PROFILES) {
      const dir = path.join(OUT, profile);
      mkdirSync(dir, { recursive: true });
      for (const s of screens) {
        const min = THRESHOLDS[profile][s.slug];
        const row = { ...measure(`${BASE}${s.path}`, profile, dir, s.slug, min), min };
        row.pass = row.performance >= min;
        failed ||= !row.pass;
        summary.results.push(row);
        console.log(`${row.pass ? "OK " : "MAL"} ${line(row)} (mínimo ${min})`);
        if (failed && FAIL_FAST) {
          console.log("     VS_PERF_FAIL_FAST: paro en el primer fallo; lo que queda no se mide");
          break measuring;
        }
      }
    }
    if (!(failed && FAIL_FAST) && FORCED && PROFILES.includes("mobile") && screens.some((s) => s.slug === "hoy")) {
      const dir = path.join(OUT, "mobile");
      const row = measure(`${BASE}/hoy${FORCE_QUERY}`, "mobile", dir, "hoy-forzada");
      summary.forced = { ...row, query: FORCE_QUERY, threshold: null };
      console.log(`DATO ${line(row)} (escena forzada con ${FORCE_QUERY}; sin umbral)`);
      if (!row.scene3d) console.log("     ojo: la medida forzada no pidió la escena (¿sin WebGL?)");
    }
  } finally {
    browser.kill();
    server.kill();
    summary.failed = failed;
    writeFileSync(path.join(OUT, "summary.json"), JSON.stringify(summary, null, 2));
  }
  if (summary.results.length === 0) {
    console.error("Lighthouse no midió ninguna pantalla: no hay verde sin medidas.");
    process.exit(1);
  }
  if (failed) {
    console.error("Rendimiento por debajo del umbral en al menos una pantalla (ver summary.json).");
    process.exit(1);
  }
}

if (isMain(import.meta.url)) {
  main().catch((e) => {
    console.error(e);
    process.exit(1);
  });
}
