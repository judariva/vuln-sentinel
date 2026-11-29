import type { ReactNode } from "react";
import { Link, useLocation } from "react-router";
import { getAlertsLatest, getAllChanges, getTodayFlow, getVuln } from "@/api/client";
import type { VulnRecord } from "@/api/types";
import { ChartFrame } from "@/charts/ChartFrame";
import { GravityUse, plotted } from "@/charts/GravityUse";
import { HeroPlan, planSummary } from "@/charts/HeroPlan";
import { LOOP, River } from "@/charts/River";
import { formatCount } from "@/components/magicui/number-ticker";
import { NofMView } from "@/components/NofM";
import { LoadError, Loading } from "@/components/States";
import { Button } from "@/components/ui/button";
import { config } from "@/config";
import { DEVICE_LABEL } from "@/devices/models";
import type { FlowInput } from "@/engine/adapter";
import { exampleHomeAlerts } from "@/fixtures/homeExample";
import { exampleFlow } from "@/fixtures/todayFlow";
import { useApi } from "@/hooks/useApi";
import { summarizeFunnel } from "@/lib/funnel";
import { homeAlert, MAX_RECORDS, nOfMFromFeed, nOfMFromFlow, rankAlerts, riverFromFlow, type HomeAlert } from "@/lib/home";
import { summarizeToday } from "@/lib/today";
import { PATHS } from "@/routes";
import { levelClass } from "@/theme/tokens";

/**
 * Portada (VS-FRONT-4, tramo 2): la historia para quien llega, en lenguaje llano, con cuatro piezas
 * vivas alimentadas por la API: plano de equipos, F «N de M», A Río y I Gravedad frente a uso.
 * Cada pieza tiene su propia petición y su propio recuadro: si una falla, las demás siguen.
 * Con `?ejemplo`, los datos de ejemplo, rotulados, sin llamar a la API.
 */

const REFRESH_MS = 5 * 60_000;
const ALERTS_SOURCE = "/v1/feed/alerts/changes · /v1/vulns/{id}.json";

interface AlertsData {
  day: string;
  alerts: HomeAlert[];
  /** Alertas del día en total (puede haber más que registros leídos). */
  total: number;
}

async function loadAlerts(signal: AbortSignal): Promise<AlertsData> {
  const [changes, latest] = await Promise.all([getAllChanges("alerts", signal), getAlertsLatest(signal)]);
  const summary = summarizeToday(changes.generatedAt || latest.generated_at, changes.entries, latest.alerts);
  const ranked = rankAlerts(summary.byLevel);
  const head = ranked.slice(0, MAX_RECORDS);
  const got = await Promise.allSettled(head.map((a) => getVuln(a.id, signal)));
  if (signal.aborted) throw new DOMException("abortado", "AbortError");
  const recs = new Map<string, VulnRecord | "error">(head.map((a, i) => [a.id, got[i].status === "fulfilled" ? got[i].value : "error"]));
  return { day: summary.day, alerts: ranked.map((a) => homeAlert(a, recs.get(a.id))), total: ranked.length };
}

function loadFlow(signal: AbortSignal): Promise<FlowInput> {
  return getTodayFlow(signal);
}

async function loadFeedFunnel(signal: AbortSignal) {
  const [all, latest] = await Promise.all([getAllChanges("all", signal), getAlertsLatest(signal)]);
  return summarizeFunnel(all.generatedAt, all.entries, latest.alerts, all.complete);
}

export function HomePage() {
  const { search } = useLocation();
  const example = new URLSearchParams(search).has("ejemplo");
  return example ? <HomeExample /> : <HomeReal />;
}

