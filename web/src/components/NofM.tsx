import { formatCount, NumberTicker } from "@/components/magicui/number-ticker";
import type { NofM } from "@/lib/home";
import { ALERT_LEVELS, levelClass } from "@/theme/tokens";

/**
 * F · «N de M»: de todo lo que llegó hoy, cuántas piden actuar. Cada vía dice qué cuenta: el
 * documento del día y el feed completo NO cuentan lo mismo, y aquí nunca se mezclan.
 */
const WHAT: Record<NofM["via"], { m: string; n: string }> = {
  flow: { m: "avisos con un hecho nuevo hoy", n: "piden actuar (A, B o C)" },
  feed: { m: "CVE con algún cambio hoy en el feed completo (incluye las que solo se reenriquecen)", n: "son alertas (A, B o C)" },
};

export function NofMView({ data, example = false }: { data: NofM; example?: boolean }) {
  const what = WHAT[data.via];
  return (
    <div className="space-y-3" data-testid="n-of-m" data-via={data.via} data-n={data.n} data-m={data.m}>
      <p className="text-balance">
        <span className="text-4xl font-semibold tabular-nums">
          <NumberTicker value={data.n} />
        </span>{" "}
        <span className="text-muted-foreground">de</span>{" "}
        <span className="text-2xl font-semibold tabular-nums">
          {data.complete ? "" : "≥ "}
          {formatCount(data.m)}
        </span>
      </p>
      <p className="text-sm text-muted-foreground">
        De {formatCount(data.m)} {what.m}, {formatCount(data.n)} {what.n}
        {data.complete ? "." : ". La vía no se leyó entera: el total es un mínimo."}
      </p>
      <ul className="flex flex-wrap gap-2 text-sm" aria-label="Por nivel">
        {ALERT_LEVELS.map((lv) => (
          <li key={lv} className="flex items-center gap-1.5">
            <span className={`inline-flex size-5 items-center justify-center rounded text-xs font-semibold ${levelClass[lv]}`}>{lv}</span>
            <span className="tabular-nums">{formatCount(data.byLevel[lv])}</span>
          </li>
        ))}
      </ul>
      {!example ? (
        <p className="text-xs text-muted-foreground">
          <span aria-hidden="true">◌ </span>Previsto: el detalle por motivo de descarte, fabricante y tipo de equipo (la API aún no lo
          publica).
        </p>
      ) : null}
    </div>
  );
}
