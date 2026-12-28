"""Agendar entrevistas: cuándo y con qué usuario interno."""

from datetime import datetime, timezone
from uuid import UUID

from fastapi import HTTPException, status
from sqlalchemy.orm import Session

from app.models.entrevista import Entrevista
from app.models.postulacion import Postulacion
from app.models.usuario import Usuario
from app.schemas.entrevista import EntrevistaAgendar

ETAPA = "entrevista"


def agendar(db: Session, postulacion: Postulacion, datos: EntrevistaAgendar, usuario_id: UUID) -> None:
    """Crea la entrevista o la cambia. No confirma: lo hace quien llama, para que la
    fecha y el cambio de etapa se guarden juntos o no se guarde ninguno."""
    if datos.fecha_hora <= datetime.now(timezone.utc):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST, detail="La fecha y la hora de la entrevista ya pasaron."
        )
    entrevistador = db.get(Usuario, datos.entrevistador_id)
    if entrevistador is None or not entrevistador.activo:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST, detail="Elige como entrevistador a un usuario activo."
        )

    if postulacion.entrevista is None:
        postulacion.entrevista = Entrevista()
    postulacion.entrevista.fecha_hora = datos.fecha_hora
    postulacion.entrevista.entrevistador_id = entrevistador.id
    postulacion.entrevista.agendada_por = usuario_id


def agendar_al_mover(
    db: Session, postulacion: Postulacion, estado_destino: str, datos: EntrevistaAgendar | None, usuario_id: UUID
) -> None:
    """Nadie entra a "entrevista" sin día, hora y entrevistador (regla del dueño, 2026-12-27)."""
    if estado_destino != ETAPA:
        return
    if datos is not None:
        agendar(db, postulacion, datos, usuario_id)
    elif postulacion.entrevista is None:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Para pasar a Entrevista hay que elegir el día, la hora y quién va a entrevistar.",
        )
