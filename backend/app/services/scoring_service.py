"""El puntaje automático de una postulación contra lo que pide el cargo: nivel de
educación, conocimientos académicos (título/área de estudio), años de experiencia y
respuestas a las preguntas filtro.

Se calcula una sola vez por postulación y se guarda en `Postulacion.match_score`
(se recalcula si vuelve a quedar en `None`, pero nunca se pisa un valor ya puesto a
mano). Si una pregunta filtro **eliminatoria** se respondió mal, el puntaje final es
0 y `descartado_automatico` queda en `True` — pero eso no mueve `estado_pipeline`:
sigue siendo una postulación activa que un reclutador puede mover de etapa como
cualquier otra (`pipeline_service` no sabe nada de esto). Es solo una marca para que
el tablero pueda separar "sugeridos" de "los que no son" dentro de la misma columna,
sin tocar las reglas de transición ya existentes.
"""

from __future__ import annotations

from datetime import date

from app.models.cargo import Cargo
from app.models.postulacion import Postulacion
from app.models.postulante import Postulante

# Mismo orden que `app/api/v1/public.py:_nivel_mas_alto` — única fuente de verdad del
# ranking de `nivel_estudio` del candidato (el vocabulario de seis valores del
# formulario, no el catálogo LOES de ocho que usa el cargo).
ORDEN_NIVEL_CANDIDATO = ["Secundaria", "Técnico", "Universitario", "Máster", "Posgrado", "Doctorado"]

# El catálogo del cargo (seed en `app/seed.py`, tabla `niveles_educacion`) y el
# vocabulario fijo del candidato no comparten nombres: hace falta un cruce explícito.
# `None` es un nivel del cargo que queda por debajo de "Secundaria" — no hay nivel de
# candidato con el que compararlo, así que no exige nada.
NIVEL_CARGO_A_CANDIDATO: dict[str, str | None] = {
    "Educación Básica": None,
    "Bachillerato": "Secundaria",
    "Técnico Superior": "Técnico",
    "Tecnológico Superior": "Técnico",
    "Tercer Nivel (Grado)": "Universitario",
    "Especialización": "Posgrado",
    "Maestría": "Máster",
    "Doctorado (PhD)": "Doctorado",
}

# `Cargo.experiencia_requerida` es un tramo (`ExperienciaRequerida` en
# `app/schemas/cargo.py`), no un número: se lee como el mínimo de años de ese tramo.
EXPERIENCIA_REQUERIDA_A_ANIOS_MINIMOS: dict[str, int] = {
    "ninguna": 0,
    "hasta_1": 0,
    "1_a_3": 1,
    "3_a_5": 3,
    "mas_de_5": 5,
}

PESO_EDUCACION = 0.30
PESO_EXPERIENCIA = 0.25
PESO_CONOCIMIENTOS = 0.25
PESO_PREGUNTAS = 0.20


def _rango_nivel(nombre_candidato: str | None) -> int:
    if nombre_candidato not in ORDEN_NIVEL_CANDIDATO:
        return -1
    return ORDEN_NIVEL_CANDIDATO.index(nombre_candidato)


def _puntaje_educacion(cargo: Cargo, educacion_candidato: list) -> tuple[float, bool]:
    """(puntaje, si el cargo exige algún nivel que tenga equivalente del lado del
    candidato — si no exige nada, el factor no cuenta para el puntaje final, no
    puntúa 100 de relleno). 100 si el nivel más alto del candidato alcanza o supera
    el más alto que pide el cargo; 50 si le falta justo un nivel; 0 si falta más que
    eso."""
    requeridos = [NIVEL_CARGO_A_CANDIDATO.get(n.nivel.nombre) for n in cargo.niveles_educacion]
    requeridos = [r for r in requeridos if r is not None]
    if not requeridos:
        return 100.0, False
    rango_requerido = max(_rango_nivel(r) for r in requeridos)

    rango_candidato = max((_rango_nivel(e.nivel_estudio) for e in educacion_candidato), default=-1)

    if rango_candidato >= rango_requerido:
        return 100.0, True
    if rango_candidato == rango_requerido - 1:
        return 50.0, True
    return 0.0, True


