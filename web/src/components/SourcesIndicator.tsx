import { Link } from "react-router";
import { useApi } from "@/hooks/useApi";
import { utc } from "@/lib/format";
import { loadHeaderSources, type HeaderSources } from "@/lib/sourcesHealth";
import { t } from "@/i18n";
import { rt } from "@/i18n/rich";
import { sourcesHref } from "@/routes";

/**
 * Indicador de fuentes de la cabecera (VS-FRONT-IA-2, punto 10; ESTILO §3.1): una forma y un texto,
 * nunca solo color. ● todas con datos · ▲ alguna sin datos · ? no se sabe. Si alguna fuente está sin
 * datos, `SourcesBanner` lo dice debajo de la cabecera en todas las páginas.
 */

const REFRESH_MS = 5 * 60_000;

const EXAMPLE: HeaderSources = { status: "nodata" };

/** Con `?ejemplo` no se consulta la API (como el resto de la página): el indicador lo dice. */
export function useHeaderSources(example: boolean) {
  return useApi<HeaderSources>(example ? "header-sources:ejemplo" : "header-sources", example ? () => Promise.resolve(EXAMPLE) : loadHeaderSources, example ? undefined : REFRESH_MS);
}

export function SourcesIndicator({ state, example }: { state: ReturnType<typeof useHeaderSources>; example?: boolean }) {
  let mark = "…";
  let text = t("header.sources.short");
  let label = t("header.sources.loading");
  let tone = "text-muted-foreground";
  if (example) {
    mark = "–";
    label = t("header.sources.example");
  } else if (state.status === "ok" && state.data.status === "ok") {
    const all = state.data.sources.length;
    const ok = state.data.sources.filter((s) => s.ok).length;
    mark = ok === all ? "●" : "▲";
    text = t("header.sources", { n: ok, total: all });
    // El nombre accesible empieza por el texto visible (WCAG 2.5.3).
    // header.sources · header.sources.label · header.sources.link (catálogo de pantallas).
    label = t("header.sources.label", { n: ok, total: all });
    tone = ok === all ? "text-muted-foreground" : "text-foreground font-semibold";
  } else if (state.status !== "loading") {
    mark = "?";
    text = t("header.sources.unknown");
    label = t("header.sources.unknown.label");
    tone = "text-foreground";
  }
  return (
    <Link
      to={sourcesHref()}
      aria-label={label}
      data-testid="sources-indicator"
      // Sitio fijo (CLS). En móvil, su propia fila, la última: junto a la marca no cabe siempre, y que
      // quepa o no dependía de la fuente, así que al llegar Geist la cabecera cambiaba de 2 a 3 filas
      // y la página entera bajaba (CLS 0,38 en Lighthouse móvil). Desde `md`, al final de la primera
      // fila, tras el tema (el menú va en la segunda, VS-NAV-1).
      className={`inline-flex min-w-[7.5rem] shrink-0 basis-full items-center justify-start gap-1.5 rounded-md py-1 text-sm whitespace-nowrap hover:text-foreground md:basis-auto md:justify-end md:px-2 md:py-1.5 ${tone}`}
    >
      <span aria-hidden="true" className="font-mono">
        {mark}
      </span>
      <span aria-hidden="true">{text}</span>
    </Link>
  );
}

export function SourcesBanner({ state }: { state: ReturnType<typeof useHeaderSources> }) {
  if (state.status !== "ok" || state.data.status !== "ok") return null;
  const down = state.data.sources.filter((s) => !s.ok);
  if (!down.length) return null;
  return (
    <div role="status" data-testid="sources-banner" className="mx-auto max-w-6xl px-4 pt-3 text-sm">
      <p>
        <span aria-hidden="true">▲ </span>
        {/* sources.banner: una frase por fuente sin datos, y el resto una sola vez. */}
        {down.map((s) => (
          <span key={s.name}>{rt("sources.banner.one", { mono: (c) => <span className="font-mono">{c}</span> }, { source: s.name, since: utc(s.since) })}</span>
        ))}
        {rt("sources.banner.rest", {
          link: (c) => (
            <Link className="underline underline-offset-4" to={sourcesHref()}>
              {c}
            </Link>
          ),
        })}
      </p>
    </div>
  );
}
