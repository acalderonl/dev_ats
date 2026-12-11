"""El puntaje automático de `scoring_service.calcular_match`: educación + conocimientos
académicos + experiencia + preguntas filtro, con las preguntas eliminatorias pesando
aparte (una mal respondida tira el puntaje a 0, sin importar el resto).

Pruebas unitarias contra objetos simples (`SimpleNamespace`), no contra la base: el
servicio solo lee atributos de `cargo`/`candidato`/`postulacion`, igual que
`test_foto_de_cv.py` prueba `cv_parser_service` sin pasar por el cliente HTTP.
"""

from types import SimpleNamespace

from app.services import scoring_service


def _nivel_cargo(nombre: str):
    return SimpleNamespace(nivel=SimpleNamespace(nombre=nombre))


def _titulo_cargo(nombre: str):
    return SimpleNamespace(titulo=SimpleNamespace(nombre=nombre))


def _area_cargo(nombre: str):
    return SimpleNamespace(area=SimpleNamespace(nombre=nombre))


def _cargo(*, niveles=(), titulos=(), areas=(), experiencia_requerida=None, preguntas=()):
    return SimpleNamespace(
        niveles_educacion=list(niveles),
        titulos=list(titulos),
        areas_academicas=list(areas),
        experiencia_requerida=experiencia_requerida,
        preguntas_filtro=list(preguntas),
    )


def _educacion(nivel_estudio: str | None = None, *, titulo: str | None = None, area_estudio: str | None = None):
    return SimpleNamespace(nivel_estudio=nivel_estudio, titulo=titulo, area_estudio=area_estudio)


def _experiencia(inicio_anio, inicio_mes=1, fin_anio=None, fin_mes=None, actualmente=False):
    return SimpleNamespace(
        inicio_anio=inicio_anio, inicio_mes=inicio_mes, fin_anio=fin_anio, fin_mes=fin_mes, actualmente=actualmente
    )


def _candidato(*, educacion=(), experiencia=()):
    return SimpleNamespace(educacion=list(educacion), experiencia=list(experiencia))


def _pregunta_filtro(id_, *, tipo_respuesta="texto", respuesta_correcta=None, es_eliminatoria=False):
    return SimpleNamespace(
        id=id_, tipo_respuesta=tipo_respuesta, respuesta_correcta=respuesta_correcta, es_eliminatoria=es_eliminatoria
    )


def _cargo_pregunta(pregunta):
    return SimpleNamespace(pregunta_filtro=pregunta)


def _postulacion(respuestas_filtro=None):
    return SimpleNamespace(match_score=None, descartado_automatico=False, respuestas_filtro=respuestas_filtro)


def test_sin_ninguna_exigencia_el_puntaje_es_perfecto():
    cargo = _cargo()
    candidato = _candidato()
    postulacion = _postulacion()

    scoring_service.calcular_match(postulacion, cargo, candidato)

    assert postulacion.match_score == 100.0
    assert postulacion.descartado_automatico is False


def test_educacion_que_alcanza_el_nivel_exigido_puntua_completo():
    cargo = _cargo(niveles=[_nivel_cargo("Tercer Nivel (Grado)")])
    candidato = _candidato(educacion=[_educacion("Universitario")])
    postulacion = _postulacion()

    scoring_service.calcular_match(postulacion, cargo, candidato)

    assert postulacion.match_score == 100.0


def test_educacion_un_nivel_por_debajo_puntua_a_medias():
    cargo = _cargo(niveles=[_nivel_cargo("Tercer Nivel (Grado)")])
    candidato = _candidato(educacion=[_educacion("Técnico")])
    postulacion = _postulacion()

    scoring_service.calcular_match(postulacion, cargo, candidato)

    # Único factor exigido (experiencia y preguntas no cuentan: el cargo no las pide):
    # el puntaje es directamente el de educación.
    assert postulacion.match_score == 50.0


