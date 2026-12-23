"""Los dos proveedores de la lectura de CV (OpenRouter primero, Claude de respaldo)
y cómo se encadenan entre sí y con las heurísticas.

No se llama a ningún proveedor de verdad: `httpx.post` y `anthropic.Anthropic` se
sustituyen por dobles que devuelven exactamente lo que cada prueba necesita.
"""

import json

import pytest

from app.core.database import SessionLocal
from app.schemas.cv_extraido import CvExtraido
from app.services import extraccion_cv_service as svc


def _guardar_config(client, admin_headers, **campos):
    respuesta = client.put("/api/v1/configuracion", json=campos, headers=admin_headers)
    assert respuesta.status_code == 200, respuesta.text


@pytest.fixture()
def db():
    sesion = SessionLocal()
    try:
        yield sesion
    finally:
        sesion.close()


class _RespuestaFalsa:
    def __init__(self, status_code: int, cuerpo: dict | None = None, texto: str = ""):
        self.status_code = status_code
        self._cuerpo = cuerpo or {}
        self.text = texto or json.dumps(cuerpo or {})

    def json(self):
        return self._cuerpo


def _cuerpo_openrouter_ok(extraido: dict) -> dict:
    return {"choices": [{"message": {"content": json.dumps(extraido)}}]}


# --------------------------------------------------------- esta_configurado


def test_sin_nada_configurado(db):
    assert svc.esta_configurado(db) is False


def test_con_openrouter_configurado(client, admin_headers, db):
    _guardar_config(client, admin_headers, openrouter_api_key="sk-or-test-1234567890")
    assert svc.esta_configurado(db) is True
    assert svc.openrouter_configurado(db) is True
    assert svc.anthropic_configurado(db) is False


# --------------------------------------------------------- OpenRouter primero


def test_openrouter_exitoso_se_usa_directo(client, admin_headers, db, monkeypatch):
    _guardar_config(client, admin_headers, openrouter_api_key="sk-or-test-1234567890")

    llamado = {}

    def _post_falso(url, *, headers, json, timeout):
        llamado["url"] = url
        llamado["payload"] = json
        return _RespuestaFalsa(
            200, _cuerpo_openrouter_ok({"nombres": "Ana", "apellidos": "Ruiz", "email": "ana@x.com"})
        )

    monkeypatch.setattr(svc.httpx, "post", _post_falso)

    resultado = svc.extraer(db, contenido=b"", tipo="texto", texto="CV de Ana Ruiz")

    assert resultado.motor == "openrouter"
    assert resultado.nombres == "Ana"
    assert llamado["url"] == svc.OPENROUTER_URL
    assert llamado["payload"]["model"] == svc.MODELO_OPENROUTER_POR_DEFECTO


def test_openrouter_falla_y_cae_a_claude(client, admin_headers, db, monkeypatch):
    _guardar_config(
        client,
        admin_headers,
        openrouter_api_key="sk-or-test-1234567890",
        anthropic_api_key="sk-ant-test-1234567890",
    )

    monkeypatch.setattr(svc.httpx, "post", lambda *a, **k: _RespuestaFalsa(429, texto="rate limited"))

    class _RespuestaClaudeFalsa:
        parsed_output = CvExtraido(nombres="Beto", apellidos="Soto", email="beto@x.com")

    class _ClienteClaudeFalso:
        class messages:
            @staticmethod
            def parse(**kwargs):
                return _RespuestaClaudeFalsa()

    monkeypatch.setattr(svc.anthropic, "Anthropic", lambda **kwargs: _ClienteClaudeFalso())

    resultado = svc.extraer(db, contenido=b"", tipo="texto", texto="CV de Beto Soto")

    assert resultado.motor == "claude"
    assert resultado.nombres == "Beto"


def test_los_dos_fallan_lanza_extraccion_fallida(client, admin_headers, db, monkeypatch):
    _guardar_config(
        client,
        admin_headers,
        openrouter_api_key="sk-or-test-1234567890",
        anthropic_api_key="sk-ant-test-1234567890",
    )

    monkeypatch.setattr(svc.httpx, "post", lambda *a, **k: _RespuestaFalsa(500, texto="server error"))

    import anthropic as _anthropic_pkg

    class _ClienteClaudeQueFalla:
        class messages:
            @staticmethod
            def parse(**kwargs):
                raise _anthropic_pkg.APIConnectionError(request=None)

    monkeypatch.setattr(svc.anthropic, "Anthropic", lambda **kwargs: _ClienteClaudeQueFalla())

    with pytest.raises(svc.ExtraccionFallida):
        svc.extraer(db, contenido=b"", tipo="texto", texto="CV de nadie")


def test_ninguno_configurado_lanza_no_configurada(db):
    with pytest.raises(svc.ExtraccionNoConfigurada):
        svc.extraer(db, contenido=b"", tipo="texto", texto="CV de nadie")


