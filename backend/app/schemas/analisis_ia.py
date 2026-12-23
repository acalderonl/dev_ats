from datetime import datetime

from pydantic import BaseModel, Field


class AnalisisIA(BaseModel):
    """Lo que se le impone al modelo al analizar un perfil frente al puesto. Nada de
    `tiene_hallazgo` ni puntaje: es una lectura de texto para que el reclutador decida,
    no un filtro automático."""

    resumen: str = Field(description="Un párrafo breve: cómo se ve este perfil para este puesto en concreto")
    puntos_fuertes: list[str] = Field(
        description="De 3 a 6 puntos fuertes concretos del perfil, cada uno una frase corta. "
        "Basados solo en lo que trae la ficha: si hay poco que decir, menos puntos, no puntos inventados."
    )


class AnalisisIAOut(AnalisisIA):
    generado_en: datetime
    motor: str = "openrouter"


class PreguntaSobreCandidato(BaseModel):
    pregunta: str = Field(min_length=1, max_length=500)


class RespuestaSobreCandidato(BaseModel):
    respuesta: str
