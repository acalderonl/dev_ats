"""Qué verificaciones hacen falta, y cuándo se vuelven pendientes.

No se crean apenas alguien postula: hacerlo para cada postulante de cada vacante sería
trabajo de sobra para gente que ni siquiera va a pasar de una primera revisión. Se
crean cuando la postulación entra a `evaluaciones` (`ETAPA_DISPARADORA`): ya pasó
preselección, ya tiene sentido invertir el tiempo de pedir el certificado.
"""

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.models.postulacion import Postulacion
from app.models.verificacion import VerificacionPostulante
from app.schemas.verificacion import TIPOS_VERIFICACION

ETAPA_DISPARADORA = "evaluaciones"


def crear_pendientes_si_corresponde(db: Session, postulacion: Postulacion) -> None:
    if postulacion.estado_pipeline != ETAPA_DISPARADORA:
        return

    ya_existen = set(
        db.scalars(
            select(VerificacionPostulante.tipo).where(VerificacionPostulante.postulacion_id == postulacion.id)
        ).all()
    )
    for tipo in TIPOS_VERIFICACION:
        if tipo not in ya_existen:
            db.add(VerificacionPostulante(postulacion_id=postulacion.id, tipo=tipo))
    db.commit()
