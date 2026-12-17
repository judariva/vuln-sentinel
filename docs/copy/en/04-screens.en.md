# Screen copy catalog (en)

English values for the keys in [04-catalogo-pantallas.md](../04-catalogo-pantallas.md), including
the phase 2 additions. Context and max length are in the Spanish source; every English value fits
that limit. Terms: [glossary](../glosario.md).
Formats: numbers `1,234`; dates `2026-11-29`; times in UTC, 24 h.

## Common

| Key | en |
|---|---|
| `nav.skip` | Skip to content |
| `nav.home` | Home |
| `nav.today` | Today |
| `nav.live` | Live |
| `nav.trends` | Trends |
| `nav.admin` | Admin |
| `nav.restricted` | (restricted access) |
| `nav.theme.light` | Switch to light theme |
| `nav.theme.dark` | Switch to dark theme |
| `nav.group.product` | Product |
| `nav.group.panel` | Executive dashboard |
| `nav.group.tech` | For technical teams |
| `nav.docs` | Documentation |
| `nav.menu` | Menu |
| `foot.more` | More |
| `purpose.home` | What is it and what does it solve for me? |
| `purpose.howto` | What criteria does it use, and what does it not do? |
| `purpose.live` | What is it doing right now, and with what controls? |
| `purpose.transparency` | Does the monitor work, what does it miss and what does it cost? |
| `purpose.today` | What needs attention today? |
| `purpose.alerts` | Which alerts are current? Search for one. |
| `purpose.detail` | What is this CVE, what should I do and by when? |
| `purpose.trends` | How is it evolving and where is it concentrated? |
| `purpose.docs` | How do I connect to the feed, consume it and check its signature? |
| `docs.lead` | For anyone wiring the feed into a scanner, a SIEM, a ticketing tool or a script. |
| `docs.status` | There is no RSS feed, MCP server or integration kit. |
| `docs.now.title` | Available now |
| `docs.now.reference` | API reference |
| `docs.now.feed` | How to read the feed |
| `docs.now.sign` | How to check the signature |
| `sources.example` | With example data, source status is not queried. |
| `sources.example.link` | View their real status |
| `level.A.name` | A · Exploited |
| `level.B.name` | B · Public exploit |
| `level.C.name` | C · Takeover, no known exploit |
| `level.A.chart` | A · Exploited |
| `level.B.chart` | B · Public exploit |
| `level.C.chart` | C · Takeover |
| `level.none.name` | No alert |
| `level.A.action` | Act today |
| `level.B.action` | Act this week |
| `level.C.action` | Plan the update |
| `level.A.short` | Used in real attacks. |
| `level.B.short` | A public exploit is available. |
| `level.C.short` | No known public exploit, but it would give control. |
| `level.changes` | {n} level changes |
| `discard.title` | Why no alert |
| `discard.alerted` | Alerted |
| `discard.rejected` | Rejected |
| `discard.not_eligible_baseline` | Baseline |
| `discard.not_eligible_old` | Old, nothing new |
| `discard.no_product` | No product |
| `discard.not_exposed` | Not internet-facing |
| `discard.no_impact` | Insufficient impact |
| `discard.no_exploit_evidence` | No exploit |
| `discard.other` | Other |
| `device.firewall_vpn` | Firewall & VPN |
| `device.router` | Router |
| `device.server` | Server |
| `device.database` | Database |
| `device.endpoint` | Endpoint |
| `device.mobile` | Mobile |
| `device.cloud` | Cloud |
| `device.unknown` | Unclassified |
| `source.ok` | Up |
| `source.partial` | Partial |
| `source.unknown` | No data |
| `source.unknown.short` | No data |
| `data.example.badge` | Example data |
| `data.example.on` | View with example data |
| `data.example.off` | Back to real data |
| `data.example.shape` | Example data shaped like {document}. |
| `data.simulated.badge` | Simulated |
| `data.simulated.until` | Simulated until the API publishes this series. |
| `data.minimum` | The feed had more pages: this is a minimum. |
| `data.planned` | Planned items appear in dashed gray. |

## States and errors

| Key | en |
|---|---|
| `state.loading` | Loading… |
| `state.loading.scene` | Loading the scene… |
| `state.retry` | Retry |
| `state.reload` | Reload the page |
| `state.unknownAlerts` | Meanwhile, we don't know whether there are alerts: that doesn't mean there are none. |
| `error.network.title` | Can't reach the API |
| `error.network.body` | The portal got no response. Check your connection and try again in a few minutes. |
| `error.session.title` | Your session has expired |
| `error.session.body` | Reload the page to sign in again. |
| `error.server.title` | The API is failing |
| `error.server.body` | Internal API error. It usually clears up on its own: try again in a few minutes. |
| `error.notFound.body` | The API doesn't have that document. If you followed a link, check it. |
| `error.shape.title` | The API returned data the portal can't read |
| `error.shape.body` | We don't show partial data. Reload the page: there may be a new portal version. |
| `error.rejected.title` | The API rejected the request |
| `error.rejected.body` | Try again. If it keeps happening, reload the page. |
| `error.render.title` | This screen couldn't be displayed |
| `error.render.body` | Reload the page. If it keeps happening, come back later. |
| `error.version.title` | A new portal version is available |
| `error.version.body` | Reload the page to use it. |
| `error.flow404` | The API hasn't published today's document yet. |
| `error.flow` | Couldn't read today's document: anything depending on it shows as "no data", never as a quiet day. |
| `error.sources` | Couldn't read source status: we don't know whether there's anything new. |
| `error.feedAll` | Couldn't read the full feed: we don't know how the day is going. |
| `error.feedAlerts` | Couldn't read the alerts feed: we don't know what needs action today. |
| `error.levels` | Couldn't read today's levels. |
| `access.title` | Restricted access |
| `access.body` | In production this only opens for an authorized identity. What you see is example data. |
| `notFound.title` | Page not found |
| `notFound.back` | Back to Today |

## Today

| Key | en |
|---|---|
| `today.title` | Today |
| `today.blocks.title` | CVEs by device type |
| `today.age.title` | Days since publication |
| `chart.showData` | Show data |

## Live

