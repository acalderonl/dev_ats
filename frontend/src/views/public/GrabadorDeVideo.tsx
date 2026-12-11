import { useEffect, useRef, useState } from 'react'
import { AlertTriangle, Circle, Loader2, RotateCcw, Square, Video } from 'lucide-react'
import { toast } from 'sonner'
import { publicService } from '@/services/publicService'
import { ApiError } from '@/lib/apiClient'
import type { VideoRespuestaItem } from '@/types'

function errorMessage(err: unknown): string {
  return err instanceof ApiError ? err.message : 'No se pudo subir el video'
}

const DURACION_MAXIMA_SEGUNDOS = 60

// Chrome/Firefox graban en WebM; Safari, en MP4. Se prueba en orden y se usa lo
// primero que el navegador diga que sabe codificar — sin esto, `new MediaRecorder`
// revienta en vez de simplemente usar el formato por defecto.
const TIPOS_CANDIDATOS = [
  'video/webm;codecs=vp9,opus',
  'video/webm;codecs=vp8,opus',
  'video/webm',
  'video/mp4',
]

function tipoSoportado(): string | undefined {
  if (typeof MediaRecorder === 'undefined') return undefined
  return TIPOS_CANDIDATOS.find((tipo) => MediaRecorder.isTypeSupported(tipo))
}

/**
 * Graba la respuesta del paso 4 en una sola toma: un cuadro, un botón, hasta 60
 * segundos en total para responder una o las dos preguntas que se muestren. No es
 * un grabador por pregunta — la misma grabación cubre todas, porque el requerimiento
 * pide un único "Grabar respuesta" sin importar si hay una o dos preguntas.
 *
 * No hay botón de omitir aquí: el paso entero sigue siendo opcional porque el botón
 * "Enviar postulación" nunca exige `video_url` (ver PostularView), así que no grabar
 * nada y enviar igual ya cumple la regla sin necesitar un atajo explícito.
 */
