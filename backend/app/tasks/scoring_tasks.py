"""La tarea de Celery que calcula `Postulacion.match_score` cuando el cargo pide
conocimientos académicos (`Cargo.competencias`, tipo `academico`): ese factor
necesita leer el CV con IA (`match_conocimientos_service`), algo que tarda segundos
y cuesta dinero, así que no puede correr en el mismo request en que alguien postula
(`public.py:postular`) ni en el mismo que lista el tablero (`postulaciones.py`).

Corre en el contenedor `celery_worker`, aparte del que atiende las peticiones HTTP:
por eso abre su propia sesión de base de datos (`SessionLocal`, no `get_db`) y trae
el CV de MinIO (`almacenamiento_service.leer_archivo_de_candidato`), igual que
`importacion_tasks`.
"""

from pathlib import PurePosixPath
from uuid import UUID

import redis
from sqlalchemy import select
from sqlalchemy.orm import selectinload

from app.celery_app import celery_app
from app.core.config import get_settings
from app.core.database import SessionLocal
from app.models.cargo import Cargo
from app.models.cargo_educacion import CargoNivelEducacion
from app.models.competencia import CargoCompetencia
from app.models.convocatoria import Convocatoria
from app.models.pregunta_filtro import CargoPreguntaFiltro
from app.models.postulacion import Postulacion
from app.models.postulante import Postulante
from app.models.vacante import Vacante
from app.services import almacenamiento_service, match_conocimientos_service, scoring_service

EXTENSION_A_TIPO = {
    ".pdf": "pdf",
    ".docx": "docx",
    ".jpg": "imagen",
    ".jpeg": "imagen",
    ".png": "imagen",
}
MEDIA_TYPE_DE_IMAGEN = {".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".png": "image/png"}


# Cuánto se recuerda que un cálculo ya se pidió. Si falla, se puede volver a pedir después.
SEGUNDOS_ENTRE_PEDIDOS = 60 * 60


def encolar_match(postulacion_id: UUID) -> bool:
    """Pide el cálculo una sola vez aunque el tablero se abra muchas veces mientras está
    pendiente: cada tarea repetida sería otra lectura del mismo CV con IA, y se paga."""
    with redis.Redis.from_url(get_settings().redis_url) as cliente:
        es_nuevo = cliente.set(f"match-pedido:{postulacion_id}", "1", nx=True, ex=SEGUNDOS_ENTRE_PEDIDOS)
    if es_nuevo:
        calcular_match_async.delay(str(postulacion_id))
    return bool(es_nuevo)


def _opciones_de_match() -> list:
    return [
        selectinload(Postulacion.postulante).selectinload(Postulante.educacion),
        selectinload(Postulacion.postulante).selectinload(Postulante.experiencia),
        selectinload(Postulacion.convocatoria)
        .selectinload(Convocatoria.vacante)
        .selectinload(Vacante.cargo)
        .selectinload(Cargo.niveles_educacion)
        .selectinload(CargoNivelEducacion.nivel),
        selectinload(Postulacion.convocatoria)
        .selectinload(Convocatoria.vacante)
        .selectinload(Vacante.cargo)
        .selectinload(Cargo.competencias)
        .selectinload(CargoCompetencia.competencia),
        selectinload(Postulacion.convocatoria)
        .selectinload(Convocatoria.vacante)
        .selectinload(Vacante.cargo)
        .selectinload(Cargo.preguntas_filtro)
        .selectinload(CargoPreguntaFiltro.pregunta_filtro),
    ]


def _leer_cv(db, postulante: Postulante) -> tuple[bytes, str, str | None, str | None] | None:
    """(contenido, tipo, texto, media_type) listos para `match_conocimientos_service.
    evaluar`, o `None` si el candidato no subió CV o el formato no se reconoce."""
    if not postulante.cv_documento_url:
        return None
    nombre = PurePosixPath(postulante.cv_documento_url).name
    extension = PurePosixPath(nombre).suffix.lower()
    tipo = EXTENSION_A_TIPO.get(extension)
    if tipo is None:
        return None

    contenido = almacenamiento_service.leer_archivo_de_candidato(nombre)
    if tipo == "docx":
        from app.services.cv_parser_service import extraer_texto_de_docx_bytes

        return contenido, "texto", extraer_texto_de_docx_bytes(contenido), None
    if tipo == "imagen":
        return contenido, "imagen", None, MEDIA_TYPE_DE_IMAGEN.get(extension)
    return contenido, "pdf", None, None


@celery_app.task(name="scoring.calcular_match", bind=True, max_retries=0)
def calcular_match_async(self, postulacion_id: str) -> None:
    db = SessionLocal()
    try:
        postulacion = db.scalar(
            select(Postulacion).options(*_opciones_de_match()).where(Postulacion.id == UUID(postulacion_id))
        )
        if postulacion is None:
            return

        cargo = postulacion.convocatoria.vacante.cargo
        candidato = postulacion.postulante

        nombres_requeridos = [cc.competencia.nombre for cc in cargo.competencias if cc.competencia.tipo == "academico"]
        resultados_conocimientos = None
        if nombres_requeridos:
            datos_cv = _leer_cv(db, candidato)
            if datos_cv is not None:
                contenido, tipo, texto, media_type = datos_cv
                resultado = match_conocimientos_service.evaluar(
                    db, contenido=contenido, nombres=nombres_requeridos, tipo=tipo, texto=texto, media_type=media_type
                )
                if resultado.motor != "vacio":
                    resultados_conocimientos = resultado.resultados

        scoring_service.calcular_match(
            postulacion, cargo=cargo, candidato=candidato, resultados_conocimientos=resultados_conocimientos
        )
        db.commit()
    except Exception:  # noqa: BLE001 — un fallo aquí no puede dejar la postulación sin commitear
        db.rollback()
        raise
    finally:
        db.close()
