"""Lectura del documento que el reclutador descargó de la consulta pública (SENESCYT
para títulos, Ministerio del Interior para antecedentes penales) y sube como evidencia.

No hay scraping de esos portales: tienen CAPTCHA y no publican una API, así que quien
consulta sigue siendo una persona. Lo único que se automatiza es leer el PDF o la
captura que ya descargó, con el mismo criterio de `extraccion_cv_service`: OpenRouter
primero (el PDF se convierte a imágenes), Claude directo de respaldo, y si ninguno está
configurado o ambos fallan, se dice explícitamente en vez de aparentar que se leyó.
"""

import base64
import json
import logging
import re

import anthropic
import httpx
from sqlalchemy.orm import Session

from app.schemas.verificacion import LecturaDeVerificacion, LecturaDeVerificacionOut
from app.services import configuracion_service

logger = logging.getLogger(__name__)

MODELO_ANTHROPIC_POR_DEFECTO = "claude-opus-5-5"
MODELO_OPENROUTER_POR_DEFECTO = "anthropic/claude-opus-5-5"
OPENROUTER_URL = "https://openrouter.ai/api/v1/chat/completions"
MAXIMO_TOKENS = 2000
TIEMPO_LIMITE = 60.0

INSTRUCCIONES_POR_TIPO = {
    "antecedentes_penales": (
        "Eres un asistente que lee certificados de antecedentes penales emitidos por una entidad "
        "oficial ecuatoriana. Di en `resumen` qué dice el certificado. En `tiene_antecedentes` pon "
        "true si el documento declara explícitamente que la persona SÍ registra antecedentes, false "
        "si declara explícitamente que NO registra ninguno, y null si no lo dice con esa claridad. "
        "No inventes nada que el documento no diga."
    ),
    "titulo_academico": (
        "Eres un asistente que lee el resultado de una consulta de títulos académicos registrados "
        "(por ejemplo de SENESCYT, Ecuador). En `titulos` lista cada título encontrado con su "
        "institución, tal como aparecen. Si el documento dice que no se encontró ningún título, deja "
        "`titulos` vacío y dilo en `resumen`. No inventes títulos que no estén en el documento."
    ),
}


class ExtraccionNoConfigurada(RuntimeError):
    pass


class ExtraccionFallida(RuntimeError):
    pass


def esta_configurado(db: Session) -> bool:
    return (
        configuracion_service.leer_secreto(db, "openrouter_api_key") is not None
        or configuracion_service.leer_secreto(db, "anthropic_api_key") is not None
    )


def _contenido_anthropic(contenido: bytes, *, tipo_archivo: str, media_type: str | None) -> list[dict]:
    if tipo_archivo == "pdf":
        bloque = {
            "type": "document",
            "source": {"type": "base64", "media_type": "application/pdf", "data": base64.b64encode(contenido).decode()},
        }
    else:
        bloque = {
            "type": "image",
            "source": {
                "type": "base64",
                "media_type": media_type or "image/jpeg",
                "data": base64.b64encode(contenido).decode(),
            },
        }
    return [bloque, {"type": "text", "text": "Lee este documento."}]


def _extraer_via_anthropic(db: Session, *, contenido: bytes, tipo: str, tipo_archivo: str, media_type: str | None):
    clave = configuracion_service.leer_secreto(db, "anthropic_api_key")
    if not clave:
        raise ExtraccionNoConfigurada("Falta la clave de la API de Claude")

    cliente = anthropic.Anthropic(api_key=clave, timeout=TIEMPO_LIMITE)
    try:
        respuesta = cliente.messages.parse(
            model=configuracion_service.leer(db, "anthropic_modelo") or MODELO_ANTHROPIC_POR_DEFECTO,
            max_tokens=MAXIMO_TOKENS,
            system=INSTRUCCIONES_POR_TIPO[tipo],
            messages=[
                {
                    "role": "user",
                    "content": _contenido_anthropic(contenido, tipo_archivo=tipo_archivo, media_type=media_type),
                }
            ],
            output_format=LecturaDeVerificacion,
        )
    except (anthropic.APIStatusError, anthropic.APIConnectionError, anthropic.APITimeoutError) as error:
        raise ExtraccionFallida(f"Claude: {error}") from error

    extraido = respuesta.parsed_output
    if extraido is None:
        return LecturaDeVerificacionOut(resumen="", motor="claude", aviso="No se pudo leer el documento.")
    return LecturaDeVerificacionOut(**extraido.model_dump(), motor="claude")


