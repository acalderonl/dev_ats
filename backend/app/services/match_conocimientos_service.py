"""Compara los conocimientos académicos que pide un cargo (`Cargo.competencias`,
tipo `academico`, sección «Formación» del descriptivo) contra el CV que subió el
candidato, con IA.

Por qué con IA y no comparando texto como el resto de `scoring_service`: un
conocimiento ("Ley Educativa LOEI", "Plataformas Min. Educación (CAS-AMIE)"...) es
texto libre que puede aparecer en cualquier parte del documento —la experiencia, un
curso, el resumen— no algo que viva en una columna fija como el título o el nivel de
estudio. Hace falta leer el documento de verdad.

Mismo proveedor y mismo orden que `extraccion_cv_service` (OpenRouter con el PDF
convertido a imágenes, Claude directo con el PDF tal cual, de respaldo) y la misma
filosofía: sin ninguna clave configurada, o si las dos llamadas fallan, el factor
queda sin resultado (`motor="vacio"`) en vez de inventar un match. Quien llama
(`scoring_service`, desde la tarea de Celery `scoring_tasks`) decide entonces no
contar ese factor en el puntaje, igual que un cargo que no exige nada en él.
"""

import base64
import json
import logging

import anthropic
import httpx
from sqlalchemy.orm import Session

from app.schemas.match_conocimientos import (
    ConocimientoEvaluado,
    ConocimientosEvaluadosLista,
    MatchConocimientosOut,
)
from app.services import configuracion_service
from app.services.extraccion_cv_service import (
    MODELO_ANTHROPIC_POR_DEFECTO,
    MODELO_OPENROUTER_POR_DEFECTO,
    OPENROUTER_URL,
    paginas_pdf_a_imagenes,
)

logger = logging.getLogger(__name__)

MAXIMO_TOKENS = 1500
TIEMPO_LIMITE = 60.0

INSTRUCCIONES = """Eres un asistente de selección de personal. Te dan una lista de conocimientos \
académicos que pide un puesto y el currículum de un candidato. Para cada conocimiento de la lista, di \
si el currículum lo respalda: porque lo nombra directamente, porque describe experiencia o cursos que \
lo implican con claridad, o porque es evidente del contexto (p. ej. años de experiencia en el área que \
ese conocimiento describe).

Reglas:
1. **Sé estricto.** Si el currículum no lo menciona ni se deduce con claridad, es `false`. No asumas \
que alguien del área "debe" saberlo.
2. Evalúa cada conocimiento de la lista exactamente una vez, con el mismo texto que se dio, ni más ni \
menos conocimientos de los que se pidieron.
"""


class MatchConocimientosFallido(RuntimeError):
    """Había una clave puesta, pero la llamada o la respuesta del proveedor fallaron."""


def _prompt_lista(nombres: list[str]) -> str:
    return "Conocimientos a evaluar:\n" + "\n".join(f"- {n}" for n in nombres)


def _limpiar_json_arreglo(texto: str) -> str:
    limpio = texto.strip()
    if limpio.startswith("```"):
        limpio = limpio.split("```", 2)[1]
        if limpio.startswith("json"):
            limpio = limpio[4:]
    inicio, fin = limpio.find("["), limpio.rfind("]")
    if inicio != -1 and fin != -1:
        limpio = limpio[inicio : fin + 1]
    return limpio.strip()


# --------------------------------------------------------------- Claude directo


def _contenido_anthropic(contenido: bytes, *, tipo: str, texto: str | None, media_type: str | None) -> list[dict]:
    """Mismo criterio que `extraccion_cv_service._contenido_anthropic`: el PDF y la
    foto viajan como el archivo en sí, el `.docx` como texto ya extraído."""
    if tipo == "pdf":
        return [
            {
                "type": "document",
                "source": {
                    "type": "base64",
                    "media_type": "application/pdf",
                    "data": base64.b64encode(contenido).decode(),
                },
            }
        ]
    if tipo == "imagen":
        return [
            {
                "type": "image",
                "source": {
                    "type": "base64",
                    "media_type": media_type or "image/jpeg",
                    "data": base64.b64encode(contenido).decode(),
                },
            }
        ]
    return [{"type": "text", "text": f"Currículum del candidato:\n\n{texto or ''}"}]


def _via_anthropic(
    db: Session, *, contenido: bytes, nombres: list[str], tipo: str, texto: str | None, media_type: str | None
) -> MatchConocimientosOut:
    clave = configuracion_service.leer_secreto(db, "anthropic_api_key")
    if not clave:
        raise MatchConocimientosFallido("Falta la clave de la API de Claude")

    modelo = configuracion_service.leer(db, "anthropic_modelo") or MODELO_ANTHROPIC_POR_DEFECTO
    cliente = anthropic.Anthropic(api_key=clave, timeout=TIEMPO_LIMITE)
    try:
        respuesta = cliente.messages.parse(
            model=modelo,
            max_tokens=MAXIMO_TOKENS,
            system=INSTRUCCIONES,
            messages=[
                {
                    "role": "user",
                    "content": [
                        *_contenido_anthropic(contenido, tipo=tipo, texto=texto, media_type=media_type),
                        {"type": "text", "text": _prompt_lista(nombres)},
                    ],
                }
            ],
            output_format=ConocimientosEvaluadosLista,
        )
    except (anthropic.APIStatusError, anthropic.APIConnectionError, anthropic.APITimeoutError) as error:
        raise MatchConocimientosFallido(f"Claude: {error}") from error

    parseado = respuesta.parsed_output
    resultados = parseado.resultados if parseado else []
    return MatchConocimientosOut(motor="claude", resultados=resultados)


