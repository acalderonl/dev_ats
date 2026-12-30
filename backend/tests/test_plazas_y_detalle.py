from tests.test_pipeline import RESULTADO, datos_de_entrevista, preseleccionar_con_test


def _postular(client, vacante, sufijo, cedula):
    respuesta = client.post(
        f"/api/v1/public/vacantes/{vacante['slug']}/postular",
        json={
            "nombres": f"Candidato{sufijo}",
            "apellidos": "DePrueba",
            "cedula": cedula,
            "email": f"candidato{sufijo}@example.com",
            "genero": "Femenino",
            "acepta_privacidad": True,
        },
    )
    assert respuesta.status_code == 201, respuesta.text
    return respuesta.json()


def _postulacion_de(client, reclutador_headers, vacante, postulante_id) -> str:
    postulaciones = client.get(
        "/api/v1/postulaciones", params={"vacante_id": vacante["id"]}, headers=reclutador_headers
    ).json()
    return next(p for p in postulaciones if p["postulante_id"] == postulante_id)["id"]


def _hasta_entrevista(client, reclutador_headers, postulacion_id):
    client.post(f"/api/v1/postulaciones/{postulacion_id}/autorizar", headers=reclutador_headers)
    preseleccionar_con_test(client, reclutador_headers, postulacion_id)
    client.patch(
        f"/api/v1/postulaciones/{postulacion_id}/pipeline-status",
        json={"estado_pipeline": "entrevista", "entrevista": datos_de_entrevista(client, reclutador_headers)},
        headers=reclutador_headers,
    )


def test_vacante_nace_sin_plazas_definidas(client, reclutador_headers, unique_suffix, crear_cargo, crear_vacante):
    cargo = crear_cargo(unique_suffix)
    vacante = crear_vacante(cargo["id"])
    assert vacante["plazas"] is None


def test_crear_vacante_con_plazas(client, reclutador_headers, unique_suffix, crear_cargo, crear_vacante):
    cargo = crear_cargo(unique_suffix)
    vacante = crear_vacante(cargo["id"], plazas=2)
    assert vacante["plazas"] == 2


def test_sin_plazas_no_hay_limite_para_contratar(client, reclutador_headers, unique_suffix, crear_cargo, crear_vacante):
    cargo = crear_cargo(unique_suffix)
    vacante = crear_vacante(cargo["id"])  # sin plazas: sin límite

    for i in range(3):
        postulante = _postular(client, vacante, f"{unique_suffix}{i}", f"19{unique_suffix[:6]}{i}")
        postulacion_id = _postulacion_de(client, reclutador_headers, vacante, postulante["id"])
        _hasta_entrevista(client, reclutador_headers, postulacion_id)
        respuesta = client.patch(
            f"/api/v1/postulaciones/{postulacion_id}/pipeline-status",
            json={"estado_pipeline": "contratado", "resultado_entrevista": RESULTADO},
            headers=reclutador_headers,
        )
        assert respuesta.status_code == 200


def test_no_deja_contratar_mas_candidatos_que_plazas(
    client, reclutador_headers, unique_suffix, crear_cargo, crear_vacante
):
    cargo = crear_cargo(unique_suffix)
    vacante = crear_vacante(cargo["id"], plazas=1)

    postulante_1 = _postular(client, vacante, f"{unique_suffix}a", f"19{unique_suffix[:6]}a")
    postulacion_1 = _postulacion_de(client, reclutador_headers, vacante, postulante_1["id"])
    _hasta_entrevista(client, reclutador_headers, postulacion_1)
    ok = client.patch(
        f"/api/v1/postulaciones/{postulacion_1}/pipeline-status",
        json={"estado_pipeline": "contratado", "resultado_entrevista": RESULTADO},
        headers=reclutador_headers,
    )
    assert ok.status_code == 200

    postulante_2 = _postular(client, vacante, f"{unique_suffix}b", f"19{unique_suffix[:6]}b")
    postulacion_2 = _postulacion_de(client, reclutador_headers, vacante, postulante_2["id"])
    _hasta_entrevista(client, reclutador_headers, postulacion_2)
    bloqueado = client.patch(
        f"/api/v1/postulaciones/{postulacion_2}/pipeline-status",
        json={"estado_pipeline": "contratado", "resultado_entrevista": RESULTADO},
        headers=reclutador_headers,
    )
    assert bloqueado.status_code == 409
    assert "plaza" in bloqueado.json()["detail"].lower()


def test_detalle_de_postulacion_trae_perfil_y_preguntas_filtro(
    client, reclutador_headers, unique_suffix, crear_cargo, crear_vacante
):
    cargo = crear_cargo(unique_suffix)

    pregunta = client.post(
        "/api/v1/preguntas-filtro",
        json={
            "pregunta": f"¿Disponibilidad inmediata? {unique_suffix}",
            "tipo_respuesta": "booleano",
            "categoria": "General",
            "es_eliminatoria": False,
        },
        headers=reclutador_headers,
    ).json()
    client.post(
        f"/api/v1/cargos/{cargo['id']}/preguntas-filtro",
        json={"pregunta_filtro_id": pregunta["id"]},
        headers=reclutador_headers,
    )

    vacante = crear_vacante(cargo["id"])
    postulante = _postular(client, vacante, unique_suffix, f"19{unique_suffix[:9]}")
    postulacion_id = _postulacion_de(client, reclutador_headers, vacante, postulante["id"])

    respuesta = client.get(f"/api/v1/postulaciones/{postulacion_id}/detalle", headers=reclutador_headers)
    assert respuesta.status_code == 200
    body = respuesta.json()
    assert body["postulante"]["genero"] == "Femenino"
    assert body["postulante"]["cedula"] == postulante["cedula"]
    assert any(p["id"] == pregunta["id"] for p in body["preguntas_filtro"])


def test_detalle_de_postulacion_requiere_existir(client, reclutador_headers):
    respuesta = client.get(
        "/api/v1/postulaciones/00000000-0000-0000-0000-000000000000/detalle", headers=reclutador_headers
    )
    assert respuesta.status_code == 404
