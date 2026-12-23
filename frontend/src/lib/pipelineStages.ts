import type { EstadoPipeline } from '@/types'

export const PIPELINE_STAGES: { key: EstadoPipeline; label: string }[] = [
  { key: 'postulacion_revisada', label: 'Postulación Recibida' },
  { key: 'en_revision', label: 'En Revisión' },
  { key: 'preseleccionado', label: 'Preseleccionado' },
  { key: 'evaluaciones', label: 'Evaluaciones' },
  { key: 'entrevista', label: 'Entrevista' },
  { key: 'contratado', label: 'Contratado' },
  { key: 'descartado', label: 'Descartado' },
]

// Mismo orden que `app/services/pipeline_service.py:ORDERED_STAGES` — "descartado"
// no entra aquí porque no tiene una posición en el orden (se puede descartar desde
// cualquier etapa, y de ahí no se sale nunca, así que no hay "retroceso" posible).
const ORDEN_ETAPAS: EstadoPipeline[] = [
  'postulacion_revisada',
  'en_revision',
  'preseleccionado',
  'evaluaciones',
  'entrevista',
  'contratado',
]

/** Si mover de `origen` a `destino` es un retroceso en el pipeline, para que el
 * mensaje de confirmación lo advierta — moverla sí está permitido (el backend solo
 * bloquea salir de "contratado" o "descartado"), pero es fácil arrastrar una
 * tarjeta sin querer. */
export function esRetroceso(origen: EstadoPipeline, destino: EstadoPipeline): boolean {
  const indiceOrigen = ORDEN_ETAPAS.indexOf(origen)
  const indiceDestino = ORDEN_ETAPAS.indexOf(destino)
  return indiceOrigen !== -1 && indiceDestino !== -1 && indiceDestino < indiceOrigen
}
