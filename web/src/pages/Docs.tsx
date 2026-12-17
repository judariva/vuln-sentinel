import { Link } from "react-router";
import { PagePurpose } from "@/components/PagePurpose";
import { config } from "@/config";
import { t } from "@/i18n";
import { paths } from "@/routes";

const steps = [
  ["docs.fetch", 'base=${VS_LOCAL_URL:-http://127.0.0.1:8790}\ndir=$(mktemp -d)\nurl="$base/v1/feed/alerts/latest.json"\ncurl -fsS -w "%{http_code}\\n" -o "$dir/latest.json" "$url"'],
  ["docs.proof", 'curl -fsS -o "$dir/latest.json.jws" "$url.jws" &&\ncurl -fsS -o "$dir/keys.json" "$base/.well-known/vuln-sentinel/keys.json"'],
  ["docs.verify", '.venv/bin/python examples/verify/verify.py "$dir/latest.json" "$dir/latest.json.jws" "$dir/keys.json"'],
] as const;

export function DocsPage() {
  const P = paths();
  const link = "underline underline-offset-4";
  return (
    <article aria-labelledby="docs-titulo" className="space-y-6 pb-8" data-testid="docs">
      <header className="space-y-2">
        <h1 id="docs-titulo" className="vs-h1">
          {t("nav.docs")}
        </h1>
        <PagePurpose k="purpose.docs" />
        <p className="vs-lead max-w-[62ch]">{t("docs.lead")}</p>
      </header>
      <section className="space-y-3" aria-labelledby="start">
        <h2 id="start" className="vs-h2">{t("docs.start")}</h2>
        <p>{t("docs.setup")}</p>
        <pre className="overflow-x-auto" tabIndex={0} role="region" aria-label={t("docs.setup.cmd")}><code>.venv/bin/python -m tests.portal_fixture --port 8790 --flow</code></pre>
        <p>{t("docs.steps")}</p>
        <ol className="list-decimal space-y-4 pl-6">
          {steps.map(([label, command]) => <li key={label}>
            <p>{t(label)}</p>
            <pre className="overflow-x-auto rounded-lg border p-3 text-sm" tabIndex={0} role="region" aria-label={t(label)}><code>{command}</code></pre>
          </li>)}
        </ol>
      </section>
      <p role="note" className="max-w-[62ch] rounded-lg border border-dashed px-3 py-2 text-sm" data-testid="docs-status">
        {t("docs.status")}
      </p>
      <section aria-labelledby="docs-ya" className="space-y-2">
        <h2 id="docs-ya" className="text-xl font-semibold tracking-tight">
          {t("docs.now.title")}
        </h2>
        <ul className="grid gap-1.5 text-sm">
          <li>
            <Link className={link} to={P.reference}>
              {t("docs.now.reference")}
            </Link>
          </li>
          <li>
            <Link className={link} to={`${P.guides}#usar-el-feed`}>
              {t("docs.now.feed")}
            </Link>
          </li>
          <li>
            <Link className={link} to={`${P.guides}#firma`}>
              {t("docs.now.sign")}
            </Link>
          </li>
          <li>
            <a className={link} href={`${config.apiBaseUrl}/.well-known/vuln-sentinel/keys.json`}>
              {t("foot.keys")}
            </a>
          </li>
          {config.repoUrl ? (
            <li>
              <a className={link} href={config.repoUrl}>
                {t("foot.code")}
              </a>
            </li>
          ) : null}
        </ul>
      </section>
    </article>
  );
}
