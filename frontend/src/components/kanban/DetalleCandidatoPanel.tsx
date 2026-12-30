import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import {
  BadgeCheck,
  Calendar,
  CalendarClock,
  ClipboardCheck,
  FileText,
  GraduationCap,
  Loader2,
  Mail,
  MessageCircle,
  Phone,
  Send,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react'
import { toast } from 'sonner'
import { useDataStore } from '@/store/dataStore'
import { fechaYHora } from '@/lib/fechas'
import { pideAgendarEntrevista, pideResultadoDeEntrevista, PIPELINE_STAGES } from '@/lib/pipelineStages'
import { experienciaTotal, formacionMasAlta, ultimaExperiencia } from '@/lib/perfilCandidato'
import { VisorDeCv } from '@/components/common/VisorDeCv'
import { ReproductorDeVideo } from '@/components/common/ReproductorDeVideo'
import { AvatarIniciales } from '@/components/common/AvatarIniciales'
import { AnilloPorcentaje } from '@/components/common/AnilloPorcentaje'
import { AnilloTest } from '@/components/common/AnilloTest'
import { AntecedentesPenales } from '@/components/kanban/AntecedentesPenales'
import { TestPsicometrico } from '@/components/kanban/TestPsicometrico'
import { EnlaceCorreo } from '@/components/common/EnlaceCorreo'
import { postulacionesService } from '@/services/postulacionesService'
import { ApiError } from '@/lib/apiClient'
import type { EstadoPipeline } from '@/types'

function errorMessage(err: unknown): string {
  return err instanceof ApiError ? err.message : 'Ocurrió un error inesperado'
}

function Dato({ icono: Icono, children }: { icono: typeof Mail; children: React.ReactNode }) {
  return (
    <p className="flex items-center gap-2 text-sm text-slate-600">
      <Icono size={14} className="shrink-0 text-slate-400" /> {children}
    </p>
  )
}

/** `https://wa.me/<código><número>`, solo dígitos: WhatsApp no acepta el "+" ni
 *  espacios en la URL, aunque sí se muestren así en pantalla. */
function enlaceWhatsApp(telefonoCodigoPais: string | null, telefono: string): string {
  const soloDigitos = `${telefonoCodigoPais ?? ''}${telefono}`.replace(/\D/g, '')
  return `https://wa.me/${soloDigitos}`
}

type Pestana = 'perfil' | 'evaluaciones' | 'analisis'

const PESTANAS: { key: Pestana; label: string }[] = [
  { key: 'perfil', label: 'Perfil' },
  { key: 'evaluaciones', label: 'Evaluaciones' },
  { key: 'analisis', label: 'Análisis IA' },
]

/**
 * El panel lateral del candidato: se desliza desde la derecha, y se esconde tanto al
 * presionar la X como al hacer clic fuera. Vive montado en `document.body` (como
 * `Modal`) para no quedar recortado por el contenedor con scroll del pipeline.
 */
export function DetalleCandidatoPanel() {
  const {
    detalleCandidato,
    detalleCandidatoCargando,
    cerrarDetalleCandidato,
    movePostulacionStage,
    abrirAgenda,
    abrirResultado,
    abrirDetalleCandidato,
    evaluacionesPorPostulacion,
    fetchEvaluaciones,
    generarAnalisisIA,
    rescatarPostulacion,
    descartarManualPostulacion,
    deshacerDescarteManualPostulacion,
    borrarPostulacionCompleta,
  } = useDataStore()
  const [visorAbierto, setVisorAbierto] = useState(false)
  const [visorDocumentoEducacionAbierto, setVisorDocumentoEducacionAbierto] = useState(false)
  const [visorCertificadoAbierto, setVisorCertificadoAbierto] = useState<number | null>(null)
  const [pestana, setPestana] = useState<Pestana>('perfil')
  const [generandoAnalisis, setGenerandoAnalisis] = useState(false)
  const [rescatando, setRescatando] = useState(false)
  const [descartandoManual, setDescartandoManual] = useState(false)
  const [borrando, setBorrando] = useState(false)
  const [pregunta, setPregunta] = useState('')
  const [conversacion, setConversacion] = useState<{ pregunta: string; respuesta: string }[]>([])
  const [preguntando, setPreguntando] = useState(false)
  const finConversacionRef = useRef<HTMLDivElement>(null)

  const visible = detalleCandidato !== null || detalleCandidatoCargando
  const [montado, setMontado] = useState(false)
  const [animado, setAnimado] = useState(false)

  useEffect(() => {
    if (visible) {
      setMontado(true)
      const id = window.setTimeout(() => setAnimado(true), 10)
      return () => window.clearTimeout(id)
    }
    setAnimado(false)
    const id = window.setTimeout(() => setMontado(false), 200)
    return () => window.clearTimeout(id)
  }, [visible])

  const p = detalleCandidato

  useEffect(() => {
    finConversacionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' })
  }, [conversacion, preguntando])

  // Cada candidato abre siempre en "Perfil", y sus evaluaciones se traen una vez por
  // candidato (no en cada cambio de pestaña).
  useEffect(() => {
    if (!p) return
    setPestana('perfil')
    setConversacion([])
    setPregunta('')
    fetchEvaluaciones(p.id).catch((err) => toast.error(errorMessage(err)))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [p?.id])

  if (!montado) return null

  async function cambiarEtapa(nuevo: EstadoPipeline) {
    if (!p) return
    if (pideAgendarEntrevista(p, nuevo)) return abrirAgenda(p)
    if (pideResultadoDeEntrevista(p, nuevo)) return abrirResultado(p, nuevo)
    try {
      await movePostulacionStage(p.id, nuevo)
      toast.success('Etapa actualizada')
    } catch (err) {
      toast.error(errorMessage(err))
    } finally {
      // `movePostulacionStage` solo refresca la lista del pipeline; el panel tiene su
      // propia copia (con el perfil completo) que hay que volver a pedir, tanto si
      // salió bien como si el servidor la rechazó (p. ej. por el cupo de plazas): en
      // los dos casos el `<select>` debe volver a mostrar la etapa real.
      abrirDetalleCandidato(p.id)
    }
  }

  async function rescatar() {
    if (!p) return
    setRescatando(true)
    try {
      await rescatarPostulacion(p.id)
      toast.success('Postulación rescatada')
    } catch (err) {
      toast.error(errorMessage(err))
    } finally {
      setRescatando(false)
    }
  }

  async function alternarDescarteManual() {
    if (!p) return
    const esDeshacer = p.descartado_manual
    if (
      !window.confirm(
        esDeshacer
          ? '¿Volver a mostrar a este candidato entre los sugeridos?'
          : '¿Descartar a este candidato de "sugeridos"? Se puede deshacer en cualquier momento.'
      )
    )
      return
    setDescartandoManual(true)
    try {
      if (esDeshacer) {
        await deshacerDescarteManualPostulacion(p.id)
      } else {
        await descartarManualPostulacion(p.id)
      }
    } catch (err) {
      toast.error(errorMessage(err))
    } finally {
      setDescartandoManual(false)
    }
  }

  async function borrarCandidato() {
    if (!p) return
    const nombre = `${p.postulante_nombres} ${p.postulante_apellidos}`
    if (
      !window.confirm(
        `Esto borra a ${nombre} por completo de la base de datos: todas sus postulaciones, su perfil y sus ` +
          'archivos (CV, foto, videos). No se puede deshacer, pero después podrá volver a postularse desde cero. ' +
          '¿Continuar?'
      )
    )
      return
    setBorrando(true)
    try {
      await borrarPostulacionCompleta(p.id)
      toast.success('Candidato borrado por completo')
    } catch (err) {
      toast.error(errorMessage(err))
      setBorrando(false)
    }
  }

  async function generarAnalisis() {
    if (!p) return
    setGenerandoAnalisis(true)
    try {
      await generarAnalisisIA(p.id)
    } catch (err) {
      toast.error(errorMessage(err))
    } finally {
      setGenerandoAnalisis(false)
    }
  }

  async function enviarPregunta(e: React.FormEvent) {
    e.preventDefault()
    if (!p || !pregunta.trim() || preguntando) return
    const textoPregunta = pregunta.trim()
    setPregunta('')
    setPreguntando(true)
    try {
      const { respuesta } = await postulacionesService.preguntarSobreCandidato(p.id, textoPregunta)
      setConversacion((c) => [...c, { pregunta: textoPregunta, respuesta }])
    } catch (err) {
      toast.error(errorMessage(err))
      setPregunta(textoPregunta)
    } finally {
      setPreguntando(false)
    }
  }

  const formacion = p ? formacionMasAlta(p.postulante.educacion) : null
  const experiencia = p ? experienciaTotal(p.postulante.experiencia) : null
  const ultima = p ? ultimaExperiencia(p.postulante.experiencia) : null
  const telefono = p?.postulante.telefono
    ? [p.postulante.telefono_codigo_pais, p.postulante.telefono].filter(Boolean).join(' ')
    : null
  const evaluaciones = p ? (evaluacionesPorPostulacion[p.id] ?? []) : []
  // Cada curso/diplomado de "formación complementaria" trae su propio certificado
  // (a diferencia de `documento_nivel_educacion_url`, que es uno solo por postulación).
  const certificados = p ? p.postulante.formacion_complementaria.filter((f) => f.certificado_url) : []
  // Cada pregunta del paso 4 se pudo omitir por separado: solo tiene sentido
  // mostrar un reproductor para las que sí trajeron video.
  const videosRespondidos = p ? p.video_respuestas.filter((vr) => vr.video_url) : []

  return createPortal(
    <div className="fixed inset-0 z-40 flex justify-end">
      <div
        className={`absolute inset-0 bg-slate-900/40 transition-opacity duration-200 ${animado ? 'opacity-100' : 'opacity-0'}`}
        onClick={cerrarDetalleCandidato}
      />
      <div
        className={`relative z-10 flex h-full w-full max-w-md flex-col overflow-hidden bg-white shadow-xl transition-transform duration-200 ${
          animado ? 'translate-x-0' : 'translate-x-full'
        }`}
      >
        {!p ? (
          <div className="flex flex-1 items-center justify-center text-slate-400">
            <Loader2 className="animate-spin" size={24} />
          </div>
        ) : (
          <>
            <div className="shrink-0 bg-gradient-to-br from-brand-900 to-escudo px-5 pb-4 pt-5">
              <div className="flex items-start justify-between gap-2">
                <div className="flex items-center gap-3">
                  <AvatarIniciales nombres={p.postulante_nombres} apellidos={p.postulante_apellidos} size="lg" />
                  <div>
                    <h2 className="text-base font-semibold text-white">
                      {p.postulante_nombres} {p.postulante_apellidos}
                    </h2>
                    <p className="flex items-center gap-1.5 text-sm text-brand-200">
                      {p.vacante_titulo}
                      {p.es_interna && (
                        <span className="rounded-full bg-amber-400/20 px-1.5 py-0.5 text-[9px] font-semibold uppercase text-amber-200">
                          Interno
                        </span>
                      )}
                    </p>
                  </div>
                </div>
                <div className="flex shrink-0 items-center gap-2">
                  {p.descartado_automatico &&
                    (p.rescatado ? (
                      <span className="rounded-full bg-rose-500/20 px-2 py-1 text-xs font-semibold text-rose-100">
                        Rescatado
                      </span>
                    ) : (
                      <button
                        onClick={rescatar}
                        disabled={rescatando}
                        className="rounded-md bg-white/10 px-2 py-1 text-xs font-semibold text-white hover:bg-white/20 disabled:opacity-50"
                      >
                        {rescatando ? <Loader2 size={13} className="animate-spin" /> : 'Rescatar'}
                      </button>
                    ))}
                  {p.estado_pipeline === 'postulacion_revisada' && (
                    <button
                      onClick={alternarDescarteManual}
                      disabled={descartandoManual}
                      className="rounded-md bg-white/10 px-2 py-1 text-xs font-semibold text-white hover:bg-white/20 disabled:opacity-50"
                    >
                      {descartandoManual ? (
                        <Loader2 size={13} className="animate-spin" />
                      ) : p.descartado_manual ? (
                        'Volver a sugeridos'
                      ) : (
                        'Descartar'
                      )}
                    </button>
                  )}
                  <button
                    onClick={borrarCandidato}
                    disabled={borrando}
                    title="Borrar candidato por completo"
                    className="rounded-md bg-white/10 p-1.5 text-red-200 hover:bg-red-500/30 hover:text-white disabled:opacity-50"
                  >
                    {borrando ? <Loader2 size={14} className="animate-spin" /> : <Trash2 size={14} />}
                  </button>
                  <button
                    onClick={cerrarDetalleCandidato}
                    className="rounded-md p-1 text-brand-200 hover:bg-white/10 hover:text-white"
                  >
                    <X size={18} />
                  </button>
                </div>
              </div>
            </div>

            <div className="shrink-0 space-y-3 border-b border-slate-100 px-5 py-4">
              <select
                value={p.estado_pipeline}
                onChange={(e) => cambiarEtapa(e.target.value as EstadoPipeline)}
                disabled={p.estado_pipeline === 'pendiente_autorizacion' || p.estado_pipeline === 'contratado'}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm disabled:bg-slate-50 disabled:text-slate-400"
              >
                {p.estado_pipeline === 'pendiente_autorizacion' && (
                  <option value="pendiente_autorizacion">Pendiente de autorización</option>
                )}
                {PIPELINE_STAGES.map((stage) => (
                  <option key={stage.key} value={stage.key}>
                    {stage.label}
                  </option>
                ))}
              </select>

              {p.estado_pipeline === 'entrevista' && (
                <div className="flex items-center justify-between gap-3 rounded-lg bg-brand-50 px-3 py-2 text-sm text-brand-800">
                  {p.entrevista ? (
                    <div className="min-w-0">
                      <p className="flex items-center gap-1.5 font-medium">
                        <CalendarClock size={14} className="shrink-0" /> {fechaYHora(p.entrevista.fecha_hora)}
                      </p>
                      <p className="text-xs">Entrevista: {p.entrevista.entrevistador_nombre}</p>
                    </div>
                  ) : (
                    <p>Entrevista sin agendar</p>
                  )}
                  <button
                    type="button"
                    onClick={() => abrirAgenda(p)}
                    className="shrink-0 text-xs font-semibold text-brand-700 hover:underline"
                  >
                    {p.entrevista ? 'Cambiar' : 'Agendar'}
                  </button>
                </div>
              )}

              {p.resultado_entrevista && (
                <p className="text-sm text-slate-600">
                  Resultado de la entrevista:{' '}
                  <span
                    className={`font-medium ${p.resultado_entrevista.idoneo ? 'text-emerald-700' : 'text-red-700'}`}
                  >
                    {p.resultado_entrevista.idoneo ? 'Idóneo' : 'No idóneo'}
                  </span>
                  <span className="block text-xs text-slate-500">
                    Registrado por {p.resultado_entrevista.registrado_por} el{' '}
                    {new Date(p.resultado_entrevista.registrado_en).toLocaleDateString('es-EC')}
                  </span>
                </p>
              )}

              <div className="flex gap-1 border-b border-slate-100">
                {PESTANAS.map((t) => (
                  <button
                    key={t.key}
                    onClick={() => setPestana(t.key)}
                    className={`-mb-px border-b-2 px-2 py-1.5 text-sm font-medium transition-colors ${
                      pestana === t.key
                        ? 'border-brand-600 text-brand-700'
                        : 'border-transparent text-slate-500 hover:text-slate-700'
                    }`}
                  >
                    {t.label}
                    {t.key === 'evaluaciones' && evaluaciones.length > 0 && ` (${evaluaciones.length})`}
                  </button>
                ))}
              </div>
            </div>

            <div className="flex min-h-0 flex-1 flex-col">
            <div className="flex-1 overflow-y-auto px-5 py-4">
              {pestana === 'perfil' && (
                <div className="space-y-5">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0 space-y-1.5">
                      <Dato icono={Mail}>
                        <EnlaceCorreo email={p.postulante.email} />
                      </Dato>
                      {telefono && (
                        <Dato icono={Phone}>
                          <a
                            href={enlaceWhatsApp(p.postulante.telefono_codigo_pais, p.postulante.telefono ?? '')}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="hover:text-brand-600 hover:underline"
                          >
                            {telefono}
                          </a>
                        </Dato>
                      )}
                      {p.postulante.genero && <Dato icono={GraduationCap}>{p.postulante.genero}</Dato>}
                      {p.postulante.edad !== null && <Dato icono={GraduationCap}>{p.postulante.edad} años</Dato>}
                      <Dato icono={Calendar}>Postuló el {new Date(p.creado_en).toLocaleDateString('es-EC')}</Dato>
                    </div>
                    <div className="flex shrink-0 flex-col items-center gap-2">
                      {p.match_score !== null && (
                        <div className="flex flex-col items-center gap-0.5">
                          <AnilloPorcentaje porcentaje={p.match_score} />
                          <span className="text-[10px] font-medium uppercase text-slate-500">Match</span>
                        </div>
                      )}
                      {p.test_psicometrico && <AnilloTest test={p.test_psicometrico} />}
                    </div>
                  </div>

                  <div className="space-y-2 rounded-xl border border-slate-100 bg-slate-50 p-3">
                    <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                      Perfil profesional
                    </h3>
                    <div className="space-y-1.5 text-sm text-slate-700">
                      <p>
                        <span className="text-slate-400">Formación: </span>
                        {formacion
                          ? [formacion.titulo, formacion.nivel_estudio].filter(Boolean).join(' — ')
                          : 'Sin información'}
                      </p>
                      <p>
                        <span className="text-slate-400">Experiencia total: </span>
                        {experiencia ?? 'Sin información'}
                      </p>
                      <p>
                        <span className="text-slate-400">Última experiencia: </span>
                        {ultima
                          ? `${ultima.texto}${ultima.duracion ? ` — ${ultima.duracion}` : ''}`
                          : 'Sin información'}
                      </p>
                    </div>
                  </div>

                  {p.preguntas_filtro.length > 0 && (
                    <div className="space-y-2">
                      <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                        Preguntas filtro
                      </h3>
                      <div className="space-y-2">
                        {p.preguntas_filtro.map((pregunta) => (
                          <div key={pregunta.id} className="rounded-lg border border-slate-100 p-2.5 text-sm">
                            <p className="text-slate-600">{pregunta.pregunta}</p>
                            <p className="mt-0.5 font-medium text-slate-800">
                              {p.respuestas_filtro?.[String(pregunta.id)] || 'Sin responder'}
                            </p>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                  <div className="space-y-2">
                    <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-500">Documentos</h3>
                    {p.postulante.cv_documento_url ? (
                      <button
                        onClick={() => setVisorAbierto(true)}
                        className="flex w-full items-center justify-between gap-2 rounded-lg border border-slate-200 px-3 py-2 text-sm text-slate-700 hover:border-brand-300 hover:bg-brand-50"
                      >
                        <span className="flex items-center gap-2">
                          <FileText size={16} className="text-brand-600" /> Hoja de vida
                        </span>
                        <span className="text-xs text-slate-400">Ver</span>
                      </button>
                    ) : (
                      <p className="text-sm text-slate-400">No se subió hoja de vida.</p>
                    )}
                    {p.documento_nivel_educacion_url && (
                      <button
                        onClick={() => setVisorDocumentoEducacionAbierto(true)}
                        className="flex w-full items-center justify-between gap-2 rounded-lg border border-slate-200 px-3 py-2 text-sm text-slate-700 hover:border-brand-300 hover:bg-brand-50"
                      >
                        <span className="flex items-center gap-2">
                          <FileText size={16} className="text-brand-600" /> Documento de nivel de educación
                        </span>
                        <span className="text-xs text-slate-400">Ver</span>
                      </button>
                    )}
                    {p.titulo_senescyt && (
                      <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs text-slate-700">
                        <p className="flex items-center gap-1.5 font-medium text-emerald-800">
                          <BadgeCheck size={14} /> Certificado de título reconocido
                        </p>
                        <ul className="mt-1 space-y-1">
                          {p.titulo_senescyt.titulos.map((t) => (
                            <li key={t.numero_registro}>
                              <span className="font-medium">{t.titulo}</span>
                              {t.institucion && ` · ${t.institucion}`}
                              <span className="block text-slate-500">Registro {t.numero_registro}</span>
                            </li>
                          ))}
                        </ul>
                        <p className="mt-1 text-slate-500">
                          Formato y cédula coinciden. Para confirmar que es auténtico, consulta el registro en el portal
                          oficial.
                        </p>
                      </div>
                    )}
                    {certificados.map((f, i) => (
                      <button
                        key={i}
                        onClick={() => setVisorCertificadoAbierto(i)}
                        className="flex w-full items-center justify-between gap-2 rounded-lg border border-slate-200 px-3 py-2 text-sm text-slate-700 hover:border-brand-300 hover:bg-brand-50"
                      >
                        <span className="flex min-w-0 items-center gap-2">
                          <FileText size={16} className="shrink-0 text-brand-600" />
                          <span className="truncate">{f.nombre_tematica || 'Certificado de formación'}</span>
                        </span>
                        <span className="shrink-0 text-xs text-slate-400">Ver</span>
                      </button>
                    ))}
                    <AntecedentesPenales key={p.id} postulacion={p} />
                    <TestPsicometrico key={`test-${p.id}`} postulacion={p} />
                    {p.acepto_privacidad_en && (
                      <p className="text-xs text-slate-400">
                        Consentimiento registrado el {new Date(p.acepto_privacidad_en).toLocaleDateString('es-EC')}
                      </p>
                    )}
                  </div>

                  {p.es_interna && (
                    <div className="space-y-2">
                      <div className="flex items-center gap-2">
                        <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                          Video de respuesta
                        </h3>
                        <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-semibold uppercase text-amber-700">
                          Postulación interna
                        </span>
                      </div>
                      {videosRespondidos.length === 0 ? (
                        <p className="text-sm text-slate-400">No grabó ningún video (el paso era opcional).</p>
                      ) : (
                        videosRespondidos.map((vr, i) => (
                          <div key={i} className="space-y-1.5">
                            <p className="text-sm text-slate-600">{vr.pregunta}</p>
                            <ReproductorDeVideo url={vr.video_url as string} />
                          </div>
                        ))
                      )}
                    </div>
                  )}
                </div>
              )}

              {pestana === 'evaluaciones' &&
                (evaluaciones.length === 0 ? (
                  <div className="flex flex-col items-center gap-2 py-10 text-center text-sm text-slate-400">
                    <ClipboardCheck size={24} />
                    <p>Todavía no hay evaluaciones registradas.</p>
                  </div>
                ) : (
                  <div className="space-y-2">
                    {evaluaciones.map((e) => (
                      <div key={e.id} className="rounded-lg border border-slate-100 p-3">
                        <div className="flex items-center justify-between gap-2">
                          <p className="text-xs font-semibold uppercase text-slate-400">{e.tipo_evaluacion}</p>
                          {e.puntaje !== null && <p className="text-sm font-semibold text-slate-700">{e.puntaje} pts</p>}
                        </div>
                        {e.observaciones && <p className="mt-1 text-sm text-slate-600">{e.observaciones}</p>}
                        <p className="mt-1 text-xs text-slate-400">
                          {new Date(e.creado_en).toLocaleDateString('es-EC')}
                        </p>
                      </div>
                    ))}
                  </div>
                ))}

              {pestana === 'analisis' && (
                <div className="space-y-4">
                  <button
                    onClick={generarAnalisis}
                    disabled={generandoAnalisis}
                    className="flex w-full items-center justify-center gap-2 rounded-lg bg-brand-600 py-2.5 text-sm font-medium text-white hover:bg-brand-700 disabled:opacity-60"
                  >
                    {generandoAnalisis ? (
                      <Loader2 size={15} className="animate-spin" />
                    ) : (
                      <Sparkles size={15} />
                    )}
                    {generandoAnalisis
                      ? 'Leyendo el perfil...'
                      : p.analisis_ia
                        ? 'Regenerar análisis'
                        : 'Generar análisis'}
                  </button>

                  {p.analisis_ia ? (
                    <div className="space-y-3">
                      <p className="text-sm text-slate-700">{p.analisis_ia.resumen}</p>
                      <div className="space-y-1.5">
                        <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                          Puntos fuertes
                        </h3>
                        <ul className="space-y-1.5">
                          {p.analisis_ia.puntos_fuertes.map((punto, i) => (
                            <li key={i} className="flex items-start gap-2 text-sm text-slate-700">
                              <Sparkles size={13} className="mt-0.5 shrink-0 text-brand-500" /> {punto}
                            </li>
                          ))}
                        </ul>
                      </div>
                      <p className="text-xs text-slate-400">
                        Generado el {new Date(p.analisis_ia.generado_en).toLocaleDateString('es-EC')}
                      </p>
                    </div>
                  ) : (
                    !generandoAnalisis && (
                      <p className="text-center text-sm text-slate-400">
                        Todavía no se ha generado un análisis para este candidato.
                      </p>
                    )
                  )}

                  {(conversacion.length > 0 || preguntando) && (
                    <div className="space-y-3 border-t border-slate-100 pt-4">
                      <h3 className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-slate-500">
                        <MessageCircle size={13} /> Conversación
                      </h3>
                      {conversacion.map((turno, i) => (
                        <div key={i} className="space-y-1.5">
                          <p className="rounded-lg bg-brand-50 px-3 py-1.5 text-sm text-brand-800">
                            {turno.pregunta}
                          </p>
                          <p className="rounded-lg bg-slate-50 px-3 py-1.5 text-sm text-slate-700">
                            {turno.respuesta}
                          </p>
                        </div>
                      ))}
                      {preguntando && (
                        <div className="flex items-center gap-2 text-sm text-slate-400">
                          <Loader2 size={14} className="animate-spin" /> Pensando...
                        </div>
                      )}
                      <div ref={finConversacionRef} />
                    </div>
                  )}
                </div>
              )}
            </div>

            {pestana === 'analisis' && (
              <form
                onSubmit={enviarPregunta}
                className="flex shrink-0 items-center gap-2 border-t border-slate-100 bg-white px-5 py-3"
              >
                <input
                  value={pregunta}
                  onChange={(e) => setPregunta(e.target.value)}
                  placeholder="Pregúntale a la IA sobre este candidato..."
                  disabled={preguntando}
                  className="flex-1 rounded-lg border border-slate-300 px-3 py-2 text-sm disabled:bg-slate-50"
                />
                <button
                  type="submit"
                  disabled={preguntando || !pregunta.trim()}
                  className="flex shrink-0 items-center justify-center rounded-lg bg-brand-600 px-3 py-2 text-white hover:bg-brand-700 disabled:opacity-50"
                >
                  {preguntando ? <Loader2 size={15} className="animate-spin" /> : <Send size={15} />}
                </button>
              </form>
            )}
            </div>
          </>
        )}
      </div>

      {p?.postulante.cv_documento_url && (
        <VisorDeCv
          url={p.postulante.cv_documento_url}
          nombre={`${p.postulante_nombres} ${p.postulante_apellidos}`}
          open={visorAbierto}
          onClose={() => setVisorAbierto(false)}
        />
      )}
      {p?.documento_nivel_educacion_url && (
        <VisorDeCv
          url={p.documento_nivel_educacion_url}
          titulo="Documento de nivel de educación"
          nombre={`${p.postulante_nombres} ${p.postulante_apellidos}`}
          open={visorDocumentoEducacionAbierto}
          onClose={() => setVisorDocumentoEducacionAbierto(false)}
        />
      )}
      {visorCertificadoAbierto !== null && certificados[visorCertificadoAbierto] && p && (
        <VisorDeCv
          url={certificados[visorCertificadoAbierto].certificado_url as string}
          titulo={certificados[visorCertificadoAbierto].nombre_tematica || 'Certificado de formación'}
          nombre={`${p.postulante_nombres} ${p.postulante_apellidos}`}
          open={visorCertificadoAbierto !== null}
          onClose={() => setVisorCertificadoAbierto(null)}
        />
      )}
    </div>,
    document.body,
  )
}
