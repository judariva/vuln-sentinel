/**
 * Documento del día de EJEMPLO con la forma de `/v1/today/flow.json` (ADR-0029). Determinista, con
 * productos ficticios. Solo se usa en los tests y con `?ejemplo` en la pestaña «En vivo», y allí se
 * rotula siempre «datos de ejemplo». La traza del agente llega como recuento por tipo, sin orden,
 * igual que el agente real hasta que tenga un registro único de llamadas (ADR-0029).
 */
import type { FlowAgent, FlowCve, FlowLevel, TodayFlow } from "@/engine/contract";
import { AT_AGENT, PATHS, poly, SRC_Y, V } from "@/engine/scene";

/** Fuentes de ejemplo, en el orden de los racks de la escena (como en la referencia). */
const SRC_ORDER = ["CVE.org", "GHSA", "OSV", "CISA KEV"];
const PRODUCTS: [string, string | null][] = [
  ["acme-httpd", "2.4.62"], ["orbit-gateway", "5.1.3"], ["nimbus-vpn", null], ["ledger-cms", "8.0.11"],
  ["quark-mail", "3.2.1"], ["vela-sso", "1.9.4"], ["delta-proxy", null], ["sirius-db", "16.4"],
];
const MITIGATION = "El fabricante recomienda cerrar a Internet el puerto de administración.";

export interface ExampleSolution {
  product: string;
  fix: string | null;
  mitigation: string | null;
}

export const EXAMPLE_DAY = "2099-03-01";
const W0 = Date.parse(`${EXAMPLE_DAY}T12:00:00Z`);
const END = W0 + 120 * 60_000;
const iso = (min: number) => new Date(W0 + min * 60_000).toISOString().replace(".000Z", "Z");

export interface ExampleOptions {
  /** Una fuente (OSV) en UNKNOWN de 12:30 a 13:02: sus CVE entran con atraso. */
  down?: boolean;
  /** El documento no trae el estado de la firma (CTL-014). */
  noSign?: boolean;
}

