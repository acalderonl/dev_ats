from datetime import datetime, timezone

from fastapi import APIRouter, Depends, File, Form, HTTPException, UploadFile, status
from sqlalchemy import select
from sqlalchemy.orm import Session, selectinload

from app.core.database import get_db
from app.core.limites import limitar
from app.models.cargo import Cargo
from app.models.cargo_educacion import CargoAreaAcademica, CargoNivelEducacion, CargoTitulo
from app.models.competencia import CargoCompetencia
from app.models.convocatoria import Convocatoria
from app.models.pregunta_filtro import CargoPreguntaFiltro, PreguntaFiltro
from app.models.postulacion import Postulacion
from app.models.postulante import Postulante
from app.models.postulante_perfil import (
    PostulanteEducacion,
    PostulanteExperiencia,
    PostulanteFormacionComplementaria,
    PostulanteIdioma,
)
from app.models.vacante import Vacante
from app.schemas.cargo import (
    CompetenciaDelCargoOut,
    ItemDeEducacionOut,
    NivelDelCargoOut,
    PreguntaFiltroOut,
)
from app.schemas.postulante import ArchivoSubido, CvParseadoOut, PostularRequest, PostulanteOut
from app.schemas.cv_extraido import CvExtraidoOut
from app.schemas.titulo import CertificadoDeTitulo, ValidacionDeTituloOut
from app.schemas.vacante import VacanteListaPublicaOut, VacantePublicaOut
from app.services import (
    almacenamiento_service,
    configuracion_service,
    extraccion_cv_service,
    scoring_service,
    titulo_senescyt_service,
)
from app.services.cv_parser_service import parse_cv_upload
from app.tasks import scoring_tasks

router = APIRouter()


def _campos_segun_visibilidad(vacante: Vacante) -> dict:
    """Las condiciones de la vacante, ocultando las que no se marcaron para la
    publicación. El dato sigue existiendo para el equipo interno (`/vacantes`); esto
    es solo lo que se enseña hacia afuera."""
    visibles = vacante.campos_visibles or {}
    jornada_visible = visibles.get("jornada", True)
    return {
        "remuneracion": vacante.remuneracion if visibles.get("remuneracion", True) else None,
        "hora_entrada": vacante.hora_entrada if jornada_visible else None,
        "hora_salida": vacante.hora_salida if jornada_visible else None,
        "tipo_contrato": (
            vacante.tipo_contrato.nombre if visibles.get("tipo_contrato", True) and vacante.tipo_contrato else None
        ),
        # Cada campo personalizado decide por su cuenta si sale: no hay un interruptor
        # único para todos, porque se inventan uno por uno.
        "campos_personalizados": [c for c in vacante.campos_personalizados or [] if c.get("visible", True)],
    }


def _listar_vacantes(db: Session, *, visible_interna: bool) -> list[VacanteListaPublicaOut]:
    """Una tarjeta por vacante con convocatoria abierta y vigente. Mismas reglas que
    `/vacantes/{slug}` —activa, sin vencer— pero para todas a la vez. Lo único que
    cambia entre el portal público y el interno es qué columna de visibilidad mira.
    """
    ahora = datetime.now(timezone.utc)
    columna_de_visibilidad = Vacante.visible_interna if visible_interna else Vacante.visible_publica
    convocatorias = db.scalars(
        select(Convocatoria)
        .join(Vacante)
        .options(
            selectinload(Convocatoria.vacante).selectinload(Vacante.cargo).selectinload(Cargo.departamento),
            selectinload(Convocatoria.vacante).selectinload(Vacante.tipo_contrato),
        )
        .where(
            Convocatoria.estado == "abierta",
            Convocatoria.fecha_limite >= ahora,
            Vacante.activa,
            columna_de_visibilidad.is_(True),
        )
        .order_by(Convocatoria.creado_en.desc())
    ).all()

    return [
        VacanteListaPublicaOut(
            id=c.id,
            vacante_id=c.vacante_id,
            titulo=c.vacante.titulo,
            slug=c.slug,
            fecha_limite=c.fecha_limite,
            cargo_nombre=c.vacante.cargo.nombre,
            departamento=c.vacante.cargo.departamento.nombre,
            **_campos_segun_visibilidad(c.vacante),
        )
        for c in convocatorias
    ]


