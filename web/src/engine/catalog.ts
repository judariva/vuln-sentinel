import { fmtNum, labels, t } from "@/i18n";
import "@/i18n/live";

/**
 * Catálogo de las estaciones de la escena de Hoy: cada una es un control de `architecture.yaml`.
 * Los textos se contrastaron con el código (ADR-0028, «Precisión») y `test/engine-catalog.test.ts`
 * comprueba que cada ID existe, que cada prueba citada existe en el repo y que las cifras del agente
 * están en el nombre de CTL-006.
 *
 * Los textos (título, qué hace, qué frena…) se leen en el idioma activo al usarlos (VS-I18N-1); los
 * IDs y las rutas de las pruebas no se traducen.
 */

export type StationKey = "src" | "agent" | "sign" | "watch";
export const STATION_KEYS: StationKey[] = ["src", "agent", "sign", "watch"];

export interface StationInfo {
  /** Controles que agrupa la estación; el primero es el que da nombre a la píldora. */
  ctl: string[];
  title: string;
  line: string;
  threat: string;
  thr: string[];
  does: string;
  /** Rutas de pruebas en el repo (relativas a la raíz). */
  proof: string[];
  /** Propiedades fijas, sin estado de ejecución (ADR-0028, regla 4). */
  statics: [string, string][];
  /** Solo el agente: cómo se valida lo que dice la IA, en orden. */
  validation?: [string, string, string][];
}

/** Topes del agente, con el formato del español (el del nombre de CTL-006 en `architecture.yaml`). */
export const AGENT_LIMITS = { steps: 12, tokens: "60.000", usdDay: "1,5" } as const;
/** Los mismos topes, como números, para escribirlos en el idioma activo. */
export const AGENT_LIMITS_N = { steps: 12, tokens: 60_000, usdDay: 1.5 } as const;

/** Topes en el idioma activo: `12`, `60.000` / `60,000`, `1,5` / `1.5`. */
export function agentLimits(): { steps: string; tokens: string; usd: string } {
  return { steps: String(AGENT_LIMITS_N.steps), tokens: fmtNum(AGENT_LIMITS_N.tokens), usd: fmtNum(AGENT_LIMITS_N.usdDay) };
}

export const STATIONS: Record<StationKey, StationInfo> = {
  src: {
    ctl: ["CTL-012"],
    get title() {
      return t("live.st.src.title");
    },
    get line() {
      return t("live.st.src.line");
    },
    get threat() {
      return t("live.st.src.threat");
    },
    thr: ["THR-009"],
    get does() {
      return t("live.st.src.does");
    },
    proof: ["tests/test_sources.py"],
    get statics(): [string, string][] {
      return [["CTL-007", t("live.st.src.ctl007")]];
    },
  },
  agent: {
    ctl: ["CTL-001", "CTL-002", "CTL-004", "CTL-006"],
    get title() {
      return t("live.st.agent.title");
    },
    get line() {
      return t("live.st.agent.line");
    },
    get threat() {
      return t("live.st.agent.threat");
    },
    thr: ["THR-002", "THR-003"],
    get does() {
      return t("live.st.agent.does", agentLimits());
    },
    proof: ["tests/test_agent.py", "tests/test_rules.py", "eval/cases"],
    get statics(): [string, string][] {
      return [["CTL-003", t("live.st.agent.ctl003")]];
    },
    get validation(): [string, string, string][] {
      return [
        [t("live.st.agent.v.sandbox"), t("live.st.agent.v.sandbox.tx"), "CTL-003 · CTL-004"],
        [t("live.st.agent.v.schema"), t("live.st.agent.v.schema.tx"), "CTL-022"],
        [t("live.st.agent.v.cites"), t("live.st.agent.v.cites.tx"), "CTL-002"],
        [t("live.st.agent.v.raise"), t("live.st.agent.v.raise.tx"), "CTL-022 · CTL-028"],
        ["max(reglas, IA)", t("live.st.agent.v.max.tx"), "CTL-001"],
        [t("live.st.agent.v.limits"), t("live.st.agent.v.limits.tx", agentLimits()), "CTL-006"],
      ];
    },
  },
  sign: {
    ctl: ["CTL-014"],
    get title() {
      return t("live.st.sign.title");
    },
    get line() {
      return t("live.st.sign.line");
    },
    get threat() {
      return t("live.st.sign.threat");
    },
    thr: ["THR-012"],
    get does() {
      return t("live.st.sign.does");
    },
    proof: ["tests/test_feed_sign.py", "tests/test_feed.py", "tests/test_api.py"],
    get statics(): [string, string][] {
      return [
        ["CTL-016", t("live.st.sign.ctl016")],
        ["CTL-030", t("live.st.sign.ctl030")],
      ];
    },
  },
  watch: {
    ctl: ["CTL-023"],
    get title() {
      return t("live.st.watch.title");
    },
    get line() {
      return t("live.st.watch.line");
    },
    get threat() {
      return t("live.st.watch.threat");
    },
    thr: ["THR-020"],
    get does() {
      return t("live.st.watch.does");
    },
    proof: ["tests/test_watchdog.py"],
    statics: [],
  },
};

/** Las únicas herramientas del agente (`src/vs/agent/investigator.py`). La escena no pinta otras. */
export const AGENT_TOOLS = ["fetch_url", "submit_dossier"] as const;

export const STATE_TEXT = labels({ active: "live.state.active", blocked: "live.state.blocked", degraded: "live.state.degraded", planned: "live.state.planned" });
export const STATE_LONG = labels({
  active: "live.state.active.long",
  blocked: "live.state.blocked.long",
  degraded: "live.state.degraded.long",
  planned: "live.state.planned.long",
});
