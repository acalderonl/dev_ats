import { useEffect, useMemo, useState } from 'react'
import { CheckCircle2, ExternalLink, Loader2, ShieldCheck, UploadCloud, XCircle } from 'lucide-react'
import { toast } from 'sonner'
import { Card, CardBody, CardHeader } from '@/components/common/Card'
import { Badge } from '@/components/common/Badge'
import { EmptyState } from '@/components/common/EmptyState'
import { useDataStore } from '@/store/dataStore'
import { ApiError } from '@/lib/apiClient'
import type { Postulacion, TipoVerificacion, Verificacion } from '@/types'

function errorMessage(err: unknown): string {
  return err instanceof ApiError ? err.message : 'Ocurrió un error inesperado'
}

// Mismas etapas que miran las evaluaciones: desde que entra a `evaluaciones` en
// adelante (ver `verificacion_service.ETAPA_DISPARADORA` en el backend, que es quien
// de verdad crea las filas pendientes).
const VERIFICABLES: Postulacion['estado_pipeline'][] = ['evaluaciones', 'entrevista', 'contratado', 'descartado']

const ETIQUETA_TIPO: Record<TipoVerificacion, string> = {
  antecedentes_penales: 'Antecedentes penales',
  titulo_academico: 'Título académico',
}

// Enlaces de referencia a los portales públicos de consulta. El reclutador hace la
// consulta ahí mismo (tienen CAPTCHA, no hay forma de automatizarla) y sube acá el
// PDF o la captura que descargue.
const ENLACE_CONSULTA: Record<TipoVerificacion, { url: string; etiqueta: string }> = {
  antecedentes_penales: {
    url: 'https://www.ministeriodelinterior.gob.ec/certificado-de-antecedentes-penales/',
    etiqueta: 'Abrir consulta de antecedentes',
  },
  titulo_academico: {
    url: 'https://www.senescyt.gob.ec/consulta-titulos-web/faces/vista/consulta/consulta.xhtml',
    etiqueta: 'Abrir consulta de títulos (SENESCYT)',
  },
}

function FilaVerificacion({ postulacionId, verificacion }: { postulacionId: string; verificacion: Verificacion }) {
  const { subirDocumentoVerificacion, confirmarVerificacion } = useDataStore()
  const [subiendo, setSubiendo] = useState(false)
  const [guardando, setGuardando] = useState(false)
  const [detalle, setDetalle] = useState(verificacion.detalle ?? '')

  const enlace = ENLACE_CONSULTA[verificacion.tipo]

  async function handleArchivo(e: React.ChangeEvent<HTMLInputElement>) {
    const archivo = e.target.files?.[0]
    e.target.value = ''
    if (!archivo) return
    setSubiendo(true)
    try {
      await subirDocumentoVerificacion(postulacionId, verificacion.id, archivo)
      toast.success('Documento leído. Revisa lo encontrado antes de confirmar.')
    } catch (err) {
      toast.error(errorMessage(err))
    } finally {
      setSubiendo(false)
    }
  }

  async function confirmar(hallazgo: boolean) {
    setGuardando(true)
    try {
      await confirmarVerificacion(postulacionId, verificacion.id, { tiene_hallazgo: hallazgo, detalle })
      toast.success('Verificación registrada')
    } catch (err) {
      toast.error(errorMessage(err))
    } finally {
      setGuardando(false)
    }
  }

  if (verificacion.estado === 'completada') {
    return (
      <div className="rounded-lg border border-slate-200 p-3">
        <div className="flex items-center justify-between gap-2">
          <p className="text-sm font-medium text-slate-700">{ETIQUETA_TIPO[verificacion.tipo]}</p>
          <Badge tone={verificacion.tiene_hallazgo ? 'red' : 'green'}>
            {verificacion.tiene_hallazgo ? 'Con hallazgo' : 'Sin hallazgo'}
          </Badge>
        </div>
        {verificacion.detalle && <p className="mt-1 text-xs text-slate-500">{verificacion.detalle}</p>}
        <p className="mt-1 text-[11px] text-slate-400">
          Confirmado el {new Date(verificacion.verificado_en!).toLocaleDateString('es-EC')}
        </p>
      </div>
    )
  }

  const datos = verificacion.datos_extraidos

  return (
    <div className="space-y-2 rounded-lg border border-dashed border-slate-300 p-3">
      <div className="flex items-center justify-between gap-2">
        <p className="text-sm font-medium text-slate-700">{ETIQUETA_TIPO[verificacion.tipo]}</p>
        <a
          href={enlace.url}
          target="_blank"
          rel="noreferrer"
          className="flex items-center gap-1 text-xs text-brand-600 hover:underline"
        >
          <ExternalLink size={12} /> {enlace.etiqueta}
        </a>
      </div>

      {datos && (
        <div className="rounded-md bg-slate-50 p-2 text-xs text-slate-600">
          <p className="font-medium text-slate-700">Lo que se leyó del documento:</p>
          <p>{datos.resumen}</p>
          {verificacion.tipo === 'titulo_academico' && datos.titulos.length > 0 && (
            <ul className="mt-1 list-disc pl-4">
              {datos.titulos.map((t, i) => (
                <li key={i}>
                  {t.titulo ?? 'Título sin especificar'}
                  {t.institucion && ` — ${t.institucion}`}
                </li>
              ))}
            </ul>
          )}
        </div>
      )}

      <label className="flex cursor-pointer items-center justify-center gap-2 rounded-lg border border-slate-200 py-2 text-xs text-slate-500 hover:border-brand-400 hover:text-brand-600">
        {subiendo ? <Loader2 size={14} className="animate-spin" /> : <UploadCloud size={14} />}
        {subiendo ? 'Leyendo documento...' : verificacion.documento_url ? 'Cambiar documento subido' : 'Subir documento (PDF o imagen)'}
        <input type="file" accept=".pdf,.jpg,.jpeg,.png" className="hidden" onChange={handleArchivo} disabled={subiendo} />
      </label>

      <textarea
        value={detalle}
        onChange={(e) => setDetalle(e.target.value)}
        placeholder="Detalle (opcional)"
        rows={2}
        className="w-full rounded-md border border-slate-200 px-2 py-1 text-xs"
      />

      <div className="flex gap-2">
        <button
          onClick={() => confirmar(false)}
          disabled={guardando}
          className="flex flex-1 items-center justify-center gap-1 rounded-lg bg-emerald-50 py-1.5 text-xs font-medium text-emerald-700 hover:bg-emerald-100 disabled:opacity-50"
        >
          <CheckCircle2 size={14} /> Sin hallazgo
        </button>
        <button
          onClick={() => confirmar(true)}
          disabled={guardando}
          className="flex flex-1 items-center justify-center gap-1 rounded-lg bg-red-50 py-1.5 text-xs font-medium text-red-700 hover:bg-red-100 disabled:opacity-50"
        >
          <XCircle size={14} /> Con hallazgo
        </button>
      </div>
    </div>
  )
}

