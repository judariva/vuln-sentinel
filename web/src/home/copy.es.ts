/**
 * Textos propios de Inicio (UI-VS-P2), en español (referencia). Viven aquí hasta que P0 los pase al
 * catálogo común; `copy.en.ts` tiene que traer las mismas claves (lo comprueba `test/home.test.tsx`).
 */
export default {
  "homeP2.flow.fromFeed": "Las alertas salen del feed de alertas firmado. Sin el documento del día no hay recuento de CVE revisadas: sale «Sin datos», nunca una cifra de ejemplo.",
  "homeP2.via.none": "Sin datos: la API todavía no ha publicado el documento del día.",
  "homeP2.figures.title": "Cifras del día",
  "homeP2.atMost": "La lista del documento del día va recortada: las cifras de A, B y C son un máximo y pueden incluir CVE retiradas.",
  "homeP2.figures.levels": "Alertas con novedad hoy, sin contar las retiradas.",
  "homeP2.figures.noCheck": "Este documento no distingue las retiradas: cifras tal como las publica, sin comprobar retiradas.",
  "homeP2.figures.withdrawn.one": "{n} retirada (CVE Program), no incluida en A, B ni C.",
  "homeP2.figures.withdrawn.other": "{n} retiradas (CVE Program), no incluidas en A, B ni C.",
  "homeP2.problem.table": "Del total de CVE revisadas hoy a las que tienen alerta",
  "homeP2.decide.eyebrow": "Cómo decide",
  "homeP2.decide.title": "El nivel sale de hechos, no de la nota CVSS",
  "homeP2.decide.lead": "Unas reglas fijas y públicas fijan el nivel con lo que dicen las fuentes: si se explota, si hay exploit público y si permite tomar el control de un producto expuesto. Con los mismos datos dan siempre el mismo resultado.",
  "homeP2.decide.ai": "El agente de IA todavía no está activo. Cuando lo esté, escribirá el resumen de la ficha y buscará pruebas; solo podrá subir un nivel, con una cita comprobada, nunca bajarlo.",
  "homeP2.decide.more": "Ver los criterios completos",
  "homeP2.out.eyebrow": "Dos salidas",
  "homeP2.out.title": "Léelo en el portal o conéctalo a tus herramientas",
  "homeP2.out.web.title": "Para leer: el portal",
  "homeP2.out.web.text": "Las alertas con novedad hoy, por urgencia, cada una con su ficha, su evidencia y la versión corregida si la fuente la da.",
  "homeP2.out.web.alerts": "Ver las alertas vigentes",
  "homeP2.out.feed.title": "Para conectar: el feed firmado",
  "homeP2.out.feed.text": "Todas las CVE con su nivel, o solo las alertas A, B y C, en formato OSV. Tu herramienta lo cruza con tu inventario; {brand} no lo ve.",
  "homeP2.out.feed.docs": "Ver la documentación",
} as const;
