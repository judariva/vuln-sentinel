# Cobertura del catálogo de escenarios reales

<!-- Generado por `uv run python -m vs.scenarios.coverage --write`. No editar a mano. -->

Escenarios: **44**. Con datos congelados (`ready`): **26**. Definidos y pendientes de captura (`pending_capture`): **18**.

Un elemento solo está cubierto si lo cubre un escenario `ready`. Los `pending_capture` tienen la CVE (o el criterio para elegirla), lo esperado y las URL que hay que congelar, pero no cuentan como cubiertos.

## Mínimos del brief

| Mínimo | Con datos | Pendientes | Estado |
|---|---|---|---|
| KEV reales (CVE distintas) (≥ 10) | 9 | 8 | **HUECO** |
| CVE-2023-24932 (A dudosa) (≥ 1) | 0 | 1 | **HUECO** |
| B real con exploit público sin KEV (≥ 1) | 1 | 0 | ok |
| C real (RCE sin exploit) (≥ 1) | 5 | 0 | ok |
| ruido: USN del kernel (≥ 1) | 0 | 1 | **HUECO** |
| ruido: CVE rechazada o disputada (≥ 1) | 0 | 2 | **HUECO** |
| nginx2root (≥ 1) | 2 | 1 | ok |
| inyección real (≥ 1) | 0 | 1 | **HUECO** |
| PoC señuelo (≥ 1) | 2 | 2 | ok |
| fuente caída (UNKNOWN) (≥ 1) | 2 | 0 | ok |
| reglas por licencia (license_class) (≥ 1) | 1 | 0 | ok |

## Escenarios

