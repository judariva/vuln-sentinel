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
import { ALERT_LEVELS, filterAlerts, hasDetailFields, hasFilters, parseFilters, sortAlerts, vendorsOf, withFilter } from "@/lib/alertsList";
import { DEVICE_KIND_LABEL, LEVEL_TEXT } from "@/lib/day";
import { isActive } from "@/lib/feedAlerts";
import { fmtDay, t, tp } from "@/i18n";
import "@/i18n/alerts";
import { rt } from "@/i18n/rich";
import { paths } from "@/routes";
import { PagePurpose } from "@/components/PagePurpose";

/**
 * Alertas (VS-FRONT-IA-2, punto 12): ¿qué está en alerta ahora, y dónde está esta CVE? La lista de
 * `/v1/feed/alerts/latest.json` 1.1.0, con buscador por CVE y filtros por nivel, tipo de equipo y
 * fabricante en la URL. Toda la fila enlaza a la ficha. Una CVE retirada lo dice con texto.
 */

const REFRESH_MS = 5 * 60_000;
const fieldClass = "h-9 rounded-md border border-input bg-background px-2 text-sm focus-visible:outline-2 focus-visible:outline-ring";

/** `2099-03-01T13:05:00Z` → `2099-03-01 13:05` (la cabecera de la columna ya dice UTC). */
function when(ts: string | null | undefined): string {
  if (!ts) return t("alerts.noData");
  const d = new Date(ts);
  return Number.isNaN(d.getTime()) ? t("alerts.noData") : d.toISOString().slice(0, 16).replace("T", " ");
}

