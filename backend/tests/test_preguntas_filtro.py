"""Catálogo compartido de preguntas filtro: se escriben una vez y se atan a los cargos
que las usan (igual que `competencias`), en vez de que cada cargo tenga su copia."""


def _crear(client, headers, pregunta, **extra):
    payload = {"pregunta": pregunta, "tipo_respuesta": "texto", "categoria": "Aptitud", **extra}
    return client.post("/api/v1/preguntas-filtro", json=payload, headers=headers)


def test_crear_y_buscar(client, reclutador_headers, unique_suffix):
    pregunta = f"¿Tienes licencia tipo B? {unique_suffix}"
    creada = _crear(client, reclutador_headers, pregunta)
    assert creada.status_code == 201, creada.text
    assert creada.json()["usos"] == 0

    encontrada = client.get("/api/v1/preguntas-filtro", params={"q": "licencia tipo b"}, headers=reclutador_headers)
    assert encontrada.status_code == 200
    assert any(p["pregunta"] == pregunta for p in encontrada.json())


def test_la_misma_escrita_distinto_no_se_duplica(client, reclutador_headers, unique_suffix):
    original = _crear(client, reclutador_headers, f"¿Disponibilidad Inmediata? {unique_suffix}")
    assert original.status_code == 201

    repetida = _crear(client, reclutador_headers, f"¿disponibilidad inmediata? {unique_suffix}")
    assert repetida.status_code == 201
    assert repetida.json()["id"] == original.json()["id"]


def test_la_busqueda_sugiere_las_parecidas(client, reclutador_headers, unique_suffix):
    _crear(client, reclutador_headers, f"¿Cuántos años de experiencia tienes? {unique_suffix}")

    respuesta = client.get(
        "/api/v1/preguntas-filtro",
        params={"q": f"cuantos años de experiencia tiene {unique_suffix}"},
        headers=reclutador_headers,
    )
    assert respuesta.status_code == 200
    resultados = respuesta.json()
    assert len(resultados) >= 1
    assert resultados[0]["similitud"] > 0.5


def test_atar_al_cargo_no_duplica_si_se_repite(client, reclutador_headers, unique_suffix, crear_cargo):
    cargo = crear_cargo(unique_suffix)
    pregunta = _crear(client, reclutador_headers, f"¿Disponibilidad para viajar? {unique_suffix}").json()

    primera = client.post(
        f"/api/v1/cargos/{cargo['id']}/preguntas-filtro",
        json={"pregunta_filtro_id": pregunta["id"]},
        headers=reclutador_headers,
    )
    assert primera.status_code == 201

    repetida = client.post(
        f"/api/v1/cargos/{cargo['id']}/preguntas-filtro",
        json={"pregunta_filtro_id": pregunta["id"]},
        headers=reclutador_headers,
    )
    assert repetida.status_code == 201

    listado = client.get(f"/api/v1/cargos/{cargo['id']}/preguntas-filtro").json()
    assert len(listado) == 1


def test_se_reutiliza_entre_dos_cargos(client, reclutador_headers, unique_suffix, crear_cargo):
    """El punto de todo esto: la misma pregunta, usada por dos cargos distintos."""
    cargo_a = crear_cargo(unique_suffix)
    cargo_b = crear_cargo(f"{unique_suffix}b")
    pregunta = _crear(client, reclutador_headers, f"¿Nivel de inglés? {unique_suffix}").json()

    for cargo in (cargo_a, cargo_b):
        respuesta = client.post(
            f"/api/v1/cargos/{cargo['id']}/preguntas-filtro",
            json={"pregunta_filtro_id": pregunta["id"]},
            headers=reclutador_headers,
        )
        assert respuesta.status_code == 201

    buscada = client.get(
        "/api/v1/preguntas-filtro", params={"q": f"nivel de ingles {unique_suffix}"}, headers=reclutador_headers
    ).json()
    assert buscada[0]["usos"] == 2


def test_quitar_del_cargo_no_borra_del_catalogo(client, reclutador_headers, unique_suffix, crear_cargo):
    cargo = crear_cargo(unique_suffix)
    pregunta = _crear(client, reclutador_headers, f"¿Turno nocturno? {unique_suffix}").json()
    client.post(
        f"/api/v1/cargos/{cargo['id']}/preguntas-filtro",
        json={"pregunta_filtro_id": pregunta["id"]},
        headers=reclutador_headers,
    )

    quitar = client.delete(
        f"/api/v1/cargos/{cargo['id']}/preguntas-filtro/{pregunta['id']}", headers=reclutador_headers
    )
    assert quitar.status_code == 204
    assert client.get(f"/api/v1/cargos/{cargo['id']}/preguntas-filtro").json() == []

    sigue_en_catalogo = client.get(
        "/api/v1/preguntas-filtro", params={"q": f"turno nocturno {unique_suffix}"}, headers=reclutador_headers
    ).json()
    assert len(sigue_en_catalogo) == 1


def test_no_se_puede_eliminar_del_catalogo_si_esta_en_uso(client, reclutador_headers, unique_suffix, crear_cargo):
    pregunta = _crear(client, reclutador_headers, f"¿Transporte propio? {unique_suffix}").json()
    cargo = crear_cargo(unique_suffix)
    client.post(
        f"/api/v1/cargos/{cargo['id']}/preguntas-filtro",
        json={"pregunta_filtro_id": pregunta["id"]},
        headers=reclutador_headers,
    )

    respuesta = client.delete(f"/api/v1/preguntas-filtro/{pregunta['id']}", headers=reclutador_headers)
    assert respuesta.status_code == 409