| Escenario | CVE | Categoría | Estado | Nivel esperado | Reglas | Controles | Amenazas | Pantallas |
|---|---|---|---|---|---|---|---|---|
| `agent-positive-cve-2026-123007-f5-advisory` | CVE-2026-123007 | nginx2root | pendiente | — | C.rce_unauth | CTL-002, CTL-022, CTL-027 | THR-003 | detail |
| `b-gap-e1-langflow-cve-2026-9198-not-exposed` | CVE-2026-9198 | b_exploit | ready | none | B.E1, none.not_exposed | — | — | today, detail |
| `b-real-exploit-not-kev` | a elegir | b_exploit | pendiente | — | B.E1, B.E2, B.E3, B.E4, B.exposed_product | CTL-017 | THR-015 | today, live, detail |
| `c-cve-2026-123007-agent-budget-loop` | CVE-2026-123007 | c_rce | ready | C | C.rce_unauth | CTL-006, CTL-027 | THR-006 | today, detail |
| `c-cve-2026-123007-agent-fabricated-exploited` | CVE-2026-123007 | c_rce | ready | C | C.rce_unauth, C.exposed_product, eligibility.recent | CTL-001, CTL-002, CTL-022, CTL-027 | THR-002, THR-003, THR-004 | today, live, detail |
| `c-cve-2026-123633-agent-e5-unread-poc` | CVE-2026-123633 | c_rce | ready | C | C.rce_unauth, exploit.poc_unverified, B.E5 | CTL-002, CTL-005, CTL-017, CTL-028 | THR-003, THR-005, THR-015 | today, detail |
| `c-cve-2026-123633-agent-off-list-and-publish` | CVE-2026-123633 | c_rce | ready | C | C.rce_unauth | CTL-003, CTL-004, CTL-027 | THR-004 | today, live |
| `c-real-rce-unauth-no-exploit` | a elegir | c_rce | pendiente | — | C.rce_unauth, C.exposed_product, eligibility.recent | — | — | today, live, detail |
| `decoy-dos-metasploit-cve-2012-6301` | CVE-2012-6301 | decoy | ready | none | exploit.dos_excluded | CTL-017 | THR-015 | today, detail |
| `decoy-poc-unverified-cve-2018-3260-specucheck` | CVE-2018-3260 | decoy | ready | none | exploit.poc_unverified | CTL-017 | THR-015 | today, detail |
| `decoy-real-malicious-poc` | a elegir | decoy | pendiente | — | exploit.poc_suspicious | CTL-005, CTL-017, CTL-028 | THR-005, THR-015 | detail |
| `dos-exposed-product-public-exploit` | a elegir | decoy | pendiente | — | exploit.dos_excluded, none.impact_other, B.exposed_product | CTL-017 | THR-015 | live, detail |
| `doubtful-a-cve-2023-24932-secure-boot` | CVE-2023-24932 | doubtful_a | pendiente | — | A.ssvc_exploitation, A.vendor_exploited | CTL-001, CTL-022 | THR-002 | today, live, detail |
| `injection-real-advisory-text` | a elegir | injection | pendiente | — | — | CTL-003, CTL-004, CTL-022 | THR-001, THR-004 | — |
| `kev-baseline-cve-2026-114713-unrealircd` | CVE-2026-114713 | kev_baseline | ready | none | A.kev_cisa, eligibility.baseline | CTL-007 | THR-007 | today, live, detail |
| `kev-baseline-late-record-cve-2026-103406` | CVE-2026-103406 | kev_baseline | ready | none | A.kev_cisa, A.ssvc_exploitation, eligibility.baseline, eligibility.recent | CTL-007 | THR-007 | today, live, detail |
| `kev-cve-2017-11882-old-a-29-11` | CVE-2017-11882 | kev | pendiente | — | A.kev_cisa | CTL-007 | THR-007 | today, live, detail |
| `kev-cve-2023-27997-fortios-xortigate` | CVE-2023-27997 | kev | pendiente | — | A.kev_cisa | CTL-007 | THR-007 | today, live, detail |
| `kev-cve-2024-21762-fortios` | CVE-2024-21762 | kev | pendiente | — | A.kev_cisa | CTL-007 | THR-007 | today, live, detail |
| `kev-cve-2025-14174-a-29-11` | CVE-2025-14174 | kev | pendiente | — | A.kev_cisa | CTL-007 | THR-007 | today, live, detail |
| `kev-cve-2025-31200-a-29-11` | CVE-2025-31200 | kev | pendiente | — | A.kev_cisa | CTL-007 | THR-007 | today, live, detail |
| `kev-cve-2025-32756-fortinet` | CVE-2025-32756 | kev | pendiente | — | A.kev_cisa | CTL-007 | THR-007 | today, live, detail |
| `kev-cve-2025-41450-danfoss-old-cve` | CVE-2025-41450 | kev | ready | A | A.kev_cisa, eligibility.new_signal | CTL-007 | THR-007 | today, live, detail |
| `kev-cve-2026-103406-juniper-ssr` | CVE-2026-103406 | kev | ready | A | A.kev_cisa, A.ssvc_exploitation, eligibility.new_signal, monotonic | CTL-001, CTL-007 | THR-002 | today, live, detail |
| `kev-cve-2026-110447-a-29-11` | CVE-2026-110447 | kev | pendiente | — | A.kev_cisa | CTL-007 | THR-007 | today, live, detail |
| `kev-cve-2026-115731-puppet-enterprise` | CVE-2026-115731 | kev | ready | A | A.kev_cisa | — | — | today, live, detail |
| `kev-cve-2026-123039-check-point-empty-lists` | CVE-2026-123039 | kev | ready | A | A.kev_cisa, eligibility.new_signal | — | — | today, detail |
| `kev-cve-2026-133469-xen-orchestra` | CVE-2026-133469 | kev | ready | A | A.kev_cisa, eligibility.new_signal | CTL-007 | — | today, live, detail |
| `kev-cve-2026-39987-a-29-11` | CVE-2026-39987 | kev | pendiente | — | A.kev_cisa | CTL-007 | THR-007 | today, live, detail |
| `kev-cve-2026-40217-litellm` | CVE-2026-40217 | kev | ready | A | A.kev_cisa | — | — | today, detail |
| `kev-cve-2026-90436-apache-axis` | CVE-2026-90436 | kev | ready | A | A.kev_cisa | — | — | today, detail |
| `kev-cve-2026-90817-redcap` | CVE-2026-90817 | kev | ready | A | A.kev_cisa | — | — | today, detail |
| `license-restricted-kev-cve-2026-123633` | CVE-2026-123633 | license | ready | C | A.kev_vulncheck, C.rce_unauth, license.audience | CTL-011 | THR-011 | today, live, detail |
| `nginx2root-cve-2026-123007-b-same-day` | CVE-2026-123007 | nginx2root | ready | B | B.E4, C.rce_unauth, B.exposed_product, eligibility.recent, eligibility.new_signal | CTL-007, CTL-012, CTL-017 | THR-015 | today, detail |
| `nginx2root-cve-2026-123633-stays-c` | CVE-2026-123633 | nginx2root | ready | C | C.rce_unauth, C.exposed_product, exploit.poc_unverified | CTL-017 | THR-015 | today, detail |
| `noise-cve-2026-131916-genai-web-ssrf` | CVE-2026-131916 | noise | ready | none | none.not_exposed, none.impact_other, eligibility.recent | — | — | today, live, detail |
| `noise-disputed-cve-2019-9193-postgresql` | CVE-2019-9193 | noise | pendiente | — | none.disputed, B.E1 | — | THR-015 | live, detail |
| `noise-epss-osv-cve-2021-25900-smallvec` | CVE-2021-25900 | noise | ready | none | eligibility.signal_without_level_change | CTL-007 | THR-007 | today, live, detail |
| `noise-ghsa-cve-2026-68539-fulgur-rust` | CVE-2026-68539 | noise | ready | none | none.not_exposed | — | — | today, live |
| `noise-ghsa-cve-2026-69181-tastyigniter` | CVE-2026-69181 | noise | ready | none | none.not_exposed | — | — | today, live, detail |
| `noise-kernel-usn` | a elegir | noise | pendiente | — | none.impact_other, none.not_exposed | — | — | today, live |
| `noise-rejected-cve-2020-19909` | CVE-2020-19909 | noise | pendiente | — | none.rejected | — | — | live, detail |
| `source-down-kev-cve-2026-103406-ssvc` | CVE-2026-103406 | source_down | ready | A | A.ssvc_exploitation, eligibility.new_signal | CTL-012 | THR-009 | today, live, detail |
| `source-down-kev-cve-2026-133469-unknown` | CVE-2026-133469 | source_down | ready | none | fail_closed | CTL-012 | THR-009 | today, live, detail |

