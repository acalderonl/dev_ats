"""agregar analisis_ia a postulaciones

Revision ID: 1ec69451aa95
Revises: 996ff359f3c9
Create Date: 2026-12-02 03:11:59.106783

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

# revision identifiers, used by Alembic.
revision: str = '1ec69451aa95'
down_revision: Union[str, None] = '996ff359f3c9'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.add_column('postulaciones', sa.Column('analisis_ia', postgresql.JSONB(astext_type=sa.Text()), nullable=True))


def downgrade() -> None:
    op.drop_column('postulaciones', 'analisis_ia')
