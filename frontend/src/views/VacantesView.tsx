import { useEffect, useMemo, useRef, useState } from 'react'
import EmojiPicker from 'emoji-picker-react'
import {
  Archive,
  ArchiveRestore,
  CheckCircle2,
  Clock,
  Copy,
  DollarSign,
  Eye,
  EyeOff,
  FileText,
  Image as ImageIcon,
  Linkedin,
  Loader2,
  Mail,
  MessageCircle,
  Plus,
  RefreshCw,
  Send,
  Settings2,
  Sparkles,
  Trash2,
  Users,
  Video,
} from 'lucide-react'
import { useNavigate } from 'react-router-dom'
import { toast } from 'sonner'
import { Card } from '@/components/common/Card'
import { SimulacionDeRedSocial } from '@/components/common/SimulacionDeRedSocial'
import { Badge } from '@/components/common/Badge'
import { Modal } from '@/components/common/Modal'
import { GestionCatalogoModal } from '@/components/catalogo/GestionCatalogoModal'
import { SelectorPreguntasFiltro } from '@/components/catalogo/SelectorPreguntasFiltro'
import { CamposPersonalizados } from '@/components/vacantes/CamposPersonalizados'
import { SelectorDeHorario } from '@/components/vacantes/SelectorDeHorario'
import { useDataStore } from '@/store/dataStore'
import { useAuthStore } from '@/store/authStore'
import { configuracionService, convocatoriasService, vacantesService } from '@/services/vacantesService'
import { departamentosService } from '@/services/departamentosService'
import { ApiError } from '@/lib/apiClient'
import { huboCambios } from '@/lib/formDirty'
import type {
  CampoPersonalizado,
  CamposVisibles,
  Departamento,
  EstadoVacante,
  Jornada,
  ParaCompartirEnLinkedIn,
  Vacante,
  VistaPreviaDelPost,
  Convocatoria,
} from '@/types'

function errorMessage(err: unknown): string {
  return err instanceof ApiError ? err.message : 'Ocurrió un error inesperado'
}

interface FormularioDeVacante {
  departamento_id: number
  cargo_id: number
  remuneracion: string
  jornada_horas: string
  hora_entrada: string
  hora_salida: string
  tipo_contrato_id: number | null
  plazas: string
  campos_personalizados: CampoPersonalizado[]
  campos_visibles: CamposVisibles
  visible_publica: boolean
  visible_interna: boolean
  destinatarios_internos: string
  preguntas_video: string[]
}

const CAMPOS_VISIBLES_INICIAL: CamposVisibles = {
  remuneracion: true,
  jornada: true,
  tipo_contrato: true,
}

const FORM_VACIO: FormularioDeVacante = {
  departamento_id: 0,
  cargo_id: 0,
  remuneracion: '',
  jornada_horas: '',
  hora_entrada: '',
  hora_salida: '',
  tipo_contrato_id: null,
  plazas: '',
  campos_personalizados: [],
  campos_visibles: { ...CAMPOS_VISIBLES_INICIAL },
  visible_publica: true,
  visible_interna: false,
  destinatarios_internos: '',
  preguntas_video: [],
}

/** Lo que pide activar (o editar) una convocatoria: solo fecha y post. */
interface FormularioDePublicacion {
  fecha_limite: string
  asunto: string
  post_cuerpo: string
  post_imagen_url: string | null
}

const FORM_PUBLICACION_VACIO: FormularioDePublicacion = {
  fecha_limite: '',
  asunto: '',
  post_cuerpo: '',
  post_imagen_url: null,
}

/** El botón de emojis: abre el selector completo (todo el paquete, con categorías y
 * buscador — no una lista corta curada) en una ventana que nace del propio botón y
 * se recoge de vuelta en él al elegir uno o al cerrar, con una animación de escala
 * desde esa esquina en los dos sentidos. */
function SelectorDeEmojis({ onElegir }: { onElegir: (emoji: string) => void }) {
  const [abierto, setAbierto] = useState(false)
  const [montado, setMontado] = useState(false)
  const contenedor = useRef<HTMLDivElement>(null)

  function abrir() {
    setMontado(true)
  }

  function cerrar() {
    setAbierto(false)
    window.setTimeout(() => setMontado(false), 150)
  }

  // Monta oculto y recién en el efecto —ya con el nodo en el DOM— pasa a visible:
  // cambiar las dos clases en el mismo render no dispara la transición de entrada.
  // `setTimeout` en vez de `requestAnimationFrame` porque los navegadores pausan
  // los rAF en pestañas en segundo plano y esto nunca se vería ahí.
  useEffect(() => {
    if (!montado) return
    const id = window.setTimeout(() => setAbierto(true), 10)
    function alHacerClicFuera(e: MouseEvent) {
      if (contenedor.current && !contenedor.current.contains(e.target as Node)) cerrar()
    }
    document.addEventListener('mousedown', alHacerClicFuera)
    return () => {
      window.clearTimeout(id)
      document.removeEventListener('mousedown', alHacerClicFuera)
    }
  }, [montado])

  return (
    <div ref={contenedor} className="relative inline-block">
      <button
        type="button"
        onClick={() => (abierto ? cerrar() : abrir())}
        title="Elegir un emoji"
        className="flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2 py-1 text-sm hover:border-brand-300 hover:bg-brand-50"
      >
        😊
      </button>
      {montado && (
        <div
          className={`absolute left-0 top-full z-30 mt-1 origin-top-left transition-all duration-150 ease-out ${
            abierto ? 'scale-100 opacity-100' : 'scale-0 opacity-0'
          }`}
        >
          <EmojiPicker
            onEmojiClick={(datos) => {
              onElegir(datos.emoji)
              cerrar()
            }}
            autoFocusSearch={false}
            lazyLoadEmojis
            height={350}
            width={320}
          />
        </div>
      )}
    </div>
  )
}

/** Fila de atajos para el "Texto del post": el selector de emojis los inserta donde
 * está el cursor, y "Generar con IA" reescribe lo que haya ahora mismo en el tono
 * elegido. Se repite en los dos lugares que editan `post_cuerpo` (Activar y Editar),
 * así que vive aparte para no duplicar el JSX. */
function BarraDeHerramientasDelPost({
  tono,
  onTonoChange,
  onEmoji,
  onGenerar,
  generando,
}: {
  tono: string
  onTonoChange: (v: string) => void
  onEmoji: (emoji: string) => void
  onGenerar: () => void
  generando: boolean
}) {
  return (
    <div className="mt-1.5 flex items-center gap-2">
      <SelectorDeEmojis onElegir={onEmoji} />
      <select
        value={tono}
        onChange={(e) => onTonoChange(e.target.value)}
        className="rounded-lg border border-slate-300 px-2 py-1.5 text-xs focus:border-brand-500 focus:outline-none focus:ring-1 focus:ring-brand-500"
      >
        <option value="serio">Serio</option>
        <option value="divertido">Divertido</option>
        <option value="emotivo">Emotivo</option>
        <option value="creativo">Creativo</option>
      </select>
      <button
        type="button"
        onClick={onGenerar}
        disabled={generando}
        className="flex items-center gap-1.5 rounded-lg border border-brand-200 bg-brand-50 px-2.5 py-1.5 text-xs font-medium text-brand-700 hover:border-brand-300 hover:bg-brand-100 disabled:opacity-50"
      >
        {generando ? <Loader2 size={12} className="animate-spin" /> : <Sparkles size={12} />}
        Generar con IA
      </button>
    </div>
  )
}

/** Un `date` para `<input type="date">`: los diez primeros caracteres del ISO bastan. */
function aInputDate(iso: string | null): string {
  return iso ? iso.slice(0, 10) : ''
}

/**
 * La convocatoria sobre la que se actúa desde la tarjeta: la más reciente.
 *
 * Una vacante en borrador no tiene ninguna todavía —nace recién al activarla—, así que
 * esto solo se llama donde ya se comprobó que el estado no es "borrador".
 */
function cicloDe(v: Vacante): Convocatoria {
  if (!v.convocatoria_actual) throw new Error(`La vacante «${v.titulo}» no tiene ninguna convocatoria`)
  return v.convocatoria_actual
}

function formDesdeVacante(v: Vacante, cargos: { id: number; departamento_id: number }[]): FormularioDeVacante {
  return {
    departamento_id: cargos.find((c) => c.id === v.cargo_id)?.departamento_id ?? 0,
    cargo_id: v.cargo_id,
    remuneracion: v.remuneracion ?? '',
    jornada_horas: v.jornada_horas ?? '',
    hora_entrada: v.hora_entrada?.slice(0, 5) ?? '',
    hora_salida: v.hora_salida?.slice(0, 5) ?? '',
    tipo_contrato_id: v.tipo_contrato_id,
    plazas: v.plazas != null ? String(v.plazas) : '',
    campos_personalizados: v.campos_personalizados ?? [],
    // Se recogen solo las claves conocidas: una vacante guardada antes de que los
    // campos adicionales tuvieran su propio ojo puede traer la clave vieja
    // `campos_personalizados` aquí, y no tiene sentido seguir arrastrándola.
    campos_visibles: {
      remuneracion: v.campos_visibles?.remuneracion ?? true,
      jornada: v.campos_visibles?.jornada ?? true,
      tipo_contrato: v.campos_visibles?.tipo_contrato ?? true,
    },
    visible_publica: v.visible_publica,
    visible_interna: v.visible_interna,
    destinatarios_internos: (v.destinatarios_internos ?? []).join(', '),
    preguntas_video: v.preguntas_video ?? [],
  }
}

