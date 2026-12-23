"""Lectura del CV para rellenar el formulario de postulación.

Por qué no con expresiones regulares: el formulario pide ~40 campos, con tres listas
anidadas donde cada entrada tiene su institución, su nivel, su estado y sus fechas de
inicio y fin. Emparejar "Junio 2019 – Junio 2024" con la carrera correcta, o deducir
que "Especialista de Talento Humano" es un puesto senior, no es un problema de
patrones. El extractor anterior lo intentaba y fallaba en todo lo que no fuera el
correo o el teléfono.

Dos proveedores, en orden, y heurísticas al final:

1. **OpenRouter** — el proveedor de IA de la institución. Como no tiene una API de
   "documento" nativa (a diferencia de Claude), el PDF se convierte antes a imágenes,
   una por página (`pdf2image`), y se mandan todas juntas en el mismo mensaje.
2. **Claude directo** — de respaldo, si OpenRouter no está configurado o falla. Este sí
   acepta el PDF tal cual: un CV es un documento con columnas y tablas, y aplanarlo con
   `pdfplumber` despega las fechas de su empleo y pierde el orden de lectura.
3. **Heurísticas** — sin ningún proveedor configurado, o si los dos fallan: expresiones
   regulares sobre el texto plano. Saca cuatro datos y lo dice, en vez de aparentar que
   leyó el CV entero.

Lo que no esté en el CV se queda vacío (está dicho en el prompt y en el esquema, todo
opcional): una casilla vacía la rellena el candidato en diez segundos; un dato
inventado se queda en su ficha para siempre porque nadie lo vuelve a mirar.
"""

import base64
import io
import json
import logging
import re

import anthropic
import httpx
from fastapi import UploadFile
from pydantic import ValidationError
from sqlalchemy.orm import Session

from app.schemas.cv_extraido import CvExtraido, CvExtraidoOut
from app.services import configuracion_service

logger = logging.getLogger(__name__)

MODELO_ANTHROPIC_POR_DEFECTO = "claude-opus-5-5"
MODELO_OPENROUTER_POR_DEFECTO = "anthropic/claude-opus-5-5"
OPENROUTER_URL = "https://openrouter.ai/api/v1/chat/completions"

# Un CV largo son unas 10 páginas. El techo de salida va holgado porque la
# experiencia detallada de alguien con 20 años de carrera ocupa.
MAXIMO_TOKENS = 16000
TIEMPO_LIMITE = 120.0
# Más que esto ya no es un CV: es para no mandar (ni pagar) un documento entero
# por error. OpenRouter no tiene checkpoint por página como una importación masiva
# de verdad: un CV se lee entero en una sola llamada.
MAXIMO_PAGINAS_PDF = 10

INSTRUCCIONES = """Eres un asistente de recursos humanos que lee currículums y extrae sus datos \
para rellenar un formulario de postulación.

Reglas, en orden de importancia:

1. **No inventes nada.** Si un dato no está en el documento, déjalo vacío (null). Es \
preferible una casilla vacía a un dato supuesto: el candidato la completa, pero un \
dato inventado se queda en su ficha sin que nadie lo revise.
2. **No deduzcas datos sensibles.** El género y la nacionalidad solo se rellenan si el \
documento los dice literalmente. No los infieras del nombre, de la foto ni del país.
3. Copia los textos **como aparecen**, sin corregir mayúsculas ni traducir. Los \
títulos y nombres de empresa se respetan tal cual.
4. Las fechas van por mes y año separados. Si el CV solo da el año, deja el mes vacío. \
"Actualidad", "presente" o "a la fecha" significan `actualmente: true` y fin vacío.
5. Ordena educación y experiencia **de más reciente a más antigua**.
6. `jerarquia` solo si se deduce con claridad del puesto o de las funciones. Ante la \
duda, vacío.
7. En `descripcion` resume las funciones reales que liste el CV. No las adornes ni \
añadas logros que no estén escritos.
8. En `formacion_complementaria` van los cursos, capacitaciones, talleres, diplomados o \
certificaciones que **no** sean un título formal (eso va en `educacion`). Si el CV no \
distingue, usa el buen juicio: una maestría es `educacion`, un curso de dos días no.
"""


