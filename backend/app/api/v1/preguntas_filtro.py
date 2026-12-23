"""Catálogo de preguntas filtro, compartido entre cargos.

El mismo problema que resuelve `competencias.py`: si cada cargo escribe sus preguntas
a mano, "¿Tienes licencia de conducir?" y "¿tiene licencia de conducir?" acaban siendo
dos preguntas distintas. Se guardan una sola vez y se atan a los cargos que las usan
(`cargo_preguntas_filtro`).

Mismas dos defensas que en competencias: `pregunta_normalizada` única, y búsqueda con
parecidos por trigramas para que se reutilice la que ya existe.
"""

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy import func, or_, select
from sqlalchemy.orm import Session

from app.core.database import get_db
from app.core.security import get_current_user, require_roles
from app.core.utils import normalizar
from app.models.pregunta_filtro import CargoPreguntaFiltro, PreguntaFiltro
from app.models.usuario import Usuario
from app.schemas.cargo import PreguntaFiltroCreate, PreguntaFiltroOut

router = APIRouter()

# Por debajo de esto dos preguntas ya no se parecen en nada útil.
UMBRAL_PARECIDO = 0.3


def _conteo_de_usos(db: Session, pregunta_filtro_id: int) -> int:
    return (
        db.scalar(
            select(func.count())
            .select_from(CargoPreguntaFiltro)
            .where(CargoPreguntaFiltro.pregunta_filtro_id == pregunta_filtro_id)
        )
        or 0
    )


@router.get("/categorias", response_model=list[str])
def listar_categorias(db: Session = Depends(get_db), _: Usuario = Depends(get_current_user)) -> list[str]:
    """Las que ya se usan en el catálogo, para elegir entre ellas en vez de escribir
    una nueva cada vez (la categoría es obligatoria al crear o editar una pregunta)."""
    return list(
        db.scalars(
            select(PreguntaFiltro.categoria).where(PreguntaFiltro.categoria.is_not(None)).distinct().order_by(PreguntaFiltro.categoria)
        ).all()
    )


@router.get("", response_model=list[PreguntaFiltroOut])
def buscar(
    q: str | None = None,
    categoria: str | None = None,
    db: Session = Depends(get_db),
    _: Usuario = Depends(get_current_user),
) -> list[PreguntaFiltroOut]:
    """Lista las preguntas del catálogo; con `q`, las que contienen o se parecen al texto.
    Con `categoria`, solo las de esa categoría (p. ej. para sugerir las ya existentes al
    elegir una categoría nueva)."""
    consulta = select(PreguntaFiltro).where(PreguntaFiltro.activo.is_(True))
    if categoria:
        consulta = consulta.where(PreguntaFiltro.categoria == categoria)

    if q and q.strip():
        objetivo = normalizar(q)
        parecido = func.similarity(PreguntaFiltro.pregunta_normalizada, objetivo)
        consulta_similitud = select(PreguntaFiltro, parecido.label("similitud")).where(PreguntaFiltro.activo.is_(True))
        if categoria:
            consulta_similitud = consulta_similitud.where(PreguntaFiltro.categoria == categoria)
        consulta = (
            consulta_similitud.where(
                or_(
                    PreguntaFiltro.pregunta_normalizada.contains(objetivo),
                    parecido > UMBRAL_PARECIDO,
                )
            )
            .order_by(
                PreguntaFiltro.pregunta_normalizada.contains(objetivo).desc(),
                parecido.desc(),
            )
            .limit(10)
        )
        filas = db.execute(consulta).all()
        return [
            PreguntaFiltroOut(
                id=p.id,
                pregunta=p.pregunta,
                tipo_respuesta=p.tipo_respuesta,
                opciones=p.opciones,
                categoria=p.categoria,
                es_eliminatoria=p.es_eliminatoria,
                respuesta_correcta=p.respuesta_correcta,
                activo=p.activo,
                usos=_conteo_de_usos(db, p.id),
                similitud=round(float(similitud), 2),
            )
            for p, similitud in filas
        ]

    preguntas = db.scalars(consulta.order_by(PreguntaFiltro.pregunta).limit(50)).all()
    return [
        PreguntaFiltroOut(
            id=p.id,
            pregunta=p.pregunta,
            tipo_respuesta=p.tipo_respuesta,
            opciones=p.opciones,
            categoria=p.categoria,
            es_eliminatoria=p.es_eliminatoria,
            respuesta_correcta=p.respuesta_correcta,
            activo=p.activo,
            usos=_conteo_de_usos(db, p.id),
        )
        for p in preguntas
    ]


