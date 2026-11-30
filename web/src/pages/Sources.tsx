import { SourceBeams } from "@/components/SourceBeams";
import { LoadError, Loading } from "@/components/States";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCaption, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import type { RunStatus } from "@/fixtures/restricted";
import { useApi } from "@/hooks/useApi";
import { utc } from "@/lib/format";
import { loadSourcesPage, type SourceRow } from "@/lib/sourcesHealth";

/**
 * Fuentes (VS-FRONT-IA-2, punto 10): pública y con datos reales. ¿Qué fuentes responden y desde
 * cuándo falta alguna? Estado y «desde cuándo» de la cabeza del índice; última lectura correcta de
 * `source_runs` del documento del día. Sin texto de error ni umbrales internos.
 */

const REFRESH_MS = 5 * 60_000;

const STATE: Record<string, { mark: string; label: string }> = {
  ok: { mark: "●", label: "Responde" },
  partial: { mark: "◐", label: "Parcial" },
  unknown: { mark: "▲", label: "Sin datos" },
};
const stateOf = (s: string) => STATE[s] ?? STATE.unknown;
const beamStatus = (s: string): RunStatus => (s === "ok" || s === "partial" ? s : "unknown");

export function SourcesPage() {
  const state = useApi("sources-page", loadSourcesPage, REFRESH_MS);
  return (
    <section aria-labelledby="fuentes-titulo" className="space-y-6">
      <header className="space-y-2">
        <h1 id="fuentes-titulo" className="text-2xl font-semibold tracking-tight">
          Fuentes
        </h1>
        <p className="max-w-[62ch] text-muted-foreground">Estado de cada fuente y hora de su última lectura. Si una fuente no responde, se marca «Sin datos».</p>
      </header>
      {state.status === "loading" ? <Loading label="Cargando el estado de las fuentes…" /> : null}
      {state.status === "error" ? <LoadError error={state.error} onRetry={state.retry} /> : null}
      {state.status === "ok" ? <SourcesView rows={state.data.rows} withRuns={state.data.withRuns} modified={state.data.modified} /> : null}
    </section>
  );
}

function SourcesView({ rows, withRuns, modified }: { rows: SourceRow[]; withRuns: boolean; modified: string | null }) {
  if (rows.length === 0) {
    return (
      <p role="status" data-testid="sources-empty">
        La API todavía no publica el estado de las fuentes: no sabemos cuáles responden.
      </p>
    );
  }
  const down = rows.filter((r) => !r.ok);
  return (
    <>
      <p data-testid="sources-summary" className="text-sm">
        <span aria-hidden="true">{down.length ? "▲ " : "● "}</span>
        {down.length === 0
          ? "Todas las fuentes tienen datos."
          : down.some((r) => r.status !== "partial")
            ? "Hay fuentes sin datos. Lo que depende de ellas no se puede confirmar."
            : "Algunas fuentes tienen datos parciales."}
        {modified ? ` Última publicación del feed: ${utc(modified)}.` : ""}
      </p>
      <Card>
        <CardHeader>
          <CardTitle>
            <h2>Estado y última lectura</h2>
          </CardTitle>
          <CardDescription>
            {withRuns
              ? "Estado de cada fuente, desde cuándo lo tiene y su última lectura correcta de hoy."
              : "Estado de cada fuente y desde cuándo lo tiene. La última lectura correcta sale del documento del día, que la API todavía no publica."}
          </CardDescription>
        </CardHeader>
        <CardContent>
          <Table data-testid="sources-table">
            <TableCaption className="sr-only">Estado de cada fuente</TableCaption>
            <TableHeader>
              <TableRow>
                <TableHead scope="col">Fuente</TableHead>
                <TableHead scope="col">Estado</TableHead>
                <TableHead scope="col">Desde (UTC)</TableHead>
                <TableHead scope="col">Última lectura correcta (UTC)</TableHead>
                <TableHead scope="col">Lecturas hoy</TableHead>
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
                      {st.label}
                    </TableCell>
                    <TableCell className="font-mono text-xs">
                      {r.ok ? utc(r.since) : <span data-testid="failing-since">{r.status === "partial" ? utc(r.since) : `Sin datos desde ${utc(r.since)}`}</span>}
                    </TableCell>
                    <TableCell className="font-mono text-xs">
                      {!withRuns ? <span className="font-sans text-muted-foreground">sin datos</span> : r.lastOk ? utc(r.lastOk) : <span className="font-sans">ninguna hoy</span>}
                    </TableCell>
                    <TableCell className="font-mono">{r.runs === null ? <span className="font-sans text-muted-foreground">sin datos</span> : r.runs}</TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
          <p className="mt-3 text-xs text-muted-foreground">
            Fuente: cabecera de /v1/feed/all/changes (sources){withRuns ? " y /v1/today/flow.json (source_runs)" : ""}. El texto de los errores no se publica.
          </p>
        </CardContent>
      </Card>
      <Card>
        <CardHeader>
          <CardTitle>
            <h2>Flujo hacia el núcleo</h2>
          </CardTitle>
          <CardDescription>Cada fuente alimenta el núcleo; una fuente sin datos se ve cortada.</CardDescription>
        </CardHeader>
        <CardContent>
          <SourceBeams sources={rows.map((r) => ({ name: r.name, status: beamStatus(r.status) }))} />
        </CardContent>
      </Card>
    </>
  );
}
