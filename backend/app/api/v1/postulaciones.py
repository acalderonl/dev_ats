from datetime import datetime, timezone
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy import select
from sqlalchemy.orm import Session, selectinload

from app.core.database import get_db
from app.core.security import get_current_user, require_roles
from app.models.cargo import Cargo
from app.models.convocatoria import Convocatoria
from app.models.pregunta_filtro import CargoPreguntaFiltro
from app.models.postulacion import Postulacion
from app.models.postulante import Postulante
from app.models.usuario import Usuario
from app.models.vacante import Vacante
from app.schemas.analisis_ia import AnalisisIAOut, PreguntaSobreCandidato, RespuestaSobreCandidato
from app.schemas.postulacion import PipelineStatusUpdate, PostulacionDetalleOut, PostulacionOut
from app.services import analisis_ia_service, eliminacion_service, verificacion_service
from app.services.pipeline_service import validate_transition, verificar_cupo_de_plazas
from app.tasks import scoring_tasks

router = APIRouter()


def _calcular_match_pendientes(postulaciones: list[Postulacion]) -> None:
    """Postulaciones viejas (de antes de este cálculo), importadas en masa, o recién
    postuladas llegan con `match_score` en `None`: se encola aquí, una vez por
    postulación, la tarea que lo calcula (`scoring_tasks` abre su propia sesión y
    carga lo que necesita — el factor de conocimientos académicos necesita leer el
    CV con IA, así que ya no puede correr en este mismo request). Esto solo asegura
    que quede encolada, no espera el resultado; la próxima vez que se pida esta
    lista, si ya terminó, aparece."""
    pendientes = [p for p in postulaciones if p.match_score is None]
    for p in pendientes:
        scoring_tasks.calcular_match_async.delay(str(p.id))


@router.get("", response_model=list[PostulacionOut])
def listar_postulaciones(
    vacante_id: UUID | None = None,
    estado_pipeline: str | None = None,
    db: Session = Depends(get_db),
    _: Usuario = Depends(get_current_user),
) -> list[PostulacionOut]:
    query = select(Postulacion).options(
        selectinload(Postulacion.postulante),
        selectinload(Postulacion.convocatoria).selectinload(Convocatoria.vacante),
    )
    # Se filtra por vacante, no por ronda: el pipeline mira el puesto entero.
    if vacante_id is not None:
        query = query.join(Postulacion.convocatoria).where(Convocatoria.vacante_id == vacante_id)
    if estado_pipeline is not None:
        query = query.where(Postulacion.estado_pipeline == estado_pipeline)
    postulaciones = db.scalars(query.order_by(Postulacion.creado_en.desc())).all()
    _calcular_match_pendientes(postulaciones)
    return [PostulacionOut.from_orm_enriquecido(p) for p in postulaciones]


def _get_postulacion_or_404(db: Session, postulacion_id: UUID) -> Postulacion:
    postulacion = db.scalar(
        select(Postulacion)
        .options(
            selectinload(Postulacion.postulante),
            selectinload(Postulacion.convocatoria).selectinload(Convocatoria.vacante),
        )
        .where(Postulacion.id == postulacion_id)
    )
    if postulacion is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Postulación no encontrada")
    return postulacion


def _opciones_de_detalle() -> list:
    """Lo que hace falta tanto para el panel (`/detalle`) como para pedirle a la IA
    su lectura del perfil (`/analisis-ia`): el perfil completo del postulante y el
    cargo con sus preguntas filtro."""
    return [
        selectinload(Postulacion.postulante).selectinload(Postulante.educacion),
        selectinload(Postulacion.postulante).selectinload(Postulante.idiomas),
        selectinload(Postulacion.postulante).selectinload(Postulante.experiencia),
        selectinload(Postulacion.postulante).selectinload(Postulante.formacion_complementaria),
        selectinload(Postulacion.convocatoria)
        .selectinload(Convocatoria.vacante)
        .selectinload(Vacante.cargo)
        .selectinload(Cargo.preguntas_filtro)
        .selectinload(CargoPreguntaFiltro.pregunta_filtro),
    ]


