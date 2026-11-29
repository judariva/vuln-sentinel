import { lazy, Suspense, useMemo, useState } from "react";
import { Link, useLocation } from "react-router";
import { getJson, getTodayFlow } from "@/api/client";
import type { VulnRecord } from "@/api/types";
import { GravityCloud, simulatedCloud, type GravityAlert, type GravityPoint } from "@/charts/GravityCloud";
import { LOOP, RiverFlow, type RiverInput } from "@/charts/RiverFlow";
import { seeded } from "@/charts/fx";
import { AlertCard, type AlertDetailFields } from "@/components/AlertCard";
import { Simulated } from "@/components/Simulated";
import { config } from "@/config";
import type { FlowInput } from "@/engine/adapter";
import { exampleFlow11 } from "@/fixtures/todayFlow11";
import { Card, Funnel, Kpis, SourcesMonth, TypeBars, type DayState, type Kpi } from "@/home/Blocks";
import { heroPlan } from "@/home/plan";
import { simulatedDay } from "@/home/simulated";
import { useScenes } from "@/home/useScenes";
import { useApi } from "@/hooks/useApi";
import { DEVICE_KIND_LABEL, alertName, dayFromFlow, funnelSteps, riverFates, type Day } from "@/lib/day";
import { loadRecords } from "@/lib/records";
import { utcTime } from "@/lib/format";
import { verifyDetached, type Jwk, type Verdict } from "@/lib/verify";
import { PATHS } from "@/routes";
import type { DayCol, PipeStep } from "@/home/Scenes3D";

/**
 * Portada (VS-FRONT-5, tramo 2): la de la demo aprobada, sección por sección y en el orden de D-2:
 * hero (plano de equipos) → el problema (embudo) → cómo funciona (tubería) → A Río → globo
 * (concepto) → hoy en cifras → I gravedad frente a uso → lo que importa hoy → firma.
 *
 * Un solo número del día (D-6): TODAS las cifras salen de `/v1/today/flow.json` (`lib/day.ts`).
 * Lo que la API aún no da sale con el comportamiento y la densidad de la demo, rotulado «simulado»
 * en su pieza; si falta el documento entero, la portada entera es simulada y lo dice arriba.
 * Con `?ejemplo`, el documento de ejemplo 1.1.0, rotulado «ejemplo».
 *
 * Las escenas three llegan aparte (`home/Scenes3D.tsx`, `lazy`) y solo con GPU (o `?escena=forzar`).
 */

const HeroPlan3D = lazy(() => import("@/home/Scenes3D").then((m) => ({ default: m.HeroPlan3D })));
const Pipe3D = lazy(() => import("@/home/Scenes3D").then((m) => ({ default: m.Pipe3D })));
const Globe3D = lazy(() => import("@/home/Scenes3D").then((m) => ({ default: m.Globe3D })));
const Days3D = lazy(() => import("@/home/Scenes3D").then((m) => ({ default: m.Days3D })));

const REFRESH_MS = 5 * 60_000;
const CARDS = 6;

type Mode = "real" | "example" | "simulated";

const isJwks = (d: unknown): d is { keys: Jwk[] } =>
  typeof d === "object" && d !== null && Array.isArray((d as { keys?: unknown }).keys) && (d as { keys: unknown[] }).keys.every((k) => typeof k === "object" && k !== null);

function loadKeys(signal: AbortSignal) {
  return getJson("/.well-known/vuln-sentinel/keys.json", signal, undefined, isJwks);
}

/** Lo que dicen las tarjetas de su registro firmado: arreglo, mientras tanto y resumen. */
function detailOf(rec: VulnRecord | "error" | undefined): AlertDetailFields | "unknown" {
  if (!rec || rec === "error") return "unknown";
  const s = rec.database_specific.vuln_sentinel.signals;
  const summary = rec.summary ? (rec.summary.length > 180 ? `${rec.summary.slice(0, 179)}…` : rec.summary) : null;
  return {
    fix: s.fix.available && s.fix.versions.length ? s.fix.versions.join(", ") : null,
    meanwhile: s.mitigation?.[0]?.text ?? null,
    summary,
  };
}

export function HomePage() {
  const { search } = useLocation();
  const example = new URLSearchParams(search).has("ejemplo");
  return example ? <HomeExample /> : <HomeReal />;
}

function HomeReal() {
  const flow = useApi<FlowInput>("home-flow", getTodayFlow, REFRESH_MS);
  if (flow.status === "loading") return <HomeView day={null} mode="real" flow={null} />;
  if (flow.status === "ok" && flow.data.status === "ok") return <HomeView day={dayFromFlow(flow.data.doc)} mode="real" flow={flow.data} />;
  const why = flow.status === "error" || (flow.status === "ok" && flow.data.status === "error") ? "error" : "absent";
  return <HomeView day={simulatedDay()} mode="simulated" flow={null} why={why} />;
}

