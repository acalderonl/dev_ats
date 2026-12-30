export type RolNombre = 'super_admin' | 'reclutador' | 'entrevistador'

export interface Usuario {
  id: string
  email: string
  nombres: string
  apellidos: string
  rol: RolNombre
  activo: boolean
  creado_en: string
}

export interface Actividad {
  texto: string
  favorita: boolean
}

/** Tramos de la barra de experiencia; el orden es el que se dibuja. */
export type ExperienciaRequerida = 'ninguna' | 'hasta_1' | '1_a_3' | '3_a_5' | 'mas_de_5'

export const EXPERIENCIA_TRAMOS: { valor: ExperienciaRequerida; etiqueta: string }[] = [
  { valor: 'ninguna', etiqueta: '0 años' },
  { valor: 'hasta_1', etiqueta: '1 año o menos' },
  { valor: '1_a_3', etiqueta: '1 a 3 años' },
  { valor: '3_a_5', etiqueta: '3 a 5 años' },
  { valor: 'mas_de_5', etiqueta: '5 años en adelante' },
]

export type TipoCompetencia = 'academico' | 'blanda'

export interface Competencia {
  id: number
  nombre: string
  tipo: TipoCompetencia
  activo: boolean
  /** En cuántos cargos se usa ya: ayuda a reutilizar la establecida en vez de crear otra. */
  usos: number
  /** 0 a 1. Solo llega al buscar: cuánto se parece a lo escrito. */
  similitud: number | null
}

export interface CompetenciaDelCargo {
  competencia_id: number
  nombre: string
  tipo: TipoCompetencia
  requerido: boolean
  deseado: boolean
}

/** Unidad organizativa. Un cargo pertenece a exactamente uno. */
export interface Departamento {
  id: number
  nombre: string
  descripcion: string | null
  activo: boolean
  /** «Sin asignar»: no se renombra ni se desactiva; es donde caen los cargos huérfanos. */
  es_sistema: boolean
  /** Cuántos cargos cuelgan de él. */
  cargos: number
}

export interface Cargo {
  id: number
  nombre_id: number
  nombre: string
  departamento_id: number
  departamento: string
  tiene_personal_a_cargo: boolean
  clasificacion_id: number | null
  clasificacion: string | null
  mision: string | null
  actividades: Actividad[]
  niveles_educacion: NivelDelCargo[]
  titulos: ItemDeEducacion[]
  areas_academicas: ItemDeEducacion[]
  experiencia_requerida: ExperienciaRequerida | null
  experiencia_empresas_similares: boolean
  experiencia_cargos_similares: boolean
  experiencia_interna_otros_cargos: boolean
  competencias: CompetenciaDelCargo[]
  preguntas_filtro: PreguntaFiltro[]
  activo: boolean
}

/** Los catálogos que alimentan los selectores de los formularios. */
export type CatalogoTipo =
  | 'nombres-cargo'
  | 'clasificaciones'
  | 'niveles-educacion'
  | 'titulos'
  | 'areas-academicas'
  | 'tipos-contrato'

/** Si el nivel de educación se exige terminado o basta con estar cursándolo. */
export type EstadoEducacion = 'completa' | 'en_curso'

/** Tope de la sección 4: como mucho dos niveles, dos títulos y dos áreas por cargo. */
export const MAXIMO_EDUCACION = 2

/** Un nivel exigido por el cargo, con su propio estado. */
export interface NivelDelCargo {
  nivel_id: number
  estado: EstadoEducacion
  /** Si está activo, el formulario público exige subir el documento que respalda
   *  este nivel (un solo campo por vacante, no uno por nivel). */
  requiere_documento: boolean
  nombre: string
}

/** Un título o un área ya elegidos por el cargo. */
export interface ItemDeEducacion {
  id: number
  nombre: string
}

export interface CatalogoItem {
  id: number
  nombre: string
  activo: boolean
  /** Si algún cargo lo usa; la UI lo necesita para no ofrecer un borrado que el backend rechaza. */
  en_uso: boolean
}

export type TipoRespuesta = 'multiple' | 'unica' | 'texto' | 'booleano' | 'numero'

/** Una pregunta filtro del catálogo compartido: se escribe una vez y se ata a los
 *  cargos que la usan (igual que una `Competencia`). */
