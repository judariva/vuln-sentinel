import { Fragment, useEffect, type ReactNode } from "react";
import { Link, useLocation } from "react-router";
import reference from "virtual:api-reference";
import { config } from "@/config";
import { getLang, t, tk } from "@/i18n";
import "@/i18n/reference";
import type { Document, Route, Text } from "@/lib/apiReference";

/**
 * Referencia de la API (VS-DOCREF-1). Todo lo que describe la API sale de `virtual:api-reference`,
 * generado en el build desde `schema/openapi.yaml` y `schema/*.json`; aquí solo hay rótulos y la
 * política de cambios. Si falta el inglés de un texto, sale en español marcado con `lang="es"`.
 */

const mono = "font-mono text-[0.9em]";
const link = "underline underline-offset-4";

/** `código` y **negrita** del markdown de las descripciones. */
function inline(s: string): ReactNode[] {
  return s.split(/(`[^`]+`|\*\*[^*]+\*\*)/).map((part, i) => {
    if (part.startsWith("`")) {
      return (
        <code key={i} className={`${mono} break-words`}>
          {part.slice(1, -1)}
        </code>
      );
    }
    if (part.startsWith("**")) return <strong key={i}>{inline(part.slice(2, -2))}</strong>;
    return <Fragment key={i}>{part}</Fragment>;
  });
}

function pick(text: Text): { s: string; lang?: "es" } {
  if (getLang() === "es") return { s: text.es };
  return text.en === null ? { s: text.es, lang: "es" } : { s: text.en };
}

function Prose({ text }: { text: Text | null }) {
  if (!text) return null;
  const { s, lang } = pick(text);
  return <span lang={lang}>{inline(s.replace(/\n/g, " "))}</span>;
}

/** Párrafos, listas y títulos `##` de la descripción general. */
function Markdown({ text }: { text: Text }) {
  const { s, lang } = pick(text);
  return (
    <div lang={lang} className="grid grid-cols-1 gap-3 break-words">
      {s.split(/\n{2,}/).map((block, i) => {
        if (block.startsWith("## ")) {
          return (
            <h3 key={i} className="mt-2 text-base font-semibold tracking-tight">
              {block.slice(3)}
            </h3>
          );
        }
        if (block.startsWith("- ")) {
          return (
            <ul key={i} className="grid list-disc gap-1 pl-5">
              {block
                .slice(2)
                .split("\n- ")
                .map((item, j) => (
                  <li key={j}>{inline(item.replace(/\n\s*/g, " "))}</li>
                ))}
            </ul>
          );
        }
        return <p key={i}>{inline(block.replace(/\n/g, " "))}</p>;
      })}
    </div>
  );
}

