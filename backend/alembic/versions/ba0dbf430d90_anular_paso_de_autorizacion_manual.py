"""anular paso de autorizacion manual

Revision ID: ba0dbf430d90
Revises: 05e268e3bdec
Create Date: 2026-12-11 02:49:13.011891

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


# revision identifiers, used by Alembic.
revision: str = 'ba0dbf430d90'
down_revision: Union[str, None] = '05e268e3bdec'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    # El paso de autorización manual quedó anulado (decisión del dueño, 2026-12-11):
    # toda postulación entra directo a "postulación revisada". Esto es solo dato, no
    # esquema: lo que hubiera quedado esperando autorización pasa adelante, igual que
    # entrarían las nuevas a partir de ahora. No toca ninguna otra columna.
    op.execute(
        "UPDATE postulaciones SET estado_pipeline = 'postulacion_revisada' "
        "WHERE estado_pipeline = 'pendiente_autorizacion'"
    )


def downgrade() -> None:
    # No reversible: ya no se sabe cuáles de las que quedaron en "postulacion_revisada"
    # venían de "pendiente_autorizacion" y cuáles entraron directo después de este
    # cambio. Revertir el esquema (si lo hubiera) no requiere deshacer este dato.
    pass