export function VerificacionesView() {
  const { postulaciones, verificacionesPorPostulacion, fetchPostulaciones, fetchVerificaciones } = useDataStore()
  const [loading, setLoading] = useState(true)

  const candidatosVerificables = useMemo(
    () => postulaciones.filter((p) => VERIFICABLES.includes(p.estado_pipeline)),
    [postulaciones]
  )

  useEffect(() => {
    fetchPostulaciones()
      .catch((err) => toast.error(errorMessage(err)))
      .finally(() => setLoading(false))
  }, [fetchPostulaciones])

  useEffect(() => {
    if (candidatosVerificables.length === 0) return
    Promise.all(candidatosVerificables.map((p) => fetchVerificaciones(p.id))).catch((err) => toast.error(errorMessage(err)))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [candidatosVerificables.map((p) => p.id).join(',')])

  const candidatosConVerificaciones = candidatosVerificables.filter(
    (p) => (verificacionesPorPostulacion[p.id] ?? []).length > 0
  )

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl font-semibold text-slate-900">Verificaciones</h1>
        <p className="text-sm text-slate-500">
          Antecedentes penales y títulos académicos de candidatos en evaluación. La consulta se hace en el portal
          oficial; acá se sube el resultado y se confirma.
        </p>
      </div>

      {loading ? (
        <div className="flex justify-center py-12 text-slate-400">
          <Loader2 className="animate-spin" size={24} />
        </div>
      ) : candidatosConVerificaciones.length === 0 ? (
        <EmptyState
          icon={ShieldCheck}
          title="Sin verificaciones pendientes"
          description="Aparecen solas cuando un candidato entra a la etapa de evaluaciones."
        />
      ) : (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {candidatosConVerificaciones.map((p) => (
            <Card key={p.id}>
              <CardHeader>
                <div>
                  <p className="text-sm font-medium text-slate-800">
                    {p.postulante_nombres} {p.postulante_apellidos}
                  </p>
                  <p className="text-xs text-slate-500">{p.vacante_titulo}</p>
                </div>
              </CardHeader>
              <CardBody className="space-y-2">
                {(verificacionesPorPostulacion[p.id] ?? []).map((v) => (
                  <FilaVerificacion key={v.id} postulacionId={p.id} verificacion={v} />
                ))}
              </CardBody>
            </Card>
          ))}
        </div>
      )}
    </div>
  )
}
