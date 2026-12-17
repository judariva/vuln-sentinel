import { Fragment } from "react";
import { Link, useLocation, useParams } from "react-router";
import { ApiError } from "@/api/client";
import { SignatureNote } from "@/components/SignatureNote";
import { getVulnSigned, type SignatureCheck } from "@/lib/signed";
import type { VulnRecord } from "@/api/types";
import { ExternalLink } from "@/components/ExternalLink";
import { LevelBadge } from "@/components/LevelBadge";
import { LoadError, Loading } from "@/components/States";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCaption, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { config } from "@/config";
import { useApi } from "@/hooks/useApi";
import { alertDo, deviceAndVendor, levelStrip, productName } from "@/lib/alertDo";
import { normVendor } from "@/lib/alertsList";
import { utc } from "@/lib/format";
import { cveRecordUrl, osvRecordUrl } from "@/lib/refs";
import { buildTimeline, describeEvents } from "@/lib/timeline";
import { labels, t } from "@/i18n";
import "@/i18n/alerts";
import { rt } from "@/i18n/rich";
import { cveOf, paths, screenName } from "@/routes";
import { PagePurpose } from "@/components/PagePurpose";
import { levelClass, asLevel } from "@/theme/tokens";

/** `impact_class` de la API → texto del glosario. Un valor sin traducción sale tal cual. */
const IMPACT_LABEL: Record<string, string> = labels({
  rce: "alert.impact.rce",
  auth_bypass: "alert.impact.auth_bypass",
  arbitrary_rw: "alert.impact.arbitrary_rw",
});

/**
 * «Volver» a la página de origen (VS-FRONT-IA-1, cambio 8). Las tarjetas y En vivo pasan la ruta de
 * origen en el estado del enlace. Solo se acepta una ruta propia (`/…`, nunca `//host`); sin ella,
 * se vuelve a Hoy.
 */
