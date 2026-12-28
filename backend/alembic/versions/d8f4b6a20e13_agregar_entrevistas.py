"""agregar entrevistas

Revision ID: d8f4b6a20e13
Revises: c3a9e1d47b58
Create Date: 2026-12-27

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

revision: str = 'd8f4b6a20e13'
down_revision: Union[str, None] = 'c3a9e1d47b58'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.create_table(
        'entrevistas',
        sa.Column('id', postgresql.UUID(as_uuid=True), primary_key=True),
        sa.Column(
            'postulacion_id',
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey('postulaciones.id', ondelete='CASCADE'),
            nullable=False,
        ),
        sa.Column('entrevistador_id', postgresql.UUID(as_uuid=True), sa.ForeignKey('usuarios.id'), nullable=False),
        sa.Column('fecha_hora', sa.DateTime(timezone=True), nullable=False),
        sa.Column('agendada_por', postgresql.UUID(as_uuid=True), sa.ForeignKey('usuarios.id'), nullable=False),
        sa.Column('creado_en', sa.DateTime(), server_default=sa.func.now(), nullable=False),
    )
    op.create_index('ix_entrevistas_postulacion_id', 'entrevistas', ['postulacion_id'], unique=True)
    op.create_index('ix_entrevistas_entrevistador_id', 'entrevistas', ['entrevistador_id'])


def downgrade() -> None:
    op.drop_table('entrevistas')
