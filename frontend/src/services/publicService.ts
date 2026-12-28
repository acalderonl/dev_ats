import { apiGet, apiPost, apiUpload } from '@/lib/apiClient'
import type {
  CvExtraido,
  EducacionItem,
  ExperienciaItem,
  FormacionComplementariaItem,
  IdiomaItem,
  Postulante,
  RedSocial,
  ValidacionDeTitulo,
  VacanteListaPublica,
  VacantePublica,
  VideoRespuestaItem,
} from '@/types'

/**
 * Lo que manda el formulario de postulación.
 *
 * Es el esquema de `docs/resouces/ESQUEMA FORMULARIO PARA APLICANTE ATS.docx`
 * completo: los cuatro primeros campos son obligatorios y el resto va como venga,
 * porque un CV no siempre lo trae todo y obligar a rellenarlo a mano espanta al
 * candidato. Lo que sí es obligatorio aparte: aceptar la política de privacidad.
 */
export interface PostularPayload {
  nombres: string
  apellidos: string
  cedula: string
  email: string

  tipo_documento?: string | null
  fecha_nacimiento?: string | null
  genero?: string | null
  nacionalidad?: string | null
  foto_url?: string | null

  telefono_codigo_pais?: string | null
  telefono?: string | null
  telefono_tipo?: string | null
  pais_residencia?: string | null
  provincia?: string | null
  localidad?: string | null

  nivel_instruccion?: string | null
  estudios_secundarios_completos?: boolean | null
  linkedin_url?: string | null
  otras_redes?: RedSocial[]
  expectativas?: string | null
  cv_documento_url?: string | null
  edad?: number | null

  educacion?: EducacionItem[]
  idiomas?: IdiomaItem[]
  experiencia?: ExperienciaItem[]
  formacion_complementaria?: FormacionComplementariaItem[]
  /** Paso 4, solo vacantes internas. */
  video_respuestas?: VideoRespuestaItem[]
  /** Obligatorio solo si la vacante exige algún nivel de educación con
   *  `requiere_documento`; el servidor lo valida (ver `postular` en el backend). */
  documento_nivel_educacion_url?: string | null

  respuestas_filtro?: Record<string, string>
  origen?: 'LinkedIn' | 'WhatsApp' | 'Directo'
  canal?: 'interno'
  /** 'cv' si la ficha salió de la lectura automática, 'manual' si la escribió la persona. */
  origen_datos?: 'manual' | 'cv'
  acepta_privacidad: boolean
}

export const publicService = {
  /** La landing antes del login: todas las vacantes con convocatoria abierta y vigente. */
  listarVacantes: () => apiGet<VacanteListaPublica[]>('/public/vacantes'),
  /** Detrás de la valla de correo institucional: ver `/vacantes-internas`. */
  listarVacantesInternas: (correo: string) =>
    apiGet<VacanteListaPublica[]>('/public/vacantes/internas', { params: { correo } }),
  /** `canal` distingue por dónde se llegó a una vacante "mixta" (pública + interna):
   * lo exclusivo de interno (las preguntas de video) solo viaja en la respuesta si
   * se pide con `canal: 'interno'`, el que agrega el portal interno a su enlace. */
  getVacante: (slug: string, canal?: string) =>
    apiGet<VacantePublica>(`/public/vacantes/${slug}`, canal ? { params: { canal } } : undefined),
  /** Guarda el CV y lo lee: una sola subida, porque la lectura cuesta por llamada. */
  leerCv: (file: File) => apiUpload<CvExtraido>('/public/leer-cv', file),
  subirFoto: (file: File) => apiUpload<{ url: string }>('/public/foto', file),
  /** El certificado o respaldo de una formación complementaria. */
  subirAdjunto: (file: File) => apiUpload<{ url: string }>('/public/adjunto', file),
  /** Si es el certificado oficial de título y es de esa persona. Solo lo guarda si lo es. */
  validarTitulo: (file: File, cedula: string) =>
    apiUpload<ValidacionDeTitulo>('/public/validar-titulo', file, { cedula }),
  /** Una videorespuesta del paso 4. */
  subirVideoRespuesta: (file: File) => apiUpload<{ url: string }>('/public/video-respuesta', file),
  postular: (slug: string, payload: PostularPayload) =>
    apiPost<Postulante>(`/public/vacantes/${slug}/postular`, payload),
}
