"""Guardado de archivos en MinIO: la imagen del post, y la foto, el CV y el video de
respuesta de un candidato.

Dos buckets, mismo criterio de siempre (antes carpetas en disco, ahora buckets):

- `posts` — la imagen del post. Pública: LinkedIn y el correo tienen que poder verla
  sin token de nadie.
- `postulantes` — foto, CV y video de un candidato. Dato personal: pide sesión. La
  diferencia la hace el bucket, no el nombre del objeto ni una carpeta.

Tres cosas se comprueban antes de guardar, igual que antes de MinIO:

- **El tipo real, no la extensión.** Se leen los primeros bytes y se comparan con
  firmas conocidas; la extensión la decide el servidor a partir de ahí, nunca el
  cliente.
- **El tamaño, leyendo a trozos.** Mirar `content-length` es fiarse del cliente.
- **El nombre del objeto.** Nunca es el que mandó quien sube: se genera un UUID. Así
  `../../etc/passwd` no es un nombre, es solo texto que se tira.
"""

import io
import uuid
from functools import lru_cache
from typing import Iterator

from fastapi import HTTPException, UploadFile, status
from fastapi.responses import StreamingResponse
from minio import Minio
from minio.error import S3Error

from app.core.config import get_settings

MAXIMO_BYTES = 5 * 1024 * 1024
TROZO = 64 * 1024

# Firma binaria -> (extensión, tipo MIME). WebP necesita además "WEBP" en el byte 8.
FIRMAS = {
    b"\xff\xd8\xff": (".jpg", "image/jpeg"),
    b"\x89PNG\r\n\x1a\n": (".png", "image/png"),
    b"GIF87a": (".gif", "image/gif"),
    b"GIF89a": (".gif", "image/gif"),
}

FORMATOS_ACEPTADOS = "JPG, PNG, GIF o WebP"


@lru_cache
def get_minio_client() -> Minio:
    """Un solo cliente para todo el proceso. No crea los buckets aquí —eso lo hace
    `_asegurar_bucket`, en cada subida— porque esta función se cachea por conexión,
    no por qué buckets hacían falta la primera vez que se llamó (las pruebas usan
    otros nombres de bucket que los de producción, con el mismo cliente)."""
    settings = get_settings()
    return Minio(
        settings.minio_endpoint,
        access_key=settings.minio_access_key,
        secret_key=settings.minio_secret_key,
        secure=settings.minio_secure,
    )


_buckets_verificados: set[str] = set()


def _asegurar_bucket(bucket: str) -> None:
    """Crea el bucket si todavía no existe. Se recuerda cuáles ya se comprobaron para
    no preguntarle a MinIO en cada subida."""
    if bucket in _buckets_verificados:
        return
    cliente = get_minio_client()
    if not cliente.bucket_exists(bucket):
        cliente.make_bucket(bucket)
    _buckets_verificados.add(bucket)


def _extension_real(cabecera: bytes) -> tuple[str, str] | None:
    for firma, datos in FIRMAS.items():
        if cabecera.startswith(firma):
            return datos
    if cabecera[:4] == b"RIFF" and cabecera[8:12] == b"WEBP":
        return (".webp", "image/webp")
    return None


def _nombre_de_objeto(extension: str) -> str:
    return f"{uuid.uuid4().hex}{extension}"


async def _subir(
    archivo: UploadFile, *, bucket: str, extension: str, tipo_mime: str, maximo: int, codigo_error: int
) -> str:
    """Lee el `UploadFile` a trozos, parando en cuanto se pasa del tamaño máximo (sin
    esperar a tenerlo entero para descubrirlo), y sube lo leído a MinIO. Devuelve el
    nombre del objeto."""
    _asegurar_bucket(bucket)
    nombre = _nombre_de_objeto(extension)
    trozos: list[bytes] = []
    escritos = 0
    while trozo := await archivo.read(TROZO):
        escritos += len(trozo)
        if escritos > maximo:
            raise HTTPException(status_code=codigo_error, detail=f"El archivo pasa de {maximo // (1024 * 1024)} MB.")
        trozos.append(trozo)

    contenido = b"".join(trozos)
    get_minio_client().put_object(bucket, nombre, io.BytesIO(contenido), length=len(contenido), content_type=tipo_mime)
    return nombre


