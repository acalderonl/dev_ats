import { useRef, useState } from 'react'
import { Draggable } from '@hello-pangea/dnd'
import { Briefcase, CalendarClock, Trash2 } from 'lucide-react'
import { toast } from 'sonner'
import { Badge } from '@/components/common/Badge'
import { AvatarIniciales } from '@/components/common/AvatarIniciales'
import { AnilloPorcentaje } from '@/components/common/AnilloPorcentaje'
import { AnilloTest } from '@/components/common/AnilloTest'
import { useDataStore } from '@/store/dataStore'
import { fechaYHora } from '@/lib/fechas'
import { esRetroceso, pideAgendarEntrevista, pideResultadoDeEntrevista, PIPELINE_STAGES } from '@/lib/pipelineStages'
import { ApiError } from '@/lib/apiClient'
import type { Postulacion } from '@/types'

const ORIGEN_TONE: Record<string, 'blue' | 'green' | 'slate'> = { LinkedIn: 'blue', WhatsApp: 'green', Directo: 'slate' }

// Para no abrir el panel y el menú de mover a la vez: un clic sencillo espera un
// instante por si llega un segundo (doble clic) antes de disparar su propia acción.
const ESPERA_DOBLE_CLIC_MS = 220

export function KanbanCard({ postulacion, index }: { postulacion: Postulacion; index: number }) {
  const abrirDetalleCandidato = useDataStore((s) => s.abrirDetalleCandidato)
  const movePostulacionStage = useDataStore((s) => s.movePostulacionStage)
  const abrirAgenda = useDataStore((s) => s.abrirAgenda)
  const abrirResultado = useDataStore((s) => s.abrirResultado)
  const descartarManualPostulacion = useDataStore((s) => s.descartarManualPostulacion)
  const deshacerDescarteManualPostulacion = useDataStore((s) => s.deshacerDescarteManualPostulacion)
  const borrarPostulacionCompleta = useDataStore((s) => s.borrarPostulacionCompleta)
  const [menuAbierto, setMenuAbierto] = useState(false)
  const clicPendiente = useRef<number | null>(null)
  const menuRef = useRef<HTMLDivElement>(null)

  function alSoltarClic() {
    if (menuAbierto) {
      setMenuAbierto(false)
      return
    }
    if (clicPendiente.current) {
      window.clearTimeout(clicPendiente.current)
      clicPendiente.current = null
      return
    }
    clicPendiente.current = window.setTimeout(() => {
      clicPendiente.current = null
      abrirDetalleCandidato(postulacion.id)
    }, ESPERA_DOBLE_CLIC_MS)
  }

  function alDobleClic() {
    if (clicPendiente.current) {
      window.clearTimeout(clicPendiente.current)
      clicPendiente.current = null
    }
    setMenuAbierto(true)
  }

  async function moverA(etiqueta: string, estado: Postulacion['estado_pipeline']) {
    setMenuAbierto(false)
    if (estado === postulacion.estado_pipeline) return
    if (pideAgendarEntrevista(postulacion, estado)) return abrirAgenda(postulacion)
    if (pideResultadoDeEntrevista(postulacion, estado)) return abrirResultado(postulacion, estado)
    const pregunta = esRetroceso(postulacion.estado_pipeline, estado)
      ? `Esto es un retroceso: ¿mover esta postulación de vuelta a "${etiqueta}"?`
      : '¿Está seguro de avanzar con este candidato a la siguiente etapa?'
    if (!window.confirm(pregunta)) return
    try {
      await movePostulacionStage(postulacion.id, estado)
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : 'Ocurrió un error inesperado')
    }
  }

  async function alDescartarManualmente() {
    setMenuAbierto(false)
    if (!window.confirm('¿Descartar a este candidato de "sugeridos"? Se puede deshacer en cualquier momento.')) return
    try {
      await descartarManualPostulacion(postulacion.id)
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : 'Ocurrió un error inesperado')
    }
  }

  async function alVolverASugerido() {
    setMenuAbierto(false)
    if (!window.confirm('¿Volver a mostrar a este candidato entre los sugeridos?')) return
    try {
      await deshacerDescarteManualPostulacion(postulacion.id)
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : 'Ocurrió un error inesperado')
    }
  }

  async function alBorrarCompleto() {
    setMenuAbierto(false)
    const nombre = `${postulacion.postulante_nombres} ${postulacion.postulante_apellidos}`
    if (
      !window.confirm(
        `Esto borra a ${nombre} por completo de la base de datos: todas sus postulaciones, su perfil y sus ` +
          'archivos (CV, foto, videos). No se puede deshacer, pero después podrá volver a postularse desde cero. ' +
          '¿Continuar?'
      )
    )
      return
    try {
      await borrarPostulacionCompleta(postulacion.id)
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : 'Ocurrió un error inesperado')
    }
  }

  return (
    <Draggable draggableId={postulacion.id} index={index}>
      {(provided, snapshot) => (
        <div
          ref={provided.innerRef}
          {...provided.draggableProps}
          {...provided.dragHandleProps}
          onClick={alSoltarClic}
          onDoubleClick={alDobleClic}
          className={`relative mb-2 cursor-pointer rounded-lg border p-3 shadow-sm transition-shadow ${
            postulacion.antecedentes?.con_observacion
              ? 'border-orange-400 bg-orange-100'
              : postulacion.descartado_manual
                ? 'border-red-300 bg-red-50/60'
                : postulacion.rescatado
                  ? 'border-rose-300 bg-rose-50'
                  : postulacion.descartado_automatico
                    ? 'border-red-200 bg-red-50/40'
                    : 'border-slate-200 bg-white'
          } ${snapshot.isDragging ? 'shadow-md ring-2 ring-brand-300' : ''}`}
        >
          <div className="flex items-start justify-between gap-2">
            <div className="flex min-w-0 items-center gap-2">
              <AvatarIniciales
                nombres={postulacion.postulante_nombres}
                apellidos={postulacion.postulante_apellidos}
                size="sm"
              />
              <p className="truncate text-sm font-medium text-slate-800">
                {postulacion.postulante_nombres} {postulacion.postulante_apellidos}
              </p>
            </div>
            <div className="flex shrink-0 flex-col items-end gap-1">
              {postulacion.descartado_manual && (
                <span className="rounded-full bg-red-100 px-1.5 py-0.5 text-[9px] font-semibold uppercase text-red-700">
                  Descartado a mano
                </span>
              )}
              {postulacion.rescatado && (
                <span className="rounded-full bg-rose-100 px-1.5 py-0.5 text-[9px] font-semibold uppercase text-rose-700">
                  Rescatado
                </span>
              )}
              {postulacion.match_score !== null && <AnilloPorcentaje porcentaje={postulacion.match_score} />}
              {postulacion.test_psicometrico && <AnilloTest test={postulacion.test_psicometrico} />}
            </div>
          </div>
          <p className="mt-1.5 flex items-center gap-1 text-xs text-slate-500">
            <Briefcase size={12} /> {postulacion.vacante_titulo}
          </p>
          {postulacion.estado_pipeline === 'entrevista' && postulacion.entrevista && (
            <div className="mt-2 rounded-md bg-brand-50 px-2 py-1.5 text-xs text-brand-800">
              <p className="flex items-center gap-1 font-medium">
                <CalendarClock size={12} className="shrink-0" /> {fechaYHora(postulacion.entrevista.fecha_hora)}
              </p>
              <p className="mt-0.5 truncate">Entrevista: {postulacion.entrevista.entrevistador_nombre}</p>
            </div>
          )}
          <div className="mt-2 flex flex-wrap items-center gap-1.5">
            <Badge tone={ORIGEN_TONE[postulacion.origen] ?? 'slate'}>{postulacion.origen}</Badge>
            {postulacion.es_interna && <Badge tone="amber">Interno</Badge>}
            {postulacion.antecedentes?.con_observacion && <Badge tone="orange">Con observación</Badge>}
          </div>
          {postulacion.antecedentes?.con_observacion && postulacion.antecedentes.observacion && (
            <p
              title={postulacion.antecedentes.observacion}
              className="mt-2 line-clamp-2 break-words text-xs text-orange-900"
            >
              {postulacion.antecedentes.observacion}
            </p>
          )}

          {menuAbierto && (
            <div
              ref={menuRef}
              onClick={(e) => e.stopPropagation()}
              onDoubleClick={(e) => e.stopPropagation()}
              className="absolute left-2 right-2 top-full z-10 mt-1 overflow-hidden rounded-lg border border-slate-200 bg-white py-1 shadow-lg"
            >
              <p className="px-3 pb-1 pt-0.5 text-[10px] font-semibold uppercase text-slate-400">Mover a...</p>
              {PIPELINE_STAGES.map((stage) => (
                <button
                  key={stage.key}
                  type="button"
                  disabled={stage.key === postulacion.estado_pipeline}
                  onClick={() => moverA(stage.label, stage.key)}
                  className="block w-full px-3 py-1.5 text-left text-xs text-slate-700 hover:bg-slate-50 disabled:cursor-default disabled:text-slate-300 disabled:hover:bg-transparent"
                >
                  {stage.label}
                </button>
              ))}
              {postulacion.estado_pipeline === 'postulacion_revisada' && (
                <>
                  <div className="my-1 border-t border-slate-100" />
                  {postulacion.descartado_manual ? (
                    <button
                      type="button"
                      onClick={alVolverASugerido}
                      className="block w-full px-3 py-1.5 text-left text-xs text-emerald-700 hover:bg-emerald-50"
                    >
                      Volver a sugeridos
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={alDescartarManualmente}
                      className="block w-full px-3 py-1.5 text-left text-xs text-red-600 hover:bg-red-50"
                    >
                      Descartar de sugeridos
                    </button>
                  )}
                </>
              )}
              <div className="my-1 border-t border-slate-100" />
              <button
                type="button"
                onClick={alBorrarCompleto}
                className="flex w-full items-center gap-1.5 px-3 py-1.5 text-left text-xs text-red-700 hover:bg-red-50"
              >
                <Trash2 size={12} /> Borrar candidato por completo
              </button>
              <button
                type="button"
                onClick={() => setMenuAbierto(false)}
                className="block w-full px-3 py-1.5 text-left text-xs text-slate-400 hover:bg-slate-50"
              >
                Cancelar
              </button>
            </div>
          )}
        </div>
      )}
    </Draggable>
  )
}
