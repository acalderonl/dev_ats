from pathlib import PurePosixPath
from uuid import UUID

from fastapi import APIRouter, Depends, File, HTTPException, UploadFile, status
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.database import get_db
from app.core.security import require_roles
from app.models.usuario import Usuario
from app.models.verificacion import VerificacionPostulante
from app.schemas.verificacion import VerificacionActualizar, VerificacionOut
from app.services import almacenamiento_service, extraccion_verificacion_service

router = APIRouter()

EXTENSION_A_TIPO_ARCHIVO = {
    ".pdf": "pdf",
    ".jpg": "imagen",
    ".jpeg": "imagen",
    ".png": "imagen",
}
MEDIA_TYPE_DE_IMAGEN = {".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".png": "image/png"}


def _get_verificacion_or_404(db: Session, postulacion_id: UUID, verificacion_id: UUID) -> VerificacionPostulante:
    verificacion = db.scalar(
        select(VerificacionPostulante).where(
            VerificacionPostulante.id == verificacion_id,
            VerificacionPostulante.postulacion_id == postulacion_id,
        )
    )
    if verificacion is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Verificación no encontrada")
    return verificacion


@router.get("/{postulacion_id}/verificaciones", response_model=list[VerificacionOut])
def listar_verificaciones(
    postulacion_id: UUID,
    db: Session = Depends(get_db),
    _: Usuario = Depends(require_roles("super_admin", "reclutador", "entrevistador")),
) -> list[VerificacionOut]:
    return db.scalars(
        select(VerificacionPostulante).where(VerificacionPostulante.postulacion_id == postulacion_id)
    ).all()


@router.post(
    "/{postulacion_id}/verificaciones/{verificacion_id}/documento",
    response_model=VerificacionOut,
)
async def subir_documento_de_verificacion(
    postulacion_id: UUID,
    verificacion_id: UUID,
    file: UploadFile = File(...),
    db: Session = Depends(get_db),
    _: Usuario = Depends(require_roles("super_admin", "reclutador")),
) -> VerificacionOut:
    """Guarda el documento como evidencia y, si hay IA configurada, lo lee para
    adelantar `datos_extraidos`. No marca la verificación como completada: eso lo
    confirma el reclutador con el PATCH de abajo, revisando lo que se leyó."""
    verificacion = _get_verificacion_or_404(db, postulacion_id, verificacion_id)

    url = await almacenamiento_service.guardar_documento_de_verificacion(file)
    verificacion.documento_url = url

    extension = PurePosixPath(url).suffix.lower()
    tipo_archivo = EXTENSION_A_TIPO_ARCHIVO.get(extension)
    if tipo_archivo is not None and extraccion_verificacion_service.esta_configurado(db):
        nombre = PurePosixPath(url).name
        contenido = almacenamiento_service.leer_archivo_de_candidato(nombre)
        try:
            lectura = extraccion_verificacion_service.leer_documento(
                db,
                contenido=contenido,
                tipo=verificacion.tipo,
                tipo_archivo=tipo_archivo,
                media_type=MEDIA_TYPE_DE_IMAGEN.get(extension),
            )
            verificacion.datos_extraidos = lectura.model_dump(exclude={"motor", "aviso"})
        except extraccion_verificacion_service.ExtraccionFallida:
            # El documento quedó guardado igual; el reclutador lo revisa a mano.
            pass

    db.commit()
    db.refresh(verificacion)
    return verificacion


@router.patch("/{postulacion_id}/verificaciones/{verificacion_id}", response_model=VerificacionOut)
def confirmar_verificacion(
    postulacion_id: UUID,
    verificacion_id: UUID,
    payload: VerificacionActualizar,
    db: Session = Depends(get_db),
    current_user: Usuario = Depends(require_roles("super_admin", "reclutador")),
) -> VerificacionOut:
    from datetime import datetime, timezone

    verificacion = _get_verificacion_or_404(db, postulacion_id, verificacion_id)
    if payload.tiene_hallazgo is not None:
        verificacion.tiene_hallazgo = payload.tiene_hallazgo
    if payload.detalle is not None:
        verificacion.detalle = payload.detalle
    verificacion.estado = "completada"
    verificacion.verificado_por = current_user.id
    verificacion.verificado_en = datetime.now(timezone.utc)
    db.commit()
    db.refresh(verificacion)
    return verificacion