/** Tabla con su cabecera; la primera celda de cada fila la encabeza. Se desplaza sola en móvil. */
function Table({ caption, head, rows, rowProps }: { caption: string; head: string[]; rows: ReactNode[][]; rowProps?: (i: number) => Record<string, string> }) {
  return (
    <div className="max-w-full overflow-x-auto" tabIndex={0} role="region" aria-label={t("reference.table.scroll", { caption })}>
      <table className="w-full min-w-[560px] text-left text-sm">
        <caption className="sr-only">{caption}</caption>
        <thead>
          <tr>
            {head.map((h) => (
              <th key={h} scope="col" className="py-2 pr-4 font-medium text-muted-foreground">
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((r, i) => (
            <tr key={i} className="border-t align-top" {...rowProps?.(i)}>
              {r.map((c, j) =>
                j === 0 ? (
                  <th key={j} scope="row" className="py-2 pr-4 font-normal">
                    {c}
                  </th>
                ) : (
                  <td key={j} className="py-2 pr-4">
                    {c}
                  </td>
                ),
              )}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

const code = (s: string) => <code className={`${mono} break-words`}>{s}</code>;
const yesNo = (b: boolean) => t(b ? "reference.yes" : "reference.no");
const docName = (key: string) => tk(`reference.doc.${key}`);

function RouteSection({ route }: { route: Route }) {
  const { example } = route;
  // Un ejemplo con claves o con una firma lleva un `kid`.
  const signed = example?.contentType === "application/jose" || route.id === "getKeys";
  return (
    <section id={route.id} className="grid scroll-mt-6 grid-cols-1 gap-3 border-t pt-6" aria-labelledby={`h-${route.id}`} data-route={route.path}>
      <h3 id={`h-${route.id}`} className="text-base font-semibold tracking-tight break-all">
        <span className={mono}>
          {route.method} {route.path}
        </span>
      </h3>
      <p className="font-medium">
        <Prose text={route.summary} />
      </p>
      {route.description ? (
        <p>
          <Prose text={route.description} />
        </p>
      ) : null}
      <h4 className="text-sm font-semibold">{t("reference.params")}</h4>
      {route.params.length === 0 ? (
        <p className="text-sm">{t("reference.params.none")}</p>
      ) : (
        <Table
          caption={t("reference.params.caption", { path: route.path })}
          head={[t("reference.col.name"), t("reference.col.in"), t("reference.col.type"), t("reference.col.required"), t("reference.col.desc")]}
          rows={route.params.map((p) => [code(p.name), tk(`reference.in.${p.in}`), code(p.type), yesNo(p.required), <div key="d" className="min-w-64"><Prose text={p.desc} /></div>])}
        />
      )}
      <h4 className="text-sm font-semibold">{t("reference.responses")}</h4>
      <Table
        caption={t("reference.responses.caption", { path: route.path })}
        head={[t("reference.col.code"), t("reference.col.desc"), t("reference.col.content"), t("reference.col.headers")]}
        rowProps={(i) => ({ "data-code": route.responses[i].code })}
        rows={route.responses.map((r) => [
          code(r.code),
          <Prose key="d" text={r.desc} />,
          r.contentType ? (
            <div key="c" className="grid gap-1">
              {code(r.contentType)}
              {r.document ? (
                <Link className={link} to={`#doc-${r.document}`}>
                  {t("reference.fields", { name: docName(r.document) })}
                </Link>
              ) : null}
              {r.olderSchema ? <span>{t(r.document === "changes" ? "reference.older" : "reference.older.signed", { schema: r.olderSchema })}</span> : null}
            </div>
          ) : (
            "—"
          ),
          r.headers.length ? (
            <ul key="h" className="grid min-w-72 gap-1">
              {r.headers.map((h) => (
                <li key={h.name} data-header={h.name} data-value={h.value ?? undefined} data-required={String(h.required)}>
                  {code(h.value ? `${h.name}: ${h.value}` : h.name)}
                  {/* Una cabecera opcional lleva su condición en la descripción: se ve siempre. */}
                  {h.value && h.required ? null : (
                    <>
                      {" · "}
                      <Prose text={h.desc} />
                    </>
                  )}
                </li>
              ))}
            </ul>
          ) : (
            "—"
          ),
        ])}
      />
      {example ? (
        <details>
          <summary className="cursor-pointer text-sm font-semibold">{t("reference.example")}</summary>
          <div className="mt-2 grid grid-cols-1 gap-2 text-sm break-words">
            <p>
              {t("reference.example.note")} {signed && reference.exampleKidIsThumbprint === false ? `${t("reference.example.kid")} ` : null}
              {example.truncated ? t("reference.example.trimmed") : null}
            </p>
            <p>{code(`GET ${example.request}`)}</p>
            <pre className="max-h-96 max-w-full overflow-auto rounded-md border p-3 text-xs" tabIndex={0} role="region" aria-label={`${t("reference.example")}: ${route.path}`}>
              <code>{typeof example.body === "string" ? example.body : JSON.stringify(example.body, null, 2)}</code>
            </pre>
          </div>
        </details>
      ) : null}
    </section>
  );
}

function DocumentSection({ doc }: { doc: Document }) {
  const name = docName(doc.key);
  return (
    <section id={`doc-${doc.key}`} className="grid scroll-mt-6 grid-cols-1 gap-2 border-t pt-6" aria-labelledby={`h-doc-${doc.key}`}>
      <h3 id={`h-doc-${doc.key}`} className="text-base font-semibold tracking-tight">
        {name}
      </h3>
      <p className="text-sm text-muted-foreground">
        {t("reference.documents.source", { file: `schema/${doc.file}` })}
        {doc.version ? ` · ${t("reference.documents.version", { version: doc.version })}` : null}
      </p>
      <details>
        <summary className="cursor-pointer text-sm font-semibold">{t("reference.documents.show", { n: doc.fields.length })}</summary>
        <div className="mt-2">
          <Table
            caption={t("reference.fields", { name })}
            head={[t("reference.col.name"), t("reference.col.type"), t("reference.col.always"), t("reference.col.desc")]}
            rows={doc.fields.map((f) => [code(f.path), code(f.type), yesNo(f.required), <div key="d" className="min-w-64"><Prose text={f.desc} /></div>])}
          />
        </div>
      </details>
    </section>
  );
}

export function ReferencePage() {
  const { hash } = useLocation();
  // Ir al ancla y abrir su tabla de campos, si la tiene (React Router no lo hace).
  useEffect(() => {
    if (!hash) return;
    const target = document.getElementById(hash.slice(1));
    const details = target?.id.startsWith("doc-") ? target.querySelector("details") : null;
    if (details) details.open = true;
    target?.scrollIntoView?.();
  }, [hash]);
  const toc = [
    ["reglas", t("reference.common")],
    ["cambios", t("reference.changes")],
    ["rutas", t("reference.routes")],
    ["documentos", t("reference.documents")],
  ];
  return (
    <article aria-labelledby="ref-title" className="pb-8" data-testid="reference">
      <header className="grid grid-cols-1 gap-3.5 pt-2">
        <p className="vs-eyebrow">{t("reference.eyebrow")}</p>
        <h1 id="ref-title" className="vs-h1">
          {t("reference.title")}
        </h1>
        <p className="vs-lead max-w-[72ch]">{t("reference.lead", { version: reference.version })}</p>
        <p className="text-sm">
          <a className={link} href={`${config.apiBaseUrl}/schema/openapi.yaml`}>
            {t("reference.openapi")}
          </a>
        </p>
        <nav aria-label={t("reference.toc")}>
          <ul className="flex flex-wrap gap-x-5 gap-y-1 text-sm">
            {toc.map(([id, label]) => (
              <li key={id}>
                <Link className={link} to={`#${id}`}>
                  {label}
                </Link>
              </li>
            ))}
          </ul>
        </nav>
      </header>

      <section id="reglas" className="vs-section grid max-w-[80ch] scroll-mt-6 grid-cols-1 gap-4" aria-labelledby="h-reglas">
        <h2 id="h-reglas" className="vs-h2">
          {t("reference.common")}
        </h2>
        <Markdown text={reference.info} />
      </section>

      <section id="cambios" className="vs-section grid max-w-[80ch] scroll-mt-6 grid-cols-1 gap-3" aria-labelledby="h-cambios">
        <h2 id="h-cambios" className="vs-h2">
          {t("reference.changes")}
        </h2>
        <p>{t("reference.changes.lead")}</p>
        <ul className="grid list-disc gap-1 pl-5">
          <li>{t("reference.changes.accept")}</li>
          <li>{t("reference.changes.ignore")}</li>
          <li>{t("reference.changes.strict")}</li>
          <li>{t("reference.changes.old")}</li>
        </ul>
      </section>

      <section id="rutas" className="vs-section grid scroll-mt-6 grid-cols-1 gap-6" aria-labelledby="h-rutas">
        <h2 id="h-rutas" className="vs-h2">
          {t("reference.routes")}
        </h2>
        <Table
          caption={t("reference.routes.caption")}
          head={[t("reference.col.path"), t("reference.col.method"), t("reference.col.summary")]}
          rows={reference.routes.map((r) => [
            <Link key="p" className={link} to={`#${r.id}`}>
              {code(r.path)}
            </Link>,
            code(r.method),
            <Prose key="s" text={r.summary} />,
          ])}
        />
        {reference.routes.map((r) => (
          <RouteSection key={r.id} route={r} />
        ))}
      </section>

      <section id="documentos" className="vs-section grid scroll-mt-6 grid-cols-1 gap-6" aria-labelledby="h-documentos">
        <h2 id="h-documentos" className="vs-h2">
          {t("reference.documents")}
        </h2>
        <p className="max-w-[72ch]">{t("reference.documents.lead")}</p>
        {reference.documents.map((d) => (
          <DocumentSection key={d.key} doc={d} />
        ))}
      </section>
    </article>
  );
}
