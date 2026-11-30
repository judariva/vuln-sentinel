import { Link } from "react-router";
import { useFrom } from "@/components/AlertCard";
import { useApi } from "@/hooks/useApi";
import { t, tp } from "@/i18n";
import "@/i18n/today";
import { rt } from "@/i18n/rich";
import { loadChangesSince, type ChangeItem } from "@/lib/changesSince";
import { utc } from "@/lib/format";
import { paths } from "@/routes";

/**
 * «Cambios desde ayer» (VS-FRONT-IA-2, punto 13): qué ha pasado en el feed de alertas en las últimas
 * 24 horas. Cada grupo dice su número de casos; vacío es «ninguna», y un fallo es «no lo sabemos».
 */

const REFRESH_MS = 5 * 60_000;

function Group({ title, items, testId, note }: { title: string; items: ChangeItem[]; testId: string; note?: string }) {
  const from = useFrom();
  const P = paths();
  return (
    <div data-testid={testId} className="space-y-2">
      <h3 className="text-sm font-semibold">
        {title} · {rt(items.length === 1 ? "today.changes.sinceYesterday.count.one" : "today.changes.sinceYesterday.count.other", { mono: (c) => <span className="font-mono">{c}</span> }, { n: String(items.length) })}
      </h3>
      {items.length === 0 ? (
        <p className="text-sm text-muted-foreground">{t("today.changes.sinceYesterday.none")}</p>
      ) : (
        <ul className="space-y-1 text-sm">
          {items.slice(0, 8).map((c) => (
            <li key={c.id} className="flex items-center gap-2">
              <span className={`vs-lv-${c.level.toLowerCase()} grid size-5 flex-none place-items-center rounded-[4px] font-mono text-[11px] font-semibold`} aria-hidden="true">
                {c.level}
              </span>
              <Link className="font-mono underline-offset-4 hover:underline" to={`${P.detail}/${encodeURIComponent(c.id)}`} state={from}>
                {c.id}
                <span className="sr-only">{t("today.changes.sinceYesterday.level", { level: c.level })}</span>
              </Link>
            </li>
          ))}
          {items.length > 8 ? (
            <li className="text-muted-foreground">
              {rt(
                "today.changes.sinceYesterday.more",
                {
                  link: (c) => (
                    <Link className="underline underline-offset-4" to={P.alerts}>
                      {c}
                    </Link>
                  ),
                },
                { n: String(items.length - 8) },
              )}
            </li>
          ) : null}
        </ul>
      )}
      {note ? <p className="text-xs text-muted-foreground">{note}</p> : null}
    </div>
  );
}

export function ChangesSinceBlock() {
  const state = useApi("changes-since", loadChangesSince, REFRESH_MS);
  return (
    <section aria-labelledby="hoy-cambios" className="vs-section" data-testid="changes-since">
      <p className="vs-eyebrow">{t("today.changes.sinceYesterday.eyebrow")}</p>
      <h2 id="hoy-cambios" className="vs-h2">
        {t("today.changes.sinceYesterday.title")}
      </h2>
      {state.status === "loading" ? (
        <p role="status" className="text-sm text-muted-foreground">
          {t("today.changes.sinceYesterday.loading")}
        </p>
      ) : state.status === "error" ? (
        <p role="status" className="text-sm" data-testid="changes-since-error">
          <span aria-hidden="true">! </span>
          {t("today.changes.sinceYesterday.error")}{" "}
          <button type="button" className="underline underline-offset-4" onClick={state.retry}>
            {t("state.retry")}
          </button>
        </p>
      ) : (
        <>
          <p className="vs-lead">
            {t("today.changes.sinceYesterday.lead", { from: utc(state.data.since), to: utc(state.data.until) })}
            {state.data.complete ? "" : ` ${t("today.changes.sinceYesterday.cut")}`}
          </p>
          {state.data.fresh.length + state.data.up.length + state.data.kev.length === 0 && state.data.kevUnknown === 0 ? (
            <p className="mt-4 text-sm" data-testid="changes-since-empty">
              {t("today.changes.sinceYesterday.empty")}
            </p>
          ) : (
            <div className="mt-4 grid gap-6 sm:grid-cols-3">
              <Group title={t("today.changes.sinceYesterday.new")} items={state.data.fresh} testId="changes-new" />
              <Group title={t("today.changes.sinceYesterday.raised")} items={state.data.up} testId="changes-up" />
              <Group
                title={t("today.changes.sinceYesterday.kev")}
                items={state.data.kev}
                testId="changes-kev"
                note={!state.data.kevUnknown ? undefined : tp("today.changes.sinceYesterday.kevUnknown", state.data.kevUnknown)}
              />
            </div>
          )}
          <p className="mt-3 text-xs text-muted-foreground">{t("today.changes.sinceYesterday.source")}</p>
        </>
      )}
    </section>
  );
}