function Seccion({ numero, titulo, children }: { numero: number; titulo: string; children: React.ReactNode }) {
  return (
    <section className="space-y-3">
      <div className="flex items-center gap-2 border-b border-slate-200 pb-2">
        <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-brand-600 text-xs font-semibold text-white">
          {numero}
        </span>
        <h3 className="text-sm font-semibold text-slate-800">{titulo}</h3>
      </div>
      {children}
    </section>
  )
}

/**
 * Un dato de la "Información general", con su propio ojo: decide si ese dato sale en
 * la publicación (portal público, post). El equipo interno lo ve completo siempre;
 * esto solo controla qué se enseña hacia afuera.
 */
function CampoVisible({
  etiqueta,
  visible,
  onToggle,
  children,
}: {
  etiqueta: string
  visible: boolean
  onToggle: () => void
  children: React.ReactNode
}) {
  return (
    <div className="space-y-2 rounded-lg border border-slate-100 p-3">
      <div className="flex items-center justify-between">
        <span className="text-sm font-medium text-slate-700">{etiqueta}</span>
        <button
          type="button"
          onClick={onToggle}
          title={visible ? 'Sale en la publicación' : 'No sale en la publicación'}
          className={`flex items-center gap-1 rounded-md px-2 py-1 text-xs font-medium transition-colors ${
            visible ? 'text-brand-600 hover:bg-brand-50' : 'text-slate-400 hover:bg-slate-100'
          }`}
        >
          {visible ? <Eye size={13} /> : <EyeOff size={13} />}
          {visible ? 'Visible' : 'Oculto'}
        </button>
      </div>
      {children}
    </div>
  )
}

/** Una condición del puesto: icono y texto, en una etiqueta que no se parte. */
function Dato({ icono: Icono, children }: { icono: typeof Clock; children: React.ReactNode }) {
  return (
    <span className="inline-flex items-center gap-1.5 rounded-md bg-slate-50 px-2 py-1 text-xs text-slate-600 ring-1 ring-inset ring-slate-200">
      <Icono size={12} className="shrink-0 text-slate-400" />
      {children}
    </span>
  )
}

const TONO_DE_ESTADO: Record<EstadoVacante, 'slate' | 'green' | 'red'> = {
  borrador: 'slate',
  abierta: 'green',
  cerrada: 'red',
}

const ETIQUETA_DEL_POST: Record<string, string> = {
  borrador: 'Post en borrador',
  // Deliberadamente distinto de "publicado": al abrir el compositor entregamos el
  // contenido, pero quien pulsa Publicar es la persona y no podemos comprobarlo.
  compartido: 'Enviado a LinkedIn',
  publicado: 'Post publicado',
  error: 'Post con error',
}

const PUNTO_DEL_POST: Record<string, string> = {
  borrador: 'bg-slate-300',
  compartido: 'bg-sky-500',
  publicado: 'bg-emerald-500',
  error: 'bg-red-500',
}

function etiquetaDeVisibilidad(v: Vacante): string {
  if (v.visible_publica && v.visible_interna) return 'pública + interna'
  return v.visible_publica ? 'pública' : 'interna'
}

