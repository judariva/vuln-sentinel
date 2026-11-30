"""Todos los tipos de cada entrada del índice de cambios (VS-API-5B). Migración aditiva.

- `feed_change.types`: `text[]` con todos los tipos del cambio en orden de prioridad (1.1.0,
  `docs/feed/changes-1.x.md`). `type` sigue llevando un solo valor, el de más prioridad, y es
  siempre `types[1]`. Nullable y sin relleno: las filas anteriores se quedan en NULL y se leen como
  `[type]`; en el JSON salen sin `types`, para que las horas ya selladas no cambien de bytes.
- Una API anterior a esta migración no lee la columna: sigue con `type`, que no cambia.

Revision ID: 0005
Revises: 0004
Create Date: 2026-11-30
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision: str = "0005"
down_revision: str | None = "0004"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.add_column("feed_change", sa.Column("types", postgresql.ARRAY(sa.Text()), nullable=True))


def downgrade() -> None:
    op.drop_column("feed_change", "types")
