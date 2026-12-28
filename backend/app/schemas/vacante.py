from datetime import datetime, time, timedelta
from decimal import Decimal
from uuid import UUID

from pydantic import BaseModel, ConfigDict, EmailStr, Field, field_validator, model_validator

from app.models.vacante import CAMPOS_VISIBLES_POR_DEFECTO
from app.schemas.cargo import (
    Actividad,
    CompetenciaDelCargoOut,
    ItemDeEducacionOut,
    NivelDelCargoOut,
    PreguntaFiltroOut,
)
from app.schemas.convocatoria import ConvocatoriaOut

MAXIMO_CAMPOS_PERSONALIZADOS = 20


class CampoPersonalizado(BaseModel):
    etiqueta: str = Field(max_length=100)
    valor: str = Field(default="", max_length=500)
    # Si sale en la publicación (portal, post). Cada campo lo lleva aparte, porque los
    # inventa quien publica uno por uno: un interruptor único para todos no serviría.
    visible: bool = True

    @field_validator("etiqueta")
    @classmethod
    def etiqueta_con_contenido(cls, v: str) -> str:
        limpio = v.strip()
        if not limpio:
            raise ValueError("La etiqueta del campo no puede estar vacía")
        return limpio


CAMPOS_VISIBLES_CONOCIDOS = set(CAMPOS_VISIBLES_POR_DEFECTO)


class VacanteCreate(BaseModel):
    """Las condiciones del puesto. El título no está: sale del cargo.

    Nace en **borrador**: no lleva nada del ciclo, ni siquiera una convocatoria. Esa
    decisión se toma al activarla (`POST /{id}/activar`), que es también donde se pide
    la fecha límite y nace la convocatoria 1. Mientras está en borrador no hay nada que
    compartir ni publicar, porque no existe ningún enlace todavía.
    """

    cargo_id: int

    remuneracion: Decimal | None = Field(default=None, ge=0, max_digits=12, decimal_places=2)
    jornada_horas: Decimal | None = Field(default=None, gt=0, le=24, max_digits=4, decimal_places=2)
    hora_entrada: time | None = None
    hora_salida: time | None = None
    tipo_contrato_id: int | None = None
    # Sin límite si no se pone nada. Información interna: no tiene su propio ojo en
    # `campos_visibles` porque nunca sale en la publicación.
    plazas: int | None = Field(default=None, ge=1)
    campos_personalizados: list[CampoPersonalizado] = []
    # Qué de lo de arriba sale en la publicación (portal, post, tarjeta de LinkedIn).
    # El dato interno siempre existe; esto solo decide si se enseña hacia afuera.
    campos_visibles: dict[str, bool] = Field(default_factory=lambda: dict(CAMPOS_VISIBLES_POR_DEFECTO))

    # Sin "mixta": las dos casillas marcadas es lo que antes era mixta.
    visible_publica: bool = True
    visible_interna: bool = False
    destinatarios_internos: list[EmailStr] = []
    # Títulos/preguntas del paso 4 (videorespuesta). Solo tienen efecto si la vacante es
    # interna; como mucho dos, porque una sola grabación responde a todas (GrabadorDeVideo).
    preguntas_video: list[str] = []

    @field_validator("preguntas_video")
    @classmethod
    def preguntas_video_limpias(cls, v: list[str]) -> list[str]:
        limpias = [p.strip() for p in v if p.strip()]
        if len(limpias) > 2:
            raise ValueError("Como mucho dos preguntas de video")
        return limpias

    @field_validator("campos_personalizados")
    @classmethod
    def campos_sin_repetir_y_con_tope(cls, v: list[CampoPersonalizado]) -> list[CampoPersonalizado]:
        if len(v) > MAXIMO_CAMPOS_PERSONALIZADOS:
            raise ValueError(f"Como mucho {MAXIMO_CAMPOS_PERSONALIZADOS} campos personalizados")
        vistas = [c.etiqueta.strip().lower() for c in v]
        if len(vistas) != len(set(vistas)):
            raise ValueError("Hay dos campos personalizados con la misma etiqueta")
        return v

    @field_validator("campos_visibles")
    @classmethod
    def campos_visibles_conocidos(cls, v: dict[str, bool]) -> dict[str, bool]:
        # Se descarta lo que no se reconoce en vez de rechazarlo: una vacante guardada
        # antes de que `campos_personalizados` tuviera su propio `visible` todavía trae
        # esa clave vieja en lo que el formulario reenvía al editar, y eso no debería
        # impedir guardar el resto.
        conocidos = {k: val for k, val in v.items() if k in CAMPOS_VISIBLES_CONOCIDOS}
        return {**CAMPOS_VISIBLES_POR_DEFECTO, **conocidos}

    @model_validator(mode="after")
    def coherencia(self):
        if self.hora_entrada and self.hora_salida and self.hora_entrada == self.hora_salida:
            raise ValueError("La hora de entrada y la de salida no pueden ser la misma")
        if not self.visible_publica and not self.visible_interna:
            raise ValueError("La vacante tiene que ser visible en algún lado: pública, interna, o las dos")
        # Los destinatarios internos ya no se piden aquí (se gestionan aparte): una
        # vacante interna sin ellos todavía no puede usar "enviar interno", pero eso lo
        # avisa ese endpoint, no la creación de la vacante.
        return self


