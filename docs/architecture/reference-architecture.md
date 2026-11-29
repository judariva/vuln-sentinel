# Arquitectura de referencia · sistemas con agentes en vuln-sentinel

Estado: **propuesta** (2026-11-29). Las decisiones están en los ADR 0030 a 0036, todos en estado
«propuesto». Las piezas nuevas están en `architecture.yaml` con `status: planned`. Nada de esto
cambia el código ni un ADR aceptado. Decide Juan.

Solo referencia IDs de `architecture.yaml`.

## 1. El patrón en una frase

**Flujo determinista por defecto. Un agente solo donde hay que leer texto no estructurado para
completar un hecho, con un rol por agente, un bucle acotado, herramientas mínimas de lectura, una
salida con esquema y citas que verifica el código. Lo que decide (nivel, publicación, escritura)
nunca lo decide el modelo.**

Tres reglas lo concretan:

1. **El nivel es aritmética.** Las reglas A/B/C (CMP-021) y su auditor (CMP-041) son código. La IA
   solo puede subir el nivel, y solo con las pruebas que admite CTL-022 (CTL-001).
2. **El agente completa, no decide.** Investigador, remediación y auditor producen expedientes,
   fichas y diagnósticos. Lo que cambia algo fuera del expediente es código o una persona.
3. **Lo que es del cliente se queda en el cliente.** Aplicabilidad, borradores e integraciones
   corren en el entorno de la organización (TB-008). El monitor publica y no sabe quién lo lee.

## 2. Qué es flujo y qué es agente

| Pieza | Tipo | Por qué |
|---|---|---|
| Ingesta y normalización (CMP-020, CMP-024) | flujo | formatos estructurados (JSON, CSV, CVE 5.x); fail-closed |
| Reglas A/B/C, carga inicial, monotonía (CMP-021) | flujo | tiene que ser reproducible y probable con propiedades |
| Auditoría del motor (CMP-041) | flujo | comparar niveles es aritmética; un agente aquí tendría sesgo de confirmación |
| Feed, firma, documento del día (CMP-022, CMP-023) | flujo | contrato y criptografía |
| Ficha de remediación con CSAF, OSV o GHSA presentes | flujo | el dato ya viene estructurado (ADR-0031) |
| **Investigador** de B y C (CMP-031) | **agente** | leer avisos y PoC en texto libre, decidir qué leer después |
| **Remediación** de A sin ficha determinista (CMP-040) | **agente** | la versión que corrige y la mitigación suelen estar solo en prosa |
| **Auditor** de discrepancias (CMP-042) | **agente** | acortar el diagnóstico de una discrepancia leyendo muchas filas; no decide |
| Redacción social (ADR-0017) | llamada única con esquema | no hay que decidir pasos: plantilla + modelo pequeño |
| Borradores accionables (CMP-045) | flujo (plantilla) | ticket, runbook y cierre salen de campos de la ficha |
| Aplicabilidad (CMP-044) | flujo, en el cliente | cruce por purl, rango y alias; los escáneres ya existen |
| Laboratorio (CMP-046) | flujo, diferido | si llega, el modelo no lo controla: lo pide Juan por CVE |

## 3. Contexto (C4, nivel 1)

```mermaid
flowchart LR
  juan["Juan<br/>operador y aprobador"]
  org["Organización consumidora<br/>herramientas y agentes propios"]
  src["Fuentes públicas<br/>CVE, KEV, EPSS, GHSA, OSV,<br/>exploits, CSAF, nuclei-templates"]
  llm["Proveedor del modelo<br/>Claude (ADR-0009)"]
  social["Herramienta de redes<br/>(ADR-0017)"]
  watch["Vigilante externo<br/>GitHub Actions"]

  subgraph vs["vuln-sentinel (instancia)"]
    core["Monitor<br/>ingesta, reglas, agentes, feed firmado"]
  end

  src -- "GET, datos no confiables (TB-003)" --> core
  core -- "llamadas con contenido delimitado (TB-003)" --> llm
  core -- "feed firmado, solo GET (TB-001, TB-005)" --> org
  juan -- "aprobaciones, veredictos (Access)" --> core
  core -- "post aprobado" --> social
  watch -- "comprueba firma y frescura (TB-001)" --> core
```

