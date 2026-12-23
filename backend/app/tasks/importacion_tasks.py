"""La tarea de Celery que lee, uno por uno, los archivos de una importación masiva.

Corre en el contenedor `celery_worker`, aparte del que atiende las peticiones HTTP:
por eso abre su propia sesión de base de datos (`SessionLocal`, no `get_db`, que
depende del ciclo de vida de una petición de FastAPI) y trae el archivo de MinIO
(`almacenamiento_service.leer_archivo_de_candidato`) en vez de recibirlo en memoria.

Que un archivo falle no detiene el lote: cada `ImportacionArchivo` se marca con su
propio resultado y el resto sigue.
"""

from pathlib import PurePosixPath
from uuid import UUID

from sqlalchemy import select

from app.celery_app import celery_app
from app.core.database import SessionLocal
from app.models.importacion import ImportacionArchivo
from app.models.postulacion import Postulacion
from app.models.postulante import Postulante
from app.schemas.cv_extraido import CvExtraidoOut
from app.services import almacenamiento_service, extraccion_cv_service

EXTENSION_A_TIPO = {
    ".pdf": "pdf",
    ".docx": "docx",
    ".jpg": "imagen",
    ".jpeg": "imagen",
    ".png": "imagen",
}
MEDIA_TYPE_DE_IMAGEN = {".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".png": "image/png"}


def _leer(db, archivo: ImportacionArchivo) -> CvExtraidoOut:
    """Manda el archivo a Claude (o cae a las heurísticas si no hay clave) y devuelve
    lo que se pudo leer. Nunca lanza: un fallo de lectura es un resultado, no una
    excepción que tumbe la tarea."""
    ruta = PurePosixPath(archivo.ruta_archivo)
    extension = ruta.suffix.lower()
    tipo = EXTENSION_A_TIPO.get(extension)
    contenido = almacenamiento_service.leer_archivo_de_candidato(ruta.name)

    if tipo == "docx":
        from app.services.cv_parser_service import extraer_texto_de_docx_bytes

        texto = extraer_texto_de_docx_bytes(contenido)
        tipo_claude, media_type = "texto", None
    elif tipo == "imagen":
        texto = None
        tipo_claude, media_type = "imagen", MEDIA_TYPE_DE_IMAGEN.get(extension)
    else:
        texto = None
        tipo_claude, media_type = "pdf", None

    if not extraccion_cv_service.esta_configurado(db):
        if texto:
            resultado = extraccion_cv_service.desde_heuristicas(texto)
        else:
            resultado = CvExtraidoOut(
                motor="vacio",
                aviso="Falta configurar OpenRouter o Claude en Configuración para leer fotos o PDF escaneados.",
            )
    else:
        try:
            resultado = extraccion_cv_service.extraer(
                db, contenido=contenido, tipo=tipo_claude, texto=texto, media_type=media_type
            )
        except extraccion_cv_service.ExtraccionFallida as error:
            resultado = CvExtraidoOut(
                motor="vacio", aviso=f"No se pudo contactar con el servicio de lectura. ({error})"
            )

    if tipo == "pdf":
        extraccion_cv_service.adjuntar_foto_del_pdf(resultado, contenido)

    return resultado


def _nombre_completo(extraido: CvExtraidoOut) -> str | None:
    partes = [p for p in (extraido.nombres, extraido.apellidos) if p]
    return " ".join(partes) if partes else None


@celery_app.task(name="importacion.procesar_archivo", bind=True, max_retries=0)
def procesar_archivo(self, archivo_id: str) -> None:
    db = SessionLocal()
    try:
        archivo = db.get(ImportacionArchivo, UUID(archivo_id))
        if archivo is None:
            return

        archivo.estado = "procesando"
        db.commit()

        extraido = _leer(db, archivo)
        archivo.nombre_candidato = _nombre_completo(extraido)

        # Los mismos cuatro obligatorios que pide el formulario público: sin ellos no
        # hay con quién contactar ni cómo distinguirlo de otro candidato.
        cedula = extraido.numero_documento
        if not (extraido.nombres and extraido.apellidos and cedula and extraido.email):
            archivo.estado = "error"
            archivo.error = (
                "No se pudieron leer nombre, apellido, cédula y correo (los cuatro son "
                "obligatorios). Revisa el archivo y postúlalo a mano."
            )
            db.commit()
            return

        convocatoria = archivo.importacion.convocatoria

        postulante = db.scalar(select(Postulante).where(Postulante.cedula == cedula))
        if postulante is None:
            postulante = Postulante(
                nombres=extraido.nombres,
                apellidos=extraido.apellidos,
                cedula=cedula,
                email=extraido.email,
                tipo_documento=extraido.tipo_documento,
                genero=extraido.genero,
                nacionalidad=extraido.nacionalidad,
                telefono_codigo_pais=extraido.telefono_codigo_pais,
                telefono=extraido.telefono,
                telefono_tipo=extraido.telefono_tipo,
                pais_residencia=extraido.pais_residencia,
                provincia=extraido.provincia,
                localidad=extraido.localidad,
                estudios_secundarios_completos=extraido.estudios_secundarios_completos,
                linkedin_url=extraido.linkedin_url,
                otras_redes=[r.model_dump() for r in extraido.otras_redes],
                foto_url=extraido.foto_url,
                cv_documento_url=f"/api/v1/archivos/{archivo.ruta_archivo}",
                origen_datos="cv",
                # Sin aceptación de la persona: nadie llenó el formulario, lo subió el
                # reclutador. No se finge un consentimiento que no se dio.
                acepto_privacidad_en=None,
            )
            db.add(postulante)
            db.flush()
        else:
            repetida = db.scalar(
                select(Postulacion).where(
                    Postulacion.convocatoria_id == convocatoria.id, Postulacion.postulante_id == postulante.id
                )
            )
            if repetida is not None:
                archivo.estado = "error"
                archivo.error = "Esta persona ya tiene una postulación en esta convocatoria."
                db.commit()
                return

        postulacion = Postulacion(
            convocatoria_id=convocatoria.id,
            postulante_id=postulante.id,
            # El paso de autorización manual quedó anulado (decisión del dueño,
            # 2026-12-11): toda postulación entra directo al pipeline, ya revisada.
            estado_pipeline="postulacion_revisada",
            origen="Importación masiva",
        )
        db.add(postulacion)
        db.commit()

        archivo.estado = "completado"
        archivo.postulacion_id = postulacion.id
        db.commit()
    except Exception as error:  # noqa: BLE001 — un archivo del lote no puede tumbar la tarea
        db.rollback()
        archivo = db.get(ImportacionArchivo, UUID(archivo_id))
        if archivo is not None:
            archivo.estado = "error"
            archivo.error = f"Error inesperado al procesar el archivo: {error}"
            db.commit()
    finally:
        db.close()
