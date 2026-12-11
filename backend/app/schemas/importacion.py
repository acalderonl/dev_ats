from datetime import datetime
from uuid import UUID

from pydantic import BaseModel, ConfigDict


class ImportacionArchivoOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: UUID
    nombre_original: str
    estado: str
    error: str | None = None
    postulacion_id: UUID | None = None
    nombre_candidato: str | None = None


class ImportacionMasivaOut(BaseModel):
    """`total`/`completados`/`con_error`/`terminado` se calculan al armar la salida
    (no son columnas): contar los `archivos` es la única verdad, nunca un contador
    aparte que se pudiera desincronizar de ellos."""

    id: UUID
    convocatoria_id: UUID
    creado_en: datetime
    archivos: list[ImportacionArchivoOut] = []
    total: int
    completados: int
    con_error: int
    terminado: bool
