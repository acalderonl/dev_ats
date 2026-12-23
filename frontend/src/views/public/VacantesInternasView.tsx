import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { ArrowLeft, Briefcase, Lock, LogOut, Mail } from 'lucide-react'
import { toast } from 'sonner'
import { publicService } from '@/services/publicService'
import { ApiError } from '@/lib/apiClient'
import type { VacanteListaPublica } from '@/types'
import { TarjetaDeVacante } from './TarjetaDeVacante'

const CLAVE_DE_SESION = 'ats-correo-interno'

function errorMessage(err: unknown): string {
  return err instanceof ApiError ? err.message : 'No se pudo validar el correo'
}

/**
 * El portal de vacantes internas: mismo listado que la landing, pero detrás de una
 * valla de correo institucional en vez de sesión. No es un login —nadie se registra
 * ni recibe una contraseña—, es solo que el dominio del correo tiene que ser el de la
 * institución; eso lo decide siempre el servidor (`GET /public/vacantes/internas`),
 * nunca este componente. El correo se recuerda en `sessionStorage`, no para saltarse
 * la validación —se repite en cada carga—, sino para no tener que volver a escribirlo
 * cada vez que se visita la pestaña.
 */
export function VacantesInternasView() {
  const [correo, setCorreo] = useState('')
  const [validando, setValidando] = useState(false)
  const [errorDeValla, setErrorDeValla] = useState<string | null>(null)
  const [correoValidado, setCorreoValidado] = useState<string | null>(null)
  const [vacantes, setVacantes] = useState<VacanteListaPublica[]>([])
  const [cargandoVacantes, setCargandoVacantes] = useState(false)

  async function validar(correoAProbar: string, mostrarBienvenida: boolean) {
    setValidando(true)
    setErrorDeValla(null)
    try {
      const datos = await publicService.listarVacantesInternas(correoAProbar)
      setVacantes(datos)
      setCorreoValidado(correoAProbar)
      sessionStorage.setItem(CLAVE_DE_SESION, correoAProbar)
      if (mostrarBienvenida) {
        toast.success('Bienvenido a las vacantes internas de la ANAI', { duration: 3000 })
      }
    } catch (err) {
      sessionStorage.removeItem(CLAVE_DE_SESION)
      if (err instanceof ApiError && err.status === 403) {
        setErrorDeValla('Ese correo no pertenece a la institución. No puedes ingresar a las vacantes internas.')
      } else {
        setErrorDeValla(errorMessage(err))
      }
    } finally {
      setValidando(false)
      setCargandoVacantes(false)
    }
  }

  // Si ya se validó un correo en esta pestaña, se reintenta solo (sin el toast de
  // bienvenida, que es para la primera vez): ahorra tener que volver a escribirlo,
  // pero el servidor lo vuelve a comprobar igual.
  useEffect(() => {
    const guardado = sessionStorage.getItem(CLAVE_DE_SESION)
    if (guardado) {
      setCorreo(guardado)
      setCargandoVacantes(true)
      validar(guardado, false)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  function salir() {
    sessionStorage.removeItem(CLAVE_DE_SESION)
    setCorreoValidado(null)
    setVacantes([])
    setCorreo('')
  }

  function enviar(e: React.FormEvent) {
    e.preventDefault()
    const limpio = correo.trim()
    if (!limpio) return
    validar(limpio, true)
  }

  if (cargandoVacantes) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-50">
        <div className="h-8 w-8 animate-spin rounded-full border-2 border-brand-200 border-t-brand-600" />
      </div>
    )
  }

  if (!correoValidado) {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center bg-slate-50 px-4">
        <Link to="/" className="mb-8 flex items-center gap-1.5 text-sm text-slate-500 hover:text-brand-600">
          <ArrowLeft size={15} /> Volver a todas las vacantes
        </Link>
        <div className="w-full max-w-sm rounded-2xl border border-slate-100 bg-white p-6 shadow-sm">
          <div className="mb-4 flex flex-col items-center text-center">
            <span className="mb-3 flex h-11 w-11 items-center justify-center rounded-full bg-brand-50 text-brand-600">
              <Lock size={20} />
            </span>
            <h1 className="text-base font-semibold text-slate-900">Vacantes internas</h1>
            <p className="mt-1 text-sm text-slate-500">
              Son solo para quienes ya son parte de la institución. Ingresa tu correo institucional
              para continuar.
            </p>
          </div>
          <form onSubmit={enviar} className="space-y-3">
            <div className="relative">
              <Mail size={15} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
              <input
                type="email"
                required
                value={correo}
                onChange={(e) => setCorreo(e.target.value)}
                placeholder="Ingresa tu correo"
                className="w-full rounded-lg border border-slate-300 py-2.5 pl-9 pr-3 text-sm focus:border-brand-500 focus:outline-none focus:ring-1 focus:ring-brand-500"
              />
            </div>
            {errorDeValla && (
              <p className="rounded-lg bg-red-50 px-3 py-2 text-xs text-red-700">{errorDeValla}</p>
            )}
            <button
              type="submit"
              disabled={validando}
              className="flex w-full items-center justify-center gap-2 rounded-lg bg-brand-600 py-2.5 text-sm font-medium text-white hover:bg-brand-700 disabled:opacity-60"
            >
              {validando ? 'Validando...' : 'Entrar'}
            </button>
          </form>
        </div>
      </div>
    )
  }

  return (
    <div className="min-h-screen bg-slate-50">
      <header className="sticky top-0 z-20 border-b border-slate-200 bg-white/90 backdrop-blur">
        <div className="mx-auto flex max-w-6xl items-center justify-between px-5 py-3 sm:px-8">
          <Link to="/" className="flex items-center gap-2">
            <img src="/escudo-anai.svg" alt="Escudo de la ANAI" className="h-9 w-auto" />
          </Link>
          <div className="flex items-center gap-3">
            <span className="hidden text-xs text-slate-400 sm:inline">{correoValidado}</span>
            <button
              onClick={salir}
              className="flex items-center gap-1.5 rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-500 hover:border-red-200 hover:text-red-600"
            >
              <LogOut size={13} /> Salir
            </button>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-6xl px-5 py-10 sm:px-8">
        <div className="mb-6 flex items-center gap-2">
          <Lock size={18} className="text-brand-600" />
          <h1 className="text-xl font-semibold text-slate-900">Vacantes internas</h1>
        </div>

        {vacantes.length === 0 ? (
          <div className="flex flex-col items-center gap-3 py-16 text-center">
            <Briefcase size={32} className="text-slate-300" />
            <p className="text-sm font-medium text-slate-600">Por ahora no hay vacantes internas abiertas</p>
          </div>
        ) : (
          <>
            <p className="mb-4 text-sm text-slate-500">
              {vacantes.length} {vacantes.length === 1 ? 'vacante disponible' : 'vacantes disponibles'}
            </p>
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              {vacantes.map((v, i) => (
                <TarjetaDeVacante key={v.id} vacante={v} demora={Math.min(i, 8) * 70} canal="interno" />
              ))}
            </div>
          </>
        )}
      </main>
    </div>
  )
}