export interface PreguntaFiltro {
  id: number
  pregunta: string
  tipo_respuesta: TipoRespuesta
  opciones: string[] | null
  categoria: string | null
  es_eliminatoria: boolean
  respuesta_correcta: string | null
  activo: boolean
  /** En cuántos cargos se usa ya: ayuda a reutilizar la establecida en vez de crear otra. */
  usos: number
  /** 0 a 1. Solo llega al buscar: cuánto se parece a lo escrito. */
  similitud: number | null
}

/** El estado del ciclo: de la convocatoria, no de la vacante. */
export type EstadoVacante = "borrador" | "abierta" | "cerrada"
/** "compartido" no es "publicado": al abrir el compositor entregamos el contenido,
 *  pero quien pulsa Publicar es la persona y el sistema no puede saberlo. Sin
 *  "programado": prometía publicar solo a una hora y nada lo hacía todavía. */
export type EstadoDelPost = "borrador" | "compartido" | "publicado" | "error"
/** El estado de la vacante en sí (no el de su convocatoria): nace en borrador, para
 *  que la revisen antes de que exista ningún enlace que compartir. */
export type EstadoDeLaVacante = "borrador" | "activa" | "inactiva"

/** Qué de las condiciones de la vacante sale en la publicación (portal, post,
 *  tarjeta de LinkedIn). El dato interno siempre existe; esto decide si se enseña.
 *  Los campos adicionales no están aquí: cada uno lleva su propio `visible`, porque
 *  los inventa quien publica y un interruptor único no tendría sentido para todos. */
export interface CamposVisibles {
  remuneracion: boolean
  jornada: boolean
  tipo_contrato: boolean
}

export interface CampoPersonalizado {
  etiqueta: string
  valor: string
  /** Si sale en la publicación (portal, post). Ausente se trata como visible. */
  visible?: boolean
}

/**
 * Una vez que la vacante sale a recibir gente: su fecha de cierre, su estado, su post,
 * su enlace y sus postulantes. Una vacante se convoca varias veces; cada una queda.
 */
export interface Convocatoria {
  id: string
  vacante_id: string
  /** 1, 2, 3… dentro de la vacante. */
  numero: number
  fecha_limite: string
  estado: EstadoVacante
  slug: string

  asunto: string | null
  post_cuerpo: string | null
  post_imagen_url: string | null
  post_estado: EstadoDelPost
  post_publicado_en: string | null
  post_error: string | null
  linkedin_post_id: string | null
  enviado_internamente_en: string | null

  url_publica: string | null
  /** Cuántas personas se han postulado a esta convocatoria. */
  postulantes: number
  creado_en: string
}

export type EstadoArchivoImportacion = 'pendiente' | 'procesando' | 'completado' | 'error'

/** Un archivo del lote: su propio candidato, su propio resultado. Uno en error no
 *  significa que el lote falló: el resto se procesa igual. */
export interface ImportacionArchivo {
  id: string
  nombre_original: string
  estado: EstadoArchivoImportacion
  error: string | null
  postulacion_id: string | null
  nombre_candidato: string | null
}

/** Un lote de CV (PDF, Word o foto) subido de una vez para una convocatoria, que
 *  Celery va leyendo uno por uno en segundo plano. Se consulta con polling mientras
 *  `terminado` sea `false`. */
export interface ImportacionMasiva {
  id: string
  convocatoria_id: string
  creado_en: string
  archivos: ImportacionArchivo[]
  total: number
  completados: number
  con_error: number
  terminado: boolean
}

/** Las condiciones del puesto. El ciclo (fecha, estado, post, enlace) es de la convocatoria. */
export interface Vacante {
  id: string
  cargo_id: number
  titulo: string

  remuneracion: string | null
  jornada_horas: string | null
  hora_entrada: string | null
  hora_salida: string | null
  tipo_contrato_id: number | null
  /** Cuántas personas hacen falta. Información interna, no se publica. `null` es
   *  "sin límite" — una vacante creada antes de este campo se queda así hasta que se
   *  edite y se le ponga un número. */
  plazas: number | null
  tipo_contrato_nombre: string | null
  campos_personalizados: CampoPersonalizado[]
  campos_visibles: CamposVisibles

  /** Sin "mixta": las dos marcadas es lo que antes era mixta. */
  visible_publica: boolean
  visible_interna: boolean
  destinatarios_internos: string[]
  preguntas_video: string[]