export function AlertsPage() {
  // Con su firma comprobada sobre los mismos bytes (V9).
  const state = useApi("alerts-latest", getAlertsLatestSigned, REFRESH_MS);
  return (
    <section aria-labelledby="alertas-titulo" className="space-y-6">
      <header className="space-y-2">
        <h1 id="alertas-titulo" className="vs-h1">
          {t("alerts.title")}
        </h1>
        <PagePurpose k="purpose.alerts" />
        <p className="vs-lead max-w-[62ch]">{t("alerts.lead")}</p>
      </header>
      {state.status === "loading" ? <Loading label={t("alerts.loading")} /> : null}
      {state.status === "error" ? <LoadError error={state.error} onRetry={state.retry} /> : null}
      {state.status === "ok" ? <AlertsView alerts={state.data.doc.alerts} generatedAt={state.data.doc.generated_at} /> : null}
      {state.status === "ok" ? <SignatureNote check={state.data.signature} what={t("alerts.signature.what")} /> : null}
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
  // Vigentes = sin retirar (A9). Una retirada conserva el nivel y sale en la tabla, marcada, pero no
  // suma en «alertas vigentes»: se cuenta aparte.
  const active = all.filter(isActive).length;
  const withdrawn = all.length - active;
  return (
    <>
      {/* La clave rehace el buscador si la búsqueda cambia desde fuera (p. ej. «Quitar los filtros»). */}
      <Filters key={filters.q ?? ""} filters={filters} vendors={vendors} detailed={detailed} onChange={go} />
      {ignored.length ? (
        <p role="status" className="text-sm">
          <span aria-hidden="true">! </span>
          {t("alerts.filter.ignored", { x: ignored.join(t("alerts.filter.ignored.join")) })}
        </p>
      ) : null}
      {!detailed ? (
        <p role="status" className="text-sm text-muted-foreground">
          {t("alerts.legacy")}
        </p>
      ) : null}
      <p aria-live="polite" className="text-sm" data-testid="alerts-count">
        {all.length === 0
          ? null
          : filtered
            ? t("alerts.count.filtered", { n: shown.length, total: all.length })
            : `${tp("alerts.count", active)}${withdrawn ? ` ${tp("alerts.count.withdrawn", withdrawn)}` : ""}`}{" "}
        {filtered ? (
          <Link className="underline underline-offset-4" to={paths().alerts}>
            {t("alerts.clear")}
          </Link>
        ) : null}
      </p>
      {all.length === 0 ? (
        <p data-testid="alerts-empty">{t("alerts.empty")}</p>
      ) : shown.length === 0 ? (
        <p data-testid="alerts-empty-filtered">{t("alerts.empty.filtered")}</p>
      ) : (
        <AlertsTable alerts={shown} search={search} />
      )}
      <p className="text-xs text-muted-foreground">
        {t("alerts.foot.source")}{" "}
        {rt(
          "alerts.foot",
          {
            src: () => (
              <a className="underline underline-offset-4" href={`${config.apiBaseUrl}/v1/feed/alerts/latest.json`}>
                /v1/feed/alerts/latest.json
              </a>
            ),
          },
          { when: when(generatedAt) },
        )}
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
      <form role="search" aria-label={t("alerts.search.form")} onSubmit={submit} className="flex items-end gap-2">
        <div className="grid gap-1">
          <label htmlFor={`${ids}-q`} className="text-xs text-muted-foreground">
            {t("alerts.search.label")}
          </label>
          <input id={`${ids}-q`} type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="CVE-2026-1234" className={`${fieldClass} w-48 font-mono`} />
        </div>
        <button type="submit" className={`${fieldClass} px-3`}>
          {t("alerts.search.button")}
        </button>
      </form>
      <div className="grid gap-1">
        <label htmlFor={`${ids}-nivel`} className="text-xs text-muted-foreground">
          {t("alerts.filter.level")}
        </label>
        <select id={`${ids}-nivel`} value={filters.nivel ?? ""} onChange={(e) => onChange("nivel", e.target.value || null)} className={fieldClass}>
          <option value="">{t("alerts.filter.all")}</option>
          {ALERT_LEVELS.map((lv) => (
            <option key={lv} value={lv}>
              {LEVEL_TEXT[lv]}
            </option>
          ))}
        </select>
      </div>
      <div className="grid gap-1">
        <label htmlFor={`${ids}-tipo`} className="text-xs text-muted-foreground">
          {t("alerts.filter.type")}
        </label>
        <select id={`${ids}-tipo`} value={filters.tipo ?? ""} disabled={!detailed} onChange={(e) => onChange("tipo", e.target.value || null)} className={fieldClass}>
          <option value="">{t("alerts.filter.all")}</option>
          {FLOW_DEVICE_TYPES.map((dt) => (
            <option key={dt} value={dt}>
              {DEVICE_KIND_LABEL[dt]}
            </option>
          ))}
        </select>
      </div>
      <div className="grid gap-1">
        <label htmlFor={`${ids}-fab`} className="text-xs text-muted-foreground">
          {t("alerts.filter.vendor")}
        </label>
        <select id={`${ids}-fab`} value={filters.fabricante ?? ""} disabled={!detailed} onChange={(e) => onChange("fabricante", e.target.value || null)} className={fieldClass}>
          <option value="">{t("alerts.filter.all")}</option>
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
      <TableCaption className="sr-only">{t("alerts.table.caption")}</TableCaption>
      <TableHeader>
        <TableRow>
          <TableHead scope="col">{t("alerts.col.alert")}</TableHead>
          <TableHead scope="col">{t("alerts.col.level")}</TableHead>
          <TableHead scope="col">{t("alerts.col.type")}</TableHead>
          <TableHead scope="col">{t("alerts.col.product")}</TableHead>
          <TableHead scope="col">{t("alerts.col.cvss")}</TableHead>
          <TableHead scope="col">{t("alerts.col.kevDue")}</TableHead>
          <TableHead scope="col">{t("alerts.col.first")}</TableHead>
          <TableHead scope="col">{t("alerts.col.last")}</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {alerts.map((a) => {
          const href = `${paths().detail}/${encodeURIComponent(a.id)}`;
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
                  <span className="sr-only">{t("alerts.row.open")}</span>
                </Link>
                {a.withdrawn ? (
                  <span className="ml-2 rounded border border-current px-1 font-sans text-xs" data-testid="withdrawn">
                    {a.withdrawn_at ? t("alerts.withdrawn.on", { date: fmtDay(a.withdrawn_at) }) : t("alerts.withdrawn")}
                  </span>
                ) : null}
              </TableHead>
              <TableCell>
                {/* La insignia dice el nivel con su letra y, a los lectores de pantalla, qué significa. */}
                <LevelBadge level={lv} />
              </TableCell>
              <TableCell>
                {a.device_type ? (
                  <Link className={linkOnTop} to={{ pathname: paths().alerts, search: withFilter(search, "tipo", a.device_type) }}>
                    {DEVICE_KIND_LABEL[a.device_type]}
                    <span className="sr-only">{t("alerts.row.filterType")}</span>
                  </Link>
                ) : (
                  <span className="text-muted-foreground">{t("alerts.noData")}</span>
                )}
              </TableCell>
              <TableCell className="whitespace-normal">
                {a.vendor ? (
                  <Link className={linkOnTop} to={{ pathname: paths().alerts, search: withFilter(search, "fabricante", a.vendor) }}>
                    {a.vendor}
                    <span className="sr-only">{t("alerts.row.filterVendor")}</span>
                  </Link>
                ) : (
                  <span className="text-muted-foreground">{t("alerts.vendor.noData")}</span>
                )}
                {a.product ? <span className="text-muted-foreground"> · {a.product}</span> : null}
              </TableCell>
              <TableCell className="font-mono">{typeof a.cvss_score === "number" ? a.cvss_score.toFixed(1) : <span className="font-sans text-muted-foreground">{t("alerts.noData")}</span>}</TableCell>
              <TableCell className="font-mono">{a.kev_due_date ? fmtDay(a.kev_due_date) : <span className="font-sans text-muted-foreground">{t("alerts.kev.none")}</span>}</TableCell>
              <TableCell className="font-mono">{when(a.first_alerted_at)}</TableCell>
              <TableCell className="font-mono">
                <Link className={linkOnTop} to={`${href}#historia`} state={from}>
                  {when(a.level_changed_at ?? a.modified)}
                  <span className="sr-only">{t("alerts.row.history", { id: a.id })}</span>
                </Link>
              </TableCell>
            </TableRow>
          );
        })}
      </TableBody>
    </Table>
  );
}
