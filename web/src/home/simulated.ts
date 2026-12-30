import { t, type PlainKey } from "@/i18n";
import type { Day, DayAlert } from "@/lib/day";

/**
 * Día SIMULADO de la portada (D-1.5 de VS-FRONT-5): cuando la API no publica el documento del día,
 * la portada no sale vacía, sale con la densidad y el comportamiento de la demo aprobada (1.180
 * avisos, seis alertas) y rotulada «simulado» en cada pieza. Sin nombres de fabricante: tipos de
 * producto genéricos y «fabricante 1, 2, 3».
 *
 * Las cifras cuadran entre sí como las de un día real: el desglose por motivo y por tipo suma el
 * total, y las alertas suman `alerted`.
 */

/** Fabricante (`n`) y producto (clave) de cada alerta simulada: se escriben en el idioma activo. */
const ALERTS: (Omit<DayAlert, "source" | "observedAt" | "publishedAt" | "vendor" | "product"> & { vendor: number; product: PlainKey })[] = [
  { id: "simulada-1", level: "A", vendor: 1, product: "home.sim.vpn", device: "firewall_vpn", cvss: 9.8, epss: 0.94 },
  { id: "simulada-2", level: "A", vendor: 3, product: "home.sim.mail", device: "server", cvss: 9.1, epss: 0.71 },
  { id: "simulada-3", level: "B", vendor: 2, product: "home.sim.router", device: "router", cvss: 8.8, epss: 0.32 },
  { id: "simulada-4", level: "B", vendor: 1, product: "home.sim.db", device: "database", cvss: 7.5, epss: 0.41 },
  { id: "simulada-5", level: "C", vendor: 2, product: "home.sim.agent", device: "endpoint", cvss: 9.9, epss: 0.035 },
  { id: "simulada-6", level: "C", vendor: 3, product: "home.sim.storage", device: "cloud", cvss: 9.3, epss: 0.02 },
];

/** Fuentes del día simulado, en el idioma activo. */
export function simulatedSources(): string[] {
  return [t("home.sim.src.public"), t("home.sim.src.kev"), t("home.sim.src.vendors")];
}

export function simulatedDay(today: Date = new Date()): Day {
  const day = today.toISOString().slice(0, 10);
  const SIMULATED_SOURCES = simulatedSources();
  return {
    day,
    generatedAt: `${day}T08:40:00Z`,
    complete: true,
    total: 1180,
    alerted: 6,
    byLevel: { A: 2, B: 2, C: 2 },
    discards: {
      alerted: 6,
      rejected: 0,
      not_eligible_baseline: 0,
      not_eligible_old: 310,
      no_product: 458,
      not_exposed: 74,
      no_impact: 300,
      no_exploit_evidence: 32,
      other: 0,
    },
    devices: { server: 388, cloud: 251, endpoint: 203, firewall_vpn: 142, router: 118, database: 78, mobile: 0, web_app: 0, library: 0, iot_ot: 0, os: 0, unknown: 0 },
    alerts: ALERTS.map((a, i) => ({
      ...a,
      vendor: t("home.sim.vendor", { n: String(a.vendor) }),
      product: t(a.product),
      source: SIMULATED_SOURCES[i % 3],
      observedAt: `${day}T0${2 + i}:10:00Z`,
      publishedAt: null,
    })),
    listed: [],
    sources: SIMULATED_SOURCES.map((name) => ({ name, ok: true, status: "ok", listed: 0 })),
  };
}

/** Globo (concepto, datos inventados): zonas de origen de intentos de ataque. Nunca un país. */
export const GLOBE_ORIGINS = [
  { lat: 52, lon: 13 },
  { lat: 1, lon: 104 },
  { lat: -23, lon: -46 },
  { lat: 40, lon: -74 },
  { lat: 35, lon: 139 },
  { lat: 55, lon: 37 },
] as const;
export const GLOBE_TARGET = { lat: 40.4, lon: -3.7 } as const;