@router.get(
    "/vacantes",
    response_model=list[VacanteListaPublicaOut],
    dependencies=[Depends(limitar("consulta"))],
)
def listar_vacantes_publicas(db: Session = Depends(get_db)) -> list[VacanteListaPublicaOut]:
    """El listado de la landing, antes del login: vacantes públicas."""
    return _listar_vacantes(db, visible_interna=False)


@router.get(
    "/vacantes/internas",
    response_model=list[VacanteListaPublicaOut],
    dependencies=[Depends(limitar("consulta"))],
)
def listar_vacantes_internas(correo: str, db: Session = Depends(get_db)) -> list[VacanteListaPublicaOut]:
    """Las vacantes internas, detrás de una valla de correo institucional.

    No es una sesión: es un filtro de un solo dato, pensado para que alguien de la
    institución encuentre el portal interno sin tener que darle de alta una cuenta.
    El dominio exigido es el mismo que ya se configura en Configuración →
    «Dominios corporativos» (el que decide a quién se le manda una vacante interna
    por correo): un solo lugar para la misma regla, no dos que se puedan desalinear.
    """
    dominios = configuracion_service.dominios_corporativos(db)
    if not dominios:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Todavía no hay dominios corporativos configurados. Avisa a Recursos Humanos.",
        )

    dominio_del_correo = correo.strip().lower().rsplit("@", 1)[-1] if "@" in correo else ""
    if not dominio_del_correo or dominio_del_correo not in dominios:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Ese correo no pertenece a la institución. No puedes ver las vacantes internas.",
        )

    return _listar_vacantes(db, visible_interna=True)


def _get_convocatoria_activa_or_410(db: Session, slug: str) -> Convocatoria:
    """La convocatoria del enlace, si sigue recibiendo gente.

    El slug es de la convocatoria, no de la vacante: así se sabe a cuál de las rondas
    se postuló alguien. Las condiciones del puesto se leen de `convocatoria.vacante`.
    """
    convocatoria = db.scalar(
        select(Convocatoria)
        .options(
            selectinload(Convocatoria.vacante).selectinload(Vacante.cargo).selectinload(Cargo.departamento),
            selectinload(Convocatoria.vacante)
            .selectinload(Vacante.cargo)
            .selectinload(Cargo.niveles_educacion)
            .selectinload(CargoNivelEducacion.nivel),
            selectinload(Convocatoria.vacante)
            .selectinload(Vacante.cargo)
            .selectinload(Cargo.titulos)
            .selectinload(CargoTitulo.titulo),
            selectinload(Convocatoria.vacante)
            .selectinload(Vacante.cargo)
            .selectinload(Cargo.areas_academicas)
            .selectinload(CargoAreaAcademica.area),
            selectinload(Convocatoria.vacante)
            .selectinload(Vacante.cargo)
            .selectinload(Cargo.competencias)
            .selectinload(CargoCompetencia.competencia),
            selectinload(Convocatoria.vacante).selectinload(Vacante.tipo_contrato),
        )
        .where(Convocatoria.slug == slug)
    )
    if convocatoria is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Vacante no encontrada")

    fecha_limite = convocatoria.fecha_limite
    if fecha_limite.tzinfo is None:
        fecha_limite = fecha_limite.replace(tzinfo=timezone.utc)

    if convocatoria.estado != "abierta" or fecha_limite < datetime.now(timezone.utc):
        raise HTTPException(
            status_code=status.HTTP_410_GONE,
            detail="Esta vacante ha expirado. Visita nuestras vacantes para ver qué hay disponible.",
        )
    # No existe para nadie que no entre por un canal donde se la muestra: ni pública
    # ni interna, aunque esté abierta y alguien tenga el enlace. Basta con uno de los
    # dos — el portal interno ya filtró por `visible_interna` antes de dar este slug,
    # igual que el público filtra por `visible_publica`; aquí solo se confirma que
    # sigue siendo visible por al menos un canal, no por cuál se llegó.
    if not (convocatoria.vacante.visible_publica or convocatoria.vacante.visible_interna):
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Vacante no encontrada")
    if not convocatoria.vacante.activa:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Vacante no encontrada",
        )
    return convocatoria