def calcular_hora_de_salida(entrada: time, horas: Decimal) -> time:
    """Entrada + jornada, dando la vuelta al reloj si cruza la medianoche."""
    base = datetime(2000, 1, 1, entrada.hour, entrada.minute)
    return (base + timedelta(hours=float(horas))).time()


class VacanteOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: UUID
    cargo_id: int
    titulo: str

    remuneracion: Decimal | None
    jornada_horas: Decimal | None
    hora_entrada: time | None
    hora_salida: time | None
    tipo_contrato_id: int | None
    plazas: int | None = None
    # Nombre resuelto. Se llama distinto que la relación del modelo a propósito:
    # `model_validate` mapea por nombre y tomaría el objeto ORM en lugar del texto.
    tipo_contrato_nombre: str | None = None
    campos_personalizados: list[CampoPersonalizado]
    campos_visibles: dict[str, bool]

    visible_publica: bool
    visible_interna: bool
    destinatarios_internos: list[str]
    preguntas_video: list[str]

    empleador_id: UUID
    # "borrador" | "activa" | "inactiva". `activa` es el equivalente en booleano (True
    # solo cuando estado == "activa"), para lo que solo necesita esa pregunta.
    estado: str
    activa: bool
    creado_en: datetime

    # De la más reciente a la primera. La actual es la primera de la lista.
    convocatorias: list[ConvocatoriaOut] = []
    convocatoria_actual: ConvocatoriaOut | None = None


class VacantePublicaOut(BaseModel):
    """Lo que ve el candidato. `id` y `slug` son de la **convocatoria**: es a lo que se postula."""

    model_config = ConfigDict(from_attributes=True)

    id: UUID
    vacante_id: UUID
    numero: int
    titulo: str
    slug: str
    fecha_limite: datetime
    cargo_nombre: str
    departamento: str
    remuneracion: Decimal | None = None
    hora_entrada: time | None = None
    hora_salida: time | None = None
    tipo_contrato: str | None = None
    campos_personalizados: list[CampoPersonalizado] = []
    preguntas_filtro: list[PreguntaFiltroOut] = []

    # El descriptivo del cargo (lo que el candidato ve como "requisitos del puesto"):
    # misión, actividades y lo exigido en educación, experiencia y competencias. Es del
    # cargo, no de la vacante, pero el candidato lo ve como una sola ficha.
    cargo_mision: str | None = None
    cargo_actividades: list[Actividad] = []
    niveles_educacion: list[NivelDelCargoOut] = []
    # Si el documento de educación que se exige es el certificado oficial de títulos. Un
    # cargo que pide el documento del bachillerato no: la SENESCYT no lo registra.
    exige_titulo_senescyt: bool = False
    titulos: list[ItemDeEducacionOut] = []
    areas_academicas: list[ItemDeEducacionOut] = []
    experiencia_requerida: str | None = None
    experiencia_empresas_similares: bool = False
    experiencia_cargos_similares: bool = False
    experiencia_interna_otros_cargos: bool = False
    competencias: list[CompetenciaDelCargoOut] = []
    # El paso 4 del formulario (videorespuesta) solo se ofrece en vacantes internas, y
    # solo si además hay preguntas configuradas para él.
    visible_interna: bool = False
    preguntas_video: list[str] = []


class VacanteListaPublicaOut(BaseModel):
    """Una fila del listado público (la landing antes del login): lo justo para una
    tarjeta, no el detalle completo que sí lleva `VacantePublicaOut`."""

    model_config = ConfigDict(from_attributes=True)

    id: UUID
    vacante_id: UUID
    titulo: str
    slug: str
    fecha_limite: datetime
    cargo_nombre: str
    departamento: str
    remuneracion: Decimal | None = None
    hora_entrada: time | None = None
    hora_salida: time | None = None
    tipo_contrato: str | None = None


class ImagenSubidaOut(BaseModel):
    url: str
