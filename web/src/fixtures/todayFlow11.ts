/**
 * Documento del día de EJEMPLO en 1.1.0 (contrato `docs/feed/today-flow-1.x.md`, VS-API-2): el de
 * `todayFlow.ts` más los campos nuevos (motivo de descarte, CVSS, EPSS, fabricante, producto y tipo
 * de equipo por CVE, y los recuentos del día entero). Determinista y con productos ficticios. No
 * cambia `exampleFlow()`, que usa En vivo tal cual.
 *
 * Los recuentos cuadran como en un documento real: `discard_counts` y `device_type_counts` suman
 * `counts.ingested`, y `discard_counts.alerted` es `A + B + C`.
 */
import type { DiscardReason, FlowCve, FlowDeviceType, TodayFlow } from "@/engine/contract";
import { DISCARD_REASONS, FLOW_DEVICE_TYPES } from "@/engine/contract";
import { exampleFlow, type ExampleOptions } from "@/fixtures/todayFlow";

const VENDORS = ["acme", "orbit", "nimbus", "ledger", "quark", "vela", "delta", "sirius"];
/** Tipo de equipo de cada producto de ejemplo de `todayFlow.ts` (mismo orden). */
const DEVICE_OF: Record<string, FlowDeviceType> = {
  "acme-httpd": "server",
  "orbit-gateway": "firewall_vpn",
  "nimbus-vpn": "firewall_vpn",
  "ledger-cms": "cloud",
  "quark-mail": "server",
  "vela-sso": "endpoint",
  "delta-proxy": "router",
  "sirius-db": "database",
};
/** Reparto de las CVE no listadas por tipo (pesos, como un día con más servidores que móviles). */
const DEVICE_WEIGHTS: [FlowDeviceType, number][] = [
  ["server", 30],
  ["cloud", 18],
  ["endpoint", 15],
  ["firewall_vpn", 11],
  ["router", 9],
  ["database", 7],
  ["mobile", 4],
  ["unknown", 6],
];
const NONE_REASONS: DiscardReason[] = ["not_exposed", "no_impact", "no_exploit_evidence", "not_eligible_old", "no_product"];

