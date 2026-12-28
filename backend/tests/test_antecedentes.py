"""El certificado de antecedentes penales desde el panel del candidato."""

import pytest

from tests.test_pipeline import _crear_postulacion
from tests.test_verificaciones import _llevar_a_evaluaciones

PDF = ("antecedentes.pdf", b"%PDF-1.4\n%%EOF", "application/pdf")


@pytest.fixture()
def postulacion_id(client, reclutador_headers, unique_suffix, crear_cargo, crear_vacante):
    return _crear_postulacion(client, reclutador_headers, unique_suffix, crear_cargo, crear_vacante)


def _registrar(client, postulacion_id, headers, *, observacion="", archivo=PDF):
    return client.post(
        f"/api/v1/postulaciones/{postulacion_id}/antecedentes",
        files={"file": archivo} if archivo else None,
        data={"observacion": observacion},
        headers=headers,
    )


def _en_el_tablero(client, postulacion_id, headers):
    lista = client.get("/api/v1/postulaciones", headers=headers).json()
    return next(p for p in lista if p["id"] == postulacion_id)["antecedentes"]


def test_con_observacion_queda_marcada_en_el_tablero_y_en_el_panel(client, reclutador_headers, postulacion_id):
    assert _en_el_tablero(client, postulacion_id, reclutador_headers) is None

    respuesta = _registrar(client, postulacion_id, reclutador_headers, observacion="  Falta el sello  ")
    assert respuesta.status_code == 200, respuesta.text

    antecedentes = _en_el_tablero(client, postulacion_id, reclutador_headers)
    assert antecedentes["con_observacion"] is True
    assert antecedentes["observacion"] == "Falta el sello"
    assert client.get(antecedentes["documento_url"], headers=reclutador_headers).content == PDF[1]
    detalle = client.get(f"/api/v1/postulaciones/{postulacion_id}/detalle", headers=reclutador_headers).json()
    assert detalle["antecedentes"] == antecedentes


def test_sin_observacion_no_se_marca(client, reclutador_headers, postulacion_id):
    antecedentes = _registrar(client, postulacion_id, reclutador_headers, observacion="   ").json()["antecedentes"]
    assert antecedentes["con_observacion"] is False
    assert antecedentes["observacion"] is None


def test_la_observacion_se_corrige_sin_volver_a_subir_el_archivo(client, reclutador_headers, postulacion_id):
    antes = _registrar(client, postulacion_id, reclutador_headers, observacion="Revisar").json()["antecedentes"]
    despues = _registrar(client, postulacion_id, reclutador_headers, archivo=None).json()["antecedentes"]
    assert despues == {"documento_url": antes["documento_url"], "observacion": None, "con_observacion": False}


def test_reemplazar_el_archivo_borra_el_anterior(client, reclutador_headers, postulacion_id):
    viejo = _registrar(client, postulacion_id, reclutador_headers).json()["antecedentes"]["documento_url"]
    nuevo = _registrar(client, postulacion_id, reclutador_headers).json()["antecedentes"]["documento_url"]
    assert client.get(viejo, headers=reclutador_headers).status_code == 404
    assert client.get(nuevo, headers=reclutador_headers).status_code == 200


def test_la_primera_vez_hace_falta_el_archivo(client, reclutador_headers, postulacion_id):
    assert _registrar(client, postulacion_id, reclutador_headers, archivo=None).status_code == 422


def test_la_observacion_admite_150_caracteres(client, reclutador_headers, postulacion_id):
    justo = "a" * 74 + "\r\n" + "b" * 75
    assert _registrar(client, postulacion_id, reclutador_headers, observacion=justo).status_code == 200
    assert _registrar(client, postulacion_id, reclutador_headers, observacion="a" * 151).status_code == 422


def test_un_entrevistador_no_puede_registrarlos(client, entrevistador_headers, postulacion_id):
    assert _registrar(client, postulacion_id, entrevistador_headers).status_code == 403


def test_es_la_misma_fila_que_la_pantalla_de_verificaciones(client, reclutador_headers, postulacion_id):
    """Registrarlos antes de Evaluaciones no debe dejar después un segundo pendiente."""
    _llevar_a_evaluaciones(client, postulacion_id, reclutador_headers, observacion="Falta el sello")

    filas = client.get(f"/api/v1/postulaciones/{postulacion_id}/verificaciones", headers=reclutador_headers).json()
    antecedentes = [f for f in filas if f["tipo"] == "antecedentes_penales"]
    assert len(filas) == 2 and len(antecedentes) == 1
    assert antecedentes[0]["estado"] == "completada"
    assert antecedentes[0]["tiene_hallazgo"] is True


# ------------------------------------------- La regla para pasar a Preseleccionado


def _mover(client, postulacion_id, headers, estado):
    return client.patch(
        f"/api/v1/postulaciones/{postulacion_id}/pipeline-status", json={"estado_pipeline": estado}, headers=headers
    )


@pytest.mark.parametrize("destino", ["preseleccionado", "evaluaciones", "entrevista", "contratado"])
def test_sin_antecedentes_no_se_llega_a_preseleccionado_ni_saltandose_la_columna(
    client, reclutador_headers, postulacion_id, destino
):
    assert _mover(client, postulacion_id, reclutador_headers, "en_revision").status_code == 200

    respuesta = _mover(client, postulacion_id, reclutador_headers, destino)
    assert respuesta.status_code == 409
    assert "antecedentes" in respuesta.json()["detail"]
    detalle = client.get(f"/api/v1/postulaciones/{postulacion_id}/detalle", headers=reclutador_headers).json()
    assert detalle["estado_pipeline"] == "en_revision"


@pytest.mark.parametrize("observacion", ["", "Falta el sello"])
def test_con_antecedentes_avanza_aunque_tengan_observacion(client, reclutador_headers, postulacion_id, observacion):
    _registrar(client, postulacion_id, reclutador_headers, observacion=observacion)
    assert _mover(client, postulacion_id, reclutador_headers, "preseleccionado").status_code == 200


def test_sin_antecedentes_se_puede_descartar(client, reclutador_headers, postulacion_id):
    assert _mover(client, postulacion_id, reclutador_headers, "descartado").status_code == 200
