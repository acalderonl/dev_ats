import { useEffect, useState } from 'react'
import { Loader2 } from 'lucide-react'
import { apiGetBlob } from '@/lib/apiClient'

/** Reproduce inline el video de respuesta de un candidato (paso 4, solo vacantes
 *  internas). Es un archivo privado, así que no se puede poner directo en un
 *  `src`: se trae con el header de autenticación y se muestra como blob, igual
 *  que `VisorDeCv` con el CV. */
export function ReproductorDeVideo({ url }: { url: string }) {
  const [objectUrl, setObjectUrl] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    let cancelado = false
    setObjectUrl(null)
    setError(null)
    apiGetBlob(url)
      .then((blob) => {
        if (!cancelado) setObjectUrl(URL.createObjectURL(blob))
      })
      .catch(() => {
        if (!cancelado) setError('No se pudo cargar el video.')
      })
    return () => {
      cancelado = true
    }
  }, [url])

  useEffect(() => {
    if (!objectUrl) return
    return () => URL.revokeObjectURL(objectUrl)
  }, [objectUrl])

  if (error) return <p className="text-sm text-red-600">{error}</p>
  if (!objectUrl)
    return (
      <div className="flex h-40 items-center justify-center rounded-lg border border-slate-200 bg-slate-50 text-slate-400">
        <Loader2 className="animate-spin" size={20} />
      </div>
    )

  return <video controls src={objectUrl} className="w-full rounded-lg border border-slate-200 bg-black" />
}
