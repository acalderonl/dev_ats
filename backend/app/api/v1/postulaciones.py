from datetime import datetime, timezone
from uuid import UUID

from fastapi import APIRouter, Depends, File, Form, HTTPException, UploadFile, status
from sqlalchemy import select
from sqlalchemy.orm import Session, selectinload

from app.core.database import get_db
from app.core.security import get_current_user, require_roles
from app.models.cargo import Cargo
from app.models.convocatoria import Convocatoria
from app.models.entrevista import Entrevista
from app.models.pregunta_filtro import CargoPreguntaFiltro
from app.models.postulacion import Postulacion
from app.models.postulante import Postulante
from app.models.usuario import Usuario
from app.models.vacante import Vacante
from app.schemas.analisis_ia import AnalisisIAOut, PreguntaSobreCandidato, RespuestaSobreCandidato
from app.schemas.entrevista import EntrevistaAgendar
from app.schemas.postulacion import PipelineStatusUpdate, PostulacionDetalleOut, PostulacionOut
from app.services import (
    almacenamiento_service,
    analisis_ia_service,
    eliminacion_service,
    entrevista_service,
    verificacion_service,
)
from app.services.pipeline_service import (
    validate_transition,
    verificar_antecedentes_subidos,
    verificar_cupo_de_plazas,
    verificar_test_psicometrico,
)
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
        scoring_tasks.encolar_match(p.id)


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
        selectinload(Postulacion.verificaciones),
        selectinload(Postulacion.entrevista).selectinload(Entrevista.entrevistador),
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
            selectinload(Postulacion.verificaciones),
            selectinload(Postulacion.entrevista).selectinload(Entrevista.entrevistador),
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
        selectinload(Postulacion.verificaciones),
        selectinload(Postulacion.entrevista).selectinload(Entrevista.entrevistador),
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
        scoring_tasks.encolar_match(postulacion.id)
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


@router.post("/{postulacion_id}/antecedentes", response_model=PostulacionOut)
async def registrar_antecedentes(
    postulacion_id: UUID,
    file: UploadFile | None = File(None),
    observacion: str = Form(""),
    db: Session = Depends(get_db),
    current_user: Usuario = Depends(require_roles("super_admin", "reclutador")),
) -> PostulacionOut:
    """El certificado de antecedentes penales y su observación, desde el panel del
    candidato. Con observación, la tarjeta queda marcada en el tablero. El archivo solo es
    obligatorio la primera vez: después se puede corregir la observación sin resubirlo."""
    postulacion = _get_postulacion_or_404(db, postulacion_id)

    # El navegador manda los saltos de línea como dos caracteres; sin esto, un texto que
    # la pantalla cuenta como 150 llegaría aquí con más.
    texto = observacion.replace("\r\n", "\n").strip()
    if len(texto) > verificacion_service.MAXIMO_OBSERVACION:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail=f"La observación admite {verificacion_service.MAXIMO_OBSERVACION} caracteres como máximo.",
        )
    if file is None:
        actual = verificacion_service.verificacion_de_antecedentes(db, postulacion_id)
        if actual is None or actual.documento_url is None:
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_ENTITY, detail="Sube el certificado de antecedentes penales."
            )

    url = await almacenamiento_service.guardar_documento_de_verificacion(file) if file else None
    reemplazado = verificacion_service.registrar_antecedentes(
        db, postulacion_id, documento_url=url, observacion=texto or None, usuario_id=current_user.id
    )
    almacenamiento_service.borrar_archivo_de_candidato(reemplazado)
    db.refresh(postulacion)
    return PostulacionOut.from_orm_enriquecido(postulacion)


@router.post("/{postulacion_id}/test-psicometrico", response_model=PostulacionOut)
async def registrar_test_psicometrico(
    postulacion_id: UUID,
    file: UploadFile | None = File(None),
    idoneo: bool = Form(...),
    porcentaje: int = Form(..., ge=0, le=100),
    db: Session = Depends(get_db),
    _: Usuario = Depends(require_roles("super_admin", "reclutador")),
) -> PostulacionOut:
    """El test psicométrico: su PDF, si la persona es idónea y el porcentaje que obtuvo.

    Solo se registra o corrige en "preseleccionado"; después queda para consulta. El
    archivo es obligatorio la primera vez, como en los antecedentes."""
    postulacion = _get_postulacion_or_404(db, postulacion_id)
    if postulacion.estado_pipeline != "preseleccionado":
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="El test psicométrico se registra cuando el candidato está en Preseleccionado.",
        )

    anterior = (postulacion.test_psicometrico or {}).get("documento_url")
    if file is None:
        if anterior is None:
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_ENTITY, detail="Sube el PDF del test psicométrico."
            )
        url = anterior
    else:
        es_pdf = (await file.read(5)) == b"%PDF-"
        await file.seek(0)
        if not es_pdf:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST, detail="El test psicométrico tiene que ser un archivo PDF."
            )
        url = await almacenamiento_service.guardar_documento_de_verificacion(file)

    postulacion.test_psicometrico = {"documento_url": url, "idoneo": idoneo, "porcentaje": porcentaje}
    db.commit()
    if anterior != url:
        almacenamiento_service.borrar_archivo_de_candidato(anterior)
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
    current_user: Usuario = Depends(require_roles("super_admin", "reclutador")),
) -> PostulacionOut:
    postulacion = _get_postulacion_or_404(db, postulacion_id)
    validate_transition(postulacion.estado_pipeline, payload.estado_pipeline)
    verificar_antecedentes_subidos(db, postulacion, payload.estado_pipeline)
    verificar_test_psicometrico(postulacion, payload.estado_pipeline)
    verificar_cupo_de_plazas(db, postulacion, payload.estado_pipeline)
    entrevista_service.agendar_al_mover(
        db, postulacion, payload.estado_pipeline, payload.entrevista, usuario_id=current_user.id
    )
    entrevista_service.registrar_resultado_al_mover(
        postulacion, payload.estado_pipeline, payload.resultado_entrevista, current_user
    )
    postulacion.estado_pipeline = payload.estado_pipeline
    db.commit()
    db.refresh(postulacion)
    verificacion_service.crear_pendientes_si_corresponde(db, postulacion)
    return PostulacionOut.from_orm_enriquecido(postulacion)


@router.put("/{postulacion_id}/entrevista", response_model=PostulacionOut)
def reagendar_entrevista(
    postulacion_id: UUID,
    payload: EntrevistaAgendar,
    db: Session = Depends(get_db),
    current_user: Usuario = Depends(require_roles("super_admin", "reclutador")),
) -> PostulacionOut:
    """Cambia el día, la hora o el entrevistador de quien ya está en "entrevista"."""
    postulacion = _get_postulacion_or_404(db, postulacion_id)
    if postulacion.estado_pipeline != entrevista_service.ETAPA:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT, detail="El candidato no está en la etapa de Entrevista."
        )
    entrevista_service.agendar(db, postulacion, payload, usuario_id=current_user.id)
    db.commit()
    db.refresh(postulacion)
    return PostulacionOut.from_orm_enriquecido(postulacion)
