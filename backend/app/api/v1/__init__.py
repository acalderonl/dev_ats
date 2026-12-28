from fastapi import APIRouter

from app.api.v1 import (
    archivos,
    auth,
    cargos,
    catalogos,
    competencias,
    configuracion,
    contactos,
    convocatorias,
    dashboard,
    departamentos,
    entrevistas,
    evaluaciones,
    media,
    postulaciones,
    preguntas_filtro,
    public,
    roles,
    usuarios,
    vacantes,
    verificaciones,
)

api_router = APIRouter()
api_router.include_router(auth.router, prefix="/auth", tags=["Autenticación"])
api_router.include_router(usuarios.router, prefix="/users", tags=["Usuarios"])
api_router.include_router(roles.router, prefix="/roles", tags=["Roles y permisos"])
api_router.include_router(cargos.router, prefix="/cargos", tags=["Cargos"])
api_router.include_router(catalogos.router, prefix="/catalogos", tags=["Catálogos"])
api_router.include_router(competencias.router, prefix="/competencias", tags=["Competencias"])
api_router.include_router(preguntas_filtro.router, prefix="/preguntas-filtro", tags=["Preguntas filtro"])
api_router.include_router(vacantes.router, prefix="/vacantes", tags=["Vacantes"])
api_router.include_router(convocatorias.router, prefix="/convocatorias", tags=["Convocatorias"])
api_router.include_router(public.router, prefix="/public", tags=["Portal Público"])
api_router.include_router(postulaciones.router, prefix="/postulaciones", tags=["Pipeline"])
api_router.include_router(evaluaciones.router, prefix="/postulaciones", tags=["Evaluaciones"])
api_router.include_router(verificaciones.router, prefix="/postulaciones", tags=["Verificaciones"])
api_router.include_router(entrevistas.router, prefix="/entrevistas", tags=["Entrevistas"])
api_router.include_router(contactos.router, prefix="/contactos", tags=["Contactos"])
api_router.include_router(dashboard.router, prefix="/dashboard", tags=["Dashboard"])
api_router.include_router(configuracion.router, prefix="/configuracion", tags=["Configuración"])
api_router.include_router(media.router, prefix="/media", tags=["Medios"])
api_router.include_router(archivos.router, prefix="/archivos", tags=["Archivos de candidatos"])
api_router.include_router(departamentos.router, prefix="/departamentos", tags=["Departamentos"])
