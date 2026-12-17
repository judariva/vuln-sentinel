import { useEffect } from "react";
import { Link, useLocation } from "react-router";
import { t } from "@/i18n";
import "@/i18n/howto";
import { paths } from "@/routes";

export function GuidesPage() {
  const { hash } = useLocation();
  useEffect(() => { document.getElementById(hash.slice(1))?.scrollIntoView(); }, [hash]);
  return <article className="max-w-[72ch] space-y-6 pb-8">
    <Link to={paths().docs} className="underline">{t("nav.docs")}</Link>
    <h1 className="vs-h1">{t("docs.guides")}</h1>
    <section id="usar-el-feed" aria-labelledby="read-feed" className="space-y-3">
      <h2 id="read-feed" className="vs-h2">{t("docs.now.feed")}</h2>
      <h3 className="font-semibold">{t("guide.sync")}</h3>
      <p>{t("howto.feed.changes")}</p><p>{t("guide.cursor")}</p>
      <h3 className="font-semibold">{t("guide.inventory")}</h3>
      <p>{t("guide.inventory.body", { id: "{id}" })}</p>
    </section>
    <section id="firma" aria-labelledby="check-signature" className="space-y-3">
      <h2 id="check-signature" className="vs-h2">{t("docs.now.sign")}</h2>
      <p>{t("guide.signature")}</p>
      {(["pin", "age", "rollback"] as const).map(task => <div key={task}>
        <h3 className="font-semibold">{t(`guide.${task}`)}</h3>
        <p>{t(`guide.${task}.body`)}</p>
      </div>)}
    </section>
    <Link to={paths().reference} className="underline">{t("docs.now.reference")}</Link>
  </article>;
}
