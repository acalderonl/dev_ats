"""crear verificaciones_postulante

Revision ID: c7420420da1b
Revises: 0017_preguntas_video_vacante
Create Date: 2026-11-28 03:04:26.916850

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

# revision identifiers, used by Alembic.
revision: str = 'c7420420da1b'
down_revision: Union[str, None] = '0017_preguntas_video_vacante'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.create_table(
        'verificaciones_postulante',
        sa.Column('id', sa.UUID(), nullable=False),
        sa.Column('postulacion_id', sa.UUID(), nullable=False),
        sa.Column('tipo', sa.String(length=50), nullable=False),
        sa.Column('estado', sa.String(length=20), nullable=False),
        sa.Column('tiene_hallazgo', sa.Boolean(), nullable=True),
        sa.Column('detalle', sa.Text(), nullable=True),
        sa.Column('datos_extraidos', postgresql.JSONB(astext_type=sa.Text()), nullable=True),
        sa.Column('documento_url', sa.String(length=255), nullable=True),
        sa.Column('verificado_por', sa.UUID(), nullable=True),
        sa.Column('verificado_en', sa.DateTime(timezone=True), nullable=True),
        sa.Column('creado_en', sa.DateTime(timezone=True), server_default=sa.text('now()'), nullable=False),
        sa.ForeignKeyConstraint(['postulacion_id'], ['postulaciones.id'], ondelete='CASCADE'),
        sa.ForeignKeyConstraint(['verificado_por'], ['usuarios.id']),
        sa.PrimaryKeyConstraint('id'),
    )
    op.create_index(
        op.f('ix_verificaciones_postulante_postulacion_id'),
        'verificaciones_postulante',
        ['postulacion_id'],
        unique=False,
    )


def downgrade() -> None:
    op.drop_index(op.f('ix_verificaciones_postulante_postulacion_id'), table_name='verificaciones_postulante')
    op.drop_table('verificaciones_postulante')
