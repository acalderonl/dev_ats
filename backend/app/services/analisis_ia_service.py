"""Lee el perfil de un candidato frente al puesto al que se postuló y devuelve sus
puntos fuertes, para la pestaña «Análisis IA» del panel del pipeline.

Por ahora usa **solo OpenRouter** (el proveedor de la institución, con el modelo que
esté elegido en Configuración), sin el respaldo de Claude directo que sí tienen
`extraccion_cv_service` y `extraccion_verificacion_service`: es una lectura de
conveniencia para el reclutador, no algo de lo que dependa que la postulación avance,
así que no se justifica pagar por un segundo proveedor si el primero falla — se dice
que no se pudo generar y se reintenta luego.

No decide nada por su cuenta (ni puntaje ni "contratar sí/no"): solo texto para que el
reclutador lo lea, igual que una nota de un colega.
"""

import json
import logging
import re

import httpx
from sqlalchemy.orm import Session

from app.models.postulacion import Postulacion
from app.schemas.analisis_ia import AnalisisIA
from app.services import configuracion_service

logger = logging.getLogger(__name__)

MODELO_POR_DEFECTO = "anthropic/claude-opus-5-5"
OPENROUTER_URL = "https://openrouter.ai/api/v1/chat/completions"
MAXIMO_TOKENS = 1200
TIEMPO_LIMITE = 60.0

TRAMOS_EXPERIENCIA = {
    "ninguna": "sin experiencia previa exigida",
    "hasta_1": "hasta 1 año",
    "1_a_3": "de 1 a 3 años",
    "3_a_5": "de 3 a 5 años",
    "mas_de_5": "más de 5 años",
}

INSTRUCCIONES = """Eres un asistente de selección de personal que lee el perfil de un candidato y el \
puesto al que se postuló, y señala los puntos fuertes de ese perfil para ese puesto en concreto.

Reglas:
1. **No inventes nada.** Usa solo lo que está en la ficha del candidato y en la descripción del puesto. \
Si el perfil trae poca información, da menos puntos fuertes en vez de rellenar con algo genérico.
2. Cada punto fuerte es concreto: nombra el dato real (la institución, el puesto anterior, el idioma, \
los años de experiencia), no una frase vacía como "buen candidato".
3. Si el perfil no calza bien con el puesto, dilo con honestidad en el resumen — esto no es publicidad \
del candidato, es una lectura para que el reclutador decida con más contexto.
4. No evalúes ni menciones edad, género, nacionalidad, fotografía ni nada que no sea mérito profesional.
"""


INSTRUCCIONES_PREGUNTA = """Eres un asistente de selección de personal. Te dan la ficha de un candidato, el \
puesto al que se postuló, y una pregunta concreta del reclutador sobre ese candidato. Respóndela en un párrafo \
corto, directo, en español.

Reglas:
1. **Responde solo con lo que está en la ficha.** Si la ficha no trae ese dato, dilo con esas palabras \
("La ficha no incluye eso") en vez de inventar o suponer.
2. No evalúes ni menciones edad, género, nacionalidad, fotografía ni nada que no sea mérito profesional, \
salvo que la pregunta sea literalmente sobre eso.
3. Nada de JSON ni formato especial: solo el texto de la respuesta.
"""


class AnalisisNoConfigurado(RuntimeError):
    pass


class AnalisisFallido(RuntimeError):
    pass


def openrouter_configurado(db: Session) -> bool:
    return configuracion_service.leer_secreto(db, "openrouter_api_key") is not None


def _texto_actividades(actividades: list[dict]) -> str:
    return "; ".join(a.get("texto", "") for a in actividades if a.get("texto"))


def _texto_educacion(educacion) -> str:
    partes = []
    for e in educacion:
        trozo = ", ".join(filter(None, [e.titulo, e.nivel_estudio, e.institucion]))
        if e.actualmente:
            trozo += " (en curso)"
        elif e.fin_anio:
            trozo += f" ({e.fin_anio})"
        if trozo:
            partes.append(trozo)
    return "; ".join(partes) or "sin información"


def _texto_experiencia(experiencia) -> str:
    partes = []
    for e in experiencia:
        trozo = ", ".join(filter(None, [e.puesto, e.empresa]))
        rango = f"{e.inicio_anio or '?'}–{'actualidad' if e.actualmente else (e.fin_anio or '?')}"
        if trozo:
            partes.append(f"{trozo} ({rango})")
    return "; ".join(partes) or "sin información"


def _texto_idiomas(idiomas) -> str:
    return "; ".join(f"{i.idioma} ({i.nivel_oral or i.nivel_escrito or 'nivel no especificado'})" for i in idiomas) or (
        "sin información"
    )


