import { apiGet, apiUploadMuchos } from '@/lib/apiClient'
import type { ImportacionMasiva } from '@/types'

export const importacionesService = {
  /** Sube el lote y lo deja encolado: no espera a que Celery termine de leerlos. */
  importar: (convocatoriaId: string, archivos: File[]) =>
    apiUploadMuchos<ImportacionMasiva>(`/convocatorias/${convocatoriaId}/importaciones`, 'archivos', archivos),
  /** El avance del lote. Se llama en un intervalo mientras `terminado` sea `false`. */
  ver: (importacionId: string) => apiGet<ImportacionMasiva>(`/convocatorias/importaciones/${importacionId}`),
}
