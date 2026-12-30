from tests.test_pipeline import _crear_postulacion, datos_de_entrevista, preseleccionar_con_test, subir_antecedentes


def _llevar_a_evaluaciones(client, postulacion_id, reclutador_headers, observacion=""):
    subir_antecedentes(client, reclutador_headers, postulacion_id, observacion)
    client.post(f"/api/v1/postulaciones/{postulacion_id}/autorizar", headers=reclutador_headers)
    for estado in ("en_revision", "preseleccionado", "evaluaciones"):
        client.patch(
            f"/api/v1/postulaciones/{postulacion_id}/pipeline-status",
            json={"estado_pipeline": estado},
            headers=reclutador_headers,
        )


def _verificacion_de_titulo(client, postulacion_id, headers) -> str:
    filas = client.get(f"/api/v1/postulaciones/{postulacion_id}/verificaciones", headers=headers).json()
    return next(f["id"] for f in filas if f["tipo"] == "titulo_academico")


def test_entrar_a_evaluaciones_crea_verificaciones_pendientes(
    client, reclutador_headers, unique_suffix, crear_cargo, crear_vacante
):
    postulacion_id = _crear_postulacion(client, reclutador_headers, unique_suffix, crear_cargo, crear_vacante)
    _llevar_a_evaluaciones(client, postulacion_id, reclutador_headers)

    response = client.get(f"/api/v1/postulaciones/{postulacion_id}/verificaciones", headers=reclutador_headers)
    assert response.status_code == 200
    # Los antecedentes ya llegan resueltos: sin ellos no se pasa de preselección.
    assert {v["tipo"]: v["estado"] for v in response.json()} == {
        "antecedentes_penales": "completada",
        "titulo_academico": "pendiente",
    }


def test_no_se_duplican_al_reentrar_a_evaluaciones(
    client, reclutador_headers, unique_suffix, crear_cargo, crear_vacante
):
    postulacion_id = _crear_postulacion(client, reclutador_headers, unique_suffix, crear_cargo, crear_vacante)
    _llevar_a_evaluaciones(client, postulacion_id, reclutador_headers)
    client.patch(
        f"/api/v1/postulaciones/{postulacion_id}/pipeline-status",
        json={"estado_pipeline": "entrevista", "entrevista": datos_de_entrevista(client, reclutador_headers)},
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
    verificacion_id = _verificacion_de_titulo(client, postulacion_id, reclutador_headers)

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
    verificacion_id = _verificacion_de_titulo(client, postulacion_id, reclutador_headers)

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
    verificacion_id = _verificacion_de_titulo(client, postulacion_id, reclutador_headers)

    response = client.patch(
        f"/api/v1/postulaciones/{postulacion_id}/verificaciones/{verificacion_id}",
        json={"tiene_hallazgo": True},
        headers=entrevistador_headers,
    )
    assert response.status_code == 403


def test_entrar_a_entrevista_ya_crea_las_pendientes(
    client, reclutador_headers, unique_suffix, crear_cargo, crear_vacante
):
    """La entrevista va antes que las evaluaciones: no hay que esperar a la segunda."""
    postulacion_id = _crear_postulacion(client, reclutador_headers, unique_suffix, crear_cargo, crear_vacante)
    preseleccionar_con_test(client, reclutador_headers, postulacion_id)
    client.patch(
        f"/api/v1/postulaciones/{postulacion_id}/pipeline-status",
        json={"estado_pipeline": "entrevista", "entrevista": datos_de_entrevista(client, reclutador_headers)},
        headers=reclutador_headers,
    )

    assert _verificacion_de_titulo(client, postulacion_id, reclutador_headers)