| Key | en |
|---|---|
| `live.title` | Live |
| `live.lead` | CVEs pass through sources, rules and signing. Check each control’s status and the alerts needing attention. |
| `live.scene.title` | Today's pipeline, control by control |
| `live.scene.desc` | Sources, rules, AI agent (not active yet), signature, feed and external watchdog |
| `live.scene.rules` | Rules A · B · C |
| `live.scene.rules.sub` | no AI |
| `live.scene.feed.sub` | pulled by clients |
| `live.scene.untrusted` | External, untrusted content |
| `live.hint` | Select a control to see its status and test. |
| `live.tour` | Tour ({n} steps) |
| `live.tour.1` | CVEs come from public sources. If one doesn't respond, it shows "no data" and is never read as a quiet day. |
| `live.tour.2` | Fixed, public rules decide the level. No AI. |
| `live.tour.3` | The AI agent is not active yet. Once it is, it will investigate B and C candidates, read code without running it, and a verifier will check each citation. |
| `live.tour.4` | Everything published is signed with a key the API doesn't hold. Anyone can verify it. |
| `live.station.order` | How what the AI agent says will be checked, in order |
| `live.station.fixed` | (fixed control, no state) |
| `live.agent.title` | The AI agent |
| `live.agent.today` | Investigations today |
| `live.agent.cost` | Cost today |
| `live.agent.blocked` | Blocked downgrades |
| `live.agent.reads` | Example: read {r}, {a} and {c} (read, never executed). |
| `live.log.title` | Control log |
| `live.log.caption` | Time · control · what it did |
| `live.log.empty` | No events yet in this window. |
| `live.log.noFlow` | Without today's document there's no control log: we only publish facts backed by data. |
| `live.funnel.title` | Today's funnel |
| `live.funnel.caption.flow` | Count per stage and alerts per level, from today's document. |
| `live.funnel.caption.feed` | CVEs with changes today in the full feed, and their level. Middle stages aren't available this way. |
| `live.funnel.caption.demo` | Today's data couldn't be read. Example data is shown. |
| `live.funnel.note` | Every CVE goes into the feed; only A, B and C alert. |
| `live.beat.title` | Source heartbeat |
| `live.beat.caption` | Every read of every source, with its time and what it returned, and gaps with no response. |
| `live.beat.caption.sim` | Each source's status and its gaps. Read times and volumes are simulated. |
| `live.beat.noFlow` | Without today's document there's no per-source count: only its status. |
| `live.pulse.title` | 24-hour pulse |
| `live.pulse.caption` | CVEs first seen in each hour today (UTC) and, of those, the ones that ended as alerts. |
| `live.pulse.axis` | Hour (UTC) |
| `live.notice.noFlow` | The API doesn't publish today's document yet. This shows only what's real today: source status, alerts new or changed today and their fixed version, if there is one. The AI agent is not active yet: agent, citations and signature show as "planned". |

## Trends

| Key | en |
|---|---|
| `trends.title` | Trends |
| `trends.lead` | How alerting evaluations evolve: by day, month, vendor and device type. |
| `trends.days.title` | Alerting evaluations per day and level, last 30 days |
| `trends.days.caption` | Alerting evaluations per level each day; a CVE can count on several days. Days with no data are marked at the base. |
| `trends.days.demo` | The API has no day with alerting evaluations yet: this is example data. |
| `trends.year.title` | Alerting evaluations per day, last 12 months |
| `trends.year.caption` | Alerting evaluations per day over the last 12 months, and days with an A. Dashed: no data. |
| `trends.year.demo` | No day with data yet: this year is example data. |
| `trends.vendors.title` | Weekly vendor rank by alerting evaluations, last 8 weeks |
| `trends.vendors.caption` | Alerting evaluations per vendor and week. The 6 with the most are shown; the rest, and those with no vendor, are counted apart. |
| `trends.devices.title` | Alerting evaluations by device type, last 30 days and the previous 30 |
| `trends.devices.caption` | Last 30 days vs. the previous 30. Reviewed CVEs by type are simulated. |
| `trends.devices.simNote` | Reviewed CVEs by device type are simulated: the API doesn't have any day of that series yet (ingested.by_device_type). |
| `trends.flow.title` | From sources to levels |
| `trends.flow.caption` | Check each CVE's source, level and reason for no alert. |
| `trends.flow.reasons` | Discard reason for each, from today's document. |
| `trends.flow.old` | This document doesn't include discard reasons: only whether it passes cleaning and its level. |
| `trends.flow.demo` | The API doesn't publish today's document yet: this flow is example data. |
| `trends.flow.paths` | CVEs by path |
| `trends.flow.cut` | (truncated: this is a minimum) |

## Alert record

| Key | en |
|---|---|
| `alert.back` | ← Today |
| `alert.withdrawn` | Rejected |
| `alert.disputed` | Disputed by CNA |
| `alert.summary` | Impact: {impact} · Published {date} |
| `alert.do.title` | What to do |
| `alert.do.update` | Update {product} to {version} or later. {timeframe}. |
| `alert.do.noFix` | No fixed version published yet. Follow the vendor advisory. |
| `alert.do.kevDue` | KEV due date: {date} (CISA, US federal civilian agencies). |
| `alert.reasons.title` | Why it has this level |
| `alert.products.title` | Products and ranges |
| `alert.products.caption` | Affected products and version ranges |
| `alert.products.col.product` / `.eco` / `.ranges` / `.origin` | Product · Ecosystem / CPE · Affected versions · Range source |
| `alert.products.empty` | No products yet. |
| `alert.signals.title` | Evidence |
| `alert.signals.kev` / `.ssvc` / `.epss` / `.exploits` | CISA KEV · SSVC · EPSS · Exploits |
| `alert.signals.fix` | Fixed version |
| `alert.signals.none` | None known |
| `alert.timeline.title` | Timeline |
| `alert.timeline.caption` | Two timestamps per fact: when the source published it and when we saw it. |
| `alert.timeline.col.fact` / `.published` / `.observed` | Fact · Published by source · Seen by vuln-sentinel |
| `alert.sources.title` | Sources |
| `alert.ai.title` | AI case file |
| `alert.ai.done` | The agent reviewed this alert. Every citation is verified and AI never lowers the level. |
| `alert.ai.none` | No case file: the level is the one set by the rules. |

## Sources and Metrics

| Key | en |
|---|---|
| `sources.title` | Sources |
| `sources.table.title` | Status and last read |
| `metrics.funnel.caption` | Evaluations in the period, summed day by day (a CVE can count on several days): first seen (without the baseline); eligible (recent, or with a new signal that raises the level); candidates (eligible, with an internet-facing product and an impact that counts); and alerting evaluations (A, B or C). |
| `metrics.perDay.caption` | Evaluations ending in A, B or C each day. A CVE can count on several days. |
| `metrics.detection.caption` | From when the source publishes the fact to the alert. Median (half of the cases take less) and p95 (95 % take less), in minutes, on {day} (UTC). The last column counts the alerting evaluations of that level that day: it is not the sample size of p50 and p95, which the API does not publish yet. |
| `metrics.kevLead.caption` | Hours between the first B or C alert and its entry into CISA KEV, by when we saw it (positive = earlier). ±15 min precision, that of the polling. |
| `metrics.kevLead.empty` | No cases yet: no B or C alert has later entered KEV in this period. |

## Phase 2 · Alerts, filters and checks

Counts use `{n}` and `{total}`. Format numbers and choose `.one` or `.other` for the locale. “No data” means a read failed; it does not mean zero.

### Alerts

| Key | en |
|---|---|
| `nav.alerts` | Alerts |
| `alerts.title` | Alerts |
| `alerts.lead` | Current alerts, from A to C. Search for a CVE or filter by level, device type and vendor. |
| `alerts.search.label` | Search by CVE |
| `alerts.search.button` | Search |
| `alerts.filter.level` | Level |
| `alerts.filter.type` | Device type |
| `alerts.filter.vendor` | Vendor |
| `alerts.filter.all` | All |
| `alerts.col.alert` | Alert |
| `alerts.col.level` | Level |
| `alerts.col.type` | Device type |
| `alerts.col.product` | Vendor and product |
| `alerts.col.cvss` | CVSS |
| `alerts.col.kevDue` | KEV due date |
| `alerts.col.first` | First alert (UTC) |
| `alerts.col.last` | Last change (UTC) |
| `alerts.count.one` | {n} current alert. |
| `alerts.count.other` | {n} current alerts. |
| `alerts.count.filtered` | Matches with these filters: {n} of {total}. |
| `alerts.clear` | Clear filters |
| `alerts.empty` | No current alerts. |
| `alerts.empty.filtered` | No alerts match these filters. |
| `alerts.withdrawn` | Rejected on {fecha} |
| `alerts.kev.none` | No date |
| `alerts.kev.note` | The KEV due date applies only to US federal civilian agencies. It is a reference for everyone else. |
| `alerts.cvss.note` | The CVSS score is shown, but it does not set the level. |
| `alerts.filter.ignored` | The {x} filter in the URL could not be read. It has not been applied. |
| `alerts.legacy` | This 1.0.0 alerts feed lacks some data for this table. |
| `notFound.search` | Search for {CVE} in Alerts |
| `alert.notFound.search` | Search for {CVE} in Alerts |
| `alert.device.link.type` | View all alerts for this device type |
| `alert.device.link.vendor` | View all alerts for this vendor |