def _subir_bytes(contenido: bytes, *, bucket: str, extension: str, tipo_mime: str) -> str:
    _asegurar_bucket(bucket)
    nombre = _nombre_de_objeto(extension)
    get_minio_client().put_object(bucket, nombre, io.BytesIO(contenido), length=len(contenido), content_type=tipo_mime)
    return nombre


def _validar_nombre_de_objeto(nombre: str) -> None:
    """El nombre llega desde la URL: entrada no confiable. Un bucket ya es el límite
    de privacidad, pero esto evita que alguien intente pedir `../otra-cosa`."""
    if not nombre or "/" in nombre or "\\" in nombre or ".." in nombre:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Archivo no encontrado")


def _flujo_del_objeto(objeto) -> Iterator[bytes]:
    try:
        yield from objeto.stream(TROZO)
    finally:
        objeto.close()
        objeto.release_conn()


def _objeto_o_404(bucket: str, nombre: str):
    _validar_nombre_de_objeto(nombre)
    try:
        return get_minio_client().get_object(bucket, nombre)
    except S3Error as error:
        if error.code in ("NoSuchKey", "NoSuchBucket"):
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Archivo no encontrado")
        raise


def _respuesta_de(bucket: str, nombre: str) -> StreamingResponse:
    objeto = _objeto_o_404(bucket, nombre)
    tipo_mime = objeto.headers.get("Content-Type", "application/octet-stream")
    return StreamingResponse(_flujo_del_objeto(objeto), media_type=tipo_mime)


def _leer_bytes(bucket: str, nombre: str) -> bytes:
    objeto = _objeto_o_404(bucket, nombre)
    try:
        return objeto.read()
    finally:
        objeto.close()
        objeto.release_conn()


# --------------------------------------------------------------- Imagen del post


async def guardar_imagen_de_post(archivo: UploadFile) -> str:
    """Guarda la imagen y devuelve la URL con la que el frontend la pide.

    Lanza 400 si no es una imagen de un formato aceptado o si pasa del tamaño máximo.
    """
    cabecera = await archivo.read(32)
    datos = _extension_real(cabecera)
    if datos is None:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"El archivo no es una imagen reconocible. Formatos aceptados: {FORMATOS_ACEPTADOS}.",
        )
    extension, tipo_mime = datos
    await archivo.seek(0)
    nombre = await _subir(
        archivo,
        bucket=get_settings().minio_bucket_posts,
        extension=extension,
        tipo_mime=tipo_mime,
        maximo=MAXIMO_BYTES,
        codigo_error=status.HTTP_400_BAD_REQUEST,
    )
    return f"{get_settings().media_url_base}/posts/{nombre}"


def _nombre_de_media_publico(ruta: str) -> str:
    """`ruta` llega como `posts/<nombre>` — el prefijo se conserva por compatibilidad
    con las URLs ya guardadas (`media_url_base` + `/posts/` + nombre); el bucket, no
    una carpeta, es lo que separa lo público de lo privado."""
    if not ruta.startswith("posts/"):
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Archivo no encontrado")
    return ruta.removeprefix("posts/")


def servir_media_publico(ruta: str) -> StreamingResponse:
    return _respuesta_de(get_settings().minio_bucket_posts, _nombre_de_media_publico(ruta))


def leer_media_publico(ruta: str) -> tuple[bytes, str]:
    """Los bytes de una imagen de post ya subida y su nombre de archivo, para quien
    necesita el contenido entero (LinkedIn, al subir la miniatura del post) en vez de
    servirla de vuelta."""
    nombre = _nombre_de_media_publico(ruta)
    return _leer_bytes(get_settings().minio_bucket_posts, nombre), nombre


# --------------------------------------------- Archivos de un candidato (privados)

# La foto, el CV y el video de respuesta de una persona no son la imagen de un post:
# no pueden colgar de una URL que cualquiera abra. Viven en su propio bucket, y salen
# por `/api/v1/archivos`, que sí pide sesión.

