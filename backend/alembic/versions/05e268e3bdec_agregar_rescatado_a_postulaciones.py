"""agregar rescatado a postulaciones

Revision ID: 05e268e3bdec
Revises: a66c5865068d
Create Date: 2026-12-11 02:28:00.440161

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


# revision identifiers, used by Alembic.
revision: str = '05e268e3bdec'
down_revision: Union[str, None] = 'a66c5865068d'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.add_column(
        'postulaciones',
        sa.Column('rescatado', sa.Boolean(), nullable=False, server_default=sa.false()),
    )
    op.alter_column('postulaciones', 'rescatado', server_default=None)


def downgrade() -> None:
    op.drop_column('postulaciones', 'rescatado')
