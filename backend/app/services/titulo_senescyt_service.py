"""¿Es este archivo el «Certificado de Registro de Título» que se descarga del portal
oficial (SENESCYT, hoy Ministerio de Educación), y es de quien postula?

No usa IA ni consulta el portal: mira el propio PDF. El QR **no basta**: lleva a la
dirección general de consulta, idéntica en todos los certificados, así que no dice de
quién es el documento. Por eso se exigen varias señales a la vez:

1. Es un PDF con texto (no un escaneo ni una foto).
2. Lleva los textos fijos del certificado y al menos un título en su tabla.
3. Los metadatos son los del generador del portal, sin modificaciones posteriores.
4. El QR apunta a la consulta oficial de títulos.
5. La cédula del certificado es la que la persona escribió en el formulario.

🔴 Esto reconoce el archivo esperado, **no prueba su autenticidad**: el portal no firma
el PDF digitalmente y una falsificación cuidadosa podría imitarlo. La comprobación
definitiva sigue siendo consultar el portal (pantalla de Verificaciones).
"""

import io
import logging
import re
from dataclasses import dataclass
from urllib.parse import urlparse

import pdfplumber
import zxingcpp
from pdf2image import convert_from_bytes

from app.core.utils import normalizar
from app.schemas.titulo import CertificadoDeTitulo, TituloRegistrado

logger = logging.getLogger(__name__)

# El certificado real pesa unos 160 KB y tiene 2 páginas; con holgura para quien tenga
# muchos títulos.
MAXIMO_BYTES = 5 * 1024 * 1024
MAXIMO_PAGINAS = 10

DOMINIOS_OFICIALES = ("senescyt.gob.ec", "educacionsuperior.gob.ec", "minedec.gob.ec", "educacion.gob.ec")

# Estos niveles no son educación superior: la SENESCYT no los registra, y pedir su
# certificado dejaría sin poder postular a quien sí cumple.
NIVELES_SIN_REGISTRO = ("basica", "primaria", "secundaria", "bachiller")

_TITULAR = re.compile(r"certifica que (?P<nombre>.+?), con documento de identificacion numero (?P<cedula>[\w-]+)")
_EMISION = re.compile(r"\b(\d{2}/\d{2}/\d{4})\b")

MENSAJES = {
    "no_es_pdf": "El archivo no es un PDF. Sube el certificado en PDF, tal como se descarga del portal.",
    "muy_grande": "El archivo es demasiado grande para ser el certificado. Sube el PDF original del portal.",
    "ilegible": "No se pudo abrir el PDF. Descárgalo de nuevo del portal y vuelve a subirlo.",
    "escaneado": "Parece una foto o un escaneo. Sube el PDF original que se descarga del portal.",
    "no_es_certificado": (
        "Tiene que ser el «Certificado de Registro de Título». Descárgalo del portal oficial y súbelo aquí."
    ),
    "modificado": (
        "El certificado no es el archivo original: fue impreso a PDF, convertido o modificado. "
        "Descárgalo de nuevo y súbelo sin abrirlo en otro programa."
    ),
    "sin_qr": "No encontramos el código QR oficial del certificado. Descárgalo de nuevo del portal.",
    "otra_persona": (
        "El número de identificación del certificado no coincide con el que escribiste en tus datos personales."
    ),
}


class TituloNoValido(ValueError):
    def __init__(self, motivo: str):
        super().__init__(MENSAJES[motivo])
        self.motivo = motivo


@dataclass
class _Contenido:
    texto: str
    metadatos: dict
    titulos: list[TituloRegistrado]


def nivel_tiene_registro(nombre: str) -> bool:
    limpio = normalizar(nombre)
    return not any(nivel in limpio for nivel in NIVELES_SIN_REGISTRO)


def _en_una_linea(texto: str | None) -> str:
    return " ".join((texto or "").split())


def _titulos_de(pagina, nivel: str | None) -> tuple[list[TituloRegistrado], str | None]:
    """Las tablas de títulos de la página. El nivel («tercer nivel de grado») es el
    encabezado que las precede, que puede haber quedado en la página anterior."""
    encabezados = [
        (linea["top"], _en_una_linea(linea["text"]).split(" de ", 1)[1])
        for linea in pagina.extract_text_lines()
        if normalizar(linea["text"]).startswith("titulo(s) de ")
    ]
    titulos = []
    for tabla in pagina.find_tables():
        filas = {normalizar(f[0] or ""): _en_una_linea(f[1]) for f in tabla.extract() if len(f) >= 2}
        if not filas.get("numero de registro") or not filas.get("titulo"):
            continue
        anteriores = [texto for top, texto in encabezados if top < tabla.bbox[1]]
        titulos.append(
            TituloRegistrado(
                titulo=filas["titulo"],
                institucion=filas.get("institucion de origen") or None,
                numero_registro=filas["numero de registro"],
                fecha_registro=filas.get("fecha de registro") or None,
                nivel=anteriores[-1] if anteriores else nivel,
            )
        )
    return titulos, encabezados[-1][1] if encabezados else nivel


