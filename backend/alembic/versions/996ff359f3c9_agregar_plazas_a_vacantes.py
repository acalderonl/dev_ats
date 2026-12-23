"""agregar plazas a vacantes

Revision ID: 996ff359f3c9
Revises: c7420420da1b
Create Date: 2026-12-02 02:25:37.816881

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa

# revision identifiers, used by Alembic.
revision: str = '996ff359f3c9'
down_revision: Union[str, None] = 'c7420420da1b'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    # Sin server_default a propósito: una vacante ya creada se queda en NULL ("sin
    # límite") hasta que alguien la edite y le ponga un número.
    op.add_column('vacantes', sa.Column('plazas', sa.Integer(), nullable=True))


def downgrade() -> None:
    op.drop_column('vacantes', 'plazas')