def _es_canal_interno(vacante: Vacante, canal: str | None) -> bool:
    """Si quien mira o postula llegó por el portal interno.

    Una vacante "mixta" (pública + interna) comparte el mismo slug entre los dos
    públicos: lo único que los distingue es el `canal=interno` que agrega el portal
    interno a su propio enlace. Una puramente interna no tiene esa ambigüedad:
    cualquiera con su enlace ya pasó por el portal interno para conseguirlo."""
    return vacante.visible_interna and (canal == "interno" or not vacante.visible_publica)


def _exige_titulo_senescyt(cargo: Cargo) -> bool:
    """Si el documento de educación que pide el cargo tiene que ser el certificado oficial."""
    return any(
        n.requiere_documento and titulo_senescyt_service.nivel_tiene_registro(n.nivel.nombre)
        for n in cargo.niveles_educacion
    )


@router.get(
    "/vacantes/{slug}",
    response_model=VacantePublicaOut,
    dependencies=[Depends(limitar("consulta"))],
)
def obtener_vacante_publica(slug: str, canal: str | None = None, db: Session = Depends(get_db)) -> VacantePublicaOut:
    convocatoria = _get_convocatoria_activa_or_410(db, slug)
    vacante = convocatoria.vacante
    preguntas = db.scalars(
        select(PreguntaFiltro)
        .join(CargoPreguntaFiltro, CargoPreguntaFiltro.pregunta_filtro_id == PreguntaFiltro.id)
        .where(CargoPreguntaFiltro.cargo_id == vacante.cargo_id, PreguntaFiltro.activo.is_(True))
        .order_by(CargoPreguntaFiltro.orden)
    ).all()
    return VacantePublicaOut(
        id=convocatoria.id,
        vacante_id=vacante.id,
        numero=convocatoria.numero,
        titulo=vacante.titulo,
        slug=convocatoria.slug,
        fecha_limite=convocatoria.fecha_limite,
        cargo_nombre=vacante.cargo.nombre,
        departamento=vacante.cargo.departamento.nombre,
        visible_interna=vacante.visible_interna,
        # Lo exclusivo de interno no se entrega por el canal público: ni siquiera viaja
        # en la respuesta, no solo se oculta en pantalla.
        preguntas_video=vacante.preguntas_video if _es_canal_interno(vacante, canal) else [],
        **_campos_segun_visibilidad(vacante),
        preguntas_filtro=[PreguntaFiltroOut.model_validate(p) for p in preguntas],
        cargo_mision=vacante.cargo.mision,
        cargo_actividades=vacante.cargo.actividades,
        niveles_educacion=[
            NivelDelCargoOut(
                nivel_id=n.nivel_id,
                estado=n.estado,
                requiere_documento=n.requiere_documento,
                nombre=n.nivel.nombre,
            )
            for n in vacante.cargo.niveles_educacion
        ],
        exige_titulo_senescyt=_exige_titulo_senescyt(vacante.cargo),
        titulos=[ItemDeEducacionOut(id=t.titulo_id, nombre=t.titulo.nombre) for t in vacante.cargo.titulos],
        areas_academicas=[
            ItemDeEducacionOut(id=a.area_id, nombre=a.area.nombre) for a in vacante.cargo.areas_academicas
        ],
        experiencia_requerida=vacante.cargo.experiencia_requerida,
        experiencia_empresas_similares=vacante.cargo.experiencia_empresas_similares,
        experiencia_cargos_similares=vacante.cargo.experiencia_cargos_similares,
        experiencia_interna_otros_cargos=vacante.cargo.experiencia_interna_otros_cargos,
        competencias=[
            CompetenciaDelCargoOut(
                competencia_id=cc.competencia_id,
                requerido=cc.requerido,
                deseado=cc.deseado,
                nombre=cc.competencia.nombre,
                tipo=cc.competencia.tipo,
            )
            for cc in vacante.cargo.competencias
        ],
    )


