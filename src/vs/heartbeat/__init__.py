"""Latido de los jobs hacia Sentinel por la Logs Ingestion API (PLAN §11, G-7, CMP-033).

Cada job, en cada ejecución (haya hecho algo o no), envía una fila a la tabla del latido que crea y
nombra la plataforma: job, resultado, fuentes en UNKNOWN y coste de IA del día. Las reglas (sin
latido correcto de un job más allá de su umbral, 25 min para `ingest`; una fuente en UNKNOWN más de
2 h) leen esa tabla; crearlas es de la plataforma (G-7), no de este código. Las columnas son el
contrato v1 de la plataforma (`tests/fixtures/heartbeat/contract-v1.yaml`).
"""

from vs.heartbeat.beat import JOBS, Heartbeat, Outcome, emit
from vs.heartbeat.client import (
    FakeHeartbeatClient,
    HeartbeatClient,
    HeartbeatConfigError,
    HeartbeatError,
    LogsIngestionClient,
    ManagedIdentityTokenProvider,
    client_from_env,
)

__all__ = [
    "JOBS",
    "FakeHeartbeatClient",
    "Heartbeat",
    "HeartbeatClient",
    "HeartbeatConfigError",
    "HeartbeatError",
    "LogsIngestionClient",
    "ManagedIdentityTokenProvider",
    "Outcome",
    "client_from_env",
    "emit",
]
