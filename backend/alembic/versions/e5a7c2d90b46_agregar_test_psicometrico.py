"""agregar test_psicometrico a postulaciones

Revision ID: e5a7c2d90b46
Revises: d8f4b6a20e13
Create Date: 2026-12-29

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

revision: str = 'e5a7c2d90b46'
down_revision: Union[str, None] = 'd8f4b6a20e13'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.add_column('postulaciones', sa.Column('test_psicometrico', postgresql.JSONB(), nullable=True))


def downgrade() -> None:
    op.drop_column('postulaciones', 'test_psicometrico')
