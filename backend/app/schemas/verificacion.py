from datetime import datetime
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field

TIPOS_VERIFICACION = ("antecedentes_penales", "titulo_academico")


class VerificacionOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: UUID
    postulacion_id: UUID
    tipo: str
    estado: str
    tiene_hallazgo: bool | None
    detalle: str | None
    datos_extraidos: dict | list | None
    documento_url: str | None
    verificado_por: UUID | None
    verificado_en: datetime | None
    creado_en: datetime


class AntecedentesOut(BaseModel):
    """El certificado de antecedentes, resumido para la tarjeta y el panel del pipeline."""

    documento_url: str | None
    observacion: str | None
    con_observacion: bool


class VerificacionActualizar(BaseModel):
    """Lo que confirma el reclutador. Marca la fila como completada."""

    tiene_hallazgo: bool | None = None
    detalle: str | None = None


class TituloLeido(BaseModel):
    titulo: str | None = None
    institucion: str | None = None


class LecturaDeVerificacion(BaseModel):
    """Lo que se le impone al modelo de IA al leer el documento subido.

    Un solo campo libre (`resumen`) más, cuando el tipo es título académico, la lista
    de títulos que el documento muestra. No se le pide a la IA que decida
    `tiene_hallazgo`: eso lo deduce el código (según si vino algo en `titulos` o según
    si el certificado de antecedentes dice que sí tiene registros), y lo confirma el
    reclutador — no es la IA quien decide algo tan sensible.
    """

    resumen: str = Field(description="Qué dice el documento, en una o dos frases, tal como aparece")
    titulos: list[TituloLeido] = Field(
        default_factory=list, description="Solo si el documento es una consulta de títulos académicos"
    )
    tiene_antecedentes: bool | None = Field(
        default=None,
        description="Solo si el documento es un certificado de antecedentes penales: dice explícitamente "
        "que SÍ o que NO tiene antecedentes. Si no lo dice con claridad, deja null.",
    )


class LecturaDeVerificacionOut(LecturaDeVerificacion):
    motor: str
    aviso: str | None = None