La organización consumidora nunca envía nada al monitor. Lo que hace con el feed pasa en su
entorno (sección 5).

## 4. Contenedores (C4, nivel 2) y fronteras de confianza

```mermaid
flowchart TB
  subgraph internet["Internet"]
    SRC["Fuentes públicas<br/>SRC-001…017"]
    LLM["Modelo<br/>CMP-009"]
    WATCH["Vigilante externo<br/>CMP-013"]
  end

  subgraph edge["Borde Cloudflare · TB-001"]
    EDGE["DNS, WAF, Access<br/>CMP-011"]
  end

  subgraph origin["Origen Azure · TB-002 (solo por Tunnel CMP-010)"]
    API["API + portal<br/>CMP-002, CMP-001"]
    subgraph jobs["Container Apps Jobs"]
      ING["ingest<br/>CMP-003: conectores CMP-020/024<br/>reglas CMP-021"]
      PUB["publish<br/>CMP-005: feed CMP-022, firma CMP-023<br/>auditor determinista CMP-041"]
      DAY["daily<br/>CMP-006 (+ CMP-041)"]
      subgraph agents["investigate · CMP-004 · arnés CMP-031 · TB-003"]
        INV["rol investigador<br/>B y C"]
        REM["rol remediación<br/>CMP-040 · A"]
        AUD["rol auditor<br/>CMP-042 · discrepancias"]
      end
    end
    DB[("PostgreSQL<br/>CMP-007")]
    KV["Key Vault<br/>CMP-008"]
    HB["latido<br/>CMP-033 → CMP-012"]
  end

  subgraph lab["Laboratorio · TB-007 · DIFERIDO"]
    LAB["microVM sin red<br/>CMP-046"]
  end

  subgraph client["Entorno de la organización · TB-005 / TB-008"]
    KIT["kit de aplicabilidad<br/>CMP-044"]
    DRAFT["borradores<br/>CMP-045"]
    EXP["exportadores<br/>CMP-047"]
    MCP["servidor MCP local<br/>CMP-043"]
    CAG["agente propio de la organización"]
    INVTY[("SBOM e inventario<br/>nunca sale · TB-008")]
  end

  SRC -- "FLW-013…028, 058…060" --> ING
  ING --> DB
  DB --> PUB
  PUB -- "FLW-022 firma" --> KV
  PUB --> HB
  DB --> INV & REM & AUD
  INV & REM & AUD -- "FLW-003, 047, 051" --> LLM
  PUB -.->|discrepancia| AUD
  INV -.->|"petición manual, FLW-057"| LAB
  API --> EDGE
  WATCH --> EDGE
  EDGE -- "GET feed firmado, FLW-052/054" --> KIT
  EDGE -- "GET feed firmado" --> MCP
  INVTY --> KIT
  KIT --> DRAFT & EXP
  CAG -- "herramientas de lectura, TB-006" --> MCP
```

| Frontera | Qué separa | Controles |
|---|---|---|
| TB-001 | Internet ↔ borde | WAF, Access, CTL-015 |
| TB-002 | borde ↔ origen | Tunnel sin IP pública, CTL-008 |
| TB-003 | contenido externo ↔ agente | CTL-002…004, CTL-006, CTL-022, CTL-027, CTL-028, CTL-033 |
| TB-004 | pipeline ↔ nube | CTL-026, CTL-031 |
| TB-005 | feed ↔ entorno del consumidor | firma y huella fijada (CTL-014, CTL-030), CTL-038 |
| TB-006 | texto de terceros del feed ↔ agente del consumidor | CTL-038 |
| TB-007 | laboratorio ↔ producto e Internet | CTL-041 |
| TB-008 | inventario del cliente ↔ fuera de su entorno | CTL-039 |

## 5. Lado del cliente

El monitor publica; cada organización decide en su entorno. El repo le da tres piezas que corren
allí (ADR-0033, ADR-0034, ADR-0036):

