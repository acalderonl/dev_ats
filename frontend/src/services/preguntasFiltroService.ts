import { apiDelete, apiGet, apiPost, apiPut } from '@/lib/apiClient'
import type { PreguntaFiltro, TipoRespuesta } from '@/types'

export interface PreguntaFiltroCreate {
  pregunta: string
  tipo_respuesta: TipoRespuesta
  opciones?: string[] | null
  categoria: string
  es_eliminatoria?: boolean
  respuesta_correcta?: string | null
}

export const preguntasFiltroService = {
  /** Sin `q` devuelve las primeras del catálogo; con `q`, las que contienen o se parecen.
   * Con `categoria`, solo las de esa categoría. */
  buscar: (q?: string, categoria?: string) =>
    apiGet<PreguntaFiltro[]>('/preguntas-filtro', { params: { q, categoria } }),
  /** Las que ya se usan en el catálogo: para elegir entre ellas en vez de escribir
   * una nueva cada vez (la categoría es obligatoria). */
  categorias: () => apiGet<string[]>('/preguntas-filtro/categorias'),
  /** Si ya existe una igual (salvo tildes o mayúsculas), el backend devuelve esa. */
  crear: (data: PreguntaFiltroCreate) => apiPost<PreguntaFiltro>('/preguntas-filtro', data),
  /** Cambia el catálogo compartido: afecta a todos los cargos que ya la usan. Un
   * cargo con vacante activa la lee en vivo, así que el cambio llega solo sin tener
   * que volver a convocar ni tocar el enlace ya repartido. */
  actualizar: (id: number, data: PreguntaFiltroCreate) => apiPut<PreguntaFiltro>(`/preguntas-filtro/${id}`, data),
  eliminar: (id: number) => apiDelete<void>(`/preguntas-filtro/${id}`),
}