def _paginas_del_pdf_a_imagenes(contenido: bytes) -> list[bytes]:
    import io

    from pdf2image import convert_from_bytes

    imagenes = convert_from_bytes(contenido, dpi=200, first_page=1, last_page=5)
    salida = []
    for img in imagenes:
        if img.width > 1800:
            ratio = 1800 / img.width
            img = img.resize((1800, int(img.height * ratio)))
        buffer = io.BytesIO()
        img.save(buffer, format="JPEG", quality=85)
        salida.append(buffer.getvalue())
    return salida


def _contenido_openrouter(contenido: bytes, *, tipo_archivo: str, media_type: str | None) -> list[dict]:
    if tipo_archivo == "pdf":
        bloques = [
            {"type": "image_url", "image_url": {"url": f"data:image/jpeg;base64,{base64.b64encode(p).decode()}"}}
            for p in _paginas_del_pdf_a_imagenes(contenido)
        ]
    else:
        bloques = [
            {
                "type": "image_url",
                "image_url": {
                    "url": f"data:{media_type or 'image/jpeg'};base64,{base64.b64encode(contenido).decode()}"
                },
            }
        ]
    bloques.append({"type": "text", "text": "Lee este documento."})
    return bloques


_VALLADO_RE = re.compile(r"^```(?:json)?\s*|\s*```$", re.MULTILINE)


def _limpiar_json(texto: str) -> str:
    limpio = _VALLADO_RE.sub("", texto.strip())
    inicio, fin = limpio.find("{"), limpio.rfind("}")
    if inicio != -1 and fin != -1:
        fin_incluido = fin + 1
        limpio = limpio[inicio:fin_incluido]
    return limpio


def _extraer_via_openrouter(db: Session, *, contenido: bytes, tipo: str, tipo_archivo: str, media_type: str | None):
    clave = configuracion_service.leer_secreto(db, "openrouter_api_key")
    if not clave:
        raise ExtraccionNoConfigurada("Falta la clave de OpenRouter")

    esquema = json.dumps(LecturaDeVerificacion.model_json_schema(), ensure_ascii=False)
    sistema = (
        INSTRUCCIONES_POR_TIPO[tipo] + "\n\nResponde ÚNICAMENTE con un objeto JSON válido que cumpla este "
        "esquema, sin markdown, sin backticks, sin explicaciones antes ni después:\n\n" + esquema
    )
    payload = {
        "model": configuracion_service.leer(db, "openrouter_modelo") or MODELO_OPENROUTER_POR_DEFECTO,
        "temperature": 0,
        "max_tokens": MAXIMO_TOKENS,
        "messages": [
            {"role": "system", "content": sistema},
            {
                "role": "user",
                "content": _contenido_openrouter(contenido, tipo_archivo=tipo_archivo, media_type=media_type),
            },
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
        contenido_texto = respuesta.json()["choices"][0]["message"]["content"]
        extraido = LecturaDeVerificacion.model_validate_json(_limpiar_json(contenido_texto))
    except (httpx.HTTPError, KeyError, IndexError, ValueError) as error:
        raise ExtraccionFallida(f"OpenRouter: {error}") from error

    return LecturaDeVerificacionOut(**extraido.model_dump(), motor="openrouter")


def leer_documento(
    db: Session, *, contenido: bytes, tipo: str, tipo_archivo: str, media_type: str | None
) -> LecturaDeVerificacionOut:
    """`tipo` es 'antecedentes_penales' o 'titulo_academico'; `tipo_archivo` es 'pdf' o 'imagen'.

    Mismo orden que `extraccion_cv_service.extraer`: OpenRouter primero, Claude de
    respaldo. Si ninguno está configurado, lanza `ExtraccionNoConfigurada`; si los que
    había configurados fallaron los dos, lanza `ExtraccionFallida`.
    """
    proveedores = (
        (
            "openrouter",
            configuracion_service.leer_secreto(db, "openrouter_api_key") is not None,
            _extraer_via_openrouter,
        ),
        ("claude", configuracion_service.leer_secreto(db, "anthropic_api_key") is not None, _extraer_via_anthropic),
    )

    errores: list[str] = []
    alguno_configurado = False
    for nombre, configurado, funcion in proveedores:
        if not configurado:
            continue
        alguno_configurado = True
        try:
            return funcion(db, contenido=contenido, tipo=tipo, tipo_archivo=tipo_archivo, media_type=media_type)
        except ExtraccionFallida as error:
            logger.warning("Lectura de verificación con %s falló, se prueba el siguiente proveedor: %s", nombre, error)
            errores.append(str(error))

    if not alguno_configurado:
        raise ExtraccionNoConfigurada("Ni OpenRouter ni Claude están configurados en Configuración")
    raise ExtraccionFallida("; ".join(errores))
