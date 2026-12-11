import { useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { Briefcase, LogIn, Lock, Search, SearchX } from 'lucide-react'
import { toast } from 'sonner'
import { publicService } from '@/services/publicService'
import { ApiError } from '@/lib/apiClient'
import type { VacanteListaPublica } from '@/types'
import { TarjetaDeVacante } from './TarjetaDeVacante'

function errorMessage(err: unknown): string {
  return err instanceof ApiError ? err.message : 'No se pudo cargar la lista de vacantes'
}

function sinTildes(texto: string): string {
  return texto.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()
}

/**
 * La landing antes del login: lo primero que ve cualquier visitante. Por eso vive
 * fuera de `AppLayout` y no pide sesión —el botón «Ingresar», arriba a la derecha, es
 * la puerta al sistema de siempre, para quien ya tiene cuenta.
 */
export function PortalEmpleosView() {
  const [vacantes, setVacantes] = useState<VacanteListaPublica[]>([])
  const [loading, setLoading] = useState(true)
  const [busqueda, setBusqueda] = useState('')
  const [departamento, setDepartamento] = useState('')

  useEffect(() => {
    publicService
      .listarVacantes()
      .then(setVacantes)
      .catch((err) => toast.error(errorMessage(err)))
      .finally(() => setLoading(false))
  }, [])

  const departamentos = useMemo(
    () => Array.from(new Set(vacantes.map((v) => v.departamento))).sort((a, b) => a.localeCompare(b)),
    [vacantes]
  )

  const filtradas = useMemo(() => {
    const termino = sinTildes(busqueda.trim())
    return vacantes.filter((v) => {
      if (departamento && v.departamento !== departamento) return false
      if (!termino) return true
      return sinTildes(`${v.titulo} ${v.cargo_nombre} ${v.departamento}`).includes(termino)
    })
  }, [vacantes, busqueda, departamento])

  return (
    <div className="min-h-screen bg-slate-50">
      {/* Fija arriba: en una página que se desplaza mucho (muchas vacantes), el acceso
          al login y la marca tienen que seguir a la vista siempre. */}
      <header className="sticky top-0 z-20 border-b border-slate-200 bg-white/90 backdrop-blur">
        <div className="mx-auto flex max-w-6xl items-center justify-between px-5 py-3 sm:px-8">
          <img src="/escudo-anai.svg" alt="Escudo de la ANAI" className="h-9 w-auto" />
          <div className="flex items-center gap-2">
            <Link
              to="/vacantes-internas"
              className="flex items-center gap-2 rounded-lg border border-slate-200 px-4 py-2 text-sm font-medium text-slate-600 transition-colors hover:border-brand-300 hover:bg-brand-50 hover:text-brand-700"
            >
              <Lock size={14} /> Vacantes internas
            </Link>
            <Link
              to="/login"
              className="flex items-center gap-2 rounded-lg border border-slate-200 px-4 py-2 text-sm font-medium text-slate-600 transition-colors hover:border-brand-300 hover:bg-brand-50 hover:text-brand-700"
            >
              <LogIn size={15} /> Ingresar
            </Link>
          </div>
        </div>
      </header>

      {/* La foto de portada de la institución, con un degradado encima para que el
          texto blanco siga leyéndose encima de cualquier parte de la imagen. */}
      <section className="relative overflow-hidden pb-12 pt-16 sm:pt-20">
        {/* Desenfocada y oscurecida a propósito: es textura de fondo, no un segundo
            afiche —su propio texto competiría con el título de la página. */}
        <img
          src="/anai-cover.jpg"
          alt=""
          aria-hidden
          className="absolute inset-0 h-full w-full scale-105 object-cover blur-[2px]"
        />
        <div aria-hidden className="absolute inset-0 bg-brand-900/80" />
        <div
          aria-hidden
          className="absolute inset-0 bg-gradient-to-br from-brand-900/90 via-brand-800/70 to-brand-600/60"
        />
        <div
          aria-hidden
          className="motion-safe:animate-flotar-lento pointer-events-none absolute -left-20 -top-16 h-72 w-72 rounded-full bg-brand-400/20 blur-3xl"
        />
        <div
          aria-hidden
          className="motion-safe:animate-flotar pointer-events-none absolute -right-10 top-24 h-56 w-56 rounded-full bg-white/10 blur-3xl"
        />

        <div className="motion-safe:animate-aparece-arriba relative mx-auto max-w-6xl px-5 text-center sm:px-8">
          <span className="inline-flex items-center gap-1.5 rounded-full bg-white/10 px-3 py-1 text-xs font-medium text-brand-100 ring-1 ring-inset ring-white/20">
            <Briefcase size={13} /> Academia Naval Almirante Illingworth
          </span>
          <h1 className="mt-5 text-3xl font-semibold tracking-tight text-white sm:text-4xl">
            Construye tu carrera con nosotros
          </h1>
          <p className="mx-auto mt-3 max-w-xl text-sm text-brand-100 sm:text-base">
            Estas son las vacantes abiertas hoy. Elige una y postula en pocos minutos.
          </p>
        </div>
      </section>

      {/* Sin solapar el degradado: un `<select>` nativo que queda a caballo entre el
          degradado y el blanco hace que Chrome "sangre" el azul de abajo sobre su
          fondo —un problema real de composición, no solo estético—. La barra queda
          flush justo donde termina el encabezado, sin margen negativo ni animación
          de entrada: es un control fijo, no contenido que aparece. */}
      <main className="mx-auto max-w-6xl px-5 sm:px-8">
        <div className="flex flex-col gap-3 rounded-2xl border border-slate-100 bg-white p-4 shadow-xl shadow-brand-900/10 sm:flex-row sm:items-center">
          <div className="relative flex-1">
            <Search size={16} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
            <input
              value={busqueda}
              onChange={(e) => setBusqueda(e.target.value)}
              placeholder="Buscar por cargo o palabra clave..."
              className="w-full rounded-lg border border-slate-300 bg-slate-50 py-2.5 pl-9 pr-3 text-sm focus:border-brand-500 focus:bg-white focus:outline-none focus:ring-1 focus:ring-brand-500"
            />
          </div>
          <div className="hidden h-8 w-px bg-slate-200 sm:block" />
          <select
            value={departamento}
            onChange={(e) => setDepartamento(e.target.value)}
            className="rounded-lg border border-slate-300 bg-slate-50 px-3 py-2.5 text-sm text-slate-700 focus:border-brand-500 focus:bg-white focus:outline-none focus:ring-1 focus:ring-brand-500 sm:w-56"
          >
            <option value="">Todos los departamentos</option>
            {departamentos.map((d) => (
              <option key={d} value={d}>
                {d}
              </option>
            ))}
          </select>
        </div>

        <div className="py-10">
          {loading ? (
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              {Array.from({ length: 4 }).map((_, i) => (
                <div key={i} className="h-40 animate-pulse rounded-2xl border border-slate-100 bg-white" />
              ))}
            </div>
          ) : vacantes.length === 0 ? (
            <div className="flex flex-col items-center gap-3 py-16 text-center">
              <Briefcase size={32} className="text-slate-300" />
              <p className="text-sm font-medium text-slate-600">Por ahora no hay vacantes abiertas</p>
              <p className="max-w-sm text-sm text-slate-400">
                Vuelve a visitarnos pronto o síguenos en LinkedIn para enterarte apenas abramos una.
              </p>
            </div>
          ) : filtradas.length === 0 ? (
            <div className="flex flex-col items-center gap-3 py-16 text-center">
              <SearchX size={32} className="text-slate-300" />
              <p className="text-sm font-medium text-slate-600">Ninguna vacante coincide con esa búsqueda</p>
              <button
                type="button"
                onClick={() => {
                  setBusqueda('')
                  setDepartamento('')
                }}
                className="text-sm font-medium text-brand-600 hover:underline"
              >
                Quitar filtros
              </button>
            </div>
          ) : (
            <>
              <p className="mb-4 text-sm text-slate-500">
                {filtradas.length} {filtradas.length === 1 ? 'vacante disponible' : 'vacantes disponibles'}
              </p>
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                {filtradas.map((v, i) => (
                  <TarjetaDeVacante key={v.id} vacante={v} demora={Math.min(i, 8) * 70} />
                ))}
              </div>
            </>
          )}
        </div>
      </main>

      <footer className="border-t border-slate-200 bg-white py-6 text-center text-xs text-slate-400">
        © {new Date().getFullYear()} Academia Naval Almirante Illingworth. Todos los derechos reservados.
      </footer>
    </div>
  )
}
