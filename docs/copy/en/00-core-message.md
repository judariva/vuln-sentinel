# Core message · vuln-sentinel (en)

English adaptation of [00-mensaje-base.md](../00-mensaje-base.md). Same figures, same
[glossary](../glosario.md). `[V…]` = live API figure (table in the Spanish source).

---

## SEO

- **Title (≤ 60):** Prioritize exploited vulnerabilities | vuln-sentinel
- **Meta description (≤ 155):** Free, signed feed of CVEs prioritized by real-world exploitation,
  public exploits and exposure. Evidence and fixed version included. OSV format.
- **H1:** Exploited vulnerabilities: what to prioritize today
- **H2:** How CVEs are prioritized · Levels and timeframes · Standards · What you can verify ·
  Coverage and roadmap · How to use the feed
- **Terms that must appear verbatim:** vulnerability prioritization · vulnerability management ·
  exploited vulnerabilities · known exploited vulnerabilities · CISA KEV · SSVC · EPSS · public
  exploit · vulnerability feed · CVE alerts · fixed version · OSV format · patch prioritization.

---

## First screen

# Exploited vulnerabilities: what to prioritize today

vuln-sentinel reviews every published CVE and flags the ones to look at first: those being
exploited, and those with a public exploit in products that are usually internet-facing. Each
record carries the evidence and, when the source provides it, the fixed version. The feed is free,
signed and in OSV format.

| Last 30 days (2026-10-30 to 2026-11-29) | |
|---|---|
| CVEs published | **16,006** `[V1]` |
| Daily average | **~530** `[V2]` |
| In CISA KEV (known exploited) | **29**, 1.8 per 1,000 `[V3]` |
| In products that are usually internet-facing | **683** (4.3%) |

---

## Why prioritization matters

- **~530 new CVEs a day.** You have to decide which to review first.
- **A CVSS score does not confirm active exploitation.** In 30 days, 29 of 16,006 CVEs were
  listed in CISA KEV (known exploitation).
- **Sources don't always state the fixed version**, and each uses its own format and scale.

Prioritizing only by publication date or by CVSS can delay the review of an exploited CVE.

## How CVEs are prioritized

| Without prioritization | With vuln-sentinel |
|---|---|
| ~530 CVEs a day, unsorted | Only those that meet the A, B or C criteria, with a timeframe |
| Sorted by CVSS | Sorted by exploitation, public exploit and exposure |
| Hunting for the fixed version advisory by advisory | Affected ranges and fixed version in the record, when available |
| Trusting whoever forwards the advisory | Every publication signed and verifiable |
| A source outage goes unnoticed | The source is flagged, and anything depending on it shows as "no data" |

## Levels and timeframes

| Level | Criteria | Suggested timeframe |
|---|---|---|
| **A · Exploited** | In CISA KEV, SSVC `exploitation = active`, or an official advisory confirms exploitation (verified citation) | Today |
| **B · Public exploit** | Public exploit or PoC (Metasploit, Exploit-DB, trusted author or SSVC `poc`) + RCE, authentication bypass or arbitrary read/write (never DoS only) + product on the internet-facing list | This week |
| **C · Takeover, no known exploit** | Unauthenticated RCE (`AV:N/PR:N/UI:N`) in a product on the internet-facing list, no known public exploit | Plan |
| Everything else | In the feed and daily digest, without an alert | — |

### Who decides the level

| | What it does | What it cannot do |
|---|---|---|
| **The rules** | Decide the level. They are fixed and public: the same data always gives the same result, and anyone can read and test them. | Make up data: they only use facts from the sources. |
| **The AI** | Writes the record summary and looks for evidence: an official advisory saying "exploited", or whether a published exploit does what it claims. Every claim links to its source, and a non-AI verifier checks the quote exists. | **Lower a level.** It can only raise one, and only with a verified citation: official exploitation advisory → A; exploit proven with code lines → C to B. |

In practice: if the AI fails or is unavailable, the level stays as the rules set it. A level only
goes down by a manual, logged decision.

### Two different deadlines