def test_respuesta_de_openrouter_no_es_json_cae_a_claude(client, admin_headers, db, monkeypatch):
    """Un modelo que no obedece "solo JSON" no debe tumbar la lectura: se prueba el
    siguiente proveedor en vez de reventar."""
    _guardar_config(
        client,
        admin_headers,
        openrouter_api_key="sk-or-test-1234567890",
        anthropic_api_key="sk-ant-test-1234567890",
    )

    monkeypatch.setattr(
        svc.httpx,
        "post",
        lambda *a, **k: _RespuestaFalsa(200, {"choices": [{"message": {"content": "esto no es json"}}]}),
    )

    class _RespuestaClaudeFalsa:
        parsed_output = CvExtraido(nombres="Carla", apellidos="Mora", email="carla@x.com")

    class _ClienteClaudeFalso:
        class messages:
            @staticmethod
            def parse(**kwargs):
                return _RespuestaClaudeFalsa()

    monkeypatch.setattr(svc.anthropic, "Anthropic", lambda **kwargs: _ClienteClaudeFalso())

    resultado = svc.extraer(db, contenido=b"", tipo="texto", texto="CV de Carla Mora")
    assert resultado.motor == "claude"


def test_limpiar_json_quita_los_backticks():
    envuelto = '```json\n{"nombres": "Ana"}\n```'
    assert svc._limpiar_json(envuelto) == '{"nombres": "Ana"}'


# --------------------------------------------------------- Deducción segura


def test_estudios_secundarios_se_deducen_de_la_propia_lista_de_educacion():
    from app.schemas.cv_extraido import CvExtraidoOut, EducacionExtraida

    extraido = CvExtraidoOut(
        motor="claude",
        educacion=[EducacionExtraida(nivel_estudio="Secundaria", estado_estudio="Graduado")],
    )
    svc._completar_por_deduccion(extraido)
    assert extraido.estudios_secundarios_completos is True


def test_estudios_secundarios_no_se_deducen_sin_evidencia():
    """Que no haya una secundaria en la lista no significa que falten: no se adivina."""
    from app.schemas.cv_extraido import CvExtraidoOut, EducacionExtraida

    extraido = CvExtraidoOut(motor="claude", educacion=[EducacionExtraida(nivel_estudio="Universitario")])
    svc._completar_por_deduccion(extraido)
    assert extraido.estudios_secundarios_completos is None


def test_codigo_de_pais_se_deduce_de_un_celular_ecuatoriano():
    from app.schemas.cv_extraido import CvExtraidoOut

    extraido = CvExtraidoOut(motor="claude", telefono="0991234567")
    svc._completar_por_deduccion(extraido)
    assert extraido.telefono_codigo_pais == "+593"
    assert extraido.pais_residencia == "Ecuador"


def test_no_pisa_un_codigo_de_pais_ya_leido():
    from app.schemas.cv_extraido import CvExtraidoOut

    extraido = CvExtraidoOut(motor="claude", telefono="0991234567", telefono_codigo_pais="+51")
    svc._completar_por_deduccion(extraido)
    assert extraido.telefono_codigo_pais == "+51"
    assert extraido.pais_residencia == "Perú"


def test_no_deduce_genero_ni_nacionalidad():
    """La línea que no se cruza: eso solo se rellena si el documento lo dice."""
    from app.schemas.cv_extraido import CvExtraidoOut

    extraido = CvExtraidoOut(motor="claude", nombres="Ana", telefono="0991234567")
    svc._completar_por_deduccion(extraido)
    assert extraido.genero is None
    assert extraido.nacionalidad is None


# --------------------------------------------------------- Foto del PDF


def _pdf_con_foto() -> bytes:
    import io

    from PIL import Image

    imagen = Image.new("RGB", (300, 360), (10, 20, 30))
    buffer = io.BytesIO()
    imagen.save(buffer, format="PDF")
    return buffer.getvalue()


def test_adjuntar_foto_del_pdf_rellena_url_y_preview(tmp_path, monkeypatch):
    from app.core.config import get_settings
    from app.schemas.cv_extraido import CvExtraidoOut

    monkeypatch.setattr(get_settings(), "media_root", str(tmp_path))

    resultado = CvExtraidoOut(motor="claude")
    svc.adjuntar_foto_del_pdf(resultado, _pdf_con_foto())

    assert resultado.foto_url is not None
    assert resultado.foto_url.startswith("/api/v1/archivos/postulantes/")
    assert resultado.foto_preview is not None
    assert resultado.foto_preview.startswith("data:image/jpeg;base64,")


def test_adjuntar_foto_de_un_pdf_sin_imagenes_no_rompe_nada(tmp_path, monkeypatch):
    from app.core.config import get_settings
    from app.schemas.cv_extraido import CvExtraidoOut

    monkeypatch.setattr(get_settings(), "media_root", str(tmp_path))

    resultado = CvExtraidoOut(motor="heuristicas")
    svc.adjuntar_foto_del_pdf(resultado, b"no es un pdf de verdad")

    assert resultado.foto_url is None
    assert resultado.foto_preview is None