function HomeReal() {
  const alerts = useApi("home-alerts", loadAlerts, REFRESH_MS);
  const flow = useApi("home-flow", loadFlow, REFRESH_MS);
  return (
    <HomeLayout
      day={alerts.status === "ok" ? alerts.data.day : null}
      example={false}
      plan={
        <PlanFrame example={false}>
          {alerts.status === "loading" && <Loading label="Cargando las alertas del día…" />}
          {alerts.status === "error" && <LoadError error={alerts.error} onRetry={alerts.retry} />}
          {alerts.status === "ok" && <PlanBody data={alerts.data} example={false} />}
        </PlanFrame>
      }
      nofm={
        flow.status === "ok" && flow.data.status === "ok" ? (
          <ChartFrame id="n-de-m" title="Lo que pide actuar hoy" data="totales del día por nivel" source="/v1/today/flow.json" heading="h3">
            <NofMView data={nOfMFromFlow(flow.data.doc)} />
          </ChartFrame>
        ) : flow.status === "loading" ? (
          <Loading />
        ) : (
          <FeedNofM />
        )
      }
      river={
        <ChartFrame
          id="rio"
          title="De lo publicado hoy a lo que pide actuar"
          data="CVE del documento del día por fuente, si pasan la limpieza y con qué nivel acaban"
          source="/v1/today/flow.json"
          status={flow.status === "ok" && flow.data.status === "absent" ? "planned" : "real"}
          missing="la API aún no ha publicado el documento del día (/v1/today/flow.json responde 404)."
          heading="h3"
        >
          {flow.status === "loading" && <Loading />}
          {flow.status === "error" && <LoadError error={flow.error} onRetry={flow.retry} />}
          {flow.status === "ok" && flow.data.status === "error" ? (
            <p role="status" className="rounded-lg border border-dashed border-destructive px-3 py-6 text-sm">
              <span aria-hidden="true">! </span>
              {flow.data.shape ? "El documento del día llegó con una forma inesperada" : "No se pudo leer el documento del día"}: su estado es
              desconocido.
            </p>
          ) : null}
          {flow.status === "ok" && flow.data.status === "ok" ? <RiverBody flow={flow.data} /> : null}
        </ChartFrame>
      }
      gravity={
        <GravityFrame example={false}>
          {alerts.status === "loading" && <Loading />}
          {alerts.status === "error" && <LoadError error={alerts.error} onRetry={alerts.retry} />}
          {alerts.status === "ok" && <GravityBody alerts={alerts.data.alerts} total={alerts.data.total} />}
        </GravityFrame>
      }
    />
  );
}

/** «N de M» del feed completo, solo si no hay documento del día. Con su vía en el rótulo. */
function FeedNofM() {
  const st = useApi("home-feed-funnel", loadFeedFunnel, REFRESH_MS);
  return (
    <ChartFrame id="n-de-m" title="Lo que pide actuar hoy" data="CVE con cambios hoy y cuántas son alerta" source="/v1/feed/all/changes" heading="h3">
      {st.status === "loading" && <Loading />}
      {st.status === "error" && <LoadError error={st.error} onRetry={st.retry} />}
      {st.status === "ok" && <NofMView data={nOfMFromFeed(st.data)} />}
    </ChartFrame>
  );
}

function HomeExample() {
  const { doc } = exampleFlow();
  const alerts = exampleHomeAlerts();
  const flow: FlowInput = { status: "ok", doc, example: true };
  return (
    <HomeLayout
      day={doc.day}
      example
      plan={
        <PlanFrame example>
          <PlanBody data={{ day: doc.day, alerts, total: alerts.length }} example />
        </PlanFrame>
      }
      nofm={
        <ChartFrame id="n-de-m" title="Lo que pide actuar hoy" data="totales del día por nivel" source="fixtures/todayFlow.ts" status="example" heading="h3">
          <NofMView data={nOfMFromFlow(doc)} example />
        </ChartFrame>
      }
      river={
        <ChartFrame
          id="rio"
          title="De lo publicado hoy a lo que pide actuar"
          data="CVE del documento del día por fuente, si pasan la limpieza y con qué nivel acaban"
          source="fixtures/todayFlow.ts"
          status="example"
          heading="h3"
        >
          <RiverBody flow={flow} />
        </ChartFrame>
      }
      gravity={
        <GravityFrame example>
          <GravityBody alerts={alerts} total={alerts.length} />
        </GravityFrame>
      }
    />
  );
}

// -- maqueta -----------------------------------------------------------------------------------------

