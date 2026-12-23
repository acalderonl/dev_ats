"""Una vacante es un cargo puesto en circulación: **las condiciones del puesto**.

El título ya no se escribe: se elige el cargo y el título se copia de él al crearla.
Es una copia deliberada, no un `join`: si el título siguiera al catálogo, renombrar un
cargo cambiaría lo que ya se publicó.

Desde la migración 0010 la vacante **no lleva el ciclo**: ni fecha límite, ni estado de
proceso, ni post, ni enlace público, ni postulantes. Todo eso vive en la
**convocatoria** (`app/models/convocatoria.py`), porque una misma vacante se convoca
varias veces y cada vez tiene que quedar registrada. La vacante queda con lo que no
cambia entre convocatorias: sueldo, horario, contrato, campos y a quién puede llegar.

Desde la migración 0011:

- `estado`: nace en **borrador**, para que la revisen antes de salir. Mientras está en
  borrador no existe ninguna convocatoria —nada que compartir ni publicar—; nace recién
  al activarla (`POST /vacantes/{id}/activar`, que pide la fecha límite y crea la
  convocatoria 1). Una vez activa, se desactiva y reactiva como antes (`activa`/
  `inactiva`), sin volver a borrador.
- `activa` sigue existiendo como propiedad de solo lectura (`estado == "activa"`), para
  no reescribir todo lo que ya preguntaba "¿está activa?" en vez de comparar el estado.
- `visible_publica` / `visible_interna`: reemplazan a la antigua `visibilidad`
  (pública/interna/mixta). Son independientes a propósito: marcar las dos es lo que
  antes era "mixta", sin necesitar un tercer valor.
- `campos_visibles`: qué de las condiciones fijas (remuneración, jornada, tipo de
  contrato) sale en la publicación —portal público, post, tarjeta de LinkedIn—. El dato
  interno siempre existe para el equipo; esto solo decide si se enseña hacia afuera.
  Los campos personalizados no están aquí: cada uno lleva su propio `visible` dentro de
  `campos_personalizados`, porque los inventa quien publica uno por uno, y un
  interruptor único para todos no tendría sentido.
"""

import uuid
from datetime import datetime, time
from decimal import Decimal

from sqlalchemy import Boolean, DateTime, ForeignKey, Integer, Numeric, String, Text, Time, func
from sqlalchemy.dialects.postgresql import JSONB, UUID
from sqlalchemy.ext.hybrid import hybrid_property
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.core.database import Base

ESTADOS_VACANTE = ("borrador", "activa", "inactiva")

CAMPOS_VISIBLES_POR_DEFECTO = {
    "remuneracion": True,
    "jornada": True,
    "tipo_contrato": True,
}


