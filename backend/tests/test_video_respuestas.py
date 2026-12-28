"""El paso 4 del formulario (videorespuesta), solo en vacantes internas.

No descarta ni puntúa: un candidato que omite las dos preguntas se postula igual."""

import io


def _postular(client, slug, **campos):
    cuerpo = {
        "nombres": "Daniel",
        "apellidos": "Jiménez",
        "cedula": campos.pop("cedula", "0931761704"),
        "email": "daniel@example.com",
        "acepta_privacidad": True,
        **campos,
    }
    return client.post(f"/api/v1/public/vacantes/{slug}/postular", json=cuerpo)


def _vacante_interna(crear_cargo, crear_vacante, sufijo):
    return crear_vacante(
        crear_cargo(sufijo)["id"],
        estado="abierta",
        visible_publica=False,
        visible_interna=True,
        destinatarios_internos=[],
    )


def test_el_detalle_publico_marca_si_es_interna(client, unique_suffix, crear_cargo, crear_vacante):
    interna = _vacante_interna(crear_cargo, crear_vacante, unique_suffix)
    publica = crear_vacante(crear_cargo(f"{unique_suffix}b")["id"], estado="abierta")

    assert client.get(f"/api/v1/public/vacantes/{interna['slug']}").json()["visible_interna"] is True
    assert client.get(f"/api/v1/public/vacantes/{publica['slug']}").json()["visible_interna"] is False


def test_vacante_mixta_solo_entrega_preguntas_video_con_canal_interno(
    client, unique_suffix, crear_cargo, crear_vacante
):
    """Pública + interna comparten el mismo slug: sin `?canal=interno` (el enlace de
    la landing pública), lo exclusivo de interno ni siquiera viaja en la respuesta."""
    vacante = crear_vacante(
        crear_cargo(unique_suffix)["id"],
        estado="abierta",
        visible_publica=True,
        visible_interna=True,
        preguntas_video=["¿Por qué este puesto?"],
    )

    publico = client.get(f"/api/v1/public/vacantes/{vacante['slug']}")
    assert publico.json()["preguntas_video"] == []

    interno = client.get(f"/api/v1/public/vacantes/{vacante['slug']}", params={"canal": "interno"})
    assert interno.json()["preguntas_video"] == ["¿Por qué este puesto?"]


def test_vacante_puramente_interna_no_necesita_el_canal(client, unique_suffix, crear_cargo, crear_vacante):
    """Sin canal público no hay ambigüedad: cualquiera con el enlace ya pasó por la valla."""
    vacante = crear_vacante(
        crear_cargo(unique_suffix)["id"],
        estado="abierta",
        visible_publica=False,
        visible_interna=True,
        destinatarios_internos=[],
        preguntas_video=["¿Por qué este puesto?"],
    )

    respuesta = client.get(f"/api/v1/public/vacantes/{vacante['slug']}")
    assert respuesta.json()["preguntas_video"] == ["¿Por qué este puesto?"]


def test_se_guardan_las_videorespuestas(client, unique_suffix, crear_cargo, crear_vacante):
    vacante = _vacante_interna(crear_cargo, crear_vacante, unique_suffix)

    respuesta = _postular(
        client,
        vacante["slug"],
        cedula=f"20{unique_suffix[:8]}",
        video_respuestas=[
            {"pregunta": "¿Por qué este puesto?", "video_url": "/api/v1/archivos/postulantes/x.webm", "omitida": False},
            {"pregunta": "Cuéntanos un logro", "video_url": None, "omitida": True},
        ],
    )

    assert respuesta.status_code == 201, respuesta.text


def test_omitir_las_dos_preguntas_no_impide_postular(client, unique_suffix, crear_cargo, crear_vacante):
    """Regla 5 y 6: el paso se puede saltar entero sin que afecte la postulación."""
    vacante = _vacante_interna(crear_cargo, crear_vacante, unique_suffix)

    respuesta = _postular(
        client,
        vacante["slug"],
        cedula=f"21{unique_suffix[:8]}",
        video_respuestas=[
            {"pregunta": "¿Por qué este puesto?", "video_url": None, "omitida": True},
            {"pregunta": "Cuéntanos un logro", "video_url": None, "omitida": True},
        ],
    )

    assert respuesta.status_code == 201, respuesta.text