function HomeLayout({ day, example, plan, nofm, river, gravity }: { day: string | null; example: boolean; plan: ReactNode; nofm: ReactNode; river: ReactNode; gravity: ReactNode }) {
  return (
    <article aria-labelledby="portada-titulo" className="space-y-16 pb-8">
      <section className="space-y-6" aria-labelledby="portada-titulo">
        <p className="font-mono text-xs text-muted-foreground">
          {day ? `Día ${day} (UTC)` : "Hoy"}
          {example ? (
            <span data-testid="example-tag" className="ml-2 rounded-full border border-dashed border-muted-foreground px-2">
              datos de ejemplo
            </span>
          ) : null}
        </p>
        <h1 id="portada-titulo" className="max-w-3xl text-3xl font-semibold tracking-tight text-balance sm:text-4xl">
          Qué vulnerabilidades piden actuar hoy y qué hacer con ellas
        </h1>
        <p className="max-w-2xl text-muted-foreground">
          Cada día se publican muchas vulnerabilidades nuevas. La mayoría afecta a cosas que no usas o nadie la está aprovechando
          todavía. Este monitor las revisa todas y avisa solo de las que piden actuar, con la versión que lo arregla o qué hacer
          mientras tanto.
        </p>
        <div className="flex flex-wrap gap-2">
          <Button asChild>
            <Link to={PATHS.today}>Ver las alertas de hoy</Link>
          </Button>
          <Button asChild variant="outline">
            <a href="#como">Cómo funciona</a>
          </Button>
          {!example ? (
            <Button asChild variant="ghost">
              <Link to={`${PATHS.home}?ejemplo`}>Ver con datos de ejemplo</Link>
            </Button>
          ) : (
            <Button asChild variant="ghost">
              <Link to={PATHS.home}>Volver a los datos reales</Link>
            </Button>
          )}
        </div>
        {plan}
      </section>

      <section aria-labelledby="problema-titulo" className="grid gap-8 md:grid-cols-2">
        <div className="space-y-4">
          <p className="font-mono text-xs text-muted-foreground">El problema</p>
          <h2 id="problema-titulo" className="text-2xl font-semibold tracking-tight">
            Demasiados avisos, y lo importante llega tarde
          </h2>
          <p className="text-muted-foreground">
            Los avisos llegan de muchos sitios: la base pública de vulnerabilidades, los boletines de cada fabricante y el catálogo de
            CISA con las que ya se usan en ataques reales. Cada fuente escribe a su manera y mide la gravedad con su propia escala.
          </p>
          <p className="text-muted-foreground">
            Una nota alta no quiere decir que alguien la esté aprovechando. Y lo que de verdad hace falta, si hay que actualizar hoy y a
            qué versión, suele estar al final del aviso, si está.
          </p>
        </div>
        {nofm}
      </section>

      <section id="como" aria-labelledby="como-titulo" className="space-y-8">
        <div className="max-w-3xl space-y-4">
          <p className="font-mono text-xs text-muted-foreground">Cómo funciona</p>
          <h2 id="como-titulo" className="text-2xl font-semibold tracking-tight">
            Recogemos, clasificamos, explicamos y firmamos
          </h2>
        </div>
        <ol className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {STEPS.map((s, i) => (
            <li key={s.title} className="space-y-1 rounded-xl border p-4">
              <p className="font-mono text-xs text-muted-foreground">{i + 1} · {s.kicker}</p>
              <h3 className="font-medium">{s.title}</h3>
              <p className="text-sm text-muted-foreground">{s.text}</p>
            </li>
          ))}
        </ol>
        <ul className="grid gap-4 sm:grid-cols-3" aria-label="Los tres niveles">
          {LEVELS.map((l) => (
            <li key={l.lv} className="flex gap-3">
              <span className={`inline-flex size-7 shrink-0 items-center justify-center rounded font-semibold ${levelClass[l.lv]}`}>{l.lv}</span>
              <div>
                <p className="font-medium">{l.title}</p>
                <p className="text-sm text-muted-foreground">{l.text}</p>
              </div>
            </li>
          ))}
        </ul>
        {river}
      </section>

      <section aria-labelledby="gravedad-titulo" className="space-y-4">
        <div className="max-w-3xl space-y-4">
          <p className="font-mono text-xs text-muted-foreground">Por qué no basta con la nota</p>
          <h2 id="gravedad-titulo" className="text-2xl font-semibold tracking-tight">
            Gravedad no es lo mismo que uso real
          </h2>
          <p className="text-muted-foreground">
            La nota CVSS mide cuánto daño podría hacer una vulnerabilidad. EPSS estima la probabilidad de que se explote en los próximos
            30 días. El nivel de cada alerta no sale de ninguna de las dos: sale de hechos, como que ya se esté explotando o que haya un
            exploit público.
          </p>
        </div>
        {gravity}
      </section>

      <section aria-labelledby="firma-titulo" className="max-w-3xl space-y-4">
        <p className="font-mono text-xs text-muted-foreground">Confianza</p>
        <h2 id="firma-titulo" className="text-2xl font-semibold tracking-tight">
          Cómo saber que la alerta es nuestra
        </h2>
        <p className="text-muted-foreground">
          Cada publicación sale firmada. La clave pública está a la vista de todos y, con ella, cualquiera puede comprobar que la alerta
          la publicamos nosotros y que nadie ha cambiado ni una coma desde entonces. Importa cuando una alerta dice «actualiza a tal
          versión»: tienes que poder fiarte de quién lo dice.
        </p>
        <p className="text-sm">
          Clave pública:{" "}
          <a className="font-mono underline underline-offset-4" href={`${config.apiBaseUrl}/.well-known/vuln-sentinel/keys.json`}>
            /.well-known/vuln-sentinel/keys.json
          </a>
        </p>
      </section>
    </article>
  );
}