### Today · filters and blocks

| Key | en |
|---|---|
| `today.filter.level` | Level: |
| `today.filter.type` | Device type: <b>{type}</b>. |
| `today.filter.clearType` | Clear device type filter |
| `today.filter.count` | Alerts listed with these filters: {n} of {total}. |
| `today.filter.empty` | None match these filters. |
| `card.type.link` | View alerts new or changed today for this device type |
| `blocks.hint.filter` | Select a device type to see details and filter the alerts. |
| `blocks.hint.open` | Select a block with an alert to open its page. |

### Today · changes since yesterday

| Key | en |
|---|---|
| `today.changes.sinceYesterday.title` | Changes in the last 24 hours |
| `today.changes.sinceYesterday.lead` | From {from} to {to}, according to the alerts feed. |
| `today.changes.sinceYesterday.new` | New |
| `today.changes.sinceYesterday.raised` | Level raised |
| `today.changes.sinceYesterday.kev` | Added to KEV |
| `today.changes.sinceYesterday.count.one` | <mono>{n}</mono> case |
| `today.changes.sinceYesterday.count.other` | <mono>{n}</mono> cases |
| `today.changes.sinceYesterday.empty` | No changes in the last 24 hours. |
| `today.changes.sinceYesterday.error` | Could not read the changes from the last 24 hours. That does not mean there are none. |
| `today.changes.sinceYesterday.kevUnknown.one` | Could not read {n} alert page: we do not know whether it was added to KEV. |
| `today.changes.sinceYesterday.kevUnknown.other` | Could not read {n} alert pages: we do not know whether they were added to KEV. |
| `today.changes.sinceYesterday.source` | Source: /v1/feed/alerts/changes?since= and, for KEV, each CVE's signed alert page. A new alert that is also raised counts as new. |

### Sources

| Key | en |
|---|---|
| `header.sources` | Sources {n}/{total} |
| `header.sources.label` | {n} of {total} sources have data |
| `header.sources.link` | View source status |
| `sources.lead` | Each source's status and last read time. A source that does not respond shows “No data”. |
| `sources.summary.complete` | All sources have data. |
| `sources.summary.partial` | Some sources have partial data. |
| `sources.summary.noData` | Some sources have no data. We cannot confirm what depends on them. |
| `sources.col.source` | Source |
| `sources.col.state` | Status |
| `sources.col.since` | Since (UTC) |
| `sources.col.lastOk` | Last successful read (UTC) |
| `sources.col.runs` | Reads today |
| `sources.failingSince` | No data since {date} |

### Trends, Transparency and signature

| Key | en |
|---|---|
| `trends.period.title` | Period at a glance |
| `trends.flowMoved` | Today's flow from sources to levels is in <link>Live</link>. |
| `transparency.title` | Transparency |
| `transparency.kevMissed.title` | In CISA KEV with no prior A or B alert |
| `transparency.kevMissed.desc` | CISA KEV additions in the period, for products with a category, that had no A or B alert from us before. They are compared with when we saw them, not with CISA's date, so this includes ingestion delay (one polling cycle at most). The initial load does not count. |
| `transparency.kevConsistency.title` | Agreement between level A and KEV |
| `transparency.pending` | No data: the API doesn't publish this metric for the period yet. |
| `transparency.daysWithCases` | Days with at least one case: {n}. The API publishes each day's median, without that day's number of cases yet. |
| `transparency.cost.title` | Cost of the month |
| `transparency.signature.title` | Signature |
| `signature.valid` | Valid signature for {qué}. Checked in your browser against the data you see (key {kid}). |
| `signature.invalid` | The signature for {qué} is invalid for the data you see. Do not trust this copy. |
| `signature.unchecked` | Signature for {qué} not checked. We do not know whether this copy matches what was published. |

### Retired keys

These keys must not be reused. The former `today.changes.*` keys belonged to a different table; `sources.col.*` included the Threshold and Error columns, which are no longer displayed.

| Retired key | Former value |
|---|---|
| `today.changes.title` | Today's changes |
| `today.changes.caption` | From the alerts feed, newest first. |
| `today.changes.col.time` | Time (UTC) |
| `today.changes.col.alert` | Alert |
| `today.changes.col.change` | Change |
| `today.changes.col.level` | Level |
| `today.changes.empty` | No changes today. |
| `sources.col.*` | Source · Status · Last read · Last data published · Seen / new · Threshold · Error |

## Catch-up (UI-VS-P0, 2026-12-17)

Keys that had no row. Values are the ones in `web/src/i18n/`.

### Documentación, guías y referencia