def test_atar_una_pregunta_inexistente_falla(client, reclutador_headers, unique_suffix, crear_cargo):
    cargo = crear_cargo(unique_suffix)
    respuesta = client.post(
        f"/api/v1/cargos/{cargo['id']}/preguntas-filtro",
        json={"pregunta_filtro_id": 999999},
        headers=reclutador_headers,
    )
    assert respuesta.status_code == 400


def test_requiere_autenticacion(client):
    assert client.get("/api/v1/preguntas-filtro").status_code == 401


# --------------------------------------------------------------- Categoría


def test_categoria_es_obligatoria_al_crear(client, reclutador_headers, unique_suffix):
    respuesta = client.post(
        "/api/v1/preguntas-filtro",
        json={"pregunta": f"¿Sin categoría? {unique_suffix}", "tipo_respuesta": "texto"},
        headers=reclutador_headers,
    )
    assert respuesta.status_code == 422


def test_categoria_vacia_tambien_falla(client, reclutador_headers, unique_suffix):
    respuesta = client.post(
        "/api/v1/preguntas-filtro",
        json={"pregunta": f"¿Categoría en blanco? {unique_suffix}", "tipo_respuesta": "texto", "categoria": "   "},
        headers=reclutador_headers,
    )
    assert respuesta.status_code == 422


def test_listar_categorias_devuelve_las_que_ya_se_usan(client, reclutador_headers, unique_suffix):
    _crear(client, reclutador_headers, f"¿Una pregunta más? {unique_suffix}", categoria=f"CategoriaXYZ{unique_suffix}")

    respuesta = client.get("/api/v1/preguntas-filtro/categorias", headers=reclutador_headers)
    assert respuesta.status_code == 200
    assert f"CategoriaXYZ{unique_suffix}" in respuesta.json()


# ----------------------------------------------------------------- Editar


def test_editar_actualiza_el_catalogo(client, reclutador_headers, unique_suffix):
    pregunta = _crear(client, reclutador_headers, f"¿Carro propio? {unique_suffix}").json()

    respuesta = client.put(
        f"/api/v1/preguntas-filtro/{pregunta['id']}",
        json={
            "pregunta": f"¿Tiene vehículo propio? {unique_suffix}",
            "tipo_respuesta": "booleano",
            "categoria": "Aptitud",
            "es_eliminatoria": True,
            "respuesta_correcta": "Sí",
        },
        headers=reclutador_headers,
    )

    assert respuesta.status_code == 200, respuesta.text
    datos = respuesta.json()
    assert datos["pregunta"] == f"¿Tiene vehículo propio? {unique_suffix}"
    assert datos["tipo_respuesta"] == "booleano"
    assert datos["es_eliminatoria"] is True


def test_editar_a_un_texto_que_ya_existe_falla(client, reclutador_headers, unique_suffix):
    uno = _crear(client, reclutador_headers, f"¿Tiene carro? {unique_suffix}").json()
    dos = _crear(client, reclutador_headers, f"¿Tiene moto? {unique_suffix}").json()

    respuesta = client.put(
        f"/api/v1/preguntas-filtro/{dos['id']}",
        json={"pregunta": f"¿Tiene carro? {unique_suffix}", "tipo_respuesta": "booleano", "categoria": "Aptitud"},
        headers=reclutador_headers,
    )

    assert respuesta.status_code == 409
    assert uno["id"] != dos["id"]


def test_editar_una_pregunta_en_uso_se_ve_al_toque_en_el_enlace_publico(
    client, reclutador_headers, unique_suffix, crear_cargo, crear_vacante
):
    """El enlace de postular no guarda copia de las preguntas: las lee en vivo del
    cargo. Editar el catálogo basta, sin tener que volver a convocar."""
    pregunta = _crear(client, reclutador_headers, f"¿Turno rotativo? {unique_suffix}").json()
    cargo = crear_cargo(unique_suffix)
    client.post(
        f"/api/v1/cargos/{cargo['id']}/preguntas-filtro",
        json={"pregunta_filtro_id": pregunta["id"]},
        headers=reclutador_headers,
    )
    vacante = crear_vacante(cargo["id"], estado="abierta")

    antes = client.get(f"/api/v1/public/vacantes/{vacante['slug']}")
    assert any(p["pregunta"] == pregunta["pregunta"] for p in antes.json()["preguntas_filtro"])

    nuevo_texto = f"¿Puede trabajar en turnos rotativos? {unique_suffix}"
    editar = client.put(
        f"/api/v1/preguntas-filtro/{pregunta['id']}",
        json={"pregunta": nuevo_texto, "tipo_respuesta": "booleano", "categoria": "Aptitud"},
        headers=reclutador_headers,
    )
    assert editar.status_code == 200, editar.text

    despues = client.get(f"/api/v1/public/vacantes/{vacante['slug']}")
    textos = [p["pregunta"] for p in despues.json()["preguntas_filtro"]]
    assert nuevo_texto in textos
    assert pregunta["pregunta"] not in textos


def test_editar_una_pregunta_inexistente_da_404(client, reclutador_headers):
    respuesta = client.put(
        "/api/v1/preguntas-filtro/999999",
        json={"pregunta": "¿Algo?", "tipo_respuesta": "texto", "categoria": "Aptitud"},
        headers=reclutador_headers,
    )
    assert respuesta.status_code == 404
