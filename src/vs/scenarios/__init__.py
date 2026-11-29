"""Catálogo de escenarios reales (`eval/scenarios/`): contrato entre el motor, el agente, el feed y
el portal.

Cada escenario es una CVE pública real con sus hechos de entrada congelados (registros de las
fuentes, con su URL y su fecha de captura) y lo que se espera de cada pieza:

- el motor de reglas (`vs.rules`): nivel, motivo, elegibilidad y si alerta;
- el agente (`vs.agent`), si le toca: nivel final y afirmaciones aceptadas o descartadas;
- el feed (`vs.feed`): si sale en `all` y en `alerts`, con qué nivel, impacto y fix;
- el portal: «Hoy», «En vivo» y el detalle, como datos que leen esas pantallas;
- y las reglas, controles, amenazas y pantallas que cubre (matriz de cobertura).

- `catalog`: carga y comprobaciones del esquema.
- `facts`: fixture → registros, con el normalizador del conector real.
- `runner`: la parte determinista (reglas y feed), la que corre en `pytest` y en la CI.
- `agent`: el escenario como caso de `vs.agent.eval` (`--model fake` en CI; `--model real` listo).
- `coverage`: la matriz `eval/COVERAGE.md`, generada y comprobada por test.
"""