# --------------------------------------------------------------- OpenRouter


def _contenido_openrouter(contenido: bytes, *, tipo: str, texto: str | None, media_type: str | None) -> list[dict]:
    if tipo == "pdf":
        paginas = paginas_pdf_a_imagenes(contenido)
        return [
            {"type": "image_url", "image_url": {"url": f"data:image/jpeg;base64,{base64.b64encode(p).decode()}"}}
            for p in paginas
        ]
    if tipo == "imagen":
        return [
            {
                "type": "image_url",
                "image_url": {
                    "url": f"data:{media_type or 'image/jpeg'};base64,{base64.b64encode(contenido).decode()}"
                },
            }
        ]
    return [{"type": "text", "text": f"Currículum del candidato:\n\n{texto or ''}"}]


def _via_openrouter(
    db: Session, *, contenido: bytes, nombres: list[str], tipo: str, texto: str | None, media_type: str | None
) -> MatchConocimientosOut:
    clave = configuracion_service.leer_secreto(db, "openrouter_api_key")
    if not clave:
        raise MatchConocimientosFallido("Falta la clave de OpenRouter")

    modelo = configuracion_service.leer(db, "openrouter_modelo") or MODELO_OPENROUTER_POR_DEFECTO
    esquema = json.dumps(ConocimientoEvaluado.model_json_schema(), ensure_ascii=False)
    sistema = (
        INSTRUCCIONES + "\n\nResponde ÚNICAMENTE con un arreglo JSON de objetos que cumplan este "
        "esquema, uno por cada conocimiento de la lista, sin markdown, sin backticks, sin "
        "explicaciones antes ni después:\n\n" + esquema
    )
    bloques = _contenido_openrouter(contenido, tipo=tipo, texto=texto, media_type=media_type)
    bloques.append({"type": "text", "text": _prompt_lista(nombres)})
    payload = {
        "model": modelo,
        "temperature": 0,
        "max_tokens": MAXIMO_TOKENS,
        "messages": [
            {"role": "system", "content": sistema},
            {"role": "user", "content": bloques},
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
        raise MatchConocimientosFallido(f"OpenRouter: no se pudo contactar ({error})") from error

    if respuesta.status_code != 200:
        raise MatchConocimientosFallido(f"OpenRouter respondió {respuesta.status_code}: {respuesta.text[:300]}")

    try:
        cuerpo = respuesta.json()
        contenido_texto = (cuerpo.get("choices") or [{}])[0].get("message", {}).get("content") or ""
        crudo = json.loads(_limpiar_json_arreglo(contenido_texto))
        resultados = [ConocimientoEvaluado(**item) for item in crudo]
    except (ValueError, KeyError, IndexError, TypeError) as error:
        raise MatchConocimientosFallido(f"OpenRouter: respuesta con forma inesperada ({error})") from error

    return MatchConocimientosOut(motor="openrouter", resultados=resultados)


def evaluar(
    db: Session,
    *,
    contenido: bytes,
    nombres: list[str],
    tipo: str,
    texto: str | None = None,
    media_type: str | None = None,
) -> MatchConocimientosOut:
    """Prueba OpenRouter primero y cae a Claude si falla — mismo orden que
    `extraccion_cv_service.extraer`. `tipo` es `pdf`/`imagen`/`texto`, igual que en
    `importacion_tasks.EXTENSION_A_TIPO` (el `.docx` llega ya convertido a texto
    plano por `cv_parser_service.extraer_texto_de_docx_bytes`, porque ningún
    proveedor acepta ese formato como documento). Sin ninguna clave configurada, o
    si las dos llamadas fallan, devuelve el aviso en vez de levantar: la tarea de
    Celery que llama esto decide entonces tratar el factor como no evaluado."""
    if not nombres:
        return MatchConocimientosOut(motor="vacio", resultados=[])

    if configuracion_service.leer_secreto(db, "openrouter_api_key"):
        try:
            return _via_openrouter(
                db, contenido=contenido, nombres=nombres, tipo=tipo, texto=texto, media_type=media_type
            )
        except MatchConocimientosFallido as error:
            logger.warning("Match de conocimientos con OpenRouter falló: %s", error)

    if configuracion_service.leer_secreto(db, "anthropic_api_key"):
        try:
            return _via_anthropic(
                db, contenido=contenido, nombres=nombres, tipo=tipo, texto=texto, media_type=media_type
            )
        except MatchConocimientosFallido as error:
            logger.warning("Match de conocimientos con Claude falló: %s", error)
            return MatchConocimientosOut(
                motor="vacio", resultados=[], aviso=f"No se pudo evaluar conocimientos académicos: {error}"
            )

    return MatchConocimientosOut(
        motor="vacio", resultados=[], aviso="Falta configurar OpenRouter o Claude en Configuración."
    )