| Key | en |
|---|---|
| `docs.fetch` | Download the current alerts without reformatting the file. You should see 200. |
| `docs.guides` | Guides |
| `docs.proof` | Download the fixture’s signature and public key. |
| `docs.setup` | You need the clone with its Python environment, curl and the local fixture running. To start it from the root of the clone, run this command in another terminal: |
| `docs.setup.cmd` | Command to start the local setup |
| `docs.start` | Get started: check your first download |
| `docs.steps` | From the root of the clone, copy the three blocks in order into the same terminal. |
| `docs.verify` | Check the signature. If it matches, the verifier exits with code 0. This does not check identity or freshness: follow the guides for those checks. |
| `guide.age` | Require freshness |
| `guide.age.body` | For latest.json, add --max-age 30m if your limit is half an hour. After checking the signature, the verifier rejects a date older than the limit. The dynamic changes head has no signature in the public API; verify sealed hours, but do not require freshness for hours without a publication date. |
| `guide.cursor` | Process the page before saving next. Pass it as since in your next request; keep reading while has_more is true. If the cursor expires (410), resume syncing from the snapshot indicated in the response. |
| `guide.inventory` | Match against your inventory |
| `guide.inventory.body` | Open /v1/vulns/{id}.json for each change. Match the package, ecosystem and affected ranges in the OSV record against the installed product and version. For vendor products, also check database_specific. If information is missing, do not rule out the device as unaffected. |
| `guide.pin` | Pin the key fingerprint |
| `guide.pin.body` | Get the fingerprint from docs/feed/keys.md in the repository or from the release notes, not from the server delivering the document. Add --expected-thumbprint FINGERPRINT to the tutorial verifier. During rotation you can repeat the option to accept both published keys. |
| `guide.rollback` | Detect a rollback |
| `guide.rollback.body` | Add --state state-latest.json each time you check latest.json. Keep that file between requests, one per URL. A signed date earlier than the last accepted one is rejected; the same date is valid. |
| `guide.signature` | The process that publishes latest.json signs its exact bytes with ES256. The API serves the document and its signature separately (.jws). Use the unmodified files, as in the tutorial. |
| `guide.sync` | Sync by changes |
| `reference.changes` | Changes between versions |
| `reference.changes.accept` | Accept any 1.x schema_version, not one exact version. |
| `reference.changes.ignore` | Ignore the fields you do not know. |
| `reference.changes.lead` | Within 1.x only fields are added: nothing is removed or renamed. For anyone reading the feed this means: |
| `reference.changes.old` | What is already sealed is not rewritten: an old hour may stay at 1.0.0, with its bytes and its signature. |
| `reference.changes.strict` | Do not validate with a closed schema from an earlier version: the 1.0.0 one rejects new fields. |
| `reference.col.always` | Always present |
| `reference.col.code` | Code |
| `reference.col.content` | Content |
| `reference.col.desc` | Description |
| `reference.col.headers` | Headers |
| `reference.col.in` | Where |
| `reference.col.method` | Method |
| `reference.col.name` | Name |
| `reference.col.path` | Route |
| `reference.col.required` | Required |
| `reference.col.summary` | What it gives |
| `reference.col.type` | Type |
| `reference.common` | Before you start |
| `reference.doc.alerts-latest` | Current alerts |
| `reference.doc.changes` | Change index |
| `reference.doc.cost` | Cost per month |
| `reference.doc.digest` | Daily digest |
| `reference.doc.error` | Error |
| `reference.doc.feed` | Record of a CVE |
| `reference.doc.gone` | Outside retention (410) |
| `reference.doc.jwks` | Public keys (JWKS) |
| `reference.doc.metricsdaily` | Daily metrics |
| `reference.doc.today-flow` | Day document |
| `reference.documents` | Documents and fields |
| `reference.documents.lead` | “Always present” refers to the object that holds the field: if that object is missing, so are its fields. Signals come from public sources, such as CISA KEV (the catalog of exploited vulnerabilities). |
| `reference.documents.show` | Show the {n} fields |
| `reference.documents.source` | From {file} |
| `reference.documents.version` | schema_version {version} |
| `reference.example` | Example |
| `reference.example.kid` | Their kid is a fixed name, which is not the RFC 7638 thumbprint of the key: in production, the key in use carries its thumbprint. |
| `reference.example.note` | Example data: API response from the local test setup, with made-up CVEs and with development keys and signatures, not the production ones. |
| `reference.example.trimmed` | Lists are cut to their first item. |
| `reference.eyebrow` | Documentation |
| `reference.fields` | Fields: {name} |
| `reference.in.header` | header |
| `reference.in.path` | path |
| `reference.in.query` | query |
| `reference.lead` | Routes, status codes, headers and fields of the public API, version {version} of the contract. Everything comes from the OpenAPI description and the schemas; what the schema does not describe, and the English text, is written by hand. |
| `reference.no` | No |
| `reference.older` | Hours with only entries older than 1.1.0 follow the {schema} schema. |
| `reference.openapi` | Download the OpenAPI (YAML) |
| `reference.params` | Parameters |
| `reference.params.caption` | Parameters of {path} |
| `reference.params.none` | No parameters. |
| `reference.responses` | Responses |
| `reference.responses.caption` | Responses of {path} |
| `reference.routes` | Routes |
| `reference.routes.caption` | All public routes |
| `reference.table.scroll` | {caption} (scrollable) |
| `reference.title` | API reference |
| `reference.toc` | On this page |
| `reference.yes` | Yes |

### Menú y pie

| Key | en |
|---|---|
| `foot.code` | Code |
| `foot.keys` | Signing keys |
| `nav.brand.label` | {brand}: Home |
| `nav.footer` | Footer |
| `nav.howto` | How it works |
| `nav.lang.label` | Leer esta página en español |
| `nav.lang.switch` | Español |
| `nav.main` | Main |
| `nav.reference` | API reference |
| `nav.theme.dark.short` | Dark |
| `nav.theme.light.short` | Light |
| `nav.transparency` | Transparency |

### En vivo y Fuentes

