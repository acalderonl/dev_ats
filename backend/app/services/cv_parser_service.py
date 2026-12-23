"""Motor de extracción heurística de datos desde CVs en PDF/DOCX.

No usa NLP ni modelos de IA: aplica expresiones regulares y palabras clave sobre el
texto plano extraído del documento. Es un punto de partida funcional; CVs con
formatos muy variados requerirán ajustar los patrones o incorporar un modelo de
extracción de entidades más adelante.
"""

import io
import re

import docx2txt
import pdfplumber
from fastapi import HTTPException, UploadFile, status

from app.schemas.postulante import CvParseadoOut, ExperienciaLaboral, FormacionSuperior

EMAIL_RE = re.compile(r"[\w.+-]+@[\w-]+\.[\w.-]+")
PHONE_RE = re.compile(r"(?:\+?593|0)?\s?9\d{2}[\s.-]?\d{3}[\s.-]?\d{3}\b|\b0\d{9}\b")
CEDULA_RE = re.compile(r"\b\d{10}\b")
EDAD_RE = re.compile(r"\bedad[:\s]+(\d{1,2})\b", re.IGNORECASE)
RANGO_FECHAS_RE = re.compile(r"(\d{4})\s*[-–a]{1,3}\s*(\d{4}|actualidad|presente|actual)", re.IGNORECASE)

NIVEL_KEYWORDS: list[tuple[str, str]] = [
    ("maestría", "Cuarto Nivel"),
    ("máster", "Cuarto Nivel"),
    ("posgrado", "Cuarto Nivel"),
    ("mba", "Cuarto Nivel"),
    ("ingenier", "Tercer Nivel"),
    ("licenciad", "Tercer Nivel"),
    ("universi", "Tercer Nivel"),
    ("tecnológ", "Tecnológico"),
    ("técnic", "Técnico"),
]

SUPPORTED_EXTENSIONS = {".pdf", ".docx", ".doc"}


ARCHIVO_ILEGIBLE = "El archivo está dañado o no es un {formato} válido. Vuelve a exportarlo e inténtalo de nuevo."


def _extract_text_from_pdf(raw: bytes) -> str:
    """Un PDF roto es un error del usuario, no del servidor: 422 y no 500."""
    try:
        text_chunks: list[str] = []
        with pdfplumber.open(io.BytesIO(raw)) as pdf:
            for page in pdf.pages:
                text_chunks.append(page.extract_text() or "")
        return "\n".join(text_chunks)
    except Exception:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail=ARCHIVO_ILEGIBLE.format(formato="PDF"),
        )


def _extract_text_from_docx(raw: bytes) -> str:
    """Un `.docx` es un zip. Si no lo es, `docx2txt` lanza `BadZipFile`.

    Sin este try el fallo salía como 500, que le dice al candidato que el problema
    es nuestro cuando el archivo es suyo.
    """
    try:
        with io.BytesIO(raw) as buffer:
            return docx2txt.process(buffer) or ""
    except Exception:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail=ARCHIVO_ILEGIBLE.format(formato="Word (.docx)"),
        )


# Proporción ancho/alto razonable para una foto de perfil: cuadrada o algo vertical.
# Fuera de este rango es casi siempre un encabezado, una franja decorativa o un logo
# apaisado, no una cara. El tamaño mínimo descarta íconos.
_PROPORCION_DE_FOTO = (0.6, 1.3)
_LADO_MINIMO_DE_FOTO = 100


def extraer_foto_de_pdf(contenido: bytes) -> bytes | None:
    """La foto de perfil que trae el PDF en su primera página, como JPEG, o `None`
    si no encuentra ninguna reconstruible.

    No es IA: un modelo de visión puede *describir* una imagen, pero no devolverla.
    Esto extrae, byte a byte, la imagen que el PDF ya trae incrustada —la misma que
    insertó quien armó el CV—, con una heurística de tamaño y proporción para elegir
    la que probablemente sea la foto y no un logo o un ícono.

    Cuando el PDF la trae ya comprimida como JPEG o PNG (lo más común), se devuelve
    tal cual. Cuando son píxeles crudos (`FlateDecode`), se reconstruye con Pillow a
    partir del ancho, el alto y el número de componentes de color que declara el PDF;
    si esa cuenta no cuadra (una paleta indexada, menos de 8 bits...), se descarta en
    vez de arriesgarse a guardar una imagen con los colores corridos.
    """
    try:
        with pdfplumber.open(io.BytesIO(contenido)) as pdf:
            if not pdf.pages:
                return None
            candidatas = []
            for img in pdf.pages[0].images:
                ancho, alto = img.get("srcsize") or (img.get("width"), img.get("height"))
                if not ancho or not alto:
                    continue
                if ancho < _LADO_MINIMO_DE_FOTO or alto < _LADO_MINIMO_DE_FOTO:
                    continue
                proporcion = ancho / alto
                if not (_PROPORCION_DE_FOTO[0] <= proporcion <= _PROPORCION_DE_FOTO[1]):
                    continue
                candidatas.append((ancho * alto, ancho, alto, img))

            if not candidatas:
                return None
            candidatas.sort(key=lambda c: c[0], reverse=True)
            _, ancho, alto, mejor = candidatas[0]

            try:
                datos = mejor["stream"].get_data()
            except Exception:
                return None

            if datos[:3] == b"\xff\xd8\xff" or datos[:8] == b"\x89PNG\r\n\x1a\n":
                return datos

            if ancho * alto == 0:
                return None
            componentes = len(datos) / (ancho * alto)
            modo = {1: "L", 3: "RGB", 4: "CMYK"}.get(round(componentes))
            if modo is None or abs(componentes - round(componentes)) > 0.01:
                return None

            from PIL import Image

            imagen = Image.frombytes(modo, (ancho, alto), datos)
            buffer = io.BytesIO()
            imagen.convert("RGB").save(buffer, format="JPEG", quality=88)
            return buffer.getvalue()
    except Exception:
        # Una foto que no se pudo sacar no es un motivo para que falle la lectura
        # del CV entero: se sigue sin ella, igual que si nunca hubiera habido una.
        return None


