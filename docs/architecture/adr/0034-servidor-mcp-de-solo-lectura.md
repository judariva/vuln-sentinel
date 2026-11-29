---
adr: "0034"
titulo: Servidor MCP de solo lectura, ejecutado por el consumidor; herramientas internas propias
estado: propuesto
fecha: 2026-11-29
afecta: [CMP-031, CMP-043, CMP-044, TB-005, TB-006, CTL-003, CTL-014, CTL-030, CTL-038, THR-012, THR-025, THR-026]
sustituye: null
---

## Contexto

Las organizaciones empiezan a tener agentes propios. Hoy, para usar el feed, cada una tendría que
escribir el cliente: leer el índice, verificar la firma, fijar la clave y no tragarse como
instrucciones el texto de terceros que lleva cada registro.

MCP es el protocolo estándar para exponer capacidades a agentes. Dos preguntas:

1. ¿Tiene sentido un servidor MCP de vuln-sentinel, de solo lectura?
2. ¿Deben las herramientas internas del agente (`fetch_url`, `submit_dossier`) pasar a MCP?

## Decisión

1. **Sí al servidor MCP, pero lo ejecuta el consumidor** (CMP-043), por stdio, como paquete
   Apache-2.0 de este repo. Herramientas, todas de lectura:
   - `alerts_today`: alertas A, B y C del día con nivel y motivo;
   - `get_vuln(id)`: el registro OSV de una CVE;
   - `explain_level(id)`: `level_reason` e historial de nivel, tal como están firmados;
   - `check_applicability(purl, version)`: si la versión cae en un rango afectado, calculado en
     local con los rangos del registro.

   Cada documento se verifica con su `.jws` y la huella fijada (CTL-030) **antes** de devolverlo.
   Si no verifica, la herramienta da error, nunca datos (CTL-038).
2. **No hay servidor MCP alojado en la v1.** Un servidor alojado que «verifica la firma» no aporta
   nada: el consumidor tendría que fiarse del servidor, que es justo lo que la firma evita. Además
   el despliegue es privado (P-16) y exigiría autorización OAuth 2.1 completa. Se reconsidera
   cuando el feed sea público, y solo de lectura.
3. **Frontera ante la inyección** (TB-006, THR-025): el texto de terceros (summary, referencias,
   mitigaciones) va en campos marcados como datos no confiables; las descripciones de las
   herramientas son constantes del paquete, con su hash publicado, y nunca llevan datos del feed.
4. **Versión**: cada respuesta lleva la versión del servidor y la `X-VS-Schema` del documento. El
   servidor declara el rango de versiones del esquema que entiende y falla fuera de él.
5. **Las herramientas internas del agente siguen como herramientas propias.** Son dos, corren en
   el mismo proceso que el bucle y su alcance por CVE (CTL-027) se calcula en código justo antes de
   cada investigación. Pasarlas a MCP añade un proceso, un transporte y una frontera más sin
   ningún consumidor que las reutilice.

## Alternativas descartadas

- **Servidor MCP alojado con OAuth.** Más superficie y operación, y la verificación pierde sentido
  (ver punto 2).
- **No hacer servidor MCP.** Cada agente consumidor reescribiría la verificación, y lo normal será
  que no la haga.
- **Herramientas internas por MCP.** Sin beneficio hoy (punto 5). Se revisa si otro runtime
  necesita las mismas herramientas.
- **Exponer escritura** (veredictos, aprobaciones). Fuera: la API pública es solo GET (CTL-016).

## Consecuencias

- Riesgos que quedan: paquete suplantado o versión maliciosa (THR-026). Lo cubren la procedencia
  firmada, como la de la imagen (CTL-026), y el hash publicado de las descripciones.
- El consumidor sigue necesitando acceso al feed. Mientras sea privado (P-16), el servidor MCP solo
  sirve a quien tenga acceso autenticado; el diseño no cambia al abrirlo.
- Prueba: conformidad con la especificación fijada (2026-07-28) y los tests de CTL-038.

## Evidencia

Consultado el 2026-11-29. Citas comprobadas una a una contra las páginas el mismo día, en una
segunda pasada independiente:
- Especificación MCP 2026-07-28, https://modelcontextprotocol.io/specification/2026-07-28/basic/authorization/index.md:
  «Authorization is OPTIONAL for MCP implementations», «Implementations using an STDIO transport
  SHOULD NOT follow this specification, and instead retrieve credentials from the environment»,
  «MCP servers MUST implement OAuth 2.0 Protected Resource Metadata (RFC9728)».
- Herramientas, https://modelcontextprotocol.io/specification/2026-07-28/server/tools.md: «clients
  MUST consider tool annotations to be untrusted unless they come from trusted servers».
- Transportes, https://modelcontextprotocol.io/specification/2026-07-28/basic/transports/index.md:
  dos transportes estándar, stdio y Streamable HTTP. (Que HTTP+SSE quedó obsoleto en 2025-03-26 no
  aparece en esa página: SIN VERIFICAR.)
- Buenas prácticas, https://modelcontextprotocol.io/docs/2026-07-28/tutorials/security/security_best_practices.md:
  «MCP servers MUST NOT accept any tokens that were not explicitly issued for the MCP server».
- SDK de Python, licencia MIT, https://github.com/modelcontextprotocol/python-sdk.
