"""El puntaje automático de `scoring_service.calcular_match`: educación (10%) +
experiencia (10%) + conocimientos académicos vía IA (30%) + preguntas filtro no
eliminatorias (20%) + preguntas filtro eliminatorias (30%) — pedido explícito del
dueño, 2026-12-13. Una eliminatoria mal respondida ya no fuerza el puntaje a 0: se
excluye del promedio (como un factor que el cargo no exige) y el resto de factores
activos deciden el puntaje final, mientras `descartado_automatico` queda en `True`.

Pruebas unitarias contra objetos simples (`SimpleNamespace`), no contra la base: el
servicio solo lee atributos de `cargo`/`candidato`/`postulacion`, igual que
`test_foto_de_cv.py` prueba `cv_parser_service` sin pasar por el cliente HTTP.
"""

from types import SimpleNamespace

from app.schemas.match_conocimientos import ConocimientoEvaluado
from app.services import scoring_service


def _nivel_cargo(nombre: str):
    return SimpleNamespace(nivel=SimpleNamespace(nombre=nombre))


def _competencia_cargo(nombre: str, *, tipo: str = "academico"):
    return SimpleNamespace(competencia=SimpleNamespace(nombre=nombre, tipo=tipo))


def _cargo(*, niveles=(), competencias=(), experiencia_requerida=None, preguntas=()):
    return SimpleNamespace(
        niveles_educacion=list(niveles),
        competencias=list(competencias),
        experiencia_requerida=experiencia_requerida,
        preguntas_filtro=list(preguntas),
    )


def _educacion(nivel_estudio: str | None = None):
    return SimpleNamespace(nivel_estudio=nivel_estudio)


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

    # Único factor exigido (los demás no cuentan: el cargo no los pide):
    # el puntaje es directamente el de educación.
    assert postulacion.match_score == 50.0


def test_educacion_muy_por_debajo_puntua_cero_pero_no_descarta():
    cargo = _cargo(niveles=[_nivel_cargo("Doctorado (PhD)")])
    candidato = _candidato(educacion=[_educacion("Secundaria")])
    postulacion = _postulacion()

    scoring_service.calcular_match(postulacion, cargo, candidato)

    assert postulacion.match_score == 0.0
    # Un puntaje bajo ya no descarta por sí solo: solo lo hace una eliminatoria mal
    # respondida (ver los tests de eliminatorias más abajo).
    assert postulacion.descartado_automatico is False


def test_candidato_sin_educacion_registrada_no_revienta():
    cargo = _cargo(niveles=[_nivel_cargo("Tercer Nivel (Grado)")])
    candidato = _candidato(educacion=[])
    postulacion = _postulacion()

    scoring_service.calcular_match(postulacion, cargo, candidato)

    assert postulacion.match_score == 0.0


def test_conocimientos_academicos_sin_exigencia_no_cuenta():
    cargo = _cargo()
    postulacion = _postulacion()

    scoring_service.calcular_match(postulacion, cargo, _candidato())

    assert postulacion.match_score == 100.0


def test_conocimientos_academicos_sin_resultado_de_ia_no_cuenta():
    """Sin IA configurada, o si la llamada falló, `resultados_conocimientos` llega en
    `None`: no se puede penalizar ni premiar lo que no se pudo comprobar, igual que
    un cargo que no pide ninguno."""
    cargo = _cargo(competencias=[_competencia_cargo("SQL")])
    postulacion = _postulacion()

    scoring_service.calcular_match(postulacion, cargo, _candidato(), resultados_conocimientos=None)

    assert postulacion.match_score == 100.0


def test_conocimientos_academicos_con_match_de_ia_sube_el_puntaje():
    cargo = _cargo(competencias=[_competencia_cargo("SQL"), _competencia_cargo("Normas NIIF")])
    postulacion = _postulacion()
    resultados = [
        ConocimientoEvaluado(nombre="SQL", encontrado=True),
        ConocimientoEvaluado(nombre="Normas NIIF", encontrado=False),
    ]

    scoring_service.calcular_match(postulacion, cargo, _candidato(), resultados_conocimientos=resultados)

    # Único factor exigido: 1 de 2 encontrados por la IA en el CV = 50%.
    assert postulacion.match_score == 50.0


