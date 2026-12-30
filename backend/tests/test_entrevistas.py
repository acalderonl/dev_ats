"""Para pasar a "entrevista" hay que agendarla: día, hora y qué usuario interno entrevista."""

import pytest

from tests.test_pipeline import _crear_postulacion, RESULTADO, datos_de_entrevista, preseleccionar_con_test


@pytest.fixture()
def postulacion_id(client, reclutador_headers, unique_suffix, crear_cargo, crear_vacante) -> str:
    """Un candidato preseleccionado y con el test: solo le falta agendar."""
    pid = _crear_postulacion(client, reclutador_headers, unique_suffix, crear_cargo, crear_vacante)
    preseleccionar_con_test(client, reclutador_headers, pid)
    return pid


@pytest.fixture()
def entrevistador_id(client, entrevistador_headers) -> str:
    return client.get("/api/v1/auth/me", headers=entrevistador_headers).json()["id"]


def _mover(client, postulacion_id, headers, estado, entrevista=None, resultado=None):
    return client.patch(
        f"/api/v1/postulaciones/{postulacion_id}/pipeline-status",
        json={"estado_pipeline": estado, "entrevista": entrevista, "resultado_entrevista": resultado},
        headers=headers,
    )


def _etapa(client, postulacion_id, headers) -> str:
    return client.get(f"/api/v1/postulaciones/{postulacion_id}/detalle", headers=headers).json()["estado_pipeline"]


def _agenda(client, headers) -> list[str]:
    respuesta = client.get("/api/v1/entrevistas", headers=headers)
    assert respuesta.status_code == 200, respuesta.text
    return [e["postulacion_id"] for e in respuesta.json()]


def test_sin_agendar_no_pasa_a_entrevista(client, reclutador_headers, postulacion_id):
    respuesta = _mover(client, postulacion_id, reclutador_headers, "entrevista")
    assert respuesta.status_code == 409
    assert "hora" in respuesta.json()["detail"]
    assert _etapa(client, postulacion_id, reclutador_headers) == "preseleccionado"


def test_agendar_mueve_y_guarda_hora_y_entrevistador(client, reclutador_headers, postulacion_id, entrevistador_id):
    datos = {"fecha_hora": "2099-03-10T10:30:00-05:00", "entrevistador_id": entrevistador_id}
    respuesta = _mover(client, postulacion_id, reclutador_headers, "entrevista", datos)
    assert respuesta.status_code == 200, respuesta.text
    cuerpo = respuesta.json()
    assert cuerpo["estado_pipeline"] == "entrevista"
    assert cuerpo["entrevista"]["fecha_hora"] == "2099-03-10T15:30:00Z"
    assert cuerpo["entrevista"]["entrevistador_id"] == entrevistador_id
    assert cuerpo["entrevista"]["entrevistador_nombre"]


@pytest.mark.parametrize(
    ("cambio", "codigo"),
    [
        ({"fecha_hora": "2020-01-01T10:00:00-05:00"}, 400),
        ({"fecha_hora": "2099-01-01T10:00:00"}, 422),
        ({"entrevistador_id": "00000000-0000-0000-0000-000000000000"}, 400),
    ],
    ids=["ya pasó", "sin zona horaria", "usuario inexistente"],
)
def test_datos_invalidos_no_mueven_al_candidato(client, reclutador_headers, postulacion_id, cambio, codigo):
    datos = datos_de_entrevista(client, reclutador_headers) | cambio
    assert _mover(client, postulacion_id, reclutador_headers, "entrevista", datos).status_code == codigo
    assert _etapa(client, postulacion_id, reclutador_headers) == "preseleccionado"


def test_un_usuario_desactivado_no_se_ofrece_ni_se_acepta(
    client, admin_headers, reclutador_headers, postulacion_id, unique_suffix
):
    usuario = client.post(
        "/api/v1/users",
        json={
            "email": f"baja{unique_suffix}@example.com",
            "password": "Prueba-1234",
            "nombres": "De",
            "apellidos": "Baja",
            "rol": "entrevistador",
            "activo": False,
        },
        headers=admin_headers,
    ).json()
    ofrecidos = client.get("/api/v1/entrevistas/entrevistadores", headers=reclutador_headers).json()
    assert usuario["id"] not in [u["id"] for u in ofrecidos]

    datos = datos_de_entrevista(client, reclutador_headers) | {"entrevistador_id": usuario["id"]}
    assert _mover(client, postulacion_id, reclutador_headers, "entrevista", datos).status_code == 400


def test_la_entrevista_aparece_solo_a_quien_entrevista(
    client, admin_headers, reclutador_headers, entrevistador_headers, postulacion_id, entrevistador_id
):
    datos = datos_de_entrevista(client, reclutador_headers) | {"entrevistador_id": entrevistador_id}
    _mover(client, postulacion_id, reclutador_headers, "entrevista", datos)
    assert postulacion_id in _agenda(client, entrevistador_headers)
    assert postulacion_id in _agenda(client, reclutador_headers)

    otro = client.get("/api/v1/auth/me", headers=admin_headers).json()["id"]
    cambio = client.put(
        f"/api/v1/postulaciones/{postulacion_id}/entrevista",
        json=datos | {"entrevistador_id": otro},
        headers=reclutador_headers,
    )
    assert cambio.status_code == 200, cambio.text
    assert postulacion_id not in _agenda(client, entrevistador_headers)


def test_quien_sale_de_la_etapa_deja_la_agenda_y_puede_volver(client, reclutador_headers, postulacion_id):
    datos = datos_de_entrevista(client, reclutador_headers)
    _mover(client, postulacion_id, reclutador_headers, "entrevista", datos)
    _mover(client, postulacion_id, reclutador_headers, "evaluaciones", resultado=RESULTADO)
    assert postulacion_id not in _agenda(client, reclutador_headers)
    cambio = client.put(f"/api/v1/postulaciones/{postulacion_id}/entrevista", json=datos, headers=reclutador_headers)
    assert cambio.status_code == 409

    # Un retroceso no obliga a agendar otra vez: la que tenía sigue guardada.
    assert _mover(client, postulacion_id, reclutador_headers, "entrevista").status_code == 200
    assert postulacion_id in _agenda(client, reclutador_headers)


def test_un_entrevistador_no_agenda(client, reclutador_headers, entrevistador_headers, postulacion_id):
    datos = datos_de_entrevista(client, reclutador_headers)
    assert _mover(client, postulacion_id, entrevistador_headers, "entrevista", datos).status_code == 403
    assert client.get("/api/v1/entrevistas/entrevistadores", headers=entrevistador_headers).status_code == 403


def test_borrar_al_candidato_borra_su_entrevista(client, reclutador_headers, postulacion_id):
    _mover(client, postulacion_id, reclutador_headers, "entrevista", datos_de_entrevista(client, reclutador_headers))
    assert client.delete(f"/api/v1/postulaciones/{postulacion_id}", headers=reclutador_headers).status_code == 204
    assert postulacion_id not in _agenda(client, reclutador_headers)