1. **Kit de aplicabilidad** (CMP-044): SBOM o salida de OSV-Scanner, Trivy o Grype + feed
   verificado → coincidencias con nivel, motivo y ficha → VEX propio.
2. **Borradores** (CMP-045): ticket, runbook, consulta de caza y cierre como ficheros. Se envían
   solo tras aprobación humana (CTL-040).
3. **Servidor MCP local** (CMP-043): para que el agente de la organización consulte el feed sin
   reimplementar la verificación y sin tragarse como instrucciones el texto de terceros.

## 6. Roles de agente (pregunta 2)

Un arnés (CMP-031), tres roles (ADR-0030). Los tres comparten topes, delimitación de datos,
verificador de citas, esquema, trazas y `needs_human`.

| | Investigador (CMP-031) | Remediación (CMP-040) | Auditor (CMP-042) |
|---|---|---|---|
| Objetivo | confirmar si un B o C sube y completar rangos y fix | versión que corrige, mitigación y detección de una A | explicar una discrepancia del auditor determinista |
| Entrada | candidato con hechos deterministas, alcance por CVE | A sin ficha completa tras CSAF/OSV/GHSA | filas de la discrepancia (`audit_finding`, `rule_evaluation`, `signal`) |
| Herramientas | `fetch_url` (GET, alcance CTL-027), `submit_dossier` | `fetch_url` (mismo alcance), `submit_remediation` | `read_rows` (SELECT acotado), `submit_diagnosis` |
| Salida | expediente con citas | ficha con fuente y cita por dato | diagnóstico con citas a ids de fila |
| Qué puede cambiar | subir el nivel según CTL-022 y CTL-028 | solo la ficha; nunca el nivel (CTL-034) | nada; va a la cola de Juan (CTL-037) |
| Evaluación | `eval/cases/` + escenarios reales (VS-EVAL-1) | fix inventado, fix de otra rama, mitigación sin cita, CSAF presente | mutantes del motor, discrepancia falsa, cita a fila inexistente |
| Coste (sub-tope) | ≤ 0,95 USD/día | ≤ 0,40 USD/día | ≤ 0,15 USD/día |
| Controles nuevos | CTL-033 | CTL-033, CTL-034, CTL-035 | CTL-033, CTL-037 |
| Amenazas nuevas | — | THR-024 | THR-030 |

**D13 se reformula** como «un rol por agente acotado, sobre un solo arnés» (ADR-0030). Juan decide;
`CLAUDE.md` no se cambia hasta entonces.

### Contraste de la propuesta de partida

| # | Propuesta | Veredicto | Corrección |
|---|---|---|---|
| 1 | Conectar el investigador | **Sí, pero no primero** | Con el motor dando `none`, no hay candidatos B ni C: el investigador no tendría entrada. Orden: motor corregido → auditor determinista → evaluación real → investigador |
| 2 | Ficha de remediación para las A, sin tocar el nivel | **Sí, corregida** | Primero flujo (CSAF, OSV, GHSA, CNA); el agente solo rellena huecos. La misma ficha vale para B y C desde el expediente |
| 3 | Auditor del motor, determinista primero y agente en las discrepancias | **Sí, reforzada** | Segunda implementación independiente de las reglas, no reutilizar el motor; el agente solo diagnostica |
| 4 | Kit de aplicabilidad del lado del cliente | **Sí** | Apoyado en OSV-Scanner, Trivy y Grype, con VEX como salida; más el servidor MCP local |
| 5 | Borradores accionables con aprobación humana | **Sí, corregida** | No es un agente: plantillas deterministas desde la ficha. Viven en el kit, no en el monitor |
| — | Fuera: chat y agentes con escritura en el cliente | **Confirmado** | Y fuera también, por ahora, ejecutar PoC (ADR-0035) |

## 7. MCP (pregunta 3)

- **Servidor MCP de vuln-sentinel: sí, de solo lectura y ejecutado por el consumidor** (stdio). Un
  servidor alojado que «verifica la firma» obligaría a fiarse del servidor, que es justo lo que la
  firma evita (ADR-0034).
