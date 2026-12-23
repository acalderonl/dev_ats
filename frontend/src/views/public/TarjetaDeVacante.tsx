import { Link } from 'react-router-dom'
import { ArrowRight, Building2, Calendar, Clock, DollarSign } from 'lucide-react'
import type { VacanteListaPublica } from '@/types'

/** La tarjeta de una vacante en un listado público: la landing y el portal interno
 *  pintan exactamente la misma tarjeta, solo cambia de dónde sale la lista — y, por
 *  eso, el enlace que arma cada una. El portal interno pasa `canal="interno"` para
 *  que una vacante "mixta" (pública + interna) sepa, en toda la cadena hasta
 *  postular, que quien la abre ya pasó por esa valla. */
export function TarjetaDeVacante({
  vacante: v,
  demora = 0,
  canal,
}: {
  vacante: VacanteListaPublica
  demora?: number
  canal?: 'interno'
}) {
  return (
    <Link
      to={canal ? `/vacantes/${v.slug}?canal=${canal}` : `/vacantes/${v.slug}`}
      style={{ animationDelay: `${demora}ms` }}
      className="motion-safe:animate-aparece-arriba group flex flex-col justify-between rounded-2xl border border-slate-100 bg-white p-5 shadow-sm transition-all hover:-translate-y-0.5 hover:border-brand-200 hover:shadow-md"
    >
      <div>
        <div className="flex items-start justify-between gap-3">
          <h2 className="text-base font-semibold leading-snug text-slate-900 group-hover:text-brand-700">
            {v.titulo}
          </h2>
          {v.tipo_contrato && (
            <span className="shrink-0 rounded-full bg-brand-50 px-2.5 py-1 text-xs font-medium text-brand-700">
              {v.tipo_contrato}
            </span>
          )}
        </div>
        <p className="mt-1 flex items-center gap-1.5 text-sm text-slate-500">
          <Building2 size={14} className="shrink-0 text-slate-400" />
          {v.departamento}
        </p>

        <div className="mt-4 flex flex-wrap gap-x-4 gap-y-1.5 text-xs text-slate-500">
          <span className="flex items-center gap-1">
            <DollarSign size={12} className="text-slate-400" />
            {v.remuneracion ? `$${Number(v.remuneracion).toFixed(2)}` : 'A convenir'}
          </span>
          {v.hora_entrada && v.hora_salida && (
            <span className="flex items-center gap-1">
              <Clock size={12} className="text-slate-400" />
              {v.hora_entrada.slice(0, 5)} – {v.hora_salida.slice(0, 5)}
            </span>
          )}
          <span className="flex items-center gap-1">
            <Calendar size={12} className="text-slate-400" />
            Hasta el {new Date(v.fecha_limite).toLocaleDateString('es-EC')}
          </span>
        </div>
      </div>

      <div className="mt-5 flex items-center justify-end gap-1 border-t border-slate-100 pt-3 text-sm font-medium text-brand-600">
        Ver vacante
        <ArrowRight size={14} className="transition-transform group-hover:translate-x-0.5" />
      </div>
    </Link>
  )
}