function useBack(): { to: string; label: string } {
  const { state } = useLocation();
  const from = typeof state === "object" && state !== null ? (state as { from?: unknown }).from : undefined;
  if (typeof from === "string" && from.startsWith("/") && !from.startsWith("//")) {
    const name = screenName(from.split(/[?#]/)[0]);
    if (name) return { to: from, label: t("alert.backTo", { name }) };
  }
  return { to: paths().today, label: t("alert.back") };
}

export function AlertDetailPage() {
  const { id = "" } = useParams();
  // El registro y su firma, comprobada sobre los mismos bytes que se pintan (V9).
  const state = useApi(`vuln:${id}`, (signal) => getVulnSigned(id, signal));
  const back = useBack();
  const notFound = state.status === "error" && state.error instanceof ApiError && state.error.kind === "notfound";
  return (
    <section aria-labelledby="detalle-titulo" className="space-y-6">
      <p>
        <Link to={back.to} className="text-sm text-muted-foreground underline underline-offset-4">
          {back.label}
        </Link>
      </p>
      {state.status === "loading" && (
        <>
          <h1 id="detalle-titulo" className="font-mono text-2xl font-semibold">
            {id}
          </h1>
          <Loading />
        </>
      )}
      {state.status === "error" && notFound ? <AlertNotFound id={id} /> : null}
      {state.status === "error" && !notFound && (
        <>
          <h1 id="detalle-titulo" className="font-mono text-2xl font-semibold">
            {id}
          </h1>
          <LoadError error={state.error} onRetry={state.retry} />
        </>
      )}
      {state.status === "ok" && <AlertDetailView record={state.data.doc} signature={state.data.signature} />}
    </section>
  );
}

/**
 * Ficha inexistente (cambio 5): un 404 no es un fallo que se arregle reintentando. Se dice qué puede
 * pasar y se ofrecen salidas: Hoy, Inicio y la CVE fuera (cve.org y OSV), si el ID es de una CVE.
 */
export function AlertNotFound({ id }: { id: string }) {
  const cve = cveOf(id);
  const cveUrl = cve ? cveRecordUrl(cve) : null;
  const osvUrl = cve ? osvRecordUrl(cve) : null;
  const P = paths();
  return (
    <div className="space-y-4" data-testid="alert-not-found">
      <h1 id="detalle-titulo" className="font-mono text-2xl font-semibold break-all">
        {id}
      </h1>
      <p className="max-w-[62ch]">{cve ? t("alert.notFound.cve", { cve, brand: config.brandName }) : t("alert.notFound.other")}</p>
      <ul className="grid gap-1.5 text-sm">
        <li>
          <Link className="underline underline-offset-4" to={cve ? `${P.alerts}?q=${encodeURIComponent(cve)}` : P.alerts}>
            {cve ? t("alert.notFound.search", { cve }) : t("alert.notFound.searchAny")}
          </Link>
        </li>
        <li>
          <Link className="underline underline-offset-4" to={P.today}>
            {t("alert.notFound.today")}
          </Link>
        </li>
        <li>
          <Link className="underline underline-offset-4" to={P.home}>
            {t("notFound.home")}
          </Link>
        </li>
        {cve && cveUrl ? (
          <li>
            <ExternalLink href={cveUrl}>{t("notFound.cveOrg", { cve })}</ExternalLink>
          </li>
        ) : null}
        {cve && osvUrl ? (
          <li>
            <ExternalLink href={osvUrl}>{t("notFound.osv", { cve })}</ExternalLink>
          </li>
        ) : null}
      </ul>
    </div>
  );
}

export function AlertDetailView({ record, signature }: { record: VulnRecord; signature?: SignatureCheck }) {
  const ext = record.database_specific.vuln_sentinel;
  const sig = ext.signals;
  const timeline = buildTimeline(record);
  const todo = alertDo(record);
  const who = deviceAndVendor(record);
  const strip = levelStrip(record);
  const json = `${config.apiBaseUrl}/v1/vulns/${encodeURIComponent(record.id)}.json`;
  const P = paths();
  return (
    <>
      <header className="space-y-2">
        <div className="flex flex-wrap items-center gap-3">
          <h1 id="detalle-titulo" className="font-mono text-2xl font-semibold">
            {record.id}
          </h1>
          <Link to={`${P.howto}#niveles`} className="rounded-md">
            <LevelBadge level={ext.level} className="text-sm" />
            <span className="sr-only">{t("alert.level.meaning")}</span>
          </Link>
          {record.withdrawn ? <Badge variant="destructive">{t("alert.withdrawn")}</Badge> : null}
          {ext.disputed ? <Badge variant="outline" data-testid="disputed">{t("alert.disputed")}</Badge> : null}
        </div>
        <PagePurpose k="purpose.detail" />
        <p className="text-sm" data-testid="alert-device">
          {t("alert.device")}{" "}
          {who.type ? (
            <Link className="font-medium underline underline-offset-4" to={`${P.alerts}?tipo=${encodeURIComponent(who.type)}`}>
              {who.device}
              <span className="sr-only">{t("alert.device.link.type")}</span>
            </Link>
          ) : (
            <b className="font-medium">{who.device}</b>
          )}{" "}
          {t("alert.vendor")}{" "}
          {who.vendorRaw ? (
            <Link className="font-medium underline underline-offset-4" to={`${P.alerts}?fabricante=${encodeURIComponent(normVendor(who.vendorRaw))}`}>
              {who.vendor}
              <span className="sr-only">{t("alert.device.link.vendor")}</span>
            </Link>
          ) : (
            <b className="font-medium">{who.vendor}</b>
          )}
        </p>
        {record.summary ? <p>{record.summary}</p> : null}
        <p className="text-sm text-muted-foreground">
          {t("alert.summary", {
            aliases: (record.aliases ?? []).join(", ") || "—",
            impact: IMPACT_LABEL[ext.impact_class] ?? ext.impact_class,
            published: utc(record.published),
            modified: utc(record.modified),
          })}
        </p>
        {ext.level_reason.length > 0 && (
          <div className="flex flex-wrap gap-1" aria-label={t("alert.reasons.title")}>
            {ext.level_reason.map((r) => (
              <Badge key={r} variant="outline" className="font-mono">
                {r}
              </Badge>
            ))}
          </div>
        )}
      </header>

      <Card data-testid="alert-do">
        <CardHeader>
          <CardTitle>
            <h2>{t("alert.do.title")}</h2>
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-2">
          <p className="text-base">
            {todo.text}
            {todo.action ? <b className="font-semibold"> {todo.action}.</b> : null}
          </p>
          {todo.meanwhile ? <p className="text-sm">{t("alert.do.meanwhile", { measure: todo.meanwhile })}</p> : null}
          {todo.kevDue ? <p className="text-sm">{todo.kevDue}</p> : null}
          <p className="text-sm">
            <a href="#historia" className="inline-flex flex-wrap items-center gap-1.5 underline underline-offset-4" data-testid="level-strip">
              <span>{t("alert.strip")}</span>
              {strip.map((s, i) => (
                <Fragment key={`${s.level}-${i}`}>
                  {i ? <span aria-hidden="true">→</span> : null}
                  <span className={`inline-grid min-w-5 place-items-center rounded px-1 font-mono text-[11px] font-bold no-underline ${levelClass[asLevel(s.level)]}`}>
                    {asLevel(s.level) === "none" ? t("alert.strip.none") : asLevel(s.level)}
                  </span>
                </Fragment>
              ))}
              <span className="sr-only">{t("alert.strip.link")}</span>
            </a>
          </p>
          <p className="text-sm text-muted-foreground">
            {rt("alert.signed", {
              json: (c) => (
                <a className="underline underline-offset-4" href={json}>
                  {c}
                </a>
              ),
              jws: (c) => (
                <a className="underline underline-offset-4" href={`${json}.jws`}>
                  {c}
                </a>
              ),
              how: (c) => (
                <Link className="underline underline-offset-4" to={`${P.guides}#firma`}>
                  {c}
                </Link>
              ),
            })}
          </p>
          {signature !== undefined ? <SignatureNote check={signature} what={t("alert.signature.what")} /> : null}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>
            <h2>{t("alert.products.title")}</h2>
          </CardTitle>
          <CardDescription>{t("alert.products.desc", { versions: sig.fix.versions.join(", ") || t("alert.products.noFix") })}</CardDescription>
        </CardHeader>
        <CardContent>
          <Table>
            <TableCaption className="sr-only">{t("alert.products.caption")}</TableCaption>
            <TableHeader>
              <TableRow>
                <TableHead scope="col">{t("alert.products.col.product")}</TableHead>
                <TableHead scope="col">{t("alert.products.col.eco")}</TableHead>
                <TableHead scope="col">{t("alert.products.col.ranges")}</TableHead>
                <TableHead scope="col">{t("alert.products.col.origin")}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {(record.affected ?? []).length === 0 ? (
                <TableRow>
                  <TableCell colSpan={4} className="text-muted-foreground">
                    {t("alert.products.empty")}
                  </TableCell>
                </TableRow>
              ) : (
                (record.affected ?? []).map((a, i) => (
                  <TableRow key={i}>
                    <TableCell className="font-medium">{productName(a) ?? "—"}</TableCell>
                    <TableCell className="font-mono text-xs whitespace-normal break-all">
                      {a.package?.ecosystem ?? a.database_specific?.cpe?.join(", ") ?? "—"}
                    </TableCell>
                    <TableCell className="whitespace-normal">
                      {(a.ranges ?? []).map((r) => describeEvents(r.events)).join(" · ") ||
                        (a.versions ?? []).join(", ") ||
                        "—"}
                    </TableCell>
                    <TableCell className="font-mono text-xs">{a.database_specific?.range_source ?? "—"}</TableCell>
                  </TableRow>
                ))
              )}
            </TableBody>
          </Table>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>
            <h2>{t("alert.signals.title")}</h2>
          </CardTitle>
        </CardHeader>
        <CardContent>
          <dl className="grid gap-x-6 gap-y-2 sm:grid-cols-[auto_1fr]">
            <dt className="text-muted-foreground">CISA KEV</dt>
            <dd>{sig.kev.cisa ? t("alert.signals.kev.yes", { at: utc(sig.kev.observed_at) }) : t("alert.signals.kev.no")}</dd>
            <dt className="text-muted-foreground">SSVC</dt>
            <dd>
              {sig.ssvc
                ? t("alert.signals.ssvc", {
                    exploitation: sig.ssvc.exploitation ?? "?",
                    automatable: sig.ssvc.automatable ?? "?",
                    impact: sig.ssvc.technical_impact ?? "?",
                  })
                : "—"}
            </dd>
            <dt className="text-muted-foreground">EPSS</dt>
            <dd>
              {sig.epss && sig.epss.score !== null
                ? t("alert.signals.epss", { score: String(sig.epss.score), percentile: sig.epss.percentile === null || sig.epss.percentile === undefined ? "?" : String(sig.epss.percentile), date: sig.epss.date ?? "?" })
                : "—"}
            </dd>
            <dt className="text-muted-foreground">{t("alert.signals.exploits")}</dt>
            <dd>
              {sig.exploits.length === 0 ? (
                t("alert.signals.none")
              ) : (
                <ul className="space-y-1">
                  {sig.exploits.map((x, i) => (
                    <li key={i}>
                      <span className="font-mono">{x.rule ?? "?"}</span>
                      {x.status ? ` · ${x.status}` : ""} · <ExternalLink href={x.url} />
                    </li>
                  ))}
                </ul>
              )}
            </dd>
            <dt className="text-muted-foreground">{t("alert.signals.fix")}</dt>
            <dd>{sig.fix.available ? sig.fix.versions.join(", ") : t("alert.signals.fix.none")}</dd>
          </dl>
        </CardContent>
      </Card>

      <Card id="historia" className="scroll-mt-6">
        <CardHeader>
          <CardTitle>
            <h2>{t("alert.timeline.title")}</h2>
          </CardTitle>
          <CardDescription>{t("alert.timeline.caption")}</CardDescription>
        </CardHeader>
        <CardContent>
          <Table data-testid="timeline">
            <TableCaption className="sr-only">{t("alert.timeline.table")}</TableCaption>
            <TableHeader>
              <TableRow>
                <TableHead scope="col">{t("alert.timeline.col.fact")}</TableHead>
                <TableHead scope="col">{t("alert.timeline.col.published")}</TableHead>
                <TableHead scope="col">{t("alert.timeline.col.observed", { brand: config.brandName })}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {timeline.map((e) => (
                <TableRow key={e.key}>
                  <TableCell className="whitespace-normal">
                    <span className="inline-flex items-center gap-2">
                      {e.level ? (
                        // Relleno con la letra, nunca un punto de color: B y C no se ven sobre blanco.
                        <span
                          aria-hidden="true"
                          className={`inline-grid min-w-4 place-items-center rounded px-1 font-mono text-[11px] font-bold ${levelClass[asLevel(e.level)]}`}
                        >
                          {asLevel(e.level) === "none" ? "—" : asLevel(e.level)}
                        </span>
                      ) : null}
                      {e.url ? <ExternalLink href={e.url}>{e.what}</ExternalLink> : e.what}
                    </span>
                  </TableCell>
                  <TableCell className="font-mono text-xs">{utc(e.sourcePublishedAt)}</TableCell>
                  <TableCell className="font-mono text-xs">{utc(e.observedAt)}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </CardContent>
      </Card>

      <div className="grid gap-4 md:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>
              <h2>{t("alert.sources.title")}</h2>
            </CardTitle>
          </CardHeader>
          <CardContent>
            <ul className="space-y-2">
              {ext.sources.map((s) => (
                <li key={s.name}>
                  <span className="font-mono">{s.name}</span> · <ExternalLink href={s.url} />
                </li>
              ))}
              {(record.references ?? [])
                .filter((r) => !ext.sources.some((s) => s.url === r.url))
                .map((r) => (
                  <li key={r.url}>
                    <span className="text-muted-foreground">{r.type}</span> · <ExternalLink href={r.url} />
                  </li>
                ))}
            </ul>
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle>
              <h2>{t("alert.ai.title")}</h2>
            </CardTitle>
          </CardHeader>
          <CardContent>
            <p className="text-muted-foreground">{ext.ai.used ? t("alert.ai.done") : t("alert.ai.none")}
            </p>
          </CardContent>
        </Card>
      </div>
    </>
  );
}
