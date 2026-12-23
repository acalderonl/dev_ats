import { useEffect, useState } from 'react'
import { Loader2, Printer } from 'lucide-react'
import { Modal } from '@/components/common/Modal'
import { apiGetBlob } from '@/lib/apiClient'

/** Previsualiza (y deja imprimir) un archivo privado del candidato, como el CV.
 *  El archivo pide sesión, así que no se puede poner directo en un `src`: se trae
 *  con el header de autenticación y se muestra como blob. */
export function VisorDeCv({
  url,
  nombre,
  titulo = 'Hoja de vida',
  open,
  onClose,
}: {
  url: string | null
  nombre: string
  /** El tipo de documento, para el título del modal (por defecto "Hoja de vida"). */
  titulo?: string
  open: boolean
  onClose: () => void
}) {
  const [objectUrl, setObjectUrl] = useState<string | null>(null)
  const [tipo, setTipo] = useState<string | null>(null)
  const [cargando, setCargando] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    if (!open || !url) return
    let cancelado = false
    setCargando(true)
    setError(null)
    apiGetBlob(url)
      .then((blob) => {
        if (cancelado) return
        setTipo(blob.type)
        setObjectUrl(URL.createObjectURL(blob))
      })
      .catch(() => {
        if (!cancelado) setError('No se pudo cargar el documento.')
      })
      .finally(() => {
        if (!cancelado) setCargando(false)
      })
    return () => {
      cancelado = true
    }
  }, [open, url])

  useEffect(() => {
    if (!objectUrl) return
    return () => URL.revokeObjectURL(objectUrl)
  }, [objectUrl])

  useEffect(() => {
    if (!open) {
      setObjectUrl(null)
      setTipo(null)
      setError(null)
    }
  }, [open])

  function imprimir() {
    const marco = document.getElementById('visor-de-cv-iframe') as HTMLIFrameElement | null
    marco?.contentWindow?.print()
  }

  const esVisualizable = tipo === 'application/pdf' || tipo?.startsWith('image/')

  return (
    <Modal open={open} onClose={onClose} title={`${titulo} — ${nombre}`} ancho="max-w-6xl">
      <div className="flex h-[88vh] flex-col gap-3">
        {cargando && (
          <div className="flex flex-1 items-center justify-center text-slate-400">
            <Loader2 className="animate-spin" size={24} />
          </div>
        )}
        {!cargando && error && <p className="flex flex-1 items-center justify-center text-sm text-red-600">{error}</p>}
        {!cargando && !error && objectUrl && esVisualizable && (
          <>
            <div className="flex justify-end">
              <button
                onClick={imprimir}
                className="flex items-center gap-1.5 rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-medium text-slate-600 hover:bg-slate-50"
              >
                <Printer size={14} /> Imprimir
              </button>
            </div>
            <iframe id="visor-de-cv-iframe" src={objectUrl} title={`${titulo} — ${nombre}`} className="w-full flex-1 rounded-lg border border-slate-200" />
          </>
        )}
        {!cargando && !error && objectUrl && !esVisualizable && (
          <div className="flex flex-1 flex-col items-center justify-center gap-3 text-center text-sm text-slate-500">
            <p>Este formato (Word) no se puede previsualizar aquí.</p>
            <a href={objectUrl} download className="text-brand-600 underline hover:text-brand-700">
              Descargar el archivo
            </a>
          </div>
        )}
      </div>
    </Modal>
  )
}
