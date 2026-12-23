"""El portal de vacantes internas: mismo listado que el público, detrás de una valla
de correo institucional en vez de sesión. El dominio exigido es el que ya se
configura en Configuración → «Dominios corporativos», el mismo que decide a quién se
le manda una vacante interna por correo."""


def _guardar_dominios(client, admin_headers, dominios: str):
    respuesta = client.put("/api/v1/configuracion", json={"dominios_corporativos": dominios}, headers=admin_headers)
    assert respuesta.status_code == 200, respuesta.text


def _vacante_interna(crear_cargo, crear_vacante, sufijo):
    return crear_vacante(
        crear_cargo(sufijo)["id"],
        estado="abierta",
        visible_publica=False,
        visible_interna=True,
        destinatarios_internos=["persona@empresa.com"],
    )


def test_sin_dominios_configurados_se_rechaza(client, unique_suffix, crear_cargo, crear_vacante):
    _vacante_interna(crear_cargo, crear_vacante, unique_suffix)

    respuesta = client.get("/api/v1/public/vacantes/internas", params={"correo": "alguien@anai.edu.com"})

    assert respuesta.status_code == 400


def test_correo_de_otro_dominio_se_rechaza(client, admin_headers, unique_suffix, crear_cargo, crear_vacante):
    _guardar_dominios(client, admin_headers, "anai.edu.com")
    _vacante_interna(crear_cargo, crear_vacante, unique_suffix)

    respuesta = client.get("/api/v1/public/vacantes/internas", params={"correo": "alguien@gmail.com"})

    assert respuesta.status_code == 403


def test_correo_sin_arroba_se_rechaza(client, admin_headers, unique_suffix, crear_cargo, crear_vacante):
    _guardar_dominios(client, admin_headers, "anai.edu.com")
    _vacante_interna(crear_cargo, crear_vacante, unique_suffix)

    respuesta = client.get("/api/v1/public/vacantes/internas", params={"correo": "esto-no-es-un-correo"})

    assert respuesta.status_code == 403


def test_correo_del_dominio_institucional_ve_las_vacantes_internas(
    client, admin_headers, unique_suffix, crear_cargo, crear_vacante
):
    _guardar_dominios(client, admin_headers, "anai.edu.com")
    interna = _vacante_interna(crear_cargo, crear_vacante, unique_suffix)

    respuesta = client.get("/api/v1/public/vacantes/internas", params={"correo": "quien.sea@ANAI.EDU.COM"})

    assert respuesta.status_code == 200
    slugs = [v["slug"] for v in respuesta.json()]
    assert interna["slug"] in slugs


def test_una_vacante_solo_publica_no_sale_en_el_portal_interno(
    client, admin_headers, unique_suffix, crear_cargo, crear_vacante
):
    _guardar_dominios(client, admin_headers, "anai.edu.com")
    publica = crear_vacante(crear_cargo(unique_suffix)["id"], estado="abierta", visible_publica=True)

    respuesta = client.get("/api/v1/public/vacantes/internas", params={"correo": "quien.sea@anai.edu.com"})

    slugs = [v["slug"] for v in respuesta.json()]
    assert publica["slug"] not in slugs


def test_una_vacante_interna_no_sale_en_el_portal_publico(
    client, admin_headers, unique_suffix, crear_cargo, crear_vacante
):
    _guardar_dominios(client, admin_headers, "anai.edu.com")
    interna = _vacante_interna(crear_cargo, crear_vacante, unique_suffix)

    respuesta = client.get("/api/v1/public/vacantes")

    slugs = [v["slug"] for v in respuesta.json()]
    assert interna["slug"] not in slugs