| Key | en |
|---|---|
| `live.agent.advisory.one` | {n} advisory |
| `live.agent.advisory.other` | {n} advisories |
| `live.agent.blocked.n` | {n} blocked (CTL-004). |
| `live.agent.busy` | investigating (example) |
| `live.agent.code.one` | {n} code file |
| `live.agent.code.other` | {n} code files |
| `live.agent.cost.value` | {cost} of {cap} USD |
| `live.agent.idle` | waiting |
| `live.agent.none` | No investigation running at this point in the replay. |
| `live.agent.none.queue` | {n} queued. |
| `live.agent.queue` | {n} queued |
| `live.agent.record.one` | {n} record |
| `live.agent.record.other` | {n} records |
| `live.agent.steps` | {n} of {max} steps (limit) |
| `live.agent.tools.and` |  and  |
| `live.agent.tools.label` | The AI agent is not active yet. Once it is, it will have these tools: <tools/>. It will have limits on steps and cost per day. |
| `live.bay.atLeast` | at least  |
| `live.bay.atMost` | at most  |
| `live.bay.dec` | Decisions |
| `live.bay.dec.atMost` | The day document's list is truncated: A, B and C are a maximum and may include rejected CVEs; "no alert" and the rejected ones, a minimum. |
| `live.bay.dec.chip.max.one` | at most {n} alert new or changed today |
| `live.bay.dec.chip.max.other` | at most {n} alerts new or changed today |
| `live.bay.dec.chip.min.one` | at least {n} alert new or changed today |
| `live.bay.dec.chip.min.other` | at least {n} alerts new or changed today |
| `live.bay.dec.chip.one` | {n} alert new or changed today |
| `live.bay.dec.chip.other` | {n} alerts new or changed today |
| `live.bay.dec.cut` | The full feed wasn't read completely: each level is a minimum. |
| `live.bay.dec.feedOnly` | feed only |
| `live.bay.dec.noLatest` | Without latest.json we don't know which are rejected: no split by level. |
| `live.bay.dec.withdrawn.one` | {n} rejected |
| `live.bay.dec.withdrawn.other` | {n} rejected |
| `live.bay.in` | Intake |
| `live.bay.partial` | PART |
| `live.bay.srcUnknown` | No data on source status. |
| `live.beat.caption.head` | Each source's current status and since when. Reads are simulated. |
| `live.beat.col.gaps` | Gaps with no response |
| `live.beat.col.runs` | Reads |
| `live.beat.col.source` | Source |
| `live.beat.col.state` | Status |
| `live.beat.down` | ◌ no data · no response since {at} |
| `live.beat.down.short` | ◌ no data since {at} UTC |
| `live.beat.missing` | the time and volume of each read (source_runs) |
| `live.beat.ok` | ● up to date · last read at {at} UTC |
| `live.beat.ok.none` | ● up to date |
| `live.beat.ok.short` | ● up to date · {at} UTC |
| `live.beat.simulated` | read rhythm; statuses are real |
| `live.beat.sr.gaps` | ; {n} gap(s) with no response in the period |
| `live.beat.sr.since` |  since {at} |
| `live.beat.table` | Status of each source |
| `live.clock.ago` | {h} h ago |
| `live.clock.asOf` | data as of {at} UTC · without today's document there's no path to replay |
| `live.clock.between` | between {from} and {to} UTC |
| `live.clock.level` | Level {level} |
| `live.clock.n` | {n} CVEs |
| `live.clock.none` | no time data |
| `live.clock.now` | now |
| `live.clock.replay` | ×60 replay of the last 2 h · {at} UTC |
| `live.clock.total` | day total (UTC) |
| `live.count.noData` | No data |
| `live.ev.absent` | Today's document (ADR-0029) isn't published yet. Without that data this control isn't shown as active. |
| `live.ev.allOk` | {n} of {n} sources up in the feed index. |
| `live.ev.down` | Source {name} has been “{status}” since {since} UTC. |
| `live.ev.downTail` | What it publishes will come in when it's back. |
| `live.ev.flowError` | Couldn't read today's document: everything that depends on it is unknown. |
| `live.ev.headError` | Couldn't read the feed index: source status is unknown. |
| `live.ev.headNoSources` | The feed index doesn't include source status. Without data it isn't shown as active. |
| `live.ev.lastPublish` | Last full publication at {at} UTC. |
| `live.ev.missingControls` | Today's document doesn't include the status of {ids}. Without data it isn't shown as active. |
| `live.ev.noEvidence` | A control in this station has no evidence today. Without data it isn't shown as active. |
| `live.ev.shape` | Today's document arrived with an unexpected shape: everything that depends on it is unknown. |
| `live.ev.watchPlanned` | Implemented and tested in CI, but it doesn't publish its status in any product data (ADR-0029). |
| `live.evc.agent_disabled` | The AI agent is not active yet. |
| `live.evc.blocked_downgrades` | {n} proposed level drops, rejected. |
| `live.evc.budget_stops` | {n} investigations stopped at the limit: human review. |
| `live.evc.claims_rejected` | {n} citations dropped by the verifier. |
| `live.evc.claims_verified` | {n} citations verified. |
| `live.evc.content_as_data` | {n} reads of external content treated as data. |
| `live.evc.documents_signed` | {n} signed publications today. |
| `live.evc.e5_confirmed` | {n} C-to-B raises confirmed (E5). |
| `live.evc.e5_refused` | {n} C-to-B raises refused (E5). |
| `live.evc.fetches_allowed` | {n} reads from allowed domains. |
| `live.evc.impact_inflation_blocked` | {n} impact raises blocked. |
| `live.evc.investigations` | {n} investigations today. |
| `live.evc.investigations_ok` | {n} investigations finished fine. |
| `live.evc.no_event_today` | No event today proves it. Without data it isn't drawn as active. |
| `live.evc.not_in_product` | Implemented and tested in CI, but it doesn't publish its status in any product data (ADR-0029). |
| `live.evc.source_runs_ok` | {n} successful source reads today. |
| `live.evc.source_runs_unknown` | {n} source reads with no data today. |
| `live.evc.tools_denied` | {n} calls to disallowed tools, denied. |
| `live.evc.unknown` | This control publishes a value the site can't describe yet. |
| `live.evc.urls_blocked` | {n} URLs off the list, blocked. |
| `live.flow.col.from` | From |
| `live.flow.col.to` | To |
| `live.flow.demo` | the demo's flow |
| `live.flow.error` | Couldn't read today's document: its status is unknown. |
| `live.flow.missing` | today's document (/v1/today/flow.json returns 404) |
| `live.flow.missing.short` | today's document (/v1/today/flow.json) |
| `live.flow.noDoc` | /v1/today/flow.json (no document) |
| `live.flow.partial` | the document is truncated: the threads are a minimum |
| `live.flow.summary` | {n} CVEs in the document for {day} |
| `live.flow.tip` | {n} CVEs |
| `live.flow.tip.example` | (example) |
| `live.foot.example` | Example data shaped like <code>/v1/today/flow.json</code> (ADR-0029) |
| `live.foot.ids` | Controls and IDs: <code>docs/architecture/architecture.yaml</code> |
| `live.foot.real` | Source: <code>/v1/today/flow.json</code> (ADR-0029), feed index head and signed records |
| `live.funnel.act` | need action |
| `live.funnel.atMost` | The day document's list is truncated: the stages after "CVEs in" and A, B and C are a maximum and may include rejected CVEs. |
| `live.funnel.col.data` | Data |
| `live.funnel.col.n` | CVEs |
| `live.funnel.col.stage` | Stage |
| `live.funnel.demo` | figures are the demo's |
| `live.funnel.eligible` | are eligible |
| `live.funnel.exposed` | affect something exposed |
| `live.funnel.level` | Level {level} |
| `live.funnel.leveled` | with level A, B or C |
| `live.funnel.missing` | today's count per stage |
| `live.funnel.missing.frame` | today's count per stage (/v1/today/flow.json) |
| `live.funnel.note.feed` | Levels from the full feed. Having a level isn't alerting: the baseline doesn't alert. Alerts come from the alerts feed. |
| `live.funnel.partial` | The full feed wasn't read completely: figures are a minimum. |
| `live.funnel.product` | pass cleaning and name a product |
| `live.funnel.sample` | particles are a sample; figures are today's |
| `live.funnel.simulatedStage` | (simulated) |
| `live.funnel.table` | Count per stage of today's funnel |
| `live.in.changed` | CVEs with changes today |
| `live.in.reviewed` | CVEs reviewed today |
| `live.legend.noData` | · no data means no “active” |
| `live.legend.title` | Status of each control: |
| `live.log.blockedUrls` | Example: {n} URL(s) off the list, not fetched · {id} |
| `live.log.cites` | Example: {ok}/{total} citations verified{rejected} · {id} |
| `live.log.cites.rejected` | ; {n} dropped |
| `live.log.deniedTools` | Example: {n} unknown tool(s) denied · {id} |
| `live.log.e5` | Example: E5 verified in the code: {rules}→{final} · {id} |
| `live.log.human` | Example: {max}-step limit, human review · {id} |
| `live.log.proposes` | Example: the AI agent proposes {proposed}; the rules give {rules}: final level {final} · {id} |
| `live.log.proposes.unknown` | Example: the document doesn't say which level the AI agent proposed; final level {final} · {id} |
| `live.log.published` | Signed publication: {n} new document(s) |
| `live.log.published.none` | Signed publication: no changes |
| `live.log.srcBack` | {name} is back: the backlog comes in |
| `live.log.srcDown` | {name} not responding: no data, nothing is recorded |
| `live.lv` | level {level} |
| `live.lv.none` | no alert |
| `live.noData` | no data |
| `live.panel.title` | What each control does |
| `live.pause` | Pause |
| `live.play` | Resume |
| `live.pulse.caption.feed` | CVEs with changes each hour (UTC) in the full feed and alerts from the alerts feed. |
| `live.pulse.col.alerts` | Alerts |
| `live.pulse.col.n` | CVEs |
| `live.pulse.partial` | The source wasn't read in full: figures are a minimum. |
| `live.pulse.summary` | {n} CVEs and {a} with level A, B or C on {day} (UTC). The clock shows the last 24 h, with “now” at the top; hours with no data (before 00:00 UTC) are dashed. |
| `live.pulse.table` | CVEs and alerts per hour, last 24 hours |
| `live.pulse.unplaced` | {n} CVEs of the day are not in any hour: they were seen on another day, have no time or the document is cut. |
| `live.real` | real |
| `live.refresh` | Updates every {min} minutes. |
| `live.scene.cites` | Citations |
| `live.scene.fetch` | GET only · allowed domains · CTL-004 |
| `live.scene.max` | The level never drops |
| `live.scene.sandbox.1` | Read, |
| `live.scene.sandbox.2` | never executed |
| `live.scene.stops` | Stops: {x} |
| `live.src.head` | /v1/feed/all/changes (head) |
| `live.st.agent.ctl003` | External content will come in as data; the agent will have no publishing tool. |
| `live.st.agent.does` | Not active yet. Once it is, it will only investigate B and C candidates, with read-only tools, allowed domains and GET only. Every claim will have a citation and a deterministic verifier will check it. It will have limits on steps, tokens per candidate and cost per day. The final level will be the higher of rules and AI. |
| `live.st.agent.line` | Planned: it will not lower the level and will cite its sources |
| `live.st.agent.threat` | AI could lower a level or invent a citation |
| `live.st.agent.title` | The AI agent |
| `live.st.agent.v.cites` | Citations |
| `live.st.agent.v.cites.tx` | Every claim will have a literal citation. The verifier will look for it in the source that was read: if it's missing, too short, about another CVE or the lines aren't code, the claim will be dropped. |
| `live.st.agent.v.limits` | Limits |
| `live.st.agent.v.limits.tx` | It will have limits on steps, tokens per candidate and cost per day. Above them, it will go to human review. |
| `live.st.agent.v.max` | Final level |
| `live.st.agent.v.max.tx` | The final level will be the higher of the two. If the AI agent proposes lowering it, that will be logged and the level will not change. |
| `live.st.agent.v.raise` | Bounded raise |
| `live.st.agent.v.raise.tx` | What the AI agent can raise will be cut to what the citations prove: A only with an official advisory for that CVE; E5 only from C to B with code lines from a non-suspicious repository. |
| `live.st.agent.v.sandbox` | Sandbox |
| `live.st.agent.v.sandbox.tx` | It will have only two tools: fetch_url (GET to allowed domains, no redirects) and submit_dossier. Any other will be denied without running. |
| `live.st.agent.v.schema` | Schema |
| `live.st.agent.v.schema.tx` | The case file will have to validate against its JSON Schema and be about that CVE. If not, it will be rejected entirely. |
| `live.st.sign.ctl016` | The public API only accepts GET. |
| `live.st.sign.ctl030` | Key fingerprint published outside the origin, to pin it when verifying. |
| `live.st.sign.does` | The publishing job signs each document with JWS ES256 over the exact bytes, with a key the API doesn't hold (ADR-0026). It can be verified with openssl or Python. |
| `live.st.sign.line` | ES256-signed feed |
| `live.st.sign.threat` | Someone alters the feed between the origin and you |
| `live.st.sign.title` | Feed signature |
| `live.st.src.ctl007` | The first read of each source is the baseline: 0 alerts. |
| `live.st.src.does` | Each source is read with a time limit. A timeout, a non-2xx HTTP status, broken data, an incomplete read or data older than the threshold give “no data” and no record. When it comes back, the backlog comes in. |
| `live.st.src.line` | Each source on its own |
| `live.st.src.threat` | A source with no data is read as “nothing new” |
| `live.st.src.title` | Source intake |
| `live.st.watch.does` | Built and tested in CI, but its status is not published in any product data: this portal can't say whether it's running. It is designed to check the feed's signature and freshness from outside. |
| `live.st.watch.line` | External watchdog |
| `live.st.watch.threat` | The feed stops and nobody notices |
| `live.st.watch.title` | External watchdog |
| `live.state.active` | Active |
| `live.state.active.long` | acted today and has data |
| `live.state.blocked` | Blocked |
| `live.state.blocked.long` | stopped something today |
| `live.state.degraded` | Unknown |
| `live.state.degraded.long` | failed or data is missing |
| `live.state.planned` | Planned |
| `live.state.planned.long` | declared, not running |
| `live.station.does` | What it does. |
| `live.station.head` | {ctl} · stops {thr} |
| `live.station.last` | Last event. |
| `live.station.none` | None in this window. |
| `live.station.proof` | Test. |
| `live.station.stops` | What it stops. |
| `live.tour.1.title` | Intake |
| `live.tour.2.title` | Rules |
| `live.tour.3.title` | The AI agent |
| `live.tour.4.title` | Signature |
| `live.tour.5.title` | Planned looks planned |
| `live.tour.close` | Close |
| `live.tour.end` | Finish |
| `live.tour.next` | Next |
| `live.tour.skip` | Skip |
| `live.tour.step` | Tour · {n} of {total} |
| `sources.banner.one` | No data from <mono>{source}</mono> since {since}.  |
| `sources.banner.rest` | Today's data may be incomplete. <link>View source status</link>. |
| `sources.beams.core` | Feed |
| `sources.beams.summary` | {n} sources into the feed; {unknown} with no data: {list}. |
| `sources.conflict` | Today's document reports a different status: the table shows the feed header's. |
| `sources.empty` | The API doesn't publish source status yet: we don't know which ones respond. |
| `sources.flow.desc` | Each source feeds into the feed; a source with no data shows as cut off. |
| `sources.flow.title` | Connected sources |
| `sources.foot` | Source: header of /v1/feed/all/changes (sources). Error text is not published. |
| `sources.foot.runs` | Source: header of /v1/feed/all/changes (sources) and /v1/today/flow.json (source_runs). Error text is not published. |
| `sources.foot.runsCut` | Today's document carries at most 1,000 reads, the latest ones. Today it hits that cap, so each count is “at least”. |
| `sources.lastPublish` | Last feed publication: {at}. |
| `sources.loading` | Loading source status… |
| `sources.noData` | no data |
| `sources.noneToday` | none today |
| `sources.runs.atLeast` | at least {n} |
| `sources.table.caption` | Status and last read of each source |
| `sources.table.desc.noRuns` | Each source's status and since when. The last successful read comes from today's document, which the API doesn't publish yet. |
| `sources.table.desc.runs` | Each source's status, since when, and its last successful read today. |

