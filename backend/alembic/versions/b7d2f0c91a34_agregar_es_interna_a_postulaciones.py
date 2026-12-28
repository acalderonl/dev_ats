"""agregar es_interna a postulaciones

Revision ID: b7d2f0c91a34
Revises: e848e5fdf555
Create Date: 2026-12-26

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa

revision: str = 'b7d2f0c91a34'
down_revision: Union[str, None] = 'e848e5fdf555'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.add_column(
        'postulaciones',
        sa.Column('es_interna', sa.Boolean(), nullable=False, server_default=sa.false()),
    )
    op.alter_column('postulaciones', 'es_interna', server_default=None)
    # Lo ya guardado solo se marca cuando es seguro: el formulario entregó preguntas de
    # video, o la vacante no tiene canal público y no la cargó la importación masiva.
    op.execute(
        """
        UPDATE postulaciones p
        SET es_interna = true
        FROM convocatorias c
        JOIN vacantes v ON v.id = c.vacante_id
        WHERE c.id = p.convocatoria_id
          AND (
            p.video_respuestas <> '[]'::jsonb
            OR (
              v.visible_interna AND NOT v.visible_publica
              AND NOT EXISTS (SELECT 1 FROM importacion_archivos a WHERE a.postulacion_id = p.id)
            )
          )
        """
    )


def downgrade() -> None:
    op.drop_column('postulaciones', 'es_interna')
