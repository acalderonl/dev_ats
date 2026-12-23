"""Importación masiva de candidatos: subir un lote de CV (PDF, Word o foto) y que
Celery los lea uno por uno, creando la postulación directo si trae los cuatro datos
obligatorios (nombre, apellido, cédula, correo).

La tarea de Celery se ejercita llamándola directo (sin `.delay()`), como una función:
corre en el mismo proceso de la prueba, contra la misma base de pruebas y el mismo
`media_root` temporal. `.delay()` sí se prueba por separado (que la encole sin
reventar), pero su ejecución real la hace el worker de verdad, fuera de esta suite.
"""

import io

import pytest
from docx import Document

from app.core.config import get_settings
from app.tasks.importacion_tasks import procesar_archivo

UN_PDF = b"%PDF-1.4\n" + b"0" * 64
UN_PNG = b"\x89PNG\r\n\x1a\n" + b"\x00" * 64
BASURA = b"esto no es ni PDF ni Word ni una imagen"


def _docx(lineas: list[str]) -> bytes:
    documento = Document()
    for linea in lineas:
        documento.add_paragraph(linea)
    buffer = io.BytesIO()
    documento.save(buffer)
    return buffer.getvalue()


def _docx_completo(sufijo: str) -> bytes:
    """Un CV de mentira con los cuatro datos obligatorios, legibles por las
    heurísticas (sin necesidad de clave de Claude, que en las pruebas no hay)."""
    cedula = str(abs(hash(sufijo)) % 10**10).zfill(10)
    return _docx(
        [
            "Juan Carlos Perez Lopez",
            f"juan.perez.{sufijo}@example.com",
            cedula,
            "0991234567",
        ]
    )


@pytest.fixture(autouse=True)
def media_temporal(tmp_path, monkeypatch):
    """Escribe en una carpeta de usar y tirar, no en el volumen de desarrollo."""
    monkeypatch.setattr(get_settings(), "media_root", str(tmp_path))
    yield


def _vacante_abierta(crear_cargo, crear_vacante, sufijo):
    return crear_vacante(crear_cargo(sufijo)["id"], estado="abierta")


# --------------------------------------------------------- Subir el lote


def test_sube_el_lote_y_queda_pendiente(client, reclutador_headers, unique_suffix, crear_cargo, crear_vacante):
    vacante = _vacante_abierta(crear_cargo, crear_vacante, unique_suffix)

    respuesta = client.post(
        f"/api/v1/convocatorias/{vacante['convocatoria_id']}/importaciones",
        files=[
            ("archivos", ("cv1.pdf", UN_PDF, "application/pdf")),
            ("archivos", ("cv2.png", UN_PNG, "image/png")),
        ],
        headers=reclutador_headers,
    )

    assert respuesta.status_code == 201, respuesta.text
    cuerpo = respuesta.json()
    assert cuerpo["total"] == 2
    assert cuerpo["terminado"] is False
    assert all(a["estado"] == "pendiente" for a in cuerpo["archivos"])


def test_un_archivo_invalido_no_tumba_el_lote(client, reclutador_headers, unique_suffix, crear_cargo, crear_vacante):
    """Uno con formato irreconocible queda en error; el resto del lote sigue en pie."""
    vacante = _vacante_abierta(crear_cargo, crear_vacante, unique_suffix)

    respuesta = client.post(
        f"/api/v1/convocatorias/{vacante['convocatoria_id']}/importaciones",
        files=[
            ("archivos", ("cv1.pdf", UN_PDF, "application/pdf")),
            ("archivos", ("rarezas.txt", BASURA, "text/plain")),
        ],
        headers=reclutador_headers,
    )

    assert respuesta.status_code == 201, respuesta.text
    cuerpo = respuesta.json()
    assert cuerpo["total"] == 2
    estados = {a["nombre_original"]: a["estado"] for a in cuerpo["archivos"]}
    assert estados["cv1.pdf"] == "pendiente"
    assert estados["rarezas.txt"] == "error"


def test_sin_archivos_se_rechaza(client, reclutador_headers, unique_suffix, crear_cargo, crear_vacante):
    vacante = _vacante_abierta(crear_cargo, crear_vacante, unique_suffix)

    respuesta = client.post(
        f"/api/v1/convocatorias/{vacante['convocatoria_id']}/importaciones", files=[], headers=reclutador_headers
    )
    assert respuesta.status_code in (400, 422)


def test_entrevistador_no_puede_importar(client, entrevistador_headers, unique_suffix, crear_cargo, crear_vacante):
    vacante = _vacante_abierta(crear_cargo, crear_vacante, unique_suffix)

    respuesta = client.post(
        f"/api/v1/convocatorias/{vacante['convocatoria_id']}/importaciones",
        files=[("archivos", ("cv1.pdf", UN_PDF, "application/pdf"))],
        headers=entrevistador_headers,
    )
    assert respuesta.status_code == 403


