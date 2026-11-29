#!/usr/bin/env node
/**
 * Presupuestos del build (T8b, ADR-0024). Lee `dist/.vite/manifest.json`, mide en gzip y falla
 * (código 1) si se pasan:
 *
 * - JS inicial sin 3D: la entrada y todo lo que importa de forma estática.
 * - Bloque 3D: lo que añade la escena (`FunnelScene.tsx`) y sus importaciones estáticas, sin lo
 *   que ya está en el inicial.
 * - En vivo (ADR-0028): lo que añade `pages/Live.tsx` (motor de escena incluido), sin lo inicial.
 * - Portada 3D (VS-FRONT-5): lo que añaden las escenas three de la portada (`HOME3D_SRC`), sin lo
 *   inicial. Mientras ese bloque no exista, se informa y no falla.
 * - Fuentes (VS-FRONT-5): Geist y Geist Mono, los `woff2` del subconjunto latino que descarga una
 *   página en español (ya van comprimidos: se mide su tamaño tal cual).
 *
 * Presupuestos aprobados por Juan el 2026-11-29 (fase 0 de VS-FRONT-5): JS inicial 250, portada 3D
 * 160, En vivo 175 con three y fuentes 60, en KB.
 *
 * Uso: `node scripts/check-budgets.mjs [dist]`.
 */
import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { gzipSync } from "node:zlib";
import { isMain } from "./is-main.mjs";

const KB = 1024;
export const BUDGETS = { initialKb: 250, sceneKb: 400, liveKb: 175, home3dKb: 160, fontsKb: 60 };
const SCENE_SRC = "src/components/funnel/FunnelScene.tsx";
/** «En vivo» (ADR-0028): motor y pantalla en un bloque aparte; con three, como mucho 175 KB gzip. */
const LIVE_SRC = "src/pages/Live.tsx";
/** Escenas three de la portada, cargadas con `lazy()` (VS-FRONT-5, tramo 2). */
export const HOME3D_SRC = "src/home/Scenes3D.tsx";
/** Subconjunto latino de las fuentes (el que pide una página en español). */
const FONT_FILE = /^geist(-mono)?-latin-wght-normal-.*\.woff2$/;

export function closure(manifest, keys) {
  const seen = new Set();
  const stack = [...keys];
  while (stack.length) {
    const k = stack.pop();
    if (seen.has(k) || !manifest[k]) continue;
    seen.add(k);
    stack.push(...(manifest[k].imports ?? []));
  }
  return seen;
}

export function measure(dist) {
  const manifest = JSON.parse(readFileSync(path.join(dist, ".vite", "manifest.json"), "utf8"));
  const entries = Object.keys(manifest).filter((k) => manifest[k].isEntry);
  if (entries.length === 0) throw new Error("el manifiesto no tiene entrada");
  const initial = closure(manifest, entries);
  // El embudo R3F de Hoy salió en el tramo 3 de VS-FRONT-5 (ADR-0024, enmienda): si el bloque ya no
  // existe, se informa y no falla; si existe, sigue teniendo que ser diferido y caber.
  let scene = null;
  if (manifest[SCENE_SRC]) {
    if (!manifest[SCENE_SRC].isDynamicEntry) throw new Error("la escena 3D no se carga de forma dinámica (lazy)");
    if (initial.has(SCENE_SRC)) throw new Error("la escena 3D está en el JS inicial");
    scene = [...closure(manifest, [SCENE_SRC])].filter((k) => !initial.has(k));
  }
  if (!manifest[LIVE_SRC]?.isDynamicEntry) throw new Error(`«En vivo» (${LIVE_SRC}) no es un bloque aparte cargado de forma dinámica`);
  if (initial.has(LIVE_SRC)) throw new Error("«En vivo» está en el JS inicial");
  const live = [...closure(manifest, [LIVE_SRC])].filter((k) => !initial.has(k));

  const gz = (keys) =>
    [...keys]
      .map((k) => manifest[k].file)
      .filter((f) => f.endsWith(".js"))
      .reduce((n, f) => n + gzipSync(readFileSync(path.join(dist, f)), { level: 9 }).length, 0);

  let home3d = null;
  if (manifest[HOME3D_SRC]) {
    if (!manifest[HOME3D_SRC].isDynamicEntry) throw new Error(`la portada 3D (${HOME3D_SRC}) no se carga de forma dinámica (lazy)`);
    if (initial.has(HOME3D_SRC)) throw new Error("la portada 3D está en el JS inicial");
    home3d = [...closure(manifest, [HOME3D_SRC])].filter((k) => !initial.has(k));
  }
  // three no siempre sale en un bloque con nombre propio: se busca su firma en el código inicial.
  const threeInInitial = [...initial]
    .map((k) => manifest[k].file)
    .filter((f) => f.endsWith(".js"))
    .some((f) => readFileSync(path.join(dist, f), "utf8").includes("THREE.WebGLRenderer"));
  if (threeInInitial) throw new Error("three está en el JS inicial");

  const assets = path.join(dist, "assets");
  const fonts = readdirSync(assets).filter((f) => FONT_FILE.test(f));
  const fontBytes = fonts.reduce((n, f) => n + statSync(path.join(assets, f)).size, 0);

  return {
    initialKb: gz(initial) / KB,
    sceneKb: scene ? gz(scene) / KB : null,
    liveKb: gz(live) / KB,
    home3dKb: home3d ? gz(home3d) / KB : null,
    fontsKb: fontBytes / KB,
    initialFiles: [...initial].map((k) => manifest[k].file),
    sceneFiles: scene ? scene.map((k) => manifest[k].file) : [],
    liveFiles: live.map((k) => manifest[k].file),
    home3dFiles: home3d ? home3d.map((k) => manifest[k].file) : [],
    fontFiles: fonts,
  };
}

function main() {
  const dist = path.resolve(process.argv[2] ?? "dist");
  const m = measure(dist);
  const rows = [
    ["JS inicial (sin 3D)", m.initialKb, BUDGETS.initialKb, m.initialFiles],
    ["Bloque 3D", m.sceneKb, BUDGETS.sceneKb, m.sceneFiles],
    ["En vivo (motor de escena)", m.liveKb, BUDGETS.liveKb, m.liveFiles],
    ["Portada 3D", m.home3dKb, BUDGETS.home3dKb, m.home3dFiles],
    ["Fuentes (woff2 latino, ya comprimido)", m.fontsKb, BUDGETS.fontsKb, m.fontFiles],
  ];
  if (m.fontFiles.length === 0) {
    console.error("MAL Fuentes: el build no lleva Geist ni Geist Mono.");
    process.exit(1);
  }
  let ok = true;
  for (const [name, kb, max, files] of rows) {
    if (kb === null) {
      console.log(`--  ${name}: no hay bloque (máximo ${max})`);
      continue;
    }
    const pass = kb <= max;
    ok &&= pass;
    console.log(`${pass ? "OK " : "MAL"} ${name}: ${kb.toFixed(1)} KB${name.startsWith("Fuentes") ? "" : " gzip"} (máximo ${max}) · ${files.join(", ")}`);
  }
  if (!ok) {
    console.error("Presupuesto superado.");
    process.exit(1);
  }
}

if (isMain(import.meta.url)) main();
