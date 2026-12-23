"""La cola de fondo para lo que no puede correr en el mismo request HTTP: la
importación masiva de candidatos, y el cálculo de `match_score` cuando el cargo pide
conocimientos académicos (necesita leer el CV con IA — ver `scoring_tasks`).

Redis hace de intermediario (manda las tareas) y de backend de resultados (aunque aquí
el resultado de verdad —la postulación creada, el puntaje calculado, o el error— se
guarda en Postgres; Redis solo sabe si la tarea terminó, no lo que hizo).
"""

from celery import Celery

from app.core.config import get_settings

celery_app = Celery(
    "ats",
    broker=get_settings().redis_url,
    backend=get_settings().redis_url,
    include=["app.tasks.importacion_tasks", "app.tasks.scoring_tasks"],
)

celery_app.conf.update(
    task_serializer="json",
    accept_content=["json"],
    result_serializer="json",
    # Una importación tarda lo que tarde Claude por archivo; sin esto Celery podría
    # darla por perdida y reintentarla mientras el primer intento sigue vivo.
    task_acks_late=True,
    worker_prefetch_multiplier=1,
)
