import { useState } from 'react'
import { AlertTriangle, Check, CheckCircle2, Copy, ExternalLink, FileText, Loader2, Pencil, UploadCloud } from 'lucide-react'
import { toast } from 'sonner'
import { VisorDeCv } from '@/components/common/VisorDeCv'
import { useAuthStore } from '@/store/authStore'
import { useDataStore } from '@/store/dataStore'
import { ApiError } from '@/lib/apiClient'
import { URL_ANTECEDENTES_PENALES } from '@/lib/portalesOficiales'
import type { PostulacionDetalle } from '@/types'

const MAXIMO_OBSERVACION = 150
const FORMATOS = '.pdf,.docx,.jpg,.jpeg,.png'

/**
 * El certificado de antecedentes penales en el panel del candidato: el archivo y una
 * observación opcional. Si hay observación, la tarjeta del tablero queda marcada.
 */
export function AntecedentesPenales({ postulacion }: { postulacion: PostulacionDetalle }) {
  const registrarAntecedentes = useDataStore((s) => s.registrarAntecedentes)
  const rol = useAuthStore((s) => s.user?.rol)
  const [editando, setEditando] = useState(false)
  const [archivo, setArchivo] = useState<File | null>(null)
  const [observacion, setObservacion] = useState('')
  const [guardando, setGuardando] = useState(false)
  const [visorAbierto, setVisorAbierto] = useState(false)
  const [copiada, setCopiada] = useState(false)

  const actual = postulacion.antecedentes
  const cedula = postulacion.postulante.cedula
  const puedeEditar = rol === 'super_admin' || rol === 'reclutador'
  const tieneArchivo = Boolean(archivo || actual?.documento_url)

  function abrirFormulario(elegido: File | null) {
    setArchivo(elegido)
    setObservacion(actual?.observacion ?? '')
    setEditando(true)
  }

  async function guardar() {
    setGuardando(true)
    try {
      await registrarAntecedentes(postulacion.id, archivo, observacion.trim())
      toast.success('Antecedentes guardados')
      setEditando(false)
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : 'Ocurrió un error inesperado')
    } finally {
      setGuardando(false)
    }
  }

  async function copiarCedula() {
    try {
      await navigator.clipboard.writeText(cedula)
      setCopiada(true)
      window.setTimeout(() => setCopiada(false), 2000)
    } catch {
      toast.error('El navegador no permitió copiar. Selecciona el número y cópialo a mano.')
    }
  }

  // El portal pide la cédula: se deja a mano para pegarla allí.
  const consulta = (
    <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 text-xs">
      <a
        href={URL_ANTECEDENTES_PENALES}
        target="_blank"
        rel="noreferrer"
        className="inline-flex items-center gap-1 font-medium text-brand-600 hover:underline"
      >
        <ExternalLink size={12} /> Validar antecedentes penales
      </a>
      <span className="inline-flex items-center gap-1 text-slate-600">
        Cédula: <span className="select-all font-medium">{cedula}</span>
        <button
          type="button"
          onClick={copiarCedula}
          title="Copiar cédula"
          aria-label={copiada ? 'Cédula copiada' : 'Copiar cédula'}
          className={`rounded p-1 hover:bg-slate-100 ${copiada ? 'text-emerald-600' : 'text-slate-500 hover:text-brand-700'}`}
        >
          {copiada ? <Check size={14} /> : <Copy size={14} />}
        </button>
      </span>
    </div>
  )

  const selector = (texto: string, alElegir: (elegido: File) => void) => (
    <label className="relative flex w-full cursor-pointer items-center gap-2 rounded-lg border border-dashed border-slate-300 px-3 py-2 text-sm text-slate-600 focus-within:ring-2 focus-within:ring-brand-400 hover:border-brand-400 hover:text-brand-700">
      <UploadCloud size={16} className="shrink-0 text-brand-600" />
      <span className="truncate">{texto}</span>
      <input
        type="file"
        accept={FORMATOS}
        className="sr-only"
        disabled={guardando}
        onChange={(e) => {
          const elegido = e.target.files?.[0]
          if (elegido) alElegir(elegido)
          e.target.value = ''
        }}
      />
    </label>
  )

  if (editando) {
    return (
      <div className="space-y-2 rounded-lg border border-slate-200 bg-slate-50 p-3">
        <p className="text-sm font-medium text-slate-700">Antecedentes penales</p>
        {consulta}
        {selector(
          archivo ? archivo.name : actual?.documento_url ? 'Reemplazar el archivo (opcional)' : 'Elegir archivo',
          setArchivo
        )}
        <div>
          <label htmlFor="observacion-antecedentes" className="text-xs font-medium text-slate-600">
            Observación (opcional)
          </label>
          <textarea
            id="observacion-antecedentes"
            value={observacion}
            onChange={(e) => setObservacion(e.target.value)}
            maxLength={MAXIMO_OBSERVACION}
            rows={3}
            className="mt-1 w-full rounded-lg border border-slate-300 px-2.5 py-2 text-sm"
          />
          <p className="flex justify-between gap-2 text-xs text-slate-500">
            <span>Si escribes una, la tarjeta queda marcada.</span>
            <span className="shrink-0">
              {observacion.length}/{MAXIMO_OBSERVACION}
            </span>
          </p>
        </div>
        <div className="flex justify-end gap-2">
          <button
            type="button"
            onClick={() => setEditando(false)}
            disabled={guardando}
            className="rounded-lg px-3 py-1.5 text-sm text-slate-600 hover:bg-slate-100"
          >
            Cancelar
          </button>
          <button
            type="button"
            onClick={guardar}
            disabled={guardando || !tieneArchivo}
            className="flex items-center gap-1.5 rounded-lg bg-brand-600 px-3 py-1.5 text-sm font-medium text-white hover:bg-brand-700 disabled:opacity-60"
          >
            {guardando && <Loader2 size={14} className="animate-spin" />} Guardar
          </button>
        </div>
      </div>
    )
  }

  if (!actual) {
    if (!puedeEditar) return null
    return (
      <div className="space-y-1.5">
        {selector('Subir validación de antecedentes', abrirFormulario)}
        {consulta}
      </div>
    )
  }

  return (
    <div
      className={`rounded-lg border px-3 py-2 text-sm ${
        actual.con_observacion ? 'border-orange-400 bg-orange-50' : 'border-slate-200'
      }`}
    >
      <div className="flex items-center justify-between gap-2">
        <span className="flex min-w-0 items-center gap-2 text-slate-700">
          <FileText size={16} className="shrink-0 text-brand-600" /> Antecedentes penales
        </span>
        <span className="flex shrink-0 items-center gap-3 text-xs">
          {puedeEditar && (
            <button
              type="button"
              onClick={() => abrirFormulario(null)}
              className="flex items-center gap-1 text-slate-500 hover:text-brand-700"
            >
              <Pencil size={12} /> Editar
            </button>
          )}
          {actual.documento_url && (
            <button type="button" onClick={() => setVisorAbierto(true)} className="text-slate-500 hover:text-brand-700">
              Ver
            </button>
          )}
        </span>
      </div>
      {actual.con_observacion ? (
        <p className="mt-1.5 flex items-start gap-1.5 text-xs text-orange-900">
          <AlertTriangle size={14} className="shrink-0" />
          <span className="min-w-0 whitespace-pre-line break-words">{actual.observacion || 'Con observación'}</span>
        </p>
      ) : (
        <p className="mt-1.5 flex items-center gap-1.5 text-xs text-emerald-700">
          <CheckCircle2 size={14} /> Sin observaciones
        </p>
      )}
      <VisorDeCv
        url={actual.documento_url}
        titulo="Antecedentes penales"
        nombre={`${postulacion.postulante_nombres} ${postulacion.postulante_apellidos}`}
        open={visorAbierto}
        onClose={() => setVisorAbierto(false)}
      />
    </div>
  )
}