def test_sin_video_respuestas_tambien_se_postula(client, unique_suffix, crear_cargo, crear_vacante):
    """Una vacante pública nunca manda este campo: tiene que seguir funcionando sin él."""
    vacante = crear_vacante(crear_cargo(unique_suffix)["id"], estado="abierta")

    respuesta = _postular(client, vacante["slug"], cedula=f"22{unique_suffix[:8]}")

    assert respuesta.status_code == 201, respuesta.text


def test_el_adjunto_de_video_se_guarda(client):
    """Mismo camino de subida que el CV: la duración la corta el navegador, no el
    servidor, así que aquí solo se prueba que el tipo y el peso se validan."""
    un_webm = b"\x1a\x45\xdf\xa3" + b"\x00" * 64

    respuesta = client.post(
        "/api/v1/public/video-respuesta",
        files={"file": ("respuesta.webm", io.BytesIO(un_webm), "video/webm")},
    )

    assert respuesta.status_code == 200, respuesta.text
    assert respuesta.json()["url"].startswith("/api/v1/archivos/postulantes/")
    assert respuesta.json()["url"].endswith(".webm")


def test_un_archivo_que_no_es_video_se_rechaza(client):
    respuesta = client.post(
        "/api/v1/public/video-respuesta",
        files={"file": ("x.webm", io.BytesIO(b"esto no es un video"), "video/webm")},
    )
    assert respuesta.status_code == 400


def _postulacion_de(client, headers, vacante, postulante_id):
    lista = client.get("/api/v1/postulaciones", params={"vacante_id": vacante["id"]}, headers=headers).json()
    return next(p for p in lista if p["postulante_id"] == postulante_id)


def test_en_una_mixta_solo_es_interna_quien_llega_por_el_portal_interno(
    client, reclutador_headers, unique_suffix, crear_cargo, crear_vacante
):
    vacante = crear_vacante(
        crear_cargo(unique_suffix)["id"], estado="abierta", visible_publica=True, visible_interna=True
    )
    videos = [{"pregunta": "¿Por qué?", "video_url": "/api/v1/archivos/postulantes/x.webm", "omitida": False}]
    interno = _postular(
        client, vacante["slug"], cedula=f"23{unique_suffix[:8]}", canal="interno", video_respuestas=videos
    ).json()
    externo = _postular(client, vacante["slug"], cedula=f"24{unique_suffix[:8]}").json()

    del_interno = _postulacion_de(client, reclutador_headers, vacante, interno["id"])
    assert del_interno["es_interna"] is True
    detalle = client.get(f"/api/v1/postulaciones/{del_interno['id']}/detalle", headers=reclutador_headers).json()
    assert detalle["es_interna"] is True
    assert detalle["video_respuestas"] == videos
    assert _postulacion_de(client, reclutador_headers, vacante, externo["id"])["es_interna"] is False


def test_es_interna_segun_la_visibilidad_de_la_vacante(
    client, reclutador_headers, unique_suffix, crear_cargo, crear_vacante
):
    """Puramente interna: siempre. Puramente pública: nunca, aunque se mande el canal."""
    interna = _vacante_interna(crear_cargo, crear_vacante, unique_suffix)
    publica = crear_vacante(crear_cargo(f"{unique_suffix}b")["id"], estado="abierta")
    a = _postular(client, interna["slug"], cedula=f"25{unique_suffix[:8]}").json()
    b = _postular(client, publica["slug"], cedula=f"26{unique_suffix[:8]}", canal="interno").json()

    assert _postulacion_de(client, reclutador_headers, interna, a["id"])["es_interna"] is True
    assert _postulacion_de(client, reclutador_headers, publica, b["id"])["es_interna"] is False
