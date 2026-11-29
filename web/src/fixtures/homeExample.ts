/**
 * Alertas de EJEMPLO para la portada (`/?ejemplo`). Fabricantes y productos ficticios. Sirven para
 * ver el plano de equipos y «gravedad frente a uso» con todos los tipos de equipo, que la API aún
 * no publica (tarea de API aparte: `device_type`). Siempre rotulado «ejemplo».
 */
import type { DeviceType } from "@/devices/models";
import { EXAMPLE_DAY } from "@/fixtures/todayFlow";
import type { HomeAlert } from "@/lib/home";

const ROWS: [DeviceType, "A" | "B" | "C", string, string, number, number][] = [
  ["firewall", "A", "Northwall", "NW Edge 7", 9.8, 0.94],
  ["firewall", "B", "Keystone", "KS VPN Gateway", 8.1, 0.31],
  ["router", "A", "Meridian", "MR-400", 7.2, 0.62],
  ["server", "B", "Acme", "acme-httpd", 9.1, 0.12],
  ["server", "C", "Vela", "vela-sso", 9.8, 0.03],
  ["database", "C", "Sirius", "sirius-db", 8.8, 0.02],
  ["laptop", "A", "Orbit", "Orbit Agent", 6.5, 0.48],
  ["phone", "B", "Pulsar", "Pulsar OS", 7.8, 0.07],
  ["cloud", "A", "Nimbus", "nimbus-console", 5.4, 0.71],
  ["generic", "C", "Ledger", "ledger-cms", 9.0, 0.01],
];

export function exampleHomeAlerts(): HomeAlert[] {
  return ROWS.map(([device, level, vendor, product, cvss, epss], i) => ({
    id: `VS-CVE-2099-${String(51000 + i * 7)}`,
    level,
    lastChange: `${EXAMPLE_DAY}T${String(8 + i).padStart(2, "0")}:15:00Z`,
    device,
    category: null,
    vendor,
    product,
    cvss,
    epss,
    record: "ok",
  }));
}