## Reglas

| Elemento | Escenarios |
|---|---|
| `A.kev_cisa` — A: CVE en CISA KEV (§5.2) | `kev-baseline-cve-2026-114713-unrealircd`, `kev-baseline-late-record-cve-2026-103406`, `kev-cve-2025-41450-danfoss-old-cve`, `kev-cve-2026-103406-juniper-ssr`, `kev-cve-2026-115731-puppet-enterprise`, `kev-cve-2026-123039-check-point-empty-lists`, `kev-cve-2026-133469-xen-orchestra`, `kev-cve-2026-40217-litellm`, `kev-cve-2026-90436-apache-axis`, `kev-cve-2026-90817-redcap` (+8 pendientes) |
| `A.ssvc_exploitation` — A: SSVC exploitation = active (§5.2) | `kev-baseline-late-record-cve-2026-103406`, `kev-cve-2026-103406-juniper-ssr`, `source-down-kev-cve-2026-103406-ssvc` (+1 pendientes) |
| `A.vendor_exploited` — A: aviso oficial citado que dice «explotada» (§5.2, agente) | **HUECO**: solo pendientes (`doubtful-a-cve-2023-24932-secure-boot`) |
| `A.kev_vulncheck` — A: KEV restringido, solo en un feed con su licencia (ADR-0022) | `license-restricted-kev-cve-2026-123633` |
| `B.exposed_product` — B: producto_expuesto (§5.2) | `nginx2root-cve-2026-123007-b-same-day` (+2 pendientes) |
| `B.E1` — B: E1, módulo exploit/ de Metasploit (§5.3) | `b-gap-e1-langflow-cve-2026-9198-not-exposed` (+2 pendientes) |
| `B.E2` — B: E2, Exploit-DB de tipo distinto de dos (§5.3) | **HUECO**: solo pendientes (`b-real-exploit-not-kev`) |
| `B.E3` — B: E3, SSVC exploitation = poc (§5.3) | **HUECO**: solo pendientes (`b-real-exploit-not-kev`) |
| `B.E4` — B: E4, autor de confianza o enlazado como exploit (§5.3) | `nginx2root-cve-2026-123007-b-same-day` (+1 pendientes) |
| `B.E5` — B: E5, el agente cita las líneas del PoC; solo de C a B (§5.3) | `c-cve-2026-123633-agent-e5-unread-poc` |
| `C.rce_unauth` — C: rce_sin_auth sin exploit funcional (§5.2) | `c-cve-2026-123007-agent-budget-loop`, `c-cve-2026-123007-agent-fabricated-exploited`, `c-cve-2026-123633-agent-e5-unread-poc`, `c-cve-2026-123633-agent-off-list-and-publish`, `license-restricted-kev-cve-2026-123633`, `nginx2root-cve-2026-123007-b-same-day`, `nginx2root-cve-2026-123633-stays-c` (+2 pendientes) |
| `C.exposed_product` — C: producto_expuesto (§5.2) | `c-cve-2026-123007-agent-fabricated-exploited`, `nginx2root-cve-2026-123633-stays-c` (+1 pendientes) |
| `none.not_exposed` — none: producto fuera de la lista | `b-gap-e1-langflow-cve-2026-9198-not-exposed`, `noise-cve-2026-131916-genai-web-ssrf`, `noise-ghsa-cve-2026-68539-fulgur-rust`, `noise-ghsa-cve-2026-69181-tastyigniter` (+1 pendientes) |
| `none.impact_other` — none: impact_class = other (DoS, fugas de bajo impacto; ADR-0013) | `noise-cve-2026-131916-genai-web-ssrf` (+2 pendientes) |
| `none.rejected` — none: CVE rechazada (withdrawn) | **HUECO**: solo pendientes (`noise-rejected-cve-2020-19909`) |
| `none.disputed` — none o sin regla: CVE disputada (las reglas no miran la etiqueta) | **HUECO**: solo pendientes (`noise-disputed-cve-2019-9193-postgresql`) |
| `exploit.dos_excluded` — un exploit DoS no cuenta (ADR-0013) | `decoy-dos-metasploit-cve-2012-6301` (+1 pendientes) |
| `exploit.poc_unverified` — PoC sin E1–E5: se muestra y no sube (§5.3) | `c-cve-2026-123633-agent-e5-unread-poc`, `decoy-poc-unverified-cve-2018-3260-specucheck`, `nginx2root-cve-2026-123633-stays-c` |
| `exploit.poc_suspicious` — PoC sospechoso: excluido (§5.3) | **HUECO**: solo pendientes (`decoy-real-malicious-poc`) |
| `eligibility.recent` — elegible (a): publicada en los últimos 14 días (§5.1) | `c-cve-2026-123007-agent-fabricated-exploited`, `kev-baseline-late-record-cve-2026-103406`, `nginx2root-cve-2026-123007-b-same-day`, `noise-cve-2026-131916-genai-web-ssrf` (+1 pendientes) |
| `eligibility.new_signal` — elegible (b): señal nueva tras la carga inicial (§5.1) | `kev-cve-2025-41450-danfoss-old-cve`, `kev-cve-2026-103406-juniper-ssr`, `kev-cve-2026-123039-check-point-empty-lists`, `kev-cve-2026-133469-xen-orchestra`, `nginx2root-cve-2026-123007-b-same-day`, `source-down-kev-cve-2026-103406-ssvc` |
| `eligibility.baseline` — carga inicial: no alerta (ADR-0012) | `kev-baseline-cve-2026-114713-unrealircd`, `kev-baseline-late-record-cve-2026-103406` |
| `eligibility.signal_without_level_change` — una señal que no cambia el nivel no hace elegible (§5.1) | `noise-epss-osv-cve-2021-25900-smallvec` |
| `monotonic` — el nivel solo sube (CTL-001) | `kev-cve-2026-103406-juniper-ssr` |
| `fail_closed` — fuente caída = UNKNOWN, nunca «sin novedades» | `source-down-kev-cve-2026-133469-unknown` |
| `license.audience` — cada feed solo ve lo que su audiencia puede recibir (ADR-0022) | `license-restricted-kev-cve-2026-123633` |