def _abrir(contenido: bytes) -> _Contenido:
    with pdfplumber.open(io.BytesIO(contenido)) as pdf:
        if len(pdf.pages) > MAXIMO_PAGINAS:
            raise TituloNoValido("no_es_certificado")
        textos, titulos, nivel = [], [], None
        for pagina in pdf.pages:
            textos.append(pagina.extract_text() or "")
            de_esta, nivel = _titulos_de(pagina, nivel)
            titulos.extend(de_esta)
        return _Contenido(texto=_en_una_linea(" ".join(textos)), metadatos=pdf.metadata or {}, titulos=titulos)


def _es_el_original(metadatos: dict) -> bool:
    """El portal genera con JasperReports e iText. No se fija la versión: cambiaría con
    cualquier actualización suya. Imprimir a PDF o editar cambia el generador, o deja la
    fecha de modificación distinta de la de creación."""
    return (
        str(metadatos.get("Creator", "")).startswith("JasperReports")
        and str(metadatos.get("Producer", "")).startswith(("iText", "OpenPDF"))
        and metadatos.get("CreationDate") == metadatos.get("ModDate")
    )


def _es_consulta_oficial(texto: str) -> bool:
    url = urlparse(texto)
    host = (url.hostname or "").lower()
    es_oficial = any(host == d or host.endswith(f".{d}") for d in DOMINIOS_OFICIALES)
    return es_oficial and url.path.startswith("/consulta-titulos-web")


def _tiene_qr_oficial(contenido: bytes) -> bool:
    # `size` acota la imagen: un PDF con páginas gigantes no puede agotar la memoria.
    for imagen in convert_from_bytes(contenido, size=1700, last_page=MAXIMO_PAGINAS, timeout=30):
        codigos = zxingcpp.read_barcodes(imagen, formats=zxingcpp.BarcodeFormat.QRCode)
        if any(_es_consulta_oficial(codigo.text) for codigo in codigos):
            return True
    return False


def _solo_alfanumerico(documento: str) -> str:
    return re.sub(r"[^A-Z0-9]", "", documento.upper())


def validar(contenido: bytes, *, cedula: str) -> CertificadoDeTitulo:
    """Devuelve los títulos del certificado, o lanza `TituloNoValido` con el motivo."""
    if not contenido.startswith(b"%PDF-"):
        raise TituloNoValido("no_es_pdf")
    if len(contenido) > MAXIMO_BYTES:
        raise TituloNoValido("muy_grande")

    try:
        leido = _abrir(contenido)
    except TituloNoValido:
        raise
    except Exception as error:  # pdfminer lanza de todo ante un PDF roto o con clave
        logger.info("Certificado de título ilegible: %s", error)
        raise TituloNoValido("ilegible") from error

    if not leido.texto:
        raise TituloNoValido("escaneado")

    texto = normalizar(leido.texto)
    titular = _TITULAR.search(texto)
    if "certificado de registro de titulo" not in texto or "sniese" not in texto or not titular or not leido.titulos:
        raise TituloNoValido("no_es_certificado")
    if not _es_el_original(leido.metadatos):
        raise TituloNoValido("modificado")
    if _solo_alfanumerico(titular["cedula"]) != _solo_alfanumerico(cedula):
        raise TituloNoValido("otra_persona")

    # Lo más caro, al final: solo se dibuja el PDF si todo lo demás cuadra.
    try:
        tiene_qr = _tiene_qr_oficial(contenido)
    except Exception as error:  # poppler: archivo dañado o tiempo agotado
        logger.info("No se pudo dibujar el certificado de título: %s", error)
        raise TituloNoValido("ilegible") from error
    if not tiene_qr:
        raise TituloNoValido("sin_qr")

    emision = _EMISION.search(leido.texto)
    return CertificadoDeTitulo(
        nombre=titular["nombre"].upper(),
        emitido_en=emision.group(1) if emision else None,
        titulos=leido.titulos,
    )
