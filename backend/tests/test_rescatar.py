"""Rescatar una postulación: un reclutador decide quedarse con alguien que el
puntaje automático descartó (`POST /postulaciones/{id}/rescatar`). No cambia
`estado_pipeline` ni `descartado_automatico` — solo marca `rescatado`, para que el
tablero la siga distinguiendo del resto."""


def _crear_postulacion_descartada(client, reclutador_headers, unique_suffix, crear_cargo, crear_vacante) -> str:
    cargo = crear_cargo(unique_suffix)
    pregunta = client.post(
        "/api/v1/preguntas-filtro",
        json={
            "pregunta": f"¿Tiene licencia tipo E? {unique_suffix}",
            "tipo_respuesta": "booleano",
            "categoria": "Aptitud",
            "es_eliminatoria": True,
            "respuesta_correcta": "Sí",
        },
        headers=reclutador_headers,
    ).json()
    client.post(
        f"/api/v1/cargos/{cargo['id']}/preguntas-filtro",
        json={"pregunta_filtro_id": pregunta["id"]},
        headers=reclutador_headers,
    )
    vacante = crear_vacante(cargo["id"])

    postulante = client.post(
        f"/api/v1/public/vacantes/{vacante['slug']}/postular",
        json={
            "nombres": "Ana",
            "apellidos": "Gómez",
            "cedula": f"17{unique_suffix[:8]}",
            "email": "ana.gomez@example.com",
            "acepta_privacidad": True,
            "respuestas_filtro": {str(pregunta["id"]): "No"},
        },
    ).json()

    postulaciones = client.get(
        "/api/v1/postulaciones", params={"vacante_id": vacante["id"]}, headers=reclutador_headers
    ).json()
    postulacion = next(p for p in postulaciones if p["postulante_id"] == postulante["id"])
    assert postulacion["descartado_automatico"] is True, "la pregunta eliminatoria debió descartarla"
    assert postulacion["rescatado"] is False
    return postulacion["id"]


def test_rescatar_marca_rescatado_sin_tocar_el_descarte(
    client, reclutador_headers, unique_suffix, crear_cargo, crear_vacante
):
    postulacion_id = _crear_postulacion_descartada(client, reclutador_headers, unique_suffix, crear_cargo, crear_vacante)

    respuesta = client.post(f"/api/v1/postulaciones/{postulacion_id}/rescatar", headers=reclutador_headers)
    assert respuesta.status_code == 200, respuesta.text
    datos = respuesta.json()
    assert datos["rescatado"] is True
    assert datos["descartado_automatico"] is True


def test_rescatar_no_descartada_da_409(client, reclutador_headers, unique_suffix, crear_cargo, crear_vacante):
    cargo = crear_cargo(unique_suffix)
    vacante = crear_vacante(cargo["id"])
    postulante = client.post(
        f"/api/v1/public/vacantes/{vacante['slug']}/postular",
        json={
            "nombres": "Luis",
            "apellidos": "Pérez",
            "cedula": f"16{unique_suffix[:8]}",
            "email": "luis.perez@example.com",
            "acepta_privacidad": True,
        },
    ).json()
    postulaciones = client.get(
        "/api/v1/postulaciones", params={"vacante_id": vacante["id"]}, headers=reclutador_headers
    ).json()
    postulacion = next(p for p in postulaciones if p["postulante_id"] == postulante["id"])
    assert postulacion["descartado_automatico"] is False

    respuesta = client.post(f"/api/v1/postulaciones/{postulacion['id']}/rescatar", headers=reclutador_headers)
    assert respuesta.status_code == 409


def test_entrevistador_no_puede_rescatar(
    client, reclutador_headers, entrevistador_headers, unique_suffix, crear_cargo, crear_vacante
):
    postulacion_id = _crear_postulacion_descartada(client, reclutador_headers, unique_suffix, crear_cargo, crear_vacante)

    respuesta = client.post(f"/api/v1/postulaciones/{postulacion_id}/rescatar", headers=entrevistador_headers)
    assert respuesta.status_code == 403