def extraer_texto_de_docx_bytes(raw: bytes) -> str:
    """Igual que `_extract_text_from_docx`, pero público: lo usa la importación masiva
    (`app/tasks/importacion_tasks.py`), que ya tiene los bytes en disco y no un
    `UploadFile` de una petición HTTP."""
    return _extract_text_from_docx(raw)


def _guess_nombres_apellidos(lines: list[str]) -> tuple[str | None, str | None]:
    for line in lines[:5]:
        cleaned = line.strip()
        words = [w for w in cleaned.split() if w.isalpha()]
        if 2 <= len(words) <= 5 and cleaned == cleaned.title():
            mid = max(1, len(words) // 2)
            return " ".join(words[:mid]), " ".join(words[mid:])
    return None, None


def _guess_nivel_instruccion(text_lower: str) -> str | None:
    for keyword, nivel in NIVEL_KEYWORDS:
        if keyword in text_lower:
            return nivel
    return None


def _guess_experiencia(lines: list[str]) -> list[ExperienciaLaboral]:
    experiencias: list[ExperienciaLaboral] = []
    for line in lines:
        match = RANGO_FECHAS_RE.search(line)
        if not match:
            continue
        desde, hasta_raw = match.group(1), match.group(2)
        actualmente = hasta_raw.lower() in {"actualidad", "presente", "actual"}
        experiencias.append(
            ExperienciaLaboral(
                cargo=line.split("-")[0].strip()[:120] if "-" in line else line.strip()[:120],
                empresa=None,
                fecha_desde=f"{desde}-01-01",
                fecha_hasta=None if actualmente else f"{hasta_raw}-01-01",
                actualmente=actualmente,
            )
        )
        if len(experiencias) >= 5:
            break
    return experiencias


def parse_cv_text(raw_text: str) -> CvParseadoOut:
    lines = [line for line in raw_text.splitlines() if line.strip()]
    text_lower = raw_text.lower()

    email_match = EMAIL_RE.search(raw_text)
    phone_match = PHONE_RE.search(raw_text)
    cedula_match = CEDULA_RE.search(raw_text)
    edad_match = EDAD_RE.search(text_lower)
    nombres, apellidos = _guess_nombres_apellidos(lines)

    return CvParseadoOut(
        nombres=nombres,
        apellidos=apellidos,
        edad=int(edad_match.group(1)) if edad_match else None,
        cedula=cedula_match.group(0) if cedula_match else None,
        email=email_match.group(0) if email_match else None,
        telefono=phone_match.group(0) if phone_match else None,
        formacion_superior=FormacionSuperior(estado="por confirmar") if "universi" in text_lower else None,
        nivel_instruccion=_guess_nivel_instruccion(text_lower),
        titulos=[],
        experiencia_laboral=_guess_experiencia(lines),
        texto_extraido_parcial=raw_text[:500],
    )


MAXIMO_BYTES_DEL_CV = 15 * 1024 * 1024


async def extraer_texto_de_cv(file: UploadFile) -> tuple[bytes, str, bool]:
    """Valida el archivo y devuelve (bytes, texto, es_pdf).

    Separado de `parse_cv_upload` porque la lectura con Claude necesita **los bytes**
    del PDF, no el texto aplanado: un CV a dos columnas pierde el orden de lectura al
    extraerle el texto, y las fechas se despegan de su empleo.

    El tope de tamaño se comprueba aquí y no en el router porque este es el único
    sitio por el que entra un CV, venga de donde venga.
    """
    filename = (file.filename or "").lower()
    extension = next((ext for ext in SUPPORTED_EXTENSIONS if filename.endswith(ext)), None)
    if extension is None:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Formato no soportado. Sube un archivo .pdf, .docx o .doc",
        )

    raw = await file.read()
    if len(raw) > MAXIMO_BYTES_DEL_CV:
        raise HTTPException(
            status_code=status.HTTP_413_REQUEST_ENTITY_TOO_LARGE,
            detail=f"El archivo pasa de {MAXIMO_BYTES_DEL_CV // (1024 * 1024)} MB.",
        )

    if extension == ".pdf":
        text = _extract_text_from_pdf(raw)
    elif extension == ".docx":
        text = _extract_text_from_docx(raw)
    else:
        # El formato .doc binario legado no tiene un parser puro-Python confiable;
        # se recomienda convertir a .docx o .pdf antes de subir.
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="El formato .doc no puede analizarse automáticamente. Convierte el archivo a .docx o .pdf.",
        )

    # Un PDF escaneado sí puede leerlo Claude (ve la página), así que la falta de
    # texto solo es fatal cuando no hay a quién mandarle el documento entero.
    if not text.strip() and extension != ".pdf":
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="No se pudo extraer texto del documento. Verifica que no sea un escaneo de imagen.",
        )

    return raw, text, extension == ".pdf"


async def parse_cv_upload(file: UploadFile) -> CvParseadoOut:
    """Extracción solo con heurísticas. Se mantiene por compatibilidad."""
    _, text, es_pdf = await extraer_texto_de_cv(file)
    if not text.strip():
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="No se pudo extraer texto del documento. Verifica que no sea un escaneo de imagen.",
        )
    return parse_cv_text(text)
