"""El análisis IA del panel del pipeline: solo OpenRouter, sin respaldo de Claude (ver
el docstring de `analisis_ia_service`). No se llama a ningún proveedor de verdad:
`httpx.post` se sustituye por un doble.
"""

import json

import httpx

from tests.test_pipeline import _crear_postulacion


class _RespuestaFalsa:
    def __init__(self, status_code: int, cuerpo: dict | None = None):
        self.status_code = status_code
        self._cuerpo = cuerpo or {}

    def json(self) -> dict:
        return self._cuerpo

    def raise_for_status(self) -> None:
        if self.status_code >= 400:
            raise httpx.HTTPStatusError("error", request=None, response=None)  # type: ignore[arg-type]


def _cuerpo_ok(resumen: str, puntos: list[str]) -> dict:
    return {"choices": [{"message": {"content": json.dumps({"resumen": resumen, "puntos_fuertes": puntos})}}]}


def _guardar_openrouter(client, admin_headers):
    respuesta = client.put(
        "/api/v1/configuracion", json={"openrouter_api_key": "sk-or-test-1234567890"}, headers=admin_headers
    )
    assert respuesta.status_code == 200, respuesta.text


def test_sin_openrouter_configurado_da_400(
    client, admin_headers, reclutador_headers, unique_suffix, crear_cargo, crear_vacante
):
    postulacion_id = _crear_postulacion(client, reclutador_headers, unique_suffix, crear_cargo, crear_vacante)

    respuesta = client.post(f"/api/v1/postulaciones/{postulacion_id}/analisis-ia", headers=reclutador_headers)
    assert respuesta.status_code == 400


def test_genera_y_guarda_el_analisis(
    client, admin_headers, reclutador_headers, unique_suffix, crear_cargo, crear_vacante, monkeypatch
):
    _guardar_openrouter(client, admin_headers)
    postulacion_id = _crear_postulacion(client, reclutador_headers, unique_suffix, crear_cargo, crear_vacante)

    from app.services import analisis_ia_service as svc

    monkeypatch.setattr(
        svc.httpx,
        "post",
        lambda *a, **k: _RespuestaFalsa(
            200, _cuerpo_ok("Encaja bien", ["Habla inglés avanzado", "5 años de experiencia"])
        ),
    )

    respuesta = client.post(f"/api/v1/postulaciones/{postulacion_id}/analisis-ia", headers=reclutador_headers)
    assert respuesta.status_code == 200, respuesta.text
    body = respuesta.json()
    assert body["resumen"] == "Encaja bien"
    assert body["puntos_fuertes"] == ["Habla inglés avanzado", "5 años de experiencia"]
    assert body["motor"] == "openrouter"
    assert body["generado_en"]

    # Queda guardado: el panel lo trae sin pedirlo de nuevo.
    detalle = client.get(f"/api/v1/postulaciones/{postulacion_id}/detalle", headers=reclutador_headers)
    assert detalle.json()["analisis_ia"]["resumen"] == "Encaja bien"


def test_falla_de_openrouter_da_502(
    client, admin_headers, reclutador_headers, unique_suffix, crear_cargo, crear_vacante, monkeypatch
):
    _guardar_openrouter(client, admin_headers)
    postulacion_id = _crear_postulacion(client, reclutador_headers, unique_suffix, crear_cargo, crear_vacante)

    from app.services import analisis_ia_service as svc

    monkeypatch.setattr(svc.httpx, "post", lambda *a, **k: _RespuestaFalsa(500))

    respuesta = client.post(f"/api/v1/postulaciones/{postulacion_id}/analisis-ia", headers=reclutador_headers)
    assert respuesta.status_code == 502


def test_entrevistador_no_puede_generar_analisis(
    client, reclutador_headers, entrevistador_headers, unique_suffix, crear_cargo, crear_vacante
):
    postulacion_id = _crear_postulacion(client, reclutador_headers, unique_suffix, crear_cargo, crear_vacante)
    respuesta = client.post(f"/api/v1/postulaciones/{postulacion_id}/analisis-ia", headers=entrevistador_headers)
    assert respuesta.status_code == 403


def test_detalle_sin_analisis_previo_trae_null(client, reclutador_headers, unique_suffix, crear_cargo, crear_vacante):
    postulacion_id = _crear_postulacion(client, reclutador_headers, unique_suffix, crear_cargo, crear_vacante)
    detalle = client.get(f"/api/v1/postulaciones/{postulacion_id}/detalle", headers=reclutador_headers)
    assert detalle.json()["analisis_ia"] is None


def _cuerpo_texto(texto: str) -> dict:
    return {"choices": [{"message": {"content": texto}}]}


def test_responde_una_pregunta_sobre_el_candidato(
    client, admin_headers, reclutador_headers, unique_suffix, crear_cargo, crear_vacante, monkeypatch
):
    _guardar_openrouter(client, admin_headers)
    postulacion_id = _crear_postulacion(client, reclutador_headers, unique_suffix, crear_cargo, crear_vacante)

    from app.services import analisis_ia_service as svc

    monkeypatch.setattr(
        svc.httpx, "post", lambda *a, **k: _RespuestaFalsa(200, _cuerpo_texto("La ficha no incluye eso."))
    )

    respuesta = client.post(
        f"/api/v1/postulaciones/{postulacion_id}/analisis-ia/preguntar",
        json={"pregunta": "¿Tiene licencia de conducir?"},
        headers=reclutador_headers,
    )
    assert respuesta.status_code == 200, respuesta.text
    assert respuesta.json()["respuesta"] == "La ficha no incluye eso."


def test_preguntar_sin_openrouter_configurado_da_400(
    client, reclutador_headers, unique_suffix, crear_cargo, crear_vacante
):
    postulacion_id = _crear_postulacion(client, reclutador_headers, unique_suffix, crear_cargo, crear_vacante)
    respuesta = client.post(
        f"/api/v1/postulaciones/{postulacion_id}/analisis-ia/preguntar",
        json={"pregunta": "¿Tiene licencia de conducir?"},
        headers=reclutador_headers,
    )
    assert respuesta.status_code == 400


def test_preguntar_pregunta_vacia_da_422(
    client, admin_headers, reclutador_headers, unique_suffix, crear_cargo, crear_vacante
):
    _guardar_openrouter(client, admin_headers)
    postulacion_id = _crear_postulacion(client, reclutador_headers, unique_suffix, crear_cargo, crear_vacante)
    respuesta = client.post(
        f"/api/v1/postulaciones/{postulacion_id}/analisis-ia/preguntar",
        json={"pregunta": ""},
        headers=reclutador_headers,
    )
    assert respuesta.status_code == 422


def test_entrevistador_no_puede_preguntar(
    client, reclutador_headers, entrevistador_headers, unique_suffix, crear_cargo, crear_vacante
):
    postulacion_id = _crear_postulacion(client, reclutador_headers, unique_suffix, crear_cargo, crear_vacante)
    respuesta = client.post(
        f"/api/v1/postulaciones/{postulacion_id}/analisis-ia/preguntar",
        json={"pregunta": "¿Algo?"},
        headers=entrevistador_headers,
    )
    assert respuesta.status_code == 403
