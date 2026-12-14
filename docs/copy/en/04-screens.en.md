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
| `nav.sources` | Sources |
| `nav.metrics` | Metrics |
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
| `docs.status` | In preparation. The first-call tutorial and the guides are not published yet. |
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
| `source.unknown.short` | NO DATA |
| `source.late` | (delayed: the source had no data) |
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
| `today.lead` | Today’s alerts, what to do and by when. |
| `today.kpi.reviewed` | CVEs reviewed today |
| `today.kpi.alerted` | Need action (A, B or C) |
| `today.kpi.none` | No alert (daily digest only) |
| `today.kpi.note` | Counts every CVE with a change today, including those that only got new data. |
| `today.empty` | No vulnerabilities need action today. Reviewed: {n}. |
| `today.funnel.title` | Today's funnel |
| `today.funnel.caption` | Every CVE reviewed today enters the funnel. Alerts appear on a card; the rest show why they did not alert. |
| `today.byDevice.title` | Alerts by device type |
| `today.byDevice.caption` | Today's alerts by device type. Click for vendors. |
| `today.blocks.title` | Advisories by device type |
| `today.age.title` | How long they've been open |
| `today.age.caption` | Per alert: when it was published, when it entered CISA KEV and whether there's a fixed version. |
| `today.age.col.published` | Published |
| `today.age.col.kev` | In KEV for |
| `today.age.col.fix` | Fixed version |
| `today.age.log` | Log scale (days). |
| `today.product.missing` | Product not published |
| `today.record.missing` | Record unavailable: device type unknown. |
| `chart.showData` | Show data |

## Live

| Key | en |
|---|---|
| `live.title` | Today, live |
| `live.lead` | CVEs pass through sources, rules and signing. Check each control’s status and the alerts needing attention. |
| `live.scene.title` | Today's pipeline, control by control |
| `live.scene.desc` | Sources, rules, bounded agent, signature, feed and external watchdog. |
| `live.scene.rules` | Rules A · B · C |
| `live.scene.rules.sub` | no AI |
| `live.scene.feed.sub` | pulled by clients |
| `live.scene.untrusted` | External, untrusted content |
| `live.scene.sandbox` | Read, never executed |
| `live.hint` | Select a CVE to see what to do. Select a control to see its status and test. |
| `live.tour` | Tour (5 steps) |
| `live.tour.1` | CVEs come from public sources. If one doesn't respond, it shows "no data" and is never read as a quiet day. |
| `live.tour.2` | Fixed, public rules decide the level. No AI. |
| `live.tour.3` | The agent investigates B and C candidates. It reads code without running it. A verifier checks each citation. |
| `live.tour.4` | Everything published is signed with a key the API doesn't hold. Anyone can verify it. |
| `live.tour.close` / `.skip` | Close · Skip |
| `live.top.title` | What matters today |
| `live.top.caption` | A to C, newest first. |
| `live.top.empty` | No current alerts new or changed today. |
| `live.top.cut` | The alerts feed wasn't read in full: we don't know whether there are alerts new or changed today. |
| `live.top.replayEmpty` | Nothing with a level yet at this point in the replay. |
| `live.fix.loading` | Looking up the fixed version in its record… |
| `live.fix.error` | Couldn't read its record: open the record page. |
| `live.fix.version` | Update to {version} or later. |
| `live.fix.none` | The record has no fixed version. Follow the vendor advisory. |
| `live.fix.mitigation` | Until you can update: {measure} |
| `live.cve.path` | Its path today |
| `live.cve.history` | Its level history |
| `live.cve.what` | What to do |
| `live.cve.disputed` | Disputed by CNA |
| `live.cve.full` | Full record: products, ranges and sources |
| `live.step.rules` | Rules: level {level} |
| `live.step.agent` | The agent reads with `fetch_url` (GET only, allowed domains) |
| `live.step.e5` | Exploit verified (E5) · final level {level} |
| `live.step.propose` | AI proposes {level} · final level {final_level} |
| `live.step.human` | Step limit reached: sent to human review |
| `live.station.does` / `.stops` / `.last` / `.proof` | What it does · What it stops · Last event · Test |
| `live.station.order` | How AI claims are checked, in order |
| `live.station.fixed` | (fixed control, no state) |
| `live.agent.title` | Research agent |
| `live.agent.today` | Investigations today |
| `live.agent.cost` | Cost today |
| `live.agent.blocked` | Blocked downgrades |
| `live.agent.reads` | Read {r} records, {a} advisories and {c} code files (read, never executed). |
| `live.log.title` | Control log |
| `live.log.caption` | Time · control · what it did |
| `live.log.empty` | No events yet in this window. |
| `live.log.noFlow` | Without today's document there's no control log: we only publish facts backed by data. |
| `live.funnel.title` | Today's funnel |
| `live.funnel.caption.flow` | Count per stage and alerts per level, from today's document. |
| `live.funnel.caption.feed` | CVEs reviewed today and their level, from the full feed. Middle stages aren't available this way. |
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
| `trends.lead` | How alerts evolve: by day, month, vendor and device type. |
| `trends.days.title` | Alerts per day and level, last 30 days |
| `trends.days.caption` | Alerts per level each day. Days with no data are marked at the base. |
| `trends.days.demo` | The API has no day with alerts yet: this is example data. |
| `trends.year.title` | A year of alerts |
| `trends.year.caption` | Alerts per day over the last 12 months, and days with an A. Dashed: no data. |
| `trends.year.withA` / `.noData` | Days with A · No-data days |
| `trends.year.demo` | No day with data yet: this year is example data. |
| `trends.vendors.title` | Vendor rank by week |
| `trends.vendors.caption` | Alerts per vendor and week, last 8 weeks. |
| `trends.devices.title` | Alerts by device type |
| `trends.devices.caption` | Last 30 days vs. the previous 30. Reviewed advisories by type are simulated. |
| `trends.devices.last30` / `.reviewed` | Last 30 days · Reviewed advisories |
| `trends.devices.simNote` | Reviewed advisories by device type are simulated: the API doesn't publish that series. |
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
| `sources.flow.caption` | A source that does not respond shows “No data”. |
| `sources.table.title` | Status and last read |
| `metrics.title` | Metrics |
| `metrics.funnel.caption` | Reviewed CVEs, candidates and A, B or C alerts over the period. |
| `metrics.perDay.caption` | A, B and C each day. |
| `metrics.detection.caption` | From when the source publishes the fact to the alert. Median and p95, in minutes. |
| `metrics.kevLead.caption` | Hours between the first B or C alert and its entry into CISA KEV (positive = earlier). ±15 min precision. |
| `metrics.kevLead.empty` | No cases yet: no B or C alert has later entered KEV in this period. |
| `metrics.types.caption` | Changes published in the full feed, by type. |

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
| `today.filter.type` | Device type: {tipo}. |
| `today.filter.clearType` | Clear device type filter |
| `today.filter.count` | Alerts listed with these filters: {n} of {total}. |
| `today.filter.empty` | None match these filters. |
| `card.type.link` | View alerts new or changed today for this device type |
| `blocks.hint.filter` | Select a device type to see details and filter the alerts. |
| `blocks.hint.open` | Select a block with an alert to open its page. |

