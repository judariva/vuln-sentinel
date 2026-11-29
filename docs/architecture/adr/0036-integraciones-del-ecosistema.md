---
adr: "0036"
titulo: Integraciones del ecosistema; qué se suma, dónde, y qué se descarta
estado: propuesto
fecha: 2026-11-29
afecta: [CMP-020, CMP-024, CMP-044, CMP-047, SRC-010, SRC-016, SRC-017, CTL-011, CTL-013]
sustituye: null
---

## Contexto

Principio del producto: no se reinventan las fuentes ni las herramientas, se consumen. ADR-0020
(aceptado) obliga a comprobar los términos de cada fuente antes de usarla, también el uso
comercial. ADR-0033 pone la aplicabilidad del lado del cliente. Hay que decidir qué proyectos
existentes se suman y en qué lado de la frontera.

Tres papeles posibles:

- **fuente** del monitor (entra por un conector, CMP-020 o CMP-024);
- **herramienta del kit** del cliente (CMP-044), que la organización ya usa o instala;
- **destino** de los exportadores del kit (CMP-047).

## Decisión

| Proyecto | Papel | Cómo | Licencia y estado (2026-11-29) |
|---|---|---|---|
| nuclei-templates | fuente (SRC-010) | señal `detection_template` desde `cves.json` (id, CVE, severidad); **no sube nivel**; va en la ficha como «cómo comprobarlo en tus sistemas». Se mide 60 días si la plantilla llega antes que KEV antes de pensar en usarla como regla | MIT; versión v10.5.3 del 27-11; `cves.json` en la raíz (su esquema: SIN VERIFICAR) |
| nuclei (motor) | ninguno en el monitor | el monitor nunca escanea. La organización lo ejecuta en su entorno contra sus sistemas, si quiere | MIT |
| CISA Vulnrichment | fuente (SRC-016) | ya llega como ADP por cvelistV5; el repositorio, solo de respaldo | CC0-1.0; activo; sin CPE desde el 10-12-2024 |
| CSAF 2.0 de fabricante | fuente (SRC-017) | primera fuente de la ficha de remediación (ADR-0031): `remediations` y `product_status`. Licencia por fabricante: `facts_only` salvo que se compruebe otra cosa | OASIS Standard (18-11-2022; Errata 01 aprobada el 26-01-2024, solo cambia el esquema del agregador); 2.1 en Committee Specification (`cs01`) |
| VEX (OpenVEX, CSAF VEX, CycloneDX VEX) | formato del kit | el kit lee los VEX de la organización y de sus proveedores, y emite el suyo. vuln-sentinel **no emite VEX sobre nadie**: no sabe qué tiene cada uno | OpenVEX v0.2.0, borrador, CC0-1.0 |
| OSV-Scanner, Trivy, Grype | herramientas del kit | el kit lee su salida JSON y cruza por alias de CVE y por purl con el feed. No sustituye su base de datos | Apache-2.0 los tres. Trivy v0.76.2 (05-11), Grype v0.122.1 (18-11), OSV-Scanner v2.7.1 (09-11) |
| Dependency-Track | destino | exportador a VEX CycloneDX (lo importa y lo produce). Se apunta a la v5: la v4 acaba su soporte en diciembre de 2026 | Apache-2.0 |
| DefectDojo | destino | exportador al formato de importación genérico, tras leer su especificación (SIN VERIFICAR); ya tiene parsers de OpenVEX y CSAF | BSD-3-Clause; con edición Pro |
| MISP | destino, prioridad baja | feed en formato CSV o MISP JSON que el kit escribe y MISP lee por URL o fichero. No se enlaza código de MISP | AGPL-3.0; 2.5 estable |
| OpenCTI | destino, prioridad baja | bundle STIX 2.1 con objetos Vulnerability | Apache-2.0 (Community); funciones Enterprise con otra licencia |
| EPSS, Metasploit, Exploit-DB, PoC-in-GitHub, búsqueda de GitHub | fuentes, ya están | sin cambios (PLAN §4) | ya comprobadas en ADR-0020 |

**Descartado:**

- **Operar Dependency-Track, DefectDojo, MISP u OpenCTI en la plataforma del producto.** Son
  sistemas del cliente. Operarlos haría que el monitor guardara datos de clientes (regla 5).