export function exampleFlow11(opts: ExampleOptions = {}): ReturnType<typeof exampleFlow> {
  const { doc, solutions } = exampleFlow(opts);
  let seed = 23;
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const discards = Object.fromEntries(DISCARD_REASONS.map((r) => [r, 0])) as Record<DiscardReason, number>;
  const devices = Object.fromEntries(FLOW_DEVICE_TYPES.map((t) => [t, 0])) as Record<FlowDeviceType, number>;
  const cves: FlowCve[] = doc.cves.map((c): FlowCve => {
    const product = solutions[c.id]?.product ?? null;
    const device = product ? (DEVICE_OF[product] ?? "unknown") : "unknown";
    const alerted = c.level_final !== "none";
    const reason: DiscardReason = alerted ? "alerted" : NONE_REASONS[Math.floor(rnd() * NONE_REASONS.length)];
    discards[reason]++;
    devices[device]++;
    const lv = c.level_final;
    const cvss = Math.round((lv === "A" ? 9 + rnd() : lv === "B" ? 7.5 + rnd() * 2 : lv === "C" ? 8.8 + rnd() * 1.2 : 3 + rnd() * 6.5) * 10) / 10;
    const epss = Math.round((lv === "A" ? 0.6 + rnd() * 0.35 : lv === "B" ? 0.1 + rnd() * 0.4 : lv === "C" ? 0.01 + rnd() * 0.04 : Math.pow(rnd(), 8) * 0.5) * 1000) / 1000;
    return {
      ...c,
      discard_reason: reason,
      cvss_version: "3.1",
      cvss_score: Math.min(10, cvss),
      epss,
      epss_date: doc.day,
      vendor: product ? (VENDORS.find((v) => product.startsWith(v)) ?? null) : null,
      product,
      device_type: device,
    };
  });
  // `counts` es del día entero: además de las de `todayFlow.ts`, el día tiene avisos sin nivel que
  // ese documento no lista. Aquí se listan, con fabricantes y tipos variados (como un día real), para
  // que el mapa de bloques, la nube de I y el río tengan de qué tirar. Las tres alertas de más de
  // `counts` (una por nivel) siguen sin listar: así se prueba que el número no sale de la lista.
  const c = doc.counts;
  const alertedAll = c.A + c.B + c.C;
  discards.alerted = alertedAll;
  const listedAlerts = cves.filter((x) => x.level_final !== "none").length;
  const extra = c.ingested - cves.length - (alertedAll - listedAlerts);
  const template = doc.cves.find((x) => x.level_final === "none") ?? doc.cves[0];
  const wsum = DEVICE_WEIGHTS.reduce((s, [, w]) => s + w, 0);
  const pick = (): FlowDeviceType => {
    let r = rnd() * wsum;
    let j = 0;
    while (j < DEVICE_WEIGHTS.length - 1 && r > DEVICE_WEIGHTS[j][1]) r -= DEVICE_WEIGHTS[j++][1];
    return DEVICE_WEIGHTS[j][0];
  };
  const NONE_EXTRA: DiscardReason[] = ["not_eligible_baseline", "not_eligible_old", "no_product", "not_exposed", "no_impact", "no_exploit_evidence"];
  for (let k = 0; k < extra; k++) {
    const device = pick();
    const reason = NONE_EXTRA[Math.floor(rnd() * NONE_EXTRA.length)];
    const vendor = reason === "no_product" ? null : `vendor-${String(1 + Math.floor(Math.pow(rnd(), 1.6) * 14)).padStart(2, "0")}`;
    discards[reason]++;
    devices[reason === "no_product" ? "unknown" : device]++;
    const t = Date.parse(template.observed_at ?? doc.generated_at) + k * 157_000;
    const at = new Date(Math.min(t, Date.parse(doc.generated_at))).toISOString().replace(".000Z", "Z");
    cves.push({
      ...template,
      id: `VS-CVE-2099-${43000 + k * 11}`,
      source: doc.sources[k % 3].name,
      observed_at: at,
      source_published_at: at,
      rules: { ...template.rules, eligible: false, level: "none", reason: ["none.not_exposed"], evaluated_at: at },
      agent: null,
      level_final: "none",
      decided_by: "rules",
      published_at: null,
      discard_reason: reason,
      cvss_version: "3.1",
      cvss_score: Math.round(Math.min(10, Math.max(1, 6.4 + (rnd() + rnd() + rnd() + rnd() - 2) * 2.6)) * 10) / 10,
      epss: Math.round(Math.pow(rnd(), 8) * 0.55 * 1000) / 1000,
      epss_date: doc.day,
      vendor,
      product: vendor ? `producto-${String(1 + Math.floor(rnd() * 30)).padStart(2, "0")}` : null,
      device_type: reason === "no_product" ? "unknown" : device,
    });
  }
  // Las alertas no listadas también tienen tipo (cuentan en `device_type_counts`).
  for (let k = 0; k < alertedAll - listedAlerts; k++) devices[pick()]++;
  const enriched: TodayFlow = {
    ...doc,
    schema_version: "1.1.0",
    cves: cves.sort((a, b) => (a.observed_at ?? "").localeCompare(b.observed_at ?? "")),
    discard_counts: discards,
    device_type_counts: devices,
    source_runs: doc.sources.map((s, k) => ({
      source: s.name.toLowerCase().replace(/[^a-z0-9]+/g, "-"),
      started_at: `${doc.day}T13:5${k}:00Z`,
      finished_at: `${doc.day}T13:5${k}:40Z`,
      status: "ok" as const,
      items_seen: 120 + k * 37,
      items_new: 6 + k,
      error_class: null,
    })),
  };
  return { doc: enriched, solutions };
}
