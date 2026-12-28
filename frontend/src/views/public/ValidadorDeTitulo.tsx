/**
 * Pide el certificado oficial de título y dice al momento si es el archivo esperado.
 *
 * El veredicto lo da el servidor (`POST /public/validar-titulo`), que además lo repite al
 * enviar la postulación. Un archivo rechazado no se guarda.
 */

import { useState } from 'react'
import { ExternalLink, FileSearch, UploadCloud } from 'lucide-react'
import { publicService } from '@/services/publicService'
import { ApiError } from '@/lib/apiClient'
import { URL_CONSULTA_DE_TITULOS } from '@/lib/portalesOficiales'
import type { TituloRegistrado } from '@/types'

// Un rechazo puede volver en décimas de segundo: sin un mínimo, la revisión se ve como un
// parpadeo y parece que nadie miró el archivo.
const MINIMO_VISIBLE_MS = 1200
const pausa = (ms: number) => new Promise((listo) => setTimeout(listo, ms))

type Estado =
  | { fase: 'inicial' }
  | { fase: 'validando' }
  | { fase: 'valido'; mensaje: string; titulos: TituloRegistrado[] }
  | { fase: 'rechazado'; titulo: string; mensaje: string }

interface Props {
  cedula: string
  /** Lo que ya se validó antes, si la persona volvió a este paso. */
  titulosValidados: TituloRegistrado[] | null
  onCambio: (resultado: { url: string; titulos: TituloRegistrado[] } | null) => void
}

/** El círculo se dibuja y después el trazo de dentro: un check o una X. */
function Sello({ valido }: { valido: boolean }) {
  return (
    <svg
      viewBox="0 0 64 64"
      aria-hidden="true"
      className={`h-16 w-16 shrink-0 motion-reduce:animate-none ${
        valido ? 'animate-sello text-emerald-600' : 'animate-sacudir text-red-600'
      }`}
      fill="none"
      stroke="currentColor"
      strokeWidth={4}
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <circle cx="32" cy="32" r="28" pathLength={1} className="trazo" />
      {valido ? (
        <path d="M20 33l8 8 16-17" pathLength={1} className="trazo trazo-despues" />
      ) : (
        <>
          <path d="M23 23l18 18" pathLength={1} className="trazo trazo-despues" />
          <path d="M41 23L23 41" pathLength={1} className="trazo trazo-final" />
        </>
      )}
    </svg>
  )
}

export function ValidadorDeTitulo({ cedula, titulosValidados, onCambio }: Props) {
  const [estado, setEstado] = useState<Estado>(
    titulosValidados
      ? { fase: 'valido', mensaje: 'Es el certificado oficial.', titulos: titulosValidados }
      : { fase: 'inicial' }
  )

  async function validar(archivo: File) {
    setEstado({ fase: 'validando' })
    onCambio(null)
    try {
      const [r] = await Promise.all([publicService.validarTitulo(archivo, cedula), pausa(MINIMO_VISIBLE_MS)])
      if (r.valido && r.url) {
        setEstado({ fase: 'valido', mensaje: r.mensaje, titulos: r.titulos })
        onCambio({ url: r.url, titulos: r.titulos })
      } else {
        setEstado({ fase: 'rechazado', titulo: 'No es el archivo esperado', mensaje: r.mensaje })
      }
    } catch (err) {
      // Que falle la red o el servidor no dice nada del archivo: no se le echa la culpa.
      setEstado({
        fase: 'rechazado',
        titulo: 'No pudimos revisar el archivo',
        mensaje: err instanceof ApiError ? err.message : 'Revisa tu conexión y vuelve a intentarlo.',
      })
    }
  }

  const selector = (texto: string) => (
    <label className="relative flex cursor-pointer items-center justify-center gap-2 rounded-lg border border-dashed border-brand-300 bg-white px-3 py-3 text-sm font-medium text-brand-700 focus-within:ring-2 focus-within:ring-brand-400 hover:border-brand-500 hover:bg-brand-50">
      <UploadCloud size={16} />
      {texto}
      <input
        type="file"
        accept=".pdf,application/pdf"
        className="sr-only"
        onChange={(e) => {
          const archivo = e.target.files?.[0]
          if (archivo) validar(archivo)
          e.target.value = ''
        }}
      />
    </label>
  )

  return (
    <div className="space-y-4 rounded-lg border border-slate-200 bg-slate-50 p-4">
      <div>
        <p className="text-sm font-medium text-slate-800">Certificado de Registro de Título *</p>
        <p className="mt-0.5 text-xs text-slate-500">
          Esta vacante exige el certificado oficial. No sirven fotos, escaneos ni el diploma de la universidad.
        </p>
      </div>

      {estado.fase !== 'valido' && (
        <ol className="list-decimal space-y-1 pl-5 text-sm text-slate-600">
          <li>
            Entra a la{' '}
            <a
              href={URL_CONSULTA_DE_TITULOS}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1 font-medium text-brand-600 hover:underline"
            >
              consulta oficial de títulos <ExternalLink size={12} />
            </a>
          </li>
          <li>Busca con tu número de identificación y descarga el certificado en PDF.</li>
          <li>Súbelo aquí tal como se descargó, sin imprimirlo ni modificarlo.</li>
        </ol>
      )}

      <div aria-live="polite">
        {estado.fase === 'inicial' && selector('Subir certificado (PDF)')}

        {estado.fase === 'validando' && (
          <div className="flex items-center gap-4 rounded-lg border border-brand-200 bg-brand-50 p-4">
            <div className="relative h-16 w-16 shrink-0 overflow-hidden text-brand-600">
              <FileSearch size={64} strokeWidth={1.25} />
              <span className="absolute inset-x-0 top-0 h-0.5 animate-escanear bg-brand-400 motion-reduce:hidden" />
            </div>
            <p className="text-sm font-medium text-brand-800">Revisando tu certificado...</p>
          </div>
        )}

        {estado.fase === 'valido' && (
          <div className="space-y-3">
            <div className="flex items-center gap-4 rounded-lg border border-emerald-200 bg-emerald-50 p-4">
              <Sello valido />
              <div className="min-w-0">
                <p className="text-sm font-semibold text-emerald-800">¡Certificado correcto!</p>
                <p className="text-sm text-emerald-700">{estado.mensaje}</p>
                <ul className="mt-2 space-y-1 text-xs text-slate-700">
                  {estado.titulos.map((t) => (
                    <li key={t.numero_registro}>
                      <strong className="font-medium">{t.titulo}</strong>
                      {t.institucion && ` · ${t.institucion}`}
                    </li>
                  ))}
                </ul>
              </div>
            </div>
            {selector('Cambiar archivo')}
          </div>
        )}

        {estado.fase === 'rechazado' && (
          <div className="space-y-3">
            <div className="flex items-center gap-4 rounded-lg border border-red-200 bg-red-50 p-4">
              <Sello valido={false} />
              <div className="min-w-0">
                <p className="text-sm font-semibold text-red-800">{estado.titulo}</p>
                <p className="text-sm text-red-700">{estado.mensaje}</p>
              </div>
            </div>
            {selector('Subir otro archivo')}
          </div>
        )}
      </div>
    </div>
  )
}