def _get_postulacion_con_detalle_or_404(db: Session, postulacion_id: UUID) -> Postulacion:
    postulacion = db.scalar(
        select(Postulacion).options(*_opciones_de_detalle()).where(Postulacion.id == postulacion_id)
    )
    if postulacion is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Postulación no encontrada")
    if postulacion.match_score is None:
        scoring_tasks.calcular_match_async.delay(str(postulacion.id))
    return postulacion


@router.get("/{postulacion_id}/detalle", response_model=PostulacionDetalleOut)
def obtener_detalle_de_postulacion(
    postulacion_id: UUID,
    db: Session = Depends(get_db),
    _: Usuario = Depends(get_current_user),
) -> PostulacionDetalleOut:
    """El panel lateral del candidato: su perfil completo más las preguntas filtro
    del cargo, para poder mostrar junto a cada una la respuesta guardada."""
    postulacion = _get_postulacion_con_detalle_or_404(db, postulacion_id)
    return PostulacionDetalleOut.from_orm_enriquecido(postulacion)


@router.post("/{postulacion_id}/analisis-ia", response_model=AnalisisIAOut)
def generar_analisis_ia(
    postulacion_id: UUID,
    db: Session = Depends(get_db),
    _: Usuario = Depends(require_roles("super_admin", "reclutador")),
) -> AnalisisIAOut:
    """Pide a OpenRouter los puntos fuertes de este candidato para este puesto, y lo
    guarda (se pisa lo anterior: no hay historial). Quien quiera una lectura nueva
    vuelve a llamar este mismo endpoint — no se regenera solo al abrir el panel,
    porque cada llamada es una petición pagada."""
    postulacion = _get_postulacion_con_detalle_or_404(db, postulacion_id)

    try:
        analisis = analisis_ia_service.generar(db, postulacion)
    except analisis_ia_service.AnalisisNoConfigurado as error:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(error)) from error
    except analisis_ia_service.AnalisisFallido as error:
        raise HTTPException(status_code=status.HTTP_502_BAD_GATEWAY, detail=str(error)) from error

    salida = AnalisisIAOut(**analisis.model_dump(), generado_en=datetime.now(timezone.utc))
    postulacion.analisis_ia = salida.model_dump(mode="json")
    db.commit()
    return salida


@router.post("/{postulacion_id}/analisis-ia/preguntar", response_model=RespuestaSobreCandidato)
def preguntar_sobre_candidato(
    postulacion_id: UUID,
    payload: PreguntaSobreCandidato,
    db: Session = Depends(get_db),
    _: Usuario = Depends(require_roles("super_admin", "reclutador")),
) -> RespuestaSobreCandidato:
    """Una pregunta puntual del reclutador sobre este candidato (p. ej. «¿tiene
    experiencia liderando equipos?»). No se guarda, a diferencia de `/analisis-ia`:
    es una consulta de una vez, no una lectura para volver a mirar después."""
    postulacion = _get_postulacion_con_detalle_or_404(db, postulacion_id)

    try:
        respuesta = analisis_ia_service.responder_pregunta(db, postulacion, payload.pregunta)
    except analisis_ia_service.AnalisisNoConfigurado as error:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(error)) from error
    except analisis_ia_service.AnalisisFallido as error:
        raise HTTPException(status_code=status.HTTP_502_BAD_GATEWAY, detail=str(error)) from error

    return RespuestaSobreCandidato(respuesta=respuesta)


@router.post("/{postulacion_id}/autorizar", response_model=PostulacionOut)
def autorizar_postulacion(
    postulacion_id: UUID,
    db: Session = Depends(get_db),
    current_user: Usuario = Depends(require_roles("super_admin", "reclutador")),
) -> PostulacionOut:
    postulacion = _get_postulacion_or_404(db, postulacion_id)
    if postulacion.estado_pipeline != "pendiente_autorizacion":
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="La postulación ya fue autorizada")

    postulacion.autorizado_por = current_user.id
    postulacion.fecha_autorizacion = datetime.now(timezone.utc)
    postulacion.estado_pipeline = "postulacion_revisada"
    db.commit()
    db.refresh(postulacion)
    return PostulacionOut.from_orm_enriquecido(postulacion)