@router.post(
    "/parse-cv",
    response_model=CvParseadoOut,
    dependencies=[Depends(limitar("leer_cv"))],
)
async def parsear_cv(file: UploadFile = File(...)) -> CvParseadoOut:
    """Extracción básica. Se mantiene para no romper a quien ya la use."""
    return await parse_cv_upload(file)


@router.post(
    "/leer-cv",
    response_model=CvExtraidoOut,
    dependencies=[Depends(limitar("leer_cv"))],
)
async def leer_cv(file: UploadFile = File(...), db: Session = Depends(get_db)) -> CvExtraidoOut:
    """Guarda el CV y devuelve los campos del formulario de postulación.

    Sin autenticación porque la usa el candidato antes de existir en el sistema. El
    tope de tamaño y de formato lo aplica el propio servicio.

    Se guarda en la misma subida: pedir el archivo dos veces —una para entenderlo y
    otra para conservarlo— haría al candidato subirlo dos veces, y la segunda cuesta
    otra llamada de pago.

    Se lee **antes** de guardar. Al revés, un archivo que el lector rechaza (un `.doc`
    antiguo, uno que pasa del tamaño) ya habría dejado su copia en el volumen sin que
    ninguna ficha llegue nunca a apuntar a ella.
    """
    extraido = await extraccion_cv_service.leer_cv(db, file)
    await file.seek(0)
    extraido.cv_documento_url = await almacenamiento_service.guardar_cv(file)
    return extraido


@router.post(
    "/foto",
    response_model=ArchivoSubido,
    dependencies=[Depends(limitar("subir_archivo"))],
)
async def subir_foto(file: UploadFile = File(...)) -> ArchivoSubido:
    """Guarda la foto del candidato.

    La URL que devuelve **no se abre sin sesión**: la foto es un dato personal y vive
    en la carpeta privada. El candidato ve la suya del archivo que acaba de elegir,
    sin pedirla de vuelta.
    """
    return ArchivoSubido(url=await almacenamiento_service.guardar_foto_de_candidato(file))


@router.post(
    "/adjunto",
    response_model=ArchivoSubido,
    dependencies=[Depends(limitar("subir_archivo"))],
)
async def subir_adjunto(file: UploadFile = File(...)) -> ArchivoSubido:
    """Guarda el certificado o respaldo de una formación complementaria.

    Mismo camino que el CV (PDF, DOCX, JPG o PNG; dato personal, pide sesión para
    leerse): un certificado no deja de ser un documento del candidato solo porque no
    sea el currículum.
    """
    return ArchivoSubido(url=await almacenamiento_service.guardar_cv(file))


@router.post(
    "/validar-titulo",
    response_model=ValidacionDeTituloOut,
    dependencies=[Depends(limitar("validar_titulo"))],
)
def validar_titulo(file: UploadFile = File(...), cedula: str = Form(...)) -> ValidacionDeTituloOut:
    """Dice si el archivo es el certificado de título del portal oficial y es de quien
    postula. Solo se guarda si lo es.

    La cédula va en el cuerpo y no en la URL: es un dato personal y las URL acaban en
    los registros del servidor. Sin `async` a propósito: leer el PDF ocupa la CPU cerca
    de un segundo, y así corre en otro hilo sin frenar al resto.
    """
    contenido = file.file.read(titulo_senescyt_service.MAXIMO_BYTES + 1)
    try:
        certificado = titulo_senescyt_service.validar(contenido, cedula=cedula)
    except titulo_senescyt_service.TituloNoValido as error:
        return ValidacionDeTituloOut(valido=False, motivo=error.motivo, mensaje=str(error))
    return ValidacionDeTituloOut(
        valido=True,
        mensaje="Es el certificado oficial y coincide con tu número de identificación.",
        url=almacenamiento_service.guardar_pdf_de_candidato(contenido),
        titulos=certificado.titulos,
    )


