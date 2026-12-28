"""Fabrica un PDF como el del portal oficial, con datos ficticios.

El certificado real no puede estar en el repositorio (es público y lleva datos de una
persona). Este se escribe a mano, sin librería: texto, la tabla, el QR dibujado con
rectángulos y los metadatos, que son justo las señales que mira el validador.
"""

import zxingcpp

QR_OFICIAL = "http://www.senescyt.gob.ec/consulta-titulos-web"


def _texto(x: float, y: float, texto: str) -> bytes:
    limpio = texto.replace("\\", r"\\").replace("(", r"\(").replace(")", r"\)")
    return b"BT /F1 9 Tf %d %d Td (" % (x, y) + limpio.encode("cp1252") + b") Tj ET\n"


def _qr(contenido: str, x: int, y: int, modulo: int = 3) -> bytes:
    imagen = memoryview(
        zxingcpp.create_barcode(contenido, zxingcpp.BarcodeFormat.QRCode).to_image(scale=1, add_quiet_zones=False)
    )
    alto, ancho = imagen.shape[:2]
    return b"".join(
        b"%d %d %d %d re f\n" % (x + c * modulo, y + (alto - f) * modulo, modulo, modulo)
        for f in range(alto)
        for c in range(ancho)
        if imagen[f, c] < 128
    )


def _tabla(filas: list[tuple[str, str]], arriba: int) -> bytes:
    alto, izquierda, medio, derecha = 20, 40, 220, 560
    abajo = arriba - alto * len(filas)
    partes = [b"%d %d m %d %d l S\n" % (izquierda, y, derecha, y) for y in range(abajo, arriba + 1, alto)]
    partes += [b"%d %d m %d %d l S\n" % (x, abajo, x, arriba) for x in (izquierda, medio, derecha)]
    for i, (clave, valor) in enumerate(filas):
        y = arriba - alto * i - 14
        partes += [_texto(izquierda + 5, y, clave), _texto(medio + 5, y, valor)]
    return b"".join(partes)


def certificado(
    *,
    cedula: str = "0912345678",
    titulo: str = "INGENIERO/A DE PRUEBA",
    encabezado: str = "CERTIFICADO DE REGISTRO DE TÍTULO",
    qr: str | None = QR_OFICIAL,
    creador: str = "JasperReports Library version 6.12.2",
    productor: str = "iText 2.1.7 by 1T3XT",
    modificado: str = "D:20261227201749-05'00'",
) -> bytes:
    flujo = b"".join(
        [
            _texto(40, 800, "Quito, 27/12/2026"),
            _texto(200, 780, encabezado),
            _texto(40, 750, "El Ministerio de Educación, Deporte y Cultura, certifica que PEREZ PRUEBA ANA, con"),
            _texto(40, 738, f"documento de identificación número {cedula}, registra en el Sistema Nacional de"),
            _texto(40, 726, "Información de la Educación Superior del Ecuador (SNIESE), la siguiente información:"),
            _texto(40, 680, "Título(s) de tercer nivel de grado"),
            _tabla(
                [
                    ("Número de registro", "0000-2020-0000001"),
                    ("Institución de origen", "UNIVERSIDAD DE PRUEBA"),
                    ("Título", titulo),
                    ("Fecha de registro", "2020-01-31"),
                ],
                arriba=670,
            ),
            _qr(qr, 240, 300) if qr else b"",
        ]
    )
    info = (
        f"/Creator ({creador}) /Producer ({productor}) /CreationDate (D:20261227201749-05'00') /ModDate ({modificado})"
    )
    objetos = [
        b"<< /Type /Catalog /Pages 2 0 R >>",
        b"<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
        b"<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Contents 5 0 R "
        b"/Resources << /Font << /F1 4 0 R >> >> >>",
        b"<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>",
        b"<< /Length %d >>\nstream\n" % len(flujo) + flujo + b"\nendstream",
        b"<< " + info.encode("cp1252") + b" >>",
    ]
    salida, posiciones = b"%PDF-1.5\n", []
    for i, objeto in enumerate(objetos, start=1):
        posiciones.append(len(salida))
        salida += b"%d 0 obj\n" % i + objeto + b"\nendobj\n"
    inicio_xref = len(salida)
    salida += b"xref\n0 %d\n0000000000 65535 f \n" % (len(objetos) + 1)
    salida += b"".join(b"%010d 00000 n \n" % p for p in posiciones)
    salida += b"trailer\n<< /Size %d /Root 1 0 R /Info 6 0 R >>\n" % (len(objetos) + 1)
    return salida + b"startxref\n%d\n%%%%EOF" % inicio_xref
