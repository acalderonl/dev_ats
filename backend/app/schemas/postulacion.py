from datetime import datetime
from typing import Literal
from uuid import UUID

from pydantic import BaseModel, ConfigDict

from app.schemas.cargo import PreguntaFiltroOut
from app.schemas.entrevista import (
    EntrevistaAgendar,
    EntrevistaOut,
    ResultadoEntrevistaOut,
    ResultadoEntrevistaRegistrar,
)
from app.schemas.postulante import PostulanteOut, VideoRespuesta
from app.schemas.test_psicometrico import TestPsicometricoOut
from app.schemas.titulo import CertificadoDeTitulo
from app.schemas.verificacion import AntecedentesOut
from app.services import verificacion_service

EstadoPipeline = Literal[
    "pendiente_autorizacion",
    "postulacion_revisada",
    "en_revision",
    "preseleccionado",
    "entrevista",
    "evaluaciones",
    "contratado",
    "descartado",
]


class PostulacionOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: UUID
    # A qué convocatoria se postuló. `vacante_id` se deriva de ella y se mantiene
    # porque el pipeline agrupa por vacante, no por ronda.
    convocatoria_id: UUID
    convocatoria_numero: int
    vacante_id: UUID
    postulante_id: UUID
    respuestas_filtro: dict | None
    video_respuestas: list[VideoRespuesta] = []
    documento_nivel_educacion_url: str | None = None
    titulo_senescyt: CertificadoDeTitulo | None = None
    autorizado_por: UUID | None
    fecha_autorizacion: datetime | None
    estado_pipeline: str
    origen: str
    match_score: float | None
    descartado_automatico: bool
    rescatado: bool
    descartado_manual: bool
    creado_en: datetime
    postulante_nombres: str
    postulante_apellidos: str
    vacante_titulo: str
    es_interna: bool
    # `None` mientras nadie haya registrado el certificado de antecedentes.
    antecedentes: AntecedentesOut | None = None
    # `None` mientras no se haya agendado.
    entrevista: EntrevistaOut | None = None
    test_psicometrico: TestPsicometricoOut | None = None
    resultado_entrevista: ResultadoEntrevistaOut | None = None

    @classmethod
    def from_orm_enriquecido(cls, postulacion) -> "PostulacionOut":
        convocatoria = postulacion.convocatoria
        return cls(
            id=postulacion.id,
            convocatoria_id=postulacion.convocatoria_id,
            convocatoria_numero=convocatoria.numero,
            vacante_id=convocatoria.vacante_id,
            postulante_id=postulacion.postulante_id,
            respuestas_filtro=postulacion.respuestas_filtro,
            video_respuestas=postulacion.video_respuestas,
            documento_nivel_educacion_url=postulacion.documento_nivel_educacion_url,
            titulo_senescyt=postulacion.titulo_senescyt,
            autorizado_por=postulacion.autorizado_por,
            fecha_autorizacion=postulacion.fecha_autorizacion,
            estado_pipeline=postulacion.estado_pipeline,
            origen=postulacion.origen,
            match_score=float(postulacion.match_score) if postulacion.match_score is not None else None,
            descartado_automatico=postulacion.descartado_automatico,
            rescatado=postulacion.rescatado,
            descartado_manual=postulacion.descartado_manual,
            creado_en=postulacion.creado_en,
            postulante_nombres=postulacion.postulante.nombres,
            postulante_apellidos=postulacion.postulante.apellidos,
            vacante_titulo=convocatoria.vacante.titulo,
            es_interna=postulacion.es_interna,
            antecedentes=verificacion_service.antecedentes_de(postulacion),
            test_psicometrico=postulacion.test_psicometrico,
            resultado_entrevista=postulacion.resultado_entrevista,
            entrevista=EntrevistaOut.model_validate(postulacion.entrevista) if postulacion.entrevista else None,
        )


class PostulacionDetalleOut(PostulacionOut):
    """El panel lateral del candidato: lo mismo que `PostulacionOut` más su perfil
    completo (para Nombres/Género/Edad/Formación/Experiencia/CV) y las preguntas
    filtro del cargo, para poder mostrar junto a cada una la respuesta que está en
    `respuestas_filtro` (que solo guarda el id de la pregunta, no su texto)."""

    postulante: PostulanteOut
    acepto_privacidad_en: datetime | None = None
    preguntas_filtro: list[PreguntaFiltroOut] = []
    # Lo último que se generó, si alguna vez se generó. `None` es "nunca se pidió",
    # no "se intentó y no encontró nada".
    analisis_ia: dict | None = None

    @classmethod
    def from_orm_enriquecido(cls, postulacion) -> "PostulacionDetalleOut":
        base = PostulacionOut.from_orm_enriquecido(postulacion)
        cargo = postulacion.convocatoria.vacante.cargo
        return cls(
            **base.model_dump(),
            postulante=PostulanteOut.model_validate(postulacion.postulante),
            acepto_privacidad_en=postulacion.postulante.acepto_privacidad_en,
            preguntas_filtro=[PreguntaFiltroOut.model_validate(cpf.pregunta_filtro) for cpf in cargo.preguntas_filtro],
            analisis_ia=postulacion.analisis_ia,
        )


class PipelineStatusUpdate(BaseModel):
    estado_pipeline: EstadoPipeline
    # Obligatoria para entrar a "entrevista"; en el resto de etapas se ignora.
    entrevista: EntrevistaAgendar | None = None
    # Al pasar de "entrevista" a "evaluaciones", y al cerrar el proceso si aún no consta.
    resultado_entrevista: ResultadoEntrevistaRegistrar | None = None