def test_conocimientos_academicos_requerido_y_deseado_cuentan_igual():
    """Pedido explícito del dueño: no hay distinción de peso entre Requerido y
    Deseado dentro de este factor — el modelo ni siquiera se lo pasamos a la función,
    solo el nombre."""
    cargo = _cargo(competencias=[_competencia_cargo("Ley Educativa LOEI"), _competencia_cargo("Sistema Académico")])
    postulacion = _postulacion()
    resultados = [
        ConocimientoEvaluado(nombre="Ley Educativa LOEI", encontrado=True),
        ConocimientoEvaluado(nombre="Sistema Académico", encontrado=True),
    ]

    scoring_service.calcular_match(postulacion, cargo, _candidato(), resultados_conocimientos=resultados)

    assert postulacion.match_score == 100.0


def test_experiencia_suficiente_puntua_completo():
    cargo = _cargo(experiencia_requerida="1_a_3")
    candidato = _candidato(experiencia=[_experiencia(2020, 1, fin_anio=2023, fin_mes=1)])
    postulacion = _postulacion()

    scoring_service.calcular_match(postulacion, cargo, candidato)

    assert postulacion.match_score == 100.0


def test_experiencia_insuficiente_puntua_proporcional():
    # Exige 3 años mínimo; el candidato trae 1 año exacto (13 meses).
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


def test_pregunta_eliminatoria_mal_respondida_descarta():
    pregunta = _pregunta_filtro(1, tipo_respuesta="booleano", respuesta_correcta="Sí", es_eliminatoria=True)
    cargo = _cargo(preguntas=[_cargo_pregunta(pregunta)])
    postulacion = _postulacion(respuestas_filtro={"1": "No"})

    scoring_service.calcular_match(postulacion, cargo, _candidato(), resultados_conocimientos=None)

    # Nada más que el cargo exija en este caso: sin otro factor con qué matizarlo.
    assert postulacion.match_score == 0.0
    assert postulacion.descartado_automatico is True


def test_eliminatoria_mal_respondida_descarta_pero_deja_un_estimado_del_resto():
    """El cambio central del pedido: el descarte automático ya no es un 0 ciego, es
    el promedio ponderado de lo demás que el cargo sí exige y el candidato sí
    cumple."""
    eliminatoria = _pregunta_filtro(1, tipo_respuesta="booleano", respuesta_correcta="Sí", es_eliminatoria=True)
    cargo = _cargo(
        niveles=[_nivel_cargo("Tercer Nivel (Grado)")],
        experiencia_requerida="1_a_3",
        preguntas=[_cargo_pregunta(eliminatoria)],
    )
    candidato = _candidato(
        educacion=[_educacion("Universitario")],  # 100
        experiencia=[_experiencia(2020, 1, fin_anio=2024, fin_mes=1)],  # 100
    )
    postulacion = _postulacion(respuestas_filtro={"1": "No"})  # eliminatoria fallada

    scoring_service.calcular_match(postulacion, cargo, candidato, resultados_conocimientos=None)

    # Educación (10) y experiencia (10) perfectas; eliminatoria excluida del
    # promedio. (100*0.10 + 100*0.10) / 0.20 = 100.
    assert postulacion.match_score == 100.0
    assert postulacion.descartado_automatico is True


def test_pregunta_eliminatoria_bien_respondida_no_descarta():
    pregunta = _pregunta_filtro(1, tipo_respuesta="booleano", respuesta_correcta="Sí", es_eliminatoria=True)
    cargo = _cargo(preguntas=[_cargo_pregunta(pregunta)])
    postulacion = _postulacion(respuestas_filtro={"1": "Sí"})

    scoring_service.calcular_match(postulacion, cargo, _candidato(), resultados_conocimientos=None)

    assert postulacion.match_score == 100.0
    assert postulacion.descartado_automatico is False