export function exampleFlow(opts: ExampleOptions = {}): { doc: TodayFlow; solutions: Record<string, ExampleSolution> } {
  let seed = 7;
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const cves: FlowCve[] = [];
  const solutions: Record<string, ExampleSolution> = {};
  let i = 0;
  let free = 0;
  const down = opts.down ? { src: "OSV", from: 30, to: 62 } : null;
  let late = 0;

  const mk = (t0: number, source: string, lv: FlowLevel, agent: Omit<FlowAgent, "started_at" | "finished_at"> | null) => {
    const [product, fix] = PRODUCTS[i % PRODUCTS.length];
    const id = `VS-CVE-2099-${String(41000 + i * 37)}`;
    i++;
    let obs = t0;
    if (down && source === down.src && t0 >= down.from && t0 < down.to) obs = down.to + 0.6 * late++;
    const sy = SRC_Y[SRC_ORDER.indexOf(source)];
    const pl = poly(agent ? PATHS.agent(sy) : PATHS.direct(sy));
    let a: FlowAgent | null = null;
    let atSign = obs + pl.len / V;
    if (agent) {
      const arrive = obs + pl.L[AT_AGENT] / V;
      const start = Math.max(arrive, free);
      const end = start + (agent.duration_s ?? 0) / 10;
      free = end;
      atSign = end + (pl.len - pl.L[AT_AGENT]) / V;
      a = { ...agent, started_at: iso(start), finished_at: iso(end) };
    }
    const pubMin = Math.ceil(atSign / 10) * 10;
    const final: FlowLevel = a ? a.final : lv;
    cves.push({
      id,
      source,
      source_published_at: iso(Math.max(0, obs - 5)),
      observed_at: iso(obs),
      rules: {
        eligible: lv !== "none",
        level: lv,
        reason: lv === "A" ? ["A.kev_cisa"] : lv === "B" ? ["B.exploit:E2"] : lv === "C" ? ["C.rce_unauth"] : [],
        evaluated_at: iso(obs + 3),
      },
      agent: a,
      level_final: final,
      decided_by: a && final !== lv ? "ai" : "rules",
      published_at: pubMin <= 120 ? iso(pubMin) : null,
    });
    solutions[id] = { product, fix, mitigation: fix ? null : MITIGATION };
  };

  for (let t = 1; t < 118; t += 2.6 + rnd() * 3.2) {
    const source = SRC_ORDER[Math.floor(rnd() * 3)];
    const r = rnd();
    const lv: FlowLevel = r < 0.7 ? "none" : r < 0.84 ? "C" : "B";
    let agent: Omit<FlowAgent, "started_at" | "finished_at"> | null = null;
    if (lv !== "none") {
      const o = rnd();
      const steps = 3 + Math.floor(rnd() * 8);
      const ok = 2 + Math.floor(rnd() * 3);
      const bad = o > 0.85 ? 1 : 0;
      const human = o > 0.93;
      const downgrade = lv === "B" && o < 0.3;
      const up = lv === "C" && o < 0.35;
      const kinds = { record: 1, advisory: 0, code: 0 };
      for (let k = 1; k < steps; k++) kinds[(["advisory", "code", "record"] as const)[Math.floor(rnd() * 3)]]++;
      agent = {
        status: human ? "needs_human" : "ok",
        steps: human ? 12 : steps,
        max_steps: 12,
        fetched: kinds,
        blocked_urls: o > 0.7 && o < 0.8 ? 1 : 0,
        denied_tools: 0,
        claims_accepted: ok,
        claims_rejected: bad,
        citations_rejected_by_reason: bad ? { not_found: 1 } : {},
        proposed: downgrade ? "C" : up ? "B" : lv,
        final: up ? "B" : lv,
        blocked_downgrade: downgrade,
        e5: up ? "verified" : null,
        duration_s: Math.round(60 + rnd() * 60),
        cost_usd: Math.round((0.04 + rnd() * 0.09) * 100) / 100,
        trace: null,
      };
    }
    mk(t, source, lv, agent);
  }
  mk(52, "CISA KEV", "A", null);

  cves.sort((a, b) => (a.observed_at ?? "").localeCompare(b.observed_at ?? ""));
  const inv = cves.filter((c) => c.agent);
  const blockedDown = inv.filter((c) => c.agent!.blocked_downgrade).length;
  const blockedUrls = inv.reduce((s, c) => s + c.agent!.blocked_urls, 0);
  const rejected = inv.reduce((s, c) => s + c.agent!.claims_rejected, 0);
  const human = inv.filter((c) => c.agent!.status === "needs_human").length;
  const lv = { A: 1, B: 1, C: 1, none: 38 };
  for (const c of cves) lv[c.level_final]++;
  const runs = Array.from({ length: 12 }, (_, k) => {
    const at = (k + 1) * 10;
    return { at: iso(at), documents: cves.filter((c) => c.published_at === iso(at)).length };
  });

  const controls: TodayFlow["controls"] = [
    down
      ? { id: "CTL-012", state: "degraded", events: 1, evidence: "OSV estuvo en UNKNOWN de 12:30 a 13:02 UTC; su atraso entró al volver." }
      : { id: "CTL-012", state: "active", events: 48, evidence: "4 de 4 fuentes con estado OK en la última lectura." },
    { id: "CTL-001", state: blockedDown ? "blocked" : "active", events: blockedDown || inv.length, evidence: blockedDown ? `${blockedDown} bajada(s) propuesta(s) por la IA y no aplicadas.` : `${inv.length} niveles decididos con max(reglas, IA).` },
    { id: "CTL-002", state: rejected ? "blocked" : "active", events: rejected || inv.length, evidence: rejected ? `${rejected} cita(s) descartada(s) por el verificador.` : "Todas las citas del día verificadas." },
    { id: "CTL-004", state: blockedUrls ? "blocked" : "active", events: blockedUrls || inv.length, evidence: blockedUrls ? `${blockedUrls} URL fuera de la lista, sin salir.` : "Todas las lecturas a dominios permitidos." },
    { id: "CTL-006", state: human ? "blocked" : "active", events: human || inv.length, evidence: human ? `${human} investigación(es) al tope: revisión humana.` : "Ninguna investigación llegó al tope." },
    { id: "CTL-023", state: "planned", events: 0, evidence: "Implementado y probado en CI, pero sin feed al que apuntar: cada ejecución sale «saltado»." },
  ];
  if (!opts.noSign) controls.push({ id: "CTL-014", state: "active", events: 72 + runs.length, evidence: `${72 + runs.length} publicaciones firmadas hoy; la última a las 14:00 UTC.` });

  const doc: TodayFlow = {
    schema_version: "1.0.0",
    kind: "today-flow",
    day: EXAMPLE_DAY,
    generated_at: new Date(END).toISOString().replace(".000Z", "Z"),
    complete: true,
    // Como `build_today_flow` (VS-REV-1): cada CVE cuenta una vez en su nivel (`lv` ya incluye las 41
    // sin listar) y las candidatas son las B y C.
    counts: { ingested: 41 + cves.length, eligible: 3 + inv.length + 1, candidates: lv.B + lv.C, A: lv.A, B: lv.B, C: lv.C, none: lv.none },
    sources: SRC_ORDER.map((name) => ({
      name,
      status: "ok",
      since: `${EXAMPLE_DAY}T00:00:00Z`,
      runs: 24,
      unknown_windows: down && name === down.src ? [[iso(down.from), iso(down.to)]] : [],
    })),
    cves,
    in_progress: [],
    publish_runs: runs,
    agent_day: {
      investigations: 3 + inv.length,
      cost_usd: Math.round((0.31 + inv.reduce((s, c) => s + (c.agent!.cost_usd ?? 0), 0)) * 100) / 100,
      cap_usd: 1.5,
      blocked_downgrades: blockedDown,
    },
    controls,
  };
  return { doc, solutions };
}
