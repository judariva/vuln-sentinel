import { useId, useMemo, useState, type FormEvent } from "react";
import { Link, useLocation, useNavigate } from "react-router";
import type { LatestAlert } from "@/api/types";
import { useFrom } from "@/components/AlertCard";
import { LevelBadge } from "@/components/LevelBadge";
import { SignatureNote } from "@/components/SignatureNote";
import { getAlertsLatestSigned } from "@/lib/signed";
import { LoadError, Loading } from "@/components/States";
import { Table, TableBody, TableCaption, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { config } from "@/config";
import { FLOW_DEVICE_TYPES } from "@/engine/contract";
import { useApi } from "@/hooks/useApi";
import { dayEs } from "@/lib/alertDo";
import { ALERT_LEVELS, filterAlerts, hasDetailFields, hasFilters, parseFilters, sortAlerts, vendorsOf, withFilter } from "@/lib/alertsList";
import { DEVICE_KIND_LABEL, LEVEL_TEXT } from "@/lib/day";
import { PATHS } from "@/routes";

/**
 * Alertas (VS-FRONT-IA-2, punto 12): ¿qué está en alerta ahora, y dónde está esta CVE? La lista de
 * `/v1/feed/alerts/latest.json` 1.1.0, con buscador por CVE y filtros por nivel, tipo de equipo y
 * fabricante en la URL. Toda la fila enlaza a la ficha. Una CVE retirada lo dice con texto.
 */

const REFRESH_MS = 5 * 60_000;
const fieldClass = "h-9 rounded-md border border-input bg-background px-2 text-sm focus-visible:outline-2 focus-visible:outline-ring";

/** `2099-03-01T13:05:00Z` → `2099-03-01 13:05` (la cabecera de la columna ya dice UTC). */
function when(ts: string | null | undefined): string {
  if (!ts) return "sin dato";
  const d = new Date(ts);
  return Number.isNaN(d.getTime()) ? "sin dato" : d.toISOString().slice(0, 16).replace("T", " ");
}

export function AlertsPage() {
  // Con su firma comprobada sobre los mismos bytes (V9).
  const state = useApi("alerts-latest", getAlertsLatestSigned, REFRESH_MS);
  return (
    <section aria-labelledby="alertas-titulo" className="space-y-6">
      <header className="space-y-2">
        <h1 id="alertas-titulo" className="vs-h1">
          Alertas
        </h1>
        <p className="vs-lead max-w-[62ch]">Alertas activas, de A a C. Busca una CVE o filtra por nivel, tipo de equipo y fabricante.</p>
      </header>
      {state.status === "loading" ? <Loading label="Cargando las alertas…" /> : null}
      {state.status === "error" ? <LoadError error={state.error} onRetry={state.retry} /> : null}
      {state.status === "ok" ? <AlertsView alerts={state.data.doc.alerts} generatedAt={state.data.doc.generated_at} /> : null}
      {state.status === "ok" ? <SignatureNote check={state.data.signature} what="la lista de alertas" /> : null}
    </section>
  );
}

function AlertsView({ alerts, generatedAt }: { alerts: LatestAlert[]; generatedAt: string }) {
  const { search } = useLocation();
  const navigate = useNavigate();
  const { filters, ignored } = useMemo(() => parseFilters(search), [search]);
  const all = useMemo(() => sortAlerts(alerts), [alerts]);
  const shown = useMemo(() => filterAlerts(all, filters), [all, filters]);
  const vendors = useMemo(() => vendorsOf(all), [all]);
  const detailed = hasDetailFields(all);
  const go = (key: "nivel" | "tipo" | "fabricante" | "q", value: string | null) => navigate({ search: withFilter(search, key, value) }, { replace: true });
  const filtered = hasFilters(filters);
  return (
    <>
      {/* La clave rehace el buscador si la búsqueda cambia desde fuera (p. ej. «Quitar los filtros»). */}
      <Filters key={filters.q ?? ""} filters={filters} vendors={vendors} detailed={detailed} onChange={go} />
      {ignored.length ? (
        <p role="status" className="text-sm">
          <span aria-hidden="true">! </span>
          No se entiende el filtro {ignored.join(" ni el filtro ")} de la dirección. No se aplica.
        </p>
      ) : null}
      {!detailed ? (
        <p role="status" className="text-sm text-muted-foreground">
          Este feed 1.0.0 no incluye todos los datos de esta tabla.
        </p>
      ) : null}
      <p aria-live="polite" className="text-sm" data-testid="alerts-count">
        {all.length === 0
          ? null
          : filtered
            ? `Coincidencias con estos filtros: ${shown.length.toLocaleString("es-ES")} de ${all.length.toLocaleString("es-ES")}.`
            : `${all.length.toLocaleString("es-ES")} ${all.length === 1 ? "alerta activa" : "alertas activas"}.`}{" "}
        {filtered ? (
          <Link className="underline underline-offset-4" to={PATHS.alerts}>
            Quitar los filtros
          </Link>
        ) : null}
      </p>
      {all.length === 0 ? (
        <p data-testid="alerts-empty">Ninguna alerta activa.</p>
      ) : shown.length === 0 ? (
        <p data-testid="alerts-empty-filtered">Ninguna alerta con estos filtros.</p>
      ) : (
        <AlertsTable alerts={shown} search={search} />
      )}
      <p className="text-xs text-muted-foreground">
        Fuente:{" "}
        <a className="underline underline-offset-4" href={`${config.apiBaseUrl}/v1/feed/alerts/latest.json`}>
          /v1/feed/alerts/latest.json
        </a>
        , generado el {when(generatedAt)} UTC. La nota CVSS se muestra, pero no decide el nivel. La fecha límite de KEV solo obliga a las agencias federales civiles de EE. UU. Para
        los demás, sirve de referencia. «Sin fecha» en KEV: la CVE no está en el
        catálogo de CISA o CISA no fija plazo.
      </p>
    </>
  );
}

function Filters({
  filters,
  vendors,
  detailed,
  onChange,
}: {
  filters: ReturnType<typeof parseFilters>["filters"];
  vendors: string[];
  detailed: boolean;
  onChange: (key: "nivel" | "tipo" | "fabricante" | "q", value: string | null) => void;
}) {
  const ids = useId();
  // El texto del buscador vive aquí mientras se escribe; la URL cambia al enviar.
  const [q, setQ] = useState(filters.q ?? "");
  const submit = (e: FormEvent) => {
    e.preventDefault();
    onChange("q", q.trim() || null);
  };
  return (
    <div className="flex flex-wrap items-end gap-3">
      <form role="search" aria-label="Buscar una CVE" onSubmit={submit} className="flex items-end gap-2">
        <div className="grid gap-1">
          <label htmlFor={`${ids}-q`} className="text-xs text-muted-foreground">
            Buscar por CVE
          </label>
          <input id={`${ids}-q`} type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="CVE-2026-1234" className={`${fieldClass} w-48 font-mono`} />
        </div>
        <button type="submit" className={`${fieldClass} px-3`}>
          Buscar
        </button>
      </form>
      <div className="grid gap-1">
        <label htmlFor={`${ids}-nivel`} className="text-xs text-muted-foreground">
          Nivel
        </label>
        <select id={`${ids}-nivel`} value={filters.nivel ?? ""} onChange={(e) => onChange("nivel", e.target.value || null)} className={fieldClass}>
          <option value="">Todos</option>
          {ALERT_LEVELS.map((lv) => (
            <option key={lv} value={lv}>
              {LEVEL_TEXT[lv]}
            </option>
          ))}
        </select>
      </div>
      <div className="grid gap-1">
        <label htmlFor={`${ids}-tipo`} className="text-xs text-muted-foreground">
          Tipo de equipo
        </label>
        <select id={`${ids}-tipo`} value={filters.tipo ?? ""} disabled={!detailed} onChange={(e) => onChange("tipo", e.target.value || null)} className={fieldClass}>
          <option value="">Todos</option>
          {FLOW_DEVICE_TYPES.map((t) => (
            <option key={t} value={t}>
              {DEVICE_KIND_LABEL[t]}
            </option>
          ))}
        </select>
      </div>
      <div className="grid gap-1">
        <label htmlFor={`${ids}-fab`} className="text-xs text-muted-foreground">
          Fabricante
        </label>
        <select id={`${ids}-fab`} value={filters.fabricante ?? ""} disabled={!detailed} onChange={(e) => onChange("fabricante", e.target.value || null)} className={fieldClass}>
          <option value="">Todos</option>
          {/* Un fabricante de la URL que no está en la lista sigue elegido: la tabla dirá que no hay ninguna. */}
          {filters.fabricante && !vendors.includes(filters.fabricante) ? <option value={filters.fabricante}>{filters.fabricante}</option> : null}
          {vendors.map((v) => (
            <option key={v} value={v}>
              {v}
            </option>
          ))}
        </select>
      </div>
    </div>
  );
}

const linkOnTop = "relative z-10 underline-offset-4 hover:underline";

function AlertsTable({ alerts, search }: { alerts: LatestAlert[]; search: string }) {
  const from = useFrom();
  return (
    <Table data-testid="alerts-table">
      <TableCaption className="sr-only">Alertas activas: una fila por CVE. Toda la fila abre su ficha.</TableCaption>
      <TableHeader>
        <TableRow>
          <TableHead scope="col">Alerta</TableHead>
          <TableHead scope="col">Nivel</TableHead>
          <TableHead scope="col">Tipo de equipo</TableHead>
          <TableHead scope="col">Fabricante y producto</TableHead>
          <TableHead scope="col">CVSS</TableHead>
          <TableHead scope="col">Fecha límite de KEV</TableHead>
          <TableHead scope="col">Primera alerta (UTC)</TableHead>
          <TableHead scope="col">Último cambio (UTC)</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {alerts.map((a) => {
          const href = `${PATHS.detail}/${encodeURIComponent(a.id)}`;
          const lv = a.level as "A" | "B" | "C";
          return (
            // `relative`: el `::after` del enlace del ID cubre la fila entera (toda la fila abre la ficha).
            <TableRow key={a.id} className="relative" data-alert={a.id} data-withdrawn={a.withdrawn ? "true" : undefined}>
              <TableHead scope="row" className="font-mono font-medium">
                <Link
                  to={href}
                  state={from}
                  className="underline-offset-4 after:absolute after:inset-0 hover:underline focus-visible:outline-none focus-visible:after:outline focus-visible:after:outline-2 focus-visible:after:-outline-offset-2 focus-visible:after:outline-ring"
                >
                  {a.id}
                  <span className="sr-only">: abrir la ficha</span>
                </Link>
                {a.withdrawn ? (
                  <span className="ml-2 rounded border border-current px-1 font-sans text-xs" data-testid="withdrawn">
                    Retirada{a.withdrawn_at ? ` el ${dayEs(a.withdrawn_at)}` : ""}
                  </span>
                ) : null}
              </TableHead>
              <TableCell>
                {/* La insignia dice el nivel con su letra y, a los lectores de pantalla, qué significa. */}
                <LevelBadge level={lv} />
              </TableCell>
              <TableCell>
                {a.device_type ? (
                  <Link className={linkOnTop} to={{ pathname: PATHS.alerts, search: withFilter(search, "tipo", a.device_type) }}>
                    {DEVICE_KIND_LABEL[a.device_type]}
                    <span className="sr-only"> (filtrar por este tipo)</span>
                  </Link>
                ) : (
                  <span className="text-muted-foreground">sin dato</span>
                )}
              </TableCell>
              <TableCell className="whitespace-normal">
                {a.vendor ? (
                  <Link className={linkOnTop} to={{ pathname: PATHS.alerts, search: withFilter(search, "fabricante", a.vendor) }}>
                    {a.vendor}
                    <span className="sr-only"> (filtrar por este fabricante)</span>
                  </Link>
                ) : (
                  <span className="text-muted-foreground">fabricante sin dato</span>
                )}
                {a.product ? <span className="text-muted-foreground"> · {a.product}</span> : null}
              </TableCell>
              <TableCell className="font-mono">{typeof a.cvss_score === "number" ? a.cvss_score.toFixed(1) : <span className="font-sans text-muted-foreground">sin dato</span>}</TableCell>
              <TableCell className="font-mono">{a.kev_due_date ? dayEs(a.kev_due_date) : <span className="font-sans text-muted-foreground">Sin fecha</span>}</TableCell>
              <TableCell className="font-mono">{when(a.first_alerted_at)}</TableCell>
              <TableCell className="font-mono">
                <Link className={linkOnTop} to={`${href}#historia`} state={from}>
                  {when(a.level_changed_at ?? a.modified)}
                  <span className="sr-only">: ver la historia de {a.id}</span>
                </Link>
              </TableCell>
            </TableRow>
          );
        })}
      </TableBody>
    </Table>
  );
}
