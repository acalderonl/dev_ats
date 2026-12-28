import uuid
from datetime import datetime

from sqlalchemy import DateTime, ForeignKey, func
from sqlalchemy.dialects.postgresql import UUID
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.core.database import Base


class Entrevista(Base):
    """Cuándo se entrevista a un candidato y qué usuario interno lo entrevista.

    Una por postulación: reagendar cambia la fila, no añade otra. Sin ella nadie entra
    a la etapa "entrevista" (`entrevista_service.agendar_al_mover`).
    """

    __tablename__ = "entrevistas"

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    postulacion_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("postulaciones.id", ondelete="CASCADE"), nullable=False, unique=True, index=True
    )
    entrevistador_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("usuarios.id"), nullable=False, index=True
    )
    fecha_hora: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    agendada_por: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), ForeignKey("usuarios.id"), nullable=False)
    creado_en: Mapped[datetime] = mapped_column(server_default=func.now())

    postulacion: Mapped["Postulacion"] = relationship(back_populates="entrevista")  # noqa: F821
    entrevistador: Mapped["Usuario"] = relationship(foreign_keys=[entrevistador_id])  # noqa: F821

    @property
    def entrevistador_nombre(self) -> str:
        return f"{self.entrevistador.nombres} {self.entrevistador.apellidos}"
