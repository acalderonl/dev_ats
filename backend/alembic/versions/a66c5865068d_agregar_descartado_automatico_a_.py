"""agregar descartado automatico a postulaciones

Revision ID: a66c5865068d
Revises: c681aa10a0fa
Create Date: 2026-12-11 01:19:23.202844

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa

# revision identifiers, used by Alembic.
revision: str = 'a66c5865068d'
down_revision: Union[str, None] = 'c681aa10a0fa'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.add_column(
        'postulaciones',
        sa.Column('descartado_automatico', sa.Boolean(), nullable=False, server_default=sa.false()),
    )
    op.alter_column('postulaciones', 'descartado_automatico', server_default=None)


def downgrade() -> None:
    op.drop_column('postulaciones', 'descartado_automatico')
