"""agregar descartado manual a postulaciones

Revision ID: e848e5fdf555
Revises: ba0dbf430d90
Create Date: 2026-12-23 02:33:18.565270

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa

# revision identifiers, used by Alembic.
revision: str = 'e848e5fdf555'
down_revision: Union[str, None] = 'ba0dbf430d90'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.add_column(
        'postulaciones',
        sa.Column('descartado_manual', sa.Boolean(), nullable=False, server_default=sa.false()),
    )
    op.alter_column('postulaciones', 'descartado_manual', server_default=None)


def downgrade() -> None:
    op.drop_column('postulaciones', 'descartado_manual')
