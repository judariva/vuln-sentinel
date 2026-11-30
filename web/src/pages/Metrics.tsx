import { lazy, startTransition, Suspense, useEffect, useRef, useState, type ReactNode } from "react";
import { getMetricsDaily } from "@/api/client";
import { alertsPerDay, changesByType, detection, funnel, kevLead } from "@/api/metrics";
import type { MetricsDaily } from "@/api/types";
import { LoadError, Loading } from "@/components/States";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCaption, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { useApi } from "@/hooks/useApi";
import { useVisible } from "@/hooks/useVisible";
import { whenIdle } from "@/lib/capabilities";
import { changeLabel } from "@/lib/format";
import type { ChartSpec } from "@/pages/MetricsCharts";
import { Link } from "react-router";
import { PATHS } from "@/routes";
import { SignatureNote } from "@/components/SignatureNote";
import { getAlertsLatestSigned } from "@/lib/signed";
import { casos, cost, detectionCases, kevCoherence, kevLeadCases, kevLeadDays, misses } from "@/lib/transparency";

// Recharts va en su propio bloque (T8b): los textos y las tablas con las cifras se pintan antes.
const MetricsChart = lazy(() => import("@/pages/MetricsCharts"));

export function MetricsPage() {
  const state = useApi("metrics", (signal) => getMetricsDaily(signal));
  // V9: la firma de la lista de alertas, comprobada aquí sobre los bytes que llegan.
  const signed = useApi("transparency-sig", getAlertsLatestSigned);
  const signature =
    signed.status === "error" ? (
      <SignatureNote check={{ ok: false, reason: "unavailable", kid: null, sha256: null }} what="la lista de alertas" />
    ) : (
      <SignatureNote check={signed.status === "ok" ? signed.data.signature : null} what="la lista de alertas (/v1/feed/alerts/latest.json)" />
    );
  return (
    <section aria-labelledby="transparencia-titulo" className="space-y-6">
      {/* Antes «Métricas» (VS-FRONT-IA-1, decisión 2). El reparto de sus piezas entre Tendencias y
          esta página es de la fase 2. */}
      <h1 id="transparencia-titulo" className="text-2xl font-semibold tracking-tight">
        Transparencia
      </h1>
      {state.status === "loading" && <Loading />}
      {state.status === "error" && <LoadError error={state.error} onRetry={state.retry} />}
      {state.status === "ok" && <MetricsView doc={state.data} signature={signature} />}
    </section>
  );
}

/**
 * Gráfica que se monta al acercarse a la pantalla y con el navegador libre (T8b). Recharts mide y
 * maqueta al montar: las cinco a la vez, junto con los datos, bloqueaban el hilo principal. Así
 * cada una va en su propia tarea, después de las tablas. El hueco tiene el mismo alto (sin saltos)
 * y las cifras que importan están además en tablas, que se pintan siempre.
 */
function LazyChart({ spec, label }: { spec: ChartSpec; label: string }) {
  const ref = useRef<HTMLDivElement>(null);
  const visible = useVisible(ref);
  const [idle, setIdle] = useState(false);
  useEffect(() => {
    if (!visible) return;
    // En una transición: React puede trocear el render de Recharts en vez de una sola tarea larga.
    return whenIdle(() => startTransition(() => setIdle(true)));
  }, [visible]);
  return (
    <div ref={ref} className="h-64 w-full">
      {visible && idle ? (
        <Suspense fallback={null}>
          <MetricsChart spec={spec} label={label} />
        </Suspense>
      ) : null}
    </div>
  );
}

function ChartCard({ title, description, children }: { title: string; description: string; children: ReactNode }) {
  return (
    <Card>
      <CardHeader>
        <CardTitle>
          <h2>{title}</h2>
        </CardTitle>
        <CardDescription>{description}</CardDescription>
      </CardHeader>
      <CardContent>{children}</CardContent>
    </Card>
  );
}

/**
 * «Embudo del periodo» y «Tipos de cambio»: series del periodo, no de confianza. Desde VS-FRONT-IA-2
 * (punto 11) viven en Tendencias.
 */