class ExtraccionNoConfigurada(RuntimeError):
    """Ni OpenRouter ni Claude tienen una clave puesta en Configuración."""


class ExtraccionFallida(RuntimeError):
    """Había una clave puesta, pero la llamada o la respuesta del proveedor fallaron.

    Distinto de `ExtraccionNoConfigurada`: aquí sí se esperaba una lectura buena, así
    que quien llama lo dice en el aviso en vez de callarlo.
    """


def modelo_anthropic_elegido(db: Session) -> str:
    return configuracion_service.leer(db, "anthropic_modelo") or MODELO_ANTHROPIC_POR_DEFECTO


def modelo_openrouter_elegido(db: Session) -> str:
    return configuracion_service.leer(db, "openrouter_modelo") or MODELO_OPENROUTER_POR_DEFECTO


def openrouter_configurado(db: Session) -> bool:
    return configuracion_service.leer_secreto(db, "openrouter_api_key") is not None


def anthropic_configurado(db: Session) -> bool:
    return configuracion_service.leer_secreto(db, "anthropic_api_key") is not None


def esta_configurado(db: Session) -> bool:
    return openrouter_configurado(db) or anthropic_configurado(db)


def _cuantos_campos_trae(extraido: CvExtraido) -> int:
    """Cuántos datos se encontraron de verdad. Es lo que distingue 'leyó poco' de 'falló'."""
    sueltos = sum(
        1
        for campo, valor in extraido.model_dump().items()
        if campo not in ("educacion", "idiomas", "experiencia", "otras_redes", "formacion_complementaria")
        and valor not in (None, "")
    )
    return (
        sueltos
        + len(extraido.educacion)
        + len(extraido.idiomas)
        + len(extraido.experiencia)
        + len(extraido.formacion_complementaria)
    )


def _aviso_si_pocos_datos(encontrados: int) -> str | None:
    return "Se leyeron pocos datos del documento: revisa el formulario con calma." if encontrados < 5 else None


# --------------------------------------------------------------- Claude directo


def _contenido_anthropic(contenido: bytes, *, tipo: str, texto: str | None, media_type: str | None) -> list[dict]:
    """El PDF y la foto viajan como el archivo en sí (Claude sí acepta un PDF tal
    cual); el `.docx`, como texto ya extraído."""
    if tipo == "pdf":
        return [
            {
                "type": "document",
                "source": {
                    "type": "base64",
                    "media_type": "application/pdf",
                    "data": base64.b64encode(contenido).decode(),
                },
            },
            {"type": "text", "text": "Extrae los datos de este currículum."},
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
            },
            {"type": "text", "text": "Extrae los datos de este currículum (es una foto o un escaneo)."},
        ]
    return [{"type": "text", "text": f"Extrae los datos de este currículum:\n\n{texto or ''}"}]


def _extraer_via_anthropic(
    db: Session, *, contenido: bytes, tipo: str, texto: str | None, media_type: str | None
) -> CvExtraidoOut:
    clave = configuracion_service.leer_secreto(db, "anthropic_api_key")
    if not clave:
        raise ExtraccionNoConfigurada("Falta la clave de la API de Claude")

    cliente = anthropic.Anthropic(api_key=clave, timeout=TIEMPO_LIMITE)
    try:
        respuesta = cliente.messages.parse(
            model=modelo_anthropic_elegido(db),
            max_tokens=MAXIMO_TOKENS,
            system=INSTRUCCIONES,
            messages=[
                {
                    "role": "user",
                    "content": _contenido_anthropic(contenido, tipo=tipo, texto=texto, media_type=media_type),
                }
            ],
            output_format=CvExtraido,
        )
    except (anthropic.APIStatusError, anthropic.APIConnectionError, anthropic.APITimeoutError) as error:
        raise ExtraccionFallida(f"Claude: {error}") from error

    extraido = respuesta.parsed_output
    if extraido is None:
        # El modelo puede quedarse sin tokens o declinar; se trata como lectura vacía
        # en vez de reventar la postulación.
        return CvExtraidoOut(
            motor="claude",
            aviso="No se pudo leer el documento. Rellena el formulario a mano.",
            campos_encontrados=0,
        )

    encontrados = _cuantos_campos_trae(extraido)
    return CvExtraidoOut(
        **extraido.model_dump(),
        motor="claude",
        campos_encontrados=encontrados,
        aviso=_aviso_si_pocos_datos(encontrados),
    )