def test_pregunta_eliminatoria_sin_responder_no_descarta_pero_cuenta_en_contra():
    """Sin respuesta no se puede saber si acertó o no, así que no dispara el
    descarte — pero, igual que una pregunta normal exigida y sin responder, sí
    cuenta en contra del puntaje de ese factor."""
    pregunta = _pregunta_filtro(1, tipo_respuesta="booleano", respuesta_correcta="Sí", es_eliminatoria=True)
    cargo = _cargo(preguntas=[_cargo_pregunta(pregunta)])
    postulacion = _postulacion(respuestas_filtro={})

    scoring_service.calcular_match(postulacion, cargo, _candidato(), resultados_conocimientos=None)

    assert postulacion.match_score == 0.0
    assert postulacion.descartado_automatico is False


def test_preguntas_no_eliminatorias_puntuan_proporcional_a_los_aciertos():
    p1 = _pregunta_filtro(1, tipo_respuesta="texto", respuesta_correcta="Python")
    p2 = _pregunta_filtro(2, tipo_respuesta="texto", respuesta_correcta="Excel")
    cargo = _cargo(preguntas=[_cargo_pregunta(p1), _cargo_pregunta(p2)])
    postulacion = _postulacion(respuestas_filtro={"1": "Python", "2": "Word"})

    scoring_service.calcular_match(postulacion, cargo, _candidato(), resultados_conocimientos=None)

    # Único factor exigido: una de dos correctas = 50%
    assert postulacion.match_score == 50.0
    assert postulacion.descartado_automatico is False


def test_pregunta_multiple_compara_como_conjunto_sin_importar_el_orden():
    pregunta = _pregunta_filtro(1, tipo_respuesta="multiple", respuesta_correcta="Excel, Word")
    cargo = _cargo(preguntas=[_cargo_pregunta(pregunta)])
    postulacion = _postulacion(respuestas_filtro={"1": "Word, Excel"})

    scoring_service.calcular_match(postulacion, cargo, _candidato(), resultados_conocimientos=None)

    assert postulacion.match_score == 100.0


def test_pregunta_sin_respuesta_correcta_configurada_no_cuenta():
    pregunta = _pregunta_filtro(1, tipo_respuesta="texto", respuesta_correcta=None)
    cargo = _cargo(preguntas=[_cargo_pregunta(pregunta)])
    postulacion = _postulacion(respuestas_filtro={"1": "cualquier cosa"})

    scoring_service.calcular_match(postulacion, cargo, _candidato(), resultados_conocimientos=None)

    # Nada que validar en ningún factor: puntaje perfecto.
    assert postulacion.match_score == 100.0


def test_cumple_todo_da_cien_por_ciento():
    nivel = _nivel_cargo("Tercer Nivel (Grado)")
    eliminatoria = _pregunta_filtro(1, tipo_respuesta="booleano", respuesta_correcta="Sí", es_eliminatoria=True)
    normal = _pregunta_filtro(2, tipo_respuesta="texto", respuesta_correcta="Python")
    cargo = _cargo(
        niveles=[nivel],
        competencias=[_competencia_cargo("Python")],
        experiencia_requerida="1_a_3",
        preguntas=[_cargo_pregunta(eliminatoria), _cargo_pregunta(normal)],
    )
    candidato = _candidato(
        educacion=[_educacion("Universitario")],
        experiencia=[_experiencia(2020, 1, fin_anio=2024, fin_mes=1)],
    )
    postulacion = _postulacion(respuestas_filtro={"1": "Sí", "2": "Python"})
    resultados = [ConocimientoEvaluado(nombre="Python", encontrado=True)]

    scoring_service.calcular_match(postulacion, cargo, candidato, resultados_conocimientos=resultados)

    assert postulacion.match_score == 100.0
    assert postulacion.descartado_automatico is False
