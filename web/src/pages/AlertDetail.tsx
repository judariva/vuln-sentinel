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
import { cveOf, PATHS, SCREEN_NAME } from "@/routes";
import { levelClass, asLevel } from "@/theme/tokens";

/** `impact_class` de la API → texto del glosario. Un valor sin traducción sale tal cual. */
const IMPACT_LABEL: Record<string, string> = {
  rce: "ejecución remota de código",
  auth_bypass: "salto de autenticación",
  arbitrary_rw: "lectura o escritura arbitraria",
};

/**
 * «Volver» a la página de origen (VS-FRONT-IA-1, cambio 8). Las tarjetas y En vivo pasan la ruta de
 * origen en el estado del enlace. Solo se acepta una ruta propia (`/…`, nunca `//host`); sin ella,
 * se vuelve a Hoy.
 */
function useBack(): { to: string; label: string } {
  const { state } = useLocation();
  const from = typeof state === "object" && state !== null ? (state as { from?: unknown }).from : undefined;
  if (typeof from === "string" && from.startsWith("/") && !from.startsWith("//")) {
    const name = SCREEN_NAME[from.split(/[?#]/)[0]];
    if (name) return { to: from, label: `← Volver a ${name}` };
  }
  return { to: PATHS.today, label: "← Hoy" };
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
  return (
    <div className="space-y-4" data-testid="alert-not-found">
      <h1 id="detalle-titulo" className="font-mono text-2xl font-semibold break-all">
        {id}
      </h1>
      <p className="max-w-[62ch]">
        {cve ? `${cve} no tiene ficha en ${config.brandName}.` : "Esta dirección no corresponde a ninguna ficha."} Puede que no tenga alerta o
        que el identificador esté mal.
      </p>
      <ul className="grid gap-1.5 text-sm">
        <li>
          <Link className="underline underline-offset-4" to={cve ? `${PATHS.alerts}?q=${encodeURIComponent(cve)}` : PATHS.alerts}>
            {cve ? `Buscar ${cve} en Alertas` : "Buscar en Alertas"}
          </Link>
        </li>
        <li>
          <Link className="underline underline-offset-4" to={PATHS.today}>
            Ver las alertas de hoy
          </Link>
        </li>
        <li>
          <Link className="underline underline-offset-4" to={PATHS.home}>
            Ir a Inicio
          </Link>
        </li>
        {cveUrl ? (
          <li>
            <ExternalLink href={cveUrl}>{`${cve} en cve.org (registro oficial)`}</ExternalLink>
          </li>
        ) : null}
        {osvUrl ? (
          <li>
            <ExternalLink href={osvUrl}>{`${cve} en OSV.dev`}</ExternalLink>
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
  return (
    <>
      <header className="space-y-2">
        <div className="flex flex-wrap items-center gap-3">
          <h1 id="detalle-titulo" className="font-mono text-2xl font-semibold">
            {record.id}
          </h1>
          <Link to={`${PATHS.howto}#niveles`} className="rounded-md">
            <LevelBadge level={ext.level} className="text-sm" />
            <span className="sr-only">: qué significa este nivel</span>
          </Link>
          {record.withdrawn ? <Badge variant="destructive">Retirada</Badge> : null}
        </div>
        <p className="text-sm" data-testid="alert-device">
          Tipo de equipo:{" "}
          {who.type ? (
            <Link className="font-medium underline underline-offset-4" to={`${PATHS.alerts}?tipo=${encodeURIComponent(who.type)}`}>
              {who.device}
              <span className="sr-only"> (Ver todas las alertas de este tipo de equipo)</span>
            </Link>
          ) : (
            <b className="font-medium">{who.device}</b>
          )}{" "}
          · Fabricante:{" "}
          {who.vendorRaw ? (
            <Link className="font-medium underline underline-offset-4" to={`${PATHS.alerts}?fabricante=${encodeURIComponent(normVendor(who.vendorRaw))}`}>
              {who.vendor}
              <span className="sr-only"> (Ver todas las alertas de este fabricante)</span>
            </Link>
          ) : (
            <b className="font-medium">{who.vendor}</b>
          )}
        </p>
        {record.summary ? <p>{record.summary}</p> : null}
        <p className="text-sm text-muted-foreground">
          Alias: {(record.aliases ?? []).join(", ") || "—"} · Impacto: {IMPACT_LABEL[ext.impact_class] ?? ext.impact_class} · Publicada{" "}
          {utc(record.published)} · Modificada {utc(record.modified)}
        </p>
        {ext.level_reason.length > 0 && (
          <div className="flex flex-wrap gap-1" aria-label="Por qué tiene este nivel">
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
            <h2>Qué hacer</h2>
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-2">
          <p className="text-base">
            {todo.text}
            {todo.action ? <b className="font-semibold"> {todo.action}.</b> : null}
          </p>
          {todo.meanwhile ? <p className="text-sm">Mientras tanto: {todo.meanwhile}</p> : null}
          {todo.kevDue ? <p className="text-sm">{todo.kevDue}</p> : null}
          <p className="text-sm">
            <a href="#historia" className="inline-flex flex-wrap items-center gap-1.5 underline underline-offset-4" data-testid="level-strip">
              <span>Historia del nivel:</span>
              {strip.map((s, i) => (
                <Fragment key={`${s.level}-${i}`}>
                  {i ? <span aria-hidden="true">→</span> : null}
                  <span className={`inline-grid min-w-5 place-items-center rounded px-1 font-mono text-[11px] font-bold no-underline ${levelClass[asLevel(s.level)]}`}>
                    {asLevel(s.level) === "none" ? "sin alerta" : asLevel(s.level)}
                  </span>
                </Fragment>
              ))}
              <span className="sr-only">(ver la línea de tiempo)</span>
            </a>
          </p>
          <p className="text-sm text-muted-foreground">
            Registro firmado:{" "}
            <a className="underline underline-offset-4" href={json}>
              JSON
            </a>{" "}
            ·{" "}
            <a className="underline underline-offset-4" href={`${json}.jws`}>
              firma JWS
            </a>{" "}
            · <Link className="underline underline-offset-4" to={`${PATHS.howto}#firma`}>cómo comprobarla</Link>
          </p>
          {signature !== undefined ? <SignatureNote check={signature} what="esta ficha" /> : null}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>
            <h2>Productos y rangos</h2>
          </CardTitle>
          <CardDescription>Versiones afectadas según cada fuente. Corregida en: {sig.fix.versions.join(", ") || "sin versión corregida conocida"}.</CardDescription>
        </CardHeader>
        <CardContent>
          <Table>
            <TableCaption className="sr-only">Productos afectados y rangos de versiones</TableCaption>
            <TableHeader>
              <TableRow>
                <TableHead scope="col">Producto</TableHead>
                <TableHead scope="col">Ecosistema / CPE</TableHead>
                <TableHead scope="col">Versiones afectadas</TableHead>
                <TableHead scope="col">Origen del rango</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {(record.affected ?? []).length === 0 ? (
                <TableRow>
                  <TableCell colSpan={4} className="text-muted-foreground">
                    Sin productos todavía.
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
            <h2>Evidencia</h2>
          </CardTitle>
        </CardHeader>
        <CardContent>
          <dl className="grid gap-x-6 gap-y-2 sm:grid-cols-[auto_1fr]">
            <dt className="text-muted-foreground">CISA KEV</dt>
            <dd>{sig.kev.cisa ? `Sí, observado ${utc(sig.kev.observed_at)}` : "No"}</dd>
            <dt className="text-muted-foreground">SSVC</dt>
            <dd>
              {sig.ssvc
                ? `explotación ${sig.ssvc.exploitation ?? "?"} · automatizable ${sig.ssvc.automatable ?? "?"} · impacto ${sig.ssvc.technical_impact ?? "?"}`
                : "—"}
            </dd>
            <dt className="text-muted-foreground">EPSS</dt>
            <dd>
              {sig.epss && sig.epss.score !== null
                ? `${sig.epss.score} (percentil ${sig.epss.percentile ?? "?"}, ${sig.epss.date ?? "?"})`
                : "—"}
            </dd>
            <dt className="text-muted-foreground">Exploits</dt>
            <dd>
              {sig.exploits.length === 0 ? (
                "Ninguno conocido"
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
            <dt className="text-muted-foreground">Versión corregida</dt>
            <dd>{sig.fix.available ? sig.fix.versions.join(", ") : "No disponible"}</dd>
          </dl>
        </CardContent>
      </Card>

      <Card id="historia" className="scroll-mt-6">
        <CardHeader>
          <CardTitle>
            <h2>Línea de tiempo</h2>
          </CardTitle>
          <CardDescription>
            Dos marcas por hecho: cuándo lo publicó la fuente y cuándo lo vimos.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <Table data-testid="timeline">
            <TableCaption className="sr-only">Línea de tiempo de la alerta</TableCaption>
            <TableHeader>
              <TableRow>
                <TableHead scope="col">Hecho</TableHead>
                <TableHead scope="col">Publicado en la fuente</TableHead>
                <TableHead scope="col">{`Visto por ${config.brandName}`}</TableHead>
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
              <h2>Fuentes</h2>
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
              <h2>Expediente de IA</h2>
            </CardTitle>
          </CardHeader>
          <CardContent>
            <p className="text-muted-foreground">
              {ext.ai.used
                ? "El agente revisó esta alerta. Cada cita está comprobada y la IA nunca baja el nivel."
                : "Sin expediente: el nivel es el de las reglas."}
            </p>
          </CardContent>
        </Card>
      </div>
    </>
  );
}
