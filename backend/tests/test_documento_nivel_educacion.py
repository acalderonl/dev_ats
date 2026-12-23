"""El switch `requiere_documento` de un nivel de educación exigido por el cargo:
obliga a subir un documento (un solo campo por vacante) al postular.
"""


def _nivel_educacion(client, headers) -> int:
    niveles = client.get("/api/v1/catalogos/niveles-educacion", headers=headers).json()
    assert niveles, "el seed debe dejar sembrado el catálogo 'niveles-educacion'"
    return niveles[0]["id"]


def test_requiere_documento_se_guarda_en_el_cargo(client, reclutador_headers, unique_suffix, crear_cargo):
    nivel_id = _nivel_educacion(client, reclutador_headers)
    cargo = crear_cargo(
        unique_suffix,
        niveles_educacion=[{"nivel_id": nivel_id, "estado": "completa", "requiere_documento": True}],
    )
    assert cargo["niveles_educacion"][0]["requiere_documento"] is True


def test_requiere_documento_por_defecto_es_falso(client, reclutador_headers, unique_suffix, crear_cargo):
    nivel_id = _nivel_educacion(client, reclutador_headers)
    cargo = crear_cargo(unique_suffix, niveles_educacion=[{"nivel_id": nivel_id, "estado": "completa"}])
    assert cargo["niveles_educacion"][0]["requiere_documento"] is False


def test_requiere_documento_se_ve_en_la_vacante_publica(
    client, reclutador_headers, unique_suffix, crear_cargo, crear_vacante
):
    """El panel del candidato y el formulario público leen este campo de dos
    serializaciones distintas (`cargos.py` y `public.py`): esta prueba cubre la
    segunda, que una vez quedó desactualizada y servía siempre `False`."""
    nivel_id = _nivel_educacion(client, reclutador_headers)
    cargo = crear_cargo(
        unique_suffix,
        niveles_educacion=[{"nivel_id": nivel_id, "estado": "completa", "requiere_documento": True}],
    )
    vacante = crear_vacante(cargo["id"])

    respuesta = client.get(f"/api/v1/public/vacantes/{vacante['slug']}")
    assert respuesta.status_code == 200
    assert respuesta.json()["niveles_educacion"][0]["requiere_documento"] is True


def _postular(client, slug, **extra):
    return client.post(
        f"/api/v1/public/vacantes/{slug}/postular",
        json={
            "nombres": "Ana",
            "apellidos": "Gómez",
            "cedula": extra.pop("cedula"),
            "email": "ana.gomez@example.com",
            "acepta_privacidad": True,
            **extra,
        },
    )


def test_postular_sin_documento_cuando_se_exige_da_422(
    client, reclutador_headers, unique_suffix, crear_cargo, crear_vacante
):
    nivel_id = _nivel_educacion(client, reclutador_headers)
    cargo = crear_cargo(
        unique_suffix,
        niveles_educacion=[{"nivel_id": nivel_id, "estado": "completa", "requiere_documento": True}],
    )
    vacante = crear_vacante(cargo["id"])

    respuesta = _postular(client, vacante["slug"], cedula=f"19{unique_suffix[:8]}")
    assert respuesta.status_code == 422


def test_postular_con_documento_cuando_se_exige_pasa(
    client, reclutador_headers, unique_suffix, crear_cargo, crear_vacante
):
    nivel_id = _nivel_educacion(client, reclutador_headers)
    cargo = crear_cargo(
        unique_suffix,
        niveles_educacion=[{"nivel_id": nivel_id, "estado": "completa", "requiere_documento": True}],
    )
    vacante = crear_vacante(cargo["id"])

    respuesta = _postular(
        client,
        vacante["slug"],
        cedula=f"19{unique_suffix[:8]}",
        documento_nivel_educacion_url="/api/v1/archivos/postulantes/falso.pdf",
    )
    assert respuesta.status_code == 201, respuesta.text

    postulaciones = client.get(
        "/api/v1/postulaciones", params={"vacante_id": vacante["id"]}, headers=reclutador_headers
    ).json()
    assert postulaciones[0]["documento_nivel_educacion_url"] == "/api/v1/archivos/postulantes/falso.pdf"


def test_postular_sin_documento_cuando_no_se_exige_pasa(
    client, reclutador_headers, unique_suffix, crear_cargo, crear_vacante
):
    nivel_id = _nivel_educacion(client, reclutador_headers)
    cargo = crear_cargo(unique_suffix, niveles_educacion=[{"nivel_id": nivel_id, "estado": "completa"}])
    vacante = crear_vacante(cargo["id"])

    respuesta = _postular(client, vacante["slug"], cedula=f"19{unique_suffix[:8]}")
    assert respuesta.status_code == 201, respuesta.text
