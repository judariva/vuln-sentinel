---
adr: "0033"
titulo: Kit de aplicabilidad y borradores accionables del lado del cliente
estado: propuesto
fecha: 2026-11-29
afecta: [CMP-044, CMP-045, CMP-047, CMP-022, TB-005, TB-008, CTL-014, CTL-016, CTL-030, CTL-039, CTL-040, THR-027, THR-028]
sustituye: null
---

## Contexto

H4: no hay respuesta a «¿me afecta y dónde?». H5: no hay salida accionable (ticket, runbook,
consulta de caza, cierre).

La regla 5 de `CLAUDE.md` manda que el monitor no sepa quién lo consume: publica un feed firmado y
las herramientas de cada organización lo consultan. ADR-0022 deja el multi-cliente para después de
la F4 y dice que en la v1 no se guarda ningún inventario. La aplicabilidad exige inventario. Por
tanto no puede vivir en la instancia pública.

Ya existen herramientas maduras que convierten un SBOM o una imagen en paquetes y versiones y los
cruzan con bases de vulnerabilidades: OSV-Scanner, Trivy y Grype (ADR-0036). Lo que no tienen es
el nivel por peligro de vuln-sentinel.

## Decisión

1. **Un kit que ejecuta la organización en su entorno** (CMP-044), Apache-2.0, en este repo:
   - entrada: SBOM CycloneDX o SPDX, la salida JSON de OSV-Scanner, Trivy o Grype, o un inventario
     mínimo (purl y versión);
   - lee el feed verificado (CTL-014, CTL-030) por GET (FLW-054);
   - cruza por purl y rango OSV y por alias de CVE con lo que ya encontró el escáner, y añade el
     nivel, el motivo y la ficha (ADR-0031);
   - aplica los VEX que la organización tenga y emite su propio VEX (OpenVEX o CSAF VEX) con lo que
     decida;
   - **el inventario no sale de su entorno** (TB-008, CTL-039). Sin telemetría.
2. **Borradores accionables como flujo** (CMP-045): plantillas deterministas que convierten
   coincidencia y ficha en ticket, runbook, consulta de caza y nota de cierre, como ficheros. Un
   adaptador opcional los envía a la herramienta del cliente **solo tras aprobación humana
   registrada**, con el hash del borrador (CTL-040). Un cierre exige evidencia: la versión
   observada o un VEX.
3. **Ningún agente escribe en sistemas del cliente.** Si la organización quiere un agente sobre el
   kit, lo conecta por el servidor MCP (ADR-0034) y ese agente es suyo.
4. **La instancia pública no gana ningún endpoint que acepte inventario** (CTL-016, CTL-039).
5. La prueba se hace con un **entorno ficticio** en `examples/` (regla 1 de `CLAUDE.md`).

## Alternativas descartadas

- **Aplicabilidad en la instancia pública** (subir el SBOM). Rompe la regla 5 y ADR-0022, convierte
  el monitor en custodio de inventarios y lo hace objetivo.
- **Un motor de coincidencia propio que sustituya a los escáneres.** Reinventa lo que OSV-Scanner,
  Trivy y Grype ya hacen bien. El kit se apoya en su salida.
- **Un agente que abra tickets.** Escritura en sistemas del cliente: fuera por el brief y por
  THR-028. La plantilla es determinista y la revisa un humano.
- **Solo documentación («cruza el feed con tu inventario»).** Es lo que hay hoy, y por eso H4 sigue
  abierto.

## Consecuencias

- El repo pasa a tener una pieza que corre fuera de la instancia: su CI, su versión y su
  compatibilidad con el esquema del feed (rango de versiones admitido).
- El kit es también el consumidor de referencia del contrato: si el kit no puede usar un campo, el
  campo no está bien definido.
- Métricas: no hay métricas centrales de uso (regla 5). La calidad se mide con el entorno ficticio:
  coincidencias esperadas, VEX esperado y borradores esperados.

## Evidencia

- `CLAUDE.md`, regla 5; ADR-0022, punto 6 (leídos el 2026-11-29).
- OpenVEX v0.2.0 (borrador, CC0-1.0), https://github.com/openvex/spec (consultado el 2026-11-29):
  estados `not_affected`, `affected`, `fixed`, `under_investigation`.
- CSAF 2.0, perfil `csaf_vex`, https://docs.oasis-open.org/csaf/csaf/v2.0/os/csaf-v2.0-os.md
  (2026-11-29).
- Trivy, VEX (experimental; CycloneDX, OpenVEX y CSAF), https://trivy.dev/latest/docs/supply-chain/vex/
  (2026-11-29). Grype, «OpenVEX support for filtering and augmenting scan results»,
  https://github.com/anchore/grype (2026-11-29).