@router.post("/{postulacion_id}/rescatar", response_model=PostulacionOut)
def rescatar_postulacion(
    postulacion_id: UUID,
    db: Session = Depends(get_db),
    _: Usuario = Depends(require_roles("super_admin", "reclutador")),
) -> PostulacionOut:
    """Un reclutador decide quedarse con una postulación que el puntaje automático
    descartó. No cambia `estado_pipeline` ni recalcula `match_score`: solo marca
    `rescatado`, para que el tablero la muestre entre las activas pero siempre
    distinguible de una que sí cumplió el filtro."""
    postulacion = _get_postulacion_or_404(db, postulacion_id)
    if not postulacion.descartado_automatico:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT, detail="Esta postulación no fue descartada automáticamente"
        )
    postulacion.rescatado = True
    db.commit()
    db.refresh(postulacion)
    return PostulacionOut.from_orm_enriquecido(postulacion)


@router.post("/{postulacion_id}/descartar-manual", response_model=PostulacionOut)
def descartar_manualmente(
    postulacion_id: UUID,
    db: Session = Depends(get_db),
    _: Usuario = Depends(require_roles("super_admin", "reclutador")),
) -> PostulacionOut:
    """Un reclutador decide que alguien de "sugeridos" (dentro de "Postulación
    Recibida") no sirve, aunque el puntaje automático no lo haya descartado. Al
    revés de `rescatar`: ahí una persona anula lo que decidió el puntaje, acá decide
    algo que el puntaje no decidió. Se puede deshacer (`DELETE` a este mismo path)."""
    postulacion = _get_postulacion_or_404(db, postulacion_id)
    if postulacion.descartado_manual:
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="Ya estaba descartada manualmente")
    postulacion.descartado_manual = True
    db.commit()
    db.refresh(postulacion)
    return PostulacionOut.from_orm_enriquecido(postulacion)


@router.delete("/{postulacion_id}/descartar-manual", response_model=PostulacionOut)
def deshacer_descarte_manual(
    postulacion_id: UUID,
    db: Session = Depends(get_db),
    _: Usuario = Depends(require_roles("super_admin", "reclutador")),
) -> PostulacionOut:
    """Vuelve a "sugeridos" a alguien que se había descartado a mano."""
    postulacion = _get_postulacion_or_404(db, postulacion_id)
    if not postulacion.descartado_manual:
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="Esta postulación no estaba descartada a mano")
    postulacion.descartado_manual = False
    db.commit()
    db.refresh(postulacion)
    return PostulacionOut.from_orm_enriquecido(postulacion)


@router.delete("/{postulacion_id}", status_code=status.HTTP_204_NO_CONTENT)
def borrar_postulacion(
    postulacion_id: UUID,
    db: Session = Depends(get_db),
    _: Usuario = Depends(require_roles("super_admin", "reclutador")),
) -> None:
    """Borra al candidato por completo (pedido explícito del dueño, 2026-12-23): no
    solo esta postulación, sino todas las que tenga, su perfil y sus archivos en
    MinIO — para que la cédula quede libre y pueda volver a postularse desde cero.
    Ver `eliminacion_service` para el detalle de qué cae con qué."""
    postulacion = _get_postulacion_or_404(db, postulacion_id)
    eliminacion_service.borrar_postulante(db, postulacion.postulante_id)


@router.patch("/{postulacion_id}/pipeline-status", response_model=PostulacionOut)
def actualizar_estado_pipeline(
    postulacion_id: UUID,
    payload: PipelineStatusUpdate,
    db: Session = Depends(get_db),
    _: Usuario = Depends(require_roles("super_admin", "reclutador")),
) -> PostulacionOut:
    postulacion = _get_postulacion_or_404(db, postulacion_id)
    validate_transition(postulacion.estado_pipeline, payload.estado_pipeline)
    verificar_cupo_de_plazas(db, postulacion, payload.estado_pipeline)
    postulacion.estado_pipeline = payload.estado_pipeline
    db.commit()
    db.refresh(postulacion)
    verificacion_service.crear_pendientes_si_corresponde(db, postulacion)
    return PostulacionOut.from_orm_enriquecido(postulacion)
