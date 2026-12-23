"""importación masiva de candidatos

Dos tablas nuevas para que un lote de archivos (PDF, Word o foto) subido de una vez
se procese en segundo plano, uno por uno, con Celery: `importaciones_masivas` (el
lote, atado a una convocatoria) e `importacion_archivos` (cada archivo del lote, con
su propio estado y su propio error si algo sale mal).

Revision ID: 0013_importacion_masiva
Revises: 0012_preguntas_filtro_catalogo
Create Date: 2026-11-08

"""
from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision: str = "0013_importacion_masiva"
down_revision: Union[str, None] = "0012_preguntas_filtro_catalogo"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.create_table(
        "importaciones_masivas",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True),
        sa.Column(
            "convocatoria_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("convocatorias.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column(
            "creado_por_id", postgresql.UUID(as_uuid=True), sa.ForeignKey("usuarios.id", ondelete="SET NULL")
        ),
        sa.Column("creado_en", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
    )
    op.create_index("ix_importaciones_masivas_convocatoria_id", "importaciones_masivas", ["convocatoria_id"])

    op.create_table(
        "importacion_archivos",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True),
        sa.Column(
            "importacion_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("importaciones_masivas.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column("orden", sa.Integer(), server_default="0", nullable=False),
        sa.Column("nombre_original", sa.String(length=255), nullable=False),
        sa.Column("ruta_archivo", sa.String(length=500), nullable=False),
        sa.Column("estado", sa.String(length=20), server_default="pendiente", nullable=False),
        sa.Column("error", sa.Text(), nullable=True),
        sa.Column(
            "postulacion_id", postgresql.UUID(as_uuid=True), sa.ForeignKey("postulaciones.id", ondelete="SET NULL")
        ),
        sa.Column("nombre_candidato", sa.String(length=300), nullable=True),
    )
    op.create_index("ix_importacion_archivos_importacion_id", "importacion_archivos", ["importacion_id"])


def downgrade() -> None:
    op.drop_index("ix_importacion_archivos_importacion_id", table_name="importacion_archivos")
    op.drop_table("importacion_archivos")
    op.drop_index("ix_importaciones_masivas_convocatoria_id", table_name="importaciones_masivas")
    op.drop_table("importaciones_masivas")
