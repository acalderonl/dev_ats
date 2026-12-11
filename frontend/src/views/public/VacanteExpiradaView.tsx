import { Link } from 'react-router-dom'
import { Briefcase } from 'lucide-react'

export function VacanteExpiradaView() {
  return (
    <div className="flex min-h-screen flex-col items-center justify-center bg-slate-50 px-4 text-center">
      <img src="/escudo-anai.svg" alt="Escudo de la ANAI" className="h-20 w-auto" />
      <p className="mt-3 text-xs font-medium uppercase tracking-wider text-escudo">
        Academia Naval Almirante Illingworth
      </p>
      <h1 className="mt-6 text-xl font-semibold text-slate-900">Esta vacante ha expirado</h1>
      <p className="mt-2 max-w-md text-sm text-slate-500">
        Lo sentimos, esta oferta laboral ya no está disponible. Pronto esperamos tener algo que te
        interese: visita nuestras vacantes.
      </p>
      <Link
        to="/"
        className="mt-6 flex items-center gap-2 rounded-lg bg-brand-600 px-5 py-2.5 text-sm font-medium text-white hover:bg-brand-700"
      >
        <Briefcase size={18} /> Ver nuestras vacantes
      </Link>
    </div>
  )
}