- **Herramientas internas: siguen siendo propias.** Dos herramientas en el mismo proceso, con el
  alcance por CVE calculado en código. MCP no aporta nada sin otro consumidor.
- **Riesgos**: inyección por el texto del feed (THR-025), servidor o versión suplantados
  (THR-026) y autenticación (stdio sin OAuth; el acceso al feed es el del consumidor). Controles:
  CTL-038 y la procedencia firmada del paquete.

## 8. Laboratorio (pregunta 4)

**Más adelante, con condiciones** (ADR-0035). Solo aportaría un «E6: reproducido», de C a B como
E5. A no cambia: reproducir en un laboratorio no es explotación activa. Exige microVM sin red,
fuera de la suscripción del producto, activación manual por CVE y datos de 30 días que muestren que
compensa. CTL-005 sigue vigente sin excepciones. **Nunca contra sistemas de terceros.**

## 9. Ecosistema (pregunta 5)

Resumen de ADR-0036: nuclei-templates como señal de detección, sin nivel; Vulnrichment de respaldo;
CSAF como primera fuente de la ficha; VEX como formato del kit; OSV-Scanner, Trivy y Grype como
herramientas del kit; Dependency-Track, DefectDojo, MISP y OpenCTI como destinos de los
exportadores del kit, nunca operados por el monitor.

## 10. Huecos del 2026-11-29 y respuesta

| Hueco | Respuesta | ADR |
|---|---|---|
| H1: las A llegan sin fix ni mitigación | ficha de remediación, primero determinista | 0031 |
| H2: nadie verifica el motor | auditor determinista independiente + rol auditor | 0032 |
| H3: no hay evaluación real | escenarios reales (VS-EVAL-1) como contrato de cada rol | 0030 |
| H4: no hay aplicabilidad | kit del lado del cliente + MCP local | 0033, 0034 |
| H5: no hay salida accionable | borradores deterministas con aprobación | 0033 |

## 11. Mapa a CCAR-F

Una línea por concepto: dónde se aplica en el producto.

| Concepto | Dónde |
|---|---|
| Flujo frente a agente | sección 2: reglas, auditor, feed y borradores son flujo; solo leer prosa es agente (ADR-0030) |
| Un bucle acotado por rol | arnés único de CMP-031 con roles investigador, remediación y auditor; topes de CTL-006 y sub-topes de CTL-033 |
| Herramientas mínimas | dos herramientas por rol (`fetch_url` o `read_rows` y una de entrega); ninguna de escritura (CTL-003) |
| MCP para exponer o consumir | expone el feed con un servidor local de solo lectura (CMP-043); no se consume MCP dentro del monitor (ADR-0034) |
| Gestión de contexto | un candidato por ejecución, contexto nuevo; hechos deterministas primero; `max_tool_chars` de 20.000; el expediente es la memoria; el auditor solo ve las filas de la discrepancia |
| Evaluación como contrato | conjunto de evaluación por rol en CI; un rol sin evaluación no arranca (CTL-033); escenarios reales compartidos con el motor y el auditor |
| Humano en el bucle y `needs_human` | topes, citas no verificables, contradicciones de la ficha y E5 indecidible acaban en `needs_human`; publicación social, bajadas de nivel, laboratorio y envío de borradores los aprueba una persona |
| Fronteras de confianza ante la inyección | TB-003 dentro del monitor (`<external_content>`, CTL-003); TB-006 hacia los agentes de los consumidores (CTL-038); la salida del modelo nunca llega a una decisión sin pasar por código (CTL-001, CTL-022, CTL-034) |
| Salida estructurada | `DOSSIER_SCHEMA` y los esquemas de ficha y diagnóstico, validados otra vez en código |
| Mínimo privilegio | dominios por CVE (CTL-027); SELECT acotado para el auditor; el kit solo hace GET al feed (CTL-039) |
| Observabilidad de agentes | trazas GenAI (CMP-014), `ai_call` por rol, coste por rol y día, latido con estado del auditor |

## 12. Cierre como producto (pregunta 6)

Lo que falta y su orden están en `docs/roadmap-producto.md`.
