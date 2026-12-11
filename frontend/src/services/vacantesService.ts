import { apiDelete, apiGet, apiPatch, apiPost, apiPut, apiUpload } from '@/lib/apiClient'
import type {
  CamposVisibles,
  ConfiguracionGeneral,
  Convocatoria,
  EstadoDelPost,
  EstadoLinkedIn,
  EstadoVacante,
  Jornada,
  ParaCompartirEnLinkedIn,
  Vacante,
  VistaPreviaDelPost,
} from '@/types'

/** El ciclo de una convocatoria: hasta cuándo, en qué estado, y con qué post. */
export interface ConvocatoriaPayload {
  fecha_limite: string
  estado?: EstadoVacante
  asunto?: string | null
  post_cuerpo?: string | null
  post_imagen_url?: string | null
}

/** Las condiciones del puesto. El título no está: sale del cargo. Nace en borrador:
 * el ciclo (fecha límite, post) se decide aparte, al activar. */
export interface VacantePayload {
  cargo_id: number
  remuneracion?: string | null
  jornada_horas?: string | null
  hora_entrada?: string | null
  hora_salida?: string | null
  tipo_contrato_id?: number | null
  plazas?: number | null
  campos_personalizados?: { etiqueta: string; valor: string }[]
  campos_visibles?: CamposVisibles
  visible_publica?: boolean
  visible_interna?: boolean
  destinatarios_internos?: string[]
}

interface ResultadoDePublicacion {
  post_estado: EstadoDelPost
  linkedin_post_id: string | null
  simulado: boolean
  mensaje: string
}

export const vacantesService = {
  list: () => apiGet<Vacante[]>('/vacantes'),
  /** Nace en borrador, sin convocatoria: ver `activar`. */
  create: (data: VacantePayload) => apiPost<Vacante>('/vacantes', data),
  update: (id: string, data: VacantePayload) => apiPut<Vacante>(`/vacantes/${id}`, data),
  /** Aprueba la vacante y abre su convocatoria 1: de aquí sale el primer enlace. */
  activar: (id: string, data: ConvocatoriaPayload) => apiPost<Vacante>(`/vacantes/${id}/activar`, data),
  /** Se desactiva, no se borra: tiene convocatorias y postulantes detrás. */
  toggleActiva: (id: string) => apiPatch<Vacante>(`/vacantes/${id}/toggle-activa`),
  /** Borra la vacante de verdad. Solo si no hay convocatoria abierta ni postulantes;
   * si no, usa `toggleActiva` para desactivarla en su lugar. */
  eliminar: (id: string) => apiDelete<void>(`/vacantes/${id}`),
  /** Vuelve a convocar. La anterior se cierra si seguía abierta. */
  abrirConvocatoria: (id: string, data: ConvocatoriaPayload) =>
    apiPost<Convocatoria>(`/vacantes/${id}/convocatorias`, data),
  subirImagen: (file: File) => apiUpload<{ url: string }>('/vacantes/imagen', file),
  /** Cómo quedaría el post al activar (o reconvocar) con estos datos, sin guardar. */
  vistaPreviaDeActivacion: (id: string, data: ConvocatoriaPayload) =>
    apiPost<VistaPreviaDelPost>(`/vacantes/${id}/vista-previa`, data),
  /** La vista previa con lo que hay escrito en el formulario de condiciones, sin
   * guardar nada: ni siquiera hace falta que la vacante exista todavía. */
  vistaPreviaSinGuardar: (data: VacantePayload) => apiPost<VistaPreviaDelPost>('/vacantes/vista-previa', data),
  /** Reescribe en el tono elegido lo que haya ahora mismo en el campo de texto del
   * post. Sirve antes de activar la vacante, cuando todavía no hay convocatoria. */
  generarPost: (textoBase: string, tono: string) =>
    apiPost<{ texto: string }>('/vacantes/generar-post', { texto_base: textoBase, tono }),
}