export function GrabadorDeVideo({
  preguntas,
  valores,
  onChange,
}: {
  preguntas: string[]
  valores: VideoRespuestaItem[]
  onChange: (valores: VideoRespuestaItem[]) => void
}) {
  const [grabando, setGrabando] = useState(false)
  const [subiendo, setSubiendo] = useState(false)
  const [segundosRestantes, setSegundosRestantes] = useState(DURACION_MAXIMA_SEGUNDOS)
  const [previsualizacion, setPrevisualizacion] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)

  const videoEnVivoRef = useRef<HTMLVideoElement>(null)
  const streamRef = useRef<MediaStream | null>(null)
  const grabadorRef = useRef<MediaRecorder | null>(null)
  const trozosRef = useRef<Blob[]>([])
  const intervaloRef = useRef<number | null>(null)

  useEffect(() => {
    return () => {
      detenerCamara()
      if (previsualizacion) URL.revokeObjectURL(previsualizacion)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  function detenerCamara() {
    streamRef.current?.getTracks().forEach((pista) => pista.stop())
    streamRef.current = null
    if (intervaloRef.current !== null) {
      window.clearInterval(intervaloRef.current)
      intervaloRef.current = null
    }
  }

  async function empezarAGrabar() {
    setError(null)
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ video: true, audio: true })
      streamRef.current = stream
      if (videoEnVivoRef.current) {
        videoEnVivoRef.current.srcObject = stream
        await videoEnVivoRef.current.play().catch(() => {})
      }

      trozosRef.current = []
      const tipo = tipoSoportado()
      const grabador = new MediaRecorder(stream, tipo ? { mimeType: tipo } : undefined)
      grabador.ondataavailable = (evento) => {
        if (evento.data.size > 0) trozosRef.current.push(evento.data)
      }
      grabador.onstop = () => subirGrabacion(tipo ?? 'video/webm')
      grabadorRef.current = grabador
      grabador.start()

      setGrabando(true)
      setSegundosRestantes(DURACION_MAXIMA_SEGUNDOS)
      intervaloRef.current = window.setInterval(() => {
        setSegundosRestantes((s) => {
          if (s <= 1) {
            detenerGrabacion()
            return 0
          }
          return s - 1
        })
      }, 1000)
    } catch {
      setError('No se pudo acceder a la cámara o al micrófono. Revisa los permisos del navegador.')
    }
  }

  function detenerGrabacion() {
    grabadorRef.current?.stop()
    detenerCamara()
    setGrabando(false)
  }

  async function subirGrabacion(tipoMime: string) {
    const blob = new Blob(trozosRef.current, { type: tipoMime })
    trozosRef.current = []
    if (blob.size === 0) return

    if (previsualizacion) URL.revokeObjectURL(previsualizacion)
    const url = URL.createObjectURL(blob)
    setPrevisualizacion(url)

    const extension = tipoMime.includes('mp4') ? 'mp4' : 'webm'
    setSubiendo(true)
    try {
      const archivo = new File([blob], `respuesta.${extension}`, { type: tipoMime })
      const { url: videoUrl } = await publicService.subirVideoRespuesta(archivo)
      // La misma grabación responde a todas las preguntas mostradas: un solo video,
      // una fila por pregunta (así el esquema que ya espera el backend no cambia).
      onChange(preguntas.map((pregunta) => ({ pregunta, video_url: videoUrl, omitida: false })))
    } catch (err) {
      toast.error(errorMessage(err))
    } finally {
      setSubiendo(false)
    }
  }

  function volverAGrabar() {
    if (previsualizacion) URL.revokeObjectURL(previsualizacion)
    setPrevisualizacion(null)
    onChange(preguntas.map((pregunta) => ({ pregunta, video_url: null, omitida: false })))
  }

  const yaTieneRespuesta = Boolean(valores[0]?.video_url)

  return (
    <div className="rounded-xl border border-slate-200 p-4">
      <div className="mb-3 space-y-1">
        {preguntas.map((pregunta) => (
          <p key={pregunta} className="text-sm font-medium text-slate-800">
            {pregunta}
          </p>
        ))}
      </div>

      {yaTieneRespuesta || previsualizacion ? (
        <div className="space-y-3">
          <video
            src={previsualizacion ?? undefined}
            controls
            className="aspect-video w-full rounded-lg bg-black object-contain"
          />
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={volverAGrabar}
              className="flex items-center gap-1.5 rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-medium text-slate-600 hover:bg-slate-50"
            >
              <RotateCcw size={13} /> Grabar de nuevo
            </button>
          </div>
        </div>
      ) : grabando ? (
        <div className="space-y-3">
          <div className="relative aspect-video w-full overflow-hidden rounded-lg bg-black">
            <video ref={videoEnVivoRef} muted playsInline className="h-full w-full object-contain" />
            <span className="absolute left-2 top-2 flex items-center gap-1.5 rounded-full bg-black/60 px-2 py-1 text-xs font-medium text-white">
              <Circle size={10} className="animate-pulse fill-red-500 text-red-500" />
              {segundosRestantes}s
            </span>
          </div>
          <button
            type="button"
            onClick={detenerGrabacion}
            className="flex items-center gap-1.5 rounded-lg bg-red-600 px-3 py-2 text-sm font-medium text-white hover:bg-red-700"
          >
            <Square size={13} /> Detener grabación
          </button>
        </div>
      ) : subiendo ? (
        <div className="flex items-center gap-2 py-6 text-sm text-slate-500">
          <Loader2 size={16} className="animate-spin" /> Subiendo tu respuesta...
        </div>
      ) : (
        <div className="space-y-3">
          {error && (
            <p className="flex items-start gap-1.5 rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-800">
              <AlertTriangle size={13} className="mt-0.5 shrink-0" />
              {error}
            </p>
          )}
          <button
            type="button"
            onClick={empezarAGrabar}
            className="flex items-center gap-1.5 rounded-lg bg-brand-600 px-3 py-2 text-sm font-medium text-white hover:bg-brand-700"
          >
            <Video size={14} /> Grabar respuesta (máx. 60s)
          </button>
        </div>
      )}
    </div>
  )
}