function HomeExample() {
  const flow = useMemo<FlowInput>(() => ({ status: "ok", doc: exampleFlow11().doc, example: true }), []);
  return <HomeView day={dayFromFlow((flow as Extract<FlowInput, { status: "ok" }>).doc)} mode="example" flow={flow as Extract<FlowInput, { status: "ok" }>} />;
}

// -- maqueta ------------------------------------------------------------------------------------------

const longDay = (iso: string) =>
  new Date(iso)
    .toLocaleDateString("es-ES", { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" })
    .replace(",", "")
    .replace(/^./, (c) => c.toUpperCase());

function HomeView({ day, mode, flow, why }: { day: Day | null; mode: Mode; flow: Extract<FlowInput, { status: "ok" }> | null; why?: "absent" | "error" }) {
  const scenes = useScenes();
  const sim = mode === "simulated";
  return (
    <article aria-labelledby="h-hero" className="pb-8" data-mode={mode}>
      {/* 1 · Portada: mapa de lo afectado */}
      <section className="pb-10 pt-2" aria-labelledby="h-hero">
        <p className="vs-eyebrow">
          {day ? `${longDay(day.generatedAt)} · ${utcTime(day.generatedAt)}` : "Hoy"}
          {mode === "example" ? (
            <span data-testid="example-tag" className="ml-2 rounded border border-dashed border-muted-foreground px-1.5">
              datos de ejemplo
            </span>
          ) : null}
          {sim ? (
            <span data-testid="simulated-page-tag" className="ml-2 rounded border border-dashed border-muted-foreground px-1.5">
              simulado
            </span>
          ) : null}
        </p>
        <h1 id="h-hero" className="vs-h1">
          Qué vulnerabilidades te tocan hoy y qué hacer con ellas
        </h1>
        <p className="vs-lead">
          Cada día se publican más de cien vulnerabilidades nuevas. La mayoría afecta a cosas que no usas o nadie las está aprovechando
          todavía. {config.brandName} las revisa todas y te avisa solo de las que piden actuar, con la versión que lo arregla.
        </p>
        {sim ? (
          <p role="status" data-testid="flow-missing" className="mt-4 max-w-[62ch] text-sm text-muted-foreground">
            {why === "error"
              ? "El documento del día no se pudo leer: su estado es desconocido."
              : "La API aún no publica el documento del día (/v1/today/flow.json)."}{" "}
            Lo que ves debajo es simulado, con la densidad de un día normal, y cada pieza lo rotula.
          </p>
        ) : null}
        <div className="mt-[22px] flex flex-wrap gap-2.5">
          <Link className="vs-btn vs-btn-primary" to={PATHS.today}>
            Ver lo de hoy
          </Link>
          <a className="vs-btn" href="#como">
            Cómo funciona
          </a>
          {mode === "example" ? (
            <Link className="vs-btn" to={PATHS.home}>
              Volver a los datos reales
            </Link>
          ) : (
            <Link className="vs-btn" to={`${PATHS.home}?ejemplo`}>
              Ver con datos de ejemplo
            </Link>
          )}
        </div>
        <div className="mt-7">{day ? <Hero day={day} mode={mode} scenes={scenes} /> : <Placeholder className="vs-hero-stage" />}</div>
      </section>

      {/* 2 · El problema */}
      <section id="problema" className="vs-section" aria-labelledby="h-prob">
        <div className="grid items-start gap-6 md:grid-cols-2 md:gap-10">
          <div className="grid gap-3.5">
            <p className="vs-eyebrow">El problema</p>
            <h2 id="h-prob" className="vs-h2">
              Demasiados avisos, y lo importante llega tarde
            </h2>
            <p className="max-w-[62ch]">
              Un equipo de seguridad recibe avisos de muchos sitios: la base de datos pública de vulnerabilidades, los boletines de cada
              fabricante y el catálogo de la agencia de ciberseguridad de Estados Unidos con las que ya se están usando en ataques reales.
            </p>
            <p className="max-w-[62ch]">
              Cada fuente escribe a su manera y mide la gravedad con su propia escala. Una nota alta no quiere decir que alguien la esté
              aprovechando. Y la parte que de verdad hace falta, si hay que actualizar hoy y a qué versión, suele aparecer al final del
              aviso, si aparece.
            </p>
            <p className="max-w-[62ch]">
              El resultado es conocido: se parchea por orden de llegada, se pierde tiempo en lo que no corre prisa y lo urgente se descubre
              cuando ya ha pasado algo.
            </p>
          </div>
          <Card title="De lo publicado hoy a lo que pide actuar">
            {day ? <Funnel steps={funnelSteps(day, flow ? flow.doc.counts : null)} /> : null}
            <p className="vs-sub">
              <Via mode={mode} what="Recuentos del día entero" />
            </p>
          </Card>
        </div>
      </section>

      {/* 3 · Cómo funciona */}
      <HowItWorks scenes={scenes} />

      {/* A · Río de avisos */}
      <section className="vs-section" aria-labelledby="h-rio">
        <p className="vs-eyebrow">De la fuente al nivel</p>
        <h2 id="h-rio" className="vs-h2">
          El día entero, comprimido en {LOOP} segundos
        </h2>
        <p className="vs-lead">
          Cada punto es un aviso de hoy. Sale de su fuente; la mayoría se desvía en la limpieza o en la clasificación, y los pocos que
          llegan al final se separan en A, B y C.
        </p>
        <div className="mt-6">{day ? <River day={day} flow={flow} mode={mode} /> : <Placeholder className="vs-hero-stage" />}</div>
      </section>

      {/* 4 · Globo (concepto) */}
      <section className="vs-section" aria-labelledby="h-globe">
        <div className="grid items-start gap-6 md:grid-cols-2 md:gap-10">
          <div className="grid gap-3.5">
            <p className="vs-eyebrow">
              Más adelante · <span className="vs-concept">Concepto</span>
            </p>
            <h2 id="h-globe" className="vs-h2">
              Desde dónde se está atacando
            </h2>
            <p className="max-w-[62ch]">
              Hay redes de sensores repartidas por Internet que registran intentos de ataque y los asocian a una vulnerabilidad concreta. Si
              cruzamos esos registros con nuestras alertas de nivel A, podríamos decir también desde qué zonas se está intentando y contra
              qué tipo de equipo.
            </p>
            <p className="max-w-[62ch]">
              Solo tiene sentido si la fuente explica cómo mide y se puede comprobar. Una dirección de origen no dice quién ataca, y un mapa
              sin esa honestidad solo sirve para impresionar. Por eso aquí es una idea, con datos inventados.
            </p>
            <Card title="Intentos observados por alerta (inventado)">
              <div className="grid tabular-nums">
                {[
                  ["Alerta A de ejemplo n.º 1 · cortafuegos y VPN", "1.208 intentos · 6 zonas"],
                  ["Alerta A de ejemplo n.º 2 · servidor de correo", "341 intentos · 4 zonas"],
                  ["Objetivo más atacado", "Cortafuegos y VPN"],
                ].map(([a, b], i) => (
                  <div key={a} className={`grid grid-cols-[minmax(0,1fr)_auto] gap-3 py-2 text-sm ${i ? "border-t" : ""}`}>
                    <span>{a}</span>
                    <span className="font-mono text-muted-foreground">{b}</span>
                  </div>
                ))}
              </div>
            </Card>
          </div>
          {scenes ? (
            <Suspense fallback={<Placeholder className="vs-globe-stage" />}>
              <Globe3D />
            </Suspense>
          ) : (
            <Placeholder className="vs-globe-stage" note="Concepto · datos inventados" />
          )}
        </div>
      </section>

      {/* 5 · Hoy en cifras */}
      {day ? <Figures day={day} mode={mode} scenes={scenes} /> : null}

      {/* I · Gravedad frente a uso real */}
      <section className="vs-section" aria-labelledby="h-gravedad">
        <p className="vs-eyebrow">Por qué no basta con la nota</p>
        <h2 id="h-gravedad" className="vs-h2">
          Gravedad no es lo mismo que uso real
        </h2>
        <p className="vs-lead">
          La nota CVSS mide cuánto daño podría hacer una vulnerabilidad. EPSS estima la probabilidad de que se use en ataques en los próximos
          30 días. Casi todo se amontona abajo: mucha nota alta que nadie usa. El nivel de cada alerta no sale de ninguna de las dos: sale de
          hechos.
        </p>
        <div className="mt-6">{day ? <Gravity day={day} mode={mode} /> : <Placeholder className="vs-hero-stage" />}</div>
      </section>

      {/* 6 · Lo que importa hoy */}
      <section id="hoy" className="vs-section" aria-labelledby="h-hoy">
        <p className="vs-eyebrow">Lo que importa hoy</p>
        <h2 id="h-hoy" className="vs-h2">
          {day ? cardsTitle(day) : "Lo que pide actuar hoy"}
        </h2>
        <p className="vs-lead">
          {sim
            ? "Simulado: tipos de producto genéricos, sin fabricante ni referencia."
            : mode === "example"
              ? "Fabricantes y productos ficticios del documento de ejemplo."
              : "Las más urgentes primero. El arreglo y qué hacer mientras tanto salen de la ficha firmada de cada alerta."}
        </p>
        {day ? <Cards day={day} mode={mode} /> : null}
      </section>

      {/* 7 · Firma */}
      <Signature day={day} mode={mode} />
    </article>
  );
}

function cardsTitle(d: Day): string {
  const n = d.alerted;
  if (!n) return "Ninguna alerta hoy";
  const words = ["Ninguna", "Una alerta", "Dos alertas", "Tres alertas", "Cuatro alertas", "Cinco alertas", "Seis alertas"];
  const head = n < words.length ? words[n] : `${n.toLocaleString("es-ES")} alertas`;
  return `${head}, ordenadas por urgencia`;
}

/** Vía de los datos, en el pie de cada pieza: real, ejemplo o simulado. */
function Via({ mode, what }: { mode: Mode; what: string }) {
  if (mode === "simulated") return <>Simulado: la API aún no publica el documento del día.</>;
  if (mode === "example") return <>Datos de ejemplo · {what} de fixtures/todayFlow11.ts</>;
  return (
    <>
      {what} · <code className="font-mono">/v1/today/flow.json</code>
    </>
  );
}

function Placeholder({ className, note }: { className: string; note?: string }) {
  return (
    <div className={`vs-stage ${className}`} aria-hidden="true">
      {note ? <span className="vs-note">{note}</span> : null}
    </div>
  );
}

/** «Ver los datos»: la tabla que repite lo que dice cada escena (ESTILO §3, D-5). */
function DataTable({ caption, head, rows }: { caption: string; head: string[]; rows: (string | number)[][] }) {
  return (
    <details className="mt-2 text-sm">
      <summary className="cursor-pointer text-muted-foreground">Ver los datos</summary>
      <table className="mt-2 w-full text-left font-mono text-xs">
        <caption className="sr-only">{caption}</caption>
        <thead>
          <tr>
            {head.map((h) => (
              <th key={h} scope="col" className="py-1 pr-3 font-medium">
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((r, i) => (
            <tr key={i} className="border-t">
              {r.map((c, j) => (
                <td key={j} className="py-1 pr-3">
                  {typeof c === "number" ? c.toLocaleString("es-ES") : c}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </details>
  );
}

// -- 1 · Hero ------------------------------------------------------------------------------------------

function Hero({ day, mode, scenes }: { day: Day; mode: Mode; scenes: boolean }) {
  // Sin tipo de equipo en ninguna alerta (documento 1.0.0) el plano sale simulado.
  const real = heroPlan(day);
  const simulated = mode === "simulated" || (day.alerts.length > 0 && real.typed === 0);
  const plan = simulated && mode !== "simulated" ? heroPlan(simulatedDay()) : real;
  const shown = plan.cells.filter((c) => c.alert);
  return (
    <div data-chart="plano" data-status={simulated ? "simulated" : mode === "example" ? "example" : "real"}>
      <div className="relative">
        {scenes ? (
          <Suspense fallback={<Placeholder className="vs-hero-stage" />}>
            <HeroPlan3D plan={plan} />
          </Suspense>
        ) : (
          <Placeholder className="vs-hero-stage" note="Equipos por tipo y fabricante · en color, los afectados hoy" />
        )}
        {simulated ? <Simulated missing="el tipo de equipo y el fabricante de cada alerta" /> : null}
      </div>
      <p className="mt-2 text-xs text-muted-foreground" data-testid="plan-summary">
        {shown.length
          ? `${shown.length} ${shown.length === 1 ? "equipo afectado" : "equipos afectados"} hoy en el plano`
          : "Ningún equipo afectado hoy"}
        {!simulated && plan.hidden ? ` · ${plan.hidden} alertas más en la tabla (tipo desconocido o casilla ocupada)` : ""}.
      </p>
      <DataTable
        caption="Equipos afectados hoy por tipo y fabricante"
        head={["Tipo de equipo", "Fabricante", "Alerta"]}
        rows={(simulated && mode !== "simulated" ? simulatedDay().alerts : day.alerts).map((a) => [
          a.device ? DEVICE_KIND_LABEL[a.device] : "desconocido",
          a.vendor ?? "desconocido",
          `${a.level} · ${alertName(a, 60)}`,
        ])}
      />
    </div>
  );
}

// -- 3 · Cómo funciona ---------------------------------------------------------------------------------

const STEPS: { st: PipeStep; n: string; title: string; text: string }[] = [
  {
    st: "src",
    n: "1 · Recogemos",
    title: "Leemos todas las fuentes, cada pocos minutos",
    text: "Fuentes públicas y boletines de fabricantes. Si una no responde, lo decimos claramente: preferimos «no lo sabemos» a dar algo por bueno sin comprobarlo.",
  },
  {
    st: "clas",
    n: "2 · Clasificamos",
    title: "Por lo que ya está pasando",
    text: "Miramos hechos comprobables: si alguien la está usando en ataques, si hay un exploit publicado o si permite tomar el control del equipo.",
  },
  { st: "agent", n: "3 · Explicamos", title: "Una ficha corta, con lo que hay que hacer", text: "Qué equipo, qué versión lo arregla y qué hacer mientras tanto. Cada dato lleva el enlace a su fuente." },
  { st: "sign", n: "4 · Firmamos y publicamos", title: "Cualquiera puede comprobarlo", text: "Cada publicación va firmada. Así se sabe que la alerta es nuestra y que nadie la ha tocado por el camino." },
];

const LEVELS = [
  { lv: "A", title: "Se está explotando", text: "Hay ataques reales en marcha. Actúa hoy." },
  { lv: "B", title: "Hay un exploit público", text: "Cualquiera puede usarlo. Actúa esta semana." },
  { lv: "C", title: "Permite tomar el control", text: "Aún no hay exploit conocido. Planifica la actualización." },
] as const;

function HowItWorks({ scenes }: { scenes: boolean }) {
  const [selected, setSelected] = useState<PipeStep>("clas");
  const [kevDown, setKevDown] = useState(false);
  return (
    <section id="como" className="vs-section" aria-labelledby="h-como">
      <p className="vs-eyebrow">Cómo funciona</p>
      <h2 id="h-como" className="vs-h2">
        Recogemos, clasificamos, explicamos y firmamos
      </h2>
      <p className="vs-lead">
        Cada objeto que ves recorrer la tubería es un aviso sobre un equipo concreto. La mayoría se queda por el camino, siempre con un motivo.
        Los que llegan al final son los que hay que mirar hoy.
      </p>
      <div className="relative mt-6" data-chart="tuberia" data-status="simulated">
        {scenes ? (
          <Suspense fallback={<Placeholder className="vs-pipe-stage" />}>
            <Pipe3D selected={selected} kevDown={kevDown} />
          </Suspense>
        ) : (
          <Placeholder className="vs-pipe-stage" />
        )}
        <div className="absolute left-3 top-2.5">
          <button type="button" className="vs-btn" aria-pressed={kevDown} onClick={() => setKevDown((v) => !v)}>
            {kevDown ? "Volver a conectar la fuente" : "Simular que una fuente no responde"}
          </button>
        </div>
        <Simulated missing="nada: es un esquema del recorrido; las cifras del día están en el río de abajo">esquema del recorrido</Simulated>
      </div>
      <p role="status" className="sr-only">
        {kevDown
          ? "Simulación: el catálogo de explotadas (KEV) no responde. Sus avisos quedan como desconocidos y lo que sería A no se da por bueno."
          : ""}
      </p>
      <div className="mt-5 grid grid-cols-1 gap-3 min-[521px]:grid-cols-2 min-[861px]:grid-cols-4">
        {STEPS.map((s) => (
          <button key={s.st} type="button" className="vs-step" aria-pressed={selected === s.st} onClick={() => setSelected(s.st)}>
            <span className="vs-n">{s.n}</span>
            <h3 className="text-base font-semibold tracking-tight">{s.title}</h3>
            <p>{s.text}</p>
          </button>
        ))}
      </div>
      <div className="mt-5 grid grid-cols-1 gap-3 min-[701px]:grid-cols-3" aria-label="Los tres niveles" role="list">
        {LEVELS.map((l) => (
          <div key={l.lv} role="listitem" className="grid gap-1.5 rounded-[10px] border bg-card p-3.5">
            <span className={`vs-lv-${l.lv.toLowerCase()} grid size-6 place-items-center rounded-[5px] font-mono text-[13px] font-semibold`}>{l.lv}</span>
            <h3 className="text-base font-semibold tracking-tight">{l.title}</h3>
            <p className="text-muted-foreground">{l.text}</p>
          </div>
        ))}
      </div>
    </section>
  );
}

// -- A · Río ---------------------------------------------------------------------------------------------

function River({ day, flow, mode }: { day: Day; flow: Extract<FlowInput, { status: "ok" }> | null; mode: Mode }) {
  const fates = riverFates(day, { eligible: flow ? flow.doc.counts.eligible : day.total });
  const data: RiverInput = useMemo(() => {
    const rows = [...day.sources].sort((a, b) => b.listed - a.listed).slice(0, 4);
    return { sources: rows.map((s) => ({ name: s.ok ? s.name : `${s.name} · desconocido`, weight: s.listed || 1 })), fates };
    // `fates` es un objeto nuevo en cada pintado: se compara por sus cifras.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [day.sources, fates.d1, fates.d2, fates.A, fates.B, fates.C]);
  const sim = mode === "simulated";
  return (
    <div data-chart="rio" data-status={sim ? "simulated" : mode === "example" ? "example" : "real"}>
      <RiverFlow data={data} simulated={sim} />
      <p className="mt-2 text-xs text-muted-foreground" data-testid="river-summary">
        {day.total.toLocaleString("es-ES")} avisos hoy · {fates.d1.toLocaleString("es-ES")} descartados en la limpieza ·{" "}
        {fates.d2.toLocaleString("es-ES")} no llegan a C · A {fates.A} · B {fates.B} · C {fates.C}. <Via mode={mode} what="Destinos del día" />
        {day.discards || sim ? "" : " (documento 1.0.0: la limpieza se cuenta como «no elegibles»)"}
      </p>
    </div>
  );
}

// -- 5 · Hoy en cifras --------------------------------------------------------------------------------

/** 29 días anteriores simulados (la API no da la serie en el documento del día) y hoy, real. */
function monthSeries(day: Day): DayCol[] {
  const rnd = seeded(42);
  const end = Date.parse(`${day.day}T12:00:00Z`);
  return Array.from({ length: 30 }, (_, i) => {
    const d = new Date(end - (29 - i) * 86_400_000).toISOString().slice(0, 10);
    if (i === 29) return { day: d, ...day.byLevel };
    return { day: d, A: rnd() < 0.35 ? 1 + (rnd() < 0.3 ? 1 : 0) : 0, B: Math.floor(rnd() * 4), C: 1 + Math.floor(rnd() * 5) };
  });
}

function Figures({ day, mode, scenes }: { day: Day; mode: Mode; scenes: boolean }) {
  const days = useMemo(() => monthSeries(day), [day]);
  const sum = (k: "A" | "B" | "C") => days.reduce((s, d) => s + d[k], 0);
  const rnd = seeded(9);
  const sIn = Array.from({ length: 30 }, (_, i) => (i === 29 ? day.total : Math.round(day.total * (0.83 + rnd() * 0.27))));
  const ok = day.sources.filter((s) => s.ok).length;
  const kpis: Kpi[] = [
    { label: "Avisos revisados hoy", value: day.total, note: `a las ${utcTime(day.generatedAt)} UTC`, series: sIn, color: "--line-strong" },
    {
      label: "Descartados con motivo",
      value: day.total - day.alerted,
      note: `${(((day.total - day.alerted) / Math.max(1, day.total)) * 100).toLocaleString("es-ES", { maximumFractionDigits: 1 })} % del total`,
      series: sIn.map((v, i) => (i === 29 ? day.total - day.alerted : v - 5)),
      color: "--muted-foreground",
    },
    { label: "Nivel A hoy", value: day.byLevel.A, level: "A", note: `${sum("A")} en 30 días`, series: days.map((d) => d.A), color: "--lvl-a" },
    { label: "Nivel B hoy", value: day.byLevel.B, level: "B", note: `${sum("B")} en 30 días`, series: days.map((d) => d.B), color: "--lvl-b" },
    { label: "Nivel C hoy", value: day.byLevel.C, level: "C", note: `${sum("C")} en 30 días`, series: days.map((d) => d.C), color: "--lvl-c" },
    {
      label: "Fuentes respondiendo",
      value: `${ok} de ${day.sources.length}`,
      note: ok === day.sources.length ? "todas con estado OK" : `${day.sources.length - ok} con estado desconocido`,
      series: Array.from({ length: 30 }, (_, i) => (i === 29 ? ok : i === 17 ? day.sources.length - 1 : day.sources.length)),
      color: "--ok",
    },
  ];
  const states = (i: number, s: { ok: boolean; status: string }): DayState[] =>
    Array.from({ length: 30 }, (_, d) => {
      if (d === 29) return s.ok ? "ok" : s.status.toLowerCase() === "partial" ? "partial" : "unknown";
      return i === 1 && d === 17 ? "unknown" : i === 2 && (d === 9 || d === 22) ? "partial" : "ok";
    });
  const typed = day.alerts.some((a) => a.device);
  const typeDay = mode === "simulated" || typed || !day.alerts.length ? day : simulatedDay();
  const avg = days.reduce((s, d) => s + d.A + d.B + d.C, 0) / days.length;
  const hist = <Simulated missing="la serie de 30 días en el documento del día; hoy sí es real">solo hoy es real</Simulated>;
  return (
    <section id="cifras" className="vs-section" aria-labelledby="h-kpi">
      <p className="vs-eyebrow">Hoy en cifras · {mode === "simulated" ? "simulado" : mode === "example" ? "datos de ejemplo" : "las líneas de 30 días son simuladas"}</p>
      <h2 id="h-kpi" className="vs-h2">
        Lo revisado hoy, y cómo va el mes
      </h2>
      <Kpis items={kpis} />
      <div className="mt-3 grid gap-3 md:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)]">
        <Card title="Alertas por día, últimos 30 días" sub="Cada columna es un día, apilada por nivel. Pasa el ratón por encima para ver el detalle.">
          <div className="relative min-w-0" data-chart="dias" data-status="simulated">
            {scenes ? (
              <Suspense fallback={<div className="vs-days-stage" />}>
                <Days3D days={days} />
              </Suspense>
            ) : (
              <div className="vs-stage vs-days-stage" aria-hidden="true" />
            )}
            {hist}
          </div>
          <p className="sr-only">
            Últimos 30 días: media de {avg.toFixed(1).replace(".", ",")} alertas al día (simulada). Hoy, {day.alerted}: {day.byLevel.A} A,{" "}
            {day.byLevel.B} B y {day.byLevel.C} C.
          </p>
        </Card>
        <Card
          title="Alertas de hoy por tipo de equipo"
          sub="Dónde cae el trabajo."
          tag={typeDay !== day ? <Simulated className="static" missing="el tipo de equipo de cada alerta" /> : null}
        >
          <TypeBars day={typeDay} />
        </Card>
        <Card
          className="md:col-span-2"
          title="Estado de las fuentes, últimos 30 días"
          sub="Cada marca es un día. En magenta, días con respuesta parcial. Las discontinuas son días en los que la fuente no respondió y lo que dependía de ella quedó como desconocido."
          tag={<Simulated className="static" missing="el estado diario de cada fuente en 30 días">hoy es real</Simulated>}
        >
          <SourcesMonth rows={day.sources.map((s, i) => ({ name: s.name, states: states(i, s) }))} days={days.map((d) => d.day)} />
        </Card>
      </div>
    </section>
  );
}

// -- I · Gravedad ----------------------------------------------------------------------------------------

function Gravity({ day, mode }: { day: Day; mode: Mode }) {
  const { cloud, alerts, simulatedPts, simulatedAlerts } = useMemo(() => {
    const pts: GravityPoint[] = [];
    for (const c of day.listed) {
      if (c.level_final !== "none") continue;
      const cv = typeof c.cvss_score === "number" ? c.cvss_score : null;
      const ep = typeof c.epss === "number" ? c.epss : null;
      if (cv !== null && ep !== null && cv >= 0 && cv <= 10 && ep >= 0 && ep <= 1) pts.push({ cvss: cv, epss: ep });
    }
    const al: GravityAlert[] = day.alerts
      .filter((a) => a.cvss !== null && a.epss !== null)
      .map((a) => ({ cvss: a.cvss!, epss: a.epss!, level: a.level, name: alertName(a, 22) }));
    const noAlerts = !al.length && (mode === "simulated" || day.alerts.length > 0);
    const simAl = noAlerts
      ? simulatedDay().alerts.map((a) => ({ cvss: a.cvss!, epss: a.epss!, level: a.level, name: alertName(a, 22) }))
      : al;
    return { cloud: pts.length ? pts : simulatedCloud(), alerts: simAl, simulatedPts: !pts.length, simulatedAlerts: noAlerts };
  }, [day, mode]);
  const sim = simulatedPts || simulatedAlerts;
  return (
    <div data-chart="gravedad" data-status={sim ? "simulated" : mode === "example" ? "example" : "real"}>
      <div className="relative">
        <GravityCloud cloud={cloud} alerts={alerts} />
        {sim ? (
          <Simulated missing="la nota CVSS y el EPSS de cada aviso del día (cvss_score y epss en flow 1.1.0)">
            {simulatedAlerts ? "nube y alertas" : `nube de ${cloud.length.toLocaleString("es-ES")} avisos`}
          </Simulated>
        ) : null}
      </div>
      <p className="mt-2 text-xs text-muted-foreground">
        {simulatedPts
          ? "La nube es la de un día normal (simulada)."
          : `${cloud.length.toLocaleString("es-ES")} avisos sin alerta con nota y EPSS${day.complete ? "" : `, de ${day.total.toLocaleString("es-ES")} del día (el documento va recortado)`}.`}{" "}
        {simulatedAlerts ? "Las alertas también son simuladas." : `${alerts.length} de ${day.alerted} alertas con nota y EPSS.`}
      </p>
      <DataTable
        caption="CVSS y EPSS de cada alerta"
        head={["Alerta", "Nivel", "CVSS", "EPSS"]}
        rows={alerts.map((a) => [a.name, a.level, a.cvss.toLocaleString("es-ES"), a.epss.toLocaleString("es-ES", { maximumFractionDigits: 3 })])}
      />
    </div>
  );
}

// -- 6 · Tarjetas ---------------------------------------------------------------------------------------

function Cards({ day, mode }: { day: Day; mode: Mode }) {
  const top = day.alerts.slice(0, CARDS);
  const ids = mode === "real" ? top.map((a) => a.id) : [];
  const recs = useApi(`home-recs:${ids.join(",")}`, (signal) => (ids.length ? loadRecords(ids, signal) : Promise.resolve(new Map())), REFRESH_MS);
  if (!top.length) return <p className="mt-5 text-sm text-muted-foreground">Ninguna alerta hoy: nada que actuar.</p>;
  const detail = (id: string): AlertDetailFields | "unknown" | null => {
    if (mode === "simulated") return null;
    if (mode === "example") {
      const s = exampleFlow11().solutions[id];
      return s ? { fix: s.fix, meanwhile: s.mitigation, summary: null } : "unknown";
    }
    if (recs.status !== "ok") return null;
    return detailOf(recs.data.get(id));
  };
  return (
    <>
      <div className="mt-[22px] grid gap-3 sm:grid-cols-2 lg:grid-cols-3" data-testid="alert-cards">
        {top.map((a) => (
          <AlertCard key={a.id} alert={a} detail={detail(a.id)} simulated={mode === "simulated"} />
        ))}
      </div>
      {day.alerted > top.length ? (
        <p className="mt-3 text-sm">
          <Link className="underline underline-offset-4" to={PATHS.today}>
            Ver las {day.alerted.toLocaleString("es-ES")} alertas de hoy
          </Link>
        </p>
      ) : null}
    </>
  );
}

// -- 7 · Firma -------------------------------------------------------------------------------------------

/** Documento del día (bytes exactos), su firma y la clave: lo que hace falta para comprobarla aquí. */
async function loadSignature(signal: AbortSignal): Promise<{ verdict: Verdict; keys: Jwk[] }> {
  const raw = async (path: string) => {
    const r = await fetch(`${config.apiBaseUrl}${path}`, { credentials: "same-origin", signal });
    if (!r.ok) throw new Error(`La API respondió ${r.status} en ${path}`);
    return r;
  };
  const [doc, jws, jwks] = await Promise.all([
    raw(FLOW_PATH).then((r) => r.arrayBuffer()),
    raw(`${FLOW_PATH}.jws`).then((r) => r.text()),
    loadKeys(signal),
  ]);
  return { verdict: await verifyDetached(doc, jws, jwks.keys), keys: jwks.keys };
}

const FLOW_PATH = "/v1/today/flow.json";

function Signature({ day, mode }: { day: Day | null; mode: Mode }) {
  const real = mode === "real" && day ? day : null;
  const keys = useApi("home-keys", loadKeys, REFRESH_MS);
  const sig = useApi(real ? `home-sig:${real.generatedAt}` : "home-sig:none", (signal) => (real ? loadSignature(signal) : Promise.resolve(null)));
  const verdict = sig.status === "ok" ? sig.data?.verdict : undefined;
  const key = keys.status === "ok" ? (keys.data.keys.find((k) => verdict && k.kid === verdict.kid) ?? keys.data.keys[0]) : undefined;
  const alg = key?.alg ? `${key.alg}${key.crv ? ` (ECDSA ${key.crv})` : ""}` : keys.status === "error" ? "desconocido (no se pudo leer la clave)" : "…";
  return (
    <section id="firma" className="vs-section" aria-labelledby="h-firma">
      <div className="grid items-start gap-6 md:grid-cols-2 md:gap-10">
        <div className="grid gap-3.5">
          <p className="vs-eyebrow">Confianza</p>
          <h2 id="h-firma" className="vs-h2">
            Cómo saber que la alerta es nuestra
          </h2>
          <p className="max-w-[62ch]">
            Cada publicación sale firmada con una clave que solo tiene {config.brandName}. La clave pública está a la vista de todos. Con ella,
            cualquiera puede comprobar dos cosas: que la alerta la publicamos nosotros y que nadie ha cambiado ni una coma desde entonces.
          </p>
          <p className="max-w-[62ch]">
            Si alguien copia una alerta y la altera, la comprobación falla. Esto importa cuando una alerta dice «actualiza a tal versión»:
            tienes que poder fiarte de quién lo dice.
          </p>
        </div>
        <div className="vs-verify" aria-label="Cómo se firma la publicación de hoy" role="group" data-testid="signature">
          <div data-verdict={verdict ? (verdict.ok ? "ok" : verdict.reason) : sig.status}>
            <span aria-hidden="true">{verdict ? (verdict.ok ? "✓" : "!") : "·"}</span>
            <div>
              {verdict?.ok ? (
                <b className="font-medium text-ok">Firma válida</b>
              ) : verdict ? (
                <b className="font-medium text-destructive">{verdict.reason === "signature" ? "La firma no cuadra con el documento" : "Firma sin comprobar"}</b>
              ) : (
                <b className="font-medium">{real ? (sig.status === "error" ? "Firma sin comprobar (no se pudo leer)" : "Comprobando la firma…") : "Publicación firmada"}</b>
              )}{" "}
              <span className="text-muted-foreground">
                · {real ? `documento del día, ${utcTime(real.generatedAt)} UTC` : mode === "example" ? "el ejemplo no lleva firma" : "sin documento del día"}
              </span>
            </div>
          </div>
          <dl>
            <dt>Algoritmo</dt>
            <dd>{alg}</dd>
            <dt>Clave</dt>
            <dd>{verdict?.kid ?? key?.kid ?? (keys.status === "loading" ? "…" : "desconocida")}</dd>
            <dt>Contenido</dt>
            <dd>{real ? `${verdict?.sha256 ? `sha256:${verdict.sha256.slice(0, 4)}…${verdict.sha256.slice(-4)} ` : ""}(${real.alerted} alertas de ${real.total.toLocaleString("es-ES")} avisos)` : "—"}</dd>
            <dt>Firmado</dt>
            <dd>{real ? real.generatedAt : "—"}</dd>
            <dt>Comprobar</dt>
            <dd>
              {verdict?.ok ? "Comprobada aquí con la clave de " : "Descarga el documento y su firma y compruébalos con la clave de "}
              <a className="underline underline-offset-4" href={`${config.apiBaseUrl}/.well-known/vuln-sentinel/keys.json`}>
                keys.json
              </a>
              . Para fiarte de verdad, fija la huella de la clave publicada fuera de este sitio.
            </dd>
          </dl>
        </div>
      </div>
    </section>
  );
}