def test_educacion_muy_por_debajo_puntua_cero():
    cargo = _cargo(niveles=[_nivel_cargo("Doctorado (PhD)")])
    candidato = _candidato(educacion=[_educacion("Secundaria")])
    postulacion = _postulacion()

    scoring_service.calcular_match(postulacion, cargo, candidato)

    assert postulacion.match_score == 0.0
    # Puntaje 0 por no alcanzar el nivel (no por eliminatoria) también cuenta como
    # "no son" para el tablero.
    assert postulacion.descartado_automatico is True


def test_candidato_sin_educacion_registrada_no_revienta():
    cargo = _cargo(niveles=[_nivel_cargo("Tercer Nivel (Grado)")])
    candidato = _candidato(educacion=[])
    postulacion = _postulacion()

    scoring_service.calcular_match(postulacion, cargo, candidato)

    assert postulacion.match_score == 0.0


def test_conocimientos_academicos_sin_exigencia_no_cuenta():
    cargo = _cargo()
    candidato = _candidato(educacion=[_educacion(titulo="Ingeniero en Sistemas")])
    postulacion = _postulacion()

    scoring_service.calcular_match(postulacion, cargo, candidato)

    assert postulacion.match_score == 100.0


def test_conocimientos_academicos_con_match_sube_el_puntaje():
    cargo = _cargo(areas=[_area_cargo("Ingeniería en Sistemas")])
    candidato = _candidato(educacion=[_educacion(area_estudio="Ingeniería en Sistemas Computacionales")])
    postulacion = _postulacion()

    scoring_service.calcular_match(postulacion, cargo, candidato)

    # Único factor exigido: coincide por substring, puntaje completo.
    assert postulacion.match_score == 100.0


def test_conocimientos_academicos_sin_match_puntua_cero():
    cargo = _cargo(titulos=[_titulo_cargo("Médico Cirujano")])
    candidato = _candidato(educacion=[_educacion(titulo="Ingeniero en Sistemas")])
    postulacion = _postulacion()

    scoring_service.calcular_match(postulacion, cargo, candidato)

    assert postulacion.match_score == 0.0
    assert postulacion.descartado_automatico is True


def test_experiencia_suficiente_puntua_completo():
    cargo = _cargo(experiencia_requerida="1_a_3")
    candidato = _candidato(experiencia=[_experiencia(2020, 1, fin_anio=2023, fin_mes=1)])
    postulacion = _postulacion()

    scoring_service.calcular_match(postulacion, cargo, candidato)

    assert postulacion.match_score == 100.0


def test_experiencia_insuficiente_puntua_proporcional():
    # Exige 3 años mínimo; el candidato trae 1 año exacto (12 meses).
    cargo = _cargo(experiencia_requerida="3_a_5")
    candidato = _candidato(experiencia=[_experiencia(2023, 1, fin_anio=2024, fin_mes=1)])
    postulacion = _postulacion()

    scoring_service.calcular_match(postulacion, cargo, candidato)

    # Único factor exigido: 13 meses / 36 meses (3 años) = 36.11%
    assert postulacion.match_score == 36.11


def test_experiencia_de_trabajos_paralelos_se_suma_sin_fusionar():
    cargo = _cargo(experiencia_requerida="1_a_3")
    candidato = _candidato(
        experiencia=[
            _experiencia(2023, 1, fin_anio=2023, fin_mes=7),  # 7 meses
            _experiencia(2023, 1, fin_anio=2023, fin_mes=7),  # otros 7 meses, en paralelo
        ]
    )
    postulacion = _postulacion()

    scoring_service.calcular_match(postulacion, cargo, candidato)

    # 14 meses sumados >= 12 meses exigidos: alcanza igual, puntaje completo.
    assert postulacion.match_score == 100.0


def test_pregunta_eliminatoria_mal_respondida_descarta_con_cero():
    pregunta = _pregunta_filtro(1, tipo_respuesta="booleano", respuesta_correcta="Sí", es_eliminatoria=True)
    cargo = _cargo(preguntas=[_cargo_pregunta(pregunta)])
    # Educación y experiencia perfectas, de sobra: no debe importar.
    candidato = _candidato(educacion=[_educacion("Doctorado")])
    postulacion = _postulacion(respuestas_filtro={"1": "No"})

    scoring_service.calcular_match(postulacion, cargo, candidato)

    assert postulacion.match_score == 0.0
    assert postulacion.descartado_automatico is True


