"""El resultado de la entrevista: al pasar a evaluaciones y, a más tardar, al cerrar el proceso."""

import pytest

from tests.test_entrevistas import _etapa, _mover, postulacion_id  # noqa: F401
from tests.test_pipeline import RESULTADO, datos_de_entrevista

NO_IDONEO = {"idoneo": False, "leido": True}


@pytest.fixture()
def en_entrevista(client, reclutador_headers, postulacion_id) -> str:  # noqa: F811
    datos = datos_de_entrevista(client, reclutador_headers)
    assert _mover(client, postulacion_id, reclutador_headers, "entrevista", datos).status_code == 200
    return postulacion_id


@pytest.mark.parametrize("destino", ["evaluaciones", "contratado", "descartado"])
def test_no_sale_de_entrevista_sin_resultado(client, reclutador_headers, en_entrevista, destino):
    respuesta = _mover(client, en_entrevista, reclutador_headers, destino)
    assert respuesta.status_code == 409
    assert "resultado de la entrevista" in respuesta.json()["detail"]
    assert _etapa(client, en_entrevista, reclutador_headers) == "entrevista"


@pytest.mark.parametrize("sin_leer", [{"idoneo": True}, {"idoneo": True, "leido": False}, {"leido": True}])
def test_hay_que_elegir_y_marcar_la_casilla(client, reclutador_headers, en_entrevista, sin_leer):
    respuesta = _mover(client, en_entrevista, reclutador_headers, "evaluaciones", resultado=sin_leer)
    assert respuesta.status_code == 422
    assert _etapa(client, en_entrevista, reclutador_headers) == "entrevista"


def test_no_idoneo_sigue_su_ruta_y_no_se_vuelve_a_pedir_al_cerrar(client, reclutador_headers, en_entrevista):
    respuesta = _mover(client, en_entrevista, reclutador_headers, "evaluaciones", resultado=NO_IDONEO)
    assert respuesta.status_code == 200, respuesta.text
    resultado = respuesta.json()["resultado_entrevista"]
    assert resultado["idoneo"] is False
    assert resultado["registrado_por"] and resultado["registrado_en"]

    assert _mover(client, en_entrevista, reclutador_headers, "contratado").status_code == 200


@pytest.mark.parametrize("cierre", ["contratado", "descartado"])
def test_quien_salto_la_entrevista_la_debe_al_cerrar(client, reclutador_headers, postulacion_id, cierre):  # noqa: F811
    assert _mover(client, postulacion_id, reclutador_headers, "evaluaciones").status_code == 200
    assert _mover(client, postulacion_id, reclutador_headers, cierre).status_code == 409

    respuesta = _mover(client, postulacion_id, reclutador_headers, cierre, resultado=RESULTADO)
    assert respuesta.status_code == 200
    assert respuesta.json()["resultado_entrevista"]["idoneo"] is True


def test_descartar_antes_de_la_entrevista_no_la_pide(client, reclutador_headers, postulacion_id):  # noqa: F811
    assert _mover(client, postulacion_id, reclutador_headers, "descartado").status_code == 200