### Today · changes since yesterday

| Key | en |
|---|---|
| `today.changes.sinceYesterday.title` | Changes since yesterday |
| `today.changes.sinceYesterday.lead` | From {desde} to {hasta}, according to the alerts feed. |
| `today.changes.sinceYesterday.new` | New |
| `today.changes.sinceYesterday.raised` | Level raised |
| `today.changes.sinceYesterday.kev` | Added to KEV |
| `today.changes.sinceYesterday.count.one` | {n} case |
| `today.changes.sinceYesterday.count.other` | {n} cases |
| `today.changes.sinceYesterday.empty` | No changes since yesterday. |
| `today.changes.sinceYesterday.error` | Could not read the changes from the last 24 hours. That does not mean there are none. |
| `today.changes.sinceYesterday.kevUnknown.one` | Could not read {n} alert page: we do not know whether it was added to KEV. |
| `today.changes.sinceYesterday.kevUnknown.other` | Could not read {n} alert pages: we do not know whether they were added to KEV. |
| `today.changes.sinceYesterday.source` | Source: /v1/feed/alerts/changes?since= and, for KEV, each CVE's signed alert page. |

### Sources

| Key | en |
|---|---|
| `header.sources` | Sources {n}/{total} |
| `header.sources.label` | {n} of {total} sources have data |
| `header.sources.link` | View source status |
| `sources.banner` | No data from {fuente} since {fecha}. Today's data may be incomplete. View source status. |
| `sources.lead` | Each source's status and last read time. |
| `sources.summary.complete` | All sources have data. |
| `sources.summary.partial` | Some sources have partial data. |
| `sources.summary.noData` | Some sources have no data. We cannot confirm what depends on them. |
| `sources.col.source` | Source |
| `sources.col.state` | Status |
| `sources.col.since` | Since (UTC) |
| `sources.col.lastOk` | Last successful read (UTC) |
| `sources.col.runs` | Reads today |
| `sources.failingSince` | No data since {fecha} |
| `sources.state.complete` | Has data |
| `sources.state.partial` | Partial |
| `sources.state.noData` | No data |

### Trends, Transparency and signature

| Key | en |
|---|---|
| `trends.summary` | Alerts by day, vendor and device type over the period. |
| `trends.period.title` | Period at a glance |
| `trends.flowMoved` | Today's flow from sources to levels is in Live. |
| `trends.toAlerts.vendor` | View this vendor's alerts |
| `trends.toAlerts.type` | View alerts for this device type |
| `transparency.title` | Transparency |
| `transparency.kevMissed.title` | Exploited without a prior alert |
| `transparency.kevMissed.desc` | New CISA KEV entries for internet-facing products with no prior A or B alert. |
| `transparency.kevConsistency.title` | Agreement between level A and KEV |
| `transparency.kevConsistency.ok` | CVEs in CISA KEV have level A. |
| `transparency.kevConsistency.mismatch` | {n} CVEs in CISA KEV do not have level A. |
| `transparency.kevConsistency.unknown` | We do not know whether CVEs in CISA KEV have level A. |
| `transparency.pending` | No data yet: this metric is published by the daily run at 05:00 UTC. |
| `transparency.daysWithCases` | Days with at least one case: {n}. |
| `transparency.cost.title` | Cost |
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
