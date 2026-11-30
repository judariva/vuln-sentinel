import type { ReactNode } from "react";
import { ChartFrame, type ChartStatus } from "@/charts/ChartFrame";
import { DataTable } from "@/charts/DataTable";
import { FlowO } from "@/charts/FlowO";
import { formatCount } from "@/components/magicui/number-ticker";
import type { FlowInput } from "@/engine/adapter";
import type { TodayFlow } from "@/engine/contract";
import { flowGraph, flowSimulated, type FlowGraph } from "@/lib/trendCharts";

/**
 * O «Flujo de fuentes a niveles»: de dónde viene cada aviso de hoy, por qué se descarta y en qué
 * nivel acaba. Explica el día, así que desde VS-FRONT-IA-2 (punto 11) vive en En vivo, con el mismo
 * documento del día que el resto de esa pantalla. Sin documento, el de la demo, rotulado.
 */

const BARE = "border-0 bg-transparent p-0";

function FlowFrame({ status, source, children }: { status: ChartStatus; source: string; children: ReactNode }) {
  return (
    <ChartFrame
      id="flujo"
      className={BARE}
      title="Flujo de fuentes a niveles"
      data="Consulta la fuente de cada CVE de hoy, su nivel y por qué no alerta."
      source={source}
      status={status}
      missing={status === "simulated" ? "el documento del día (/v1/today/flow.json responde 404)" : undefined}
    >
      {children}
    </ChartFrame>
  );
}

function FlowBody({ g, doc }: { g: FlowGraph; doc: TodayFlow | null }) {
  const total = g.links.filter((l) => l.from.startsWith("s:")).reduce((n, l) => n + l.value, 0);
  const label = new Map(g.nodes.map((n) => [n.id, n.label]));
  return (
    <>
      <FlowO data={g} />
      <p className="text-xs text-muted-foreground" data-testid="sankey-summary">
        {doc
          ? `${formatCount(total)} CVE del documento del ${doc.day}${doc.complete ? "" : " (recortado: es un mínimo)"}. ${
              g.via === "flow11" ? "Motivo de descarte de cada una, del documento del día." : "Este documento no trae el motivo de cada descarte: solo si pasa la limpieza y su nivel."
            }`
          : "La API aún no publica el documento del día: el flujo es de ejemplo."}
      </p>
      <DataTable caption="CVE por camino" head={["Desde", "Hasta", "CVE"]} rows={g.links.map((l) => [label.get(l.from) ?? l.from, label.get(l.to) ?? l.to, formatCount(l.value)])} />
    </>
  );
}

export function FlowSection({ flow, example }: { flow: FlowInput; example: boolean }) {
  if (flow.status === "ok") {
    return (
      <FlowFrame status={example ? "example" : "real"} source={example ? "fixtures/todayFlow.ts" : "/v1/today/flow.json"}>
        <FlowBody g={flowGraph(flow.doc)} doc={flow.doc} />
      </FlowFrame>
    );
  }
  if (flow.status === "error") {
    return (
      <FlowFrame status="real" source="/v1/today/flow.json">
        <p role="status" className="rounded-lg border border-dashed border-destructive px-3 py-6 text-sm">
          <span aria-hidden="true">! </span>No se pudo leer el documento del día: su estado es desconocido.
        </p>
      </FlowFrame>
    );
  }
  return (
    // Sin documento, el flujo es el de la demo: datos inventados, «ejemplo» (glosario).
    <FlowFrame status="example" source="/v1/today/flow.json (sin documento)">
      <FlowBody g={flowSimulated()} doc={null} />
    </FlowFrame>
  );
}
