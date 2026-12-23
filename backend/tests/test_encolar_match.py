"""Abrir el tablero no puede pagar dos veces la lectura del mismo CV: mientras el puntaje
de una postulación está pendiente, su cálculo se encola una sola vez."""

from sqlalchemy import text

from app.core.database import engine
from app.tasks import scoring_tasks


def test_abrir_el_tablero_varias_veces_encola_una_sola(
    client, reclutador_headers, unique_suffix, crear_cargo, crear_vacante, monkeypatch
):
    vacante = crear_vacante(crear_cargo(unique_suffix)["id"])
    client.post(
        f"/api/v1/public/vacantes/{vacante['slug']}/postular",
        json={
            "nombres": "Carla",
            "apellidos": "Ruiz",
            "cedula": f"17{unique_suffix[:8]}",
            "email": "carla.ruiz@example.com",
            "acepta_privacidad": True,
        },
    )
    pedir = {"params": {"vacante_id": vacante["id"]}, "headers": reclutador_headers}
    postulacion_id = client.get("/api/v1/postulaciones", **pedir).json()[0]["id"]
    with engine.begin() as conexion:
        conexion.execute(text("UPDATE postulaciones SET match_score = NULL WHERE id = :id"), {"id": postulacion_id})

    encoladas: list[str] = []
    monkeypatch.setattr(scoring_tasks.calcular_match_async, "delay", encoladas.append)
    for _ in range(3):
        assert client.get("/api/v1/postulaciones", **pedir).status_code == 200

    assert encoladas == [postulacion_id]