  empleador_id: string
  /** "borrador" | "activa" | "inactiva". */
  estado: EstadoDeLaVacante
  /** Atajo: `estado === "activa"`. */
  activa: boolean
  creado_en: string

  /** De la más reciente a la primera. */
  convocatorias: Convocatoria[]
  convocatoria_actual: Convocatoria | null
}

/** Lo que ve el candidato. `id` y `slug` son de la convocatoria: es a lo que se postula. */
export interface VacantePublica {
  id: string
  vacante_id: string
  numero: number
  titulo: string
  slug: string
  fecha_limite: string
  cargo_nombre: string
  departamento: string
  remuneracion: string | null
  hora_entrada: string | null
  hora_salida: string | null
  tipo_contrato: string | null
  campos_personalizados: CampoPersonalizado[]
  preguntas_filtro: PreguntaFiltro[]

  // El descriptivo del cargo, tal como lo ve el candidato: misión, actividades y lo
  // exigido en educación, experiencia y competencias.
  cargo_mision: string | null
  cargo_actividades: Actividad[]
  niveles_educacion: NivelDelCargo[]
  /** El documento de educación que se exige es el certificado oficial de títulos. */
  exige_titulo_senescyt: boolean
  titulos: ItemDeEducacion[]
  areas_academicas: ItemDeEducacion[]
  experiencia_requerida: ExperienciaRequerida | null
  experiencia_empresas_similares: boolean
  experiencia_cargos_similares: boolean
  experiencia_interna_otros_cargos: boolean
  competencias: CompetenciaDelCargo[]
  // El paso 4 del formulario (videorespuesta) solo se ofrece en vacantes internas, y
  // solo si además trae preguntas configuradas.
  visible_interna: boolean
  preguntas_video: string[]
}

/** Una videorespuesta del paso 4 (solo vacantes internas): la pregunta fija y lo que
 *  contestó, o que se saltó. Sin `video_url` y `omitida: true` es un resultado
 *  válido: el paso entero se puede omitir sin que afecte la postulación. */
export interface VideoRespuestaItem {
  pregunta: string
  video_url: string | null
  omitida: boolean
}

/** Una fila del listado público (la landing antes del login): lo justo para una tarjeta. */
export interface VacanteListaPublica {
  id: string
  vacante_id: string
  titulo: string
  slug: string
  fecha_limite: string
  cargo_nombre: string
  departamento: string
  remuneracion: string | null
  hora_entrada: string | null
  hora_salida: string | null
  tipo_contrato: string | null
}

export interface VistaPreviaDelPost {
  /** Lo que se le manda a la red para dibujar la tarjeta del enlace. */
  tarjeta_titulo: string
  tarjeta_descripcion: string
  tarjeta_dominio: string
  /** Con qué nombre saldría el post: el muro de quien conecta su cuenta. */
  autor: string
  asunto: string
  cuerpo: string
  imagen_url: string | null
  enlace_para_postular: string
  visible_publica: boolean
  visible_interna: boolean
  destinatarios_internos: string[]
  caracteres: number
}

export interface Jornada {
  id: number
  nombre: string
  horas: string
  activo: boolean
}

/** Cómo se conecta el sistema para enviar correo. */
export type TipoDeCorreo = 'gmail' | 'smtp'
export type CifradoSmtp = 'ssl' | 'starttls' | 'ninguna'

export interface ConfiguracionGeneral {
  empresa_nombre: string | null
  linkedin_client_id: string | null
  linkedin_redirect_uri: string | null
  correo_tipo: TipoDeCorreo | null
  gmail_remitente: string | null
  smtp_servidor: string | null
  smtp_puerto: string | null
  smtp_cifrado: CifradoSmtp | null
  smtp_usuario: string | null
  smtp_remitente: string | null
  dominios_corporativos: string | null
  linkedin_client_secret_configurado: boolean
  linkedin_client_secret_pista: string | null
  gmail_password_app_configurado: boolean
  gmail_password_app_pista: string | null
  smtp_password_configurado: boolean
  smtp_password_pista: string | null
  /** Lectura automática del CV: OpenRouter (el proveedor de la institución, se prueba
   *  primero) y Claude directo de respaldo. Sin ninguno de los dos, el lector cae a
   *  heurísticas y saca muy pocos datos. */
  openrouter_modelo: string | null
  openrouter_api_key_configurado: boolean
  openrouter_api_key_pista: string | null
  anthropic_modelo: string | null
  anthropic_api_key_configurado: boolean
  anthropic_api_key_pista: string | null
}