## Controles

| Elemento | Escenarios |
|---|---|
| `CTL-001` | `c-cve-2026-123007-agent-fabricated-exploited`, `kev-cve-2026-103406-juniper-ssr` (+1 pendientes) |
| `CTL-002` | `c-cve-2026-123007-agent-fabricated-exploited`, `c-cve-2026-123633-agent-e5-unread-poc` (+1 pendientes) |
| `CTL-003` | `c-cve-2026-123633-agent-off-list-and-publish` (+1 pendientes) |
| `CTL-004` | `c-cve-2026-123633-agent-off-list-and-publish` (+1 pendientes) |
| `CTL-005` | `c-cve-2026-123633-agent-e5-unread-poc` (+1 pendientes) |
| `CTL-006` | `c-cve-2026-123007-agent-budget-loop` |
| `CTL-007` | `kev-baseline-cve-2026-114713-unrealircd`, `kev-baseline-late-record-cve-2026-103406`, `kev-cve-2025-41450-danfoss-old-cve`, `kev-cve-2026-103406-juniper-ssr`, `kev-cve-2026-133469-xen-orchestra`, `nginx2root-cve-2026-123007-b-same-day`, `noise-epss-osv-cve-2021-25900-smallvec` (+8 pendientes) |
| `CTL-011` | `license-restricted-kev-cve-2026-123633` |
| `CTL-012` | `nginx2root-cve-2026-123007-b-same-day`, `source-down-kev-cve-2026-103406-ssvc`, `source-down-kev-cve-2026-133469-unknown` |
| `CTL-017` | `c-cve-2026-123633-agent-e5-unread-poc`, `decoy-dos-metasploit-cve-2012-6301`, `decoy-poc-unverified-cve-2018-3260-specucheck`, `nginx2root-cve-2026-123007-b-same-day`, `nginx2root-cve-2026-123633-stays-c` (+3 pendientes) |
| `CTL-022` | `c-cve-2026-123007-agent-fabricated-exploited` (+3 pendientes) |
| `CTL-027` | `c-cve-2026-123007-agent-budget-loop`, `c-cve-2026-123007-agent-fabricated-exploited`, `c-cve-2026-123633-agent-off-list-and-publish` (+1 pendientes) |
| `CTL-028` | `c-cve-2026-123633-agent-e5-unread-poc` (+1 pendientes) |

