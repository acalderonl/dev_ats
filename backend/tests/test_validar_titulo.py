"""El certificado oficial de títulos: qué archivo se acepta al postular y cuál no."""

import io

import pytest
from PIL import Image

from app.services import titulo_senescyt_service
from tests.certificado_de_prueba import certificado

CEDULA = "0912345678"


def _validar(client, contenido: bytes, cedula: str = CEDULA):
    respuesta = client.post(
        "/api/v1/public/validar-titulo",
        files={"file": ("titulo.pdf", contenido, "application/pdf")},
        data={"cedula": cedula},
    )
    assert respuesta.status_code == 200, respuesta.text
    return respuesta.json()


def _pdf_escaneado() -> bytes:
    salida = io.BytesIO()
    Image.new("RGB", (600, 800), "white").save(salida, format="PDF")
    return salida.getvalue()


def test_el_certificado_oficial_se_acepta_y_se_guarda(client, reclutador_headers):
    resultado = _validar(client, certificado())

    assert resultado["valido"] is True
    assert resultado["titulos"] == [
        {
            "titulo": "INGENIERO/A DE PRUEBA",
            "institucion": "UNIVERSIDAD DE PRUEBA",
            "numero_registro": "0000-2020-0000001",
            "fecha_registro": "2020-01-31",
            "nivel": "tercer nivel de grado",
        }
    ]
    assert client.get(resultado["url"]).status_code == 401
    assert client.get(resultado["url"], headers=reclutador_headers).content == certificado()


def test_la_cedula_se_compara_sin_guiones_ni_espacios(client):
    assert _validar(client, certificado(), cedula=" 091234567-8 ")["valido"] is True


@pytest.mark.parametrize(
    ("contenido", "motivo"),
    [
        (b"\x89PNG\r\n\x1a\n" + b"0" * 64, "no_es_pdf"),
        (b"%PDF-1.4\n" + b"0" * 64, "ilegible"),
        (_pdf_escaneado(), "escaneado"),
        (certificado(encabezado="CERTIFICADO DE NOTAS"), "no_es_certificado"),
        (certificado(titulo=""), "no_es_certificado"),
        (certificado(creador="Mozilla/5.0", productor="Skia/PDF m140"), "modificado"),
        (certificado(modificado="D:20261228090000-05'00'"), "modificado"),
        (certificado(cedula="0999999999"), "otra_persona"),
        (certificado(qr=None), "sin_qr"),
        (certificado(qr="https://senescyt.gob.ec.sitio-falso.com/consulta-titulos-web"), "sin_qr"),
    ],
)
def test_cualquier_otro_archivo_se_rechaza_con_su_motivo_y_no_se_guarda(client, contenido, motivo):
    resultado = _validar(client, contenido)

    assert resultado["valido"] is False
    assert resultado["motivo"] == motivo
    assert resultado["mensaje"]
    assert resultado["url"] is None
    assert resultado["titulos"] == []


def test_un_archivo_demasiado_grande_se_rechaza(client):
    contenido = b"%PDF-1.4\n" + b"0" * titulo_senescyt_service.MAXIMO_BYTES
    assert _validar(client, contenido)["motivo"] == "muy_grande"


@pytest.mark.parametrize(
    ("nivel", "esperado"),
    [("Educación Básica", False), ("Bachillerato", False), ("Tercer Nivel (Grado)", True), ("Maestría", True)],
)
def test_solo_la_educacion_superior_tiene_registro(nivel, esperado):
    assert titulo_senescyt_service.nivel_tiene_registro(nivel) is esperado


# ------------------------------------------------------------------- Al postular


@pytest.fixture()
def vacante_con_titulo(client, reclutador_headers, unique_suffix, crear_cargo, crear_vacante):
    niveles = client.get("/api/v1/catalogos/niveles-educacion", headers=reclutador_headers).json()
    nivel = next(n for n in niveles if n["nombre"].startswith("Tercer Nivel"))
    cargo = crear_cargo(
        unique_suffix,
        niveles_educacion=[{"nivel_id": nivel["id"], "estado": "completa", "requiere_documento": True}],
    )
    return crear_vacante(cargo["id"])


def _postular(client, slug: str, cedula: str, url: str):
    return client.post(
        f"/api/v1/public/vacantes/{slug}/postular",
        json={
            "nombres": "Ana",
            "apellidos": "Pérez",
            "cedula": cedula,
            "email": "ana.titulo@example.com",
            "acepta_privacidad": True,
            "documento_nivel_educacion_url": url,
        },
    )


def test_la_vacante_avisa_que_exige_el_certificado(client, vacante_con_titulo):
    vacante = client.get(f"/api/v1/public/vacantes/{vacante_con_titulo['slug']}").json()
    assert vacante["exige_titulo_senescyt"] is True


def test_postular_con_el_certificado_guarda_los_titulos(client, reclutador_headers, unique_suffix, vacante_con_titulo):
    cedula = f"17{unique_suffix[:8]}"
    url = _validar(client, certificado(cedula=cedula), cedula=cedula)["url"]

    respuesta = _postular(client, vacante_con_titulo["slug"], cedula, url)
    assert respuesta.status_code == 201, respuesta.text

    postulacion = client.get(
        "/api/v1/postulaciones", params={"vacante_id": vacante_con_titulo["id"]}, headers=reclutador_headers
    ).json()[0]
    assert postulacion["titulo_senescyt"]["titulos"][0]["titulo"] == "INGENIERO/A DE PRUEBA"
    assert postulacion["titulo_senescyt"]["emitido_en"] == "27/12/2026"


def test_el_servidor_no_se_fia_de_la_validacion_del_navegador(client, unique_suffix, vacante_con_titulo):
    """Ni cambiar la cédula después de validar, ni mandar la URL de otro archivo."""
    cedula = f"17{unique_suffix[:8]}"
    url = _validar(client, certificado(cedula=cedula), cedula=cedula)["url"]
    otro = client.post("/api/v1/public/adjunto", files={"file": ("x.pdf", b"%PDF-1.4\n" + b"0" * 64)}).json()["url"]

    slug = vacante_con_titulo["slug"]
    assert _postular(client, slug, f"18{unique_suffix[:8]}", url).status_code == 422
    assert _postular(client, slug, cedula, otro).status_code == 422
    assert _postular(client, slug, cedula, "/api/v1/archivos/postulantes/no-existe.pdf").status_code == 422
