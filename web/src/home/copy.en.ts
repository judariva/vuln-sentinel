import type { Messages } from "@/i18n";
import type es from "./copy.es";

export default {
  "homeP2.flow.fromFeed": "Alerts come from the signed alerts feed. Without the daily document there is no count of reviewed CVE: it shows “No data”, never a sample figure.",
  "homeP2.via.none": "No data: the API hasn't published today's document yet.",
  "homeP2.figures.title": "Today's figures",
  "homeP2.atMost": "The day document's list is truncated: the A, B and C figures are a maximum and may include withdrawn CVE.",
  "homeP2.figures.levels": "Alerts new or changed today, not counting the withdrawn ones.",
  "homeP2.figures.noCheck": "This document doesn't tell withdrawn CVE apart: figures as published, withdrawals not checked.",
  "homeP2.figures.withdrawn.one": "{n} withdrawn (CVE Program), not included in A, B or C.",
  "homeP2.figures.withdrawn.other": "{n} withdrawn (CVE Program), not included in A, B or C.",
  "homeP2.problem.table": "From all CVE reviewed today to the ones with an alert",
  "homeP2.decide.eyebrow": "How it decides",
  "homeP2.decide.title": "The level comes from facts, not from the CVSS score",
  "homeP2.decide.lead": "Fixed, public rules set the level from what the sources say: whether it is exploited, whether a public exploit exists and whether it allows taking over an exposed product. With the same data they always give the same result.",
  "homeP2.decide.ai": "The AI agent is not active yet. When it is, it will write the alert page summary and look for evidence; it will only be able to raise a level, with a checked citation, never lower it.",
  "homeP2.decide.more": "See the full criteria",
  "homeP2.out.eyebrow": "Two outputs",
  "homeP2.out.title": "Read it on the portal or plug it into your tools",
  "homeP2.out.web.title": "To read: the portal",
  "homeP2.out.web.text": "The alerts new or changed today, by urgency, each with its alert page, its evidence and the fixed version when the source gives one.",
  "homeP2.out.web.alerts": "See the current alerts",
  "homeP2.out.feed.title": "To plug in: the signed feed",
  "homeP2.out.feed.text": "Every CVE with its level, or only the A, B and C alerts, in OSV format. Your tool crosses it with your own inventory; {brand} never sees it.",
  "homeP2.out.feed.docs": "See the documentation",
} satisfies Messages<typeof es>;
