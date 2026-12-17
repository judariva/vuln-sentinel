import { SourceBeams } from "@/components/SourceBeams";
import { LoadError, Loading } from "@/components/States";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCaption, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import type { RunStatus } from "@/fixtures/restricted";
import { useApi } from "@/hooks/useApi";
import { t, type PlainKey } from "@/i18n";
import "@/i18n/shared";
import "@/i18n/sources";
import { utc } from "@/lib/format";
import { loadSourcesPage, type SourceRow } from "@/lib/sourcesHealth";
import { paths, SOURCES_ANCHOR } from "@/routes";
import { useEffect } from "react";
import { Link, useLocation } from "react-router";

/**
 * Fuentes (VS-FRONT-IA-2, punto 10): pública y con datos reales. ¿Qué fuentes responden y desde
 * cuándo falta alguna? Estado y «desde cuándo» de la cabeza del índice; última lectura correcta de
 * `source_runs` del documento del día. Sin texto de error ni umbrales internos.
 */

const REFRESH_MS = 5 * 60_000;

const STATE: Record<string, { mark: string; label: PlainKey }> = {
  ok: { mark: "●", label: "source.ok" },
  partial: { mark: "◐", label: "source.partial" },
  unknown: { mark: "▲", label: "source.unknown" },
};
const stateOf = (s: string) => STATE[s] ?? STATE.unknown;
const beamStatus = (s: string): RunStatus => (s === "ok" || s === "partial" ? s : "unknown");

/**
 * Fuentes como sección de En vivo (VS-NAV-1, decisión 2 de VS-PAGES-1). Es la antigua página
 * `/fuentes`, sin cambiar sus datos ni su diseño: solo baja un nivel de título (H2 y H3). `/fuentes`
 * redirige a `#fuentes`; al llegar con esa ancla, la sección se trae a la vista cuando ya tiene datos.
 * Con `?ejemplo`, En vivo no llama a la API: la sección lo dice y enlaza al estado real.
 */
export function SourcesSection() {
  const { search } = useLocation();
  const example = new URLSearchParams(search).has("ejemplo");
  return (
    <section id={SOURCES_ANCHOR} aria-labelledby="fuentes-titulo" className="scroll-mt-4 space-y-6" data-testid="sources-section">
      <header className="space-y-2">
        <h2 id="fuentes-titulo" className="text-xl font-semibold tracking-tight">
          {t("sources.title")}
        </h2>
        <p className="max-w-[62ch] text-muted-foreground">{t("sources.lead")}</p>
      </header>
      {example ? (
        <p data-testid="sources-example">
          {t("sources.example")}{" "}
          <Link className="underline underline-offset-4" to={`${paths().live}#${SOURCES_ANCHOR}`}>
            {t("sources.example.link")}
          </Link>
        </p>
      ) : (
        <SourcesLive />
      )}
    </section>
  );
}

function SourcesLive() {
  const state = useApi("sources-page", loadSourcesPage, REFRESH_MS);
  const { hash } = useLocation();
  const loaded = state.status !== "loading";
  useEffect(() => {
    // `?.()`: jsdom no tiene scrollIntoView; un salto que falla no puede tumbar la pantalla.
    if (loaded && hash === `#${SOURCES_ANCHOR}`) document.getElementById(SOURCES_ANCHOR)?.scrollIntoView?.();
  }, [loaded, hash]);
  return (
    <>
      {state.status === "loading" ? <Loading label={t("sources.loading")} /> : null}
      {state.status === "error" ? <LoadError error={state.error} onRetry={state.retry} /> : null}
      {state.status === "ok" ? <SourcesView rows={state.data.rows} withRuns={state.data.withRuns} runsCut={state.data.runsCut} modified={state.data.modified} /> : null}
    </>
  );
}

