from sqlalchemy import Boolean, ForeignKey, Integer, String, Text
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.core.database import Base


class PreguntaFiltro(Base):
    """Una pregunta filtro, en un catálogo compartido entre cargos.

    Igual que las competencias: se escribe una vez y se reutiliza, en vez de que cada
    cargo tenga su propia copia del mismo texto. `pregunta_normalizada` (sin tildes,
    minúsculas) es contra lo que se compara para no duplicar, y lo que usa la búsqueda
    por parecido (trigramas).
    """

    __tablename__ = "preguntas_filtro"

    id: Mapped[int] = mapped_column(primary_key=True)
    pregunta: Mapped[str] = mapped_column(Text, nullable=False)
    pregunta_normalizada: Mapped[str] = mapped_column(String(300), nullable=False, unique=True)
    tipo_respuesta: Mapped[str] = mapped_column(String(50), nullable=False)
    opciones: Mapped[list[str] | None] = mapped_column(JSONB, nullable=True)
    # Libre, no un enum de base de datos: el frontend sugiere una lista corta (Aptitud,
    # Experiencia Laboral, Formación, Remuneración, Idioma) pero agregar una categoría
    # nueva no debe pedir una migración.
    categoria: Mapped[str | None] = mapped_column(String(50), nullable=True)
    es_eliminatoria: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    respuesta_correcta: Mapped[str | None] = mapped_column(Text, nullable=True)
    activo: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)

    cargos: Mapped[list["CargoPreguntaFiltro"]] = relationship(back_populates="pregunta_filtro")


class CargoPreguntaFiltro(Base):
    """Qué cargos usan una pregunta filtro, y en qué orden se muestra para cada uno."""

    __tablename__ = "cargo_preguntas_filtro"

    cargo_id: Mapped[int] = mapped_column(Integer, ForeignKey("cargos.id", ondelete="CASCADE"), primary_key=True)
    pregunta_filtro_id: Mapped[int] = mapped_column(
        Integer, ForeignKey("preguntas_filtro.id", ondelete="CASCADE"), primary_key=True
    )
    orden: Mapped[int] = mapped_column(Integer, default=0, nullable=False)

    cargo: Mapped["Cargo"] = relationship(back_populates="preguntas_filtro")  # noqa: F821
    pregunta_filtro: Mapped["PreguntaFiltro"] = relationship(back_populates="cargos")
