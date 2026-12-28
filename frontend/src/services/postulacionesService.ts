import { apiDelete, apiGet, apiPatch, apiPost, apiUpload } from '@/lib/apiClient'
import type { AgendaDeEntrevista, AnalisisIA, EstadoPipeline, Evaluacion, Postulacion, PostulacionDetalle, Verificacion } from '@/types'

export const postulacionesService = {
  list: (filters?: { vacante_id?: string; estado_pipeline?: string }) =>
    apiGet<Postulacion[]>('/postulaciones', { params: filters }),
  detalle: (id: string) => apiGet<PostulacionDetalle>(`/postulaciones/${id}/detalle`),
  generarAnalisisIA: (id: string) => apiPost<AnalisisIA>(`/postulaciones/${id}/analisis-ia`),
  preguntarSobreCandidato: (id: string, pregunta: string) =>
    apiPost<{ respuesta: string }>(`/postulaciones/${id}/analisis-ia/preguntar`, { pregunta }),
  rescatar: (id: string) => apiPost<Postulacion>(`/postulaciones/${id}/rescatar`),
  descartarManual: (id: string) => apiPost<Postulacion>(`/postulaciones/${id}/descartar-manual`),
  deshacerDescarteManual: (id: string) => apiDelete<Postulacion>(`/postulaciones/${id}/descartar-manual`),
  borrarCompleto: (id: string) => apiDelete<void>(`/postulaciones/${id}`),
  cambiarEstado: (id: string, estado_pipeline: EstadoPipeline, entrevista?: AgendaDeEntrevista) =>
    apiPatch<Postulacion>(`/postulaciones/${id}/pipeline-status`, { estado_pipeline, entrevista }),
  /** `file` en `null` conserva el certificado ya subido y solo cambia la observación. */
  registrarAntecedentes: (id: string, file: File | null, observacion: string) =>
    apiUpload<Postulacion>(`/postulaciones/${id}/antecedentes`, file, { observacion }),
  listEvaluaciones: (postulacionId: string) => apiGet<Evaluacion[]>(`/postulaciones/${postulacionId}/evaluaciones`),
  addEvaluacion: (postulacionId: string, data: { tipo_evaluacion: string; puntaje: number; observaciones?: string }) =>
    apiPost<Evaluacion>(`/postulaciones/${postulacionId}/evaluaciones`, data),
  listVerificaciones: (postulacionId: string) =>
    apiGet<Verificacion[]>(`/postulaciones/${postulacionId}/verificaciones`),
  subirDocumentoVerificacion: (postulacionId: string, verificacionId: string, file: File) =>
    apiUpload<Verificacion>(`/postulaciones/${postulacionId}/verificaciones/${verificacionId}/documento`, file),
  confirmarVerificacion: (
    postulacionId: string,
    verificacionId: string,
    data: { tiene_hallazgo?: boolean | null; detalle?: string | null }
  ) => apiPatch<Verificacion>(`/postulaciones/${postulacionId}/verificaciones/${verificacionId}`, data),
}
