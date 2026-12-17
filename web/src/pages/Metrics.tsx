import { lazy, startTransition, Suspense, useEffect, useRef, useState, type ReactNode } from "react";
import { getMetricsCost, getMetricsDaily } from "@/api/client";
import { alertsPerDay, changesByType, detection, funnel, kevLead } from "@/api/metrics";
import type { CostDoc, MetricsDaily } from "@/api/types";
import { LoadError, Loading } from "@/components/States";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCaption, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { useApi } from "@/hooks/useApi";
import { useVisible } from "@/hooks/useVisible";
import { fmtNum, t, tp, type PlainKey } from "@/i18n";
import "@/i18n/transparency";
import { rt } from "@/i18n/rich";
import { whenIdle } from "@/lib/capabilities";
import { changeLabel } from "@/lib/changeLabel";
import type { ChartSpec } from "@/pages/MetricsCharts";
import { Link } from "react-router";
import { paths } from "@/routes";
import { SignatureNote } from "@/components/SignatureNote";
import { getAlertsLatestSigned } from "@/lib/signed";
import { casos, detectionCases, kevCoherence, kevLeadCases, kevLeadDays, misses, MISSES_MIN_FOR_PERCENT, monthCost } from "@/lib/transparency";
import { PagePurpose } from "@/components/PagePurpose";

// Recharts va en su propio bloque (T8b): los textos y las tablas con las cifras se pintan antes.
const MetricsChart = lazy(() => import("@/pages/MetricsCharts"));

export function MetricsPage() {
  const state = useApi("metrics", (signal) => getMetricsDaily(signal));
  // R9: el coste sale del documento mensual. Si no llega, la tarjeta dice «Sin datos»; el resto sigue.
  const costState = useApi("metrics-cost", (signal) => getMetricsCost(signal));
  // V9: la firma de la lista de alertas, comprobada aquí sobre los bytes que llegan.
  const signed = useApi("transparency-sig", getAlertsLatestSigned);
  const signature =
    signed.status === "error" ? (
      <SignatureNote check={{ ok: false, reason: "unavailable", kid: null, sha256: null }} what={t("transparency.signature.what")} />
    ) : (
      <SignatureNote check={signed.status === "ok" ? signed.data.signature : null} what={t("transparency.signature.what.path")} />
    );
  return (
    <section aria-labelledby="transparencia-titulo" className="space-y-6">
      {/* Antes «Métricas» (VS-FRONT-IA-1, decisión 2). El reparto de sus piezas entre Tendencias y
          esta página es de la fase 2. */}
      <h1 id="transparencia-titulo" className="text-2xl font-semibold tracking-tight">
        {t("transparency.title")}
      </h1>
      <PagePurpose k="purpose.transparency" />
      {state.status === "loading" && <Loading />}
      {state.status === "error" && <LoadError error={state.error} onRetry={state.retry} />}
      {state.status === "ok" && <MetricsView doc={state.data} signature={signature} cost={costState.status === "ok" ? costState.data : null} />}
    </section>
  );
}

/**
 * Gráfica que se monta al entrar en pantalla y con el navegador libre (T8b). Recharts mide y
 * maqueta al montar: las cinco a la vez, junto con los datos, bloqueaban el hilo principal. Así
 * cada una va en su propia tarea, después de las tablas. El hueco tiene el mismo alto (sin saltos).
 *
 * Sin margen de anticipo (VS-PERF-1): con 200 px, en móvil la primera gráfica, que queda bajo el
 * pliegue, descargaba y ejecutaba Recharts durante la carga (Lighthouse Transparencia: TBT y LCP).
 */
