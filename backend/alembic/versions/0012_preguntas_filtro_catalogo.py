"""preguntas filtro: de cargo-scoped a catálogo compartido

Hasta aquí cada pregunta filtro vivía pegada a un cargo (`cargo_id` en la propia fila):
escribirla de nuevo en otro cargo creaba una fila repetida, sin ninguna relación entre
ellas. Igual que pasó con competencias (migración 0003), se separa en un catálogo
(`preguntas_filtro`, ahora sin `cargo_id`) y una tabla puente (`cargo_preguntas_filtro`)
que dice qué cargos la usan y en qué orden. Así una pregunta se escribe una vez y se
reutiliza, con el mismo buscador-con-sugerencias que ya tienen las competencias.

`pregunta_normalizada` (sin tildes, en minúsculas) es la que evita duplicados y la que
usa la búsqueda por parecido (trigramas, ya activados desde 0003).

Si dos cargos ya tenían, antes de esta migración, una pregunta con el mismo texto
normalizado (algo que hoy no se podía evitar), se funden en una sola fila de catálogo
y los dos cargos quedan apuntando a ella.

Revision ID: 0012_preguntas_filtro_catalogo
Revises: 0011_vacante_borrador
Create Date: 2026-11-07

"""
from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op

from app.core.utils import normalizar

revision: str = "0012_preguntas_filtro_catalogo"
down_revision: Union[str, None] = "0011_vacante_borrador"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    conn = op.get_bind()

    op.add_column("preguntas_filtro", sa.Column("pregunta_normalizada", sa.String(length=300), nullable=True))
    op.add_column(
        "preguntas_filtro", sa.Column("activo", sa.Boolean(), server_default=sa.true(), nullable=False)
    )

    filas = conn.execute(sa.text("SELECT id, pregunta FROM preguntas_filtro")).fetchall()
    for fila in filas:
        conn.execute(
            sa.text("UPDATE preguntas_filtro SET pregunta_normalizada = :n WHERE id = :id"),
            {"n": normalizar(fila.pregunta)[:300], "id": fila.id},
        )
    op.alter_column("preguntas_filtro", "pregunta_normalizada", nullable=False)

    op.create_table(
        "cargo_preguntas_filtro",
        sa.Column("cargo_id", sa.Integer(), sa.ForeignKey("cargos.id", ondelete="CASCADE"), primary_key=True),
        sa.Column(
            "pregunta_filtro_id",
            sa.Integer(),
            sa.ForeignKey("preguntas_filtro.id", ondelete="CASCADE"),
            primary_key=True,
        ),
        sa.Column("orden", sa.Integer(), server_default="0", nullable=False),
    )
    conn.execute(
        sa.text(
            "INSERT INTO cargo_preguntas_filtro (cargo_id, pregunta_filtro_id, orden) "
            "SELECT cargo_id, id, (ROW_NUMBER() OVER (PARTITION BY cargo_id ORDER BY id) - 1)::int "
            "FROM preguntas_filtro"
        )
    )

    # Fundir los que ya compartían texto normalizado entre cargos distintos, antes de
    # que existiera el catálogo que lo impide.
    duplicados = conn.execute(
        sa.text(
            "SELECT array_agg(id ORDER BY id) AS ids FROM preguntas_filtro "
            "GROUP BY pregunta_normalizada HAVING count(*) > 1"
        )
    ).fetchall()
    for fila in duplicados:
        principal, *resto = fila.ids
        for duplicado in resto:
            conn.execute(
                sa.text(
                    "UPDATE cargo_preguntas_filtro SET pregunta_filtro_id = :principal "
                    "WHERE pregunta_filtro_id = :duplicado "
                    "AND cargo_id NOT IN ("
                    "  SELECT cargo_id FROM cargo_preguntas_filtro WHERE pregunta_filtro_id = :principal"
                    ")"
                ),
                {"principal": principal, "duplicado": duplicado},
            )
            conn.execute(
                sa.text("DELETE FROM cargo_preguntas_filtro WHERE pregunta_filtro_id = :duplicado"),
                {"duplicado": duplicado},
            )
            conn.execute(sa.text("DELETE FROM preguntas_filtro WHERE id = :duplicado"), {"duplicado": duplicado})

    op.drop_constraint("preguntas_filtro_cargo_id_fkey", "preguntas_filtro", type_="foreignkey")
    op.drop_column("preguntas_filtro", "cargo_id")

    op.create_unique_constraint("uq_pregunta_filtro_normalizada", "preguntas_filtro", ["pregunta_normalizada"])
    op.create_index(
        "ix_preguntas_filtro_trgm",
        "preguntas_filtro",
        ["pregunta_normalizada"],
        postgresql_using="gin",
        postgresql_ops={"pregunta_normalizada": "gin_trgm_ops"},
    )


def downgrade() -> None:
    conn = op.get_bind()

    op.drop_index("ix_preguntas_filtro_trgm", table_name="preguntas_filtro")
    op.drop_constraint("uq_pregunta_filtro_normalizada", "preguntas_filtro", type_="unique")

    op.add_column("preguntas_filtro", sa.Column("cargo_id", sa.Integer(), nullable=True))
    conn.execute(
        sa.text(
            "UPDATE preguntas_filtro SET cargo_id = ("
            "  SELECT cargo_id FROM cargo_preguntas_filtro"
            "  WHERE pregunta_filtro_id = preguntas_filtro.id ORDER BY cargo_id LIMIT 1"
            ")"
        )
    )
    # Una pregunta que ningún cargo usaba ya no tiene a quién pertenecer: se pierde al
    # volver al modelo viejo, que no admite preguntas sin cargo.
    conn.execute(sa.text("DELETE FROM preguntas_filtro WHERE cargo_id IS NULL"))
    op.alter_column("preguntas_filtro", "cargo_id", nullable=False)
    op.create_foreign_key(
        "preguntas_filtro_cargo_id_fkey", "preguntas_filtro", "cargos", ["cargo_id"], ["id"], ondelete="CASCADE"
    )

    op.drop_table("cargo_preguntas_filtro")
    op.drop_column("preguntas_filtro", "activo")
    op.drop_column("preguntas_filtro", "pregunta_normalizada")
