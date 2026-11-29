# Catálogo de escenarios reales

Fuente única de la que salen la evaluación del agente, los tests del motor de reglas, lo que debe
publicar el feed y lo que debe enseñar el portal (VS-EVAL-1). Cada escenario es una **CVE pública
real** con sus hechos de entrada congelados y lo que se espera de cada pieza. Es el contrato entre
el motor, el agente, el feed y el front: primero el escenario y su `expect`, luego el código.

```bash
uv run pytest tests/test_scenarios.py -rs          # parte determinista (también en la CI)
uv run python -m vs.agent.eval --model fake        # casos + escenarios que llegan al agente
uv run python -m vs.scenarios.coverage --write     # regenera eval/COVERAGE.md
uv run python -m vs.scenarios.freeze <id>          # congela un pendiente (necesita red)
```

`--model real` queda preparado y **no se ejecuta** sin `--real-config` y
`--i-know-this-costs-money` (plan en `docs/eval/G-6-plan.md`).

## Un escenario

`schema/scenario-1.json` (JSON Schema 2020-12, validado por test). Lo esencial:

| Campo | Qué es |
|---|---|
| `id`, `cve`, `category`, `status` | `id` = nombre del fichero; `status` `ready` o `pending_capture` |
| `facts[]` | Hechos de entrada: fuente, fichero congelado, `select`, `url`, `captured_at`, `license`, `observed_at` y `baseline`. Se normalizan con el **conector real** (`vs.scenarios.facts`) |
| `baselines`, `now`, `source_runs` | Reloj simulado: fin de la carga inicial por fuente, hora final y fuentes caídas (código HTTP) |
| `expect.engine` | Nivel calculado y motivo, `impact_class`, exposición, regla de exploit, elegibilidad, `result_level`, nivel publicado y alertas |
| `expect.feed` | Si sale en `all` y en `alerts`, nivel, motivo, KEV, SSVC, exploits, fix y EPSS del registro OSV |
| `expect.front` | «Hoy» (feed de alertas), «En vivo» (documento del día: `rules.level`, `level_final`) y detalle (nivel y línea de tiempo) |
| `agent` | Si le toca al agente, el guion del modelo simulado, las páginas (fragmentos reales con su fuente) y lo esperado con el modelo simulado y con el real |
| `covers` | Reglas, controles (`CTL-…`), amenazas (`THR-…`) y pantallas que cubre; alimenta la matriz |
| `known_failures` | Fallos conocidos de otra tarea: el test es `xfail(strict=True)` con su referencia |
| `capture` | En los pendientes: qué URL hay que congelar y qué guardar de cada una |

El motor y el feed son los de producción: `engine_for_feed`, `FeedPublisher.publish_from_engine` y
`build_today_flow`, con la regla de `vs.store.load_day` para «En vivo» (`rules.level` es el
`result_level` de la evaluación que resume el día, `day_evaluation`: la elegible de nivel más alto;
y solo salen CVE con registro `vulnerability`). El
candidato del agente no se escribe a mano: sale de las reglas sobre los hechos.

## Estados

- **`ready`**: los hechos están en el repo. El escenario corre en `pytest` y en la CI.
- **`pending_capture`**: está definido (CVE o criterio para elegirla, motivo, URL a congelar),
  pero sin datos. Los tests lo saltan diciendo qué falta y la matriz lo marca como hueco. No es
  un escenario real hasta pasar a `ready`.

VS-EVAL-1 se hizo **sin red** (el sandbox de la sesión denegó toda salida), así que los `ready`
usan solo datos públicos que ya estaban congelados en `tests/fixtures/` (con su URL, fecha y
licencia en `tests/fixtures/README.md` y `tests/fixtures/nginx2root/README.md`). Los demás quedan
pendientes con sus URL.

## Cómo pasar un pendiente a `ready`

1. `uv run python -m vs.scenarios.freeze <id>`: descarga las URL concretas de `capture` (solo
   hosts públicos de la lista de la tarea) a `fixtures/<id>/` con un `MANIFEST.json` (URL, fecha y
   sha256). Del catálogo KEV guarda solo la cabecera y la entrada de la CVE. Las URL que piden
   elegir (deltaLog, README) las resuelve una persona.
2. Recortar: de los avisos de fabricante, solo el fragmento mínimo citable; nunca código de PoC ni
   binarios; nada de clientes ni de la plataforma.
3. Escribir `facts` y `expect` **a mano, contra PLAN §5, antes de ejecutar el motor**. Si el
   resultado no coincide, se discute el resultado, no se copia.
4. `status: ready`, `uv run python -m vs.scenarios.coverage --write` y `pytest`.

EPSS: el conector lee el CSV diario; la API de FIRST (`api.first.org`) devuelve JSON. Para usar
una fila capturada de la API hay que convertirla a la cabecera y la fila del CSV, o añadir ese
formato a `vs.scenarios.facts`.

## Datos y licencias

Solo datos públicos: cvelistV5 (CVE Program Terms of Use), CISA KEV (CC0 1.0), EPSS (FIRST, uso
libre con atribución), GitHub Advisory Database (CC-BY 4.0, con el enlace del aviso), OSV
(licencia del registro), Metasploit (BSD-3-Clause, solo metadatos) y PoC-in-GitHub (CC0; el código
del PoC solo se enlaza). Nada de VulnCheck: el escenario de licencias usa un marcador
`restricted_placeholder` sin datos. Los registros OSV de Ubuntu y Alpine (CC-BY-SA) no se guardan.
