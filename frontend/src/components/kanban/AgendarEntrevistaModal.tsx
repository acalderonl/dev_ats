import { useEffect, useState, type FormEvent } from 'react'
import { Loader2 } from 'lucide-react'
import { toast } from 'sonner'
import { Modal } from '@/components/common/Modal'
import { ApiError } from '@/lib/apiClient'
import { paraInputs } from '@/lib/fechas'
import { entrevistasService } from '@/services/entrevistasService'
import { useDataStore } from '@/store/dataStore'
import type { Entrevistador, Postulacion } from '@/types'

function errorMessage(err: unknown): string {
  return err instanceof ApiError ? err.message : 'Ocurrió un error inesperado'
}

/**
 * Día, hora y entrevistador. Sale antes de pasar a alguien a "Entrevista" (sin esto no
 * se mueve) y también para cambiar una entrevista ya agendada.
 */
export function AgendarEntrevistaModal() {
  const postulacion = useDataStore((s) => s.agendando)
  // El formulario se monta de nuevo con cada candidato: nunca arrastra los datos del anterior.
  return postulacion && <Formulario key={postulacion.id} postulacion={postulacion} />
}

function Formulario({ postulacion }: { postulacion: Postulacion }) {
  const cerrarAgenda = useDataStore((s) => s.cerrarAgenda)
  const agendarEntrevista = useDataStore((s) => s.agendarEntrevista)
  const previa = postulacion.entrevista
  const inicial = previa ? paraInputs(new Date(previa.fecha_hora)) : { dia: '', hora: '' }
  const [dia, setDia] = useState(inicial.dia)
  const [hora, setHora] = useState(inicial.hora)
  const [entrevistadorId, setEntrevistadorId] = useState(previa?.entrevistador_id ?? '')
  const [entrevistadores, setEntrevistadores] = useState<Entrevistador[] | null>(null)
  const [guardando, setGuardando] = useState(false)

  const yaEstaEnEntrevista = postulacion.estado_pipeline === 'entrevista'

  useEffect(() => {
    entrevistasService
      .entrevistadores()
      .then((lista) => {
        setEntrevistadores(lista)
        // Si a quien estaba asignado lo desactivaron, hay que elegir a otra persona.
        setEntrevistadorId((id) => (lista.some((e) => e.id === id) ? id : ''))
      })
      .catch((err) => toast.error(errorMessage(err)))
  }, [])

  async function guardar(e: FormEvent) {
    e.preventDefault()
    const cuando = new Date(`${dia}T${hora}`)
    if (cuando <= new Date()) return toast.error('La fecha y la hora de la entrevista ya pasaron.')
    setGuardando(true)
    try {
      await agendarEntrevista(postulacion, { fecha_hora: cuando.toISOString(), entrevistador_id: entrevistadorId })
      toast.success(yaEstaEnEntrevista ? 'Entrevista actualizada' : 'Entrevista agendada')
    } catch (err) {
      toast.error(errorMessage(err))
      setGuardando(false)
    }
  }

  const campo = 'mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm'
  return (
    <Modal open onClose={cerrarAgenda} title={yaEstaEnEntrevista ? 'Cambiar entrevista' : 'Agendar entrevista'}>
      <form onSubmit={guardar} className="space-y-4">
        <p className="text-sm text-slate-600">
          <span className="font-medium text-slate-800">
            {postulacion.postulante_nombres} {postulacion.postulante_apellidos}
          </span>
          {' · '}
          {postulacion.vacante_titulo}
        </p>
        <div className="grid grid-cols-2 gap-3">
          <label className="text-sm font-medium text-slate-700">
            Día
            <input
              type="date"
              required
              min={paraInputs(new Date()).dia}
              value={dia}
              onChange={(e) => setDia(e.target.value)}
              className={campo}
            />
          </label>
          <label className="text-sm font-medium text-slate-700">
            Hora
            <input type="time" required value={hora} onChange={(e) => setHora(e.target.value)} className={campo} />
          </label>
        </div>
        <label className="block text-sm font-medium text-slate-700">
          ¿Quién lo va a entrevistar?
          <select
            required
            value={entrevistadorId}
            onChange={(e) => setEntrevistadorId(e.target.value)}
            disabled={entrevistadores === null}
            className={campo}
          >
            <option value="">{entrevistadores === null ? 'Cargando...' : 'Selecciona un usuario'}</option>
            {entrevistadores?.map((u) => (
              <option key={u.id} value={u.id}>
                {u.nombres} {u.apellidos}
              </option>
            ))}
          </select>
        </label>
        <div className="flex gap-2 pt-1">
          <button
            type="button"
            onClick={cerrarAgenda}
            className="flex-1 rounded-lg border border-slate-300 py-2.5 text-sm font-medium text-slate-600 hover:bg-slate-50"
          >
            Cancelar
          </button>
          <button
            type="submit"
            disabled={guardando}
            className="flex flex-1 items-center justify-center gap-2 rounded-lg bg-brand-600 py-2.5 text-sm font-medium text-white hover:bg-brand-700 disabled:opacity-60"
          >
            {guardando && <Loader2 size={14} className="animate-spin" />}
            {yaEstaEnEntrevista ? 'Guardar cambios' : 'Agendar y pasar a Entrevista'}
          </button>
        </div>
      </form>
    </Modal>
  )
}