# --------------------------------------------------------------- OpenRouter


def paginas_pdf_a_imagenes(contenido: bytes) -> list[bytes]:
    """OpenRouter, a diferencia de la API nativa de Claude, no acepta un PDF como
    documento: solo imágenes. Cada página se convierte a JPEG, en orden.

    Público (no `_privado`) porque `match_conocimientos_service` también lo usa: es
    el mismo problema (mandarle un PDF a OpenRouter), no algo propio de leer un CV."""
    from pdf2image import convert_from_bytes

    imagenes = convert_from_bytes(contenido, dpi=200, first_page=1, last_page=MAXIMO_PAGINAS_PDF)
    salida = []
    for img in imagenes:
        if img.width > 1800:
            ratio = 1800 / img.width
            img = img.resize((1800, int(img.height * ratio)))
        buffer = io.BytesIO()
        img.save(buffer, format="JPEG", quality=85)
        salida.append(buffer.getvalue())
    return salida


def _contenido_openrouter(contenido: bytes, *, tipo: str, texto: str | None, media_type: str | None) -> list[dict]:
    if tipo == "pdf":
        paginas = paginas_pdf_a_imagenes(contenido)
        bloques = [
            {
                "type": "image_url",
                "image_url": {"url": f"data:image/jpeg;base64,{base64.b64encode(p).decode()}"},
            }
            for p in paginas
        ]
        bloques.append(
            {"type": "text", "text": "Extrae los datos de este currículum (una o varias páginas, en orden)."}
        )
        return bloques
    if tipo == "imagen":
        return [
            {
                "type": "image_url",
                "image_url": {
                    "url": f"data:{media_type or 'image/jpeg'};base64,{base64.b64encode(contenido).decode()}"
                },
            },
            {"type": "text", "text": "Extrae los datos de este currículum (es una foto o un escaneo)."},
        ]
    return [{"type": "text", "text": f"Extrae los datos de este currículum:\n\n{texto or ''}"}]


_VALLADO_RE = re.compile(r"^```(?:json)?\s*|\s*```$", re.MULTILINE)


def _limpiar_json(texto: str) -> str:
    """Quita los ```json ... ``` con los que algunos modelos envuelven la respuesta
    aunque se les pida no hacerlo, y recorta cualquier texto suelto antes/después
    del objeto."""
    limpio = _VALLADO_RE.sub("", texto.strip())
    inicio, fin = limpio.find("{"), limpio.rfind("}")
    if inicio != -1 and fin != -1:
        fin_incluido = fin + 1
        limpio = limpio[inicio:fin_incluido]
    return limpio


