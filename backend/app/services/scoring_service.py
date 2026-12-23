"""El puntaje automático de una postulación contra lo que pide el cargo: educación
formal, experiencia, conocimientos académicos (sección «Formación» del cargo,
contrastados con IA contra el CV subido) y preguntas filtro.

El resultado final lo deja listo `calcular_match`, pero **no calcula el factor de
conocimientos académicos por su cuenta**: ese requiere leer el CV con IA
(`match_conocimientos_service`), algo que tarda segundos y cuesta dinero, así que no
puede correr en el mismo request en que alguien postula. Quien de verdad orquesta el
cálculo completo es la tarea de Celery `app.tasks.scoring_tasks.calcular_match_async`:
lee el CV, llama a la IA, y recién entonces llama a `calcular_match` de aquí con el
resultado ya en mano. Nada en este módulo hace red ni abre el archivo.

Se calcula una sola vez por postulación y se guarda en `Postulacion.match_score` (se
recalcula si vuelve a quedar en `None`, pero nunca se pisa un valor ya puesto a
mano). Si una pregunta filtro **eliminatoria** se respondió mal, `descartado_automatico`
queda en `True` — pero `match_score` ya no se fuerza a 0: queda en el promedio
ponderado del resto de factores activos (pedido explícito del dueño, 2026-12-13: un
descarte automático debe venir con una idea de qué tan lejos o cerca estaba el
candidato, no con un 0 ciego). Que quede descartado no mueve `estado_pipeline`: sigue
siendo una postulación activa que un reclutador puede mover de etapa como cualquier
otra (`pipeline_service` no sabe nada de esto). Es solo una marca para que el tablero
pueda separar "sugeridos" de "los que no son" dentro de la misma columna, sin tocar
las reglas de transición ya existentes.
"""

from __future__ import annotations

from datetime import date

from app.models.cargo import Cargo
from app.models.postulacion import Postulacion
from app.models.postulante import Postulante
from app.schemas.match_conocimientos import ConocimientoEvaluado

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

# Pedido explícito del dueño (2026-12-13): educación formal y experiencia son dos
# métricas separadas, no una sola repartida a medias.
PESO_EDUCACION = 0.10
PESO_EXPERIENCIA = 0.10
# Conocimientos académicos: lo que pide el cargo en «Formación» (`Cargo.competencias`,
# tipo `academico`), contrastado con IA contra el CV. Requeridos y deseados cuentan
# igual (pedido explícito): no hay bonus ni penalización distinta por esa marca.
PESO_CONOCIMIENTOS = 0.30
PESO_PREGUNTAS = 0.20
# Preguntas filtro eliminatorias: si todas las configuradas se respondieron bien (o
# no hay ninguna), este factor suma sus puntos como cualquier otro. Si alguna falló,
# se excluye del promedio en vez de aportar 0 — ver `calcular_match`.
PESO_ELIMINATORIAS = 0.30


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


def _puntaje_conocimientos(cargo: Cargo, resultados_ia: list[ConocimientoEvaluado] | None) -> tuple[float, bool]:
    """(puntaje, si el cargo pide algún conocimiento académico en «Formación»).

    `resultados_ia` es lo que ya calculó `match_conocimientos_service.evaluar` (desde
    la tarea de Celery) para los conocimientos de este cargo — esta función no llama
    a ninguna IA, solo cuenta cuántos de los que pide el cargo vinieron marcados
    `encontrado=True`. `None` significa que no se pudo evaluar (sin IA configurada, o
    la llamada falló): el factor queda inactivo, igual que un cargo que no pide
    ninguno — no se puede penalizar ni premiar lo que no se pudo comprobar."""
    requeridos = [cc.competencia.nombre for cc in cargo.competencias if cc.competencia.tipo == "academico"]
    if not requeridos:
        return 100.0, False
    if resultados_ia is None:
        return 0.0, False

    encontrados = {_normalizar_texto(r.nombre): r.encontrado for r in resultados_ia}
    coincidencias = sum(1 for nombre in requeridos if encontrados.get(_normalizar_texto(nombre)))
    return round(coincidencias / len(requeridos) * 100, 2), True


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


def _eliminatorias(cargo: Cargo, respuestas_filtro: dict) -> tuple[float, bool, bool]:
    """(puntaje 0-100 de las eliminatorias configuradas, si el cargo tiene alguna que
    cuente, si alguna se respondió mal). Igual que las preguntas normales, una
    eliminatoria exigida pero sin responder cuenta en contra del puntaje — pero no
    dispara el descarte: eso solo lo hace una respuesta explícitamente incorrecta
    (`fallada`), que además excluye este factor del promedio en `calcular_match` en
    vez de aportar su puntaje."""
    configuradas = 0
    correctas = 0
    fallada = False
    for cpf in cargo.preguntas_filtro:
        pregunta = cpf.pregunta_filtro
        if not pregunta.es_eliminatoria or not pregunta.respuesta_correcta:
            continue
        configuradas += 1
        respuesta_dada = respuestas_filtro.get(str(pregunta.id))
        if not respuesta_dada:
            continue
        if _respuesta_coincide(pregunta.tipo_respuesta, pregunta.respuesta_correcta, str(respuesta_dada)):
            correctas += 1
        else:
            fallada = True
    puntaje = (correctas / configuradas * 100) if configuradas else 0.0
    return puntaje, configuradas > 0, fallada


