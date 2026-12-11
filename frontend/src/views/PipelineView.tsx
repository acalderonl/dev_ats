import { useEffect, useMemo, useState } from 'react'
import { DragDropContext, Droppable, type DropResult } from '@hello-pangea/dnd'
import { Loader2, ShieldCheck } from 'lucide-react'
import { toast } from 'sonner'
import { useDataStore } from '@/store/dataStore'
import { PIPELINE_STAGES } from '@/lib/pipelineStages'
import { KanbanCard } from '@/components/kanban/KanbanCard'
import { DetalleCandidatoPanel } from '@/components/kanban/DetalleCandidatoPanel'
import { EmptyState } from '@/components/common/EmptyState'
import { ApiError } from '@/lib/apiClient'
import type { EstadoPipeline } from '@/types'

function errorMessage(err: unknown): string {
  return err instanceof ApiError ? err.message : 'Ocurrió un error inesperado'
}

export function PipelineView() {
  const { postulaciones, vacantes, fetchPostulaciones, fetchVacantes, movePostulacionStage } = useDataStore()
  const [loading, setLoading] = useState(true)
  const [vacanteFilter, setVacanteFilter] = useState<string>('todas')
  // Solo aplica a la columna "Postulación Recibida": por defecto se ven los
  // sugeridos (los que sí pasan el filtro automático), y este botón la cambia para
  // revisar "los que no son" sin abrir otra columna aparte.
  const [verDescartados, setVerDescartados] = useState(false)

  useEffect(() => {
    Promise.all([fetchPostulaciones(), fetchVacantes()])
      .catch((err) => toast.error(errorMessage(err)))
      .finally(() => setLoading(false))
  }, [fetchPostulaciones, fetchVacantes])

  const filtered = useMemo(
    () => postulaciones.filter((p) => vacanteFilter === 'todas' || p.vacante_id === vacanteFilter),
    [postulaciones, vacanteFilter]
  )

  // Solo tiene sentido mostrar el cupo con una vacante concreta elegida: "todas" mezcla
  // plazas de vacantes distintas y el número dejaría de significar algo.
  const vacanteElegida = vacanteFilter !== 'todas' ? vacantes.find((v) => v.id === vacanteFilter) : null
  const contratados = filtered.filter((p) => p.estado_pipeline === 'contratado').length

  async function onDragEnd(result: DropResult) {
    const { destination, source, draggableId } = result
    if (!destination || destination.droppableId === source.droppableId) return
    const nuevoEstado = destination.droppableId as EstadoPipeline
    const etiqueta = PIPELINE_STAGES.find((s) => s.key === nuevoEstado)?.label ?? nuevoEstado
    if (!window.confirm(`¿Mover esta postulación a "${etiqueta}"?`)) return
    try {
      await movePostulacionStage(draggableId, nuevoEstado)
    } catch (err) {
      toast.error(errorMessage(err))
    }
  }

  if (loading) {
    return (
      <div className="flex justify-center py-12 text-slate-400">
        <Loader2 className="animate-spin" size={24} />
      </div>
    )
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold text-slate-900">Pipeline de Reclutamiento</h1>
          <p className="text-sm text-slate-500">
            Arrastra una tarjeta para moverla de etapa, o haz doble clic para elegir el destino
          </p>
        </div>
        <select
          value={vacanteFilter}
          onChange={(e) => setVacanteFilter(e.target.value)}
          className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
        >
          <option value="todas">Todas las vacantes</option>
          {vacantes.map((v) => (
            <option key={v.id} value={v.id}>
              {v.titulo}
            </option>
          ))}
        </select>
      </div>

      {filtered.length === 0 ? (
        <EmptyState icon={ShieldCheck} title="Sin postulaciones" description="No hay postulaciones para esta vacante todavía." />
      ) : (
        <DragDropContext onDragEnd={onDragEnd}>
          <div className="flex gap-4 overflow-x-auto pb-4">
            {PIPELINE_STAGES.map((stage) => {
              const todos = filtered.filter((p) => p.estado_pipeline === stage.key)
              const esRecibida = stage.key === 'postulacion_revisada'
              // Dentro de "Postulación Recibida": los sugeridos ordenados de mayor a
              // menor puntaje primero, y los que el puntaje automático descartó
              // aparte, detrás del botón — ver criterio 4 del requerimiento. Un
              // rescatado ya cuenta como sugerido (se le dio la oportunidad), aunque
              // el puntaje que lo descartó siga sin cambiar.
              const sugeridos = esRecibida
                ? [...todos]
                    .filter((p) => !p.descartado_automatico || p.rescatado)
                    .sort((a, b) => (b.match_score ?? -1) - (a.match_score ?? -1))
                : todos
              const descartados = esRecibida ? todos.filter((p) => p.descartado_automatico && !p.rescatado) : []
              const items = esRecibida ? (verDescartados ? descartados : sugeridos) : todos
              return (
                <Droppable key={stage.key} droppableId={stage.key}>
                  {(provided, snapshot) => (
                    <div
                      ref={provided.innerRef}
                      {...provided.droppableProps}
                      className={`w-72 shrink-0 rounded-lg border p-2 ${
                        esRecibida && verDescartados ? 'border-red-200 bg-red-50/60' : 'border-slate-200 bg-slate-100/70'
                      } ${snapshot.isDraggingOver ? 'bg-brand-50' : ''}`}
                    >
                      <div className="mb-2 flex items-center justify-between px-1">
                        <div className="flex items-center gap-1.5">
                          <h3 className="text-xs font-semibold uppercase text-slate-600">{stage.label}</h3>
                          {esRecibida && (
                            <button
                              type="button"
                              onClick={() => setVerDescartados((v) => !v)}
                              title="CV descartados"
                              className={`rounded px-1 py-0.5 text-[10px] font-medium normal-case transition-colors ${
                                verDescartados
                                  ? 'text-red-600 hover:bg-red-100'
                                  : 'text-slate-400 hover:bg-slate-200 hover:text-slate-600'
                              }`}
                            >
                              {verDescartados ? 'Ver sugeridos' : 'Ver descartados'}
                            </button>
                          )}
                        </div>
                        <span className="rounded-full bg-white px-1.5 py-0.5 text-[10px] font-semibold text-slate-500">
                          {stage.key === 'contratado' && vacanteElegida?.plazas
                            ? `${contratados}/${vacanteElegida.plazas} plazas`
                            : items.length}
                        </span>
                      </div>
                      <div className="min-h-[60px]">
                        {items.map((p, index) => (
                          <KanbanCard key={p.id} postulacion={p} index={index} />
                        ))}
                        {provided.placeholder}
                      </div>
                    </div>
                  )}
                </Droppable>
              )
            })}
          </div>
        </DragDropContext>
      )}

      <DetalleCandidatoPanel />
    </div>
  )
}
