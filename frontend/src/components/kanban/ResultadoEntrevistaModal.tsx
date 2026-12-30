import { useState, type FormEvent } from 'react'
import { Loader2 } from 'lucide-react'
import { toast } from 'sonner'
import { Modal } from '@/components/common/Modal'
import { ApiError } from '@/lib/apiClient'
import { PIPELINE_STAGES } from '@/lib/pipelineStages'
import { useDataStore } from '@/store/dataStore'
import type { EstadoPipeline, Postulacion } from '@/types'

/**
 * Si la entrevista consideró idóneo al candidato. Sale al pasarlo a "Evaluaciones" y, si
 * se saltó la entrevista, al cerrar su proceso. El resultado no impide avanzar.
 */
export function ResultadoEntrevistaModal() {
  const pendiente = useDataStore((s) => s.resultadoPendiente)
  return pendiente && <Formulario key={pendiente.postulacion.id} {...pendiente} />
}

function Formulario({ postulacion, destino }: { postulacion: Postulacion; destino: EstadoPipeline }) {
  const cerrarResultado = useDataStore((s) => s.cerrarResultado)
  const registrarResultado = useDataStore((s) => s.registrarResultado)
  const [idoneo, setIdoneo] = useState<boolean | null>(postulacion.resultado_entrevista?.idoneo ?? null)
  const [leido, setLeido] = useState(false)
  const [guardando, setGuardando] = useState(false)
  const etapa = PIPELINE_STAGES.find((s) => s.key === destino)?.label ?? destino

  async function guardar(e: FormEvent) {
    e.preventDefault()
    if (idoneo === null || !leido) return
    setGuardando(true)
    try {
      await registrarResultado(postulacion.id, destino, { idoneo, leido })
      toast.success(`Resultado registrado. El candidato pasó a ${etapa}.`)
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : 'Ocurrió un error inesperado')
      setGuardando(false)
    }
  }

  return (
    <Modal open onClose={cerrarResultado} title="Resultado de la entrevista">
      <form onSubmit={guardar} className="space-y-4">
        <fieldset>
          <legend className="text-sm text-slate-700">
            De acuerdo a la entrevista del candidato{' '}
            <span className="font-semibold text-slate-900">
              {postulacion.postulante_nombres} {postulacion.postulante_apellidos}
            </span>
            , lo considera:
          </legend>
          <div className="mt-3 grid grid-cols-2 gap-3">
            {[true, false].map((valor) => (
              <label
                key={String(valor)}
                className={`flex cursor-pointer items-center gap-2 rounded-lg border px-3 py-2.5 text-sm font-medium ${
                  idoneo === valor
                    ? 'border-brand-600 bg-brand-50 text-brand-800'
                    : 'border-slate-300 text-slate-700 hover:bg-slate-50'
                }`}
              >
                <input
                  type="radio"
                  name="resultado-entrevista"
                  checked={idoneo === valor}
                  onChange={() => setIdoneo(valor)}
                  className="accent-brand-600"
                />
                {valor ? 'Idóneo' : 'No idóneo'}
              </label>
            ))}
          </div>
        </fieldset>
        <label className="flex cursor-pointer items-center gap-2 text-sm text-slate-700">
          <input
            type="checkbox"
            checked={leido}
            onChange={(e) => setLeido(e.target.checked)}
            className="h-4 w-4 accent-brand-600"
          />
          He leído lo mencionado
        </label>
        <div className="flex gap-2 pt-1">
          <button
            type="button"
            onClick={cerrarResultado}
            className="flex-1 rounded-lg border border-slate-300 py-2.5 text-sm font-medium text-slate-600 hover:bg-slate-50"
          >
            Cancelar
          </button>
          <button
            type="submit"
            disabled={guardando || idoneo === null || !leido}
            className="flex flex-1 items-center justify-center gap-2 rounded-lg bg-brand-600 py-2.5 text-sm font-medium text-white hover:bg-brand-700 disabled:opacity-60"
          >
            {guardando && <Loader2 size={14} className="animate-spin" />} Pasar a {etapa}
          </button>
        </div>
      </form>
    </Modal>
  )
}
