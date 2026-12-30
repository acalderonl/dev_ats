import uuid
from datetime import datetime

from sqlalchemy import Boolean, DateTime, ForeignKey, Numeric, String, func
from sqlalchemy.dialects.postgresql import JSONB, UUID
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.core.database import Base


class Postulacion(Base):
    """Una persona postulándose a **una convocatoria** concreta.

    Antes colgaba de la vacante. Desde la migración 0010 cuelga de la convocatoria,
    porque es lo que permite saber a cuál de las rondas se presentó alguien y volver a
    aceptarlo en la siguiente: la misma persona puede postularse a cada convocatoria
    una vez (decisión del dueño el 2026-11-04). Esa regla la aplica el endpoint, no la
    base: la migración encontró datos anteriores que podían tenerla repetida y una
    restricción habría fallado a mitad de camino.
    """

    __tablename__ = "postulaciones"

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    convocatoria_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("convocatorias.id"), nullable=False, index=True
    )
    postulante_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), ForeignKey("postulantes.id"), nullable=False)
    respuestas_filtro: Mapped[dict | None] = mapped_column(JSONB, nullable=True)
    # Paso 4 del formulario, solo en vacantes internas: [{pregunta, video_url,
    # omitida}]. Lista abierta, no tabla aparte — como `otras_redes` del postulante:
    # es de esta postulación, no algo que haya que buscar o filtrar por su cuenta.
    # Que esté vacía o que todas digan `omitida: true` no descarta la postulación
    # (regla 6 del requerimiento): es evidencia cualitativa de más, no un filtro.
    video_respuestas: Mapped[list[dict]] = mapped_column(JSONB, default=list, nullable=False)
    # El documento que respalda el nivel de educación exigido por el cargo, cuando
    # alguno de sus niveles lo exige (`CargoNivelEducacion.requiere_documento`). Un
    # solo campo por postulación, no uno por fila de educación: ver el docstring de
    # `public.py:postular`.
    documento_nivel_educacion_url: Mapped[str | None] = mapped_column(String(500), nullable=True)
    # Lo que decía el certificado oficial de títulos al postular (`CertificadoDeTitulo`).
    # `None` si no se exigía, o si el documento es de un nivel que la SENESCYT no registra.
    titulo_senescyt: Mapped[dict | None] = mapped_column(JSONB, nullable=True)
    autorizado_por: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True), ForeignKey("usuarios.id"), nullable=True
    )
    fecha_autorizacion: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    estado_pipeline: Mapped[str] = mapped_column(String(50), default="pendiente_autorizacion")
    origen: Mapped[str] = mapped_column(String(20), default="Directo")
    # Si la persona llegó por el portal interno. Se guarda al postular porque una vacante
    # mixta usa el mismo enlace para los dos públicos y después ya no se puede deducir.
    es_interna: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    match_score: Mapped[int | None] = mapped_column(Numeric(5, 2), nullable=True)
    # Lo calcula `scoring_service.calcular_match` (educación + experiencia +
    # preguntas filtro). No mueve `estado_pipeline`: sigue siendo una postulación
    # activa normal, solo marcada para que el tablero la muestre aparte dentro de
    # "Postulación Recibida" — a diferencia del `estado_pipeline == "descartado"`
    # manual, de este sí se puede "rescatar" (ver `rescatado` abajo).
    descartado_automatico: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    # Un reclutador decidió quedarse con esta postulación a pesar de que el puntaje
    # automático la descartó (`POST /postulaciones/{id}/rescatar`). No se pisa
    # `descartado_automatico` — el puntaje sigue siendo el que fue — porque la marca
    # de "rescatado" es justo lo que permite distinguir en el tablero "no cumplía,
    # pero se decidió darle una oportunidad" de "no cumplía y ahí se quedó".
    rescatado: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    # Un reclutador descartó a mano a alguien de "sugeridos", dentro de "Postulación
    # Recibida", sin que el puntaje automático tuviera nada que ver (`POST
    # /postulaciones/{id}/descartar-manual`). Columna aparte de `descartado_automatico`
    # a propósito: una la calcula el sistema y la otra la decide una persona, y el
    # tablero necesita poder filtrar una sin la otra. Se puede deshacer en cualquier
    # momento (`DELETE` al mismo endpoint) — a diferencia de `estado_pipeline ==
    # "descartado"`, esto no es definitivo, es solo dónde cae dentro de la columna.
    descartado_manual: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    # Lo último que devolvió `analisis_ia_service` (resumen, puntos fuertes, cuándo y
    # con qué motor): se guarda para no pagar otra llamada a OpenRouter solo por abrir
    # el panel. Se pisa (no hay historial) cada vez que alguien pide regenerarlo.
    analisis_ia: Mapped[dict | None] = mapped_column(JSONB, nullable=True)
    # El PDF del test, si resultó idóneo y su porcentaje (ver `TestPsicometricoOut`).
    test_psicometrico: Mapped[dict | None] = mapped_column(JSONB, nullable=True)
    # Si la entrevista lo consideró idóneo, y quién lo registró (ver `ResultadoEntrevistaOut`).
    resultado_entrevista: Mapped[dict | None] = mapped_column(JSONB, nullable=True)
    creado_en: Mapped[datetime] = mapped_column(server_default=func.now())

    convocatoria: Mapped["Convocatoria"] = relationship(back_populates="postulaciones")  # noqa: F821
    postulante: Mapped["Postulante"] = relationship(back_populates="postulaciones")  # noqa: F821
    # Solo para leerlas: se crean y se borran por su cuenta (la base las borra en cascada).
    verificaciones: Mapped[list["VerificacionPostulante"]] = relationship(viewonly=True)  # noqa: F821
    entrevista: Mapped["Entrevista | None"] = relationship(  # noqa: F821
        back_populates="postulacion", cascade="all, delete-orphan"
    )
    evaluaciones: Mapped[list["Evaluacion"]] = relationship(  # noqa: F821
        back_populates="postulacion", cascade="all, delete-orphan"
    )

    @property
    def vacante(self):
        """La vacante, a través de la convocatoria. Lo usan pipeline y contactos."""
        return self.convocatoria.vacante
