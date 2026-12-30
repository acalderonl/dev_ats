"""agregar resultado_entrevista a postulaciones

Revision ID: f2b8d4e61c57
Revises: e5a7c2d90b46
Create Date: 2026-12-29

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

revision: str = 'f2b8d4e61c57'
down_revision: Union[str, None] = 'e5a7c2d90b46'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.add_column('postulaciones', sa.Column('resultado_entrevista', postgresql.JSONB(), nullable=True))


def downgrade() -> None:
    op.drop_column('postulaciones', 'resultado_entrevista')
