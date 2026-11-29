/**
 * Nota base CVSS 3.x calculada desde el VECTOR, que es lo que publica el registro OSV
 * (`severity[].score`, p. ej. `CVSS:3.1/AV:N/AC:L/…`). La API no publica la nota.
 *
 * Fórmula de la especificación CVSS v3.1 (FIRST, sección 7), con su `Roundup`. Los vectores 3.0 usan
 * la misma fórmula (en 3.0 el redondeo era «hacia arriba a un decimal»: la diferencia solo aparece en
 * la cola de coma flotante). CVSS 2.0 y 4.0 devuelven `null`: el portal no inventa una nota.
 */

const AV: Record<string, number> = { N: 0.85, A: 0.62, L: 0.55, P: 0.2 };
const AC: Record<string, number> = { L: 0.77, H: 0.44 };
const UI: Record<string, number> = { N: 0.85, R: 0.62 };
const CIA: Record<string, number> = { H: 0.56, L: 0.22, N: 0 };

function prValue(pr: string, changed: boolean): number | undefined {
  if (pr === "N") return 0.85;
  if (pr === "L") return changed ? 0.68 : 0.62;
  if (pr === "H") return changed ? 0.5 : 0.27;
  return undefined;
}

/** `Roundup` de CVSS v3.1 (apéndice A): sin errores de coma flotante. */
export function roundup(x: number): number {
  const i = Math.round(x * 100000);
  return i % 10000 === 0 ? i / 100000 : (Math.floor(i / 10000) + 1) / 10;
}

export function cvss3BaseScore(vector: string): number | null {
  const m = /^CVSS:3\.[01]\/(.+)$/.exec(vector.trim());
  if (!m) return null;
  const parts = new Map<string, string>();
  for (const p of m[1].split("/")) {
    const [k, v] = p.split(":");
    if (!k || v === undefined || parts.has(k)) return null;
    parts.set(k, v);
  }
  const s = parts.get("S");
  if (s !== "U" && s !== "C") return null;
  const changed = s === "C";
  const av = AV[parts.get("AV") ?? ""];
  const ac = AC[parts.get("AC") ?? ""];
  const pr = prValue(parts.get("PR") ?? "", changed);
  const ui = UI[parts.get("UI") ?? ""];
  const c = CIA[parts.get("C") ?? ""];
  const i = CIA[parts.get("I") ?? ""];
  const a = CIA[parts.get("A") ?? ""];
  if ([av, ac, pr, ui, c, i, a].some((n) => n === undefined)) return null;
  const iss = 1 - (1 - c) * (1 - i) * (1 - a);
  const impact = changed ? 7.52 * (iss - 0.029) - 3.25 * (iss - 0.02) ** 15 : 6.42 * iss;
  const expl = 8.22 * av * ac * pr! * ui;
  if (impact <= 0) return 0;
  return changed ? roundup(Math.min(1.08 * (impact + expl), 10)) : roundup(Math.min(impact + expl, 10));
}

/** La primera nota 3.x calculable de `severity`; `null` si no hay ninguna. */
export function baseScoreOf(severity: { type: string; score: string }[] | undefined): number | null {
  for (const s of severity ?? []) {
    const n = cvss3BaseScore(s.score);
    if (n !== null) return n;
  }
  return null;
}
