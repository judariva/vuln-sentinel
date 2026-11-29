/**
 * Documento del día de EJEMPLO en 1.1.0 (contrato `docs/feed/today-flow-1.x.md`, VS-API-2): el de
 * `todayFlow.ts` más los campos nuevos (motivo de descarte, CVSS, EPSS, fabricante, producto y tipo
 * de equipo por CVE, y los recuentos del día entero). Determinista y con productos ficticios. No
 * cambia `exampleFlow()`, que usa En vivo tal cual.
 *
 * Los recuentos cuadran como en un documento real: `discard_counts` y `device_type_counts` suman
 * `counts.ingested`, y `discard_counts.alerted` es `A + B + C`.
 */
import type { DiscardReason, FlowDeviceType, TodayFlow } from "@/engine/contract";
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
  const cves = doc.cves.map((c) => {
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
  // Las CVE del día que el documento no lista (`counts` es del día entero): se reparten como en un día real.
  const c = doc.counts;
  const alertedAll = c.A + c.B + c.C;
  discards.alerted = alertedAll;
  const restNone = c.ingested - alertedAll - (cves.length - cves.filter((x) => x.level_final !== "none").length);
  const unlisted: DiscardReason[] = ["not_eligible_baseline", "not_eligible_old", "no_product", "not_exposed"];
  for (let k = 0; k < restNone; k++) discards[unlisted[k % unlisted.length]]++;
  const unlistedAll = c.ingested - cves.length;
  const wsum = DEVICE_WEIGHTS.reduce((s, [, w]) => s + w, 0);
  for (let k = 0; k < unlistedAll; k++) {
    let r = rnd() * wsum;
    let j = 0;
    while (j < DEVICE_WEIGHTS.length - 1 && r > DEVICE_WEIGHTS[j][1]) r -= DEVICE_WEIGHTS[j++][1];
    devices[DEVICE_WEIGHTS[j][0]]++;
  }
  const enriched: TodayFlow = {
    ...doc,
    schema_version: "1.1.0",
    cves,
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
