import { apiGet, apiPut } from '@/lib/apiClient'
import type { AgendaDeEntrevista, EntrevistaEnAgenda, Entrevistador, Postulacion } from '@/types'

export const entrevistasService = {
  list: () => apiGet<EntrevistaEnAgenda[]>('/entrevistas'),
  entrevistadores: () => apiGet<Entrevistador[]>('/entrevistas/entrevistadores'),
  reagendar: (postulacionId: string, datos: AgendaDeEntrevista) =>
    apiPut<Postulacion>(`/postulaciones/${postulacionId}/entrevista`, datos),
}