def _normalizar_texto(texto: str) -> str:
    return " ".join(texto.strip().lower().split())


def _puntaje_conocimientos(cargo: Cargo, educacion_candidato: list) -> tuple[float, bool]:
    """(puntaje, si el cargo exige algún título o área académica en concreto — si no
    configuró ninguno, el factor no cuenta, igual que el resto). 100 si el título o
    el área de estudio que puso el candidato en algún registro de su educación
    coincide (por substring, sin mayúsculas ni tildes de más) con alguno de los que
    pide el cargo; 0 si no se encontró ninguna coincidencia."""
    requeridos = [_normalizar_texto(t.titulo.nombre) for t in cargo.titulos if t.titulo.nombre] + [
        _normalizar_texto(a.area.nombre) for a in cargo.areas_academicas if a.area.nombre
    ]
    if not requeridos:
        return 100.0, False

    declarados = []
    for e in educacion_candidato:
        if e.titulo:
            declarados.append(_normalizar_texto(e.titulo))
        if e.area_estudio:
            declarados.append(_normalizar_texto(e.area_estudio))

    hay_match = any(req in dec or dec in req for req in requeridos for dec in declarados if req and dec)
    return (100.0 if hay_match else 0.0), True


def _meses_de_experiencia(experiencia_candidato: list) -> int:
    """Puerto de `frontend/src/lib/perfilCandidato.ts` (`mesesDe` + `experienciaTotal`):
    la suma de cada rango por separado — dos trabajos en paralelo suman los dos, no se
    fusionan solapamientos."""
    total = 0
    hoy = date.today()
    for exp in experiencia_candidato:
        if not exp.inicio_anio:
            continue
        inicio_mes = exp.inicio_mes or 1
        inicio_total = exp.inicio_anio * 12 + (inicio_mes - 1)
        if exp.actualmente:
            fin_anio, fin_mes = hoy.year, hoy.month
        elif exp.fin_anio:
            fin_anio, fin_mes = exp.fin_anio, exp.fin_mes or 12
        else:
            continue
        fin_total = fin_anio * 12 + (fin_mes - 1)
        total += max(0, fin_total - inicio_total + 1)
    return total


def _puntaje_experiencia(cargo: Cargo, experiencia_candidato: list) -> tuple[float, bool]:
    """(puntaje, si el cargo exige algún mínimo de años — "ninguna"/"hasta_1" no
    cuentan como exigencia real, igual que sin nada configurado). Si le falta, el
    puntaje es la proporción de lo que sí tiene, hasta 100."""
    anios_minimos = EXPERIENCIA_REQUERIDA_A_ANIOS_MINIMOS.get(cargo.experiencia_requerida or "ninguna", 0)
    if anios_minimos == 0:
        return 100.0, False
    anios_candidato = _meses_de_experiencia(experiencia_candidato) / 12
    return min(100.0, round(anios_candidato / anios_minimos * 100, 2)), True


def _respuesta_coincide(tipo_respuesta: str, respuesta_correcta: str, respuesta_candidato: str) -> bool:
    correcta = respuesta_correcta.strip().lower()
    dada = respuesta_candidato.strip().lower()
    if tipo_respuesta == "booleano":
        verdaderos = {"true", "sí", "si", "1", "verdadero"}
        return (correcta in verdaderos) == (dada in verdaderos)
    if tipo_respuesta == "numero":
        try:
            return float(correcta) == float(dada)
        except ValueError:
            return correcta == dada
    if tipo_respuesta == "multiple":
        # El formulario público une la selección múltiple con ", " (ver
        # `frontend/src/views/public/campos.tsx`): se compara como conjunto, sin
        # importar el orden en que se marcaron las opciones.
        return {v.strip() for v in correcta.split(",") if v.strip()} == {
            v.strip() for v in dada.split(",") if v.strip()
        }
    return correcta == dada


