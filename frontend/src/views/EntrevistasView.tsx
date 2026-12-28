import { useEffect, useState } from 'react'
import { Briefcase, CalendarClock, Loader2, User } from 'lucide-react'
import { toast } from 'sonner'
import { Badge } from '@/components/common/Badge'
import { EmptyState } from '@/components/common/EmptyState'
import { ApiError } from '@/lib/apiClient'
import { fechaYHora } from '@/lib/fechas'
import { entrevistasService } from '@/services/entrevistasService'
import { useAuthStore } from '@/store/authStore'
import type { EntrevistaEnAgenda } from '@/types'

export function EntrevistasView() {
  const usuario = useAuthStore((s) => s.user)
  const [entrevistas, setEntrevistas] = useState<EntrevistaEnAgenda[] | null>(null)
  const soloLasSuyas = usuario?.rol !== 'super_admin' && usuario?.rol !== 'reclutador'

  useEffect(() => {
    entrevistasService
      .list()
      .then(setEntrevistas)
      .catch((err) => {
        toast.error(err instanceof ApiError ? err.message : 'Ocurrió un error inesperado')
        setEntrevistas([])
      })
  }, [])

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl font-semibold text-slate-900">Entrevistas</h1>
        <p className="text-sm text-slate-500">
          {soloLasSuyas
            ? 'Los candidatos que te toca entrevistar, por fecha.'
            : 'Los candidatos en etapa de entrevista, por fecha, y quién entrevista a cada uno.'}
        </p>
      </div>

      {entrevistas === null ? (
        <div className="flex justify-center py-12 text-slate-400">
          <Loader2 className="animate-spin" size={24} />
        </div>
      ) : entrevistas.length === 0 ? (
        <EmptyState icon={CalendarClock} title="Sin entrevistas agendadas" />
      ) : (
        <ul className="space-y-2">
          {entrevistas.map((e) => (
            <li
              key={e.id}
              className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white px-4 py-3"
            >
              <div className="min-w-0">
                <p className="text-sm font-medium text-slate-800">{e.candidato}</p>
                <p className="mt-0.5 flex items-center gap-1 text-xs text-slate-500">
                  <Briefcase size={12} /> {e.vacante_titulo}
                </p>
              </div>
              <div className="text-right">
                <p className="flex items-center justify-end gap-1.5 text-sm font-medium text-slate-800">
                  {new Date(e.fecha_hora) < new Date() && <Badge tone="amber">Fecha pasada</Badge>}
                  <CalendarClock size={14} className="text-brand-600" /> {fechaYHora(e.fecha_hora)}
                </p>
                <p className="mt-0.5 flex items-center justify-end gap-1 text-xs text-slate-500">
                  <User size={12} /> {e.entrevistador_id === usuario?.id ? 'Tú' : e.entrevistador_nombre}
                </p>
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
