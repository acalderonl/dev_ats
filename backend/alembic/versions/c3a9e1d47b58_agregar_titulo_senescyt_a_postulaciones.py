"""agregar titulo_senescyt a postulaciones

Revision ID: c3a9e1d47b58
Revises: b7d2f0c91a34
Create Date: 2026-12-27

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

revision: str = 'c3a9e1d47b58'
down_revision: Union[str, None] = 'b7d2f0c91a34'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.add_column('postulaciones', sa.Column('titulo_senescyt', postgresql.JSONB(), nullable=True))


def downgrade() -> None:
    op.drop_column('postulaciones', 'titulo_senescyt')
