"""Eliminar vacantes y convocatorias de verdad (no desactivar/archivar).

Solo se permite cuando no hay nada que perder: ninguna convocatoria abierta (el
enlace podría estar repartido) y ningún postulante (borrar sus datos no está
implementado todavía, ver CLAUDE.md). Fuera de eso, lo normal sigue siendo
desactivar/archivar (`toggle-activa`), que no se toca aquí.
"""

from datetime import datetime, timedelta, timezone


def _en_dias(n: int) -> str:
    return (datetime.now(timezone.utc) + timedelta(days=n)).isoformat()


def _postular(client, slug: str, cedula: str):
    return client.post(
        f"/api/v1/public/vacantes/{slug}/postular",
        json={
            "nombres": "Ana",
            "apellidos": "Prueba",
            "cedula": cedula,
            "email": f"{cedula}@example.com",
            "acepta_privacidad": True,
        },
    )


# --------------------------------------------------------------- Vacantes


def test_eliminar_vacante_en_borrador_la_quita_de_la_lista(
    client, reclutador_headers, unique_suffix, crear_cargo, crear_vacante
):
    vacante = crear_vacante(crear_cargo(unique_suffix)["id"], sin_activar=True)

    respuesta = client.delete(f"/api/v1/vacantes/{vacante['id']}", headers=reclutador_headers)
    assert respuesta.status_code == 204

    listado = client.get("/api/v1/vacantes", headers=reclutador_headers)
    assert all(v["id"] != vacante["id"] for v in listado.json())


def test_eliminar_vacante_con_convocatoria_abierta_falla(
    client, reclutador_headers, unique_suffix, crear_cargo, crear_vacante
):
    vacante = crear_vacante(crear_cargo(unique_suffix)["id"], estado="abierta")

    respuesta = client.delete(f"/api/v1/vacantes/{vacante['id']}", headers=reclutador_headers)
    assert respuesta.status_code == 400
    assert "abierta" in respuesta.json()["detail"]


def test_eliminar_vacante_con_postulantes_falla_aunque_este_cerrada(
    client, reclutador_headers, unique_suffix, crear_cargo, crear_vacante
):
    vacante = crear_vacante(crear_cargo(unique_suffix)["id"], estado="abierta")
    assert _postular(client, vacante["slug"], f"elimvac{unique_suffix}").status_code == 201

    cerrar = client.patch(
        f"/api/v1/convocatorias/{vacante['convocatoria_id']}/estado",
        json={"estado": "cerrada"},
        headers=reclutador_headers,
    )
    assert cerrar.status_code == 200

    respuesta = client.delete(f"/api/v1/vacantes/{vacante['id']}", headers=reclutador_headers)
    assert respuesta.status_code == 400
    assert "postulantes" in respuesta.json()["detail"]


def test_eliminar_vacante_cerrada_sin_postulantes_funciona(
    client, reclutador_headers, unique_suffix, crear_cargo, crear_vacante
):
    vacante = crear_vacante(crear_cargo(unique_suffix)["id"], estado="cerrada")

    respuesta = client.delete(f"/api/v1/vacantes/{vacante['id']}", headers=reclutador_headers)
    assert respuesta.status_code == 204


def test_eliminar_vacante_inexistente_da_404(client, reclutador_headers):
    respuesta = client.delete(
        "/api/v1/vacantes/00000000-0000-0000-0000-000000000000", headers=reclutador_headers
    )
    assert respuesta.status_code == 404


# ----------------------------------------------------------- Convocatorias


def test_eliminar_convocatoria_abierta_falla(client, reclutador_headers, unique_suffix, crear_cargo, crear_vacante):
    vacante = crear_vacante(crear_cargo(unique_suffix)["id"], estado="abierta")

    respuesta = client.delete(f"/api/v1/convocatorias/{vacante['convocatoria_id']}", headers=reclutador_headers)
    assert respuesta.status_code == 400
    assert "abierta" in respuesta.json()["detail"]