def _extraer_via_openrouter(
    db: Session, *, contenido: bytes, tipo: str, texto: str | None, media_type: str | None
) -> CvExtraidoOut:
    clave = configuracion_service.leer_secreto(db, "openrouter_api_key")
    if not clave:
        raise ExtraccionNoConfigurada("Falta la clave de OpenRouter")

    # OpenRouter no tiene "output_format" como el SDK de Anthropic: el esquema se
    # describe en el propio prompt, a partir del esquema real de `CvExtraido` (uno
    # solo, para que la instrucción nunca se desincronice del schema de verdad).
    esquema = json.dumps(CvExtraido.model_json_schema(), ensure_ascii=False)
    sistema = (
        INSTRUCCIONES + "\n\nResponde ÚNICAMENTE con un objeto JSON válido que cumpla este esquema, "
        "sin markdown, sin backticks, sin explicaciones antes ni después:\n\n" + esquema
    )
    payload = {
        "model": modelo_openrouter_elegido(db),
        "temperature": 0,
        "max_tokens": MAXIMO_TOKENS,
        "messages": [
            {"role": "system", "content": sistema},
            {
                "role": "user",
                "content": _contenido_openrouter(contenido, tipo=tipo, texto=texto, media_type=media_type),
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
    except httpx.HTTPError as error:
        raise ExtraccionFallida(f"OpenRouter: no se pudo contactar ({error})") from error

    if respuesta.status_code != 200:
        raise ExtraccionFallida(f"OpenRouter respondió {respuesta.status_code}: {respuesta.text[:300]}")

    try:
        cuerpo = respuesta.json()
        contenido_texto = (cuerpo.get("choices") or [{}])[0].get("message", {}).get("content") or ""
    except (ValueError, KeyError, IndexError) as error:
        raise ExtraccionFallida(f"OpenRouter: respuesta con forma inesperada ({error})") from error

    if not contenido_texto:
        return CvExtraidoOut(
            motor="openrouter",
            aviso="No se pudo leer el documento. Rellena el formulario a mano.",
            campos_encontrados=0,
        )

    try:
        extraido = CvExtraido(**json.loads(_limpiar_json(contenido_texto)))
    except (json.JSONDecodeError, ValidationError) as error:
        raise ExtraccionFallida(f"OpenRouter: la respuesta no es un JSON válido ({error})") from error

    encontrados = _cuantos_campos_trae(extraido)
    return CvExtraidoOut(
        **extraido.model_dump(),
        motor="openrouter",
        campos_encontrados=encontrados,
        aviso=_aviso_si_pocos_datos(encontrados),
    )


# --------------------------------------------------------------- Deducción segura
#
# Rellenar, sin inventar, lo poco que se puede deducir de datos que YA se leyeron.
# La línea que no se cruza: género y nacionalidad (regla 2 del prompt) solo se
# rellenan si el documento los dice literalmente. Inferirlos del nombre, del país o
# de la foto sería adivinar algo sensible, y equivocarse ahí pesa más que dejarlo
# vacío. Lo de aquí abajo es distinto: son el mismo dato ya leído, visto desde otro
# campo (el código de país ya está en el teléfono; si ya hay una secundaria graduada
# en la lista de educación, la pregunta de sí/no ya tiene respuesta).

# Solo los países donde de verdad llegan candidatos, no una tabla mundial: una
# entrada mal puesta aquí asignaría un país equivocado con más confianza de la que
# el dato merece.
_PAIS_POR_CODIGO = {
    "+593": "Ecuador",
    "+57": "Colombia",
    "+51": "Perú",
    "+58": "Venezuela",
    "+1": "Estados Unidos",
    "+34": "España",
}

_CELULAR_ECUATORIANO_RE = re.compile(r"09\d{8}")


def _completar_por_deduccion(extraido: CvExtraidoOut) -> None:
    """Modifica `extraido` en el sitio con lo que se puede derivar de sus propios
    campos. No toca nada que ya tenga un valor."""
    if extraido.estudios_secundarios_completos is None:
        extraido.estudios_secundarios_completos = (
            any(
                (e.nivel_estudio or "").strip().lower() == "secundaria"
                and (e.estado_estudio or "").strip().lower() == "graduado"
                for e in extraido.educacion
            )
            or None
        )

    if extraido.telefono and not extraido.telefono_codigo_pais:
        digitos = re.sub(r"\D", "", extraido.telefono)
        if _CELULAR_ECUATORIANO_RE.fullmatch(digitos):
            extraido.telefono_codigo_pais = "+593"

    if not extraido.pais_residencia and extraido.telefono_codigo_pais:
        pais = _PAIS_POR_CODIGO.get(extraido.telefono_codigo_pais)
        if pais:
            extraido.pais_residencia = pais


# --------------------------------------------------------------- Orquestación


def extraer(
    db: Session, *, contenido: bytes, tipo: str, texto: str | None = None, media_type: str | None = None
) -> CvExtraidoOut:
    """Lee el CV y devuelve los campos del formulario.

    `tipo` es `"pdf"`, `"imagen"` o `"texto"`. Prueba OpenRouter primero (el
    proveedor de la institución); si no está configurado o falla, cae a Claude
    directo. Si ninguno está configurado, lanza `ExtraccionNoConfigurada`; si los que
    había configurados fallaron los dos, lanza `ExtraccionFallida`. Quien llama
    decide, en los dos casos, si cae a las heurísticas.
    """
    proveedores = (
        ("openrouter", openrouter_configurado(db), _extraer_via_openrouter),
        ("claude", anthropic_configurado(db), _extraer_via_anthropic),
    )

    errores: list[str] = []
    alguno_configurado = False
    for nombre, configurado, funcion in proveedores:
        if not configurado:
            continue
        alguno_configurado = True
        try:
            resultado = funcion(db, contenido=contenido, tipo=tipo, texto=texto, media_type=media_type)
            _completar_por_deduccion(resultado)
            return resultado
        except ExtraccionFallida as error:
            logger.warning("Lectura de CV con %s falló, se prueba el siguiente proveedor: %s", nombre, error)
            errores.append(str(error))

    if not alguno_configurado:
        raise ExtraccionNoConfigurada("Ni OpenRouter ni Claude están configurados en Configuración")
    raise ExtraccionFallida("; ".join(errores))


# --------------------------------------------------------------- Heurísticas


def desde_heuristicas(texto: str) -> CvExtraidoOut:
    """Lo que se puede sacar sin salir a internet: correo, teléfono, cédula y poco más.

    Es la red de seguridad, no el camino principal. Se marca `motor='heuristicas'`
    para que la pantalla pueda decir que el llenado fue parcial.
    """
    from app.services.cv_parser_service import parse_cv_text

    basico = parse_cv_text(texto)
    extraido = CvExtraido(
        nombres=basico.nombres,
        apellidos=basico.apellidos,
        email=basico.email,
        numero_documento=basico.cedula,
        telefono=basico.telefono,
    )
    resultado = CvExtraidoOut(
        **extraido.model_dump(),
        motor="heuristicas",
        campos_encontrados=_cuantos_campos_trae(extraido),
        aviso=(
            "La lectura automática del CV no está configurada, así que solo se "
            "rellenaron los datos básicos. Completa el resto a mano."
        ),
    )
    _completar_por_deduccion(resultado)
    return resultado


# --------------------------------------------------------------- Punto de entrada


def adjuntar_foto_del_pdf(resultado: CvExtraidoOut, contenido_pdf: bytes) -> None:
    """Si el PDF trae una foto de perfil reconocible, la guarda y la deja lista para
    que el formulario la enseñe. Nunca revienta la lectura del CV: si algo falla
    aquí, se sigue sin foto, igual que si el PDF nunca hubiera traído una."""
    from app.services import almacenamiento_service
    from app.services.cv_parser_service import extraer_foto_de_pdf

    try:
        foto = extraer_foto_de_pdf(contenido_pdf)
        if not foto:
            return
        resultado.foto_url = almacenamiento_service.guardar_foto_desde_bytes(foto)
        resultado.foto_preview = f"data:image/jpeg;base64,{base64.b64encode(foto).decode()}"
    except Exception as error:  # noqa: BLE001 — una foto que falla no tumba la lectura
        logger.warning("No se pudo extraer la foto del PDF: %s", error)


async def leer_cv(db: Session, archivo: UploadFile) -> CvExtraidoOut:
    """Lee el CV subido y devuelve los campos del formulario.

    El orden importa: se intenta un proveedor configurado y **solo** se cae a las
    heurísticas si no hay ninguno, o si el que había falló. Un fallo de red o de la
    API no se disimula: se devuelve el aviso, porque si hay una clave puesta el
    usuario espera la lectura buena y rellenarle cuatro campos en silencio le haría
    creer que el CV se leyó entero.
    """
    from app.services.cv_parser_service import extraer_texto_de_cv

    contenido, texto, es_pdf = await extraer_texto_de_cv(archivo)

    if not esta_configurado(db):
        resultado = desde_heuristicas(texto)
    else:
        try:
            resultado = extraer(db, contenido=contenido, tipo="pdf" if es_pdf else "texto", texto=texto)
        except ExtraccionFallida as error:
            resultado = desde_heuristicas(texto)
            resultado.aviso = (
                f"La lectura automática falló y solo se rellenaron los datos básicos. "
                f"Revisa el formulario completo. ({error})"
            )

    if es_pdf:
        adjuntar_foto_del_pdf(resultado, contenido)

    return resultado