def _evaluar_preguntas(cargo: Cargo, respuestas_filtro: dict | None) -> tuple[float, bool, bool]:
    """Devuelve (puntaje 0-100 de las preguntas no eliminatorias, si alguna
    eliminatoria se respondió mal, si el cargo exige alguna no eliminatoria que
    cuente para el puntaje). Una pregunta sin `respuesta_correcta` configurada no se
    puede validar: no cuenta para nada, ni para el puntaje ni para si el factor está
    activo — "no lo sé" en vez de inventar, como el resto de la IA de este sistema.
    Una exigida pero sin respuesta del candidato sí cuenta en contra (no se puede
    "no responder" lo que el cargo pide)."""
    respuestas_filtro = respuestas_filtro or {}
    eliminatoria_fallada = False
    correctas = 0
    evaluadas = 0
    configuradas = 0
    for cpf in cargo.preguntas_filtro:
        pregunta = cpf.pregunta_filtro
        if not pregunta.respuesta_correcta:
            continue
        respuesta_dada = respuestas_filtro.get(str(pregunta.id))
        if pregunta.es_eliminatoria:
            if respuesta_dada and not _respuesta_coincide(
                pregunta.tipo_respuesta, pregunta.respuesta_correcta, str(respuesta_dada)
            ):
                eliminatoria_fallada = True
            continue
        configuradas += 1
        if not respuesta_dada:
            continue
        evaluadas += 1
        if _respuesta_coincide(pregunta.tipo_respuesta, pregunta.respuesta_correcta, str(respuesta_dada)):
            correctas += 1
    puntaje = (correctas / evaluadas * 100) if evaluadas else 0.0
    return puntaje, eliminatoria_fallada, configuradas > 0


def calcular_match(postulacion: Postulacion, cargo: Cargo, candidato: Postulante) -> None:
    """Calcula `match_score` y `descartado_automatico` y los deja puestos en
    `postulacion` — no hace `commit`: eso lo decide quien llama, igual que el resto
    de servicios de este módulo.

    El puntaje es el promedio ponderado de los factores que el cargo **de verdad
    exige** (educación/conocimientos académicos/experiencia/preguntas filtro no
    eliminatorias) — uno que no exige nada no puntúa 100 de relleno ni diluye a los
    que sí exige: los pesos se reparten solo entre los activos. Sin ningún factor
    activo, 100 (no hay nada que validar). Una pregunta eliminatoria mal respondida
    pisa todo eso a 0, sin importar el resto: ver el docstring del módulo."""
    puntaje_educacion, educacion_activa = _puntaje_educacion(cargo, candidato.educacion)
    puntaje_conocimientos, conocimientos_activos = _puntaje_conocimientos(cargo, candidato.educacion)
    puntaje_experiencia, experiencia_activa = _puntaje_experiencia(cargo, candidato.experiencia)
    puntaje_preguntas, eliminatoria_fallada, preguntas_activas = _evaluar_preguntas(
        cargo, postulacion.respuestas_filtro
    )

    factores = []
    if educacion_activa:
        factores.append((puntaje_educacion, PESO_EDUCACION))
    if conocimientos_activos:
        factores.append((puntaje_conocimientos, PESO_CONOCIMIENTOS))
    if experiencia_activa:
        factores.append((puntaje_experiencia, PESO_EXPERIENCIA))
    if preguntas_activas:
        factores.append((puntaje_preguntas, PESO_PREGUNTAS))

    if eliminatoria_fallada:
        puntaje_final = 0.0
    elif not factores:
        puntaje_final = 100.0
    else:
        peso_total = sum(peso for _, peso in factores)
        puntaje_final = round(sum(score * peso for score, peso in factores) / peso_total, 2)

    postulacion.match_score = puntaje_final
    postulacion.descartado_automatico = puntaje_final == 0.0
