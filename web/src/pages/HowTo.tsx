import { useEffect, type ReactNode } from "react";
import { Link, useLocation } from "react-router";
import { config } from "@/config";
import { t, type PlainKey } from "@/i18n";
import "@/i18n/howto";
import { rt } from "@/i18n/rich";
import { paths } from "@/routes";
import { PagePurpose } from "@/components/PagePurpose";

/**
 * Cómo funciona (VS-FRONT-IA-1, cambio 7): solo texto. Niveles y plazos, quién decide, qué no hace,
 * cómo leer el feed y cómo comprobar la firma. Los textos salen del mensaje base aprobado y de
 * `docs/copy/03-como-funciona.md` (VS-COPY-2). El nivel de cada tarjeta enlaza a `#niveles`.
 */

const LEVELS: { lv: "A" | "B" | "C"; name: PlainKey; rule: PlainKey; when: PlainKey }[] = [
  { lv: "A", name: "level.A.name", rule: "howto.levels.A.rule", when: "howto.levels.A.when" },
  { lv: "B", name: "level.B.name", rule: "howto.levels.B.rule", when: "howto.levels.B.when" },
  { lv: "C", name: "level.C.name", rule: "howto.levels.C.rule", when: "howto.levels.C.when" },
];

function Section({ id, eyebrow, title, children }: { id: string; eyebrow: string; title: string; children: ReactNode }) {
  return (
    <section id={id} className="vs-section scroll-mt-6" aria-labelledby={`h-${id}`}>
      <p className="vs-eyebrow">{eyebrow}</p>
      <h2 id={`h-${id}`} className="vs-h2">
        {title}
      </h2>
      <div className="mt-4 grid max-w-[72ch] gap-3.5">{children}</div>
    </section>
  );
}