def test_requiere_autenticacion(client, unique_suffix, crear_cargo, crear_vacante):
    vacante = _vacante_abierta(crear_cargo, crear_vacante, unique_suffix)
    respuesta = client.post(
        f"/api/v1/convocatorias/{vacante['convocatoria_id']}/importaciones",
        files=[("archivos", ("cv1.pdf", UN_PDF, "application/pdf"))],
    )
    assert respuesta.status_code == 401


# --------------------------------------------------------- Consultar el avance


def test_ver_importacion_inexistente_da_404(client, reclutador_headers):
    respuesta = client.get(
        "/api/v1/convocatorias/importaciones/00000000-0000-0000-0000-000000000000", headers=reclutador_headers
    )
    assert respuesta.status_code == 404


def test_ver_importacion_refleja_su_avance(client, reclutador_headers, unique_suffix, crear_cargo, crear_vacante):
    vacante = _vacante_abierta(crear_cargo, crear_vacante, unique_suffix)
    creada = client.post(
        f"/api/v1/convocatorias/{vacante['convocatoria_id']}/importaciones",
        files=[("archivos", ("cv1.pdf", UN_PDF, "application/pdf"))],
        headers=reclutador_headers,
    ).json()

    consultada = client.get(f"/api/v1/convocatorias/importaciones/{creada['id']}", headers=reclutador_headers)
    assert consultada.status_code == 200
    assert consultada.json()["id"] == creada["id"]


# --------------------------------------------------------- La tarea en sí


def test_procesar_archivo_crea_la_postulacion(client, reclutador_headers, unique_suffix, crear_cargo, crear_vacante):
    vacante = _vacante_abierta(crear_cargo, crear_vacante, unique_suffix)
    contenido = _docx_completo(unique_suffix)

    creada = client.post(
        f"/api/v1/convocatorias/{vacante['convocatoria_id']}/importaciones",
        files=[("archivos", ("cv.docx", contenido, "application/vnd.openxmlformats"))],
        headers=reclutador_headers,
    ).json()
    archivo_id = creada["archivos"][0]["id"]

    procesar_archivo(archivo_id)

    resultado = client.get(f"/api/v1/convocatorias/importaciones/{creada['id']}", headers=reclutador_headers).json()
    fila = resultado["archivos"][0]
    assert fila["estado"] == "completado", fila.get("error")
    assert fila["postulacion_id"] is not None
    assert fila["nombre_candidato"] == "Juan Carlos Perez Lopez"


def test_procesar_archivo_sin_datos_obligatorios_marca_error(
    client, reclutador_headers, unique_suffix, crear_cargo, crear_vacante
):
    vacante = _vacante_abierta(crear_cargo, crear_vacante, unique_suffix)
    # Sin nombre reconocible, sin correo, sin cédula: las heurísticas no sacan nada.
    contenido = _docx(["Este documento no tiene ningún dato identificable."])

    creada = client.post(
        f"/api/v1/convocatorias/{vacante['convocatoria_id']}/importaciones",
        files=[("archivos", ("cv.docx", contenido, "application/vnd.openxmlformats"))],
        headers=reclutador_headers,
    ).json()
    archivo_id = creada["archivos"][0]["id"]

    procesar_archivo(archivo_id)

    resultado = client.get(f"/api/v1/convocatorias/importaciones/{creada['id']}", headers=reclutador_headers).json()
    fila = resultado["archivos"][0]
    assert fila["estado"] == "error"
    assert "obligatorios" in fila["error"]


def test_procesar_archivo_duplicado_en_la_misma_convocatoria_marca_error(
    client, reclutador_headers, unique_suffix, crear_cargo, crear_vacante
):
    vacante = _vacante_abierta(crear_cargo, crear_vacante, unique_suffix)
    contenido = _docx_completo(unique_suffix)

    # Primera vez: se crea la postulación.
    primero = client.post(
        f"/api/v1/convocatorias/{vacante['convocatoria_id']}/importaciones",
        files=[("archivos", ("cv.docx", contenido, "application/vnd.openxmlformats"))],
        headers=reclutador_headers,
    ).json()
    procesar_archivo(primero["archivos"][0]["id"])

    # Misma persona, mismo archivo, misma convocatoria: la segunda vez no se duplica.
    segundo = client.post(
        f"/api/v1/convocatorias/{vacante['convocatoria_id']}/importaciones",
        files=[("archivos", ("cv.docx", contenido, "application/vnd.openxmlformats"))],
        headers=reclutador_headers,
    ).json()
    procesar_archivo(segundo["archivos"][0]["id"])

    resultado = client.get(f"/api/v1/convocatorias/importaciones/{segundo['id']}", headers=reclutador_headers).json()
    fila = resultado["archivos"][0]
    assert fila["estado"] == "error"
    assert "ya tiene una postulación" in fila["error"]


def test_una_tarea_para_un_archivo_que_ya_no_existe_no_revienta():
    """Puede pasar si el worker de verdad recoge un mensaje de otra base (p. ej. en
    desarrollo, al correr las pruebas: quedan mensajes en la misma cola de Redis)."""
    procesar_archivo("00000000-0000-0000-0000-000000000000")