@router.post(
    "/video-respuesta",
    response_model=ArchivoSubido,
    dependencies=[Depends(limitar("subir_archivo"))],
)
async def subir_video_respuesta(file: UploadFile = File(...)) -> ArchivoSubido:
    """Guarda una videorespuesta del paso 4 (solo vacantes internas).

    La duración (tope de 60 segundos) la corta el propio navegador al grabar; aquí
    solo se valida el tipo real y el peso, por si alguien manda un archivo armado a
    mano en vez de uno grabado de verdad.
    """
    return ArchivoSubido(url=await almacenamiento_service.guardar_video_de_postulante(file))


def _nivel_mas_alto(educacion: list) -> str | None:
    """El nivel de estudios más alto de la lista, para el filtro de contactos.

    Es un resumen denormalizado: la verdad está en `postulante_educacion`. Se calcula
    al crear la ficha porque el directorio filtra por él en cada búsqueda y bajar a la
    tabla cada vez saldría más caro que mantener esta copia.
    """
    orden = ["Secundaria", "Técnico", "Universitario", "Máster", "Posgrado", "Doctorado"]
    niveles = [e.nivel_estudio for e in educacion if e.nivel_estudio]
    if not niveles:
        return None
    conocidos = [n for n in niveles if n in orden]
    return max(conocidos, key=orden.index) if conocidos else niveles[0]


def _crear_postulante(payload: PostularRequest) -> Postulante:
    """Arma la ficha con sus tres listas. El orden de cada lista es el que llegó."""
    postulante = Postulante(
        nombres=payload.nombres,
        apellidos=payload.apellidos,
        cedula=payload.cedula,
        email=payload.email,
        tipo_documento=payload.tipo_documento,
        fecha_nacimiento=payload.fecha_nacimiento,
        genero=payload.genero,
        nacionalidad=payload.nacionalidad,
        foto_url=payload.foto_url,
        telefono_codigo_pais=payload.telefono_codigo_pais,
        telefono=payload.telefono,
        telefono_tipo=payload.telefono_tipo,
        pais_residencia=payload.pais_residencia,
        provincia=payload.provincia,
        localidad=payload.localidad,
        nivel_instruccion=payload.nivel_instruccion or _nivel_mas_alto(payload.educacion),
        estudios_secundarios_completos=payload.estudios_secundarios_completos,
        linkedin_url=payload.linkedin_url,
        otras_redes=[r.model_dump() for r in payload.otras_redes],
        expectativas=payload.expectativas,
        cv_documento_url=payload.cv_documento_url,
        edad=payload.edad,
        origen_datos=payload.origen_datos,
        # Se guarda cuándo, no solo que sí: sin la fecha no se puede demostrar qué
        # versión de la política aceptó.
        acepto_privacidad_en=datetime.now(timezone.utc),
    )
    postulante.educacion = [PostulanteEducacion(orden=i, **e.model_dump()) for i, e in enumerate(payload.educacion)]
    postulante.idiomas = [PostulanteIdioma(orden=i, **i_.model_dump()) for i, i_ in enumerate(payload.idiomas)]
    postulante.experiencia = [
        PostulanteExperiencia(orden=i, **e.model_dump()) for i, e in enumerate(payload.experiencia)
    ]
    postulante.formacion_complementaria = [
        PostulanteFormacionComplementaria(orden=i, **f.model_dump())
        for i, f in enumerate(payload.formacion_complementaria)
    ]
    return postulante