class Vacante(Base):
    __tablename__ = "vacantes"

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    cargo_id: Mapped[int] = mapped_column(ForeignKey("cargos.id"), nullable=False)
    # Copia del nombre del cargo en el momento de crearla. Ver el comentario de arriba.
    titulo: Mapped[str] = mapped_column(String(200), nullable=False)

    # --- Condiciones del puesto ---
    remuneracion: Mapped[Decimal | None] = mapped_column(Numeric(12, 2), nullable=True)
    # Horas copiadas de la jornada elegida, no una clave foránea: cambiar la jornada
    # en Configuración no debe reescribir el horario de vacantes ya publicadas.
    jornada_horas: Mapped[Decimal | None] = mapped_column(Numeric(4, 2), nullable=True)
    hora_entrada: Mapped[time | None] = mapped_column(Time, nullable=True)
    hora_salida: Mapped[time | None] = mapped_column(Time, nullable=True)
    tipo_contrato_id: Mapped[int | None] = mapped_column(ForeignKey("tipos_contrato.id"), nullable=True)
    # Cuántas personas hacen falta para esta vacante. Información interna, no se
    # publica. Sin valor (NULL, no 0) significa "sin límite": una vacante creada antes
    # de este campo se queda así hasta que alguien la edite y le ponga un número —no
    # se le inventa un 1 por defecto, que bloquearía pipelines ya en curso con más de
    # un candidato camino a "contratado".
    plazas: Mapped[int | None] = mapped_column(Integer, nullable=True)

    # Campos que inventa quien publica: [{"etiqueta": "...", "valor": "..."}]. Son
    # libres por definición, así que no tienen tabla ni esquema fijo.
    campos_personalizados: Mapped[list] = mapped_column(JSONB, default=list, nullable=False)
    # Qué de las condiciones de arriba sale en la publicación. Ver el docstring del módulo.
    campos_visibles: Mapped[dict] = mapped_column(
        JSONB, default=lambda: dict(CAMPOS_VISIBLES_POR_DEFECTO), nullable=False
    )

    # --- Alcance ---
    visible_publica: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)
    visible_interna: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    # Correos a los que se envía cuando la vacante es (también) interna.
    destinatarios_internos: Mapped[list] = mapped_column(JSONB, default=list, nullable=False)
    # Títulos/preguntas del paso 4 del formulario (videorespuesta). Una grabación por
    # postulante responde a todas a la vez (ver GrabadorDeVideo en el frontend); solo
    # tienen efecto cuando la vacante es interna, que es la única que ofrece ese paso.
    preguntas_video: Mapped[list] = mapped_column(JSONB, default=list, nullable=False)

    documento_adjunto_url: Mapped[str | None] = mapped_column(String(500), nullable=True)
    empleador_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), ForeignKey("usuarios.id"), nullable=False)
    estado: Mapped[str] = mapped_column(String(20), default="borrador", nullable=False)
    creado_en: Mapped[datetime] = mapped_column(server_default=func.now())

    cargo: Mapped["Cargo"] = relationship(back_populates="vacantes")  # noqa: F821
    tipo_contrato: Mapped["TipoContrato | None"] = relationship(back_populates="vacantes")  # noqa: F821
    # De la más reciente a la primera: la actual es `convocatorias[0]`.
    convocatorias: Mapped[list["Convocatoria"]] = relationship(  # noqa: F821
        back_populates="vacante", order_by="Convocatoria.numero.desc()", cascade="all, delete-orphan"
    )

    @hybrid_property
    def activa(self) -> bool:
        """Compatibilidad con todo lo que ya preguntaba `vacante.activa`: ahora es
        `estado == "activa"`, pero expresado así sigue leyéndose en una palabra, y
        funciona también dentro de un `.where(...)` de SQLAlchemy."""
        return self.estado == "activa"

    @activa.expression
    def activa(cls):
        return cls.estado == "activa"

    @property
    def convocatoria_actual(self) -> "Convocatoria | None":  # noqa: F821
        """La última convocatoria, que es sobre la que se actúa desde la tarjeta.

        Una vacante en borrador no tiene ninguna todavía: nace recién al activarla.
        """
        return self.convocatorias[0] if self.convocatorias else None


class TokenLinkedIn(Base):
    """Token OAuth de LinkedIn por usuario.

    LinkedIn solo entrega *refresh token* a partners aprobados, así que un token de
    autoservicio caduca a los ~60 días y no se puede renovar solo: hay que volver a
    conectar. Por eso se guarda `expira_en` y la pantalla de Configuración avisa antes.

    El token va cifrado, igual que los secretos de `configuracion`.
    """

    __tablename__ = "tokens_linkedin"

    usuario_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("usuarios.id", ondelete="CASCADE"), primary_key=True
    )
    access_token_cifrado: Mapped[str] = mapped_column(Text, nullable=False)
    # urn:li:person:xxxx — a quién pertenece el muro donde se publica.
    persona_urn: Mapped[str] = mapped_column(String(200), nullable=False)
    nombre_en_linkedin: Mapped[str | None] = mapped_column(String(200), nullable=True)
    expira_en: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    revocado: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    creado_en: Mapped[datetime] = mapped_column(server_default=func.now())