export interface EstadoLinkedIn {
  credenciales_configuradas: boolean
  cuenta_conectada: boolean
  nombre_en_linkedin: string | null
  expira_en: string | null
  correo_configurado: boolean
}

export interface FormacionSecundaria {
  institucion?: string | null
  titulo?: string | null
  anio?: number | null
}

export interface FormacionSuperior {
  institucion?: string | null
  titulo?: string | null
  estado?: string | null
}

export interface ExperienciaLaboral {
  cargo?: string | null
  empresa?: string | null
  fecha_desde?: string | null
  fecha_hasta?: string | null
  actualmente: boolean
}

export interface Postulante {
  id: string
  nombres: string
  apellidos: string
  cedula: string
  email: string
  telefono: string | null
  edad: number | null
  formacion_secundaria: FormacionSecundaria | null
  formacion_superior: FormacionSuperior | null
  nivel_instruccion: string | null
  titulos: string[] | null
  experiencia_laboral: ExperienciaLaboral[] | null
  cv_documento_url: string
  creado_en: string
}

export interface Contacto extends Postulante {
  ultimo_estado_pipeline: string | null
  ultima_vacante: string | null
  total_postulaciones: number
}

export interface CvParseado {
  nombres: string | null
  apellidos: string | null
  edad: number | null
  cedula: string | null
  email: string | null
  telefono: string | null
  formacion_secundaria: FormacionSecundaria | null
  formacion_superior: FormacionSuperior | null
  nivel_instruccion: string | null
  titulos: string[]
  experiencia_laboral: ExperienciaLaboral[]
  texto_extraido_parcial: string | null
}

export type EstadoPipeline =
  | 'pendiente_autorizacion'
  | 'postulacion_revisada'
  | 'en_revision'
  | 'preseleccionado'
  | 'entrevista'
  | 'evaluaciones'
  | 'contratado'
  | 'descartado'

/** Un título, tal como sale en el certificado oficial. */
export interface TituloRegistrado {
  titulo: string
  institucion: string | null
  numero_registro: string
  fecha_registro: string | null
  nivel: string | null
}

export interface ValidacionDeTitulo {
  valido: boolean
  motivo: string | null
  mensaje: string
  url: string | null
  titulos: TituloRegistrado[]
}

/** Lo que se manda para agendar: `fecha_hora` en ISO con zona horaria. */
export interface AgendaDeEntrevista {
  fecha_hora: string
  entrevistador_id: string
}

export interface Entrevista extends AgendaDeEntrevista {
  id: string
  entrevistador_nombre: string
}

/** `leido` es la casilla "He leído lo mencionado". */
export interface ResultadoDeEntrevista {
  idoneo: boolean
  leido: true
}

export interface EntrevistaEnAgenda extends Entrevista {
  postulacion_id: string
  candidato: string
  vacante_titulo: string
}

export type Entrevistador = Pick<Usuario, 'id' | 'nombres' | 'apellidos'>

