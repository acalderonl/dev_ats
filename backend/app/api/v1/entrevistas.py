from fastapi import APIRouter, Depends
from sqlalchemy import select
from sqlalchemy.orm import Session, selectinload

from app.core.database import get_db
from app.core.security import get_current_user, require_roles
from app.models.convocatoria import Convocatoria
from app.models.entrevista import Entrevista
from app.models.postulacion import Postulacion
from app.models.usuario import Usuario
from app.schemas.entrevista import EntrevistadorOut, EntrevistaEnAgendaOut, EntrevistaOut
from app.services.entrevista_service import ETAPA

router = APIRouter()

VEN_TODAS = ("super_admin", "reclutador")


@router.get("", response_model=list[EntrevistaEnAgendaOut])
def listar_entrevistas(
    db: Session = Depends(get_db), usuario: Usuario = Depends(get_current_user)
) -> list[EntrevistaEnAgendaOut]:
    """La agenda. Quien no gestiona el pipeline ve solo las que tiene asignadas.

    Solo candidatos que siguen en la etapa: a quien se descartó o se devolvió a una
    etapa anterior ya no hay que entrevistarlo.
    """
    query = (
        select(Entrevista)
        .join(Entrevista.postulacion)
        .where(Postulacion.estado_pipeline == ETAPA)
        .options(
            selectinload(Entrevista.entrevistador),
            selectinload(Entrevista.postulacion).selectinload(Postulacion.postulante),
            selectinload(Entrevista.postulacion)
            .selectinload(Postulacion.convocatoria)
            .selectinload(Convocatoria.vacante),
        )
        .order_by(Entrevista.fecha_hora)
    )
    if usuario.rol.nombre not in VEN_TODAS:
        query = query.where(Entrevista.entrevistador_id == usuario.id)
    return [
        EntrevistaEnAgendaOut(
            **EntrevistaOut.model_validate(e).model_dump(),
            postulacion_id=e.postulacion_id,
            candidato=f"{e.postulacion.postulante.nombres} {e.postulacion.postulante.apellidos}",
            vacante_titulo=e.postulacion.vacante.titulo,
        )
        for e in db.scalars(query).all()
    ]


@router.get("/entrevistadores", response_model=list[EntrevistadorOut])
def listar_entrevistadores(
    db: Session = Depends(get_db), _: Usuario = Depends(require_roles(*VEN_TODAS))
) -> list[Usuario]:
    """Cualquier usuario activo puede entrevistar, tenga el rol que tenga."""
    return list(
        db.scalars(select(Usuario).where(Usuario.activo.is_(True)).order_by(Usuario.nombres, Usuario.apellidos)).all()
    )
