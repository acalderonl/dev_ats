"""Reglas de transición de estados del pipeline de reclutamiento.

Toda postulación entra directo a "postulación revisada" (decisión del dueño,
2026-12-11): el paso previo de autorización explícita por un reclutador quedó
anulado — antes de esto, nacía en "pendiente_autorizacion" y nadie podía moverla
hasta que alguien la autorizara a mano (ver migración `agregar_... ` que pasó a
"postulacion_revisada" lo que hubiera quedado pendiente). El endpoint
`POST /postulaciones/{id}/autorizar` se deja en el código por compatibilidad —ya no
hace falta llamarlo, y no hay nada que cree postulaciones en ese estado—, pero el
flujo normal ya no pasa por ahí. `estado_pipeline` es solo una marca de en qué etapa
está la postulación — no hay nada aparte que dependa del orden en que se pasó por
ellas — así que se permite moverla a cualquiera de las etapas intermedias en
cualquier sentido, adelante o atrás (pedido explícito del dueño, 2026-12-22: el
reclutador puede equivocarse al arrastrar una tarjeta). Dos excepciones, por ser
estados definitivos y no solo el último paso del orden: una vez "contratado" no se
puede mover a ningún otro estado (cuenta contra el cupo de plazas de la vacante,
ver `verificar_cupo_de_plazas`), y una vez "descartado" tampoco se puede reactivar.
Y una condición para avanzar: nadie llega a "preseleccionado" sin los antecedentes
penales subidos (ver `verificar_antecedentes_subidos`), ni entra a "entrevista" sin
fecha, hora y entrevistador (ver `entrevista_service.agendar_al_mover`) ni sin el test
psicométrico (ver `verificar_test_psicometrico`). El resultado de la entrevista se pide
al salir de ella y, a más tardar, al cerrar el proceso
(ver `entrevista_service.registrar_resultado_al_mover`).
"""

from fastapi import HTTPException, status
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.models.convocatoria import Convocatoria
from app.models.postulacion import Postulacion
from app.services import verificacion_service

# La entrevista va antes que las evaluaciones (pedido del dueño, 2026-12-27).
ORDERED_STAGES = [
    "postulacion_revisada",
    "en_revision",
    "preseleccionado",
    "entrevista",
    "evaluaciones",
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

    # Entre el resto de etapas no hay restricción de orden: adelante o atrás, da
    # igual (ver docstring del módulo).


def verificar_antecedentes_subidos(db: Session, postulacion: Postulacion, estado_destino: str) -> None:
    """Nadie pasa a "preseleccionado" sin el archivo de antecedentes penales (regla del
    dueño, 2026-12-27). Que tenga observación no lo impide: la tarjeta queda marcada.

    También vale para las etapas siguientes, o bastaría con saltarse la columna. No se
    aplica a descartar, a retroceder ni a quien ya había pasado de ahí antes de la regla.
    """
    if estado_destino not in ORDERED_STAGES or postulacion.estado_pipeline not in ORDERED_STAGES:
        return
    limite = ORDERED_STAGES.index("preseleccionado")
    if not (ORDERED_STAGES.index(postulacion.estado_pipeline) < limite <= ORDERED_STAGES.index(estado_destino)):
        return

    antecedentes = verificacion_service.verificacion_de_antecedentes(db, postulacion.id)
    if antecedentes is None or antecedentes.documento_url is None:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=(
                "Primero sube la validación de antecedentes penales en el panel del candidato. "
                "Sin ella no puede pasar a Preseleccionado."
            ),
        )


def verificar_test_psicometrico(postulacion: Postulacion, estado_destino: str) -> None:
    """Nadie avanza a "entrevista" sin el test psicométrico (regla del dueño, 2026-12-29).

    Que sea "No idóneo" no lo impide. Pasar directo a "evaluaciones" sí se permite sin él.
    """
    if estado_destino != "entrevista" or postulacion.test_psicometrico is not None:
        return
    if ORDERED_STAGES.index(postulacion.estado_pipeline) < ORDERED_STAGES.index("entrevista"):
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=(
                "Primero carga el test psicométrico en el panel del candidato, en la etapa Preseleccionado. "
                "Sin él no puede pasar a Entrevista."
            ),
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
