from tests.test_pipeline import _crear_postulacion


def _llevar_a_evaluaciones(client, postulacion_id, reclutador_headers):
    client.post(f"/api/v1/postulaciones/{postulacion_id}/autorizar", headers=reclutador_headers)
    for estado in ("en_revision", "preseleccionado", "evaluaciones"):
        client.patch(
            f"/api/v1/postulaciones/{postulacion_id}/pipeline-status",
            json={"estado_pipeline": estado},
            headers=reclutador_headers,
        )


def test_entrar_a_evaluaciones_crea_verificaciones_pendientes(
    client, reclutador_headers, unique_suffix, crear_cargo, crear_vacante
):
    postulacion_id = _crear_postulacion(client, reclutador_headers, unique_suffix, crear_cargo, crear_vacante)
    _llevar_a_evaluaciones(client, postulacion_id, reclutador_headers)

    response = client.get(f"/api/v1/postulaciones/{postulacion_id}/verificaciones", headers=reclutador_headers)
    assert response.status_code == 200
    tipos = {v["tipo"] for v in response.json()}
    assert tipos == {"antecedentes_penales", "titulo_academico"}
    assert all(v["estado"] == "pendiente" for v in response.json())


def test_no_se_duplican_al_reentrar_a_evaluaciones(
    client, reclutador_headers, unique_suffix, crear_cargo, crear_vacante
):
    postulacion_id = _crear_postulacion(client, reclutador_headers, unique_suffix, crear_cargo, crear_vacante)
    _llevar_a_evaluaciones(client, postulacion_id, reclutador_headers)
    client.patch(
        f"/api/v1/postulaciones/{postulacion_id}/pipeline-status",
        json={"estado_pipeline": "entrevista"},
        headers=reclutador_headers,
    )

    response = client.get(f"/api/v1/postulaciones/{postulacion_id}/verificaciones", headers=reclutador_headers)
    assert len(response.json()) == 2


def test_otras_etapas_no_crean_verificaciones(client, reclutador_headers, unique_suffix, crear_cargo, crear_vacante):
    postulacion_id = _crear_postulacion(client, reclutador_headers, unique_suffix, crear_cargo, crear_vacante)
    client.post(f"/api/v1/postulaciones/{postulacion_id}/autorizar", headers=reclutador_headers)
    client.patch(
        f"/api/v1/postulaciones/{postulacion_id}/pipeline-status",
        json={"estado_pipeline": "en_revision"},
        headers=reclutador_headers,
    )

    response = client.get(f"/api/v1/postulaciones/{postulacion_id}/verificaciones", headers=reclutador_headers)
    assert response.json() == []


def test_confirmar_verificacion_la_marca_completada(
    client, reclutador_headers, unique_suffix, crear_cargo, crear_vacante
):
    postulacion_id = _crear_postulacion(client, reclutador_headers, unique_suffix, crear_cargo, crear_vacante)
    _llevar_a_evaluaciones(client, postulacion_id, reclutador_headers)
    verificacion_id = client.get(
        f"/api/v1/postulaciones/{postulacion_id}/verificaciones", headers=reclutador_headers
    ).json()[0]["id"]

    response = client.patch(
        f"/api/v1/postulaciones/{postulacion_id}/verificaciones/{verificacion_id}",
        json={"tiene_hallazgo": False, "detalle": "Sin antecedentes registrados"},
        headers=reclutador_headers,
    )
    assert response.status_code == 200
    body = response.json()
    assert body["estado"] == "completada"
    assert body["tiene_hallazgo"] is False
    assert body["verificado_por"] is not None
    assert body["verificado_en"] is not None


def test_confirmar_verificacion_requiere_existir(client, reclutador_headers, unique_suffix, crear_cargo, crear_vacante):
    postulacion_id = _crear_postulacion(client, reclutador_headers, unique_suffix, crear_cargo, crear_vacante)
    response = client.patch(
        f"/api/v1/postulaciones/{postulacion_id}/verificaciones/00000000-0000-0000-0000-000000000000",
        json={"tiene_hallazgo": True},
        headers=reclutador_headers,
    )
    assert response.status_code == 404


def test_subir_documento_guarda_url_sin_ia_configurada(
    client, reclutador_headers, unique_suffix, crear_cargo, crear_vacante
):
    postulacion_id = _crear_postulacion(client, reclutador_headers, unique_suffix, crear_cargo, crear_vacante)
    _llevar_a_evaluaciones(client, postulacion_id, reclutador_headers)
    verificacion_id = client.get(
        f"/api/v1/postulaciones/{postulacion_id}/verificaciones", headers=reclutador_headers
    ).json()[0]["id"]

    pdf_minimo = b"%PDF-1.4\n%%EOF"
    response = client.post(
        f"/api/v1/postulaciones/{postulacion_id}/verificaciones/{verificacion_id}/documento",
        files={"file": ("certificado.pdf", pdf_minimo, "application/pdf")},
        headers=reclutador_headers,
    )
    assert response.status_code == 200
    body = response.json()
    assert body["documento_url"] is not None
    assert body["estado"] == "pendiente"
    assert body["datos_extraidos"] is None


def test_entrevistador_no_puede_confirmar_verificacion(
    client, reclutador_headers, entrevistador_headers, unique_suffix, crear_cargo, crear_vacante
):
    postulacion_id = _crear_postulacion(client, reclutador_headers, unique_suffix, crear_cargo, crear_vacante)
    _llevar_a_evaluaciones(client, postulacion_id, reclutador_headers)
    verificacion_id = client.get(
        f"/api/v1/postulaciones/{postulacion_id}/verificaciones", headers=reclutador_headers
    ).json()[0]["id"]

    response = client.patch(
        f"/api/v1/postulaciones/{postulacion_id}/verificaciones/{verificacion_id}",
        json={"tiene_hallazgo": True},
        headers=entrevistador_headers,
    )
    assert response.status_code == 403