- **Inyectar el feed como base de datos offline de OSV-Scanner.** Su modo offline espera un zip por
  ecosistema con su estructura (`osv-scalibr/{ecosystem}/all.zip`). Se puede estudiar con el
  snapshot por ecosistema de ADR-0019, pero cruzar por alias de CVE ya basta y no ata el kit a esa
  estructura interna.
- **Fuentes nuevas de PoC sin licencia comprobada** (agregadores de terceros). No entran hasta pasar
  ADR-0020.
- **VulnCheck y OpenCVE**: siguen fuera (ADR-0020; PLAN §4).

## Alternativas descartadas

- **Un conector por plataforma dentro del monitor** (empujar a DefectDojo, MISP…). Exige
  credenciales del cliente en el monitor y lo convierte en emisor de escritura en sistemas ajenos.
- **Usar la plantilla de nuclei como exploit (regla E).** Una plantilla detecta; no prueba que el
  exploit tenga el impacto del CVE (ADR-0013). Se mide antes.

## Consecuencias

- Cada fuente nueva pasa por ADR-0020 y su carga inicial (ADR-0012). Cada formato de destino se
  prueba con el entorno ficticio de ADR-0033.
- Los exportadores dependen de formatos ajenos que cambian: cada uno fija la versión del formato y
  tiene su test con un fichero de ejemplo.

## Evidencia

Consultado el 2026-11-29 (páginas oficiales; los años de algunas versiones no aparecen en GitHub y
se marcan sin año). Citas comprobadas una a una contra las páginas el mismo día, en una segunda
pasada independiente:
- nuclei-templates, https://github.com/projectdiscovery/nuclei-templates (MIT; `cves.json` y
  `cves.json-checksum.txt` en la raíz) y https://github.com/projectdiscovery/nuclei-templates/releases
  (v10.5.3, 27-11). nuclei, https://github.com/projectdiscovery/nuclei (MIT).
- Vulnrichment, https://github.com/cisagov/vulnrichment: CC0-1.0; «This project is under active
  development»; «as of December 10, 2024, CISA will no longer be adding CPE strings».
- CSAF, https://docs.oasis-open.org/csaf/csaf/v2.0/os/csaf-v2.0-os.md («OASIS Standard», 18-11-2022),
  https://docs.oasis-open.org/csaf/csaf/v2.0/csaf-v2.0.md («Errata 01», OASIS Approved Errata,
  26-01-2024; solo cambia el esquema del agregador),
  https://docs.oasis-open.org/csaf/csaf/v2.1/ (`cs01`, borradores `csd01`–`csd04` y `schema/`; sin
  `os`).
- OpenVEX, https://github.com/openvex/spec: «The OpenVEX specification is currently a draft»; CC0-1.0.
- OSV-Scanner, https://github.com/google/osv-scanner (Apache-2.0) y
  https://google.github.io/osv-scanner/usage/offline-mode/ (estructura del modo offline).
- Trivy, https://github.com/aquasecurity/trivy (Apache-2.0) y https://trivy.dev/latest/docs/supply-chain/vex/
  (VEX marcado «EXPERIMENTAL»; cuatro vías: repositorio VEX, ficheros locales, atestación VEX y
  referencia desde el SBOM. Qué formatos acepta no figura en esa página: SIN VERIFICAR).
- Grype, https://github.com/anchore/grype (Apache-2.0; «OpenVEX support for filtering and augmenting
  scan results»).
- Dependency-Track, https://github.com/DependencyTrack/dependency-track (Apache-2.0; en el README,
  la v4 llega a fin de vida en diciembre de 2026, unos 6 meses después de la v5 GA) y
  https://docs.dependencytrack.org/ («Consumes and produces CycloneDX Vulnerability Exploitability
  Exchange (VEX)»).
- DefectDojo, https://github.com/DefectDojo/django-DefectDojo («licensed under the BSD 3-Clause
  License») y https://docs.defectdojo.com/supported_tools/parsers/ (parsers de OpenVEX y CSAF;
  formato genérico en https://docs.defectdojo.com/supported_tools/parsers/generic_findings_import/,
  sin leer todavía).
- MISP, https://github.com/MISP/MISP (AGPL-3.0) y https://www.misp-project.org/feeds/ («Three
  supported feed formats»: MISP, CSV y texto libre).
- OpenCTI, https://github.com/OpenCTI-Platform/opencti (Apache-2.0; Enterprise Edition License para
  las funciones Enterprise; STIX 2.1 y TAXII 2.1).
