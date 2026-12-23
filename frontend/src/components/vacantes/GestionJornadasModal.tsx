import { useEffect, useState } from 'react'
import { Loader2, Plus, Trash2 } from 'lucide-react'
import { toast } from 'sonner'
import { Modal } from '@/components/common/Modal'
import { configuracionService } from '@/services/vacantesService'
import { ApiError } from '@/lib/apiClient'
import type { Jornada } from '@/types'

function errorMessage(err: unknown): string {
  return err instanceof ApiError ? err.message : 'Ocurrió un error inesperado'
}

/**
 * CRUD de las jornadas, igual que "Gestionar" en los catálogos de Cargos: se abre
 * desde el engranaje junto al selector de horario de la vacante, en vez de mandar a
 * Configuración y perder lo que ya se llevaba escrito en el formulario.
 */
export function GestionJornadasModal({
  open,
  onClose,
  onCambio,
}: {
  open: boolean
  onClose: () => void
  /** Se llama cada vez que la lista cambia, para que el selector de la vacante se
   * actualice sin tener que cerrar y volver a abrir el formulario. */
  onCambio: () => void
}) {
  const [jornadas, setJornadas] = useState<Jornada[]>([])
  const [cargando, setCargando] = useState(true)
  const [nueva, setNueva] = useState({ nombre: '', horas: '' })
  const [guardando, setGuardando] = useState(false)
  const [eliminandoId, setEliminandoId] = useState<number | null>(null)

  useEffect(() => {
    if (!open) return
    setCargando(true)
    configuracionService
      .jornadas()
      .then(setJornadas)
      .catch((err) => toast.error(errorMessage(err)))
      .finally(() => setCargando(false))
  }, [open])

  async function crear() {
    if (!nueva.nombre.trim() || !nueva.horas) return
    setGuardando(true)
    try {
      await configuracionService.crearJornada(nueva)
      setJornadas(await configuracionService.jornadas())
      setNueva({ nombre: '', horas: '' })
      onCambio()
      toast.success('Jornada creada')
    } catch (err) {
      toast.error(errorMessage(err))
    } finally {
      setGuardando(false)
    }
  }

  async function eliminar(id: number) {
    setEliminandoId(id)
    try {
      await configuracionService.eliminarJornada(id)
      setJornadas(await configuracionService.jornadas())
      onCambio()
    } catch (err) {
      toast.error(errorMessage(err))
    } finally {
      setEliminandoId(null)
    }
  }

  return (
    <Modal open={open} onClose={onClose} title="Jornadas laborales">
      <div className="space-y-4">
        <p className="text-xs text-slate-500">
          Alimentan el selector de horario de la vacante. La hora de salida se calcula con estas horas.
        </p>

        {cargando ? (
          <div className="flex items-center gap-2 py-4 text-sm text-slate-400">
            <Loader2 size={15} className="animate-spin" /> Cargando...
          </div>
        ) : (
          <div className="space-y-2">
            {jornadas.map((j) => (
              <div
                key={j.id}
                className="flex items-center justify-between rounded-lg border border-slate-200 px-3 py-2"
              >
                <span className="text-sm text-slate-700">{j.nombre}</span>
                <div className="flex items-center gap-3">
                  <span className="text-xs text-slate-500">{Number(j.horas)} h</span>
                  <button
                    onClick={() => eliminar(j.id)}
                    disabled={eliminandoId === j.id}
                    className="rounded-md p-1 text-slate-400 hover:bg-red-50 hover:text-red-600 disabled:opacity-50"
                    title="Eliminar"
                  >
                    {eliminandoId === j.id ? (
                      <Loader2 size={14} className="animate-spin" />
                    ) : (
                      <Trash2 size={14} />
                    )}
                  </button>
                </div>
              </div>
            ))}
            {jornadas.length === 0 && (
              <p className="rounded-lg border border-dashed border-slate-200 px-3 py-4 text-center text-xs text-slate-400">
                Todavía no hay jornadas. Crea la primera abajo.
              </p>
            )}
          </div>
        )}

        <div className="flex gap-2">
          <input
            value={nueva.nombre}
            onChange={(e) => setNueva((n) => ({ ...n, nombre: e.target.value }))}
            placeholder="Nombre (ej. Jornada de 6 horas)"
            className="flex-1 rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-brand-500 focus:outline-none focus:ring-1 focus:ring-brand-500"
          />
          <input
            type="number"
            step="0.5"
            min="0.5"
            max="24"
            value={nueva.horas}
            onChange={(e) => setNueva((n) => ({ ...n, horas: e.target.value }))}
            placeholder="Horas"
            className="w-24 rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-brand-500 focus:outline-none focus:ring-1 focus:ring-brand-500"
          />
          <button
            type="button"
            onClick={crear}
            disabled={guardando}
            className="flex items-center gap-1 rounded-lg border border-slate-300 px-3 text-sm text-slate-600 hover:bg-slate-50 disabled:opacity-50"
          >
            {guardando ? <Loader2 size={15} className="animate-spin" /> : <Plus size={15} />}
          </button>
        </div>
      </div>
    </Modal>
  )
}
