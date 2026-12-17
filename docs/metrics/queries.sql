-- Consultas de las métricas principales (R5) contra el esquema real: src/vs/model/schema.py y su
-- migración de Alembic. tests/test_db.py las ejecuta contra PostgreSQL con datos sintéticos.
-- Parámetro :day = día a calcular (date, UTC). job-daily las ejecuta y guarda en metric_daily.

-- name: funnel_daily
-- Embudo del día: ingeridas → elegibles → candidatas → A/B/C.
-- Una evaluación por CVE, la misma que `vs.rules.engine.day_evaluation`: la elegible de nivel más
-- alto y, a igualdad, la última. No la última a secas: el EPSS diario vuelve a evaluar la CVE, esa
-- evaluación no es elegible y da `none`, y taparía la que subió el nivel ese día.
WITH ev AS (
    SELECT DISTINCT ON (cve_id) cve_id, eligible, exposed, impact_class, result_level
    FROM rule_evaluation
    WHERE evaluated_at >= CAST(:day AS date) AND evaluated_at < CAST(:day AS date) + 1
    ORDER BY cve_id,
             eligible DESC,
             CASE result_level WHEN 'A' THEN 3 WHEN 'B' THEN 2 WHEN 'C' THEN 1 ELSE 0 END DESC,
             evaluated_at DESC,
             id DESC
)
SELECT
    (SELECT count(*) FROM vulnerability
      WHERE NOT baseline
        AND observed_at >= CAST(:day AS date) AND observed_at < CAST(:day AS date) + 1) AS ingested,
    count(*) FILTER (WHERE eligible)                                                    AS eligible,
    count(*) FILTER (WHERE eligible AND exposed AND impact_class <> 'other')            AS candidates,
    count(*) FILTER (WHERE result_level = 'A')                                          AS level_a,
    count(*) FILTER (WHERE result_level = 'B')                                          AS level_b,
    count(*) FILTER (WHERE result_level = 'C')                                          AS level_c
FROM ev;

-- name: alerted_cves
-- Las CVE que cuenta funnel.alerted, con su nivel: la misma evaluación del día (elegible de nivel
-- más alto y, a igualdad, la última). job-daily las desglosa por fabricante y por tipo de equipo
-- (alerts.by_vendor y alerts.by_device_type, VS-API-2), así cada desglose suma lo mismo que el
-- embudo.
WITH ev AS (
    SELECT DISTINCT ON (cve_id) cve_id, result_level
    FROM rule_evaluation
    WHERE evaluated_at >= CAST(:day AS date) AND evaluated_at < CAST(:day AS date) + 1
    ORDER BY cve_id,
             eligible DESC,
             CASE result_level WHEN 'A' THEN 3 WHEN 'B' THEN 2 WHEN 'C' THEN 1 ELSE 0 END DESC,
             evaluated_at DESC,
             id DESC
)
SELECT cve_id, CAST(result_level AS text) AS level
FROM ev
WHERE result_level IN ('A', 'B', 'C')
ORDER BY cve_id;

-- name: detection_time_by_level
-- Tiempo de detección: desde que la fuente publicó el hecho que provocó el nivel hasta que
-- vuln-sentinel lo alcanzó. Si la señal no tiene hora (KEV), se usa la publicación de la CVE.
SELECT
    h.level_to AS level,
    percentile_cont(0.5)  WITHIN GROUP (ORDER BY extract(epoch FROM h.at - coalesce(s.source_published_at, v.source_published_at))) AS p50_seconds,
    percentile_cont(0.95) WITHIN GROUP (ORDER BY extract(epoch FROM h.at - coalesce(s.source_published_at, v.source_published_at))) AS p95_seconds,
    count(*) AS n
FROM alert_level_history h
JOIN alert a          ON a.alert_id = h.alert_id
JOIN vulnerability v  ON v.cve_id = a.cve_id
LEFT JOIN signal s    ON s.id = h.trigger_signal_id
WHERE h.decided_by IN ('rules', 'ai')
  AND h.at >= CAST(:day AS date) AND h.at < CAST(:day AS date) + 1
GROUP BY h.level_to;

-- name: lead_over_kev
-- Ventaja sobre KEV (R4): observed_at de la señal kev_cisa menos la primera alerta B o C.
-- KEV solo publica fecha (dateAdded): la precisión es la del sondeo (±15 min).
-- Positivo = vuln-sentinel alertó antes que la entrada en KEV.
WITH first_bc AS (
    SELECT a.cve_id, min(h.at) AS first_bc_at
    FROM alert_level_history h
    JOIN alert a ON a.alert_id = h.alert_id
    WHERE h.level_to IN ('B', 'C')
    GROUP BY a.cve_id
), kev AS (
    SELECT cve_id, min(observed_at) AS kev_observed_at
    FROM signal
    WHERE kind = 'kev_cisa' AND NOT baseline
    GROUP BY cve_id
)
SELECT
    kev.cve_id,
    extract(epoch FROM kev.kev_observed_at - first_bc.first_bc_at) / 3600.0 AS lead_hours,
    '±15 min' AS precision
FROM kev
JOIN first_bc USING (cve_id)
WHERE kev.kev_observed_at >= CAST(:day AS date) AND kev.kev_observed_at < CAST(:day AS date) + 1;

