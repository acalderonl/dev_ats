"""Compartir una vacante por WhatsApp.

No hay forma de adjuntar una imagen por este camino, pero si el enlace dentro del
texto es el de `/compartir/{slug}` (el de las etiquetas Open Graph), WhatsApp arma su
propia tarjeta con imagen y descripción al mandar el mensaje. Por eso lo que hay que
proteger es que vaya ese enlace y el texto completo del post, no uno recortado.
"""

from urllib.parse import unquote, urlparse, parse_qs


def test_el_mensaje_trae_el_texto_completo_y_el_enlace_con_tarjeta(
    client, reclutador_headers, unique_suffix, crear_cargo, crear_vacante
):
    vacante = crear_vacante(
        crear_cargo(unique_suffix)["id"],
        estado="abierta",
        asunto="Buscamos analista",
        remuneracion="900.00",
        campos_personalizados=[{"etiqueta": "Ciudad", "valor": "Quito"}],
    )

    respuesta = client.get(
        f"/api/v1/convocatorias/{vacante['convocatoria_id']}/share-whatsapp", headers=reclutador_headers
    )

    assert respuesta.status_code == 200
    cuerpo = respuesta.json()
    url = cuerpo["whatsapp_url"]
    assert url.startswith("https://api.whatsapp.com/send?text=")

    texto = unquote(parse_qs(urlparse(url).query)["text"][0])
    # El mismo texto que se publica: asunto, condiciones, campos y etiquetas.
    assert "Buscamos analista" in texto
    assert "900.00" in texto
    assert "Ciudad: Quito" in texto
    assert "#Empleo" in texto
    # El enlace es el de la tarjeta, no el del formulario: así WhatsApp arma la
    # imagen y la descripción al mandar el mensaje.
    assert f"/compartir/{vacante['slug']}" in texto
    assert f"/postular/{vacante['slug']}" not in texto

    # La vista previa que se enseña antes de abrir WhatsApp es la misma: mismo texto,
    # mismo enlace. No una reconstrucción aparte que podría no coincidir.
    previa = cuerpo["previa"]
    assert previa["cuerpo"] == texto
    assert f"/compartir/{vacante['slug']}" in previa["enlace_para_postular"]