def test_eliminar_convocatoria_con_postulantes_falla(
    client, reclutador_headers, unique_suffix, crear_cargo, crear_vacante
):
    vacante = crear_vacante(crear_cargo(unique_suffix)["id"], estado="abierta")
    assert _postular(client, vacante["slug"], f"elimconv{unique_suffix}").status_code == 201

    cerrar = client.patch(
        f"/api/v1/convocatorias/{vacante['convocatoria_id']}/estado",
        json={"estado": "cerrada"},
        headers=reclutador_headers,
    )
    assert cerrar.status_code == 200

    respuesta = client.delete(f"/api/v1/convocatorias/{vacante['convocatoria_id']}", headers=reclutador_headers)
    assert respuesta.status_code == 400
    assert "postulantes" in respuesta.json()["detail"]


def test_eliminar_convocatoria_cerrada_sin_postulantes_funciona(
    client, reclutador_headers, unique_suffix, crear_cargo, crear_vacante
):
    vacante = crear_vacante(crear_cargo(unique_suffix)["id"], estado="cerrada")

    respuesta = client.delete(f"/api/v1/convocatorias/{vacante['convocatoria_id']}", headers=reclutador_headers)
    assert respuesta.status_code == 204

    # La vacante sigue existiendo: solo se borró la ronda.
    listado = client.get("/api/v1/vacantes", headers=reclutador_headers)
    coincidencia = next(v for v in listado.json() if v["id"] == vacante["id"])
    assert all(c["id"] != vacante["convocatoria_id"] for c in coincidencia["convocatorias"])


def test_eliminar_la_unica_convocatoria_vuelve_la_vacante_a_borrador(
    client, reclutador_headers, unique_suffix, crear_cargo, crear_vacante
):
    """Sin esto, una vacante activa/inactiva se quedaría sin `convocatoria_actual`:
    un estado que el resto de la aplicación (y el frontend) no espera nunca."""
    vacante = crear_vacante(crear_cargo(unique_suffix)["id"], estado="cerrada")

    respuesta = client.delete(f"/api/v1/convocatorias/{vacante['convocatoria_id']}", headers=reclutador_headers)
    assert respuesta.status_code == 204

    listado = client.get("/api/v1/vacantes", headers=reclutador_headers)
    coincidencia = next(v for v in listado.json() if v["id"] == vacante["id"])
    assert coincidencia["estado"] == "borrador"
    assert coincidencia["convocatorias"] == []
    assert coincidencia["convocatoria_actual"] is None


def test_eliminar_una_convocatoria_que_no_es_la_unica_no_toca_el_estado(
    client, reclutador_headers, unique_suffix, crear_cargo, crear_vacante
):
    vacante = crear_vacante(crear_cargo(unique_suffix)["id"], estado="abierta")
    primera_convocatoria_id = vacante["convocatoria_id"]

    segunda = client.post(
        f"/api/v1/vacantes/{vacante['id']}/convocatorias",
        json={"fecha_limite": _en_dias(30), "estado": "abierta"},
        headers=reclutador_headers,
    )
    assert segunda.status_code == 201, segunda.text

    # La primera se cerró sola al abrir la segunda (ver test_convocatorias.py); con
    # eso, y sin postulantes, ya se puede borrar.
    respuesta = client.delete(f"/api/v1/convocatorias/{primera_convocatoria_id}", headers=reclutador_headers)
    assert respuesta.status_code == 204

    listado = client.get("/api/v1/vacantes", headers=reclutador_headers)
    coincidencia = next(v for v in listado.json() if v["id"] == vacante["id"])
    assert coincidencia["estado"] == "activa"
    assert len(coincidencia["convocatorias"]) == 1


def test_eliminar_sin_autenticacion_falla(client, reclutador_headers, unique_suffix, crear_cargo, crear_vacante):
    vacante = crear_vacante(crear_cargo(unique_suffix)["id"], sin_activar=True)

    assert client.delete(f"/api/v1/vacantes/{vacante['id']}").status_code == 401