const STEPS = [
  { kicker: "Recogemos", title: "Leemos todas las fuentes", text: "Fuentes públicas y boletines de fabricantes. Si una no responde, lo decimos: «no lo sabemos» antes que dar algo por bueno sin comprobarlo." },
  { kicker: "Clasificamos", title: "Por lo que ya está pasando", text: "Hechos comprobables: si se está explotando, si hay un exploit público o si permite tomar el control de un equipo expuesto a Internet. Nunca solo por la nota." },
  { kicker: "Explicamos", title: "Una ficha corta, con lo que hay que hacer", text: "Qué equipo, qué versión lo arregla y qué hacer mientras tanto. Cada dato lleva el enlace a su fuente." },
  { kicker: "Firmamos", title: "Cualquiera puede comprobarlo", text: "Cada publicación va firmada: se sabe que la alerta es nuestra y que nadie la ha tocado por el camino." },
];

const LEVELS = [
  { lv: "A", title: "Se está explotando", text: "Hay ataques reales en marcha. Actúa hoy." },
  { lv: "B", title: "Hay un exploit público", text: "Cualquiera puede usarlo contra un producto expuesto. Actúa esta semana." },
  { lv: "C", title: "Permite tomar el control", text: "Aún no hay exploit conocido. Planifica la actualización." },
] as const;

// -- piezas ------------------------------------------------------------------------------------------

function PlanFrame({ example, children }: { example: boolean; children: ReactNode }) {
  return (
    <ChartFrame
      id="plano"
      title="Equipos afectados hoy"
      data="alertas del día por tipo de equipo; el fabricante, al pasar el ratón"
      source={example ? "fixtures/homeExample.ts" : ALERTS_SOURCE}
      status={example ? "example" : "real"}
    >
      {children}
    </ChartFrame>
  );
}