/** Todo lo que se hace con una ronda concreta y su post. */
export const convocatoriasService = {
  update: (id: string, data: ConvocatoriaPayload) => apiPut<Convocatoria>(`/convocatorias/${id}`, data),
  /** Borra la ronda de verdad. Solo si no está abierta y no tiene postulantes. */
  eliminar: (id: string) => apiDelete<void>(`/convocatorias/${id}`),
  cambiarEstado: (id: string, estado: EstadoVacante) =>
    apiPatch<Convocatoria>(`/convocatorias/${id}/estado`, { estado }),
  cambiarEstadoDelPost: (id: string, post_estado: EstadoDelPost) =>
    apiPatch<Convocatoria>(`/convocatorias/${id}/post-estado`, { post_estado }),
  vistaPrevia: (id: string) => apiGet<VistaPreviaDelPost>(`/convocatorias/${id}/vista-previa`),
  /** Reescribe el texto del post en el tono elegido, con emojis. No guarda nada: la
   * pantalla lo pone en el campo de texto para revisarlo antes de publicar. */
  generarPost: (id: string, tono: string) =>
    apiPost<{ texto: string }>(`/convocatorias/${id}/generar-post`, { tono }),
  /** Vía sin OAuth: prepara el texto y el enlace para publicar a mano. */
  compartirEnLinkedIn: (id: string) =>
    apiPost<ParaCompartirEnLinkedIn>(`/convocatorias/${id}/compartir-linkedin`),
  publicarEnLinkedIn: (id: string) =>
    apiPost<ResultadoDePublicacion>(`/convocatorias/${id}/publicar-linkedin`),
  /** Reescribe el texto del post en LinkedIn con los datos de hoy. */
  actualizarPostEnLinkedIn: (id: string) =>
    apiPatch<ResultadoDePublicacion>(`/convocatorias/${id}/linkedin-post`),
  /** Lo borra de LinkedIn y devuelve el post a borrador. */
  borrarPostEnLinkedIn: (id: string) =>
    apiDelete<ResultadoDePublicacion>(`/convocatorias/${id}/linkedin-post`),
  enviarInterno: (id: string) =>
    apiPost<{ enviados: number; mensaje: string }>(`/convocatorias/${id}/enviar-interno`),
  /** El enlace de WhatsApp y la misma vista previa que va dentro del mensaje. */
  shareWhatsApp: (id: string) =>
    apiGet<{ whatsapp_url: string; previa: VistaPreviaDelPost }>(`/convocatorias/${id}/share-whatsapp`),
}

export const configuracionService = {
  leer: () => apiGet<ConfiguracionGeneral>('/configuracion'),
  guardar: (data: Partial<Record<string, string>>) => apiPut<ConfiguracionGeneral>('/configuracion', data),
  estadoLinkedIn: () => apiGet<EstadoLinkedIn>('/configuracion/linkedin/estado'),
  conectarLinkedIn: () => apiPost<{ url: string; state: string }>('/configuracion/linkedin/conectar'),
  /** Atajo sin OAuth: un token ya emitido desde el portal de LinkedIn. */
  guardarTokenLinkedIn: (access_token: string) =>
    apiPost<EstadoLinkedIn>('/configuracion/linkedin/token', { access_token }),
  terminarConexionLinkedIn: (data: { code: string; state: string }) =>
    apiPost<EstadoLinkedIn>('/configuracion/linkedin/callback', data),
  desconectarLinkedIn: () => apiDelete<void>('/configuracion/linkedin/desconectar'),
  probarCorreo: () => apiPost<{ ok: boolean; mensaje: string }>('/configuracion/correo/probar'),
  jornadas: () => apiGet<Jornada[]>('/configuracion/jornadas'),
  crearJornada: (data: { nombre: string; horas: string }) =>
    apiPost<Jornada>('/configuracion/jornadas', data),
  eliminarJornada: (id: number) => apiDelete<void>(`/configuracion/jornadas/${id}`),
  saldoOpenRouter: () =>
    apiGet<{ configurado: boolean; usado: number | null; limite: number | null; restante: number | null }>(
      '/configuracion/openrouter/saldo'
    ),
}
