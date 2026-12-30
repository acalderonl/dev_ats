import { useState, type FormEvent } from 'react'
import { CheckCircle2, FileText, Loader2, Pencil, UploadCloud, XCircle } from 'lucide-react'
import { toast } from 'sonner'
import { DialPorcentaje } from '@/components/common/DialPorcentaje'
import { VisorDeCv } from '@/components/common/VisorDeCv'
import { useAuthStore } from '@/store/authStore'
import { useDataStore } from '@/store/dataStore'
import { ApiError } from '@/lib/apiClient'
import type { PostulacionDetalle } from '@/types'

/**
 * El test psicométrico en el panel del candidato: el PDF, si es idóneo y su porcentaje.
 * Se llena en "Preseleccionado"; en las etapas siguientes solo se consulta.
 */
export function TestPsicometrico({ postulacion }: { postulacion: PostulacionDetalle }) {
  const registrarTestPsicometrico = useDataStore((s) => s.registrarTestPsicometrico)
  const rol = useAuthStore((s) => s.user?.rol)
  const actual = postulacion.test_psicometrico
  const [editando, setEditando] = useState(false)
  const [archivo, setArchivo] = useState<File | null>(null)
  const [idoneo, setIdoneo] = useState<boolean | null>(null)
  const [porcentaje, setPorcentaje] = useState<number | null>(null)
  const [guardando, setGuardando] = useState(false)
  const [visorAbierto, setVisorAbierto] = useState(false)

  const puedeEditar =
    postulacion.estado_pipeline === 'preseleccionado' && (rol === 'super_admin' || rol === 'reclutador')

  function editar() {
    setArchivo(null)
    setIdoneo(actual?.idoneo ?? null)
    setPorcentaje(actual?.porcentaje ?? null)
    setEditando(true)
  }

  async function guardar(e: FormEvent) {
    e.preventDefault()
    if (idoneo === null || porcentaje === null) return
    setGuardando(true)
    try {
      await registrarTestPsicometrico(postulacion.id, archivo, idoneo, porcentaje)
      toast.success('Test psicométrico guardado')
      setEditando(false)
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : 'Ocurrió un error inesperado')
    } finally {
      setGuardando(false)
    }
  }

  if (puedeEditar && (editando || !actual)) {
    const completo = Boolean(archivo || actual) && idoneo !== null && porcentaje !== null
    return (
      <form onSubmit={guardar} className="space-y-3 rounded-lg border border-slate-200 bg-slate-50 p-3">
        <p className="text-sm font-medium text-slate-700">Test Psicométrico</p>
        <label className="relative flex w-full cursor-pointer items-center gap-2 rounded-lg border border-dashed border-slate-300 bg-white px-3 py-2 text-sm text-slate-600 focus-within:ring-2 focus-within:ring-brand-400 hover:border-brand-400 hover:text-brand-700">
          <UploadCloud size={16} className="shrink-0 text-brand-600" />
          <span className="truncate">
            {archivo ? archivo.name : actual ? 'Reemplazar el PDF (opcional)' : 'Cargar el PDF del test'}
          </span>
          <input
            type="file"
            accept=".pdf,application/pdf"
            className="sr-only"
            disabled={guardando}
            onChange={(e) => {
              const elegido = e.target.files?.[0]
              if (elegido) setArchivo(elegido)
              e.target.value = ''
            }}
          />
        </label>
        <fieldset className="flex gap-5 text-sm text-slate-700">
          <legend className="sr-only">Resultado</legend>
          {[true, false].map((valor) => (
            <label key={String(valor)} className="flex cursor-pointer items-center gap-1.5">
              <input
                type="radio"
                name="idoneo"
                checked={idoneo === valor}
                onChange={() => setIdoneo(valor)}
                className="accent-brand-600"
              />
              {valor ? 'Idóneo' : 'No idóneo'}
            </label>
          ))}
        </fieldset>
        <div className="flex flex-col items-center gap-1.5">
          <p className="self-start text-sm text-slate-700">Porcentaje obtenido</p>
          <DialPorcentaje
            etiqueta="Porcentaje obtenido"
            valor={porcentaje}
            onChange={setPorcentaje}
            disabled={guardando}
          />
        </div>
        <div className="flex justify-end gap-2">
          {actual && (
            <button
              type="button"
              onClick={() => setEditando(false)}
              disabled={guardando}
              className="rounded-lg px-3 py-1.5 text-sm text-slate-600 hover:bg-slate-100"
            >
              Cancelar
            </button>
          )}
          <button
            type="submit"
            disabled={guardando || !completo}
            className="flex items-center gap-1.5 rounded-lg bg-brand-600 px-3 py-1.5 text-sm font-medium text-white hover:bg-brand-700 disabled:opacity-60"
          >
            {guardando && <Loader2 size={14} className="animate-spin" />} Guardar
          </button>
        </div>
      </form>
    )
  }

  if (!actual) return null

  const Icono = actual.idoneo ? CheckCircle2 : XCircle
  return (
    <div className="rounded-lg border border-slate-200 px-3 py-2 text-sm">
      <div className="flex items-center justify-between gap-2">
        <span className="flex min-w-0 items-center gap-2 text-slate-700">
          <FileText size={16} className="shrink-0 text-brand-600" /> Test Psicométrico
        </span>
        <span className="flex shrink-0 items-center gap-3 text-xs">
          {puedeEditar && (
            <button type="button" onClick={editar} className="flex items-center gap-1 text-slate-500 hover:text-brand-700">
              <Pencil size={12} /> Editar
            </button>
          )}
          <button type="button" onClick={() => setVisorAbierto(true)} className="text-slate-500 hover:text-brand-700">
            Ver
          </button>
        </span>
      </div>
      <p
        className={`mt-1.5 flex items-center gap-1.5 text-xs font-medium ${
          actual.idoneo ? 'text-emerald-700' : 'text-red-700'
        }`}
      >
        <Icono size={14} /> {actual.idoneo ? 'Idóneo' : 'No idóneo'} · {actual.porcentaje}%
      </p>
      <VisorDeCv
        url={actual.documento_url}
        titulo="Test Psicométrico"
        nombre={`${postulacion.postulante_nombres} ${postulacion.postulante_apellidos}`}
        open={visorAbierto}
        onClose={() => setVisorAbierto(false)}
      />
    </div>
  )
}
