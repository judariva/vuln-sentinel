/**
 * Textos que comparten varias pantallas diferidas, pero no la portada: no van en el JS inicial.
 * En español (referencia).
 */
export default {
  // -- motivos de descarte (`discard_reason`) -------------------------------------------------------
  "discard.title": "Por qué no alerta",
  "discard.alerted": "Alerta",
  "discard.rejected": "Retirada",
  "discard.not_eligible_baseline": "Carga inicial",
  "discard.not_eligible_old": "Antigua, sin novedades",
  "discard.no_product": "Sin producto",
  "discard.not_exposed": "No expuesto a Internet",
  "discard.no_impact": "Impacto insuficiente",
  "discard.no_exploit_evidence": "Sin exploit",
  "discard.other": "Otro",

  // -- estado de las fuentes ------------------------------------------------------------------------
  "source.ok": "Responde",
  "source.partial": "Parcial",
  "source.unknown": "Sin datos",

  // -- flujo de fuentes a niveles (lib/trendCharts) -------------------------------------------------
  "flow.pass": "Pasan la limpieza",
  "flow.clean": "Descartadas en la limpieza",
  "flow.sim.public": "Base pública",
  "flow.sim.vendors": "Fabricantes",
  "flow.sim.dup": "Duplicados",
  "flow.sim.noProduct": "Sin producto o versión",
  "flow.sim.noControl": "No toman el control",
  "flow.sim.noEvidence": "Sin evidencia",

  // -- recuadro de gráfico (ChartFrame) -------------------------------------------------------------
  "chart.planned.tag": "previsto",
  "chart.planned": "Previsto: {what}",
  "chart.planned.default": "la API todavía no publica este dato.",
  "chart.source.example": "Datos de ejemplo, no reales ·",
  "chart.source.simulated": "Simulado, no son datos reales ·",
  "chart.source.real": "Fuente:",
  "chart.missing": "falta en la API: {what}",
  "chart.error": "Este gráfico no se pudo mostrar. Su estado es desconocido; el resto de la pantalla sigue.",

  // -- firma ---------------------------------------------------------------------------------------
  "signature.how": "cómo comprobarla tú",
  "signature.pending": "Comprobando la firma de {what}…",
  "signature.valid": "Firma de {what} válida. Se ha comprobado en tu navegador con los datos que ves (clave <mono>{kid}</mono>). La clave sale de este mismo sitio: <how/>.",
  "signature.invalid": "La firma de {what} no es válida para los datos que ves. No te fíes de esta copia.",
  "signature.unchecked": "Firma de {what} sin comprobar. No sabemos si esta copia coincide con la publicada (<how/>).",

  // -- qué hacer con una alerta (lib/alertDo) ---------------------------------------------------------
  "alert.do.theProduct": "el producto",
  "alert.do.updateMany": "Actualiza {product} a una versión corregida: {versions}, o posterior en su rama.",
  "alert.do.update": "Actualiza {product} a {version} o posterior.",
  "alert.do.noFix": "Sin versión corregida publicada. Sigue el aviso del fabricante.",
  "alert.do.kevDue": "Fecha límite de KEV: {date} (CISA, agencias federales civiles de EE. UU.).",
  "alert.vendor.missing": "no publicado",

  // -- tipos de cambio del feed (lib/changeLabel) ------------------------------------------------------
  "change.new": "nueva",
  "change.level_up": "sube de nivel",
  "change.kev_added": "entra en KEV",
  "change.poc_added": "exploit publicado",
  "change.fix_released": "versión corregida publicada",
  "change.epss_jump": "salto de EPSS",
  "change.range_completed": "rangos completos",
  "change.withdrawn": "retirada",
  "change.updated": "actualizada",
} as const;