function SourcesView({ rows, withRuns, runsCut, modified }: { rows: SourceRow[]; withRuns: boolean; runsCut: boolean; modified: string | null }) {
  if (rows.length === 0) {
    return (
      <p role="status" data-testid="sources-empty">
        {t("sources.empty")}
      </p>
    );
  }
  const down = rows.filter((r) => !r.ok);
  return (
    <>
      <p data-testid="sources-summary" className="text-sm">
        <span aria-hidden="true">{down.length ? "▲ " : "● "}</span>
        {down.length === 0
          ? t("sources.summary.complete")
          : down.some((r) => r.status !== "partial")
            ? t("sources.summary.noData")
            : t("sources.summary.partial")}
        {modified ? ` ${t("sources.lastPublish", { at: utc(modified) })}` : ""}
      </p>
      <Card>
        <CardHeader>
          <CardTitle>
            <h3>{t("sources.table.title")}</h3>
          </CardTitle>
          <CardDescription>{withRuns ? t("sources.table.desc.runs") : t("sources.table.desc.noRuns")}</CardDescription>
        </CardHeader>
        <CardContent>
          <Table data-testid="sources-table">
            <TableCaption className="sr-only">{t("sources.table.caption")}</TableCaption>
            <TableHeader>
              <TableRow>
                <TableHead scope="col">{t("sources.col.source")}</TableHead>
                <TableHead scope="col">{t("sources.col.state")}</TableHead>
                <TableHead scope="col">{t("sources.col.since")}</TableHead>
                <TableHead scope="col">{t("sources.col.lastOk")}</TableHead>
                <TableHead scope="col">{t("sources.col.runs")}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.map((r) => {
                const st = stateOf(r.status);
                return (
                  <TableRow key={r.name} data-status={r.status}>
                    <TableHead scope="row" className="font-mono font-normal">
                      {r.name}
                    </TableHead>
                    <TableCell className={r.ok ? "" : "font-semibold"}>
                      <span aria-hidden="true" className="mr-1.5 font-mono">
                        {st.mark}
                      </span>
                      {t(st.label)}
                      {r.conflict ? (
                        <span className="mt-1 block font-sans text-xs font-normal text-muted-foreground" data-testid="source-conflict">
                          {t("sources.conflict")}
                        </span>
                      ) : null}
                    </TableCell>
                    <TableCell className="font-mono text-xs">
                      {r.ok || !r.since ? utc(r.since) : <span data-testid="failing-since">{r.status === "partial" ? utc(r.since) : t("sources.failingSince", { date: utc(r.since) })}</span>}
                    </TableCell>
                    <TableCell className="font-mono text-xs">
                      {!withRuns ? <span className="font-sans text-muted-foreground">{t("sources.noData")}</span> : r.lastOk ? utc(r.lastOk) : <span className="font-sans">{t("sources.noneToday")}</span>}
                    </TableCell>
                    <TableCell className="font-mono" data-testid="source-runs">
                      {r.runs === null ? (
                        <span className="font-sans text-muted-foreground">{t("sources.noData")}</span>
                      ) : runsCut ? (
                        // `source_runs` en el tope del contrato: pueden faltar las primeras del día.
                        <span className="font-sans">{t("sources.runs.atLeast", { n: String(r.runs) })}</span>
                      ) : (
                        r.runs
                      )}
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
          <p className="mt-3 text-xs text-muted-foreground">
            {withRuns ? t("sources.foot.runs") : t("sources.foot")}
            {runsCut ? <span data-testid="runs-cut"> {t("sources.foot.runsCut")}</span> : null}
          </p>
        </CardContent>
      </Card>
      <Card>
        <CardHeader>
          <CardTitle>
            <h3>{t("sources.flow.title")}</h3>
          </CardTitle>
          <CardDescription>{t("sources.flow.desc")}</CardDescription>
        </CardHeader>
        <CardContent>
          <SourceBeams sources={rows.map((r) => ({ name: r.name, status: beamStatus(r.status) }))} />
        </CardContent>
      </Card>
    </>
  );
}
