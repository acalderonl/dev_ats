"""vacantes: borrador/activa, visibilidad sin mixta, sin descripcion, sin programar

Reestructuracion del formulario de "crear vacante" pedida por el dueño:

- La vacante nace en **borrador**: no existe ninguna convocatoria todavia -nada que
  compartir ni publicar- hasta que se activa (`POST /vacantes/{id}/activar`), que es
  donde recien se pide la fecha limite y se crea la convocatoria 1. Lo que antes era
  `activa=True/False` pasa a ser `estado in ("activa", "inactiva")`; ninguna vacante
  existente nace en borrador retroactivamente, porque ya tienen convocatoria.
- `visibilidad` (publica/interna/mixta) se reemplaza por dos casillas independientes,
  `visible_publica` y `visible_interna`: marcar las dos es lo que antes era "mixta".
- `descripcion` se quita: la describe el cargo (mision + actividades), no la vacante.
  Donde se usaba como respaldo del texto del post, el respaldo pasa a ser la mision
  del cargo (cambio de aplicacion, no de esta migracion).
- `campos_visibles` es nuevo: que de las condiciones sale en la publicacion. Por
  defecto, todo visible, para no cambiarle el comportamiento a lo que ya estaba
  publicado.
- `post_programado_para` se quita de las convocatorias: la pantalla ya decia que
  "programar" no publicaba solo a esa hora todavia; se saca la promesa en vez de
  dejarla a medias.

Revision ID: 0011_vacante_borrador
Revises: 0010_convocatorias
Create Date: 2026-11-07

"""

from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision: str = "0011_vacante_borrador"
down_revision: Union[str, None] = "0010_convocatorias"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None

CAMPOS_VISIBLES_POR_DEFECTO = (
    '{"remuneracion": true, "jornada": true, "tipo_contrato": true, "campos_personalizados": true}'
)


def upgrade() -> None:
    # --- estado: reemplaza a `activa`. Las vacantes existentes ya pasaron por la
    # revisión de alguien (tienen convocatoria): no nacen en borrador retroactivamente.
    op.add_column("vacantes", sa.Column("estado", sa.String(length=20), nullable=True))
    op.execute("UPDATE vacantes SET estado = CASE WHEN activa THEN 'activa' ELSE 'inactiva' END")
    op.alter_column("vacantes", "estado", nullable=False, server_default="borrador")
    op.drop_column("vacantes", "activa")

    # --- visibilidad sin "mixta": dos casillas independientes.
    op.add_column("vacantes", sa.Column("visible_publica", sa.Boolean(), nullable=True))
    op.add_column("vacantes", sa.Column("visible_interna", sa.Boolean(), nullable=True))
    op.execute("UPDATE vacantes SET visible_publica = (visibilidad IN ('publica', 'mixta'))")
    op.execute("UPDATE vacantes SET visible_interna = (visibilidad IN ('interna', 'mixta'))")
    op.alter_column("vacantes", "visible_publica", nullable=False, server_default=sa.true())
    op.alter_column("vacantes", "visible_interna", nullable=False, server_default=sa.false())
    op.drop_column("vacantes", "visibilidad")

    # --- campos_visibles: nuevo, todo visible por defecto para no cambiar nada ya publicado.
    op.add_column(
        "vacantes",
        sa.Column(
            "campos_visibles",
            postgresql.JSONB(astext_type=sa.Text()),
            nullable=False,
            server_default=sa.text(f"'{CAMPOS_VISIBLES_POR_DEFECTO}'::jsonb"),
        ),
    )

    # --- descripcion: la describe el cargo, no la vacante.
    op.drop_column("vacantes", "descripcion")

    # --- programar publicación: se quita, no se cumplía.
    op.execute("UPDATE convocatorias SET post_estado = 'borrador' WHERE post_estado = 'programado'")
    op.drop_column("convocatorias", "post_programado_para")


def downgrade() -> None:
    op.add_column("convocatorias", sa.Column("post_programado_para", sa.DateTime(timezone=True), nullable=True))

    op.add_column("vacantes", sa.Column("descripcion", sa.Text(), nullable=True))
    op.execute("UPDATE vacantes SET descripcion = ''")
    op.alter_column("vacantes", "descripcion", nullable=False)

    op.add_column("vacantes", sa.Column("visibilidad", sa.String(length=20), nullable=True))
    op.execute(
        "UPDATE vacantes SET visibilidad = CASE "
        "WHEN visible_publica AND visible_interna THEN 'mixta' "
        "WHEN visible_interna THEN 'interna' "
        "ELSE 'publica' END"
    )
    op.alter_column("vacantes", "visibilidad", nullable=False, server_default="publica")
    op.drop_column("vacantes", "visible_publica")
    op.drop_column("vacantes", "visible_interna")

    op.drop_column("vacantes", "campos_visibles")

    op.add_column("vacantes", sa.Column("activa", sa.Boolean(), nullable=True))
    op.execute("UPDATE vacantes SET activa = (estado = 'activa')")
    op.alter_column("vacantes", "activa", nullable=False, server_default=sa.true())
    op.drop_column("vacantes", "estado")
