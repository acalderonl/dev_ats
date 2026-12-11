"""La cola de fondo para la importación masiva de candidatos.

Un solo propósito: leer muchos PDF/Word/foto sin bloquear la petición que los sube.
Redis hace de intermediario (manda las tareas) y de backend de resultados (aunque aquí
el resultado de verdad —la postulación creada, o el error— se guarda en Postgres vía
`ImportacionArchivo`; Redis solo sabe si la tarea terminó, no lo que hizo).
"""

from celery import Celery

from app.core.config import get_settings

celery_app = Celery(
    "ats",
    broker=get_settings().redis_url,
    backend=get_settings().redis_url,
    include=["app.tasks.importacion_tasks"],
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
