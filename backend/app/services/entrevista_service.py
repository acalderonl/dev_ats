"""Agendar entrevistas: cuándo y con qué usuario interno."""

from datetime import datetime, timezone
from uuid import UUID

from fastapi import HTTPException, status
from sqlalchemy.orm import Session

from app.models.entrevista import Entrevista
from app.models.postulacion import Postulacion
from app.models.usuario import Usuario
from app.schemas.entrevista import EntrevistaAgendar, ResultadoEntrevistaRegistrar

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


def _pide_resultado(postulacion: Postulacion, estado_destino: str) -> bool:
    """Al pasar de entrevista a evaluaciones, y al cerrar el proceso. A quien se descarta
    antes de la entrevista no se le pide: no hay resultado que registrar."""
    if estado_destino == "evaluaciones":
        return postulacion.estado_pipeline == ETAPA
    if estado_destino == "descartado":
        return postulacion.estado_pipeline in (ETAPA, "evaluaciones")
    return estado_destino == "contratado"


def registrar_resultado_al_mover(
    postulacion: Postulacion, estado_destino: str, datos: ResultadoEntrevistaRegistrar | None, usuario: Usuario
) -> None:
    """Se puede saltar la entrevista yendo directo a evaluaciones, pero no cerrar el
    proceso sin su resultado (regla del dueño, 2026-12-29). "No idóneo" no impide nada."""
    if not _pide_resultado(postulacion, estado_destino):
        return
    if datos is not None:
        postulacion.resultado_entrevista = {
            "idoneo": datos.idoneo,
            "registrado_por": f"{usuario.nombres} {usuario.apellidos}",
            "registrado_en": datetime.now(timezone.utc).isoformat(),
        }
    elif postulacion.resultado_entrevista is None:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Falta registrar el resultado de la entrevista: si el candidato es idóneo o no.",
        )