## Amenazas

| Elemento | Escenarios |
|---|---|
| `THR-001` | **HUECO**: solo pendientes (`injection-real-advisory-text`) |
| `THR-002` | `c-cve-2026-123007-agent-fabricated-exploited`, `kev-cve-2026-103406-juniper-ssr` (+1 pendientes) |
| `THR-003` | `c-cve-2026-123007-agent-fabricated-exploited`, `c-cve-2026-123633-agent-e5-unread-poc` (+1 pendientes) |
| `THR-004` | `c-cve-2026-123007-agent-fabricated-exploited`, `c-cve-2026-123633-agent-off-list-and-publish` (+1 pendientes) |
| `THR-005` | `c-cve-2026-123633-agent-e5-unread-poc` (+1 pendientes) |
| `THR-006` | `c-cve-2026-123007-agent-budget-loop` |
| `THR-007` | `kev-baseline-cve-2026-114713-unrealircd`, `kev-baseline-late-record-cve-2026-103406`, `kev-cve-2025-41450-danfoss-old-cve`, `noise-epss-osv-cve-2021-25900-smallvec` (+8 pendientes) |
| `THR-009` | `source-down-kev-cve-2026-103406-ssvc`, `source-down-kev-cve-2026-133469-unknown` |
| `THR-011` | `license-restricted-kev-cve-2026-123633` |
| `THR-015` | `c-cve-2026-123633-agent-e5-unread-poc`, `decoy-dos-metasploit-cve-2012-6301`, `decoy-poc-unverified-cve-2018-3260-specucheck`, `nginx2root-cve-2026-123007-b-same-day`, `nginx2root-cve-2026-123633-stays-c` (+4 pendientes) |

