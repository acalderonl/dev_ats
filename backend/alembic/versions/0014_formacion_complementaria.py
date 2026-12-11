"""formación complementaria del postulante

Nueva tabla para el paso 3 del formulario: cursos, capacitaciones, talleres,
diplomados u otra formación adicional. Una fila por formación, igual que educación,
idiomas y experiencia.

Revision ID: 0014_formacion_complementaria
Revises: 0013_importacion_masiva
Create Date: 2026-11-08

"""
from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision: str = "0014_formacion_complementaria"
down_revision: Union[str, None] = "0013_importacion_masiva"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.create_table(
        "postulante_formacion_complementaria",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("orden", sa.Integer(), server_default="0", nullable=False),
        sa.Column(
            "postulante_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("postulantes.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column("tipo_formacion", sa.String(length=50), nullable=False),
        sa.Column("nombre_tematica", sa.String(length=250), nullable=False),
        sa.Column("institucion", sa.String(length=250), nullable=True),
        sa.Column("numero_horas", sa.Integer(), nullable=True),
        sa.Column("fin_mes", sa.Integer(), nullable=True),
        sa.Column("fin_anio", sa.Integer(), nullable=True),
        sa.Column("certificado_url", sa.String(length=500), nullable=True),
    )
    op.create_index(
        "ix_postulante_formacion_complementaria_postulante_id",
        "postulante_formacion_complementaria",
        ["postulante_id"],
    )


def downgrade() -> None:
    op.drop_index(
        "ix_postulante_formacion_complementaria_postulante_id",
        table_name="postulante_formacion_complementaria",
    )
    op.drop_table("postulante_formacion_complementaria")
