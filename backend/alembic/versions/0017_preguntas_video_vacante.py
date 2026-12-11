"""reemplaza las preguntas filtro exclusivas de interno por preguntas de video por vacante

`solo_interno` (en `cargo_preguntas_filtro`) se quita: se decidió que lo exclusivo del
postulante interno no son preguntas filtro de más, sino los títulos de las preguntas
del paso 4 (videorespuesta), que ahora se configuran por vacante en vez de venir fijos
en el frontend.

Revision ID: 0017_preguntas_video_vacante
Revises: 0016_pregunta_filtro_categoria
Create Date: 2026-11-17

"""
from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision: str = "0017_preguntas_video_vacante"
down_revision: Union[str, None] = "0016_pregunta_filtro_categoria"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.drop_column("cargo_preguntas_filtro", "solo_interno")
    op.add_column(
        "vacantes",
        sa.Column("preguntas_video", postgresql.JSONB(astext_type=sa.Text()), server_default="[]", nullable=False),
    )


def downgrade() -> None:
    op.drop_column("vacantes", "preguntas_video")
    op.add_column(
        "cargo_preguntas_filtro",
        sa.Column("solo_interno", sa.Boolean(), server_default=sa.false(), nullable=False),
    )
