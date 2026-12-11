"""preguntas filtro: categoría sugerida, y marca de "solo para postulante interno"

`categoria` es libre (no un enum de base de datos) para no tener que migrar cada vez
que se agregue una nueva — el frontend sugiere una lista corta (Aptitud, Experiencia
Laboral, Formación, Remuneración, Idioma) pero no se impone a nivel de columna.

`solo_interno` vive en la tabla de enlace (`cargo_preguntas_filtro`), no en la
pregunta: la misma pregunta del catálogo puede ser de uso general para un cargo y
exclusiva para postulante interno en otro.

Revision ID: 0016_pregunta_filtro_categoria
Revises: 0015_video_respuestas
Create Date: 2026-11-14

"""
from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op

revision: str = "0016_pregunta_filtro_categoria"
down_revision: Union[str, None] = "0015_video_respuestas"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.add_column("preguntas_filtro", sa.Column("categoria", sa.String(length=50), nullable=True))
    op.add_column(
        "cargo_preguntas_filtro",
        sa.Column("solo_interno", sa.Boolean(), server_default=sa.false(), nullable=False),
    )


def downgrade() -> None:
    op.drop_column("cargo_preguntas_filtro", "solo_interno")
    op.drop_column("preguntas_filtro", "categoria")