### Hoy

| Key | en |
|---|---|
| `today.age.empty` | There are no alerts new or changed today with a publication date to draw. |
| `today.age.foot.example` | Example data. |
| `today.age.foot.noFixDate` | No page has the fixed-version date yet: it shows in dashed gray. |
| `today.age.foot.noPub.one` | {n} alert without a publication date: it isn't on the timeline. |
| `today.age.foot.noPub.other` | {n} alerts without a publication date: they aren't on the timeline. |
| `today.age.foot.real` | Source: /v1/vulns/{id}.json · publication, signals.fix.first_fixed_at (date of the advisory with the fixed version, not of the release itself) and signals.kev.due_date. |
| `today.age.h2` | Publication and, if there is one, fixed version |
| `today.age.lead` | Alerts new or changed today (up to 10), each as a timeline from the day it was published. When the alert page gives the date of the advisory with the fixed version, also when that came out. For CISA KEV entries, their KEV due date. |
| `today.age.noData` | No data |
| `today.alerts.active.error` | Couldn't read the alerts feed: we don't know whether current alerts remain from earlier days. |
| `today.alerts.active.link` | See current alerts |
| `today.alerts.active.one` | {n} current alert remains from earlier days. |
| `today.alerts.active.other` | {n} current alerts remain from earlier days. |
| `today.alerts.atMost` | The day document's list is truncated: the figures of alerts new or changed today are a maximum and may include rejected CVEs; "Rejected" in the breakdown by reason, a minimum. |
| `today.alerts.cut` | The alerts feed wasn't read in full: there may be alerts new or changed today that don't show here. |
| `today.alerts.eyebrow` | By urgency level |
| `today.alerts.lead.example` | Fictitious vendors and products from the example document. |
| `today.alerts.lead.feed` | From the alerts feed (no daily document). Each card links to its signed alert page, with the fixed version if the source gives it. |
| `today.alerts.lead.real` | From today's document. Each card links to its signed alert page, with the fixed version if the source gives it. |
| `today.alerts.listed` | The document lists {n} of the {total} alerts new or changed today; the rest are in <link>the alerts feed</link>. |
| `today.alerts.maxRecords` | Pages read: the {n} most urgent. The others, via their link. |
| `today.alerts.recsError` | Couldn't read the alert pages: we don't know their fixed version. |
| `today.alerts.title.active` | No current alerts new or changed today |
| `today.alerts.title.cut` | Alerts new or changed today |
| `today.alerts.title.max.one` | At most {n} alert new or changed today |
| `today.alerts.title.max.other` | At most {n} alerts new or changed today, by urgency |
| `today.alerts.title.min.one` | At least {n} alert new or changed today |
| `today.alerts.title.min.other` | At least {n} alerts new or changed today, by urgency |
| `today.alerts.title.none` | No current alerts today |
| `today.alerts.title.one` | One alert new or changed today |
| `today.alerts.title.other` | {n} alerts new or changed today, by urgency |
| `today.alerts.title.unknown` | No current alerts new or changed today |
| `today.blocks.alert` | Alert {level}: {alert} |
| `today.blocks.back` | ← All devices |
| `today.blocks.cell` | {n} CVEs · {pct} % of the type |
| `today.blocks.col.alert` | Alert |
| `today.blocks.col.n` | CVEs |
| `today.blocks.col.type` | Type |
| `today.blocks.col.vendor` | Vendor |
| `today.blocks.count` | {n} CVEs |
| `today.blocks.foot` | {src} · cves[].device_type and cves[].vendor of {n} CVEs. |
| `today.blocks.foot.cut` | {src} · cves[].device_type and cves[].vendor of {n} listed CVEs (the document is truncated). |
| `today.blocks.foot.simulated` | Simulated: the device type and vendor of each CVE are missing. |
| `today.blocks.foot.source` | Source: /v1/today/flow.json |
| `today.blocks.h2` | Today's CVEs by device type and vendor |
| `today.blocks.hint.back` | Go back with “← All devices”. |
| `today.blocks.hint.zoom` | Select a device type to see details. |
| `today.blocks.lead` | Size is the count. Blocks with an alert pulse in their color. |
| `today.blocks.list` | Zoom into a device type |
| `today.blocks.simulated` | split from a typical day |
| `today.blocks.table` | Today's CVEs by device type and vendor |
| `today.blocks.tip` | {n} CVEs today · {pct} % of {of} for the type |
| `today.changes.sinceYesterday.cut` | The window has more changes than are read at once: the lists may be short. |
| `today.changes.sinceYesterday.eyebrow` | 24-hour window |
| `today.changes.sinceYesterday.level` | , level {level} |
| `today.changes.sinceYesterday.loading` | Reading the changes from the last 24 hours… |
| `today.changes.sinceYesterday.more` | And {n} more, in <link>Alerts</link>. |
| `today.changes.sinceYesterday.none` | None. |
| `today.filter.all` | All |
| `today.filter.ignored` | The {x} filter in the URL could not be read. It has not been applied. |
| `today.filter.ignored.join` |  or the  |
| `today.filter.nav` | Filter by level |
| `today.filter.typeNote` | The type comes from each alert; if it's unknown, the alert is left out of the filter. |
| `today.flow.absent` | The API doesn't publish today's document yet (/v1/today/flow.json). |
| `today.flow.error` | Today's document couldn't be read: its status is unknown. |
| `today.flow.fromFeed` | Alerts come from the alerts feed; today's count and the split by type and vendor are simulated. |
| `today.group.count.one` | {n} alert |
| `today.group.count.other` | {n} alerts |
| `today.group.none` | None today. |
| `today.home` | ← Home |
| `today.loading` | Loading today's document… |
| `today.missing.flow` | today's document |
| `today.open.ago` | {d} d ago |
| `today.open.col.alert` | Alert |
| `today.open.col.due` | KEV due date |
| `today.open.col.fix` | Advisory with fixed version |
| `today.open.col.level` | Level |
| `today.open.col.published` | Published |
| `today.open.due` | KEV due date: {d} d |
| `today.open.due.past` | KEV due date: passed {d} d ago |
| `today.open.fixLoading` | reading the alert page |
| `today.open.fixNoRecord` | alert page unavailable: unknown whether there is a fixed version |
| `today.open.fixUnknown` | fixed version available; date unknown |
| `today.open.in` | in {d} d |
| `today.open.legend` | ●  published      ◆  advisory with fixed version      ┄  no fixed version, or unknown      ━  fixed version available |
| `today.open.noFix` | no fixed version |
| `today.open.row` | {level} · published {d} d ago |
| `today.open.tail.loading` |  · reading the alert page |
| `today.open.tail.noFix` |  · no fixed version |
| `today.open.tail.noRecord` |  · alert page unavailable: fixed version unknown |
| `today.open.tail.unknown` |  · fixed version: date unknown |
| `today.open.today` | today |
| `today.radar.bar` | ({n} CVEs) |
| `today.radar.cellGroup` | Each square is a group of {k} CVEs reviewed today. |
| `today.radar.cellOne` | Each square is one CVE reviewed today. |
| `today.radar.foot.example` | Example data · <src/> · counts.ingested and discard_counts for the whole day. |
| `today.radar.foot.real` | Source: <src/> · counts.ingested and discard_counts for the whole day. |
| `today.radar.foot.simulated` | Simulated: without today's document there is no daily count. |
| `today.radar.litOne` | In color, the one with an alert (A, B or C). |
| `today.radar.litOther` | In color, the {n} with an alert (A, B or C). |
| `today.radar.missing` | missing from the API: {what} |
| `today.radar.of` | of {total} |
| `today.radar.simulated` | figures from a typical day |
| `today.radar.tabs` | Breakdown |
| `today.radar.title` | Alerts new or changed today, out of the CVEs reviewed |
| `today.signature.what` | today's document |
| `today.sim.agent.short` | management agent |
| `today.sim.db.short` | database |
| `today.sim.mail.short` | mail server |
| `today.sim.otherVendors` | {n} other vendors |
| `today.sim.router.short` | office router |
| `today.sim.storage.short` | storage |
| `today.sim.vendor` | vendor {n} |
| `today.sim.vpn.short` | vpn gateway |
| `today.table.simulated` | Simulated: these rows aren't real data. |
| `today.tabs.listedNote` | Of the {n} CVEs listed in the document (it is truncated). |
| `today.tabs.noVendor` | No vendor published |
| `today.tabs.otherVendors` | {n} other vendors and no vendor |
| `today.tabs.type` | By device type |
| `today.tabs.vendor` | By vendor |
| `today.tree.others` | Others |
| `today.withdrawn.min.one` | At least {n} rejected (CVE Program) |
| `today.withdrawn.min.other` | At least {n} rejected (CVE Program) |
| `today.withdrawn.one` | {n} rejected (CVE Program) |
| `today.withdrawn.other` | {n} rejected (CVE Program) |
| `today.withdrawn.unchecked` | Figures with rejections not checked: the day document does not say which CVEs are rejected. |

