from datetime import datetime
from typing import Literal
from uuid import UUID

from pydantic import AwareDatetime, BaseModel, ConfigDict


class EntrevistaAgendar(BaseModel):
    # Con zona horaria obligatoria: sin ella, "las 10" serían las 5 en Ecuador.
    fecha_hora: AwareDatetime
    entrevistador_id: UUID


class EntrevistaOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: UUID
    fecha_hora: datetime
    entrevistador_id: UUID
    entrevistador_nombre: str


class ResultadoEntrevistaRegistrar(BaseModel):
    idoneo: bool
    # La casilla "he leído lo mencionado": sin marcarla no se registra.
    leido: Literal[True]


class ResultadoEntrevistaOut(BaseModel):
    idoneo: bool
    registrado_por: str
    registrado_en: datetime


class EntrevistaEnAgendaOut(EntrevistaOut):
    postulacion_id: UUID
    candidato: str
    vacante_titulo: str


class EntrevistadorOut(BaseModel):
    """Lo justo para elegir a alguien en la lista, sin dar acceso a la de usuarios."""

    model_config = ConfigDict(from_attributes=True)

    id: UUID
    nombres: str
    apellidos: str