def _puntaje_preguntas_normales(cargo: Cargo, respuestas_filtro: dict) -> tuple[float, bool]:
    """Devuelve (puntaje 0-100 de las preguntas **no eliminatorias**, si el cargo
    exige alguna que cuente para el puntaje). Una pregunta sin `respuesta_correcta`
    configurada no se puede validar: no cuenta para nada, ni para el puntaje ni para
    si el factor está activo — "no lo sé" en vez de inventar, como el resto de la IA
    de este sistema. Una exigida pero sin respuesta del candidato sí cuenta en contra
    (no se puede "no responder" lo que el cargo pide)."""
    correctas = 0
    evaluadas = 0
    configuradas = 0
    for cpf in cargo.preguntas_filtro:
        pregunta = cpf.pregunta_filtro
        if pregunta.es_eliminatoria or not pregunta.respuesta_correcta:
            continue
        configuradas += 1
        respuesta_dada = respuestas_filtro.get(str(pregunta.id))
        if not respuesta_dada:
            continue
        evaluadas += 1
        if _respuesta_coincide(pregunta.tipo_respuesta, pregunta.respuesta_correcta, str(respuesta_dada)):
            correctas += 1
    puntaje = (correctas / evaluadas * 100) if evaluadas else 0.0
    return puntaje, configuradas > 0


def calcular_match(
    postulacion: Postulacion,
    cargo: Cargo,
    candidato: Postulante,
    resultados_conocimientos: list[ConocimientoEvaluado] | None = None,
) -> None:
    """Calcula `match_score` y `descartado_automatico` y los deja puestos en
    `postulacion` — no hace `commit`: eso lo decide quien llama, igual que el resto
    de servicios de este módulo.

    El puntaje es el promedio ponderado de los factores que el cargo **de verdad
    exige** (educación / experiencia / conocimientos académicos / preguntas filtro no
    eliminatorias / preguntas filtro eliminatorias) — uno que no exige nada no puntúa
    100 de relleno ni diluye a los que sí exige: los pesos se reparten solo entre los
    activos. Sin ningún factor activo, 100 (no hay nada que validar).

    Una eliminatoria mal respondida **no** pisa todo a 0: se excluye del promedio
    (igual que un factor inactivo) y el resto de factores activos deciden el puntaje
    final, para que `descartado_automatico=True` venga con una idea de qué tan cerca
    o lejos estaba el candidato, no con un 0 ciego — pedido explícito del dueño,
    2026-12-13."""
    puntaje_educacion, educacion_activa = _puntaje_educacion(cargo, candidato.educacion)
    puntaje_experiencia, experiencia_activa = _puntaje_experiencia(cargo, candidato.experiencia)
    puntaje_conocimientos, conocimientos_activos = _puntaje_conocimientos(cargo, resultados_conocimientos)
    respuestas_filtro = postulacion.respuestas_filtro or {}
    puntaje_preguntas, preguntas_activas = _puntaje_preguntas_normales(cargo, respuestas_filtro)
    puntaje_eliminatorias, eliminatoria_activa, eliminatoria_fallada = _eliminatorias(cargo, respuestas_filtro)

    factores = []
    if educacion_activa:
        factores.append((puntaje_educacion, PESO_EDUCACION))
    if experiencia_activa:
        factores.append((puntaje_experiencia, PESO_EXPERIENCIA))
    if conocimientos_activos:
        factores.append((puntaje_conocimientos, PESO_CONOCIMIENTOS))
    if preguntas_activas:
        factores.append((puntaje_preguntas, PESO_PREGUNTAS))
    if eliminatoria_activa and not eliminatoria_fallada:
        factores.append((puntaje_eliminatorias, PESO_ELIMINATORIAS))

    if not factores:
        # Sin nada más que validar: si la eliminatoria falló, 0 (no hay con qué
        # matizarlo); si no falló (o no había ninguna), 100, como antes.
        puntaje_final = 0.0 if eliminatoria_fallada else 100.0
    else:
        peso_total = sum(peso for _, peso in factores)
        puntaje_final = round(sum(score * peso for score, peso in factores) / peso_total, 2)

    postulacion.match_score = puntaje_final
    postulacion.descartado_automatico = eliminatoria_fallada
