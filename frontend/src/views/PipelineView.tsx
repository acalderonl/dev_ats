import { useEffect, useMemo, useState } from 'react'
import { DragDropContext, Droppable, type DropResult } from '@hello-pangea/dnd'
import { Loader2, Search, ShieldCheck, X } from 'lucide-react'
import { toast } from 'sonner'
import { useDataStore } from '@/store/dataStore'
import { esRetroceso, pideAgendarEntrevista, pideResultadoDeEntrevista, PIPELINE_STAGES } from '@/lib/pipelineStages'
import { KanbanCard } from '@/components/kanban/KanbanCard'
import { DetalleCandidatoPanel } from '@/components/kanban/DetalleCandidatoPanel'
import { AgendarEntrevistaModal } from '@/components/kanban/AgendarEntrevistaModal'
import { ResultadoEntrevistaModal } from '@/components/kanban/ResultadoEntrevistaModal'
import { EmptyState } from '@/components/common/EmptyState'
import { ApiError } from '@/lib/apiClient'
import type { EstadoPipeline } from '@/types'

function errorMessage(err: unknown): string {
  return err instanceof ApiError ? err.message : 'Ocurrió un error inesperado'
}

// Sin tildes ni mayúsculas, para que "Jose" encuentre a "José" y viceversa.
function normalizar(texto: string): string {
  return texto
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
}