| Deadline | What it is | Set by | Binding on |
|---|---|---|---|
| **vuln-sentinel timeframe** (today · this week · plan) | A recommendation based on the level | vuln-sentinel | No one. A recommendation for any organization |
| **KEV due date** (`dueDate`) | Date by which a KEV-listed CVE must be remediated | CISA, under [BOD 22-01](https://www.cisa.gov/news-events/directives/bod-22-01-reducing-significant-risk-known-exploited-vulnerabilities) | US federal civilian agencies only. A reference for everyone else |

The record shows both, separately.

## Standards: what they are and how we use them

| Standard (body) | In one sentence | How we use it | Decides the level? |
|---|---|---|---|
| **CVE Record Format 5** (CVE Program) | The unique ID (CVE-YYYY-NNNN) and official record of each vulnerability. | The input: every new CVE arrives here, with product and versions. | No. It's the starting point. |
| **KEV** (CISA) | The US cybersecurity agency's list of vulnerabilities used in real attacks. | In KEV → A. | **Yes: A.** |
| **SSVC** (CISA) | A method to decide what to act on first. It asks "is it being exploited?" (none · PoC · active) and "how much control does it give?" (partial · total). | `active` → A. `poc` → counts as a public exploit for B. `total` → takeover impact. | **Yes: A and B.** |
| **CWE** (MITRE) | A catalog of weakness types: command injection, authentication bypass, overflow… | Separates what gives an attacker control from what only takes a service down (DoS). A DoS-only CVE never reaches B. | **Yes**, together with the CVSS vector. |
| **CVSS 3.x and 4.0** (FIRST) | A 0–10 severity score and a vector describing how the attack works. | **We never use the score.** We use the vector: "over the network, no credentials, no user action" (`AV:N/PR:N/UI:N`) is a condition for C. | The vector, yes; the score, never. |
| **EPSS** (FIRST) | Probability (0–100%) that a CVE is exploited in the next 30 days. | Shown in the record as context. | No. |
| **OSV Schema 1.9** (OpenSSF) | An open format for vulnerabilities with packages and version ranges. | The feed format. OSV tools read the standard fields (package and version ranges). Vendor products and our own data go in extra fields, which a generic tool may ignore. | No. |
| **JWS, ES256, JWKS** (IETF: RFC 7515, 7797, 7518, 7517) | The web's standard digital signature and the way to publish the key. | We sign every document. The public key is at `/.well-known/vuln-sentinel/keys.json`. | No. |
| **SLSA v1, SPDX 2.3** (OpenSSF · Linux Foundation) | Build provenance and a component list. | For the service image: you can check it was built from this repository and what's inside. | No. |
| **OWASP Top 10 for LLM 2025, MITRE ATLAS 5.6.0** | Catalogs of attacks on AI systems, such as prompt injection. | Each possible attack on the agent has a control and a CI test. | No. |

## What you can verify

| What | Today | Live (proposed) |
|---|---|---|
| **The publication is ours and unaltered** | Anyone can verify the signature with openssl or Python. 2026-11-29 validation: 165/165 signatures valid. | The browser verifies each document it loads and shows the result `[V9]`. **Not built yet.** |
| **Level A matches KEV and SSVC** | 2026-11-29 validation: 88 CVEs, 0 mismatches. | A daily job compares KEV and SSVC `active` with the feed's A alerts and publishes mismatches `[V10]`. **Not built yet.** |
| **What we miss** | Already computed: KEV additions for internet-facing products with no prior A or B alert `[V7]`. | Same, on the home page, also when it's 0. |
| **How fast we are** | Already computed: detection time `[V5]` and lead over KEV `[V6]`. | Same, with the number of cases behind it. |
| **Why a CVE has its level** | Rule and evidence in the record, linked to each source. | — |
| **The rules** | Public code, tests and decisions (ADRs), Apache-2.0. | — |

The 2026-11-29 figures are only published once that validation report is in the repository.

## What it doesn't do

- It doesn't know your assets: your tool matches the feed against your inventory.
- It doesn't scan or test systems.
- It doesn't track who uses it: no accounts, no subscriber list.

## Coverage and roadmap

| | Today | Next |
|---|---|---|
| **Sources** | cvelistV5, CISA KEV, SSVC (Vulnrichment), EPSS, GitHub Advisories, OSV, Metasploit, Exploit-DB, public PoCs on GitHub | NVD (CPE and CVSS for KEV and critical software), nuclei-templates, vendor advisories (Fortinet, Palo Alto, Cisco, MSRC, Red Hat, Siemens), CERT-EU, INCIBE-CERT (link only) |
| **Feed** | All CVEs and A/B/C alerts, signed, OSV 1.9 | Full daily snapshot; immutable hourly pages |
| **Web** | Today, Live, Trends, alert record, source status | Public access |
| **AI** | Research agent and citation verifier, evaluated in CI | In production for B and C |
| **Monitoring** | Heartbeat and external watchdog | Outage and budget alerts |
| **Distribution** | Daily digest | RSS/Atom of approved alerts; sample Teams consumer |
| **Transparency** | — | Monthly cost published `[V8]`; non-custodial Bitcoin donations |

## How to use the feed

| Channel | What for |
|---|---|
| **Web** | Today's alerts, each alert record and source status |
| **Signed feed** | Alerts or all CVEs, to match against your inventory |
| **OSV record per CVE** | `/v1/vulns/{id}.json`: affected ranges, fixed version and evidence |
| **RSS/Atom** | Coming soon |

## Fixed figures

Same as the Spanish source: 16,006 CVEs (2026-10-30 to 2026-11-29, cvelistV5), 29 in KEV (catalog
2026.11.27), 683 in internet-facing products (`scripts/measure_device_types.py`, PR #35), 88/0 and
165/165 (2026-11-29 validation, not yet published). B and C over 30 days: not measured.