export function VacantesView() {
  const {
    vacantes,
    cargos,
    postulaciones,
    catalogos,
    fetchVacantes,
    fetchCargos,
    fetchPostulaciones,
    fetchCatalogo,
    createVacante,
    updateVacante,
    activarVacante,
    toggleActivaVacante,
    eliminarVacante,
    cambiarEstadoConvocatoria,
    actualizarConvocatoria,
    publicarEnLinkedIn,
    enviarInterno,
    shareWhatsApp,
  } = useDataStore()
  const user = useAuthStore((s) => s.user)
  const esAdmin = user?.rol === 'super_admin'
  const navigate = useNavigate()

  const [loading, setLoading] = useState(true)
  const [departamentos, setDepartamentos] = useState<Departamento[]>([])
  const [modalAbierto, setModalAbierto] = useState(false)
  const [enEdicion, setEnEdicion] = useState<Vacante | null>(null)
  const [form, setForm] = useState<FormularioDeVacante>(FORM_VACIO)
  // Lo que había al abrir el modal, para saber si hay algo que perder al cerrarlo.
  const [formInicial, setFormInicial] = useState<FormularioDeVacante>(FORM_VACIO)
  const [guardando, setGuardando] = useState(false)
  const [gestionandoContratos, setGestionandoContratos] = useState(false)
  const [jornadas, setJornadas] = useState<Jornada[]>([])
  const [previa, setPrevia] = useState<VistaPreviaDelPost | null>(null)
  /** Si la vista previa abierta viene de "Compartir por WhatsApp": ahí el botón de
   * abajo no copia el texto, abre WhatsApp con todo ya escrito. */
  const [whatsappUrl, setWhatsappUrl] = useState<string | null>(null)
  /** Lo que se mandó a LinkedIn, para poder reabrir el texto si el pegado falló. */
  const [compartido, setCompartido] = useState<ParaCompartirEnLinkedIn | null>(null)
  const [publicandoId, setPublicandoId] = useState<string | null>(null)
  /** Si quien usa la pantalla ya conectó su cuenta (OAuth o token pegado): con eso,
   * el botón "LinkedIn" publica solo con la tarjeta completa (foto, título,
   * descripción) en vez del camino manual de copiar y pegar. */
  const [cuentaLinkedInConectada, setCuentaLinkedInConectada] = useState(false)

  // Activar (crea la convocatoria 1) o editar la publicación de la convocatoria actual.
  // `convocatoria: null` es "activar"; si trae una, es esa la que se edita.
  const [edicionPost, setEdicionPost] = useState<{ vacante: Vacante; convocatoria: Convocatoria | null } | null>(
    null
  )
  const [formPost, setFormPost] = useState<FormularioDePublicacion>(FORM_PUBLICACION_VACIO)
  const [formPostInicial, setFormPostInicial] = useState<FormularioDePublicacion>(FORM_PUBLICACION_VACIO)
  const [guardandoPost, setGuardandoPost] = useState(false)
  const [subiendoImagenPost, setSubiendoImagenPost] = useState(false)
  const [tonoDelPost, setTonoDelPost] = useState('serio')
  const [generandoPost, setGenerandoPost] = useState(false)
  // Las dos cajas de "Texto del post" (Activar y Editar) nunca están montadas a la
  // vez —son modales distintos y solo uno abre por vez—, así que comparten esta
  // misma referencia para insertar el emoji en la que de verdad está en pantalla.
  const textoPostRef = useRef<HTMLTextAreaElement>(null)

  const tiposContrato = catalogos['tipos-contrato'] ?? []
  const cargosActivos = useMemo(() => cargos.filter((c) => c.activo), [cargos])
  const departamentosActivos = useMemo(() => departamentos.filter((d) => d.activo), [departamentos])
  const cargosDelDepartamento = useMemo(
    () => cargosActivos.filter((c) => c.departamento_id === form.departamento_id),
    [cargosActivos, form.departamento_id]
  )

  useEffect(() => {
    Promise.all([
      fetchVacantes(),
      fetchCargos(),
      fetchPostulaciones(),
      fetchCatalogo('tipos-contrato'),
      configuracionService.jornadas().then(setJornadas),
      departamentosService.list().then(setDepartamentos),
    ])
      .catch((err) => toast.error(errorMessage(err)))
      .finally(() => setLoading(false))
    // Aparte: si esto falla no debe tumbar el resto de la pantalla, solo deja el
    // botón de LinkedIn en su modo manual de siempre.
    configuracionService
      .estadoLinkedIn()
      .then((estado) => setCuentaLinkedInConectada(estado.cuenta_conectada))
      .catch(() => {})
  }, [fetchVacantes, fetchCargos, fetchPostulaciones, fetchCatalogo])

  function abrirNueva() {
    setEnEdicion(null)
    setForm(FORM_VACIO)
    setFormInicial(FORM_VACIO)
    setFormPost(FORM_PUBLICACION_VACIO)
    setFormPostInicial(FORM_PUBLICACION_VACIO)
    setModalAbierto(true)
  }

  function abrirEdicion(vacante: Vacante) {
    const datos = formDesdeVacante(vacante, cargos)
    setEnEdicion(vacante)
    setForm(datos)
    setFormInicial(datos)
    // Si ya tiene convocatoria, su publicación se edita en el mismo modal: no hace
    // falta uno aparte para lo mismo que se está abriendo.
    if (vacante.estado !== 'borrador' && vacante.convocatoria_actual) {
      const c = cicloDe(vacante)
      const datosPost: FormularioDePublicacion = {
        fecha_limite: aInputDate(c.fecha_limite),
        asunto: c.asunto ?? '',
        post_cuerpo: c.post_cuerpo ?? '',
        post_imagen_url: c.post_imagen_url,
      }
      setFormPost(datosPost)
      setFormPostInicial(datosPost)
    } else {
      setFormPost(FORM_PUBLICACION_VACIO)
      setFormPostInicial(FORM_PUBLICACION_VACIO)
    }
    setModalAbierto(true)
  }

  function cerrarModal() {
    setModalAbierto(false)
    setEnEdicion(null)
  }

  function actualizar(cambios: Partial<FormularioDeVacante>) {
    setForm((f) => ({ ...f, ...cambios }))
  }

  function alternarCampoVisible(campo: keyof CamposVisibles) {
    setForm((f) => ({ ...f, campos_visibles: { ...f.campos_visibles, [campo]: !f.campos_visibles[campo] } }))
  }

  const correosInternos = useMemo(
    () =>
      form.destinatarios_internos
        .split(/[,\n;]/)
        .map((c) => c.trim())
        .filter(Boolean),
    [form.destinatarios_internos],
  )

  /** Lo que el formulario manda al servidor: solo las condiciones del puesto. */
  function payloadDelFormulario() {
    return {
      cargo_id: Number(form.cargo_id),
      remuneracion: form.remuneracion || null,
      jornada_horas: form.jornada_horas || null,
      hora_entrada: form.hora_entrada || null,
      hora_salida: form.hora_salida || null,
      tipo_contrato_id: form.tipo_contrato_id,
      plazas: form.plazas ? Number(form.plazas) : null,
      campos_personalizados: form.campos_personalizados.filter((c) => c.etiqueta.trim()),
      campos_visibles: form.campos_visibles,
      visible_publica: form.visible_publica,
      visible_interna: form.visible_interna,
      destinatarios_internos: correosInternos,
      preguntas_video: form.preguntas_video.filter((p) => p.trim()),
    }
  }

  /** La publicación tal como está en el formulario ahora mismo, para editarla o
   * previsualizarla junto con las condiciones. Solo vale con una vacante guardada y
   * que ya tenga convocatoria: antes de eso no hay nada que editar aquí. */
  function payloadDePublicacionActual() {
    if (!enEdicion || enEdicion.estado === 'borrador' || !enEdicion.convocatoria_actual) return null
    return {
      fecha_limite: new Date(`${formPost.fecha_limite}T23:59:59`).toISOString(),
      estado: cicloDe(enEdicion).estado,
      asunto: formPost.asunto || null,
      post_cuerpo: formPost.post_cuerpo || null,
      post_imagen_url: formPost.post_imagen_url,
    }
  }

  /**
   * La simulación con lo que hay escrito ahora, sin guardar.
   *
   * El texto lo arma el servidor con las mismas piezas que publica: así lo que se ve
   * aquí es lo que va a salir, no una reconstrucción parecida hecha en la pantalla.
   * Con convocatoria ya abierta, la vista previa usa sus datos; sin ella, usa un
   * marcador de fecha porque todavía no se pidió una de verdad.
   */
  async function verSimulacionDelFormulario() {
    if (!form.cargo_id) return toast.error('Elige primero el cargo: de él sale el título del post')
    try {
      const publicacion = payloadDePublicacionActual()
      if (publicacion) {
        if (!formPost.fecha_limite) return toast.error('Falta la fecha límite: sale en el post')
        setPrevia(await vacantesService.vistaPreviaDeActivacion(enEdicion!.id, publicacion))
      } else {
        setPrevia(await vacantesService.vistaPreviaSinGuardar(payloadDelFormulario()))
      }
    } catch (err) {
      toast.error(errorMessage(err))
    }
  }

  async function guardar(e: React.FormEvent) {
    e.preventDefault()
    if (!form.departamento_id) return toast.error('Elige el departamento')
    if (!form.cargo_id) return toast.error('Elige el cargo de la vacante')
    if (!form.visible_publica && !form.visible_interna) {
      return toast.error('La vacante tiene que ser visible en algún lado: pública, interna, o las dos')
    }
    if (enEdicion && enEdicion.estado !== 'borrador' && enEdicion.convocatoria_actual && !formPost.fecha_limite) {
      return toast.error('Falta la fecha límite de la convocatoria')
    }
    if (
      enEdicion?.convocatoria_actual &&
      cicloDe(enEdicion).estado === 'abierta' &&
      formPost.fecha_limite &&
      new Date(`${formPost.fecha_limite}T23:59:59`) <= new Date()
    ) {
      return toast.error('La fecha límite tiene que ser futura para que la convocatoria siga recibiendo postulaciones.')
    }

    const payload = payloadDelFormulario()

    setGuardando(true)
    try {
      let vacante: Vacante
      if (enEdicion) {
        vacante = await updateVacante(enEdicion.id, payload)
        // Dos llamadas a propósito: las condiciones son de la vacante y el ciclo es
        // de la convocatoria actual.
        const publicacion = payloadDePublicacionActual()
        if (publicacion) await actualizarConvocatoria(cicloDe(enEdicion).id, publicacion)
        toast.success('Vacante actualizada')
      } else {
        vacante = await createVacante(payload)
        toast.success(`Vacante «${vacante.titulo}» creada en borrador: actívala cuando esté lista`)
      }
      cerrarModal()
    } catch (err) {
      toast.error(errorMessage(err))
    } finally {
      setGuardando(false)
    }
  }

  function actualizarFormPost(cambios: Partial<FormularioDePublicacion>) {
    setFormPost((f) => ({ ...f, ...cambios }))
  }

  async function subirImagenDeLaPublicacion(archivo: File) {
    setSubiendoImagenPost(true)
    try {
      const { url } = await vacantesService.subirImagen(archivo)
      actualizarFormPost({ post_imagen_url: url })
      toast.success('Imagen cargada')
    } catch (err) {
      toast.error(errorMessage(err))
    } finally {
      setSubiendoImagenPost(false)
    }
  }

  // ------------------------------------------------------------------- Activar

  function abrirActivar(vacante: Vacante) {
    setEdicionPost({ vacante, convocatoria: null })
    // "Vacante <cargo>" de entrada: es lo que casi siempre se quiere como titular, y
    // sigue siendo editable — no es un valor fijo, solo el punto de partida.
    const datos = { ...FORM_PUBLICACION_VACIO, asunto: `Vacante ${vacante.titulo}` }
    setFormPost(datos)
    setFormPostInicial(datos)
  }

  function cerrarEdicionPost() {
    setEdicionPost(null)
  }

  /** Inserta el emoji donde esté el cursor, no al final: así sirve para puntuar
   * cualquier parte del texto, no solo para agregar al cierre. */
  function insertarEmoji(emoji: string) {
    const area = textoPostRef.current
    const base = formPost.post_cuerpo
    const inicio = area?.selectionStart ?? base.length
    const fin = area?.selectionEnd ?? base.length
    const nuevo = base.slice(0, inicio) + emoji + base.slice(fin)
    setFormPost((f) => ({ ...f, post_cuerpo: nuevo }))
    // El cursor se queda justo después del emoji insertado, no al final del texto.
    requestAnimationFrame(() => {
      area?.focus()
      area?.setSelectionRange(inicio + emoji.length, inicio + emoji.length)
    })
  }

  async function generarPostConIa() {
    setGenerandoPost(true)
    try {
      const textoBase = formPost.post_cuerpo || formPost.asunto
      const { texto } = await vacantesService.generarPost(textoBase, tonoDelPost)
      setFormPost((f) => ({ ...f, post_cuerpo: texto }))
      toast.success('Texto generado: revísalo antes de guardar')
    } catch (err) {
      toast.error(errorMessage(err))
    } finally {
      setGenerandoPost(false)
    }
  }

  async function subirImagenDePost(archivo: File) {
    setSubiendoImagenPost(true)
    try {
      const { url } = await vacantesService.subirImagen(archivo)
      setFormPost((f) => ({ ...f, post_imagen_url: url }))
      toast.success('Imagen cargada')
    } catch (err) {
      toast.error(errorMessage(err))
    } finally {
      setSubiendoImagenPost(false)
    }
  }

  function payloadDeActivacion() {
    return {
      fecha_limite: new Date(`${formPost.fecha_limite}T23:59:59`).toISOString(),
      estado: 'abierta' as const,
      asunto: formPost.asunto || null,
      post_cuerpo: formPost.post_cuerpo || null,
      post_imagen_url: formPost.post_imagen_url,
    }
  }

  async function verPreviaDePost() {
    if (!edicionPost) return
    if (!formPost.fecha_limite) return toast.error('Falta la fecha límite: sale en el post')
    try {
      setPrevia(await vacantesService.vistaPreviaDeActivacion(edicionPost.vacante.id, payloadDeActivacion()))
    } catch (err) {
      toast.error(errorMessage(err))
    }
  }

  async function guardarPost(e: React.FormEvent) {
    e.preventDefault()
    if (!edicionPost) return
    if (!formPost.fecha_limite) return toast.error('Falta la fecha límite')
    if (new Date(`${formPost.fecha_limite}T23:59:59`) <= new Date()) {
      return toast.error('La fecha límite tiene que ser futura para que la convocatoria reciba postulaciones.')
    }

    setGuardandoPost(true)
    try {
      await activarVacante(edicionPost.vacante.id, payloadDeActivacion())
      toast.success(`Vacante activada: «${edicionPost.vacante.titulo}»`)
      cerrarEdicionPost()
    } catch (err) {
      toast.error(errorMessage(err))
    } finally {
      setGuardandoPost(false)
    }
  }

  // ---------------------------------------------------------------- El resto

  async function verVistaPrevia(vacante: Vacante) {
    try {
      setPrevia(await convocatoriasService.vistaPrevia(cicloDe(vacante).id))
      setWhatsappUrl(null)
    } catch (err) {
      toast.error(errorMessage(err))
    }
  }

  /** Si el post existe de verdad en LinkedIn. Un id simulado no se puede tocar allí. */
  function tienePostEnLinkedIn(vacante: Vacante): boolean {
    return Boolean(vacante.convocatoria_actual?.linkedin_post_id && !vacante.convocatoria_actual.linkedin_post_id.includes('simulado'))
  }

  /** Reescribe el texto del post con lo que dice hoy la vacante. */
  async function actualizarPost(vacante: Vacante) {
    setPublicandoId(vacante.id)
    try {
      const { mensaje } = await convocatoriasService.actualizarPostEnLinkedIn(cicloDe(vacante).id)
      toast.success(mensaje)
    } catch (err) {
      toast.error(errorMessage(err))
    } finally {
      setPublicandoId(null)
    }
  }

  /**
   * Borra el post de LinkedIn.
   *
   * Se pregunta antes: es algo que ya vio gente y que no se deshace. Al borrarlo la
   * vacante vuelve a borrador, porque decir "publicado" de algo que ya no existe
   * sería mentir en la propia pantalla.
   */
  async function quitarDeLinkedIn(vacante: Vacante) {
    const seguro = window.confirm(
      `¿Borrar de LinkedIn el post de «${vacante.titulo}»?\n\n` +
        'Desaparece del muro de quien lo publicó y no se puede deshacer. ' +
        'La vacante vuelve a borrador y podrás volver a publicarla.',
    )
    if (!seguro) return

    setPublicandoId(vacante.id)
    try {
      const { mensaje } = await convocatoriasService.borrarPostEnLinkedIn(cicloDe(vacante).id)
      toast.success(mensaje)
      await fetchVacantes()
    } catch (err) {
      toast.error(errorMessage(err))
    } finally {
      setPublicandoId(null)
    }
  }

  /** Ninguna convocatoria abierta, ni postulantes: nada que perder. Si no se cumple,
   * solo queda archivarla (el servidor lo vuelve a comprobar de todas formas). */
  function puedeEliminarVacante(vacante: Vacante): boolean {
    const tieneAbierta = vacante.convocatorias.some((c) => c.estado === 'abierta')
    const tienePostulantes = postulaciones.some((p) => p.vacante_id === vacante.id)
    return !tieneAbierta && !tienePostulantes
  }

  /** Se desactiva, no se borra: lo normal para una vacante que ya tuvo movimiento. */
  async function archivar(vacante: Vacante) {
    const reactivando = vacante.estado === 'inactiva'
    const seguro = window.confirm(
      reactivando
        ? `¿Reactivar «${vacante.titulo}»?`
        : `¿Archivar «${vacante.titulo}»? Deja de verse como activa, pero no se borra nada: se puede reactivar luego.`,
    )
    if (!seguro) return
    try {
      await toggleActivaVacante(vacante.id)
      toast.success(reactivando ? 'Vacante reactivada' : 'Vacante archivada')
    } catch (err) {
      toast.error(errorMessage(err))
    }
  }

  /** Borra la vacante de verdad. Solo posible sin convocatoria abierta ni
   * postulantes; para lo demás está archivar. */
  async function eliminar(vacante: Vacante) {
    const seguro = window.confirm(
      `¿Eliminar «${vacante.titulo}»? Esto la borra para siempre junto con sus convocatorias, no se puede deshacer.`,
    )
    if (!seguro) return
    try {
      await eliminarVacante(vacante.id)
      toast.success('Vacante eliminada')
    } catch (err) {
      toast.error(errorMessage(err))
    }
  }

  async function publicar(vacante: Vacante) {
    setPublicandoId(vacante.id)
    try {
      const { simulado, mensaje } = await publicarEnLinkedIn(cicloDe(vacante).id)
      if (simulado) toast.warning(mensaje)
      else toast.success(mensaje)
    } catch (err) {
      toast.error(errorMessage(err))
    } finally {
      setPublicandoId(null)
    }
  }

  /**
   * Lleva la vacante a LinkedIn sin API: copia el texto y abre el compositor.
   *
   * La ventana se abre **antes** de esperar al servidor. Los navegadores solo dejan
   * abrir pestañas como consecuencia directa de un clic; si se abriera después del
   * `await`, el bloqueador de ventanas emergentes la pararía.
   */
  async function compartirEnLinkedIn(vacante: Vacante) {
    const pestana = window.open('', '_blank')
    setPublicandoId(vacante.id)
    try {
      const datos = await convocatoriasService.compartirEnLinkedIn(cicloDe(vacante).id)
      // El portapapeles también quiere el gesto del usuario cerca; va antes de nada
      // más por si falla, para poder avisar.
      let copiado = true
      try {
        await navigator.clipboard.writeText(datos.texto)
      } catch {
        copiado = false
      }

      if (pestana) pestana.location.href = datos.url_del_compositor
      else window.open(datos.url_del_compositor, '_blank')

      setCompartido(datos)
      await fetchVacantes()
      if (copiado) toast.success('Texto copiado. Pégalo en LinkedIn y publica.')
      else toast.warning('No se pudo copiar solo: cópialo desde la ventana que se abrió.')
    } catch (err) {
      pestana?.close()
      toast.error(errorMessage(err))
    } finally {
      setPublicandoId(null)
    }
  }

  async function enviar(vacante: Vacante) {
    setPublicandoId(vacante.id)
    try {
      toast.success(await enviarInterno(cicloDe(vacante).id))
    } catch (err) {
      toast.error(errorMessage(err))
    } finally {
      setPublicandoId(null)
    }
  }

  function copiarEnlace(vacante: Vacante) {
    const url = cicloDe(vacante).url_publica ?? `${window.location.origin}/vacantes/${cicloDe(vacante).slug}`
    navigator.clipboard?.writeText(url)
    toast.success('Enlace copiado')
  }

  /**
   * Antes de abrir WhatsApp, se enseña la misma vista previa —con la imagen y el
   * mismo enlace que lleva el mensaje— para que quede claro que sí va: WhatsApp no
   * deja adjuntar una foto por este camino, pero arma su propia tarjeta con ella.
   */
  async function compartirWhatsApp(id: string) {
    try {
      const { whatsapp_url, previa: datosPrevia } = await shareWhatsApp(id)
      setPrevia(datosPrevia)
      setWhatsappUrl(whatsapp_url)
    } catch (err) {
      toast.error(errorMessage(err))
    }
  }

  if (loading) {
    return (
      <div className="flex h-64 items-center justify-center text-slate-400">
        <Loader2 className="animate-spin" />
      </div>
    )
  }

  return (
    <div className="space-y-6">
      <div className="flex items-start justify-between gap-4">
        <div>
          <h1 className="text-xl font-semibold text-slate-900">Vacantes</h1>
          <p className="text-sm text-slate-500">
            Un cargo puesto en circulación. Pulsa una tarjeta para editarla.
          </p>
        </div>
        <button
          onClick={abrirNueva}
          className="flex items-center gap-1.5 rounded-lg bg-brand-600 px-4 py-2 text-sm font-medium text-white hover:bg-brand-700"
        >
          <Plus size={16} />
          Nueva Vacante
        </button>
      </div>

      {vacantes.length === 0 && (
        <Card className="p-10">
          <p className="text-center text-sm text-slate-500">
            Todavía no hay vacantes. Crea una desde un cargo existente.
          </p>
        </Card>
      )}

      <div className="grid items-stretch gap-5 md:grid-cols-2">
        {vacantes.map((vacante) => {
          const postulantes = postulaciones.filter((p) => p.vacante_id === vacante.id).length
          // Una vacante sin convocatoria se trata igual que si estuviera en borrador:
          // puede pasar que su única ronda se haya borrado (vuelve a `estado:
          // "borrador"` en el servidor, pero por si acaso un dato viejo no lo
          // reflejara, `cicloDe` solo se llama cuando de verdad hay algo que leer).
          const esBorrador = vacante.estado === 'borrador' || !vacante.convocatoria_actual
          return (
            <Card
              key={vacante.id}
              className="flex h-full flex-col overflow-hidden transition-shadow hover:border-brand-300 hover:shadow-md"
            >
              <div
                role="button"
                tabIndex={0}
                onClick={() => abrirEdicion(vacante)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault()
                    abrirEdicion(vacante)
                  }
                }}
                className="flex-1 cursor-pointer space-y-4 p-5 focus:outline-none focus:ring-2 focus:ring-inset focus:ring-brand-400"
                title="Abrir para ver o modificar esta vacante"
              >
                <div className="flex items-start justify-between gap-3">
                  <h3 className="text-base font-semibold leading-snug text-slate-900">
                    {vacante.titulo}
                  </h3>
                  <div className="flex shrink-0 flex-wrap justify-end gap-1.5">
                    {esBorrador ? (
                      <Badge tone="amber">Borrador</Badge>
                    ) : (
                      <Badge tone={TONO_DE_ESTADO[cicloDe(vacante).estado]}>{cicloDe(vacante).estado}</Badge>
                    )}
                    <Badge tone={vacante.visible_publica ? 'blue' : 'slate'}>{etiquetaDeVisibilidad(vacante)}</Badge>
                  </div>
                </div>

                {/* Las condiciones, como etiquetas: en una fila de texto suelto se leían
                    como una frase rota cuando faltaba alguna. */}
                <div className="flex flex-wrap gap-1.5">
                  {vacante.remuneracion && (
                    <Dato icono={DollarSign}>{Number(vacante.remuneracion).toFixed(2)}</Dato>
                  )}
                  {vacante.hora_entrada && vacante.hora_salida && (
                    <Dato icono={Clock}>
                      {vacante.hora_entrada.slice(0, 5)} – {vacante.hora_salida.slice(0, 5)}
                    </Dato>
                  )}
                  {vacante.tipo_contrato_nombre && (
                    <Dato icono={FileText}>{vacante.tipo_contrato_nombre}</Dato>
                  )}
                  {!esBorrador && (
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation()
                        navigate(`/convocatorias?vacante=${vacante.id}`)
                      }}
                      title="Ver sus convocatorias"
                      className="inline-flex items-center gap-1.5 rounded-md bg-slate-50 px-2 py-1 text-xs text-slate-600 ring-1 ring-inset ring-slate-200 hover:bg-brand-50 hover:text-brand-700 hover:ring-brand-300"
                    >
                      <Users size={12} className="shrink-0 text-slate-400" />
                      {postulantes} {postulantes === 1 ? 'postulante' : 'postulantes'}
                    </button>
                  )}
                </div>

                {esBorrador ? (
                  <p className="rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-800">
                    Pendiente de activar: todavía no tiene convocatoria ni enlace público.
                  </p>
                ) : (
                  <>
                    {/* Qué ronda es y cuánta gente ha entrado por ella. Si hubo más de una,
                        se dice: es el histórico que pidió el dueño para el control. */}
                    <p className="text-xs text-slate-500">
                      Convocatoria {cicloDe(vacante).numero}
                      {vacante.convocatorias.length > 1 && ` de ${vacante.convocatorias.length}`}
                      {' · '}
                      {cicloDe(vacante).postulantes === 1 ? '1 postulante' : `${cicloDe(vacante).postulantes} postulantes`}
                      {vacante.estado === 'inactiva' && <span className="ml-2 text-red-600">· vacante inactiva</span>}
                    </p>
                    <div className="flex items-center gap-2 border-t border-slate-100 pt-3 text-xs">
                      <span className={`h-1.5 w-1.5 shrink-0 rounded-full ${PUNTO_DEL_POST[cicloDe(vacante).post_estado]}`} />
                      <span className="text-slate-600">{ETIQUETA_DEL_POST[cicloDe(vacante).post_estado]}</span>
                    </div>
                  </>
                )}
              </div>

              <div className="flex flex-wrap gap-2 border-t border-slate-100 bg-slate-50 px-5 py-3">
                {esBorrador ? (
                  <>
                    <button
                      onClick={() => abrirActivar(vacante)}
                      className="flex items-center gap-1.5 rounded-md bg-brand-600 px-3 py-1.5 text-xs font-medium text-white shadow-sm hover:bg-brand-700"
                    >
                      <CheckCircle2 size={13} /> Activar
                    </button>
                    <button
                      onClick={() => eliminar(vacante)}
                      title="Todavía no tiene convocatoria: se puede eliminar sin perder nada"
                      className="flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-red-600 shadow-sm transition-colors hover:border-red-300 hover:bg-red-50"
                    >
                      <Trash2 size={13} /> Eliminar
                    </button>
                  </>
                ) : (
                  <>
                    <button
                      onClick={() => verVistaPrevia(vacante)}
                      className="flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-600 shadow-sm transition-colors hover:border-slate-300 hover:text-slate-900"
                    >
                      <Eye size={13} /> Vista previa
                    </button>
                    <button
                      onClick={() => copiarEnlace(vacante)}
                      className="flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-600 shadow-sm transition-colors hover:border-slate-300 hover:text-slate-900"
                    >
                      <Copy size={13} /> Enlace
                    </button>
                    {vacante.visible_publica && (
                      <button
                        onClick={() =>
                          cuentaLinkedInConectada ? publicar(vacante) : compartirEnLinkedIn(vacante)
                        }
                        disabled={publicandoId === vacante.id || cicloDe(vacante).estado !== 'abierta'}
                        title={
                          cicloDe(vacante).estado !== 'abierta'
                            ? 'Solo se comparte una vacante abierta'
                            : cuentaLinkedInConectada
                              ? 'Publica directo en tu cuenta de LinkedIn, con foto y texto completos'
                              : 'Copia el texto y abre LinkedIn para publicar'
                        }
                        className="flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-[#0a66c2] shadow-sm transition-colors hover:border-[#0a66c2] hover:bg-[#0a66c2]/5 disabled:cursor-not-allowed disabled:text-slate-400 disabled:opacity-50 disabled:hover:border-slate-200 disabled:hover:bg-white"
                      >
                        {publicandoId === vacante.id ? (
                          <Loader2 size={13} className="animate-spin" />
                        ) : (
                          <Linkedin size={13} />
                        )}
                        LinkedIn
                      </button>
                    )}
                    {tienePostEnLinkedIn(vacante) && (
                      <>
                        <button
                          onClick={() => actualizarPost(vacante)}
                          disabled={publicandoId === vacante.id}
                          title="Reescribe el texto del post con los datos de hoy. El enlace y la imagen no se pueden cambiar."
                          className="flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-600 shadow-sm transition-colors hover:border-slate-300 hover:text-slate-900 disabled:opacity-50"
                        >
                          <RefreshCw size={13} /> Actualizar post
                        </button>
                        <button
                          onClick={() => quitarDeLinkedIn(vacante)}
                          disabled={publicandoId === vacante.id}
                          title="Borra el post de LinkedIn y devuelve la vacante a borrador"
                          className="flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-red-600 shadow-sm transition-colors hover:border-red-300 hover:bg-red-50 disabled:opacity-50"
                        >
                          <Trash2 size={13} /> Quitar de LinkedIn
                        </button>
                      </>
                    )}
                    {vacante.visible_interna && (
                      <button
                        onClick={() => enviar(vacante)}
                        disabled={publicandoId === vacante.id}
                        className="flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-600 shadow-sm transition-colors hover:border-slate-300 hover:text-slate-900 disabled:opacity-50"
                      >
                        <Mail size={13} /> Enviar interno
                      </button>
                    )}
                    <button
                      onClick={() => compartirWhatsApp(cicloDe(vacante).id)}
                      className="flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-600 shadow-sm transition-colors hover:border-slate-300 hover:text-slate-900"
                    >
                      <MessageCircle size={13} /> WhatsApp
                    </button>
                    {cicloDe(vacante).estado !== 'cerrada' && (
                      <button
                        onClick={() => cambiarEstadoConvocatoria(cicloDe(vacante).id, 'cerrada').catch((e) => toast.error(errorMessage(e)))}
                        className="flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-red-600 shadow-sm transition-colors hover:border-red-300 hover:bg-red-50"
                      >
                        Cerrar
                      </button>
                    )}
                    <button
                      onClick={() => archivar(vacante)}
                      title={vacante.estado === 'inactiva' ? 'Vuelve a verse como activa' : 'Deja de verse como activa, sin borrar nada'}
                      className="flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-600 shadow-sm transition-colors hover:border-slate-300 hover:text-slate-900"
                    >
                      {vacante.estado === 'inactiva' ? <ArchiveRestore size={13} /> : <Archive size={13} />}
                      {vacante.estado === 'inactiva' ? 'Reactivar' : 'Archivar'}
                    </button>
                    {puedeEliminarVacante(vacante) && (
                      <button
                        onClick={() => eliminar(vacante)}
                        title="Sin convocatoria abierta ni postulantes: se puede eliminar"
                        className="flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-red-600 shadow-sm transition-colors hover:border-red-300 hover:bg-red-50"
                      >
                        <Trash2 size={13} /> Eliminar
                      </button>
                    )}
                  </>
                )}
              </div>
            </Card>
          )
        })}
      </div>

      {/* ------------------------------------------------------------ Formulario */}
      <Modal
        open={modalAbierto}
        onClose={cerrarModal}
        title={enEdicion ? `Editar: ${enEdicion.titulo}` : 'Nueva Vacante'}
        wide
        confirmarCierre={
          (huboCambios(form, formInicial) || huboCambios(formPost, formPostInicial)) &&
          'Se perderá lo que hayas escrito en el formulario.'
        }
      >
        <form onSubmit={guardar} className="space-y-6">
          <button
            type="button"
            onClick={verSimulacionDelFormulario}
            className="flex w-full items-center justify-center gap-2 rounded-lg border border-brand-200 bg-brand-50 py-2.5 text-sm font-medium text-brand-700 transition-colors hover:border-brand-300 hover:bg-brand-100"
          >
            <Eye size={15} /> Ver cómo quedará el post
          </button>

          <Seccion numero={1} titulo="Departamento y cargo">
            <div>
              <label className="mb-1 block text-sm font-medium text-slate-700">Departamento *</label>
              <select
                required
                value={form.departamento_id}
                onChange={(e) => actualizar({ departamento_id: Number(e.target.value), cargo_id: 0 })}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-brand-500 focus:outline-none focus:ring-1 focus:ring-brand-500"
              >
                <option value={0}>Selecciona...</option>
                {departamentosActivos.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.nombre}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="mb-1 block text-sm font-medium text-slate-700">Cargo *</label>
              <select
                required
                disabled={!form.departamento_id}
                value={form.cargo_id}
                onChange={(e) => actualizar({ cargo_id: Number(e.target.value) })}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-brand-500 focus:outline-none focus:ring-1 focus:ring-brand-500 disabled:bg-slate-50 disabled:text-slate-400"
              >
                <option value={0}>{form.departamento_id ? 'Selecciona...' : 'Elige primero un departamento'}</option>
                {cargosDelDepartamento.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.nombre}
                  </option>
                ))}
              </select>
              <p className="mt-1 text-xs text-slate-500">
                El título de la vacante es el nombre del cargo. Solo aparecen los cargos activos.
              </p>
            </div>

            <div>
              <label className="mb-1 block text-sm font-medium text-slate-700">Plazas a cubrir</label>
              <input
                type="number"
                min={1}
                step={1}
                value={form.plazas}
                onChange={(e) => actualizar({ plazas: e.target.value })}
                placeholder="Sin límite"
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-brand-500 focus:outline-none focus:ring-1 focus:ring-brand-500"
              />
              <p className="mt-1 text-xs text-slate-500">
                Información interna, no se publica. Al llegar a este número de candidatos contratados, el
                pipeline no deja marcar a nadie más — abre una nueva convocatoria si necesitas seguir buscando.
              </p>
            </div>
          </Seccion>

          <Seccion numero={2} titulo="Preguntas filtro">
            {form.cargo_id ? (
              <SelectorPreguntasFiltro cargoId={form.cargo_id} />
            ) : (
              <p className="rounded-lg border border-dashed border-slate-200 px-3 py-4 text-center text-xs text-slate-400">
                Elige primero el departamento y el cargo: las preguntas se atan a él.
              </p>
            )}
          </Seccion>

          <Seccion numero={3} titulo="Información general">
            <p className="text-xs text-slate-500">
              El ojo decide si ese dato sale en la publicación (portal público, post). El equipo interno
              siempre lo ve completo.
            </p>

            <CampoVisible
              etiqueta="Remuneración"
              visible={form.campos_visibles.remuneracion}
              onToggle={() => alternarCampoVisible('remuneracion')}
            >
              <div className="relative">
                <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-sm text-slate-500">
                  $
                </span>
                <input
                  type="number"
                  step="0.01"
                  min="0"
                  value={form.remuneracion}
                  onChange={(e) => actualizar({ remuneracion: e.target.value })}
                  onBlur={(e) =>
                    actualizar({ remuneracion: e.target.value ? Number(e.target.value).toFixed(2) : '' })
                  }
                  placeholder="0.00"
                  className="w-full rounded-lg border border-slate-300 py-2 pl-7 pr-3 text-sm focus:border-brand-500 focus:outline-none focus:ring-1 focus:ring-brand-500"
                />
              </div>
            </CampoVisible>

            <CampoVisible
              etiqueta="Jornada"
              visible={form.campos_visibles.jornada}
              onToggle={() => alternarCampoVisible('jornada')}
            >
              <SelectorDeHorario
                jornadas={jornadas}
                jornadaHoras={form.jornada_horas}
                horaEntrada={form.hora_entrada}
                horaSalida={form.hora_salida}
                onChange={(c) =>
                  actualizar({
                    ...(c.jornadaHoras !== undefined && { jornada_horas: c.jornadaHoras }),
                    ...(c.horaEntrada !== undefined && { hora_entrada: c.horaEntrada }),
                    ...(c.horaSalida !== undefined && { hora_salida: c.horaSalida }),
                  })
                }
                puedeConfigurar={esAdmin}
                onJornadasActualizadas={() => configuracionService.jornadas().then(setJornadas)}
              />
            </CampoVisible>

            <CampoVisible
              etiqueta="Tipo de contrato"
              visible={form.campos_visibles.tipo_contrato}
              onToggle={() => alternarCampoVisible('tipo_contrato')}
            >
              <div className="mb-1 flex items-center justify-end">
                <button
                  type="button"
                  onClick={() => setGestionandoContratos(true)}
                  title="Administrar tipos de contrato"
                  className="rounded-md p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-600"
                >
                  <Settings2 size={15} />
                </button>
              </div>
              <select
                value={form.tipo_contrato_id ?? ''}
                onChange={(e) =>
                  actualizar({ tipo_contrato_id: e.target.value ? Number(e.target.value) : null })
                }
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-brand-500 focus:outline-none focus:ring-1 focus:ring-brand-500"
              >
                <option value="">Selecciona...</option>
                {tiposContrato
                  .filter((t) => t.activo)
                  .map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.nombre}
                    </option>
                  ))}
              </select>
            </CampoVisible>

            <div className="space-y-2 rounded-lg border border-slate-100 p-3">
              <div>
                <span className="text-sm font-medium text-slate-700">Campos adicionales</span>
                <p className="text-xs text-slate-500">
                  Cada campo tiene su propio ojo: a diferencia de lo de arriba, estos se inventan uno
                  por uno, así que se validan uno por uno.
                </p>
              </div>
              <CamposPersonalizados
                campos={form.campos_personalizados}
                onChange={(campos_personalizados) => actualizar({ campos_personalizados })}
              />
            </div>
          </Seccion>

          <Seccion numero={4} titulo="Alcance">
            <div>
              <label className="mb-1 block text-sm font-medium text-slate-700">Dónde puede verse</label>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => actualizar({ visible_publica: !form.visible_publica })}
                  className={`rounded-lg border px-3 py-2 text-sm font-medium ${
                    form.visible_publica
                      ? 'border-brand-500 bg-brand-50 text-brand-700'
                      : 'border-slate-300 text-slate-600 hover:bg-slate-50'
                  }`}
                >
                  Pública
                </button>
                <button
                  type="button"
                  onClick={() => actualizar({ visible_interna: !form.visible_interna })}
                  className={`rounded-lg border px-3 py-2 text-sm font-medium ${
                    form.visible_interna
                      ? 'border-brand-500 bg-brand-50 text-brand-700'
                      : 'border-slate-300 text-slate-600 hover:bg-slate-50'
                  }`}
                >
                  Interna
                </button>
              </div>
              <p className="mt-1 text-xs text-slate-500">
                Pública sale en el portal y se puede compartir. Interna solo se envía por correo
                corporativo. Marca las dos para ambas cosas a la vez.
              </p>
            </div>

            {/* Solo aparece con "Interna" marcada: es la que ofrece el paso 4 de
                videorespuesta, y aquí se escriben sus preguntas (como mucho dos: una
                sola grabación responde a todas). */}
            {form.visible_interna && (
              <div className="rounded-lg border border-brand-100 bg-brand-50/30 p-3">
                <label className="mb-1 flex items-center gap-1.5 text-sm font-medium text-slate-700">
                  <Video size={14} className="text-brand-500" />
                  Preguntas del video (paso 4, solo postulante interno)
                </label>
                <p className="mb-2 text-xs text-slate-500">
                  Lo que responde en una sola grabación de hasta 60 segundos. Si no escribes
                  ninguna, ese paso no se le muestra.
                </p>
                <div className="space-y-2">
                  {form.preguntas_video.map((pregunta, i) => (
                    <div key={i} className="flex items-center gap-2">
                      <input
                        value={pregunta}
                        onChange={(e) =>
                          actualizar({
                            preguntas_video: form.preguntas_video.map((p, idx) => (idx === i ? e.target.value : p)),
                          })
                        }
                        placeholder={`Pregunta o título ${i + 1}`}
                        className="min-w-0 flex-1 rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-brand-500 focus:outline-none focus:ring-1 focus:ring-brand-500"
                      />
                      <button
                        type="button"
                        onClick={() =>
                          actualizar({ preguntas_video: form.preguntas_video.filter((_, idx) => idx !== i) })
                        }
                        title="Quitar"
                        className="shrink-0 rounded p-1.5 text-slate-300 hover:bg-red-50 hover:text-red-600"
                      >
                        <Trash2 size={14} />
                      </button>
                    </div>
                  ))}
                </div>
                {form.preguntas_video.length < 2 && (
                  <button
                    type="button"
                    onClick={() => actualizar({ preguntas_video: [...form.preguntas_video, ''] })}
                    className="mt-2 flex items-center gap-1.5 text-sm font-medium text-brand-600 hover:text-brand-700"
                  >
                    <Plus size={14} /> Añadir pregunta
                  </button>
                )}
              </div>
            )}
          </Seccion>

          {/* Solo con convocatoria: antes de activar no hay post que editar. Va en el
              mismo modal que las condiciones para no partir la edición en dos. */}
          {enEdicion && enEdicion.estado !== 'borrador' && enEdicion.convocatoria_actual && (
            <Seccion numero={5} titulo="Publicación">
              <div>
                <label className="mb-1 block text-sm font-medium text-slate-700">Fecha límite *</label>
                <input
                  type="date"
                  required
                  value={formPost.fecha_limite}
                  onChange={(e) => actualizarFormPost({ fecha_limite: e.target.value })}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-brand-500 focus:outline-none focus:ring-1 focus:ring-brand-500"
                />
              </div>

              <div>
                <label className="mb-1 block text-sm font-medium text-slate-700">Asunto del post</label>
                <input
                  value={formPost.asunto}
                  onChange={(e) => actualizarFormPost({ asunto: e.target.value })}
                  placeholder="El titular con el que se verá la publicación"
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-brand-500 focus:outline-none focus:ring-1 focus:ring-brand-500"
                />
              </div>

              <div>
                <label className="mb-1 block text-sm font-medium text-slate-700">Texto del post</label>
                <textarea
                  ref={textoPostRef}
                  rows={3}
                  value={formPost.post_cuerpo}
                  onChange={(e) => actualizarFormPost({ post_cuerpo: e.target.value })}
                  placeholder="Si lo dejas vacío se usa la misión del cargo."
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-brand-500 focus:outline-none focus:ring-1 focus:ring-brand-500"
                />
                <BarraDeHerramientasDelPost
                  tono={tonoDelPost}
                  onTonoChange={setTonoDelPost}
                  onEmoji={insertarEmoji}
                  onGenerar={generarPostConIa}
                  generando={generandoPost}
                />
              </div>

              <div className="rounded-lg bg-slate-50 p-3">
                <p className="text-xs font-medium text-slate-600">Enlace para postular</p>
                <div className="mt-1 flex items-center gap-2">
                  <code className="flex-1 truncate text-xs text-slate-500">
                    {cicloDe(enEdicion).url_publica ?? `${window.location.origin}/vacantes/${cicloDe(enEdicion).slug}`}
                  </code>
                  <button
                    type="button"
                    onClick={() => copiarEnlace(enEdicion)}
                    className="rounded-md p-1 text-slate-400 hover:bg-slate-200 hover:text-slate-600"
                  >
                    <Copy size={14} />
                  </button>
                </div>
                <p className="mt-1 text-xs text-slate-400">Lo genera la aplicación y no cambia al editar.</p>
              </div>

              <div>
                <label className="mb-1 block text-sm font-medium text-slate-700">Imagen del post</label>
                {formPost.post_imagen_url ? (
                  <div className="overflow-hidden rounded-lg border border-slate-200">
                    <img
                      src={formPost.post_imagen_url}
                      alt="Imagen del post"
                      className="max-h-56 w-full bg-slate-50 object-contain"
                    />
                    <div className="flex items-center justify-between gap-3 border-t border-slate-100 px-3 py-2">
                      <span className="truncate text-xs text-slate-500">
                        Así se verá en la tarjeta del post
                      </span>
                      <div className="flex shrink-0 gap-3">
                        <label className="cursor-pointer text-xs font-medium text-brand-600 hover:underline">
                          Cambiar
                          <input
                            type="file"
                            accept="image/jpeg,image/png,image/gif,image/webp"
                            className="hidden"
                            onChange={(e) => {
                              const archivo = e.target.files?.[0]
                              if (archivo) subirImagenDeLaPublicacion(archivo)
                              e.target.value = ''
                            }}
                          />
                        </label>
                        <button
                          type="button"
                          onClick={() => actualizarFormPost({ post_imagen_url: null })}
                          className="flex items-center gap-1 text-xs text-red-600 hover:underline"
                        >
                          <Trash2 size={13} /> Quitar
                        </button>
                      </div>
                    </div>
                    {formPost.post_imagen_url.toLowerCase().endsWith('.webp') && (
                      <p className="border-t border-amber-100 bg-amber-50 px-3 py-2 text-xs text-amber-800">
                        Es WebP: se guarda bien, pero la red social no acepta ese formato y el post
                        saldría sin imagen. Súbela en JPG o PNG.
                      </p>
                    )}
                  </div>
                ) : (
                  <label className="flex cursor-pointer items-center justify-center gap-2 rounded-lg border border-dashed border-slate-300 py-4 text-sm text-slate-500 hover:border-brand-400 hover:text-brand-600">
                    {subiendoImagenPost ? <Loader2 size={16} className="animate-spin" /> : <ImageIcon size={16} />}
                    {subiendoImagenPost ? 'Subiendo...' : 'JPG, PNG o GIF (máx. 5 MB)'}
                    <input
                      type="file"
                      accept="image/jpeg,image/png,image/gif,image/webp"
                      className="hidden"
                      onChange={(e) => {
                        const archivo = e.target.files?.[0]
                        if (archivo) subirImagenDeLaPublicacion(archivo)
                        e.target.value = ''
                      }}
                    />
                  </label>
                )}
              </div>
            </Seccion>
          )}

          <button
            type="submit"
            disabled={guardando}
            className="flex w-full items-center justify-center gap-2 rounded-lg bg-brand-600 py-2.5 text-sm font-medium text-white hover:bg-brand-700 disabled:opacity-60"
          >
            {guardando && <Loader2 size={15} className="animate-spin" />}
            {enEdicion ? 'Guardar cambios' : 'Crear Vacante'}
          </button>
          {!enEdicion && (
            <p className="text-center text-xs text-slate-500">
              Nace en borrador: se activa aparte, una vez revisada.
            </p>
          )}
        </form>
      </Modal>

      <GestionCatalogoModal
        tipo="tipos-contrato"
        titulo="tipos de contrato"
        abierto={gestionandoContratos}
        onClose={() => setGestionandoContratos(false)}
        onItemCreado={(id) => actualizar({ tipo_contrato_id: id })}
      />

      {/* ------------------------------------------------------------- Activar */}
      <Modal
        open={edicionPost !== null}
        onClose={cerrarEdicionPost}
        title={edicionPost ? `Activar: ${edicionPost.vacante.titulo}` : ''}
        wide
        confirmarCierre={huboCambios(formPost, formPostInicial) && 'Se perderá lo que hayas escrito.'}
      >
        {edicionPost && (
          <form onSubmit={guardarPost} className="space-y-4">
            <p className="rounded-lg bg-brand-50 p-3 text-sm text-brand-700">
              Esto aprueba la vacante y abre su primera convocatoria: de aquí sale el primer enlace
              para postular. Antes de esto no había nada que compartir ni publicar. Una vez activa,
              su publicación se edita junto con el resto desde «Editar».
            </p>

            <button
              type="button"
              onClick={verPreviaDePost}
              className="flex w-full items-center justify-center gap-2 rounded-lg border border-brand-200 bg-brand-50 py-2.5 text-sm font-medium text-brand-700 transition-colors hover:border-brand-300 hover:bg-brand-100"
            >
              <Eye size={15} /> Ver cómo quedará el post
            </button>

            <div>
              <label className="mb-1 block text-sm font-medium text-slate-700">Fecha límite *</label>
              <input
                type="date"
                required
                value={formPost.fecha_limite}
                onChange={(e) => setFormPost((f) => ({ ...f, fecha_limite: e.target.value }))}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-brand-500 focus:outline-none focus:ring-1 focus:ring-brand-500"
              />
            </div>

            <div>
              <label className="mb-1 block text-sm font-medium text-slate-700">Asunto del post</label>
              <input
                value={formPost.asunto}
                onChange={(e) => setFormPost((f) => ({ ...f, asunto: e.target.value }))}
                placeholder="El titular con el que se verá la publicación"
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-brand-500 focus:outline-none focus:ring-1 focus:ring-brand-500"
              />
            </div>

            <div>
              <label className="mb-1 block text-sm font-medium text-slate-700">Texto del post</label>
              <textarea
                ref={textoPostRef}
                rows={3}
                value={formPost.post_cuerpo}
                onChange={(e) => setFormPost((f) => ({ ...f, post_cuerpo: e.target.value }))}
                placeholder="Si lo dejas vacío se usa la misión del cargo."
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-brand-500 focus:outline-none focus:ring-1 focus:ring-brand-500"
              />
              <BarraDeHerramientasDelPost
                tono={tonoDelPost}
                onTonoChange={setTonoDelPost}
                onEmoji={insertarEmoji}
                onGenerar={generarPostConIa}
                generando={generandoPost}
              />
            </div>

            <div>
              <label className="mb-1 block text-sm font-medium text-slate-700">Imagen del post</label>
              {formPost.post_imagen_url ? (
                <div className="overflow-hidden rounded-lg border border-slate-200">
                  <img
                    src={formPost.post_imagen_url}
                    alt="Imagen del post"
                    className="max-h-56 w-full bg-slate-50 object-contain"
                  />
                  <div className="flex items-center justify-between gap-3 border-t border-slate-100 px-3 py-2">
                    <span className="truncate text-xs text-slate-500">
                      Así se verá en la tarjeta del post
                    </span>
                    <div className="flex shrink-0 gap-3">
                      <label className="cursor-pointer text-xs font-medium text-brand-600 hover:underline">
                        Cambiar
                        <input
                          type="file"
                          accept="image/jpeg,image/png,image/gif,image/webp"
                          className="hidden"
                          onChange={(e) => {
                            const archivo = e.target.files?.[0]
                            if (archivo) subirImagenDePost(archivo)
                            e.target.value = ''
                          }}
                        />
                      </label>
                      <button
                        type="button"
                        onClick={() => setFormPost((f) => ({ ...f, post_imagen_url: null }))}
                        className="flex items-center gap-1 text-xs text-red-600 hover:underline"
                      >
                        <Trash2 size={13} /> Quitar
                      </button>
                    </div>
                  </div>
                  {formPost.post_imagen_url.toLowerCase().endsWith('.webp') && (
                    <p className="border-t border-amber-100 bg-amber-50 px-3 py-2 text-xs text-amber-800">
                      Es WebP: se guarda bien, pero la red social no acepta ese formato y el post
                      saldría sin imagen. Súbela en JPG o PNG.
                    </p>
                  )}
                </div>
              ) : (
                <label className="flex cursor-pointer items-center justify-center gap-2 rounded-lg border border-dashed border-slate-300 py-4 text-sm text-slate-500 hover:border-brand-400 hover:text-brand-600">
                  {subiendoImagenPost ? <Loader2 size={16} className="animate-spin" /> : <ImageIcon size={16} />}
                  {subiendoImagenPost ? 'Subiendo...' : 'JPG, PNG o GIF (máx. 5 MB)'}
                  <input
                    type="file"
                    accept="image/jpeg,image/png,image/gif,image/webp"
                    className="hidden"
                    onChange={(e) => {
                      const archivo = e.target.files?.[0]
                      if (archivo) subirImagenDePost(archivo)
                      e.target.value = ''
                    }}
                  />
                </label>
              )}
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={cerrarEdicionPost}
                className="rounded-lg border border-slate-300 px-4 py-2 text-sm font-medium text-slate-600 hover:bg-slate-50"
              >
                Cancelar
              </button>
              <button
                type="submit"
                disabled={guardandoPost}
                className="flex items-center gap-2 rounded-lg bg-brand-600 px-4 py-2 text-sm font-medium text-white hover:bg-brand-700 disabled:opacity-50"
              >
                {guardandoPost && <Loader2 size={15} className="animate-spin" />}
                Activar vacante
              </button>
            </div>
          </form>
        )}
      </Modal>

      {/* ----------------------------------------------------------- Vista previa */}
      <Modal
        open={previa !== null}
        onClose={() => {
          setPrevia(null)
          setWhatsappUrl(null)
        }}
        title="Así se verá el post"
        wide
      >
        {previa && (
          <div className="space-y-4">
            <SimulacionDeRedSocial previa={previa} />
            <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-slate-500">
              <span>{previa.caracteres} caracteres</span>
              <span>
                Visibilidad:{' '}
                {previa.visible_publica && previa.visible_interna
                  ? 'pública + interna'
                  : previa.visible_publica
                    ? 'pública'
                    : 'interna'}
              </span>
              {previa.destinatarios_internos.length > 0 && (
                <span>{previa.destinatarios_internos.length} correo(s) interno(s)</span>
              )}
            </div>

            {whatsappUrl ? (
              <>
                {previa.imagen_url && (
                  <p className="rounded-lg bg-emerald-50 p-3 text-xs text-emerald-800">
                    Lleva la imagen: WhatsApp arma la tarjeta del enlace con ella al mandar el
                    mensaje. No se adjunta aparte como foto porque eso no se puede hacer por este
                    camino.
                  </p>
                )}
                <button
                  type="button"
                  onClick={() => {
                    window.open(whatsappUrl, '_blank')
                    setPrevia(null)
                    setWhatsappUrl(null)
                  }}
                  className="flex w-full items-center justify-center gap-2 rounded-lg bg-[#25d366] py-2.5 text-sm font-medium text-white hover:bg-[#1fb855]"
                >
                  <MessageCircle size={15} /> Abrir WhatsApp con este mensaje
                </button>
              </>
            ) : (
              <button
                type="button"
                onClick={() => {
                  navigator.clipboard?.writeText(previa.cuerpo)
                  toast.success('Texto del post copiado')
                }}
                className="flex w-full items-center justify-center gap-2 rounded-lg border border-slate-300 py-2.5 text-sm font-medium text-slate-600 hover:bg-slate-50"
              >
                <Send size={15} /> Copiar el texto para compartirlo
              </button>
            )}
          </div>
        )}
      </Modal>

      {/* ------------------------------------------------ Enviado a LinkedIn */}
      <Modal
        open={compartido !== null}
        onClose={() => setCompartido(null)}
        title="Termina de publicar en LinkedIn"
        wide
      >
        {compartido && (
          <div className="space-y-4">
            <p className="rounded-lg bg-[#0a66c2]/5 p-3 text-sm text-slate-700">
              Se abrió LinkedIn en otra pestaña con la tarjeta de la vacante.{' '}
              <strong>Pega el texto</strong> (ya está en tu portapapeles) y pulsa publicar.
            </p>

            <div>
              <div className="mb-1 flex items-center justify-between">
                <span className="text-sm font-medium text-slate-700">El texto</span>
                <button
                  type="button"
                  onClick={() => {
                    navigator.clipboard?.writeText(compartido.texto)
                    toast.success('Copiado otra vez')
                  }}
                  className="flex items-center gap-1 text-xs font-medium text-brand-600 hover:underline"
                >
                  <Copy size={12} /> Copiar
                </button>
              </div>
              <pre className="max-h-64 overflow-y-auto whitespace-pre-wrap rounded-lg border border-slate-200 bg-slate-50 p-3 font-sans text-sm text-slate-700">
                {compartido.texto}
              </pre>
            </div>

            <p className="text-xs text-slate-500">{compartido.aviso}</p>

            {/* Honestidad en la pantalla: el sistema entregó el contenido, pero quién
                pulsa Publicar es la persona y eso no se puede comprobar desde aquí. */}
            <p className="rounded-lg bg-amber-50 p-3 text-xs text-amber-800">
              La vacante queda marcada como <strong>«Enviado a LinkedIn»</strong>, no como
              publicada: desde aquí no se puede saber si llegaste a pulsar Publicar.
            </p>

            <button
              type="button"
              onClick={() => window.open(compartido.url_del_compositor, '_blank')}
              className="flex w-full items-center justify-center gap-2 rounded-lg bg-[#0a66c2] py-2.5 text-sm font-medium text-white hover:bg-[#004182]"
            >
              <Linkedin size={15} /> Volver a abrir LinkedIn
            </button>
          </div>
        )}
      </Modal>

    </div>
  )
}