function PlanBody({ data, example }: { data: AlertsData; example: boolean }) {
  const counts = planSummary(data.alerts).filter((c) => c.n > 0);
  const read = data.alerts.filter((a) => a.record === "ok").length;
  const failed = data.alerts.filter((a) => a.record === "error").length;
  const unclassified = data.alerts.filter((a) => a.device === "generic").length;
  return (
    <div className="space-y-3">
      <HeroPlan alerts={data.alerts} />
      {data.alerts.length === 0 ? (
        <p className="text-sm text-muted-foreground">Ninguna alerta con cambios hoy.</p>
      ) : (
        <ul className="flex flex-wrap gap-x-4 gap-y-1 text-sm" data-testid="plan-summary">
          {counts.map((c) => (
            <li key={c.type}>
              {DEVICE_LABEL[c.type]}: <span className="font-mono tabular-nums">{formatCount(c.n)}</span>
            </li>
          ))}
        </ul>
      )}
      {!example && unclassified > 0 ? (
        <p className="text-xs text-muted-foreground">
          La API aún no publica el tipo de equipo de cada alerta: solo las B y C traen la categoría del producto. Las demás van a
          «{DEVICE_LABEL.generic}».
        </p>
      ) : null}
      {!example && (read < data.total || failed > 0) ? (
        <p className="text-xs text-muted-foreground">
          Detalle leído de {formatCount(read)} de {formatCount(data.total)} alertas
          {failed > 0 ? `; ${formatCount(failed)} registros no se pudieron leer y su tipo es desconocido` : ""}.
        </p>
      ) : null}
    </div>
  );
}

function RiverBody({ flow }: { flow: Extract<FlowInput, { status: "ok" }> }) {
  const r = riverFromFlow(flow.doc);
  const s = r.stages;
  return (
    <div className="space-y-3">
      <River data={r} />
      <dl className="grid grid-cols-2 gap-x-6 gap-y-1 text-sm sm:grid-cols-4" data-testid="river-summary">
        {[
          ["Entran", s.ingested],
          ["Elegibles", s.eligible],
          ["Candidatas a B o C", s.candidates],
          ["Sin nivel", s.none],
        ].map(([k, v]) => (
          <div key={k as string}>
            <dt className="text-muted-foreground">{k}</dt>
            <dd className="font-mono tabular-nums">{formatCount(v as number)}</dd>
          </div>
        ))}
      </dl>
      <p className="text-xs text-muted-foreground">
        Fuentes:{" "}
        {r.bySource.map((b, i) => (
          <span key={b.name}>
            {i > 0 ? " · " : ""}
            <span className="font-mono">{b.name}</span> {formatCount(b.n)}
            {b.ok ? "" : " (! desconocida)"}
          </span>
        ))}
        . El día se repite comprimido en {LOOP} s, en el orden en que se observó cada CVE.
        {r.listed < s.ingested ? ` El documento lista ${formatCount(r.listed)} de ${formatCount(s.ingested)}.` : ""}
      </p>
    </div>
  );
}

function GravityFrame({ example, children }: { example: boolean; children: ReactNode }) {
  return (
    <ChartFrame
      id="gravedad"
      title="Gravedad frente a uso real"
      data="nota CVSS (calculada desde el vector) y EPSS de cada alerta del día"
      source={example ? "fixtures/homeExample.ts" : "/v1/vulns/{id}.json"}
      status={example ? "example" : "real"}
      heading="h3"
    >
      {children}
    </ChartFrame>
  );
}

function GravityBody({ alerts, total }: { alerts: HomeAlert[]; total: number }) {
  const pts = plotted(alerts);
  return (
    <div className="space-y-3">
      <GravityUse alerts={alerts} />
      <p className="text-xs text-muted-foreground">
        {formatCount(pts.length)} de {formatCount(total)} alertas tienen nota CVSS 3.x y EPSS. Solo las alertas: la API no publica la nota ni
        el EPSS de todas las CVE en un índice.
      </p>
      <details className="text-sm">
        <summary className="cursor-pointer text-muted-foreground">Ver los datos</summary>
        <table className="mt-2 w-full text-left font-mono text-xs">
          <caption className="sr-only">CVSS y EPSS de cada alerta</caption>
          <thead>
            <tr>
              <th scope="col">Alerta</th>
              <th scope="col">Nivel</th>
              <th scope="col">CVSS</th>
              <th scope="col">EPSS</th>
            </tr>
          </thead>
          <tbody>
            {pts.map((a) => (
              <tr key={a.id}>
                <td>{a.id}</td>
                <td>{a.level}</td>
                <td>{a.cvss.toLocaleString("es-ES")}</td>
                <td>{a.epss.toLocaleString("es-ES", { maximumFractionDigits: 3 })}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </details>
    </div>
  );
}