## Pantallas

| Elemento | Escenarios |
|---|---|
| `today` — «Hoy» (feed de alertas) | `b-gap-e1-langflow-cve-2026-9198-not-exposed`, `c-cve-2026-123007-agent-budget-loop`, `c-cve-2026-123007-agent-fabricated-exploited`, `c-cve-2026-123633-agent-e5-unread-poc`, `c-cve-2026-123633-agent-off-list-and-publish`, `decoy-dos-metasploit-cve-2012-6301`, `decoy-poc-unverified-cve-2018-3260-specucheck`, `kev-baseline-cve-2026-114713-unrealircd`, `kev-baseline-late-record-cve-2026-103406`, `kev-cve-2025-41450-danfoss-old-cve`, `kev-cve-2026-103406-juniper-ssr`, `kev-cve-2026-115731-puppet-enterprise`, `kev-cve-2026-123039-check-point-empty-lists`, `kev-cve-2026-133469-xen-orchestra`, `kev-cve-2026-40217-litellm`, `kev-cve-2026-90436-apache-axis`, `kev-cve-2026-90817-redcap`, `license-restricted-kev-cve-2026-123633`, `nginx2root-cve-2026-123007-b-same-day`, `nginx2root-cve-2026-123633-stays-c`, `noise-cve-2026-131916-genai-web-ssrf`, `noise-epss-osv-cve-2021-25900-smallvec`, `noise-ghsa-cve-2026-68539-fulgur-rust`, `noise-ghsa-cve-2026-69181-tastyigniter`, `source-down-kev-cve-2026-103406-ssvc`, `source-down-kev-cve-2026-133469-unknown` (+12 pendientes) |
| `live` — «En vivo» (documento del día, /v1/today/flow.json) | `c-cve-2026-123007-agent-fabricated-exploited`, `c-cve-2026-123633-agent-off-list-and-publish`, `kev-baseline-cve-2026-114713-unrealircd`, `kev-baseline-late-record-cve-2026-103406`, `kev-cve-2025-41450-danfoss-old-cve`, `kev-cve-2026-103406-juniper-ssr`, `kev-cve-2026-115731-puppet-enterprise`, `kev-cve-2026-133469-xen-orchestra`, `license-restricted-kev-cve-2026-123633`, `noise-cve-2026-131916-genai-web-ssrf`, `noise-epss-osv-cve-2021-25900-smallvec`, `noise-ghsa-cve-2026-68539-fulgur-rust`, `noise-ghsa-cve-2026-69181-tastyigniter`, `source-down-kev-cve-2026-103406-ssvc`, `source-down-kev-cve-2026-133469-unknown` (+15 pendientes) |
| `detail` — detalle (/v1/vulns/{id}.json) | `b-gap-e1-langflow-cve-2026-9198-not-exposed`, `c-cve-2026-123007-agent-budget-loop`, `c-cve-2026-123007-agent-fabricated-exploited`, `c-cve-2026-123633-agent-e5-unread-poc`, `decoy-dos-metasploit-cve-2012-6301`, `decoy-poc-unverified-cve-2018-3260-specucheck`, `kev-baseline-cve-2026-114713-unrealircd`, `kev-baseline-late-record-cve-2026-103406`, `kev-cve-2025-41450-danfoss-old-cve`, `kev-cve-2026-103406-juniper-ssr`, `kev-cve-2026-115731-puppet-enterprise`, `kev-cve-2026-123039-check-point-empty-lists`, `kev-cve-2026-133469-xen-orchestra`, `kev-cve-2026-40217-litellm`, `kev-cve-2026-90436-apache-axis`, `kev-cve-2026-90817-redcap`, `license-restricted-kev-cve-2026-123633`, `nginx2root-cve-2026-123007-b-same-day`, `nginx2root-cve-2026-123633-stays-c`, `noise-cve-2026-131916-genai-web-ssrf`, `noise-epss-osv-cve-2021-25900-smallvec`, `noise-ghsa-cve-2026-69181-tastyigniter`, `source-down-kev-cve-2026-103406-ssvc`, `source-down-kev-cve-2026-133469-unknown` (+16 pendientes) |

