import { apiDelete, apiGet, apiPatch, apiPost, apiPut } from '@/lib/apiClient'
import type { Actividad, Cargo, EstadoEducacion, ExperienciaRequerida, PreguntaFiltro } from '@/types'

export interface CargoCreate {
  nombre_id: number
  departamento_id: number
  tiene_personal_a_cargo: boolean
  clasificacion_id: number | null
  mision: string | null
  actividades: Actividad[]
  niveles_educacion: { nivel_id: number; estado: EstadoEducacion }[]
  titulos_ids: number[]
  areas_academicas_ids: number[]
  experiencia_requerida: ExperienciaRequerida | null
  experiencia_empresas_similares: boolean
  experiencia_cargos_similares: boolean
  experiencia_interna_otros_cargos: boolean
  competencias: { competencia_id: number; requerido: boolean; deseado: boolean }[]
}

export interface PerfilCargoGenerado {
  mision: string | null
  actividades: string[]
  experiencia_requerida: ExperienciaRequerida | null
}

export const cargosService = {
  list: () => apiGet<Cargo[]>('/cargos'),
  generarPerfil: (nombreCargo: string) =>
    apiPost<PerfilCargoGenerado>('/cargos/generar-perfil', { nombre_cargo: nombreCargo }),
  create: (data: CargoCreate) => apiPost<Cargo>('/cargos', data),
  update: (id: number, data: CargoCreate) => apiPut<Cargo>(`/cargos/${id}`, data),
  toggleActivo: (id: number) => apiPatch<Cargo>(`/cargos/${id}/toggle-activo`),

  // Preguntas filtro: catálogo compartido (ver `preguntasFiltroService`), atado aquí
  // por cargo. Se maneja desde el formulario de Nueva Vacante, justo después de la
  // imagen, porque ahí es donde se sabe a qué cargo se le están armando las preguntas.
  listarPreguntasFiltro: (cargoId: number) => apiGet<PreguntaFiltro[]>(`/cargos/${cargoId}/preguntas-filtro`),
  agregarPreguntaFiltro: (cargoId: number, preguntaFiltroId: number) =>
    apiPost<PreguntaFiltro>(`/cargos/${cargoId}/preguntas-filtro`, { pregunta_filtro_id: preguntaFiltroId }),
  quitarPreguntaFiltro: (cargoId: number, preguntaFiltroId: number) =>
    apiDelete<void>(`/cargos/${cargoId}/preguntas-filtro/${preguntaFiltroId}`),
}