def test_pregunta_eliminatoria_bien_respondida_no_descarta():
    pregunta = _pregunta_filtro(1, tipo_respuesta="booleano", respuesta_correcta="Sí", es_eliminatoria=True)
    cargo = _cargo(preguntas=[_cargo_pregunta(pregunta)])
    candidato = _candidato()
    postulacion = _postulacion(respuestas_filtro={"1": "Sí"})

    scoring_service.calcular_match(postulacion, cargo, candidato)

    assert postulacion.match_score == 100.0
    assert postulacion.descartado_automatico is False


def test_pregunta_eliminatoria_sin_responder_no_descarta():
    """Sin respuesta no se puede saber si acertó o no: no se inventa un fallo."""
    pregunta = _pregunta_filtro(1, tipo_respuesta="booleano", respuesta_correcta="Sí", es_eliminatoria=True)
    cargo = _cargo(preguntas=[_cargo_pregunta(pregunta)])
    candidato = _candidato()
    postulacion = _postulacion(respuestas_filtro={})

    scoring_service.calcular_match(postulacion, cargo, candidato)

    assert postulacion.descartado_automatico is False


def test_preguntas_no_eliminatorias_puntuan_proporcional_a_los_aciertos():
    p1 = _pregunta_filtro(1, tipo_respuesta="texto", respuesta_correcta="Python")
    p2 = _pregunta_filtro(2, tipo_respuesta="texto", respuesta_correcta="Excel")
    cargo = _cargo(preguntas=[_cargo_pregunta(p1), _cargo_pregunta(p2)])
    candidato = _candidato()
    postulacion = _postulacion(respuestas_filtro={"1": "Python", "2": "Word"})

    scoring_service.calcular_match(postulacion, cargo, candidato)

    # Único factor exigido: una de dos correctas = 50%
    assert postulacion.match_score == 50.0
    assert postulacion.descartado_automatico is False


def test_pregunta_multiple_compara_como_conjunto_sin_importar_el_orden():
    pregunta = _pregunta_filtro(1, tipo_respuesta="multiple", respuesta_correcta="Excel, Word")
    cargo = _cargo(preguntas=[_cargo_pregunta(pregunta)])
    candidato = _candidato()
    postulacion = _postulacion(respuestas_filtro={"1": "Word, Excel"})

    scoring_service.calcular_match(postulacion, cargo, candidato)

    assert postulacion.match_score == 100.0


def test_pregunta_sin_respuesta_correcta_configurada_no_cuenta():
    pregunta = _pregunta_filtro(1, tipo_respuesta="texto", respuesta_correcta=None)
    cargo = _cargo(preguntas=[_cargo_pregunta(pregunta)])
    candidato = _candidato()
    postulacion = _postulacion(respuestas_filtro={"1": "cualquier cosa"})

    scoring_service.calcular_match(postulacion, cargo, candidato)

    # Nada que validar en ningún factor: puntaje perfecto.
    assert postulacion.match_score == 100.0


def test_cumple_todo_da_cien_por_ciento():
    nivel = _nivel_cargo("Tercer Nivel (Grado)")
    pregunta = _pregunta_filtro(1, tipo_respuesta="booleano", respuesta_correcta="Sí", es_eliminatoria=True)
    cargo = _cargo(
        niveles=[nivel],
        areas=[_area_cargo("Sistemas")],
        experiencia_requerida="1_a_3",
        preguntas=[_cargo_pregunta(pregunta)],
    )
    candidato = _candidato(
        educacion=[_educacion("Universitario", area_estudio="Ingeniería en Sistemas")],
        experiencia=[_experiencia(2020, 1, fin_anio=2024, fin_mes=1)],
    )
    postulacion = _postulacion(respuestas_filtro={"1": "Sí"})

    scoring_service.calcular_match(postulacion, cargo, candidato)

    assert postulacion.match_score == 100.0
    assert postulacion.descartado_automatico is False
