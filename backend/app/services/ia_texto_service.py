"""Generación de texto con IA para dos pantallas: el borrador de un cargo nuevo, y el
texto del post con un tono elegido.

Mismo criterio que `extraccion_cv_service.py` (mismas dos claves de Configuración, el
mismo orden de proveedores), pero sin PDFs ni imágenes: aquí todo es texto de entrada
y de salida, así que el llamado es mucho más simple y no comparte código con aquel —
forzar una abstracción común por las dos líneas que sí se parecen (probar OpenRouter,
caer a Claude) habría costado más legibilidad de la que ahorra.
"""

import json
import logging
import re
from typing import Literal

import anthropic
import httpx
from pydantic import BaseModel, ValidationError
from sqlalchemy.orm import Session

from app.services import configuracion_service

logger = logging.getLogger(__name__)

MODELO_ANTHROPIC_POR_DEFECTO = "claude-opus-5-5"
MODELO_OPENROUTER_POR_DEFECTO = "anthropic/claude-opus-5-5"
OPENROUTER_URL = "https://openrouter.ai/api/v1/chat/completions"
MAXIMO_TOKENS = 2000
TIEMPO_LIMITE = 60.0

_VALLADO_RE = re.compile(r"^```(?:json)?\s*|\s*```$", re.MULTILINE)


class GeneracionNoConfigurada(RuntimeError):
    """Ni OpenRouter ni Claude tienen una clave puesta en Configuración."""


class GeneracionFallida(RuntimeError):
    """Había una clave puesta, pero la llamada o la respuesta del proveedor fallaron."""


def _modelo_anthropic(db: Session) -> str:
    return configuracion_service.leer(db, "anthropic_modelo") or MODELO_ANTHROPIC_POR_DEFECTO


def _modelo_openrouter(db: Session) -> str:
    return configuracion_service.leer(db, "openrouter_modelo") or MODELO_OPENROUTER_POR_DEFECTO


def _limpiar_json(texto: str) -> str:
    limpio = _VALLADO_RE.sub("", texto.strip())
    inicio, fin = limpio.find("{"), limpio.rfind("}")
    if inicio != -1 and fin != -1:
        limpio = limpio[inicio : fin + 1]
    return limpio


def _texto_via_anthropic(db: Session, *, sistema: str, mensaje: str) -> str:
    clave = configuracion_service.leer_secreto(db, "anthropic_api_key")
    if not clave:
        raise GeneracionNoConfigurada("Falta la clave de la API de Claude")
    cliente = anthropic.Anthropic(api_key=clave, timeout=TIEMPO_LIMITE)
    try:
        respuesta = cliente.messages.create(
            model=_modelo_anthropic(db),
            max_tokens=MAXIMO_TOKENS,
            system=sistema,
            messages=[{"role": "user", "content": mensaje}],
        )
    except (anthropic.APIStatusError, anthropic.APIConnectionError, anthropic.APITimeoutError) as error:
        raise GeneracionFallida(f"Claude: {error}") from error
    bloque = respuesta.content[0] if respuesta.content else None
    return bloque.text if bloque and bloque.type == "text" else ""


def _texto_via_openrouter(db: Session, *, sistema: str, mensaje: str) -> str:
    clave = configuracion_service.leer_secreto(db, "openrouter_api_key")
    if not clave:
        raise GeneracionNoConfigurada("Falta la clave de OpenRouter")
    payload = {
        "model": _modelo_openrouter(db),
        "temperature": 0.7,
        "max_tokens": MAXIMO_TOKENS,
        "messages": [
            {"role": "system", "content": sistema},
            {"role": "user", "content": mensaje},
        ],
    }
    try:
        respuesta = httpx.post(
            OPENROUTER_URL,
            headers={"Authorization": f"Bearer {clave}", "Content-Type": "application/json"},
            json=payload,
            timeout=TIEMPO_LIMITE,
        )
    except httpx.HTTPError as error:
        raise GeneracionFallida(f"OpenRouter: no se pudo contactar ({error})") from error
    if respuesta.status_code != 200:
        raise GeneracionFallida(f"OpenRouter respondió {respuesta.status_code}: {respuesta.text[:300]}")
    try:
        cuerpo = respuesta.json()
        return (cuerpo.get("choices") or [{}])[0].get("message", {}).get("content") or ""
    except (ValueError, KeyError, IndexError) as error:
        raise GeneracionFallida(f"OpenRouter: respuesta con forma inesperada ({error})") from error


