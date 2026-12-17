import type { Messages } from "@/i18n";
import type es from "./transparency.es";

export default {
  "transparency.title": "Transparency",
  "transparency.signature.what": "the alert list",
  "transparency.signature.what.path": "the alert list (/v1/feed/alerts/latest.json)",
  "transparency.lead": "From {from} to {to} (UTC), precomputed daily in the product database. The funnel and change types are in <link>Trends</link>.",
  "transparency.cases.one": "{n} case",
  "transparency.cases.other": "{n} cases",
  "transparency.noData": "no data",
  "transparency.noCase": "no cases",

  // -- period (in Trends) --------------------------------------------------------------------------------
  "transparency.funnel.title": "Funnel for the period",
  "metrics.funnel.caption": "CVEs in the period: first seen (without the baseline); eligible (recent, or with a new signal that raises the level); candidates (eligible, with an internet-facing product and an impact that counts); and alerting evaluations (A, B or C).",
  "transparency.funnel.chart": "Funnel chart",
  "transparency.funnel.table": "Funnel in figures",
  "transparency.step.firstSeen": "First seen",
  "transparency.step.eligible": "Eligible",
  "transparency.step.candidates": "Candidates",
  "transparency.step.alerted": "A, B or C",
  "transparency.types.title": "Change types",
  "transparency.types.desc": "Changes published in the full feed, by type, over the period.",
  "transparency.types.chart": "Changes by type",
  "transparency.types.table": "Changes by type in figures",
  "transparency.types.col.type": "Type",
  "transparency.types.col.n": "Changes",

  // -- V7 · in CISA KEV with no prior A or B alert -----------------------------------------------------------
  "transparency.kevMissed.title": "In CISA KEV with no prior A or B alert",
  "transparency.kevMissed.desc": "CISA KEV additions in the period, for internet-facing products, that had no A or B alert from us before. They are compared with when we saw them, not with CISA's date, so this includes ingestion delay (one polling cycle at most). The initial load does not count.",
  "transparency.kevMissed.none": "No data: the API doesn't publish this figure for the period.",
  "transparency.kevMissed.zero": "No cases to evaluate in the period.",
  "transparency.kevMissed.of.one": "<b>{x}</b> of {n} CISA KEV addition in the period.",
  "transparency.kevMissed.of.other": "<b>{x}</b> of {n} CISA KEV additions in the period.",
  "transparency.kevMissed.pct": "{pct} % with no prior alert.",
  "transparency.kevMissed.noN.one": "<b>{x}</b> CISA KEV addition with no prior A or B alert; the API doesn't publish the total of additions in the period yet.",
  "transparency.kevMissed.noN.other": "<b>{x}</b> CISA KEV additions with no prior A or B alert; the API doesn't publish the total of additions in the period yet.",

  // -- V10 · agreement between level A and KEV ----------------------------------------------------------------
  "transparency.kevConsistency.title": "Agreement between level A and KEV",
  "transparency.kevConsistency.desc": "Whether our A alerts are in the CISA catalog, and whether what enters KEV had an A from us first.",
  "transparency.pending": "No data: the API doesn't publish this metric for the period yet.",
  "transparency.kevConsistency.aInKev": "A alerts in KEV: <b>{n}</b> of {cases}.",
  "transparency.kevConsistency.kevNotA": "KEV entries without an A from us: <b>{n}</b> of {cases}",
  "transparency.kevConsistency.lead": "Lead of the A over the KEV entry, in days:",
  "transparency.kevConsistency.lead.none": "no cases yet.",
  "transparency.kevConsistency.lead.median": "median <b>{n}</b> days ({cases}; positive = earlier). It is compared with CISA's date added, which is a whole day.",
  "transparency.daysWithData.one": "{n} day with data.",
  "transparency.daysWithData.other": "{n} days with data.",

  // -- alerts per day, detection and KEV lead ----------------------------------------------------------------
  "transparency.perDay.title": "Alerting evaluations per day and level",
  "metrics.perDay.caption": "Evaluations ending in A, B or C each day. A CVE can count on several days.",
  "transparency.detection.title": "Time to detection, in minutes",
  "metrics.detection.caption": "From when the source publishes the fact to the alert. Median (half of the cases take less) and p95 (95 % take less), in minutes, on {day} (UTC).",
  "transparency.detection.chart": "Time to detection by level",
  "transparency.detection.table": "Time to detection in figures",
  "transparency.detection.col.level": "Level",
  "transparency.detection.col.cases": "Cases",
  "transparency.kevLead.title": "Lead of the first B or C alert over CISA KEV, in hours",
  "metrics.kevLead.caption": "Hours between the first B or C alert and its entry into CISA KEV, by when we saw it (positive = earlier). ±15 min precision, that of the polling.",
  "metrics.kevLead.empty": "No cases yet: no B or C alert has later entered KEV in this period.",
  "transparency.kevLead.chart": "Lead over KEV in hours",
  "transparency.daysWithCases": "Days with at least one case: {n}. The API publishes each day's median, without that day's number of cases yet.",
  "transparency.kevLead.cases": "Cases in the period: <b>{n}</b>.",
  "transparency.kevLead.unknownDays.one": "Plus {n} day with at least one case and no case count.",
  "transparency.kevLead.unknownDays.other": "Plus {n} days with at least one case and no case count.",
  "transparency.chart.kevHours": "Hours before KEV",

  // -- cost and signature ---------------------------------------------------------------------------------------
  "transparency.cost.title": "Cost of the month",
  "transparency.cost.desc": "What it costs to keep the monitor running, in euros, by provider, in the month {month} (UTC). It is the API's monthly cost, not the sum of the days in the period.",
  "transparency.cost.none": "No cost data for the month {month}.",
  "transparency.signature.title": "Signature",
  "transparency.signature.desc": "Every feed document is signed. This page only checks the signature of the alert list, in your browser; the metrics on this page are not checked.",
  "transparency.signature.none": "No signed document to check.",
} satisfies Messages<typeof es>;