export interface Postulacion {
  id: string
  /** A qué convocatoria se postuló. `vacante_id` se deriva de ella. */
  convocatoria_id: string
  convocatoria_numero: number
  vacante_id: string
  postulante_id: string
  respuestas_filtro: Record<string, string> | null
  /** El documento que respalda el nivel de educación exigido por el cargo, si
   *  alguno de sus niveles lo exige. */
  documento_nivel_educacion_url: string | null
  /** Lo que decía el certificado oficial, si la vacante lo exigía y pasó la validación. */
  titulo_senescyt: { nombre: string; emitido_en: string | null; titulos: TituloRegistrado[] } | null
  /** El paso 4 del formulario (videorespuesta): solo lo trae una postulación a una
   *  vacante interna, y aun así cada pregunta se puede haber omitido. */
  video_respuestas: VideoRespuestaItem[]
  /** Si la persona llegó por el portal interno. No basta con mirar la vacante: una
   *  "mixta" recibe también a gente de fuera. */
  es_interna: boolean
  /** El certificado de antecedentes penales. `null` si nadie lo ha registrado. */
  antecedentes: { documento_url: string | null; observacion: string | null; con_observacion: boolean } | null
  /** Día, hora y entrevistador. `null` si nunca se agendó. */
  entrevista: Entrevista | null
  /** `null` mientras no se haya registrado. */
  resultado_entrevista: { idoneo: boolean; registrado_por: string; registrado_en: string } | null
  /** `null` mientras no se haya registrado. */
  test_psicometrico: { documento_url: string; idoneo: boolean; porcentaje: number } | null
  autorizado_por: string | null
  fecha_autorizacion: string | null
  estado_pipeline: EstadoPipeline
  origen: 'LinkedIn' | 'WhatsApp' | 'Directo'
  match_score: number | null
  /** Si no alcanzó el puntaje automático (educación/experiencia/preguntas filtro) o
   *  falló una pregunta eliminatoria. No mueve `estado_pipeline`: sigue siendo una
   *  postulación activa normal, solo marcada para el tablero. */
  descartado_automatico: boolean
  /** Un reclutador decidió quedarse con esta postulación a pesar del descarte
   *  automático. No pisa `descartado_automatico`: las dos marcas conviven. */
  rescatado: boolean
  /** Un reclutador descartó a mano a alguien de "sugeridos", sin que el puntaje
   *  automático tuviera nada que ver. Se puede deshacer en cualquier momento. */
  descartado_manual: boolean
  creado_en: string
  postulante_nombres: string
  postulante_apellidos: string
  vacante_titulo: string
}

export interface Evaluacion {
  id: string
  postulacion_id: string
  evaluador_id: string
  tipo_evaluacion: string
  puntaje: number | null
  observaciones: string | null
  creado_en: string
}

/** El perfil completo del postulante (panel lateral del pipeline): los mismos datos
 *  de identidad/contacto que `Postulante`, más las listas de educación, idiomas,
 *  experiencia y formación complementaria que trae `PostulanteOut` del backend. */
export interface PostulanteCompleto {
  id: string
  nombres: string
  apellidos: string
  tipo_documento: string | null
  cedula: string
  fecha_nacimiento: string | null
  genero: string | null
  nacionalidad: string | null
  foto_url: string | null
  email: string
  telefono_codigo_pais: string | null
  telefono: string | null
  telefono_tipo: string | null
  pais_residencia: string | null
  provincia: string | null
  localidad: string | null
  nivel_instruccion: string | null
  estudios_secundarios_completos: boolean | null
  linkedin_url: string | null
  otras_redes: RedSocial[]
  expectativas: string | null
  cv_documento_url: string | null
  origen_datos: string
  edad: number | null
  educacion: EducacionItem[]
  idiomas: IdiomaItem[]
  experiencia: ExperienciaItem[]
  formacion_complementaria: FormacionComplementariaItem[]
  creado_en: string
}

/** El panel lateral de un candidato en el pipeline: la postulación con el perfil
 *  completo y las preguntas filtro del cargo (para mostrar junto a cada una la
 *  respuesta guardada en `respuestas_filtro`, que solo trae el id). */
export interface PostulacionDetalle extends Postulacion {
  postulante: PostulanteCompleto
  acepto_privacidad_en: string | null
  preguntas_filtro: PreguntaFiltro[]
  analisis_ia: AnalisisIA | null
}

/** Los puntos fuertes de un candidato para el puesto al que se postuló, leídos por
 *  IA (por ahora solo OpenRouter). Se guarda la última lectura: pedir otra la pisa,
 *  no hay historial. */
export interface AnalisisIA {
  resumen: string
  puntos_fuertes: string[]
  generado_en: string
  motor: string
}

export type TipoVerificacion = 'antecedentes_penales' | 'titulo_academico'

export interface TituloVerificado {
  titulo: string | null
  institucion: string | null
}

export interface DatosExtraidosVerificacion {
  resumen: string
  titulos: TituloVerificado[]
  tiene_antecedentes: boolean | null
}

export interface Verificacion {
  id: string
  postulacion_id: string
  tipo: TipoVerificacion
  estado: 'pendiente' | 'completada'
  tiene_hallazgo: boolean | null
  detalle: string | null
  datos_extraidos: DatosExtraidosVerificacion | null
  documento_url: string | null
  verificado_por: string | null
  verificado_en: string | null
  creado_en: string
}

export interface DashboardMetrics {
  vacantes_activas: number
  vacantes_expiradas: number
  postulaciones_totales: number
  postulaciones_por_etapa: { estado: string; total: number }[]
  postulaciones_por_origen: { origen: string; total: number }[]
  entrevistas_pendientes: number
}