function LazyChart({ spec, label }: { spec: ChartSpec; label: string }) {
  const ref = useRef<HTMLDivElement>(null);
  const visible = useVisible(ref, "0px");
  const [idle, setIdle] = useState(false);
  useEffect(() => {
    if (!visible) return;
    // En una transición: React puede trocear el render de Recharts en vez de una sola tarea larga.
    return whenIdle(() => startTransition(() => setIdle(true)));
  }, [visible]);
  return (
    <div ref={ref} className="h-64 w-full" data-testid="chart-slot">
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

/** Nombre de cada etapa del embudo del periodo (`api/metrics` las da en español, como id). */
const STEP_KEY: Record<string, PlainKey> = {
  "Vistas por primera vez": "transparency.step.firstSeen",
  Elegibles: "transparency.step.eligible",
  Candidatas: "transparency.step.candidates",
  "A, B o C": "transparency.step.alerted",
};

/**
 * «Embudo del periodo» y «Tipos de cambio»: series del periodo, no de confianza. Desde VS-FRONT-IA-2
 * (punto 11) viven en Tendencias.
 */
export function PeriodCards({ doc }: { doc: MetricsDaily }) {
  const steps = funnel(doc.rows).map((s) => ({ ...s, step: STEP_KEY[s.step] ? t(STEP_KEY[s.step]) : s.step }));
  const types = changesByType(doc.rows).map((ct) => ({ ...ct, label: changeLabel(ct.type) }));
  return (
    <div className="grid gap-4 lg:grid-cols-2" data-testid="period-cards">
        <ChartCard title={t("transparency.funnel.title")} description={t("metrics.funnel.caption")}>
          <LazyChart spec={{ kind: "funnel", data: steps }} label={t("transparency.funnel.chart")} />
          <Table className="mt-4">
            <TableCaption className="sr-only">{t("transparency.funnel.table")}</TableCaption>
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
                    {fmtNum(s.value)}
                  </TableCell>
                ))}
              </TableRow>
            </TableBody>
          </Table>
        </ChartCard>

        <ChartCard title={t("transparency.types.title")} description={t("transparency.types.desc")}>
          <LazyChart spec={{ kind: "types", data: types }} label={t("transparency.types.chart")} />
          <Table className="mt-4">
            <TableCaption className="sr-only">{t("transparency.types.table")}</TableCaption>
            <TableHeader>
              <TableRow>
                <TableHead scope="col">{t("transparency.types.col.type")}</TableHead>
                <TableHead scope="col">{t("transparency.types.col.n")}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {types.map((ct) => (
                <TableRow key={ct.type}>
                  <TableCell>{ct.label}</TableCell>
                  <TableCell className="font-mono">{fmtNum(ct.value)}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </ChartCard>
    </div>
  );
}

const eurFmt = (n: number) => fmtNum(n, { maximumFractionDigits: 2 });

export function MetricsView({ doc, signature, cost }: { doc: MetricsDaily; signature?: ReactNode; cost?: CostDoc | null }) {
  const perDay = alertsPerDay(doc.rows);
  const det = detection(doc.rows);
  const lead = kevLead(doc.rows);
  const detCases = detectionCases(doc.rows, det.day);
  const leadDays = kevLeadDays(doc.rows);
  const leadCases = kevLeadCases(doc.rows); // null si la API no publica `kev_lead.n`
  const miss = misses(doc.rows);
  const coh = kevCoherence(doc.rows);
  const month = doc.to.slice(0, 7);
  const eur = monthCost(cost, month);
  const mono = (c: string) => <b className="font-mono">{c}</b>;
  const bigMono = (c: string) => <b className="font-mono text-2xl font-semibold">{c}</b>;
  return (
    <>
      <p className="text-muted-foreground">
        {rt(
          "transparency.lead",
          {
            link: (c) => (
              <Link className="underline underline-offset-4" to={paths().trends}>
                {c}
              </Link>
            ),
          },
          { from: doc.from, to: doc.to },
        )}
      </p>
      <div className="grid gap-4 lg:grid-cols-2">
        {/* V7, siempre visible y arriba: lo que se nos escapó. */}
        <ChartCard title={t("transparency.kevMissed.title")} description={t("transparency.kevMissed.desc")}>
          <div data-testid="v7">
            {miss === null ? (
              <p className="text-sm">{t("transparency.kevMissed.none")}</p>
            ) : miss.eligible === 0 && miss.total === 0 ? (
              // N = 0: no hubo altas que evaluar. No es un 0 de fallos.
              <p className="text-sm">{t("transparency.kevMissed.zero")}</p>
            ) : miss.eligible === null || miss.eligible === 0 ? (
              // Sin denominador publicado no se inventa N: se dice lo que hay y lo que falta.
              <p className="text-sm">{rt(miss.total === 1 ? "transparency.kevMissed.noN.one" : "transparency.kevMissed.noN.other", { b: bigMono }, { x: fmtNum(miss.total) })}</p>
            ) : (
              <p className="text-sm">
                {rt(miss.eligible === 1 ? "transparency.kevMissed.of.one" : "transparency.kevMissed.of.other", { b: bigMono }, { x: fmtNum(miss.total), n: fmtNum(miss.eligible) })}
                {/* Con pocos casos, un porcentaje engaña: solo desde N ≥ 10. */}
                {miss.eligible >= MISSES_MIN_FOR_PERCENT ? <> {t("transparency.kevMissed.pct", { pct: fmtNum((miss.total / miss.eligible) * 100, { maximumFractionDigits: 0 }) })}</> : null}
              </p>
            )}
          </div>
        </ChartCard>

        {/* V10: coherencia de A con KEV (VS-API-4). */}
        <ChartCard title={t("transparency.kevConsistency.title")} description={t("transparency.kevConsistency.desc")}>
          <div data-testid="v10" className="space-y-2 text-sm">
            {coh === null ? (
              <p>{t("transparency.pending")}</p>
            ) : (
              <>
                <p>{rt("transparency.kevConsistency.aInKev", { b: mono }, { n: fmtNum(coh.aInKev), cases: casos(coh.aTotal) })}</p>
                <p>
                  {rt("transparency.kevConsistency.kevNotA", { b: mono }, { n: fmtNum(coh.kevNotA), cases: casos(coh.kevTotal) })}
                  {coh.kevNotACves.length ? (
                    <>
                      : <span className="font-mono">{coh.kevNotACves.join(", ")}</span>
                    </>
                  ) : null}
                  .
                </p>
                <p>
                  {t("transparency.kevConsistency.lead")}{" "}
                  {coh.leadP50 === null
                    ? t("transparency.kevConsistency.lead.none")
                    : rt("transparency.kevConsistency.lead.median", { b: mono }, { n: fmtNum(coh.leadP50), cases: casos(coh.leadN) })}
                </p>
                <p className="text-xs text-muted-foreground">{tp("transparency.daysWithData", coh.days)}</p>
              </>
            )}
          </div>
        </ChartCard>

        <ChartCard title={t("transparency.perDay.title")} description={t("metrics.perDay.caption")}>
          <LazyChart spec={{ kind: "perDay", data: perDay }} label={t("transparency.perDay.title")} />
        </ChartCard>

        <ChartCard title={t("transparency.detection.title")} description={t("metrics.detection.caption", { day: det.day ?? "—" })}>
          <LazyChart spec={{ kind: "detection", data: det.byLevel }} label={t("transparency.detection.chart")} />
          <Table className="mt-4">
            <TableCaption className="sr-only">{t("transparency.detection.table")}</TableCaption>
            <TableHeader>
              <TableRow>
                <TableHead scope="col">{t("transparency.detection.col.level")}</TableHead>
                <TableHead scope="col">p50 (min)</TableHead>
                <TableHead scope="col">p95 (min)</TableHead>
                <TableHead scope="col">{t("transparency.detection.col.cases")}</TableHead>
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
                      {n === null || (n === 0 && d.p50 !== null) ? t("transparency.noData") : n === 0 ? t("transparency.noCase") : fmtNum(n)}
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        </ChartCard>

        <ChartCard title={t("transparency.kevLead.title")} description={t("metrics.kevLead.caption")}>
          {lead.length === 0 ? (
            <p className="text-sm text-muted-foreground" data-testid="v6">
              {t("metrics.kevLead.empty")}
            </p>
          ) : (
            <>
              <LazyChart spec={{ kind: "kevLead", data: lead }} label={t("transparency.kevLead.chart")} />
              <p className="mt-2 text-sm" data-testid="v6">
                {leadCases === null ? (
                  t("transparency.daysWithCases", { n: leadDays })
                ) : (
                  <>
                    {rt("transparency.kevLead.cases", { b: mono }, { n: fmtNum(leadCases.cases) })}
                    {/* Días de antes de `kev_lead.n` (VS-API-5): se sabe que hubo caso, no cuántos. */}
                    {leadCases.unknownDays > 0 ? ` ${tp("transparency.kevLead.unknownDays", leadCases.unknownDays)}` : null}
                  </>
                )}
              </p>
            </>
          )}
        </ChartCard>

        <ChartCard title={t("transparency.cost.title")} description={t("transparency.cost.desc", { month })}>
          <div data-testid="v8" className="text-sm">
            {eur === null ? (
              <p>{t("transparency.cost.none", { month })}</p>
            ) : (
              <p>
                <b className="font-mono text-2xl font-semibold">{eurFmt(eur.total)} €</b> <span className="text-muted-foreground">{month}</span>{" "}
                {eur.byProvider.map((p) => `${p.provider} ${eurFmt(p.eur)} €`).join(" · ")}
              </p>
            )}
          </div>
        </ChartCard>

        <ChartCard title={t("transparency.signature.title")} description={t("transparency.signature.desc")}>
          <div data-testid="v9">{signature ?? <p className="text-sm">{t("transparency.signature.none")}</p>}</div>
        </ChartCard>
      </div>
    </>
  );
}
