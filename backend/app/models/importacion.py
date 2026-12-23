import uuid
from datetime import datetime

from sqlalchemy import ForeignKey, Integer, String, Text, func
from sqlalchemy.dialects.postgresql import UUID
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.core.database import Base

# pendiente: en la cola, todavía no lo toma un worker.
# procesando: un worker lo está leyendo con Claude ahora mismo.
# completado: se creó la postulación; `postulacion_id` la identifica.
# error: no se pudo crear (archivo ilegible, faltan datos obligatorios, ya existía la
#   postulación); el porqué va en `error`.
ESTADOS_ARCHIVO = ("pendiente", "procesando", "completado", "error")


class ImportacionMasiva(Base):
    """Un lote de archivos subidos de una vez para una convocatoria.

    No lleva su propio "estado": se calcula contando cuántos de sus `archivos` siguen
    pendientes, procesando, completados o en error. La verdad vive en las filas hijas,
    no en un campo del lote que se pudiera desincronizar de ellas.
    """

    __tablename__ = "importaciones_masivas"

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    convocatoria_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("convocatorias.id", ondelete="CASCADE"), nullable=False, index=True
    )
    creado_por_id: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True), ForeignKey("usuarios.id", ondelete="SET NULL"), nullable=True
    )
    creado_en: Mapped[datetime] = mapped_column(server_default=func.now())

    convocatoria: Mapped["Convocatoria"] = relationship()  # noqa: F821
    creado_por: Mapped["Usuario | None"] = relationship()  # noqa: F821
    archivos: Mapped[list["ImportacionArchivo"]] = relationship(
        back_populates="importacion", cascade="all, delete-orphan", order_by="ImportacionArchivo.orden"
    )


class ImportacionArchivo(Base):
    """Un archivo del lote: su propio candidato, su propio resultado.

    Que uno falle (un PDF dañado, un documento sin cédula legible) no tira abajo el
    resto del lote: cada fila vive y falla por su cuenta.
    """

    __tablename__ = "importacion_archivos"

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    importacion_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("importaciones_masivas.id", ondelete="CASCADE"), nullable=False, index=True
    )
    orden: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    nombre_original: Mapped[str] = mapped_column(String(255), nullable=False)
    # "postulantes/<uuid>.pdf": el bucket de MinIO y el nombre del objeto, el mismo
    # archivo que queda como `cv_documento_url` si la postulación se crea.
    ruta_archivo: Mapped[str] = mapped_column(String(500), nullable=False)
    estado: Mapped[str] = mapped_column(String(20), default="pendiente", nullable=False)
    error: Mapped[str | None] = mapped_column(Text, nullable=True)
    postulacion_id: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True), ForeignKey("postulaciones.id", ondelete="SET NULL"), nullable=True
    )
    # Copiado de lo que se logró leer, aunque la fila termine en error: así la pantalla
    # puede mostrar "parecía ser Juan Pérez" sin tener que volver a abrir el archivo.
    nombre_candidato: Mapped[str | None] = mapped_column(String(300), nullable=True)

    importacion: Mapped["ImportacionMasiva"] = relationship(back_populates="archivos")
    postulacion: Mapped["Postulacion | None"] = relationship()  # noqa: F821
