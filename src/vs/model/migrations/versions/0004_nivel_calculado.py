"""Nivel calculado de cada evaluación de reglas (VS-RULES-2). Migración aditiva.

- `rule_evaluation.computed_level`: el nivel que dan las reglas con todo lo visto, sea o no
  elegible la evaluación. `result_level` sigue siendo el del embudo (`none` si no es elegible).
  Sin él no se distingue «no elegible, mantiene su A» de «las reglas dan none». Nullable: las
  filas anteriores se quedan en NULL; no se rellenan.

Revision ID: 0004
Revises: 0003
Create Date: 2026-11-30
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision: str = "0004"
down_revision: str | None = "0003"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

alert_level = postgresql.ENUM("none", "C", "B", "A", name="alert_level", create_type=False)


def upgrade() -> None:
    op.add_column("rule_evaluation", sa.Column("computed_level", alert_level, nullable=True))


def downgrade() -> None:
    op.drop_column("rule_evaluation", "computed_level")