### Transparencia

| Key | en |
|---|---|
| `transparency.cases.one` | {n} case |
| `transparency.cases.other` | {n} cases |
| `transparency.chart.kevHours` | Hours before KEV |
| `transparency.cost.desc` | What it costs to keep the monitor running, in euros, by provider, in the month {month} (UTC). It is the API's monthly cost, not the sum of the days in the period. |
| `transparency.cost.none` | No cost data for the month {month}. |
| `transparency.daysWithData.one` | {n} day with data. |
| `transparency.daysWithData.other` | {n} days with data. |
| `transparency.detection.chart` | Time to detection by level |
| `transparency.detection.col.cases` | Alerting evaluations that day |
| `transparency.detection.col.level` | Level |
| `transparency.detection.table` | Time to detection in figures |
| `transparency.detection.title` | Time to detection, in minutes |
| `transparency.funnel.chart` | Funnel chart |
| `transparency.funnel.table` | Funnel in figures |
| `transparency.funnel.title` | Funnel for the period |
| `transparency.funnel.unit` | evaluations |
| `transparency.kevConsistency.aInKev` | A alerts in KEV: <b>{n}</b> of {cases}. |
| `transparency.kevConsistency.desc` | Whether our A alerts are in the CISA catalog, and whether what enters KEV had an A from us first. |
| `transparency.kevConsistency.kevNotA` | KEV entries without an A from us: <b>{n}</b> of {cases} |
| `transparency.kevConsistency.lead` | Lead of the A over the KEV entry, in days: |
| `transparency.kevConsistency.lead.median` | median <b>{n}</b> days ({cases}; positive = earlier). It is compared with CISA's date added, which is a whole day. |
| `transparency.kevConsistency.lead.none` | no cases yet. |
| `transparency.kevLead.cases` | Cases in the period: <b>{n}</b>. |
| `transparency.kevLead.chart` | Lead over KEV in hours |
| `transparency.kevLead.title` | Lead of the first B or C alert over CISA KEV, in hours |
| `transparency.kevLead.unknownDays.one` | Plus {n} day with at least one case and no case count. |
| `transparency.kevLead.unknownDays.other` | Plus {n} days with at least one case and no case count. |
| `transparency.kevMissed.noN.one` | <b>{x}</b> CISA KEV addition with no prior A or B alert; the API doesn't publish the total of additions in the period yet. |
| `transparency.kevMissed.noN.other` | <b>{x}</b> CISA KEV additions with no prior A or B alert; the API doesn't publish the total of additions in the period yet. |
| `transparency.kevMissed.none` | No data: the API doesn't publish this figure for the period. |
| `transparency.kevMissed.of.one` | <b>{x}</b> of {n} CISA KEV addition in the period. |
| `transparency.kevMissed.of.other` | <b>{x}</b> of {n} CISA KEV additions in the period. |
| `transparency.kevMissed.pct` | {pct} % with no prior alert. |
| `transparency.kevMissed.zero` | No cases to evaluate in the period. |
| `transparency.lead` | From {from} to {to} (UTC), precomputed daily in the product database. The funnel and change types are in <link>Trends</link>. |
| `transparency.noCase` | no cases |
| `transparency.noData` | no data |
| `transparency.perDay.title` | Alerting evaluations per day and level |
| `transparency.signature.desc` | Every feed document is signed. This page only checks the signature of the alert list, in your browser; the metrics on this page are not checked. |
| `transparency.signature.none` | No signed document to check. |
| `transparency.signature.what` | the alert list |
| `transparency.signature.what.path` | the alert list (/v1/feed/alerts/latest.json) |
| `transparency.step.alerted` | A, B or C |
| `transparency.step.candidates` | Candidates |
| `transparency.step.eligible` | Eligible |
| `transparency.step.firstSeen` | First seen |
| `transparency.types.chart` | Changes by type |
| `transparency.types.col.n` | Changes |
| `transparency.types.col.type` | Type |
| `transparency.types.desc` | Changes published in the full feed, by type, over the period. |
| `transparency.types.table` | Changes by type in figures |
| `transparency.types.title` | Change types |

