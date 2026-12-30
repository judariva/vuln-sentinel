/** Tipos de los documentos de la API pública (T6, PLAN.md §3). Solo lo que usa el portal. */

export type LevelLabel = "A" | "B" | "C" | "none";

export interface ChangeEntry {
  id: string;
  modified: string;
  level: LevelLabel;
  type: string;
  sha256: string;
}

export interface ChangesPage {
  schema_version: string;
  kind: "changes";
  feed: "all" | "alerts";
  generated_at: string;
  entries: ChangeEntry[];
  next: string | null;
  has_more: boolean;
}

/** Tipo de equipo (`config/device-types.yaml`), taxonomía cerrada. */
export type DeviceType = "firewall_vpn" | "router" | "server" | "database" | "endpoint" | "mobile" | "cloud" | "web_app" | "library" | "iot_ot" | "os" | "unknown";

/**
 * Entrada de `latest.json`. Los campos marcados 1.1.0 (VS-API-4, `docs/feed/alerts-latest-1.x.md`)
 * son opcionales aquí para seguir leyendo un 1.0.0; en un documento 1.1.0 vienen siempre, con
 * `null` cuando no hay dato.
 */
export interface LatestAlert {
  id: string;
  modified: string;
  level: LevelLabel;
  sha256: string;
  /** 1.1.0. Fabricante normalizado (minúsculas, sin acentos). */
  vendor?: string | null;
  /** 1.1.0. Producto normalizado. */
  product?: string | null;
  /** 1.1.0. */
  device_type?: DeviceType | null;
  /** 1.1.0. Puntuación base CVSS (0–10, un decimal). Solo se expone: no decide el nivel. */
  cvss_score?: number | null;
  /** 1.1.0. Plazo de CISA KEV, `AAAA-MM-DD`. */
  kev_due_date?: string | null;
  /** 1.1.0. Primera vez en A, B o C. */
  first_alerted_at?: string | null;
  /** 1.1.0. Último cambio al nivel actual. */
  level_changed_at?: string | null;
  /** 1.1.0. CVE retirada (REJECTED): conserva el nivel hasta que una persona lo baje. */
  withdrawn?: boolean;
  /** 1.1.0. Cuándo se retiró; `null` si no lo está. */
  withdrawn_at?: string | null;
}

export interface AlertsLatest {
  /** `1.0.0` o `1.1.0`; el portal acepta cualquier `1.x`. */
  schema_version?: string;
  generated_at: string;
  alerts: LatestAlert[];
}

export interface OsvEvent {
  introduced?: string;
  fixed?: string;
  last_affected?: string;
  limit?: string;
}

export interface Affected {
  package?: { ecosystem: string; name: string; purl?: string };
  ranges?: { type: string; events: OsvEvent[]; repo?: string }[];
  versions?: string[];
  database_specific?: {
    source?: string;
    range_source?: string | null;
    vendor?: string;
    product?: string;
    cpe?: string[];
    purl?: string;
  };
}

export interface Stamped {
  source_published_at?: string | null;
  observed_at?: string | null;
}

export interface ExploitSignal extends Stamped {
  rule: string | null;
  status?: string;
  origin?: string | null;
  url: string | null;
}

export interface Signals {
  /** `due_date` (VS-API-2, opcional): plazo de CISA KEV, `AAAA-MM-DD`. */
  kev: { cisa: boolean; date_added?: string | null; observed_at?: string | null; due_date?: string | null };
  ssvc?: { exploitation?: string; automatable?: string; technical_impact?: string } & Stamped;
  epss?: { score: number | null; percentile: number | null; model?: string; date?: string; delta_7d?: number | null };
  exploits: ExploitSignal[];
  /**
   * `first_fixed_version` y `first_fixed_at` (VS-API-2, opcionales): primera versión corregida y la
   * fecha del AVISO que la trae (no la del arreglo; `docs/feed/today-flow-1.x.md`).
   */
  fix: { available: boolean; versions: string[]; first_fixed_version?: string | null; first_fixed_at?: string | null };
  vendor_exploited?: { url: string; observed_at: string }[];
  mitigation?: { text: string; url?: string }[];
}

export interface SourceRef extends Stamped {
  name: string;
  url: string | null;
}

export interface LevelHistoryItem {
  level: LevelLabel;
  from: LevelLabel;
  at: string;
  reason: string[];
  decided_by?: string;
}

export interface ChangeItem {
  type: string;
  at: string;
  level_from?: LevelLabel;
  level_to?: LevelLabel;
}

export interface VulnRecord {
  id: string;
  aliases?: string[];
  published: string;
  modified: string;
  withdrawn?: string;
  summary?: string;
  severity?: { type: string; score: string }[];
  affected?: Affected[];
  references?: { type: string; url: string }[];
  database_specific: {
    vuln_sentinel: {
      level: LevelLabel;
      /** 1.1.0: el CNA etiqueta la CVE como disputada; no cambia el nivel. */
      disputed?: boolean;
      impact_class: string;
      level_reason: string[];
      level_history: LevelHistoryItem[];
      cwe?: string[];
      /** VS-API-2, opcional: el mismo `device_type` que `cves[]` de flow 1.1.0. */
      device_type?: string;
      signals: Signals;
      sources: SourceRef[];
      changes: ChangeItem[];
      ai: { used: boolean; dossier?: unknown };
    };
  };
}

export interface MetricRow {
  day: string;
  metric: string;
  dimension: string;
  value: number;
}

/** `/v1/metrics/cost.json`: coste real por mes (`schema/openapi.yaml`, «Cost»). */
export interface CostMonth {
  month: string;
  cost_eur: number;
  /** `false`: no hubo ninguna medición en el mes; `cost_eur` es 0 y no es un coste medido. */
  cost_observed?: boolean;
  cost_by_provider: Record<string, number>;
}
export interface CostDoc {
  from: string;
  to: string;
  months: CostMonth[];
}

export interface MetricsDaily {
  from: string;
  to: string;
  rows: MetricRow[];
}