-- name: misses
-- Fallos: altas de KEV (tras la carga inicial) en productos con categoría (`category IS NOT NULL`,
-- no la lista de productos expuestos) sin alerta B o A previa.
SELECT s.cve_id, s.observed_at AS kev_observed_at
FROM signal s
WHERE s.kind = 'kev_cisa'
  AND NOT s.baseline
  AND s.observed_at >= CAST(:day AS date) AND s.observed_at < CAST(:day AS date) + 1
  AND EXISTS (
      SELECT 1 FROM affected_product p
      WHERE p.cve_id = s.cve_id AND p.category IS NOT NULL
  )
  AND NOT EXISTS (
      SELECT 1
      FROM alert_level_history h
      JOIN alert a ON a.alert_id = h.alert_id
      WHERE a.cve_id = s.cve_id
        AND h.level_to IN ('B', 'A')
        AND h.at < s.observed_at
  );

-- name: misses_eligible
-- N de V7 (`misses.eligible`): la misma población que `misses` sin la condición de alerta previa.
-- Altas de KEV del día (observed_at, tras la carga inicial) en productos con categoría.
SELECT s.cve_id, s.observed_at AS kev_observed_at
FROM signal s
WHERE s.kind = 'kev_cisa'
  AND NOT s.baseline
  AND s.observed_at >= CAST(:day AS date) AND s.observed_at < CAST(:day AS date) + 1
  AND EXISTS (
      SELECT 1 FROM affected_product p
      WHERE p.cve_id = s.cve_id AND p.category IS NOT NULL
  );

-- name: kev_coherence_a
-- V10 (VS-API-4), coherencia de A con KEV: de las A del día (la misma evaluación que
-- funnel.alerted), cuántas tienen una señal kev_cisa guardada antes del final del día.
WITH ev AS (
    SELECT DISTINCT ON (cve_id) cve_id, result_level
    FROM rule_evaluation
    WHERE evaluated_at >= CAST(:day AS date) AND evaluated_at < CAST(:day AS date) + 1
    ORDER BY cve_id,
             eligible DESC,
             CASE result_level WHEN 'A' THEN 3 WHEN 'B' THEN 2 WHEN 'C' THEN 1 ELSE 0 END DESC,
             evaluated_at DESC,
             id DESC
)
SELECT
    count(*) AS a_total,
    count(*) FILTER (WHERE EXISTS (
        SELECT 1 FROM signal s
        WHERE s.cve_id = ev.cve_id
          AND s.kind = 'kev_cisa'
          AND s.observed_at < CAST(:day AS date) + 1
    )) AS a_in_kev
FROM ev
WHERE result_level = 'A';

-- name: kev_coherence_kev
-- V10 (VS-API-4): las altas de KEV del día (primera señal kev_cisa observada ese día, sin ninguna
-- de carga inicial) con su fecha de alta en el catálogo (dateAdded) y nuestra primera A hasta el
-- final del día. first_a_at NULL = el KEV del día no salió A. job-daily calcula la ventaja en días
-- (date_added menos el día de la primera A; positivo = vuln-sentinel dio la A antes).
WITH kev AS (
    SELECT cve_id,
           min(observed_at)          AS kev_observed_at,
           bool_or(baseline)         AS any_baseline,
           min(value->>'date_added') AS date_added
    FROM signal
    WHERE kind = 'kev_cisa'
    GROUP BY cve_id
), first_a AS (
    SELECT a.cve_id, min(h.at) AS first_a_at
    FROM alert_level_history h
    JOIN alert a ON a.alert_id = h.alert_id
    WHERE h.level_to = 'A'
      AND h.at < CAST(:day AS date) + 1
    GROUP BY a.cve_id
)
SELECT kev.cve_id, kev.date_added, first_a.first_a_at
FROM kev
LEFT JOIN first_a USING (cve_id)
WHERE NOT kev.any_baseline
  AND kev.kev_observed_at >= CAST(:day AS date) AND kev.kev_observed_at < CAST(:day AS date) + 1
ORDER BY kev.cve_id;

-- name: cost_vs_donations_monthly
-- Transparencia: coste real del mes frente a lo recibido. Las donaciones van en sats; la conversión
-- a EUR, si se muestra, se hace con el precio del día de recepción y se declara como estimación.
WITH cost AS (
    SELECT date_trunc('month', day) AS month, sum(amount_eur) AS cost_eur
    FROM cost_daily
    GROUP BY 1
), don AS (
    SELECT date_trunc('month', received_at) AS month, sum(amount_sats) AS received_sats, count(*) AS donations
    FROM donation_received
    GROUP BY 1
)
SELECT
    coalesce(cost.month, don.month) AS month,
    coalesce(cost.cost_eur, 0)      AS cost_eur,
    coalesce(don.received_sats, 0)  AS received_sats,
    coalesce(don.donations, 0)      AS donations
FROM cost
FULL OUTER JOIN don ON don.month = cost.month
WHERE coalesce(cost.month, don.month) = date_trunc('month', CAST(:day AS date));

-- name: ai_blocked_downgrades
-- IA: intentos de bajar el nivel bloqueados por max(determinista, IA).
SELECT count(*) AS blocked
FROM ai_call
WHERE blocked_downgrade
  AND at >= CAST(:day AS date) AND at < CAST(:day AS date) + 1;