### Tendencias

| Key | en |
|---|---|
| `trends.alerts.one` | {n} alerting evaluation |
| `trends.alerts.other` | {n} alerting evaluations |
| `trends.bump.axis` | Rank by alerting evaluations |
| `trends.bump.demo` | demo vendors |
| `trends.bump.missing` | alerting evaluations per vendor and week (alerts.by_vendor) |
| `trends.bump.rank` | #{n} |
| `trends.bump.this` | this week |
| `trends.bump.thisShort` | this |
| `trends.bump.week` | week −{n} |
| `trends.bump.wk` | wk −{n} |
| `trends.col.day` | Day |
| `trends.col.total` | Total |
| `trends.col.type` | Type |
| `trends.col.vendor` | Vendor |
| `trends.days.none` | no days with data |
| `trends.days.one` | {n} day |
| `trends.days.other` | {n} days |
| `trends.days.summary` | {from} to {to}: A {a} · B {b} · C {c}. Days with data: {n} of 30. |
| `trends.devices.caption.real` | Last 30 days vs. the previous 30, and reviewed CVEs by type over the last 30. |
| `trends.devices.last30` | Last 30 days |
| `trends.devices.prev30` | Previous 30 |
| `trends.devices.reviewed` | Reviewed CVEs |
| `trends.links.type` | View a type's alerts in Alerts |
| `trends.links.vendor` | View their alerts in Alerts |
| `trends.loading` | Loading the year's series… |
| `trends.months.caption` | Alerting evaluations per month |
| `trends.months.col.alerts` | Alerting evaluations |
| `trends.months.col.month` | Month |
| `trends.noData` | no data |
| `trends.radar.demo` | all three polygons are from the demo |
| `trends.radar.last30` | alerting evaluations, last 30 days |
| `trends.radar.missing` | alerting evaluations by device type (alerts.by_device_type) |
| `trends.radar.prev30` | alerting evaluations, previous 30 days |
| `trends.radar.reviewed` | reviewed CVEs (simulated) |
| `trends.radar.reviewed.real` | reviewed CVEs, last 30 days |
| `trends.rank.cell` | {rank} ({score}) |
| `trends.seriesStarts` | The series starts on {date}. |
| `trends.simulatedParen` | (simulated) |
| `trends.summary.empty` | No day with alerting evaluations yet up to {date} (UTC): the series will start with the first one. |
| `trends.summary.example` | Example:  |
| `trends.summary.last` | Last 30 days, up to {date} (UTC): {alerts} (A {a} · B {b} · C {c}), over {days} with data. |
| `trends.summary.less` | {n} fewer now |
| `trends.summary.more` | {n} more now |
| `trends.summary.prev` | Previous 30 days: {total}, over {days} with data ({diff}). |
| `trends.summary.prev.none` | No data for the previous 30 days to compare. |
| `trends.summary.same` | same |
| `trends.vendors.empty` | No alerting evaluation in these 8 weeks has a published vendor: there is no ranking to draw. |
| `trends.vendors.totals` | Of {total} alerting evaluations in these 8 weeks: {shown} in the ranking, {hidden} from other vendors outside the top 6 and {unattributed} with no published vendor. |
| `trends.waves.ago30` | 30 days ago |
| `trends.waves.alerts` | {n} alerting evaluations |
| `trends.waves.demo` | the demo series |
| `trends.waves.lastDay` | Last day |
| `trends.waves.lastMetrics` | last day with metrics |
| `trends.waves.missing` | alerting evaluations per day |
| `trends.waves.since` | since {date} |
| `trends.waves.today` | today |
| `trends.year.demoTag` | the demo year |
| `trends.year.few.one` | There is {n} day with data: the year chart appears from {min}. |
| `trends.year.few.other` | There are {n} days with data: the year chart appears from {min}. |
| `trends.year.less` | Less |
| `trends.year.months` | Jan,Feb,Mar,Apr,May,Jun,Jul,Aug,Sep,Oct,Nov,Dec |
| `trends.year.more` | More |
| `trends.year.noData` | No-data days |
| `trends.year.none` | No day with data yet: every square shows as “no data”. |
| `trends.year.ofA` | {n} at level A |
| `trends.year.summary` | {n} alerting evaluations over {days} days with data, since {from}; {a} days with level A. |
| `trends.year.total` | {n} alerting evaluations this year · {a} days with level A |
| `trends.year.weekdays` | Mon,,Wed,,Fri,,Sun |
| `trends.year.withA` | Days with A |
| `trends.year.withA.legend` | day with a level A evaluation |
