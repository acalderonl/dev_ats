"""Extraer la foto de perfil que ya trae un CV en PDF, byte a byte, sin IA.

No hay un PDF de verdad a mano para las pruebas, así que se genera uno al vuelo con
Pillow (que ya es una dependencia, por `pdf2image`): `Image.save(..., format="PDF")`
incrusta la imagen igual que lo haría cualquier editor, con los mismos metadatos de
ancho/alto/colorspace que lee `extraer_foto_de_pdf`.
"""

import io

from PIL import Image

from app.services.cv_parser_service import extraer_foto_de_pdf


def _pdf_con_imagen(ancho: int, alto: int, color=(120, 60, 200)) -> bytes:
    imagen = Image.new("RGB", (ancho, alto), color)
    buffer = io.BytesIO()
    imagen.save(buffer, format="PDF")
    return buffer.getvalue()


def _pdf_sin_imagenes() -> bytes:
    # Un PDF mínimo válido de una página, sin ningún XObject de imagen.
    import base64

    return base64.b64decode(
        "JVBERi0xLjEKMSAwIG9iajw8L1R5cGUvQ2F0YWxvZy9QYWdlcyAyIDAgUj4+ZW5kb2JqCjIgMCBvYmo8"
        "PC9UeXBlL1BhZ2VzL0tpZHNbMyAwIFJdL0NvdW50IDE+PmVuZG9iagozIDAgb2JqPDwvVHlwZS9QYWdl"
        "L1BhcmVudCAyIDAgUi9NZWRpYUJveFswIDAgMjAwIDIwMF0+PmVuZG9iagp4cmVmCjAgNAowMDAwMDAw"
        "MDAwIDY1NTM1IGYgCjAwMDAwMDAwMDkgMDAwMDAgbiAKMDAwMDAwMDA1OCAwMDAwMCBuIAowMDAwMDAw"
        "MTE1IDAwMDAwIG4gCnRyYWlsZXI8PC9TaXplIDQvUm9vdCAxIDAgUj4+CnN0YXJ0eHJlZgoxOTAKJSVF"
        "T0Y="
    )


def test_extrae_una_foto_de_perfil_cuadrada():
    pdf = _pdf_con_imagen(400, 480)
    foto = extraer_foto_de_pdf(pdf)

    assert foto is not None
    imagen = Image.open(io.BytesIO(foto))
    assert imagen.size == (400, 480)
    assert imagen.mode == "RGB"


def test_no_extrae_un_icono_pequeno():
    """Por debajo del tamaño mínimo es un ícono o un logo, no una foto de perfil."""
    pdf = _pdf_con_imagen(40, 40)
    assert extraer_foto_de_pdf(pdf) is None


def test_no_extrae_una_franja_ancha():
    """Fuera de la proporción cuadrada/vertical es casi siempre un encabezado."""
    pdf = _pdf_con_imagen(900, 150)
    assert extraer_foto_de_pdf(pdf) is None


def test_un_pdf_sin_imagenes_no_falla():
    assert extraer_foto_de_pdf(_pdf_sin_imagenes()) is None


def test_un_pdf_invalido_no_falla():
    assert extraer_foto_de_pdf(b"esto no es un pdf") is None
