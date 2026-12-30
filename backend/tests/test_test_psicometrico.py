"""El test psicométrico: PDF, idóneo o no, y porcentaje, en la etapa Preseleccionado."""

import pytest

from tests.test_antecedentes import PDF
from tests.test_entrevistas import _mover
from tests.test_pipeline import _crear_postulacion, datos_de_entrevista, subir_antecedentes


@pytest.fixture()
def postulacion_id(client, reclutador_headers, unique_suffix, crear_cargo, crear_vacante) -> str:
    """Un candidato preseleccionado, todavía sin el test."""
    pid = _crear_postulacion(client, reclutador_headers, unique_suffix, crear_cargo, crear_vacante)
    subir_antecedentes(client, reclutador_headers, pid)
    assert _mover(client, pid, reclutador_headers, "preseleccionado").status_code == 200
    return pid


def _registrar(client, pid, headers, *, idoneo="true", porcentaje="87", archivo=PDF):
    return client.post(
        f"/api/v1/postulaciones/{pid}/test-psicometrico",
        files={"file": archivo} if archivo else None,
        data={"idoneo": idoneo, "porcentaje": porcentaje},
        headers=headers,
    )


def _detalle(client, pid, headers):
    return client.get(f"/api/v1/postulaciones/{pid}/detalle", headers=headers).json()


@pytest.mark.parametrize(("idoneo", "porcentaje"), [("true", "100"), ("false", "0")])
def test_se_guarda_y_se_ve_en_el_panel(client, reclutador_headers, postulacion_id, idoneo, porcentaje):
    assert _detalle(client, postulacion_id, reclutador_headers)["test_psicometrico"] is None
    respuesta = _registrar(client, postulacion_id, reclutador_headers, idoneo=idoneo, porcentaje=porcentaje)
    assert respuesta.status_code == 200, respuesta.text
    test = _detalle(client, postulacion_id, reclutador_headers)["test_psicometrico"]
    assert (test["idoneo"], test["porcentaje"]) == (idoneo == "true", int(porcentaje))
    assert client.get(test["documento_url"], headers=reclutador_headers).content == PDF[1]


def test_se_corrige_sin_resubir_y_reemplazar_borra_el_anterior(client, reclutador_headers, postulacion_id):
    viejo = _registrar(client, postulacion_id, reclutador_headers).json()["test_psicometrico"]
    corregido = _registrar(
        client, postulacion_id, reclutador_headers, idoneo="false", porcentaje="40", archivo=None
    ).json()["test_psicometrico"]
    assert corregido == {"documento_url": viejo["documento_url"], "idoneo": False, "porcentaje": 40}

    _registrar(client, postulacion_id, reclutador_headers)
    assert client.get(viejo["documento_url"], headers=reclutador_headers).status_code == 404


@pytest.mark.parametrize(
    ("datos", "codigo"),
    [
        ({"archivo": None}, 422),
        ({"archivo": ("test.pdf", b"\xff\xd8\xff\xe0 una foto", "application/pdf")}, 400),
        ({"porcentaje": "101"}, 422),
        ({"porcentaje": "-1"}, 422),
        ({"porcentaje": ""}, 422),
        ({"idoneo": ""}, 422),
    ],
    ids=["sin archivo", "no es PDF", "más de 100", "negativo", "sin porcentaje", "sin resultado"],
)
def test_datos_incompletos_o_invalidos(client, reclutador_headers, postulacion_id, datos, codigo):
    assert _registrar(client, postulacion_id, reclutador_headers, **datos).status_code == codigo
    assert _detalle(client, postulacion_id, reclutador_headers)["test_psicometrico"] is None


def test_solo_en_preseleccionado_y_despues_se_conserva(
    client, reclutador_headers, unique_suffix, crear_cargo, crear_vacante, postulacion_id
):
    recibida = _crear_postulacion(client, reclutador_headers, f"{unique_suffix}z", crear_cargo, crear_vacante)
    assert _registrar(client, recibida, reclutador_headers).status_code == 409

    _registrar(client, postulacion_id, reclutador_headers)
    _mover(client, postulacion_id, reclutador_headers, "evaluaciones")
    assert _registrar(client, postulacion_id, reclutador_headers, porcentaje="10").status_code == 409
    assert _detalle(client, postulacion_id, reclutador_headers)["test_psicometrico"]["porcentaje"] == 87


def test_un_entrevistador_no_lo_registra(client, entrevistador_headers, postulacion_id):
    assert _registrar(client, postulacion_id, entrevistador_headers).status_code == 403


def test_borrar_al_candidato_borra_el_pdf(client, reclutador_headers, postulacion_id):
    url = _registrar(client, postulacion_id, reclutador_headers).json()["test_psicometrico"]["documento_url"]
    client.delete(f"/api/v1/postulaciones/{postulacion_id}", headers=reclutador_headers)
    assert client.get(url, headers=reclutador_headers).status_code == 404


def test_no_idoneo_no_descarta_y_puede_seguir(client, reclutador_headers, postulacion_id):
    respuesta = _registrar(client, postulacion_id, reclutador_headers, idoneo="false", porcentaje="20").json()
    assert respuesta["estado_pipeline"] == "preseleccionado"
    datos = datos_de_entrevista(client, reclutador_headers)
    assert _mover(client, postulacion_id, reclutador_headers, "entrevista", datos).status_code == 200
    en_tablero = next(
        p for p in client.get("/api/v1/postulaciones", headers=reclutador_headers).json() if p["id"] == postulacion_id
    )
    assert en_tablero["test_psicometrico"]["porcentaje"] == 20


def test_sin_test_no_pasa_a_entrevista_pero_si_directo_a_evaluaciones(client, reclutador_headers, postulacion_id):
    datos = datos_de_entrevista(client, reclutador_headers)
    respuesta = _mover(client, postulacion_id, reclutador_headers, "entrevista", datos)
    assert respuesta.status_code == 409
    assert "test psicométrico" in respuesta.json()["detail"]
    assert _detalle(client, postulacion_id, reclutador_headers)["estado_pipeline"] == "preseleccionado"

    assert _mover(client, postulacion_id, reclutador_headers, "evaluaciones").status_code == 200
