def test_crear_vacante_genera_slug_unico(client, unique_suffix, crear_cargo, crear_vacante):
    """Dos vacantes del mismo cargo no pueden compartir URL pública."""
    cargo_id = crear_cargo(unique_suffix)["id"]

    primera = crear_vacante(cargo_id)
    segunda = crear_vacante(cargo_id)

    assert primera["slug"] != segunda["slug"]


def test_el_titulo_se_copia_del_cargo(client, unique_suffix, crear_cargo, crear_vacante):
    """El título ya no se escribe: sale del cargo, y lo que mande el cliente se ignora."""
    cargo = crear_cargo(unique_suffix)

    vacante = crear_vacante(cargo["id"], titulo="Título inventado por el cliente")

    assert vacante["titulo"] == cargo["nombre"]
    assert "inventado" not in vacante["slug"]


def test_vacante_abierta_es_visible_publicamente(client, unique_suffix, crear_cargo, crear_vacante):
    cargo_id = crear_cargo(unique_suffix)["id"]
    vacante = crear_vacante(cargo_id)

    response = client.get(f"/api/v1/public/vacantes/{vacante['slug']}")

    assert response.status_code == 200
    assert response.json()["titulo"] == vacante["titulo"]


def test_el_detalle_publico_trae_el_descriptivo_del_cargo(client, unique_suffix, crear_cargo, crear_vacante):
    """La ficha que ve el candidato antes de postular: misión, actividades y lo exigido
    en experiencia, no solo el título y las condiciones."""
    cargo = crear_cargo(
        unique_suffix,
        mision="Coordinar el proceso de admisión",
        actividades=[{"texto": "Revisar carpetas", "favorita": True}, {"texto": "Agendar entrevistas"}],
        experiencia_requerida="3_a_5",
        experiencia_cargos_similares=True,
    )
    vacante = crear_vacante(cargo["id"])

    response = client.get(f"/api/v1/public/vacantes/{vacante['slug']}")

    assert response.status_code == 200
    cuerpo = response.json()
    assert cuerpo["departamento"]
    assert cuerpo["cargo_mision"] == "Coordinar el proceso de admisión"
    assert [a["texto"] for a in cuerpo["cargo_actividades"]] == ["Revisar carpetas", "Agendar entrevistas"]
    assert cuerpo["experiencia_requerida"] == "3_a_5"
    assert cuerpo["experiencia_cargos_similares"] is True


def test_vacante_en_borrador_no_es_visible(client, unique_suffix, crear_cargo, crear_vacante):
    """Un borrador no se publica aunque alguien tenga el enlace."""
    cargo_id = crear_cargo(unique_suffix)["id"]
    vacante = crear_vacante(cargo_id, estado="borrador")

    response = client.get(f"/api/v1/public/vacantes/{vacante['slug']}")

    assert response.status_code == 410


def test_vacante_interna_no_sale_en_el_listado_publico(client, unique_suffix, crear_cargo, crear_vacante):
    """Interna significa interna: abierta, vigente, y aun así fuera del listado público."""
    cargo_id = crear_cargo(unique_suffix)["id"]
    vacante = crear_vacante(
        cargo_id,
        visible_publica=False,
        visible_interna=True,
        destinatarios_internos=["persona@empresa.com"],
    )

    listado = client.get("/api/v1/public/vacantes")

    assert vacante["slug"] not in [v["slug"] for v in listado.json()]


def test_vacante_interna_si_se_puede_ver_el_detalle(client, unique_suffix, crear_cargo, crear_vacante):
    """El detalle y el formulario de postular sí resuelven: así es como se llega a
    ella desde el portal interno, que ya filtró por correo institucional antes de dar
    este slug. Bloquearla aquí también dejaría sin forma de postular a quien entró
    por el canal correcto."""
    cargo_id = crear_cargo(unique_suffix)["id"]
    vacante = crear_vacante(
        cargo_id,
        visible_publica=False,
        visible_interna=True,
        destinatarios_internos=["persona@empresa.com"],
    )

    response = client.get(f"/api/v1/public/vacantes/{vacante['slug']}")

    assert response.status_code == 200
    assert response.json()["titulo"] == vacante["titulo"]


def test_vacante_mixta_si_aparece_en_el_portal(client, unique_suffix, crear_cargo, crear_vacante):
    """Control positivo de la anterior: pública e interna a la vez sale fuera además de dentro."""
    cargo_id = crear_cargo(unique_suffix)["id"]
    vacante = crear_vacante(
        cargo_id,
        visible_publica=True,
        visible_interna=True,
        destinatarios_internos=["persona@empresa.com"],
    )

    response = client.get(f"/api/v1/public/vacantes/{vacante['slug']}")

    assert response.status_code == 200


def test_vacante_expirada_devuelve_410(client, unique_suffix, crear_cargo, crear_vacante):
    cargo_id = crear_cargo(unique_suffix)["id"]
    vacante = crear_vacante(cargo_id, dias_de_plazo=-1)

    response = client.get(f"/api/v1/public/vacantes/{vacante['slug']}")

    assert response.status_code == 410


def test_listado_publico_incluye_solo_abiertas_publicas_y_vigentes(client, unique_suffix, crear_cargo, crear_vacante):
    """La landing antes del login solo debe traer lo que de verdad se puede postular.

    El listado es global (trae lo de todos los cargos), así que no se puede contar el
    total: otras pruebas de este mismo archivo dejan sus propias vacantes abiertas. Lo
    que sí se puede afirmar es qué entra y qué no, por su slug.
    """
    cargo_id = crear_cargo(unique_suffix)["id"]

    visible = crear_vacante(cargo_id)
    borrador = crear_vacante(cargo_id, estado="borrador")
    expirada = crear_vacante(cargo_id, dias_de_plazo=-1)
    interna = crear_vacante(
        cargo_id, visible_publica=False, visible_interna=True, destinatarios_internos=["persona@empresa.com"]
    )

    response = client.get("/api/v1/public/vacantes")

    assert response.status_code == 200
    slugs = [v["slug"] for v in response.json()]
    assert visible["slug"] in slugs
    assert borrador["slug"] not in slugs
    assert expirada["slug"] not in slugs
    assert interna["slug"] not in slugs


def test_listado_publico_incluye_mixtas_y_trae_departamento(client, unique_suffix, crear_cargo, crear_vacante):
    cargo = crear_cargo(unique_suffix)
    vacante = crear_vacante(
        cargo["id"], visible_publica=True, visible_interna=True, destinatarios_internos=["persona@empresa.com"]
    )

    response = client.get("/api/v1/public/vacantes")

    assert response.status_code == 200
    fila = next(v for v in response.json() if v["slug"] == vacante["slug"])
    assert fila["departamento"]
    assert fila["cargo_nombre"] == cargo["nombre"]


def test_postular_a_vacante_expirada_devuelve_410(client, unique_suffix, crear_cargo, crear_vacante):
    cargo_id = crear_cargo(unique_suffix)["id"]
    vacante = crear_vacante(cargo_id, dias_de_plazo=-1)

    response = client.post(
        f"/api/v1/public/vacantes/{vacante['slug']}/postular",
        json={
            "nombres": "Juan",
            "apellidos": "Pérez",
            "cedula": f"17{unique_suffix[:8]}",
            "email": "juan.perez@example.com",
            "acepta_privacidad": True,
        },
    )

    assert response.status_code == 410