MAXIMO_BYTES_DE_CV = 15 * 1024 * 1024
MAXIMO_BYTES_DE_VIDEO = 60 * 1024 * 1024

# Firma binaria -> (extensión, tipo MIME), para los adjuntos. El `.doc` binario
# antiguo no entra: el lector de CV tampoco lo soporta, y aceptarlo aquí sería
# prometer algo a medias.
FIRMAS_DE_DOCUMENTO = {
    b"%PDF-": (".pdf", "application/pdf"),
    # .docx es un zip; la extensión se queda en .docx porque es lo que se subió.
    b"PK\x03\x04": (".docx", "application/vnd.openxmlformats-officedocument.wordprocessingml.document"),
    b"\xff\xd8\xff": (".jpg", "image/jpeg"),
    b"\x89PNG\r\n\x1a\n": (".png", "image/png"),
}

FORMATOS_DE_CV = "PDF, DOCX, JPG o PNG"

# `MediaRecorder` del navegador graba en WebM (Chrome/Firefox) o MP4 (Safari); no hay
# una tercera opción real en un `<input type=file capture>` ni en la grabación nativa.
FIRMAS_DE_VIDEO = {
    b"\x1a\x45\xdf\xa3": (".webm", "video/webm"),
}
FORMATOS_DE_VIDEO = "WebM o MP4"


def _es_mp4(cabecera: bytes) -> bool:
    # La firma de MP4 no está en el byte 0: los primeros 4 bytes son el tamaño de la
    # caja `ftyp`, que varía. Lo fijo es "ftyp" en el byte 4.
    return cabecera[4:8] == b"ftyp"


def _extension_de_video(cabecera: bytes) -> tuple[str, str] | None:
    for firma, datos in FIRMAS_DE_VIDEO.items():
        if cabecera.startswith(firma):
            return datos
    if _es_mp4(cabecera):
        return (".mp4", "video/mp4")
    return None


def _url_privada(nombre: str) -> str:
    return f"/api/v1/archivos/postulantes/{nombre}"


async def guardar_foto_de_candidato(archivo: UploadFile) -> str:
    """Guarda la foto del candidato y devuelve la URL con la que se pide."""
    cabecera = await archivo.read(32)
    datos = _extension_real(cabecera)
    if datos is None:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"El archivo no es una imagen reconocible. Formatos aceptados: {FORMATOS_ACEPTADOS}.",
        )
    extension, tipo_mime = datos
    await archivo.seek(0)
    nombre = await _subir(
        archivo,
        bucket=get_settings().minio_bucket_postulantes,
        extension=extension,
        tipo_mime=tipo_mime,
        maximo=MAXIMO_BYTES,
        codigo_error=status.HTTP_400_BAD_REQUEST,
    )
    return _url_privada(nombre)


def guardar_foto_desde_bytes(contenido: bytes) -> str | None:
    """Como `guardar_foto_de_candidato`, pero para una imagen que ya se tiene en
    memoria (la foto que se extrajo de dentro de un PDF), no un `UploadFile` de una
    subida. Devuelve `None` en vez de levantar si los bytes no son una imagen
    reconocible: aquí no hay a quién devolverle un 400, es un paso automático.
    """
    datos = _extension_real(contenido[:32])
    if datos is None:
        return None
    if len(contenido) > MAXIMO_BYTES:
        return None
    extension, tipo_mime = datos
    nombre = _subir_bytes(
        contenido, bucket=get_settings().minio_bucket_postulantes, extension=extension, tipo_mime=tipo_mime
    )
    return _url_privada(nombre)


async def guardar_cv(archivo: UploadFile) -> str:
    """Guarda el CV tal cual se subió y devuelve su URL.

    Hasta ahora el CV se leía en memoria y se tiraba: quedaba lo que la extracción
    hubiera entendido y nada con qué contrastarlo.
    """
    cabecera = await archivo.read(8)
    datos = next((d for f, d in FIRMAS_DE_DOCUMENTO.items() if cabecera.startswith(f)), None)
    if datos is None:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"No se reconoce el archivo. Formatos aceptados: {FORMATOS_DE_CV}.",
        )
    extension, tipo_mime = datos
    await archivo.seek(0)
    nombre = await _subir(
        archivo,
        bucket=get_settings().minio_bucket_postulantes,
        extension=extension,
        tipo_mime=tipo_mime,
        maximo=MAXIMO_BYTES_DE_CV,
        codigo_error=status.HTTP_400_BAD_REQUEST,
    )
    return _url_privada(nombre)