@router.post("", response_model=PreguntaFiltroOut, status_code=status.HTTP_201_CREATED)
def crear(
    payload: PreguntaFiltroCreate,
    db: Session = Depends(get_db),
    _: Usuario = Depends(require_roles("super_admin", "reclutador")),
) -> PreguntaFiltroOut:
    normalizada = normalizar(payload.pregunta)[:300]

    existente = db.scalar(select(PreguntaFiltro).where(PreguntaFiltro.pregunta_normalizada == normalizada))
    if existente is not None:
        # No es un error: es la misma pregunta escrita de otra forma. Se devuelve la que
        # ya existe para que se reutilice en vez de crear una duplicada.
        return PreguntaFiltroOut(
            id=existente.id,
            pregunta=existente.pregunta,
            tipo_respuesta=existente.tipo_respuesta,
            opciones=existente.opciones,
            categoria=existente.categoria,
            es_eliminatoria=existente.es_eliminatoria,
            respuesta_correcta=existente.respuesta_correcta,
            activo=existente.activo,
            usos=_conteo_de_usos(db, existente.id),
            similitud=1.0,
        )

    pregunta = PreguntaFiltro(
        pregunta=payload.pregunta,
        pregunta_normalizada=normalizada,
        tipo_respuesta=payload.tipo_respuesta,
        opciones=payload.opciones,
        categoria=payload.categoria,
        es_eliminatoria=payload.es_eliminatoria,
        respuesta_correcta=payload.respuesta_correcta,
    )
    db.add(pregunta)
    db.commit()
    db.refresh(pregunta)
    return PreguntaFiltroOut(
        id=pregunta.id,
        pregunta=pregunta.pregunta,
        tipo_respuesta=pregunta.tipo_respuesta,
        opciones=pregunta.opciones,
        categoria=pregunta.categoria,
        es_eliminatoria=pregunta.es_eliminatoria,
        respuesta_correcta=pregunta.respuesta_correcta,
        activo=pregunta.activo,
        usos=0,
    )


@router.put("/{pregunta_filtro_id}", response_model=PreguntaFiltroOut)
def actualizar(
    pregunta_filtro_id: int,
    payload: PreguntaFiltroCreate,
    db: Session = Depends(get_db),
    _: Usuario = Depends(require_roles("super_admin", "reclutador")),
) -> PreguntaFiltroOut:
    """Cambia el texto de la pregunta (y lo demás) para todos los cargos que ya la
    usan: es del catálogo compartido, no una copia por cargo. Un cargo con vacantes
    activas sigue leyéndola en vivo —el enlace de postular no guarda una copia—, así
    que el cambio llega a quien ya tiene el enlace sin tener que volver a convocar."""
    pregunta = db.get(PreguntaFiltro, pregunta_filtro_id)
    if pregunta is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Pregunta no encontrada")

    normalizada = normalizar(payload.pregunta)[:300]
    repetida = db.scalar(
        select(PreguntaFiltro).where(
            PreguntaFiltro.pregunta_normalizada == normalizada, PreguntaFiltro.id != pregunta_filtro_id
        )
    )
    if repetida is not None:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=f"Ya existe otra pregunta igual: «{repetida.pregunta}». Úsala en vez de duplicarla.",
        )

    pregunta.pregunta = payload.pregunta
    pregunta.pregunta_normalizada = normalizada
    pregunta.tipo_respuesta = payload.tipo_respuesta
    pregunta.opciones = payload.opciones
    pregunta.categoria = payload.categoria
    pregunta.es_eliminatoria = payload.es_eliminatoria
    pregunta.respuesta_correcta = payload.respuesta_correcta
    db.commit()
    db.refresh(pregunta)
    return PreguntaFiltroOut(
        id=pregunta.id,
        pregunta=pregunta.pregunta,
        tipo_respuesta=pregunta.tipo_respuesta,
        opciones=pregunta.opciones,
        categoria=pregunta.categoria,
        es_eliminatoria=pregunta.es_eliminatoria,
        respuesta_correcta=pregunta.respuesta_correcta,
        activo=pregunta.activo,
        usos=_conteo_de_usos(db, pregunta.id),
    )


@router.delete("/{pregunta_filtro_id}", status_code=status.HTTP_204_NO_CONTENT)
def eliminar(
    pregunta_filtro_id: int,
    db: Session = Depends(get_db),
    _: Usuario = Depends(require_roles("super_admin", "reclutador")),
) -> None:
    pregunta = db.get(PreguntaFiltro, pregunta_filtro_id)
    if pregunta is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Pregunta no encontrada")

    usos = _conteo_de_usos(db, pregunta_filtro_id)
    if usos:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=f"No se puede eliminar esta pregunta: la usan {usos} cargo(s).",
        )

    db.delete(pregunta)
    db.commit()
