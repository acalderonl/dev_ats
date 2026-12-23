import { Link } from 'react-router-dom'
import { ArrowLeft } from 'lucide-react'
import { PoliticaPrivacidadContenido } from './PoliticaPrivacidadContenido'

export function PoliticaPrivacidadView() {
  return (
    <div className="min-h-screen bg-slate-50 px-4 py-10">
      <div className="mx-auto max-w-2xl">
        <Link to="/" className="inline-flex items-center gap-1.5 text-sm font-medium text-slate-500 hover:text-slate-700">
          <ArrowLeft size={15} /> Volver
        </Link>

        <div className="mt-4 rounded-xl border border-slate-200 bg-white p-6 shadow-sm sm:p-8">
          <p className="text-xs font-medium uppercase tracking-wider text-escudo">
            Academia Naval Almirante Illingworth
          </p>
          <h1 className="mt-1 text-xl font-semibold text-slate-900">
            Política de privacidad para postulantes
          </h1>
          <div className="mt-6">
            <PoliticaPrivacidadContenido />
          </div>
        </div>
      </div>
    </div>
  )
}