def _generar_texto(db: Session, *, sistema: str, mensaje: str) -> str:
    """Prueba OpenRouter primero, Claude de respaldo — igual que la lectura de CV."""
    proveedores = (
        ("openrouter", _texto_via_openrouter),
        ("claude", _texto_via_anthropic),
    )
    alguno_configurado = False
    for nombre, funcion in proveedores:
        try:
            return funcion(db, sistema=sistema, mensaje=mensaje)
        except GeneracionNoConfigurada:
            continue
        except GeneracionFallida as error:
            alguno_configurado = True
            logger.warning("Generación con %s falló, se prueba el siguiente proveedor: %s", nombre, error)
    if not alguno_configurado:
        raise GeneracionNoConfigurada("No hay ninguna clave de IA configurada (OpenRouter o Claude)")
    raise GeneracionFallida("Ningún proveedor de IA configurado pudo generar el texto")


# ------------------------------------------------------------ Perfil de cargo


class PerfilCargoGenerado(BaseModel):
    mision: str | None = None
    actividades: list[str] = []
    experiencia_requerida: Literal["ninguna", "hasta_1", "1_a_3", "3_a_5", "mas_de_5"] | None = None


_SISTEMA_PERFIL_CARGO = """Eres un analista de talento humano que redacta el borrador de un \
descriptivo de puesto a partir únicamente del nombre del cargo.

Responde ÚNICAMENTE con un objeto JSON válido, sin markdown ni explicaciones, con esta forma:
{"mision": "una o dos frases que digan para qué existe el puesto", \
"actividades": ["de 3 a 6 actividades concretas, una por elemento"], \
"experiencia_requerida": "uno de: ninguna, hasta_1, 1_a_3, 3_a_5, mas_de_5"}

Es un borrador para que un reclutador lo revise y edite, no un texto final: razonable y genérico \
para ese cargo, sin inventar datos de una institución concreta (nombres de sistemas, cifras, \
programas) que no se puedan saber solo con el nombre del puesto."""


def generar_perfil_de_cargo(db: Session, nombre_cargo: str) -> PerfilCargoGenerado:
    texto = _generar_texto(db, sistema=_SISTEMA_PERFIL_CARGO, mensaje=f"Cargo: {nombre_cargo}")
    try:
        return PerfilCargoGenerado(**json.loads(_limpiar_json(texto)))
    except (json.JSONDecodeError, ValidationError) as error:
        raise GeneracionFallida(f"La respuesta no es un JSON válido ({error})") from error


# ------------------------------------------------------------------- Post

TONOS_DE_POST = ("serio", "divertido", "emotivo", "creativo")

_SISTEMA_POST = """Eres quien redacta el texto de una publicación de LinkedIn para anunciar una \
vacante. Te dan el texto base (misión del cargo y condiciones) y un tono. Reescribe ese texto en \
ese tono, sin inventar condiciones que no estén en el texto base (sueldo, horario, requisitos) y \
sin quitar el enlace para postular si aparece. Responde ÚNICAMENTE con el texto final del post, \
sin explicaciones ni comillas alrededor.

Estructura de referencia (la misma para los cuatro tonos; lo que cambia es el tono de la \
redacción, no esta forma):

1. Titular corto con un emoji al inicio (p. ej. "🚀 ¡Tenemos una oportunidad para [puesto]!").
2. Un párrafo breve presentando el puesto y, si está en el texto base, la ciudad o sede.
3. Una sección "✅ Requisitos" con los requisitos del texto base en viñetas, cada una en su \
propia línea empezando con "-".
4. Si el texto base trae actividades o funciones, una sección con un emoji (⚙️, 🎯 o similar) y \
un título como "Principales funciones", también en viñetas con "-".
5. Un cierre corto invitando a postular, con el enlace si está en el texto base.

Deja una línea en blanco entre cada sección. No inventes requisitos ni funciones que no estén \
en el texto base: si no los trae, omite esa sección en vez de inventarla.

Tonos (cambian el lenguaje, no la estructura de arriba):
- serio: profesional, directo, con emojis solo en los títulos de sección, no dentro de las frases.
- divertido: cercano, desenfadado, con más emojis dentro del texto, no solo en los títulos.
- emotivo: habla del impacto y el propósito del rol, con un tono cálido.
- creativo: busca un ángulo o una frase llamativa para el titular, manteniendo los datos reales."""


def generar_texto_de_post(db: Session, *, texto_base: str, tono: str) -> str:
    if tono not in TONOS_DE_POST:
        raise ValueError(f"Tono desconocido: {tono}")
    mensaje = f"Tono: {tono}\n\nTexto base:\n{texto_base}"
    return _generar_texto(db, sistema=_SISTEMA_POST, mensaje=mensaje).strip()