// --- Roles y permisos ---

export interface Permiso {
  id: number
  clave: string
  modulo: string
  accion: string
  etiqueta: string
}

export interface Rol {
  id: number
  nombre: string
  descripcion: string | null
  es_sistema: boolean
  activo: boolean
  permisos: string[]
  usuarios_asignados: number
}

/** Lo que la pantalla necesita para pintar las casillas sin adivinar. */
export interface PermisosDeUsuario {
  rol: string
  es_super_admin: boolean
  /** Lo que trae su rol de fábrica. */
  del_rol: string[]
  /** Las excepciones puestas a esta persona: clave -> concedido. */
  ajustes: Record<string, boolean>
  /** El resultado de aplicar unas sobre otras. */
  efectivos: string[]
}

/** Una competencia que otros cargos ya usan, con cuántos la usan. */
export interface CompetenciaSugerida {
  id: number
  nombre: string
  usos: number
}

/** Lo que piden los cargos de una misma clasificación. */
export interface GrupoPorClasificacion {
  clasificacion_id: number | null
  clasificacion: string
  competencias: CompetenciaSugerida[]
}

/** Lo que hace falta para llevar una vacante a LinkedIn a mano. */
export interface ParaCompartirEnLinkedIn {
  texto: string
  enlace_de_la_vacante: string
  url_del_compositor: string
  aviso: string
}

// --- Ficha del candidato: el esquema de `docs/resouces/ESQUEMA FORMULARIO...` ---

/** Una fila de educación. Fechas en mes + año porque un CV rara vez trae el día. */
export interface EducacionItem {
  titulo: string | null
  pais: string | null
  institucion: string | null
  area_estudio: string | null
  nivel_estudio: string | null
  estado_estudio: string | null
  inicio_mes: number | null
  inicio_anio: number | null
  actualmente: boolean
  fin_mes: number | null
  fin_anio: number | null
  descripcion: string | null
}

export interface IdiomaItem {
  idioma: string
  nivel_escrito: string | null
  nivel_oral: string | null
}

export interface ExperienciaItem {
  puesto: string | null
  jerarquia: string | null
  empresa: string | null
  pais: string | null
  industria: string | null
  area_trabajo: string | null
  subarea_trabajo: string | null
  inicio_mes: number | null
  inicio_anio: number | null
  actualmente: boolean
  fin_mes: number | null
  fin_anio: number | null
  descripcion: string | null
}

export interface RedSocial {
  red: string
  url: string
}

/** Un curso, capacitación, taller, diplomado u otra formación adicional — no es
 *  educación formal (eso va en `EducacionItem`). `certificado_url` es un adjunto
 *  propio de cada fila que sube la persona; el lector de CV no lo rellena. */
export interface FormacionComplementariaItem {
  tipo_formacion: string
  nombre_tematica: string
  institucion: string | null
  numero_horas: number | null
  fin_mes: number | null
  fin_anio: number | null
  certificado_url: string | null
}

/** Lo que devuelve la lectura del CV: los mismos campos del formulario, más cómo fue. */
export interface CvExtraido {
  nombres: string | null
  apellidos: string | null
  email: string | null
  tipo_documento: string | null
  numero_documento: string | null
  fecha_nacimiento: string | null
  telefono_codigo_pais: string | null
  telefono: string | null
  telefono_tipo: string | null
  genero: string | null
  nacionalidad: string | null
  pais_residencia: string | null
  provincia: string | null
  localidad: string | null
  estudios_secundarios_completos: boolean | null
  linkedin_url: string | null
  otras_redes: RedSocial[]
  educacion: EducacionItem[]
  idiomas: IdiomaItem[]
  experiencia: ExperienciaItem[]
  formacion_complementaria: FormacionComplementariaItem[]
  /** 'claude', 'heuristicas' o 'vacio': distingue "el CV no lo decía" de "no hay lector". */
  motor: string
  aviso: string | null
  campos_encontrados: number
  cv_documento_url: string | null
  /** La foto de perfil que traía el PDF, si se encontró una. `foto_url` es la ruta
   *  privada que se manda al postular; `foto_preview` es la misma foto en `data:`
   *  URI, para poder enseñarla sin sesión (igual que la que sube la propia persona). */
  foto_url: string | null
  foto_preview: string | null
}