def guardar_pdf_de_candidato(contenido: bytes) -> str:
    """Para un PDF que ya se leyó entero y se validó (el certificado de título)."""
    nombre = _subir_bytes(
        contenido, bucket=get_settings().minio_bucket_postulantes, extension=".pdf", tipo_mime="application/pdf"
    )
    return _url_privada(nombre)


async def guardar_video_de_postulante(archivo: UploadFile) -> str:
    """Guarda una videorespuesta (paso 4 de la postulación a una vacante interna).

    Mismo criterio que el CV: el tipo real por los bytes, no por lo que diga el
    navegador, y el tamaño leyendo a trozos. La duración (el tope de 60 segundos) la
    corta el propio navegador al grabar; aquí solo se comprueba el peso, por si
    alguien manda un archivo armado a mano.
    """
    cabecera = await archivo.read(16)
    datos = _extension_de_video(cabecera)
    if datos is None:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"No se reconoce el video. Formatos aceptados: {FORMATOS_DE_VIDEO}.",
        )
    extension, tipo_mime = datos
    await archivo.seek(0)
    nombre = await _subir(
        archivo,
        bucket=get_settings().minio_bucket_postulantes,
        extension=extension,
        tipo_mime=tipo_mime,
        maximo=MAXIMO_BYTES_DE_VIDEO,
        codigo_error=status.HTTP_413_REQUEST_ENTITY_TOO_LARGE,
    )
    return _url_privada(nombre)


async def guardar_documento_de_verificacion(archivo: UploadFile) -> str:
    """Guarda el certificado de antecedentes o la consulta de títulos que el
    reclutador descargó del portal público y subió como evidencia. Mismo criterio y
    mismos formatos que el CV: el tipo real por los bytes, nunca por la extensión."""
    cabecera = await archivo.read(8)
    datos = next((d for f, d in FIRMAS_DE_DOCUMENTO.items() if cabecera.startswith(f)), None)
    if datos is None:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"No se reconoce el archivo. Formatos aceptados: {FORMATOS_DE_CV}.",
        )
    extension, tipo_mime = datos
    await archivo.seek(0)
    nombre = await _subir(
        archivo,
        bucket=get_settings().minio_bucket_postulantes,
        extension=extension,
        tipo_mime=tipo_mime,
        maximo=MAXIMO_BYTES_DE_CV,
        codigo_error=status.HTTP_400_BAD_REQUEST,
    )
    return _url_privada(nombre)


def servir_archivo_de_candidato(nombre: str) -> StreamingResponse:
    return _respuesta_de(get_settings().minio_bucket_postulantes, nombre)


def leer_archivo_de_candidato(nombre: str) -> bytes:
    """Los bytes de un archivo de candidato ya subido, para quien necesita el
    contenido entero en memoria (la importación masiva, que le pasa el CV a
    `extraccion_cv_service` tal cual) en vez de volcarlo a quien pide la descarga."""
    return _leer_bytes(get_settings().minio_bucket_postulantes, nombre)


def borrar_archivo_de_candidato(url: str | None) -> None:
    """Borra de MinIO el archivo que guarda una URL con forma `/api/v1/archivos/
    postulantes/{nombre}` (foto, CV, video de respuesta, certificado o documento de
    verificación) — lo usa `eliminacion_service` al borrar a un postulante por
    completo. No hace nada con `None` ni con una URL que no sea de este bucket (por
    ejemplo si en algún momento se guardó un enlace externo), y no revienta si el
    archivo ya no está: borrar lo que falta no es un error aquí."""
    if not url:
        return
    nombre = url.rsplit("/", 1)[-1]
    try:
        _validar_nombre_de_objeto(nombre)
    except HTTPException:
        return
    try:
        get_minio_client().remove_object(get_settings().minio_bucket_postulantes, nombre)
    except S3Error:
        pass
