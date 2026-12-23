import uuid
from datetime import datetime

from sqlalchemy import Boolean, DateTime, ForeignKey, String, Text, func
from sqlalchemy.dialects.postgresql import JSONB, UUID
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.core.database import Base


class VerificacionPostulante(Base):
    """Antecedentes penales y títulos académicos de un postulante, por postulación.

    No es un robot que consulte el portal del Estado por su cuenta: esos portales
    (SENESCYT, Ministerio del Interior) exigen CAPTCHA y no tienen una API pública, así
    que quien consulta sigue siendo el reclutador. Lo que automatiza esta tabla es dos
    cosas: 1) recordarle al reclutador que faltan por verificar, creando una fila
    `pendiente` por cada tipo apenas la postulación entra a `evaluaciones`
    (`verificacion_service.ETAPA_DISPARADORA`), y 2) leerle el documento que descargó
    de esa consulta (vía IA, igual que el CV) para no tener que transcribirlo a mano.
    La fila nunca pasa a `completada` sola: eso lo confirma el reclutador.
    """

    __tablename__ = "verificaciones_postulante"

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    postulacion_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("postulaciones.id", ondelete="CASCADE"), nullable=False, index=True
    )
    # 'antecedentes_penales' o 'titulo_academico' (ver VerificacionTipo).
    tipo: Mapped[str] = mapped_column(String(50), nullable=False)
    estado: Mapped[str] = mapped_column(String(20), default="pendiente", nullable=False)
    # Antecedentes: True si el certificado sí registra antecedentes. Título: True si
    # se encontró al menos un título a su nombre. None mientras nadie lo confirma.
    tiene_hallazgo: Mapped[bool | None] = mapped_column(Boolean, nullable=True)
    detalle: Mapped[str | None] = mapped_column(Text, nullable=True)
    # Lo que devolvió la lectura automática del documento (lista de títulos, texto del
    # certificado...), antes de que el reclutador lo confirme o lo corrija.
    datos_extraidos: Mapped[dict | list | None] = mapped_column(JSONB, nullable=True)
    documento_url: Mapped[str | None] = mapped_column(String(255), nullable=True)
    verificado_por: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True), ForeignKey("usuarios.id"), nullable=True
    )
    verificado_en: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    creado_en: Mapped[datetime] = mapped_column(server_default=func.now())

    postulacion: Mapped["Postulacion"] = relationship()  # noqa: F821
