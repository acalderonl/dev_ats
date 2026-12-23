from pydantic import BaseModel


class ConocimientoEvaluado(BaseModel):
    """Un conocimiento académico del cargo (`Cargo.competencias`, tipo `academico`),
    y si el CV del candidato lo respalda, según la IA."""

    nombre: str
    encontrado: bool


class ConocimientosEvaluadosLista(BaseModel):
    """Envoltorio para que Claude (`messages.parse`) tenga un objeto de salida, no un
    arreglo suelto — mismo motivo que `CvExtraido` es un objeto y no una lista."""

    resultados: list[ConocimientoEvaluado]


class MatchConocimientosOut(BaseModel):
    """`motor` es `openrouter`/`claude` si alguno respondió, o `vacio` si no hay
    clave configurada o las dos llamadas fallaron — igual que `CvExtraidoOut`, el
    factor queda sin resultado en vez de inventar un match."""

    motor: str
    resultados: list[ConocimientoEvaluado] = []
    aviso: str | None = None
