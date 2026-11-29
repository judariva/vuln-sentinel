# Home page · copy (en)

English adaptation of [01-portada.md](../01-portada.md). Same sections, same figures, same limits
(characters, with spaces). Layout notes, live-data markers and states are in the Spanish source.

## 1 · Header

| Piece | Text | Max |
|---|---|---|
| Eyebrow | Vulnerability monitoring · updated at `{hh:mm}` | 60 |
| **H1** | **Exploited vulnerabilities: what to prioritize today** | 60 |
| Lead | Of ~530 new CVEs a day, we flag the ones to review first: those being exploited and those with a public exploit in internet-facing products. Each alert links to its evidence and lists the fixed version when available. | 220 |
| Primary button | See today's alerts | 20 |
| Secondary button | Use the feed | 20 |
| Link | How to verify the signature | 30 |

| Figure | Label | Max |
|---|---|---|
| `{reviewed today}` | CVEs reviewed today | 24 |
| `{A+B+C today}` | need action | 24 |
| `{sources ok}/{total}` | sources responding | 24 |
| `{hh:mm}` | last signed publication | 28 |

States: 0 alerts → "0 · need action today", never hidden. A source with no data → amber, linked to
its status.

## 2 · The problem

| Piece | Text | Max |
|---|---|---|
| Eyebrow | The problem | 20 |
| H2 | Which vulnerabilities should you patch first? | 70 |
| Data | **16,006** CVEs in 30 days · **~530** a day · **29** in CISA KEV | — |
| Text | Sources publish on different schedules, in different formats and scales, and some advisories don't list a fixed version. Prioritizing by arrival or by CVSS delays what is already being used in attacks. | 260 |

Chart caption: "Last 30 days · cvelistV5 and CISA KEV". Until the live series covers 30 days:
"Measured on 2026-11-29".

## 3 · Severity vs. exploitation

| Piece | Text | Max |
|---|---|---|
| Eyebrow | Severity vs. exploitation | 40 |
| H2 | A high CVSS score doesn't tell you it's being exploited | 70 |
| Text | CVSS rates a vulnerability's severity. CISA KEV lists vulnerabilities with known exploitation. | 140 |

| CVSS base | CVEs (30 days) | In CISA KEV | % in KEV |
|---|---|---|---|
| Critical (9–10) | 1,394 | 15 | 1.1% |
| High (7–8.9) | 6,391 | 9 | 0.14% |
| Medium (4–6.9) | 6,851 | 5 | 0.07% |
| Low (0.1–3.9) | 755 | 0 | 0% |
| No CVSS | 615 | 0 | 0% |
| **Total** | **16,006** | **29** | **0.18%** |

| For | Text | Max |
|---|---|---|
| Decision-makers | Patching everything rated CVSS 7 or higher means 7,785 CVEs a month. Only 24 were in CISA KEV. | 120 |
| Technical teams | 5 of the 29 CVEs in KEV (17%) had a medium score. A CVSS ≥ 7 cutoff misses them. | 120 |

## 4 · How it works

| Piece | Text | Max |
|---|---|---|
| Eyebrow | How it works | 20 |
| H2 | We collect, classify, explain and sign | 60 |

| Step | Title | Text | Max |
|---|---|---|---|
| 1 · Collect | Public sources, every few minutes | cvelistV5, CISA KEV, SSVC, EPSS, GitHub Advisories, OSV, Metasploit, Exploit-DB and public PoCs. If one doesn't respond, anything depending on it shows as "no data". | 180 |
| 2 · Classify | By what is already happening | Public, fixed rules: is it exploited? Is there a public exploit? Does it give control of the system? Is the product usually internet-facing? | 180 |
| 3 · Explain | One record per alert | Product, affected versions, fixed version and timeframe. Every fact linked to its source. | 180 |
| 4 · Sign | Anyone can verify it | Every document is signed (ES256). Change a single character and the signature no longer validates. | 180 |

Animation button: "Simulate a source with no data" (max 32).

| Level | Title | Text (decision-makers) | Detail (technical, collapsible) | Max |
|---|---|---|---|---|
| A | Exploited | Used in real attacks. **Act today.** | In CISA KEV, SSVC `exploitation = active`, or an official exploitation advisory (verified citation). | 60 |
| B | Public exploit | A public exploit is available. **Act this week.** | Public exploit or PoC + code execution, authentication bypass or arbitrary read/write + internet-facing product. | 60 |
| C | Takeover, no known exploit | No known public exploit, but it would give control of the system. **Plan the update.** | Unauthenticated remote code execution (`AV:N/PR:N/UI:N`) in an internet-facing product. | 90 |

## 5 · Today in numbers

