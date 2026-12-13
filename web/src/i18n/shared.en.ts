import type { Messages } from "@/i18n";
import type es from "./shared.es";

export default {
  // -- discard reasons -------------------------------------------------------------------------------
  "discard.title": "Why no alert",
  "discard.alerted": "Alerted",
  "discard.rejected": "Rejected",
  "discard.not_eligible_baseline": "Baseline",
  "discard.not_eligible_old": "Old, nothing new",
  "discard.no_product": "No product",
  "discard.not_exposed": "Not internet-facing",
  "discard.no_impact": "Insufficient impact",
  "discard.no_exploit_evidence": "No exploit",
  "discard.other": "Other",

  // -- source status --------------------------------------------------------------------------------
  "source.ok": "Up",
  "source.partial": "Partial",
  "source.unknown": "No data",

  // -- flow from sources to levels (lib/trendCharts) ------------------------------------------------
  "flow.pass": "Pass cleaning",
  "flow.clean": "Dropped in cleaning",
  "flow.sim.public": "Public database",
  "flow.sim.vendors": "Vendors",
  "flow.sim.dup": "Duplicates",
  "flow.sim.noProduct": "No product or version",
  "flow.sim.noControl": "No takeover",
  "flow.sim.noEvidence": "No evidence",

  // -- chart frame (ChartFrame) ---------------------------------------------------------------------
  "chart.planned.tag": "planned",
  "chart.planned": "Planned: {what}",
  "chart.planned.default": "the API doesn't publish this data yet.",
  "chart.source.example": "Example data, not real ·",
  "chart.source.simulated": "Simulated, not real data ·",
  "chart.source.real": "Source:",
  "chart.missing": "missing from the API: {what}",
  "chart.error": "This chart couldn't be displayed. Its status is unknown; the rest of the screen still works.",

  // -- signature ---------------------------------------------------------------------------------------
  "signature.how": "how to check it yourself",
  "signature.pending": "Checking the signature for {what}…",
  "signature.valid": "Valid signature for {what}. Checked in your browser against the data you see (key <mono>{kid}</mono>). The key comes from this same site: <how/>.",
  "signature.invalid": "The signature for {what} is invalid for the data you see. Do not trust this copy.",
  "signature.unchecked": "Signature for {what} not checked. We do not know whether this copy matches what was published (<how/>).",

  // -- what to do with an alert (lib/alertDo) ---------------------------------------------------------
  "alert.do.theProduct": "the product",
  "alert.do.updateMany": "Update {product} to a fixed version: {versions}, or later in its branch.",
  "alert.do.update": "Update {product} to {version} or later.",
  "alert.do.noFix": "No fixed version published yet. Follow the vendor advisory.",
  "alert.do.kevDue": "KEV due date: {date} (CISA, US federal civilian agencies).",
  "alert.vendor.missing": "not published",

  // -- feed change types (lib/changeLabel) ---------------------------------------------------------------
  "change.new": "new",
  "change.level_up": "level raised",
  "change.kev_added": "added to KEV",
  "change.poc_added": "exploit published",
  "change.fix_released": "fixed version released",
  "change.epss_jump": "EPSS jump",
  "change.range_completed": "ranges completed",
  "change.withdrawn": "rejected",
  "change.updated": "updated",
} satisfies Messages<typeof es>;