export function PeriodCards({ doc }: { doc: MetricsDaily }) {
  const steps = funnel(doc.rows);
  const types = changesByType(doc.rows).map((t) => ({ ...t, label: changeLabel(t.type) }));
  return (
    <div className="grid gap-4 lg:grid-cols-2" data-testid="period-cards">
        <ChartCard title="Embudo del periodo" description={`Ingeridas → elegibles → candidatas → A, B o C, del ${doc.from} al ${doc.to}.`}>
          <LazyChart spec={{ kind: "funnel", data: steps }} label="Gráfica del embudo" />
          <Table className="mt-4">
            <TableCaption className="sr-only">Embudo en cifras</TableCaption>
            <TableHeader>
              <TableRow>
                {steps.map((s) => (
                  <TableHead key={s.step} scope="col">
                    {s.step}
                  </TableHead>
                ))}
              </TableRow>
            </TableHeader>
            <TableBody>
              <TableRow>
                {steps.map((s) => (
                  <TableCell key={s.step} className="font-mono">
                    {s.value.toLocaleString("es-ES")}
                  </TableCell>
                ))}
              </TableRow>
            </TableBody>
          </Table>
        </ChartCard>

        <ChartCard title="Tipos de cambio" description="Cambios publicados en el feed completo, por tipo, en el periodo.">
          <LazyChart spec={{ kind: "types", data: types }} label="Cambios por tipo" />
          <Table className="mt-4">
            <TableCaption className="sr-only">Cambios por tipo en cifras</TableCaption>
            <TableHeader>
              <TableRow>
                <TableHead scope="col">Tipo</TableHead>
                <TableHead scope="col">Cambios</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {types.map((t) => (
                <TableRow key={t.type}>
                  <TableCell>{t.label}</TableCell>
                  <TableCell className="font-mono">{t.value.toLocaleString("es-ES")}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </ChartCard>
    </div>
  );
}

export function MetricsView({ doc, signature }: { doc: MetricsDaily; signature?: ReactNode }) {
  const perDay = alertsPerDay(doc.rows);
  const det = detection(doc.rows);
  const lead = kevLead(doc.rows);
  const detCases = detectionCases(doc.rows, det.day);
  const leadDays = kevLeadDays(doc.rows);
  const leadCases = kevLeadCases(doc.rows); // null si la API no publica `kev_lead.n`
  const miss = misses(doc.rows);
  const coh = kevCoherence(doc.rows);
  const eur = cost(doc.rows);
  return (
    <>
      <p className="text-muted-foreground">
        Del {doc.from} al {doc.to} (UTC), precalculadas cada día en la base de datos del producto. El embudo y los tipos de cambio están en{" "}
        <Link className="underline underline-offset-4" to={PATHS.trends}>
          Tendencias
        </Link>
        .
      </p>
      <div className="grid gap-4 lg:grid-cols-2">
        {/* V7, siempre visible y arriba: lo que se nos escapó. */}
        <ChartCard title="Explotadas sin alerta" description="Altas en CISA KEV de productos expuestos que no tenían antes una alerta A o B nuestra, en el periodo.">
          <div data-testid="v7">
            {miss === null ? (
              <p className="text-sm">Todavía sin datos: la API no publica esta cifra en el periodo.</p>
            ) : (
              <p className="text-sm">
                <b className="font-mono text-2xl font-semibold">{miss.total.toLocaleString("es-ES")}</b>{" "}
                {miss.total === 0 ? `Todavía ningún caso en ${miss.days} ${miss.days === 1 ? "día" : "días"} con dato.` : `en ${miss.days} ${miss.days === 1 ? "día" : "días"} con dato.`}
              </p>
            )}
          </div>
        </ChartCard>

        {/* V10: coherencia de A con KEV (VS-API-4). */}
        <ChartCard title="Coherencia de A con KEV" description="Si nuestras A están en el catálogo de CISA, y si lo que entra en KEV tuvo antes una A nuestra.">
          <div data-testid="v10" className="space-y-2 text-sm">
            {coh === null ? (
              <p>Todavía sin datos: la métrica sale con el cálculo diario de las 05:00 UTC.</p>
            ) : (
              <>
                <p>
                  A que están en KEV: <b className="font-mono">{coh.aInKev.toLocaleString("es-ES")}</b> de {casos(coh.aTotal)}.
                </p>
                <p>
                  Altas de KEV sin A nuestra: <b className="font-mono">{coh.kevNotA.toLocaleString("es-ES")}</b> de {casos(coh.kevTotal)}
                  {coh.kevNotACves.length ? (
                    <>
                      : <span className="font-mono">{coh.kevNotACves.join(", ")}</span>
                    </>
                  ) : null}
                  .
                </p>
                <p>
                  Ventaja de la A sobre el alta en KEV:{" "}
                  {coh.leadP50 === null ? (
                    `todavía ningún caso.`
                  ) : (
                    <>
                      mediana <b className="font-mono">{coh.leadP50.toLocaleString("es-ES")}</b> días ({casos(coh.leadN)}; positivo = antes). Precisión de un día.
                    </>
                  )}
                </p>
                <p className="text-xs text-muted-foreground">{`${coh.days} ${coh.days === 1 ? "día" : "días"} con dato.`}</p>
              </>
            )}
          </div>
        </ChartCard>

        <ChartCard title="Alertas por día y nivel" description="Lo que despierta a alguien: A, B y C de cada día.">
          <LazyChart spec={{ kind: "perDay", data: perDay }} label="Alertas por día y nivel" />
        </ChartCard>

        <ChartCard
          title="Tiempo de detección"
          description={`p50 y p95 por nivel, en minutos, del ${det.day ?? "—"}: desde que la fuente publica hasta la alerta.`}
        >
          <LazyChart spec={{ kind: "detection", data: det.byLevel }} label="Tiempo de detección por nivel" />
          <Table className="mt-4">
            <TableCaption className="sr-only">Tiempo de detección en cifras</TableCaption>
            <TableHeader>
              <TableRow>
                <TableHead scope="col">Nivel</TableHead>
                <TableHead scope="col">p50 (min)</TableHead>
                <TableHead scope="col">p95 (min)</TableHead>
                <TableHead scope="col">Casos</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {det.byLevel.map((d) => {
                const n = detCases[d.level as "A" | "B" | "C"];
                return (
                  <TableRow key={d.level}>
                    <TableCell>{d.level}</TableCell>
                    <TableCell className="font-mono">{d.p50 ?? "—"}</TableCell>
                    <TableCell className="font-mono">{d.p95 ?? "—"}</TableCell>
                    <TableCell className="font-mono" data-testid={`v5-cases-${d.level}`}>
                      {/* Un percentil sin alertas ese día no cuadra: no se inventa un número de casos. */}
                      {n === null || (n === 0 && d.p50 !== null) ? "sin dato" : n === 0 ? "ningún caso" : n.toLocaleString("es-ES")}
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        </ChartCard>

        <ChartCard
          title="Ventaja sobre KEV"
          description="Horas entre la primera alerta B o C y la entrada en CISA KEV (positivo = antes). Precisión ±15 min."
        >
          {lead.length === 0 ? (
            <p className="text-sm text-muted-foreground" data-testid="v6">
              Todavía ningún caso: ninguna B o C ha entrado después en KEV en el periodo.
            </p>
          ) : (
            <>
              <LazyChart spec={{ kind: "kevLead", data: lead }} label="Ventaja sobre KEV en horas" />
              <p className="mt-2 text-sm" data-testid="v6">
                {leadCases === null ? (
                  `Días con algún caso: ${leadDays.toLocaleString("es-ES")}. La API publica la mediana de cada día, todavía sin el número de casos de ese día.`
                ) : (
                  <>
                    Casos en el periodo: <b className="font-mono">{leadCases.cases.toLocaleString("es-ES")}</b>.
                    {/* Días de antes de `kev_lead.n` (VS-API-5): se sabe que hubo caso, no cuántos. */}
                    {leadCases.unknownDays > 0
                      ? ` Más ${leadCases.unknownDays.toLocaleString("es-ES")} ${leadCases.unknownDays === 1 ? "día" : "días"} con algún caso sin el número de casos.`
                      : null}
                  </>
                )}
              </p>
            </>
          )}
        </ChartCard>

        <ChartCard title="Coste" description="Lo que cuesta tener el monitor en marcha, en euros, por proveedor, en el periodo.">
          <div data-testid="v8" className="text-sm">
            {eur === null ? (
              <p>Todavía sin datos de coste en el periodo.</p>
            ) : (
              <p>
                <b className="font-mono text-2xl font-semibold">{eur.total.toLocaleString("es-ES", { maximumFractionDigits: 2 })} €</b>{" "}
                {eur.byProvider.map((p) => `${p.provider} ${p.eur.toLocaleString("es-ES", { maximumFractionDigits: 2 })} €`).join(" · ")}
              </p>
            )}
          </div>
        </ChartCard>

        <ChartCard title="Firma" description="Cada documento del feed va firmado. El portal comprueba la firma en tu navegador.">
          <div data-testid="v9">{signature ?? <p className="text-sm">Sin documento firmado que comprobar.</p>}</div>
        </ChartCard>
      </div>
    </>
  );
}