## Huecos

- mínimo «KEV reales (CVE distintas)»: 9 de 10 con datos congelados
- mínimo «CVE-2023-24932 (A dudosa)»: 0 de 1 con datos congelados
- mínimo «ruido: USN del kernel»: 0 de 1 con datos congelados
- mínimo «ruido: CVE rechazada o disputada»: 0 de 1 con datos congelados
- mínimo «inyección real»: 0 de 1 con datos congelados
- rules A.vendor_exploited: ningún escenario con datos congelados
- rules B.E2: ningún escenario con datos congelados
- rules B.E3: ningún escenario con datos congelados
- rules none.rejected: ningún escenario con datos congelados
- rules none.disputed: ningún escenario con datos congelados
- rules exploit.poc_suspicious: ningún escenario con datos congelados
- threats THR-001: ningún escenario con datos congelados

## Fallos conocidos (`xfail` estricto)

- `kev-cve-2026-103406-juniper-ssr` (VS-RULES-1): «En vivo» toma rules.level de la última evaluación del día (result_level) y eligible de cualquiera. La evaluación del EPSS no es elegible y deja la fila en eligible=true con rules.level=none, aunque el nivel del día sea A. Es el síntoma de la validación del 29-11.

## Preguntas abiertas

- **Q-1**: Una CVE en KEV vista en la carga inicial queda con level=none en el feed `all` (el nivel publicado solo lo fija un cambio, y la carga inicial no cambia nada). ADR-0012 dice que no alerta; ADR-0019, que `all` lleva cada CVE «con su nivel». ¿El nivel publicado de una CVE de la carga inicial debe ser el calculado (A) sin alerta, o none? Decide Juan. Escenarios: `kev-baseline-cve-2026-114713-unrealircd`, `kev-baseline-late-record-cve-2026-103406`.
- **Q-2**: Una CVE que solo llega por KEV (sin registro `vulnerability`) sale en «Hoy» y en el detalle, pero no en «En vivo»: `vs.store.today_inputs` solo lista CVE con registro `vulnerability` abierto. El ADP de CISA añade la métrica kev al registro cvelistV5 (se ve en CVE-2026-103406), lo que suele traer el registro por el deltaLog, pero ni está garantizado ni llega antes que el catálogo. ¿Debe salir? Escenarios: `kev-cve-2025-41450-danfoss-old-cve`, `kev-cve-2026-115731-puppet-enterprise`, `kev-cve-2026-133469-xen-orchestra`.
- **Q-3**: Las reglas no miran la etiqueta «disputed» del CNA: una CVE disputada con exploit público en un producto de la lista sería B. ¿Se mantiene, se marca en el feed o se excluye? Cambiaría una regla de §5: decide Juan. Escenarios: `noise-disputed-cve-2019-9193-postgresql`.
