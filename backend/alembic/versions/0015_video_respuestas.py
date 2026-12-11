"""videorespuestas: paso 4 del formulario, solo en vacantes internas

Una a dos preguntas fijas, cada una con su video (o "omitida" si el candidato pasó
del paso). No descarta la postulación ni afecta el puntaje por sí sola — es evidencia
cualitativa de más, nunca un filtro.

Revision ID: 0015_video_respuestas
Revises: 0014_formacion_complementaria
Create Date: 2026-11-09

"""
from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision: str = "0015_video_respuestas"
down_revision: Union[str, None] = "0014_formacion_complementaria"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.add_column(
        "postulaciones",
        sa.Column("video_respuestas", postgresql.JSONB(), server_default="[]", nullable=False),
    )


def downgrade() -> None:
    op.drop_column("postulaciones", "video_respuestas")