| Piece | Text | Max |
|---|---|---|
| Eyebrow | Today in numbers | 20 |
| H2 | What we reviewed today and how the month is going | 50 |

| Chart | Title | Caption |
|---|---|---|
| Daily funnel | From reviewed to need action | Reviewed → with product → internet-facing → with impact → with exploit → alerts. Each step says why the rest drop out. |
| Alerts per day, 30 days | Alerts per day | One column per day, stacked by level. |
| Alerts by device type | Where the work lands | Alerts in the last 30 days by device type. |
| Source status, 30 days | Source status | One mark per day. Dashed: the source didn't respond and anything depending on it was "no data". |
| How we measure ourselves | How fast we are and what we miss | Detection time (median and p95, with the number of cases), lead over KEV, and exploited CVEs with no prior alert. |

| Case | Text | Max |
|---|---|---|
| Series under 30 days | Data since `{date}`. The full series will be ready on `{date}`. | 70 |
| No lead-over-KEV cases | No cases yet: no B or C alert has later entered KEV. | 70 |
| Missed = 0 | 0 exploited with no prior alert in `{n}` days. | 60 |
| Missed > 0 | `{n}` exploited with no prior alert. See which. | 60 |

## 6 · What matters today

| Piece | Text | Max |
|---|---|---|
| Eyebrow | What matters today | 24 |
| H2 | `{n}` vulnerabilities need action, sorted by urgency | 70 |

| Line | Content | Example | Max |
|---|---|---|---|
| 1 | Level · timeframe | A · Exploited · Act today | 40 |
| 2 | Vendor and product | Orbit Gateway VPN (fictional) | 50 |
| 3 | What to do | Update to 7.2.4 or later. | 80 |
| 4 | Why | In CISA KEV since 2026-11-28. KEV due date: 2026-12-19. | 90 |
| 5 | Evidence (collapsible) | Rule `A.kev_cisa` · CVSS 9.8 (`AV:N/PR:N/UI:N`) · EPSS 94% · CVE-2026-XXXXX | — |
| Link | View record | — | 20 |

No fixed version: "No fixed version published yet. Follow the vendor advisory." (max 80).

| Case | Text | Max |
|---|---|---|
| No alerts | No vulnerabilities need action today. Reviewed: `{n}`. | 80 |
| Source with no data | `{source}` has not responded since `{hh:mm}`. Anything depending on it shows as "no data": an alert may be missing. | 140 |
| Example data | Example data. Vendors and products are made up. | 60 |

## 7 · Signature

| Piece | Text | Max |
|---|---|---|
| Eyebrow | Signature | 20 |
| H2 | How to know the alert is ours | 50 |
| Text | Every publication is signed with a key only vuln-sentinel holds. With the public key, its thumbprint pinned from the repository, anyone can confirm we published it and that nobody has changed it. | 220 |
| Why it matters | An alert says "update to this version". You need to trust who's saying it. | 100 |

| Field | Value |
|---|---|
| Status | Valid signature · Invalid signature · Not verified |
| Algorithm | ES256 (ECDSA P-256) |
| Key | `{kid}` · `{thumbprint}` |
| Content | `sha256:{…}` (`{n}` alerts) |
| Signed | `{ISO date}` |
| Verify | Download the document and its signature and check them against the public key. (max 90) |

Until the browser verifies the signature, the status reads "Not verified", linked to the
instructions. **Never "Valid signature" without checking it.**

## 8 · Standards

| Piece | Text | Max |
|---|---|---|
| Eyebrow | Standards | 20 |
| H2 | Built on public standards, not a scale of our own | 60 |
| Text | We use the catalogs and formats the industry already uses, so every level can be checked against its source. | 130 |

## 9 · Coverage and roadmap

| Piece | Text | Max |
|---|---|---|
| Eyebrow | Coverage | 20 |
| H2 | What it covers today and what's next | 50 |

## 10 · Footer

| Piece | Text | Max |
|---|---|---|
| Line 1 | vuln-sentinel · open source (Apache-2.0) · free feed, the same for everyone | 90 |
| Line 2 | Data from the CVE Program, CISA, FIRST, GitHub and OpenSSF. Attributions in NOTICE. | 90 |
| Links | Repository · Feed · Public key · Source status | — |

## 5-second test

| Question | Takeaway | Where |
|---|---|---|
| What is this? | A list of vulnerabilities to patch first. | H1 |
| Why should I care? | Of ~530 a day, only a few need action. | Lead and figures strip |
| Is there anything today? | Yes or no, and how many. | Strip: "need action" |
| Can I trust it? | It's signed and timestamped. | Strip: "last signed publication" |
| What do I do now? | See today's alerts. | Primary button |

Must **not** take away: that vuln-sentinel knows their assets, scans their network, or that
"everything is fine" when a source is down.
