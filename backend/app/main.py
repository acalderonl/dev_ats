from contextlib import asynccontextmanager

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from app.api.v1 import api_router
from app.api.v1 import compartir
from app.core.config import get_settings
from app.core.database import SessionLocal
from app.seed import run_seed
from app.seed_permisos import sembrar_permisos

settings = get_settings()


@asynccontextmanager
async def lifespan(app: FastAPI):
    db = SessionLocal()
    try:
        run_seed(db)
        # Después del seed: necesita que los roles existan para asignarles la plantilla.
        sembrar_permisos(db)
    finally:
        db.close()
    yield


app = FastAPI(title="ANAI - Seleccion de personal", version="1.0.0", lifespan=lifespan)

# En producción los orígenes salen solo de FRONTEND_ORIGIN; en desarrollo se añade
# localhost para no tener que configurarlo. Ver `Settings.origenes_permitidos`.
app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.origenes_permitidos(),
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

@app.middleware("http")
async def sin_cache_en_la_api(request, call_next):
    """Nada de lo que sirve la API se guarda en caché: ni el navegador, ni un proxy
    de por medio, ni Cloudflare si algún día deja de estar en modo "solo DNS".

    Lo que motivó esto: una vacante que ya no estaba vencida seguía mostrando "ha
    expirado" después de desplegar el arreglo, porque la respuesta anterior (un 410
    de verdad, de antes del despliegue) quedó guardada en el camino. Una API que
    cambia con cada postulación no debería poder quedarse vieja en ningún punto
    entre el servidor y la pantalla.
    """
    response = await call_next(request)
    response.headers["Cache-Control"] = "no-store"
    return response


app.include_router(api_router, prefix="/api/v1")

# Fuera de /api/v1 a proposito: es una URL que se pega en LinkedIn o se manda por
# WhatsApp, y "/compartir/analista-de-reclutamiento" se lee mejor que una ruta de API.
app.include_router(compartir.router, prefix="/compartir", tags=["Compartir"])


@app.get("/health")
def health_check() -> dict[str, str]:
    return {"status": "ok"}
