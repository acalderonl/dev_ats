"""Borrar a un postulante por completo (pedido explícito del dueño, 2026-12-23 —
fase S.5 del backlog): no deja ni el registro ni sus archivos, para que la persona
pueda volver a postularse desde cero más adelante sin que la cédula, ya usada,
se lo impida (`cedula` es única en `postulantes`).

Se borra desde una postulación concreta porque esa es la unidad que muestra el
tablero (una tarjeta), pero alcanza a **todo el candidato**: todas sus postulaciones,
en cualquier convocatoria, con todo lo que cuelgue de ellas (evaluaciones,
verificaciones — `ondelete="CASCADE"` en la base — y las filas de perfil, que
tienen su propio cascade a nivel de ORM). Dejar una postulación huérfana del mismo
postulante sería un olvido a medias.
"""

from sqlalchemy import select
from sqlalchemy.orm import Session, selectinload

from app.models.postulante import Postulante
from app.models.verificacion import VerificacionPostulante
from app.services import almacenamiento_service


def _opciones_de_borrado() -> list:
    return [
        selectinload(Postulante.postulaciones),
        selectinload(Postulante.formacion_complementaria),
    ]


def borrar_postulante(db: Session, postulante_id) -> None:
    postulante = db.scalar(select(Postulante).options(*_opciones_de_borrado()).where(Postulante.id == postulante_id))
    if postulante is None:
        return

    postulacion_ids = [p.id for p in postulante.postulaciones]
    verificaciones = (
        db.scalars(
            select(VerificacionPostulante).where(VerificacionPostulante.postulacion_id.in_(postulacion_ids))
        ).all()
        if postulacion_ids
        else []
    )

    archivos = [postulante.foto_url, postulante.cv_documento_url]
    archivos += [f.certificado_url for f in postulante.formacion_complementaria]
    archivos += [v.documento_url for v in verificaciones]
    for postulacion in postulante.postulaciones:
        archivos.append(postulacion.documento_nivel_educacion_url)
        archivos.append((postulacion.test_psicometrico or {}).get("documento_url"))
        archivos += [vr.get("video_url") for vr in postulacion.video_respuestas]

    # Primero la base: `postulante_id` en `postulaciones` no tiene `ondelete`
    # propio, así que hay que vaciar las postulaciones antes de poder borrar al
    # postulante (evaluaciones y verificaciones sí caen solas, por `ondelete`).
    for postulacion in postulante.postulaciones:
        db.delete(postulacion)
    db.delete(postulante)
    db.commit()

    # Los archivos, después de confirmar el borrado en la base: perder un archivo
    # huérfano en MinIO es preferible a dejar a medio borrar los datos personales.
    for url in archivos:
        almacenamiento_service.borrar_archivo_de_candidato(url)