export function PipelineView() {
  const { postulaciones, vacantes, fetchPostulaciones, fetchVacantes, movePostulacionStage, abrirAgenda, abrirResultado } =
    useDataStore()
  const [loading, setLoading] = useState(true)
  const [vacanteFilter, setVacanteFilter] = useState<string>('todas')
  // Busca por nombre en todas las columnas a la vez: si la persona terminó en una
  // etapa distinta de la que se esperaba, igual aparece — no hace falta adivinar en
  // cuál mirar.
  const [busqueda, setBusqueda] = useState('')
  // Solo aplica a la columna "Postulación Recibida": por defecto se ven los
  // sugeridos (los que sí pasan el filtro automático), y este botón la cambia para
  // revisar "los que no son" sin abrir otra columna aparte.
  const [verDescartados, setVerDescartados] = useState(false)
  // Dentro de "Ver descartados": todos, o solo los que un reclutador descartó a
  // mano (sin que el puntaje automático tuviera que ver), o solo los que descartó
  // el puntaje.
  const [filtroDescartados, setFiltroDescartados] = useState<'todos' | 'manuales' | 'automaticos'>('todos')

  useEffect(() => {
    Promise.all([fetchPostulaciones(), fetchVacantes()])
      .catch((err) => toast.error(errorMessage(err)))
      .finally(() => setLoading(false))
  }, [fetchPostulaciones, fetchVacantes])

  const palabrasBuscadas = normalizar(busqueda.trim())
    .split(/\s+/)
    .filter(Boolean)

  const filtered = useMemo(
    () =>
      postulaciones.filter((p) => {
        if (vacanteFilter !== 'todas' && p.vacante_id !== vacanteFilter) return false
        if (palabrasBuscadas.length === 0) return true
        // Cada palabra buscada tiene que aparecer en algún nombre o apellido, sin
        // importar el orden: "fernanda torres" encuentra a "María Fernanda Torres".
        const nombreCompleto = normalizar(`${p.postulante_nombres} ${p.postulante_apellidos}`)
        return palabrasBuscadas.every((palabra) => nombreCompleto.includes(palabra))
      }),
    [postulaciones, vacanteFilter, palabrasBuscadas]
  )

  // Solo tiene sentido mostrar el cupo con una vacante concreta elegida: "todas" mezcla
  // plazas de vacantes distintas y el número dejaría de significar algo.
  const vacanteElegida = vacanteFilter !== 'todas' ? vacantes.find((v) => v.id === vacanteFilter) : null
  const contratados = filtered.filter((p) => p.estado_pipeline === 'contratado').length

  async function onDragEnd(result: DropResult) {
    const { destination, source, draggableId } = result
    if (!destination || destination.droppableId === source.droppableId) return
    const estadoActual = source.droppableId as EstadoPipeline
    const nuevoEstado = destination.droppableId as EstadoPipeline
    const postulacion = postulaciones.find((p) => p.id === draggableId)
    if (postulacion && pideAgendarEntrevista(postulacion, nuevoEstado)) return abrirAgenda(postulacion)
    if (postulacion && pideResultadoDeEntrevista(postulacion, nuevoEstado)) return abrirResultado(postulacion, nuevoEstado)
    const etiqueta = PIPELINE_STAGES.find((s) => s.key === nuevoEstado)?.label ?? nuevoEstado
    const pregunta = esRetroceso(estadoActual, nuevoEstado)
      ? `Esto es un retroceso: ¿mover esta postulación de vuelta a "${etiqueta}"?`
      : '¿Está seguro de avanzar con este candidato a la siguiente etapa?'
    if (!window.confirm(pregunta)) return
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
    <div className="flex h-full flex-col gap-6">
      <div className="flex shrink-0 flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold text-slate-900">Pipeline de Reclutamiento</h1>
          <p className="text-sm text-slate-500">
            Arrastra una tarjeta para moverla de etapa, o haz doble clic para elegir el destino
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400" size={14} />
            <input
              type="text"
              value={busqueda}
              onChange={(e) => setBusqueda(e.target.value)}
              placeholder="Buscar candidato por nombre..."
              className="w-64 rounded-lg border border-slate-300 py-2 pl-8 pr-7 text-sm"
            />
            {busqueda && (
              <button
                type="button"
                onClick={() => setBusqueda('')}
                title="Limpiar búsqueda"
                className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600"
              >
                <X size={14} />
              </button>
            )}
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
      </div>

      {filtered.length === 0 ? (
        <EmptyState
          icon={ShieldCheck}
          title="Sin postulaciones"
          description={
            palabrasBuscadas.length > 0
              ? `Nadie coincide con "${busqueda.trim()}".`
              : 'No hay postulaciones para esta vacante todavía.'
          }
        />
      ) : (
        <DragDropContext onDragEnd={onDragEnd}>
          {/* Un solo contenedor con scroll para los dos ejes: la librería de arrastre no
              admite scroll por columna dentro de otro scroll horizontal. */}
          <div className="min-h-64 flex-1 overflow-auto">
            <div className="flex min-h-full w-max gap-4">
              {PIPELINE_STAGES.map((stage) => {
                const todos = filtered.filter((p) => p.estado_pipeline === stage.key)
                const esRecibida = stage.key === 'postulacion_revisada'
                // Dentro de "Postulación Recibida": los sugeridos ordenados de mayor a
                // menor puntaje primero, y los que no son (automático sin rescatar, o
                // descartados a mano) aparte, detrás del botón — ver criterio 4 del
                // requerimiento. Un rescatado ya cuenta como sugerido (se le dio la
                // oportunidad), aunque el puntaje que lo descartó siga sin cambiar.
                const noEsSugerido = (p: (typeof todos)[number]) =>
                  (p.descartado_automatico && !p.rescatado) || p.descartado_manual
                const sugeridos = esRecibida
                  ? [...todos].filter((p) => !noEsSugerido(p)).sort((a, b) => (b.match_score ?? -1) - (a.match_score ?? -1))
                  : todos
                const todosLosDescartados = esRecibida ? todos.filter(noEsSugerido) : []
                const descartados =
                  filtroDescartados === 'manuales'
                    ? todosLosDescartados.filter((p) => p.descartado_manual)
                    : filtroDescartados === 'automaticos'
                      ? todosLosDescartados.filter((p) => p.descartado_automatico && !p.rescatado)
                      : todosLosDescartados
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
                        <div
                          className={`sticky top-0 z-20 -mx-2 -mt-2 mb-1 rounded-t-lg px-2 pb-1 pt-2 ${
                            snapshot.isDraggingOver ? 'bg-brand-50' : esRecibida && verDescartados ? 'bg-red-50' : 'bg-slate-100'
                          }`}
                        >
                          <div className="mb-1 flex items-center justify-between px-1">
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
                          {esRecibida && verDescartados && (
                            <select
                              value={filtroDescartados}
                              onChange={(e) => setFiltroDescartados(e.target.value as typeof filtroDescartados)}
                              className="mb-1 w-full rounded border border-red-200 bg-white px-1.5 py-1 text-[10px] text-red-700"
                            >
                              <option value="todos">Todos los descartados</option>
                              <option value="manuales">Solo descartados a mano</option>
                              <option value="automaticos">Solo descartados por puntaje</option>
                            </select>
                          )}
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
          </div>
        </DragDropContext>
      )}

      <DetalleCandidatoPanel />
      <AgendarEntrevistaModal />
      <ResultadoEntrevistaModal />
    </div>
  )
}
