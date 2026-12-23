"""Dos funcionalidades del requerimiento de 2026-12-22:

- Descartar/rescatar a mano desde "sugeridos" (`POST`/`DELETE`
  `/postulaciones/{id}/descartar-manual`), aparte de `descartado_automatico`.
- Borrar a un postulante por completo (`DELETE /postulaciones/{id}`), que debe
  dejar la cédula libre para volver a postularse.
"""


def _crear_postulacion(client, reclutador_headers, unique_suffix, crear_cargo, crear_vacante, cedula=None):
    cargo = crear_cargo(unique_suffix)
    vacante = crear_vacante(cargo["id"])
    cedula = cedula or f"19{unique_suffix[:8]}"
    postulante = client.post(
        f"/api/v1/public/vacantes/{vacante['slug']}/postular",
        json={
            "nombres": "Carla",
            "apellidos": "Ruiz",
            "cedula": cedula,
            "email": "carla.ruiz@example.com",
            "acepta_privacidad": True,
        },
    ).json()
    postulaciones = client.get(
        "/api/v1/postulaciones", params={"vacante_id": vacante["id"]}, headers=reclutador_headers
    ).json()
    postulacion = next(p for p in postulaciones if p["postulante_id"] == postulante["id"])
    return postulacion["id"], vacante, cedula


def test_descartar_manual_y_deshacer(client, reclutador_headers, unique_suffix, crear_cargo, crear_vacante):
    postulacion_id, _, _ = _crear_postulacion(client, reclutador_headers, unique_suffix, crear_cargo, crear_vacante)

    respuesta = client.post(f"/api/v1/postulaciones/{postulacion_id}/descartar-manual", headers=reclutador_headers)
    assert respuesta.status_code == 200, respuesta.text
    assert respuesta.json()["descartado_manual"] is True

    repetir = client.post(f"/api/v1/postulaciones/{postulacion_id}/descartar-manual", headers=reclutador_headers)
    assert repetir.status_code == 409

    deshacer = client.delete(f"/api/v1/postulaciones/{postulacion_id}/descartar-manual", headers=reclutador_headers)
    assert deshacer.status_code == 200, deshacer.text
    assert deshacer.json()["descartado_manual"] is False

    repetir_deshacer = client.delete(
        f"/api/v1/postulaciones/{postulacion_id}/descartar-manual", headers=reclutador_headers
    )
    assert repetir_deshacer.status_code == 409


def test_entrevistador_no_puede_descartar_manual(
    client, reclutador_headers, entrevistador_headers, unique_suffix, crear_cargo, crear_vacante
):
    postulacion_id, _, _ = _crear_postulacion(client, reclutador_headers, unique_suffix, crear_cargo, crear_vacante)

    respuesta = client.post(f"/api/v1/postulaciones/{postulacion_id}/descartar-manual", headers=entrevistador_headers)
    assert respuesta.status_code == 403


def test_borrar_postulante_libera_la_cedula(client, reclutador_headers, unique_suffix, crear_cargo, crear_vacante):
    postulacion_id, vacante, cedula = _crear_postulacion(
        client, reclutador_headers, unique_suffix, crear_cargo, crear_vacante
    )

    respuesta = client.delete(f"/api/v1/postulaciones/{postulacion_id}", headers=reclutador_headers)
    assert respuesta.status_code == 204, respuesta.text

    detalle = client.get(f"/api/v1/postulaciones/{postulacion_id}/detalle", headers=reclutador_headers)
    assert detalle.status_code == 404

    de_nuevo = client.post(
        f"/api/v1/public/vacantes/{vacante['slug']}/postular",
        json={
            "nombres": "Carla",
            "apellidos": "Ruiz",
            "cedula": cedula,
            "email": "carla.ruiz@example.com",
            "acepta_privacidad": True,
        },
    )
    assert de_nuevo.status_code == 201, de_nuevo.text
