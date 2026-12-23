"""agregar requiere_documento y documento_nivel_educacion_url

Revision ID: c681aa10a0fa
Revises: 1ec69451aa95
Create Date: 2026-12-08 01:00:39.754547

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa

# revision identifiers, used by Alembic.
revision: str = 'c681aa10a0fa'
down_revision: Union[str, None] = '1ec69451aa95'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.add_column(
        'cargo_niveles_educacion',
        sa.Column('requiere_documento', sa.Boolean(), nullable=False, server_default=sa.false()),
    )
    # El server_default solo hacía falta para rellenar las filas ya existentes; de
    # aquí en más el valor lo manda siempre el modelo (`default=False` en Python).
    op.alter_column('cargo_niveles_educacion', 'requiere_documento', server_default=None)

    op.add_column('postulaciones', sa.Column('documento_nivel_educacion_url', sa.String(length=500), nullable=True))


def downgrade() -> None:
    op.drop_column('postulaciones', 'documento_nivel_educacion_url')
    op.drop_column('cargo_niveles_educacion', 'requiere_documento')
