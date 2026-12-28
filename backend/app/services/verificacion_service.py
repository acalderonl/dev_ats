"""Qué verificaciones hacen falta, y cuándo se vuelven pendientes.

No se crean apenas alguien postula: hacerlo para cada postulante de cada vacante sería
trabajo de sobra para gente que ni siquiera va a pasar de una primera revisión. Se
crean cuando la postulación entra a una de las `ETAPAS_DISPARADORAS`: ya pasó
preselección, ya tiene sentido invertir el tiempo de pedir el certificado.
"""

from datetime import datetime, timezone
from uuid import UUID

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.models.postulacion import Postulacion
from app.models.verificacion import VerificacionPostulante
from app.schemas.verificacion import TIPOS_VERIFICACION, AntecedentesOut

# Las dos que siguen a preselección: se puede saltar de una a otra en cualquier orden.
ETAPAS_DISPARADORAS = ("entrevista", "evaluaciones")
ANTECEDENTES = "antecedentes_penales"
MAXIMO_OBSERVACION = 150


def verificacion_de_antecedentes(db: Session, postulacion_id: UUID) -> VerificacionPostulante | None:
    return db.scalar(
        select(VerificacionPostulante).where(
            VerificacionPostulante.postulacion_id == postulacion_id, VerificacionPostulante.tipo == ANTECEDENTES
        )
    )


def registrar_antecedentes(
    db: Session, postulacion_id: UUID, *, documento_url: str | None, observacion: str | None, usuario_id: UUID
) -> str | None:
    """Guarda el certificado y su observación desde el panel del candidato, en cualquier
    etapa. Es la misma fila que muestra la pantalla de Verificaciones: haber escrito una
    observación equivale a confirmar «con hallazgo», y no escribirla, «sin hallazgo».

    `documento_url` en `None` conserva el archivo que ya hubiera. Devuelve la URL del que
    quedó reemplazado, para que quien llama lo borre.
    """
    verificacion = verificacion_de_antecedentes(db, postulacion_id)
    if verificacion is None:
        verificacion = VerificacionPostulante(postulacion_id=postulacion_id, tipo=ANTECEDENTES)
        db.add(verificacion)

    reemplazado = None
    if documento_url is not None:
        reemplazado = verificacion.documento_url
        verificacion.documento_url = documento_url
        # Lo que se había leído era del archivo anterior.
        verificacion.datos_extraidos = None
    verificacion.detalle = observacion
    verificacion.tiene_hallazgo = observacion is not None
    verificacion.estado = "completada"
    verificacion.verificado_por = usuario_id
    verificacion.verificado_en = datetime.now(timezone.utc)
    db.commit()
    return reemplazado


def antecedentes_de(postulacion: Postulacion) -> AntecedentesOut | None:
    fila = next((v for v in postulacion.verificaciones if v.tipo == ANTECEDENTES), None)
    # Una fila pendiente es solo el recordatorio de que falta: todavía no dice nada.
    if fila is None or fila.estado != "completada":
        return None
    return AntecedentesOut(
        documento_url=fila.documento_url, observacion=fila.detalle, con_observacion=bool(fila.tiene_hallazgo)
    )


def crear_pendientes_si_corresponde(db: Session, postulacion: Postulacion) -> None:
    if postulacion.estado_pipeline not in ETAPAS_DISPARADORAS:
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