def _contexto_del_puesto(cargo) -> str:
    piezas = [f"Puesto: {cargo.nombre}"]
    if cargo.mision:
        piezas.append(f"Misión: {cargo.mision}")
    actividades = _texto_actividades(cargo.actividades)
    if actividades:
        piezas.append(f"Actividades: {actividades}")
    if cargo.experiencia_requerida:
        piezas.append(
            f"Experiencia requerida: {TRAMOS_EXPERIENCIA.get(cargo.experiencia_requerida, cargo.experiencia_requerida)}"
        )
    return "\n".join(piezas)


def _contexto_del_candidato(postulante) -> str:
    return "\n".join(
        [
            f"Nombre: {postulante.nombres} {postulante.apellidos}",
            f"Formación: {_texto_educacion(postulante.educacion)}",
            f"Experiencia: {_texto_experiencia(postulante.experiencia)}",
            f"Idiomas: {_texto_idiomas(postulante.idiomas)}",
        ]
    )


_VALLADO_RE = re.compile(r"^```(?:json)?\s*|\s*```$", re.MULTILINE)


def _limpiar_json(texto: str) -> str:
    limpio = _VALLADO_RE.sub("", texto.strip())
    inicio, fin = limpio.find("{"), limpio.rfind("}")
    if inicio != -1 and fin != -1:
        fin_incluido = fin + 1
        limpio = limpio[inicio:fin_incluido]
    return limpio


def generar(db: Session, postulacion: Postulacion) -> AnalisisIA:
    clave = configuracion_service.leer_secreto(db, "openrouter_api_key")
    if not clave:
        raise AnalisisNoConfigurado("OpenRouter no está configurado en Configuración")

    cargo = postulacion.convocatoria.vacante.cargo
    prompt = f"{_contexto_del_puesto(cargo)}\n\n--- Candidato ---\n{_contexto_del_candidato(postulacion.postulante)}"
    esquema = json.dumps(AnalisisIA.model_json_schema(), ensure_ascii=False)
    sistema = (
        INSTRUCCIONES + "\n\nResponde ÚNICAMENTE con un objeto JSON válido que cumpla este esquema, "
        "sin markdown, sin backticks, sin explicaciones antes ni después:\n\n" + esquema
    )
    modelo = configuracion_service.leer(db, "openrouter_modelo") or MODELO_POR_DEFECTO
    payload = {
        "model": modelo,
        "temperature": 0.2,
        "max_tokens": MAXIMO_TOKENS,
        "messages": [
            {"role": "system", "content": sistema},
            {"role": "user", "content": prompt},
        ],
    }

    try:
        respuesta = httpx.post(
            OPENROUTER_URL,
            headers={"Authorization": f"Bearer {clave}", "Content-Type": "application/json"},
            json=payload,
            timeout=TIEMPO_LIMITE,
        )
        respuesta.raise_for_status()
        contenido = respuesta.json()["choices"][0]["message"]["content"]
        return AnalisisIA.model_validate_json(_limpiar_json(contenido))
    except (httpx.HTTPError, KeyError, IndexError, ValueError) as error:
        logger.warning("Análisis IA con OpenRouter falló: %s", error)
        raise AnalisisFallido(f"OpenRouter: {error}") from error


def responder_pregunta(db: Session, postulacion: Postulacion, pregunta: str) -> str:
    """Una pregunta libre del reclutador sobre este candidato en concreto (p. ej.
    «¿tiene experiencia liderando equipos?»). No se guarda: es una consulta puntual,
    no una lectura que valga la pena recordar como `analisis_ia` sí."""
    clave = configuracion_service.leer_secreto(db, "openrouter_api_key")
    if not clave:
        raise AnalisisNoConfigurado("OpenRouter no está configurado en Configuración")

    cargo = postulacion.convocatoria.vacante.cargo
    contexto = f"{_contexto_del_puesto(cargo)}\n\n--- Candidato ---\n{_contexto_del_candidato(postulacion.postulante)}"
    modelo = configuracion_service.leer(db, "openrouter_modelo") or MODELO_POR_DEFECTO
    payload = {
        "model": modelo,
        "temperature": 0.2,
        "max_tokens": 500,
        "messages": [
            {"role": "system", "content": INSTRUCCIONES_PREGUNTA},
            {"role": "user", "content": f"{contexto}\n\n--- Pregunta del reclutador ---\n{pregunta}"},
        ],
    }

    try:
        respuesta = httpx.post(
            OPENROUTER_URL,
            headers={"Authorization": f"Bearer {clave}", "Content-Type": "application/json"},
            json=payload,
            timeout=TIEMPO_LIMITE,
        )
        respuesta.raise_for_status()
        return respuesta.json()["choices"][0]["message"]["content"].strip()
    except (httpx.HTTPError, KeyError, IndexError, ValueError) as error:
        logger.warning("Pregunta sobre candidato con OpenRouter falló: %s", error)
        raise AnalisisFallido(f"OpenRouter: {error}") from error