function Table({ caption, head, rows }: { caption: string; head: string[]; rows: ReactNode[][] }) {
  return (
    <div className="overflow-x-auto" tabIndex={0} role="region" aria-label={t("howto.table.scroll", { caption })}>
      <table className="w-full min-w-[520px] text-left text-sm">
        <caption className="sr-only">{caption}</caption>
        <thead>
          <tr>
            {head.map((h, i) => (
              <th key={`${h}-${i}`} scope="col" className="py-2 pr-4 font-medium text-muted-foreground">
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((r, i) => (
            <tr key={i} className="border-t align-top">
              {r.map((c, j) => (
                <td key={j} className="py-2 pr-4">
                  {c}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

const api = (path: string) => `${config.apiBaseUrl}${path}`;
const code = (s: string) => <code className="font-mono text-[0.9em]">{s}</code>;

export function HowToPage() {
  const { hash } = useLocation();
  // React Router no salta al ancla: lo hacemos al abrir la página y al cambiar el ancla.
  useEffect(() => {
    if (!hash) return;
    let id = hash.slice(1);
    try {
      id = decodeURIComponent(id);
    } catch {
      return;
    }
    document.getElementById(id)?.scrollIntoView();
  }, [hash]);
  const brand = config.brandName;
  const toc: [string, PlainKey][] = [
    ["#niveles", "howto.levels.title"],
    ["#quien-decide", "howto.who.title"],
    ["#que-no-hace", "howto.not.title"],
    ["#usar-el-feed", "howto.feed.title"],
    ["#firma", "howto.sign.title"],
  ];
  return (
    <article aria-labelledby="como-titulo" className="pb-8" data-testid="howto">
      <header className="grid gap-3.5 pt-2">
        <p className="vs-eyebrow">{t("howto.eyebrow")}</p>
        <h1 id="como-titulo" className="vs-h1">
          {t("nav.howto")}
        </h1>
        <PagePurpose k="purpose.howto" />
        <p className="vs-lead max-w-[72ch]">{t("howto.lead", { brand })}</p>
        <nav aria-label={t("howto.toc")}>
          <ul className="flex flex-wrap gap-x-5 gap-y-1 text-sm">
            {toc.map(([to, label]) => (
              <li key={to}>
                <Link className="underline underline-offset-4" to={to}>
                  {t(label)}
                </Link>
              </li>
            ))}
          </ul>
        </nav>
      </header>

      <Section id="niveles" eyebrow={t("howto.levels.eyebrow")} title={t("howto.levels.title")}>
        <p>{t("howto.levels.lead")}</p>
        <Table
          caption={t("howto.levels.caption")}
          head={[t("howto.levels.col.level"), t("howto.levels.col.rule"), t("howto.levels.col.when")]}
          rows={[
            ...LEVELS.map((l) => [
              <span key="n" className="inline-flex items-center gap-2 font-semibold">
                <span className={`vs-lv-${l.lv.toLowerCase()} grid size-6 flex-none place-items-center rounded-[5px] font-mono text-xs`} aria-hidden="true">
                  {l.lv}
                </span>
                {t(l.name)}
              </span>,
              t(l.rule),
              t(l.when),
            ]),
            [t("level.none.name"), t("howto.levels.none.rule"), t("howto.levels.none.when")],
          ]}
        />
        <p>{t("howto.levels.onlyUp")}</p>
        <h3 className="text-base font-semibold tracking-tight">{t("howto.deadlines.title")}</h3>
        <Table
          caption={t("howto.deadlines.caption")}
          head={[t("howto.deadlines.col.deadline"), t("howto.deadlines.col.what"), t("howto.deadlines.col.who"), t("howto.deadlines.col.binds")]}
          rows={[
            [t("howto.deadlines.ours", { brand }), t("howto.deadlines.ours.what"), brand, t("howto.deadlines.ours.binds")],
            [
              rt("howto.deadlines.kev", { code: () => code("dueDate") }),
              t("howto.deadlines.kev.what"),
              t("howto.deadlines.kev.who"),
              t("howto.deadlines.kev.binds"),
            ],
          ]}
        />
        <p>{t("howto.deadlines.both")}</p>
      </Section>

      <Section id="quien-decide" eyebrow={t("howto.who.eyebrow")} title={t("howto.who.title")}>
        <Table
          caption={t("howto.who.caption")}
          head={["", t("howto.who.col.does"), t("howto.who.col.cannot")]}
          rows={[
            [<b key="r">{t("howto.who.rules")}</b>, t("howto.who.rules.does"), t("howto.who.rules.cannot")],
            [<b key="i">{t("howto.who.ai")}</b>, t("howto.who.ai.does"), t("howto.who.ai.cannot")],
          ]}
        />
        <p>{t("howto.who.fail")}</p>
      </Section>

      <Section id="que-no-hace" eyebrow={t("howto.not.eyebrow")} title={t("howto.not.title")}>
        <ul className="grid list-disc gap-1.5 pl-5">
          <li>{t("howto.not.1")}</li>
          <li>{t("howto.not.2")}</li>
          <li>{t("howto.not.3")}</li>
        </ul>
        <p>{t("howto.not.failClosed")}</p>
      </Section>

      <Section id="usar-el-feed" eyebrow={t("howto.feed.eyebrow")} title={t("howto.feed.title")}>
        <p>{t("howto.feed.lead")}</p>
        <Table
          caption={t("howto.feed.caption")}
          head={[t("howto.feed.col.doc"), t("howto.feed.col.for")]}
          rows={[
            [
              <a key="l" className="underline underline-offset-4" href={api("/v1/feed/alerts/latest.json")}>
                {code("/v1/feed/alerts/latest.json")}
              </a>,
              t("howto.feed.latest"),
            ],
            [code("/v1/feed/{alerts|all}/changes"), t("howto.feed.changes")],
            [code("/v1/vulns/{id}.json"), t("howto.feed.vuln")],
            [
              <a key="d" className="underline underline-offset-4" href={api("/v1/today/flow.json")}>
                {code("/v1/today/flow.json")}
              </a>,
              t("howto.feed.flow"),
            ],
          ]}
        />
        <p>{rt("howto.feed.osv", { code: () => code("database_specific") })}</p>
      </Section>

      <Section id="firma" eyebrow={t("howto.sign.eyebrow")} title={t("howto.sign.title")}>
        <p>{t("howto.sign.lead")}</p>
        <Table
          caption={t("howto.sign.caption")}
          head={["", ""]}
          rows={[
            [t("howto.sign.format"), t("howto.sign.format.v")],
            [t("howto.sign.alg"), "ES256 (ECDSA P-256)"],
            [t("howto.sign.where"), rt("howto.sign.where.v", { code: () => code(".jws") })],
            [
              t("howto.sign.key"),
              <a key="k" className="underline underline-offset-4" href={api("/.well-known/vuln-sentinel/keys.json")}>
                {code("/.well-known/vuln-sentinel/keys.json")}
              </a>,
            ],
            [t("howto.sign.who"), t("howto.sign.who.v")],
          ]}
        />
        <p>{t("howto.sign.notEnough")}</p>
        <p>{rt("howto.sign.script", { script: () => code("examples/verify/verify.py"), dir: () => code("examples/verify/") })}</p>
      </Section>

      <p className="mt-10 text-sm">
        <Link className="underline underline-offset-4" to={paths().today}>
          {t("howto.today")}
        </Link>
      </p>
    </article>
  );
}