def _certificado_validado(url: str, cedula: str) -> CertificadoDeTitulo:
    """Vuelve a validar el archivo guardado. Lo que mandó el navegador no sirve de prueba:
    la URL puede ser de cualquier archivo y la cédula pudo cambiar después de subirlo."""
    try:
        contenido = almacenamiento_service.leer_archivo_de_candidato(url.rsplit("/", 1)[-1])
        return titulo_senescyt_service.validar(contenido, cedula=cedula)
    except titulo_senescyt_service.TituloNoValido as error:
        detalle = f"Certificado de título: {error}"
    except HTTPException:
        detalle = "No encontramos tu certificado de título. Vuelve a subirlo."
    raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_ENTITY, detail=detalle)


@router.post(
    "/vacantes/{slug}/postular",
    response_model=PostulanteOut,
    status_code=status.HTTP_201_CREATED,
    dependencies=[Depends(limitar("postular"))],
)
def postular(slug: str, payload: PostularRequest, db: Session = Depends(get_db)) -> PostulanteOut:
    convocatoria = _get_convocatoria_activa_or_410(db, slug)

    requiere_documento_educacion = any(n.requiere_documento for n in convocatoria.vacante.cargo.niveles_educacion)
    if requiere_documento_educacion and not payload.documento_nivel_educacion_url:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="Esta vacante exige subir el documento que respalda tu nivel de educación",
        )

    certificado = (
        _certificado_validado(payload.documento_nivel_educacion_url, payload.cedula)
        if _exige_titulo_senescyt(convocatoria.vacante.cargo)
        else None
    )

    postulante = db.scalar(select(Postulante).where(Postulante.cedula == payload.cedula))
    if postulante is None:
        postulante = _crear_postulante(payload)
        db.add(postulante)
        db.flush()
    else:
        # Una vez por convocatoria (decisión del dueño): quien no quedó en una ronda
        # puede volver a intentarlo en la siguiente, pero no duplicarse en la misma.
        repetida = db.scalar(
            select(Postulacion).where(
                Postulacion.convocatoria_id == convocatoria.id, Postulacion.postulante_id == postulante.id
            )
        )
        if repetida is not None:
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail=(
                    "Ya te postulaste a esta convocatoria. "
                    "Si el puesto se vuelve a convocar, podrás hacerlo de nuevo."
                ),
            )

    postulacion = Postulacion(
        convocatoria_id=convocatoria.id,
        postulante_id=postulante.id,
        respuestas_filtro=payload.respuestas_filtro,
        video_respuestas=[v.model_dump() for v in payload.video_respuestas],
        documento_nivel_educacion_url=payload.documento_nivel_educacion_url,
        titulo_senescyt=certificado.model_dump() if certificado else None,
        # El paso de autorización manual quedó anulado (decisión del dueño,
        # 2026-12-11): toda postulación entra directo al pipeline, ya revisada.
        estado_pipeline="postulacion_revisada",
        origen=payload.origen,
        es_interna=_es_canal_interno(convocatoria.vacante, payload.canal),
    )
    # Educación, experiencia, preguntas filtro y eliminatorias no necesitan IA: se
    # calculan ya mismo, para que el reclutador no vea la postulación "en blanco".
    # Conocimientos académicos queda sin resultado (`None`, inactivo) hasta que la
    # tarea de Celery lea el CV con IA y recalcule — eso sí puede tardar lo que tarde
    # ese proveedor, y no puede pasar en el mismo request del formulario público.
    scoring_service.calcular_match(postulacion, cargo=convocatoria.vacante.cargo, candidato=postulante)
    db.add(postulacion)
    db.commit()
    db.refresh(postulante)
    if any(cc.competencia.tipo == "academico" for cc in convocatoria.vacante.cargo.competencias):
        scoring_tasks.encolar_match(postulacion.id)
    return postulante
