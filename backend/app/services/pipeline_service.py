"""Reglas de transición de estados del pipeline de reclutamiento.

Toda postulación entra directo a "postulación revisada" (decisión del dueño,
2026-12-11): el paso previo de autorización explícita por un reclutador quedó
anulado — antes de esto, nacía en "pendiente_autorizacion" y nadie podía moverla
hasta que alguien la autorizara a mano (ver migración `agregar_... ` que pasó a
"postulacion_revisada" lo que hubiera quedado pendiente). El endpoint
`POST /postulaciones/{id}/autorizar` se deja en el código por compatibilidad —ya no
hace falta llamarlo, y no hay nada que cree postulaciones en ese estado—, pero el
flujo normal ya no pasa por ahí. Se permite avanzar a cualquier etapa posterior o
descartar en cualquier momento, pero no retroceder a una etapa anterior.
"""

from fastapi import HTTPException, status
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.models.convocatoria import Convocatoria
from app.models.postulacion import Postulacion

ORDERED_STAGES = [
    "postulacion_revisada",
    "en_revision",
    "preseleccionado",
    "evaluaciones",
    "entrevista",
    "contratado",
]

TERMINAL_REJECTED = "descartado"


def validate_transition(estado_actual: str, estado_destino: str) -> None:
    if estado_destino == TERMINAL_REJECTED:
        return

    if estado_actual == TERMINAL_REJECTED:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="No se puede reactivar una postulación descartada",
        )

    if estado_destino not in ORDERED_STAGES:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Estado de destino inválido")

    if estado_actual == "contratado":
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="La postulación ya fue contratada y no puede moverse de etapa",
        )

    if estado_actual not in ORDERED_STAGES:
        # Nada debería crear ya una postulación fuera de `ORDERED_STAGES` (ver
        # docstring del módulo), pero un dato viejo que se haya escapado de la
        # migración no debe tumbar la petición con un 500.
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Estado actual inválido")

    indice_actual = ORDERED_STAGES.index(estado_actual)
    indice_destino = ORDERED_STAGES.index(estado_destino)
    if indice_destino < indice_actual:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="No se puede retroceder a una etapa anterior del pipeline",
        )


def verificar_cupo_de_plazas(db: Session, postulacion: Postulacion, estado_destino: str) -> None:
    """Si la vacante tiene un número de plazas definido, no deja marcar más
    candidatos como "contratado" que plazas haya. Sin plazas definidas (`None`), sin
    límite: es el comportamiento de siempre, para no romper vacantes creadas antes de
    que existiera este campo.
    """
    if estado_destino != "contratado":
        return

    vacante = postulacion.convocatoria.vacante
    if vacante.plazas is None:
        return

    ya_contratados = db.scalar(
        select(func.count(Postulacion.id))
        .join(Convocatoria, Postulacion.convocatoria_id == Convocatoria.id)
        .where(Convocatoria.vacante_id == vacante.id, Postulacion.estado_pipeline == "contratado")
    )
    if ya_contratados and ya_contratados >= vacante.plazas:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=(
                f"Ya se cubrieron las {vacante.plazas} plazas de esta vacante. "
                "Si necesitas más candidatos, abre una nueva convocatoria."
            ),
        )
