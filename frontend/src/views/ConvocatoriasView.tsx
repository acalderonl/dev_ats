import { useEffect, useMemo, useRef, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import {
  AlertCircle,
  Building2,
  Calendar,
  CalendarRange,
  CheckCircle2,
  Copy,
  Eye,
  Image as ImageIcon,
  Linkedin,
  Loader2,
  Lock,
  Mail,
  MessageCircle,
  MoreHorizontal,
  Pencil,
  RefreshCw,
  Send,
  Sparkles,
  Trash2,
  Unlock,
  Upload,
  Users,
  X,
} from 'lucide-react'
import { toast } from 'sonner'
import { Card } from '@/components/common/Card'
import { Badge } from '@/components/common/Badge'
import { Modal } from '@/components/common/Modal'
import { SimulacionDeRedSocial } from '@/components/common/SimulacionDeRedSocial'
import { useDataStore } from '@/store/dataStore'
import { departamentosService } from '@/services/departamentosService'
import { importacionesService } from '@/services/importacionesService'
import { configuracionService, convocatoriasService, vacantesService } from '@/services/vacantesService'
import { ApiError } from '@/lib/apiClient'
import type {
  Convocatoria,
  Departamento,
  EstadoVacante,
  ImportacionMasiva,
  Vacante,
  VistaPreviaDelPost,
} from '@/types'

function errorMessage(err: unknown): string {
  return err instanceof ApiError ? err.message : 'Ocurrió un error inesperado'
}

const TONO_DE_ESTADO: Record<EstadoVacante, 'slate' | 'green' | 'red'> = {
  borrador: 'slate',
  abierta: 'green',
  cerrada: 'red',
}

/**
 * El manejo de las convocatorias, aparte de la tarjeta de la vacante: departamento,
 * vacante y su historial, ordenados en su propia pantalla. De aquí sale la convocatoria
 * nueva —se eligió sacarlo de Vacantes porque era mucho para una tarjeta—.
 */
export function ConvocatoriasView() {
  const {
    vacantes,
    cargos,
    fetchVacantes,
    fetchCargos,
    abrirConvocatoria,
    actualizarConvocatoria,
    cambiarEstadoConvocatoria,
    eliminarConvocatoria,
    enviarInterno,
    shareWhatsApp,
    publicarEnLinkedIn,
  } = useDataStore()
  const [searchParams, setSearchParams] = useSearchParams()
  const [departamentos, setDepartamentos] = useState<Departamento[]>([])
  const [loading, setLoading] = useState(true)
  /** Igual que en Vacantes: con la cuenta conectada, publicar es directo (foto y
   * texto completos); si no, el camino manual de copiar y pegar. */
  const [cuentaLinkedInConectada, setCuentaLinkedInConectada] = useState(false)

  const [filtroDepartamentoId, setFiltroDepartamentoId] = useState(0)
  const [filtroCargoId, setFiltroCargoId] = useState(0)
  const [vacanteId, setVacanteId] = useState('')

  const [filtroDesde, setFiltroDesde] = useState('')
  const [filtroHasta, setFiltroHasta] = useState('')

  const [convocando, setConvocando] = useState(false)
  // La vacante para la que se abre la ronda nueva: puede venir del encabezado (una sola
  // vacante elegida en la cascada) o del botón de una fila concreta del histórico, sin
  // tener que primero acotar los filtros hasta dejar una sola vacante.
  const [vacanteParaConvocar, setVacanteParaConvocar] = useState<Vacante | null>(null)
  const [nuevaFechaLimite, setNuevaFechaLimite] = useState('')
  const [abriendoConvocatoria, setAbriendoConvocatoria] = useState(false)

  const [importando, setImportando] = useState(false)
  const [archivosElegidos, setArchivosElegidos] = useState<File[]>([])
  const [subiendoLote, setSubiendoLote] = useState(false)
  const [importacion, setImportacion] = useState<ImportacionMasiva | null>(null)
  const intervaloRef = useRef<number | null>(null)

  // Republicar una convocatoria ya creada, encontrada por departamento/cargo, sin tener
  // que ir a Vacantes a buscarla de nuevo.
  const [previa, setPrevia] = useState<VistaPreviaDelPost | null>(null)
  const [whatsappUrl, setWhatsappUrl] = useState<string | null>(null)
  const [publicandoId, setPublicandoId] = useState<string | null>(null)
  // El id de la convocatoria cuyo menú "Más acciones" está abierto; solo una a la vez.
  const [menuAbiertoId, setMenuAbiertoId] = useState<string | null>(null)

  const [editando, setEditando] = useState<{ vacante: Vacante; convocatoria: Convocatoria } | null>(null)
  const [formEdicion, setFormEdicion] = useState({
    fecha_limite: '',
    asunto: '',
    post_cuerpo: '',
    post_imagen_url: null as string | null,
  })
  const [guardandoEdicion, setGuardandoEdicion] = useState(false)
  const [cambiandoEstado, setCambiandoEstado] = useState(false)
  const [subiendoImagenEdicion, setSubiendoImagenEdicion] = useState(false)
  const [tonoDelPost, setTonoDelPost] = useState('serio')
  const [generandoPost, setGenerandoPost] = useState(false)

  useEffect(() => {
    Promise.all([fetchVacantes(), fetchCargos(), departamentosService.list().then(setDepartamentos)])
      .catch((err) => toast.error(errorMessage(err)))
      .finally(() => setLoading(false))
    configuracionService
      .estadoLinkedIn()
      .then((estado) => setCuentaLinkedInConectada(estado.cuenta_conectada))
      .catch(() => {})
  }, [fetchVacantes, fetchCargos])

  // Si se llega con ?vacante=, se preselecciona sin rehacer la cascada: es lo que pasa
  // al venir del contador de postulantes de una tarjeta en Vacantes.
  useEffect(() => {
    const deLaUrl = searchParams.get('vacante')
    if (deLaUrl) setVacanteId(deLaUrl)
  }, [searchParams])

  // Sin convocatoria todavía: una vacante en borrador no tiene nada que mostrar aquí.
  const vacantesConHistorial = useMemo(() => vacantes.filter((v) => v.estado !== 'borrador'), [vacantes])

  const cargosDelDepartamento = useMemo(
    () => cargos.filter((c) => !filtroDepartamentoId || c.departamento_id === filtroDepartamentoId),
    [cargos, filtroDepartamentoId]
  )

  const vacantesDelCargo = useMemo(
    () =>
      vacantesConHistorial.filter((v) => {
        if (filtroCargoId) return v.cargo_id === filtroCargoId
        if (filtroDepartamentoId) {
          return cargos.find((c) => c.id === v.cargo_id)?.departamento_id === filtroDepartamentoId
        }
        return true
      }),
    [vacantesConHistorial, cargos, filtroCargoId, filtroDepartamentoId]
  )

  const vacanteSeleccionada = useMemo(
    () => vacantesConHistorial.find((v) => v.id === vacanteId) ?? null,
    [vacantesConHistorial, vacanteId]
  )

  // Una fila por convocatoria. Si ya se eligió una vacante concreta no hace falta
  // agrupar por departamento: solo hay uno. Ordenadas de la más reciente a la más vieja.
  const historico = useMemo(() => {
    const base = vacanteSeleccionada ? [vacanteSeleccionada] : vacantesDelCargo
    return base
      .flatMap((v) => {
        const departamento = cargos.find((c) => c.id === v.cargo_id)?.departamento ?? 'Sin asignar'
        return v.convocatorias.map((c) => ({ vacante: v, convocatoria: c, departamento }))
      })
      .filter((fila) => {
        const fecha = fila.convocatoria.fecha_limite.slice(0, 10)
        if (filtroDesde && fecha < filtroDesde) return false
        if (filtroHasta && fecha > filtroHasta) return false
        return true
      })
      .sort((a, b) => b.convocatoria.fecha_limite.localeCompare(a.convocatoria.fecha_limite))
  }, [vacanteSeleccionada, vacantesDelCargo, cargos, filtroDesde, filtroHasta])

  const gruposDelHistorico = useMemo(() => {
    if (vacanteSeleccionada) return [{ departamento: null as string | null, filas: historico }]
    const porDepartamento = new Map<string, typeof historico>()
    for (const fila of historico) {
      const grupo = porDepartamento.get(fila.departamento) ?? []
      grupo.push(fila)
      porDepartamento.set(fila.departamento, grupo)
    }
    return Array.from(porDepartamento.entries())
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([departamento, filas]) => ({ departamento, filas }))
  }, [historico, vacanteSeleccionada])

  const hayFiltros = Boolean(filtroDepartamentoId || filtroCargoId || vacanteId || filtroDesde || filtroHasta)

  function limpiarFiltros() {
    setFiltroDepartamentoId(0)
    setFiltroCargoId(0)
    setVacanteId('')
    setFiltroDesde('')
    setFiltroHasta('')
    setSearchParams({})
  }

  function abrirNuevaConvocatoria(vacante: Vacante) {
    setVacanteParaConvocar(vacante)
    setConvocando(true)
    setNuevaFechaLimite('')
  }

  async function confirmarNuevaConvocatoria(e: React.FormEvent) {
    e.preventDefault()
    if (!vacanteParaConvocar) return
    if (!nuevaFechaLimite) return toast.error('Falta la fecha de cierre')
    const fecha = new Date(`${nuevaFechaLimite}T23:59:59`)
    if (fecha <= new Date()) {
      return toast.error('La fecha límite tiene que ser futura para que la convocatoria reciba postulaciones.')
    }
    setAbriendoConvocatoria(true)
    try {
      await abrirConvocatoria(vacanteParaConvocar.id, {
        fecha_limite: fecha.toISOString(),
        estado: 'abierta',
      })
      const numero = (vacanteParaConvocar.convocatoria_actual?.numero ?? 0) + 1
      toast.success(`Convocatoria ${numero} abierta para «${vacanteParaConvocar.titulo}»`)
      setConvocando(false)
    } catch (err) {
      toast.error(errorMessage(err))
    } finally {
      setAbriendoConvocatoria(false)
    }
  }

  // El sondeo se detiene solo: cuando `terminado` llega a true, o si se cierra el
  // modal antes de que termine (no tiene sentido seguir pidiendo algo que nadie mira).
  useEffect(() => {
    if (!importacion || importacion.terminado) {
      if (intervaloRef.current !== null) {
        window.clearInterval(intervaloRef.current)
        intervaloRef.current = null
      }
      return
    }
    intervaloRef.current = window.setInterval(() => {
      importacionesService
        .ver(importacion.id)
        .then((datos) => {
          setImportacion(datos)
          if (datos.terminado) fetchVacantes()
        })
        .catch((err) => toast.error(errorMessage(err)))
    }, 2000)
    return () => {
      if (intervaloRef.current !== null) window.clearInterval(intervaloRef.current)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [importacion?.id, importacion?.terminado])

  function abrirEdicion(vacante: Vacante, convocatoria: Convocatoria) {
    setFormEdicion({
      fecha_limite: convocatoria.fecha_limite.slice(0, 10),
      asunto: convocatoria.asunto ?? '',
      post_cuerpo: convocatoria.post_cuerpo ?? '',
      post_imagen_url: convocatoria.post_imagen_url,
    })
    setEditando({ vacante, convocatoria })
  }

  function cerrarEdicion() {
    setEditando(null)
  }

  async function guardarEdicion(e: React.FormEvent) {
    e.preventDefault()
    if (!editando) return
    if (!formEdicion.fecha_limite) return toast.error('Falta la fecha de cierre')
    const nuevaFecha = new Date(`${formEdicion.fecha_limite}T23:59:59`)
    // Si estaba cerrada y se le pone una fecha futura, lo que se quiere decir con eso
    // es "reábrela" — exigir además un clic aparte en "Reabrir" es donde se perdía la
    // gente: guardaban la fecha nueva y la vacante seguía diciendo "expirada".
    const reabreSola = editando.convocatoria.estado === 'cerrada' && nuevaFecha > new Date()
    const estado = reabreSola ? 'abierta' : editando.convocatoria.estado
    // Si se queda (o se reabre) abierta con una fecha ya pasada, deja de recibir
    // postulaciones sin que nadie lo note hasta que un candidato choca con el enlace
    // caducado. Se corta aquí, antes de guardar.
    if (estado === 'abierta' && nuevaFecha <= new Date()) {
      return toast.error('La fecha límite tiene que ser futura para que la convocatoria siga recibiendo postulaciones.')
    }
    setGuardandoEdicion(true)
    try {
      await actualizarConvocatoria(editando.convocatoria.id, {
        fecha_limite: nuevaFecha.toISOString(),
        estado,
        asunto: formEdicion.asunto || null,
        post_cuerpo: formEdicion.post_cuerpo || null,
        post_imagen_url: formEdicion.post_imagen_url,
      })
      toast.success(reabreSola ? 'Convocatoria actualizada y reabierta' : 'Convocatoria actualizada')
      setEditando(null)
    } catch (err) {
      toast.error(errorMessage(err))
    } finally {
      setGuardandoEdicion(false)
    }
  }

  async function subirImagenEdicion(archivo: File) {
    setSubiendoImagenEdicion(true)
    try {
      const { url } = await vacantesService.subirImagen(archivo)
      setFormEdicion((f) => ({ ...f, post_imagen_url: url }))
    } catch (err) {
      toast.error(errorMessage(err))
    } finally {
      setSubiendoImagenEdicion(false)
    }
  }

  async function generarPostConIa() {
    if (!editando) return
    setGenerandoPost(true)
    try {
      const { texto } = await convocatoriasService.generarPost(editando.convocatoria.id, tonoDelPost)
      setFormEdicion((f) => ({ ...f, post_cuerpo: texto }))
      toast.success('Texto generado: revísalo antes de guardar')
    } catch (err) {
      toast.error(errorMessage(err))
    } finally {
      setGenerandoPost(false)
    }
  }

  async function alternarEstado() {
    if (!editando) return
    const nuevoEstado = editando.convocatoria.estado === 'cerrada' ? 'abierta' : 'cerrada'
    setCambiandoEstado(true)
    try {
      await cambiarEstadoConvocatoria(editando.convocatoria.id, nuevoEstado)
      toast.success(nuevoEstado === 'cerrada' ? 'Convocatoria cerrada' : 'Convocatoria reabierta')
      // Refleja el nuevo estado en el modal sin tener que cerrarlo y volver a abrirlo.
      setEditando((e) => (e ? { ...e, convocatoria: { ...e.convocatoria, estado: nuevoEstado } } : e))
    } catch (err) {
      toast.error(errorMessage(err))
    } finally {
      setCambiandoEstado(false)
    }
  }

  function copiarEnlace(convocatoria: Convocatoria) {
    const url = convocatoria.url_publica ?? `${window.location.origin}/vacantes/${convocatoria.slug}`
    navigator.clipboard?.writeText(url)
    toast.success('Enlace copiado')
  }

  async function verVistaPrevia(convocatoria: Convocatoria) {
    try {
      setPrevia(await convocatoriasService.vistaPrevia(convocatoria.id))
      setWhatsappUrl(null)
    } catch (err) {
      toast.error(errorMessage(err))
    }
  }

  /** Igual que en Vacantes: copia el texto y abre el compositor de LinkedIn. La
   * ventana se abre antes del `await` o el bloqueador de emergentes la para. */
  async function compartirEnLinkedIn(convocatoria: Convocatoria) {
    const pestana = window.open('', '_blank')
    setPublicandoId(convocatoria.id)
    try {
      const datos = await convocatoriasService.compartirEnLinkedIn(convocatoria.id)
      let copiado = true
      try {
        await navigator.clipboard.writeText(datos.texto)
      } catch {
        copiado = false
      }
      if (pestana) pestana.location.href = datos.url_del_compositor
      else window.open(datos.url_del_compositor, '_blank')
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

  /** Publica directo en la cuenta conectada: con foto, título y descripción, sin
   * copiar ni pegar nada. */
  async function publicar(convocatoria: Convocatoria) {
    setPublicandoId(convocatoria.id)
    try {
      const { simulado, mensaje } = await publicarEnLinkedIn(convocatoria.id)
      if (simulado) toast.warning(mensaje)
      else toast.success(mensaje)
    } catch (err) {
      toast.error(errorMessage(err))
    } finally {
      setPublicandoId(null)
    }
  }

  async function enviarCorreoInterno(convocatoria: Convocatoria) {
    setPublicandoId(convocatoria.id)
    try {
      toast.success(await enviarInterno(convocatoria.id))
    } catch (err) {
      toast.error(errorMessage(err))
    } finally {
      setPublicandoId(null)
    }
  }

  async function compartirWhatsApp(convocatoria: Convocatoria) {
    try {
      const { whatsapp_url, previa: datosPrevia } = await shareWhatsApp(convocatoria.id)
      setPrevia(datosPrevia)
      setWhatsappUrl(whatsapp_url)
    } catch (err) {
      toast.error(errorMessage(err))
    }
  }

  /** Borra la ronda de verdad. Solo posible si no está abierta ni tiene postulantes
   * (el servidor lo vuelve a comprobar); para lo demás está cerrarla. */
  async function eliminarConvocatoriaPrompt(convocatoria: Convocatoria, tituloVacante: string) {
    const seguro = window.confirm(
      `¿Eliminar la convocatoria ${convocatoria.numero} de «${tituloVacante}»? No se puede deshacer.`,
    )
    if (!seguro) return
    try {
      await eliminarConvocatoria(convocatoria.id)
      toast.success('Convocatoria eliminada')
    } catch (err) {
      toast.error(errorMessage(err))
    }
  }

  function abrirImportacion() {
    setArchivosElegidos([])
    setImportacion(null)
    setImportando(true)
  }

  function cerrarImportacion() {
    setImportando(false)
    setArchivosElegidos([])
    setImportacion(null)
  }

  async function subirLote() {
    const convocatoriaId = vacanteSeleccionada?.convocatoria_actual?.id
    if (!convocatoriaId) return
    if (archivosElegidos.length === 0) return toast.error('Elige al menos un archivo')
    setSubiendoLote(true)
    try {
      const resultado = await importacionesService.importar(convocatoriaId, archivosElegidos)
      setImportacion(resultado)
      setArchivosElegidos([])
    } catch (err) {
      toast.error(errorMessage(err))
    } finally {
      setSubiendoLote(false)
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
      <div>
        <h1 className="text-xl font-semibold text-slate-900">Convocatorias</h1>
        <p className="text-sm text-slate-500">
          Elige una vacante para ver su historial y abrir una ronda nueva. Sin elegirla, se ve todo junto.
        </p>
      </div>

      {/* La cascada para llegar a una vacante concreta. */}
      <Card className="space-y-3 p-4">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <div>
            <label className="mb-1 block text-xs font-medium text-slate-500">Departamento</label>
            <select
              value={filtroDepartamentoId}
              onChange={(e) => {
                setFiltroDepartamentoId(Number(e.target.value))
                setFiltroCargoId(0)
                setVacanteId('')
              }}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-brand-500 focus:outline-none focus:ring-1 focus:ring-brand-500"
            >
              <option value={0}>Todos</option>
              {departamentos.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.nombre}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="mb-1 block text-xs font-medium text-slate-500">Cargo</label>
            <select
              value={filtroCargoId}
              onChange={(e) => {
                setFiltroCargoId(Number(e.target.value))
                setVacanteId('')
              }}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-brand-500 focus:outline-none focus:ring-1 focus:ring-brand-500"
            >
              <option value={0}>Todos</option>
              {cargosDelDepartamento.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.nombre}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="mb-1 block text-xs font-medium text-slate-500">Vacante</label>
            <select
              value={vacanteId}
              onChange={(e) => setVacanteId(e.target.value)}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-brand-500 focus:outline-none focus:ring-1 focus:ring-brand-500"
            >
              <option value="">Todas</option>
              {vacantesDelCargo.map((v) => (
                <option key={v.id} value={v.id}>
                  {v.titulo}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="flex flex-wrap items-end gap-3">
          <div>
            <label className="mb-1 flex items-center gap-1 text-xs font-medium text-slate-500">
              <CalendarRange size={12} /> Desde
            </label>
            <input
              type="date"
              value={filtroDesde}
              onChange={(e) => setFiltroDesde(e.target.value)}
              className="rounded-lg border border-slate-300 px-3 py-1.5 text-sm focus:border-brand-500 focus:outline-none focus:ring-1 focus:ring-brand-500"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-slate-500">Hasta</label>
            <input
              type="date"
              value={filtroHasta}
              onChange={(e) => setFiltroHasta(e.target.value)}
              className="rounded-lg border border-slate-300 px-3 py-1.5 text-sm focus:border-brand-500 focus:outline-none focus:ring-1 focus:ring-brand-500"
            />
          </div>
          {hayFiltros && (
            <button
              type="button"
              onClick={limpiarFiltros}
              className="flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-500 hover:border-red-200 hover:text-red-600"
            >
              <X size={12} /> Quitar filtros
            </button>
          )}
          <span className="ml-auto whitespace-nowrap text-xs text-slate-400">
            {historico.length} {historico.length === 1 ? 'convocatoria' : 'convocatorias'}
          </span>
        </div>
      </Card>

      {vacanteSeleccionada && (
        <Card className="flex flex-wrap items-center justify-between gap-3 p-4">
          <div>
            <p className="text-sm font-semibold text-slate-900">{vacanteSeleccionada.titulo}</p>
            <p className="flex items-center gap-1 text-xs text-slate-500">
              <Building2 size={12} className="text-slate-400" />
              {cargos.find((c) => c.id === vacanteSeleccionada.cargo_id)?.departamento ?? 'Sin asignar'}
            </p>
          </div>
          {vacanteSeleccionada.estado === 'activa' ? (
            <div className="flex items-center gap-2">
              {vacanteSeleccionada.convocatoria_actual?.estado === 'abierta' && (
                <button
                  onClick={abrirImportacion}
                  className="flex items-center gap-1.5 rounded-lg border border-brand-200 bg-white px-3 py-2 text-sm font-medium text-brand-700 hover:border-brand-300 hover:bg-brand-50"
                >
                  <Upload size={14} /> Importar candidatos
                </button>
              )}
              <button
                onClick={() => abrirNuevaConvocatoria(vacanteSeleccionada)}
                className="flex items-center gap-1.5 rounded-lg bg-brand-600 px-3 py-2 text-sm font-medium text-white hover:bg-brand-700"
              >
                <RefreshCw size={14} /> Nueva convocatoria
              </button>
            </div>
          ) : (
            <span className="text-xs text-amber-600">
              Vacante inactiva: reactívala en Vacantes para poder convocarla de nuevo.
            </span>
          )}
        </Card>
      )}

      {historico.length === 0 ? (
        <Card className="p-10">
          <div className="flex flex-col items-center gap-2 text-center">
            <CalendarRange size={28} className="text-slate-300" />
            <p className="text-sm text-slate-400">Ninguna convocatoria cae en ese filtro.</p>
          </div>
        </Card>
      ) : (
        <div className="space-y-5">
          {gruposDelHistorico.map((grupo) => (
            <section key={grupo.departamento ?? '_una'} className="space-y-2">
              {/* Con una sola vacante elegida no hace falta el encabezado: ya se sabe
                  de qué departamento es, se dijo arriba. */}
              {grupo.departamento && (
                <h2 className="flex items-center gap-2 text-sm font-semibold text-slate-700">
                  <Building2 size={14} className="text-slate-400" />
                  {grupo.departamento}
                  <span className="rounded-full bg-slate-100 px-2 py-0.5 text-xs font-medium text-slate-500">
                    {grupo.filas.length}
                  </span>
                </h2>
              )}
              <Card className="divide-y divide-slate-100 p-0">
                {grupo.filas.map(({ vacante, convocatoria, departamento }) => (
                  <div
                    key={convocatoria.id}
                    className="flex flex-wrap items-center gap-x-6 gap-y-2 px-4 py-3 text-sm transition-colors first:rounded-t-xl last:rounded-b-xl hover:bg-slate-50/60"
                  >
                    <div className="min-w-[180px] flex-1">
                      <p className="font-medium text-slate-800">
                        {vacante.titulo}
                        {vacante.estado === 'inactiva' && (
                          <span className="ml-1.5 text-xs text-red-600">· inactiva</span>
                        )}
                      </p>
                      {!grupo.departamento && (
                        <p className="mt-0.5 flex items-center gap-1 text-xs text-slate-400">
                          <Building2 size={11} /> {departamento}
                        </p>
                      )}
                    </div>

                    <span className="rounded-full bg-slate-100 px-2.5 py-1 text-xs font-medium text-slate-600">
                      Convocatoria {convocatoria.numero}
                      {vacante.convocatorias.length > 1 && ` / ${vacante.convocatorias.length}`}
                    </span>

                    <span className="flex items-center gap-1.5 text-xs text-slate-500">
                      <Calendar size={12} className="text-slate-400" />
                      {new Date(convocatoria.fecha_limite).toLocaleDateString('es-EC')}
                    </span>

                    <Badge tone={TONO_DE_ESTADO[convocatoria.estado]}>{convocatoria.estado}</Badge>

                    <span className="flex items-center gap-1.5 text-xs text-slate-600">
                      <Users size={12} className="text-slate-400" />
                      {convocatoria.postulantes}
                    </span>

                    <div className="relative ml-auto flex shrink-0 items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => abrirEdicion(vacante, convocatoria)}
                        className="flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-600 hover:border-brand-300 hover:text-brand-700"
                      >
                        <Pencil size={12} /> Editar
                      </button>
                      <button
                        type="button"
                        onClick={() => setMenuAbiertoId((id) => (id === convocatoria.id ? null : convocatoria.id))}
                        title="Más acciones"
                        className={`rounded-lg border p-1.5 ${
                          menuAbiertoId === convocatoria.id
                            ? 'border-brand-300 bg-brand-50 text-brand-700'
                            : 'border-slate-200 bg-white text-slate-500 hover:border-slate-300 hover:text-slate-900'
                        }`}
                      >
                        <MoreHorizontal size={14} />
                      </button>

                      {menuAbiertoId === convocatoria.id && (
                        <>
                          {/* Backdrop invisible: cualquier clic fuera del menú lo cierra. */}
                          <div className="fixed inset-0 z-10" onClick={() => setMenuAbiertoId(null)} />
                          <div className="absolute right-0 top-full z-20 mt-1 w-60 overflow-hidden rounded-lg border border-slate-200 bg-white py-1 text-sm shadow-lg">
                            <button
                              type="button"
                              onClick={() => {
                                verVistaPrevia(convocatoria)
                                setMenuAbiertoId(null)
                              }}
                              className="flex w-full items-center gap-2.5 px-3 py-2 text-left text-slate-700 hover:bg-slate-50"
                            >
                              <Eye size={14} className="text-slate-400" /> Vista previa del post
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                copiarEnlace(convocatoria)
                                setMenuAbiertoId(null)
                              }}
                              className="flex w-full items-center gap-2.5 px-3 py-2 text-left text-slate-700 hover:bg-slate-50"
                            >
                              <Copy size={14} className="text-slate-400" /> Copiar enlace
                            </button>
                            {vacante.visible_publica && (
                              <button
                                type="button"
                                onClick={() => {
                                  setMenuAbiertoId(null)
                                  cuentaLinkedInConectada ? publicar(convocatoria) : compartirEnLinkedIn(convocatoria)
                                }}
                                disabled={convocatoria.estado !== 'abierta'}
                                title={
                                  convocatoria.estado !== 'abierta'
                                    ? 'Solo se comparte una convocatoria abierta'
                                    : cuentaLinkedInConectada
                                      ? 'Publica directo en tu cuenta de LinkedIn, con foto y texto completos'
                                      : undefined
                                }
                                className="flex w-full items-center gap-2.5 px-3 py-2 text-left text-[#0a66c2] hover:bg-slate-50 disabled:cursor-not-allowed disabled:text-slate-300"
                              >
                                <Linkedin size={14} /> Volver a publicar en LinkedIn
                              </button>
                            )}
                            {vacante.visible_interna && (
                              <button
                                type="button"
                                onClick={() => {
                                  setMenuAbiertoId(null)
                                  enviarCorreoInterno(convocatoria)
                                }}
                                className="flex w-full items-center gap-2.5 px-3 py-2 text-left text-slate-700 hover:bg-slate-50"
                              >
                                <Mail size={14} className="text-slate-400" /> Reenviar por correo interno
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => {
                                setMenuAbiertoId(null)
                                compartirWhatsApp(convocatoria)
                              }}
                              className="flex w-full items-center gap-2.5 px-3 py-2 text-left text-slate-700 hover:bg-slate-50"
                            >
                              <MessageCircle size={14} className="text-slate-400" /> Compartir por WhatsApp
                            </button>
                            {vacante.estado === 'activa' && convocatoria.id === vacante.convocatoria_actual?.id && (
                              <>
                                <div className="my-1 border-t border-slate-100" />
                                <button
                                  type="button"
                                  onClick={() => {
                                    setMenuAbiertoId(null)
                                    abrirNuevaConvocatoria(vacante)
                                  }}
                                  className="flex w-full items-center gap-2.5 px-3 py-2 text-left font-medium text-brand-700 hover:bg-brand-50"
                                >
                                  <RefreshCw size={14} /> Nueva convocatoria
                                </button>
                              </>
                            )}
                            {convocatoria.estado !== 'abierta' && convocatoria.postulantes === 0 && (
                              <>
                                <div className="my-1 border-t border-slate-100" />
                                <button
                                  type="button"
                                  onClick={() => {
                                    setMenuAbiertoId(null)
                                    eliminarConvocatoriaPrompt(convocatoria, vacante.titulo)
                                  }}
                                  title="Sin postulantes ni estar abierta: se puede eliminar"
                                  className="flex w-full items-center gap-2.5 px-3 py-2 text-left text-red-600 hover:bg-red-50"
                                >
                                  <Trash2 size={14} /> Eliminar convocatoria
                                </button>
                              </>
                            )}
                          </div>
                        </>
                      )}
                    </div>
                  </div>
                ))}
              </Card>
            </section>
          ))}
        </div>
      )}

      {/* ----------------------------------------------- Nueva convocatoria */}
      <Modal
        open={convocando}
        onClose={() => setConvocando(false)}
        title={vacanteParaConvocar ? `Nueva convocatoria: ${vacanteParaConvocar.titulo}` : ''}
      >
        {vacanteParaConvocar && (
          <form onSubmit={confirmarNuevaConvocatoria} className="space-y-4">
            <p className="text-sm text-slate-600">
              Se abre una ronda nueva con el <strong>mismo post</strong> (asunto, texto e imagen) y un
              enlace propio. Las condiciones son las de la vacante.
              {vacanteParaConvocar.convocatoria_actual?.estado === 'abierta' && (
                <>
                  {' '}
                  La convocatoria {vacanteParaConvocar.convocatoria_actual.numero}, que sigue abierta, se
                  cierra.
                </>
              )}
            </p>
            <div>
              <label className="mb-1 block text-sm font-medium text-slate-700">
                Nueva fecha de cierre <span className="text-red-500">*</span>
              </label>
              <input
                type="date"
                required
                value={nuevaFechaLimite}
                onChange={(e) => setNuevaFechaLimite(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-brand-500 focus:outline-none focus:ring-1 focus:ring-brand-500"
              />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setConvocando(false)}
                className="rounded-lg border border-slate-300 px-4 py-2 text-sm font-medium text-slate-600 hover:bg-slate-50"
              >
                Cancelar
              </button>
              <button
                type="submit"
                disabled={abriendoConvocatoria}
                className="flex items-center gap-2 rounded-lg bg-brand-600 px-4 py-2 text-sm font-medium text-white hover:bg-brand-700 disabled:opacity-50"
              >
                {abriendoConvocatoria && <Loader2 size={15} className="animate-spin" />}
                Abrir convocatoria
              </button>
            </div>
          </form>
        )}
      </Modal>

      {/* ----------------------------------------------- Importar candidatos */}
      <Modal open={importando} onClose={cerrarImportacion} title="Importar postulaciones">
        {vacanteSeleccionada && (
          <div className="space-y-4">
            {!importacion ? (
              <>
                <p className="text-sm text-slate-600">
                  <span className="font-medium text-slate-700">Cargo:</span> {vacanteSeleccionada.titulo}
                </p>
                <p className="text-sm text-slate-600">
                  Carga varias hojas de vida a la vez. El sistema procesará los archivos en segundo plano y
                  registrará automáticamente una postulación en esta convocatoria por cada archivo del que
                  pueda extraer los cuatro datos requeridos: nombres, apellidos, número de cédula y correo
                  electrónico.
                </p>
                <label className="flex cursor-pointer flex-col items-center justify-center gap-2 rounded-lg border border-dashed border-slate-300 py-6 text-sm text-slate-500 hover:border-brand-400 hover:text-brand-600">
                  <Upload size={20} />
                  {archivosElegidos.length > 0
                    ? `${archivosElegidos.length} archivo(s) elegido(s)`
                    : 'Seleccionar archivos'}
                  <input
                    type="file"
                    multiple
                    accept=".pdf,.docx,.jpg,.jpeg,.png"
                    className="hidden"
                    onChange={(e) => setArchivosElegidos(Array.from(e.target.files ?? []))}
                  />
                </label>
                <p className="text-xs text-slate-400">Formatos admitidos: PDF, Word (.docx), JPG y PNG.</p>
                <div className="flex justify-end gap-2 pt-2">
                  <button
                    type="button"
                    onClick={cerrarImportacion}
                    className="rounded-lg border border-slate-300 px-4 py-2 text-sm font-medium text-slate-600 hover:bg-slate-50"
                  >
                    Cancelar
                  </button>
                  <button
                    type="button"
                    onClick={subirLote}
                    disabled={subiendoLote || archivosElegidos.length === 0}
                    className="flex items-center gap-2 rounded-lg bg-brand-600 px-4 py-2 text-sm font-medium text-white hover:bg-brand-700 disabled:opacity-50"
                  >
                    {subiendoLote && <Loader2 size={15} className="animate-spin" />}
                    Cargar y procesar
                  </button>
                </div>
              </>
            ) : (
              <>
                <p className="text-sm text-slate-600">
                  {importacion.terminado ? (
                    <>
                      Listo: <strong>{importacion.completados}</strong> postulación(es) creada(s)
                      {importacion.con_error > 0 && <>, {importacion.con_error} con error</>}.
                    </>
                  ) : (
                    <span className="flex items-center gap-2">
                      <Loader2 size={14} className="animate-spin text-brand-500" />
                      Procesando {importacion.completados + importacion.con_error} de {importacion.total}...
                    </span>
                  )}
                </p>
                <div className="max-h-72 overflow-y-auto rounded-lg border border-slate-200">
                  {importacion.archivos.map((a) => (
                    <div
                      key={a.id}
                      className="flex items-start gap-2 border-b border-slate-100 px-3 py-2 text-sm last:border-b-0"
                    >
                      <span className="mt-0.5 shrink-0">
                        {a.estado === 'completado' && <CheckCircle2 size={15} className="text-emerald-600" />}
                        {a.estado === 'error' && <AlertCircle size={15} className="text-red-600" />}
                        {(a.estado === 'pendiente' || a.estado === 'procesando') && (
                          <Loader2 size={15} className="animate-spin text-slate-400" />
                        )}
                      </span>
                      <div className="min-w-0 flex-1">
                        <p className="truncate font-medium text-slate-800">
                          {a.nombre_candidato ?? a.nombre_original}
                        </p>
                        {a.nombre_candidato && (
                          <p className="truncate text-xs text-slate-400">{a.nombre_original}</p>
                        )}
                        {a.error && <p className="text-xs text-red-600">{a.error}</p>}
                      </div>
                    </div>
                  ))}
                </div>
                <div className="flex justify-end gap-2 pt-2">
                  {importacion.terminado ? (
                    <button
                      type="button"
                      onClick={cerrarImportacion}
                      className="rounded-lg bg-brand-600 px-4 py-2 text-sm font-medium text-white hover:bg-brand-700"
                    >
                      Cerrar
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setImportando(false)}
                      className="rounded-lg border border-slate-300 px-4 py-2 text-sm font-medium text-slate-600 hover:bg-slate-50"
                    >
                      Seguir en segundo plano
                    </button>
                  )}
                </div>
              </>
            )}
          </div>
        )}
      </Modal>

      {/* ----------------------------------------------------- Editar convocatoria */}
      <Modal
        open={editando !== null}
        onClose={cerrarEdicion}
        title={editando ? `Convocatoria ${editando.convocatoria.numero}: ${editando.vacante.titulo}` : ''}
        wide
      >
        {editando && (
          <form onSubmit={guardarEdicion} className="space-y-4">
            <div className="flex items-center justify-between rounded-lg bg-slate-50 p-3">
              <div>
                <p className="text-xs font-medium text-slate-600">Estado de esta convocatoria</p>
                <Badge tone={TONO_DE_ESTADO[editando.convocatoria.estado]}>{editando.convocatoria.estado}</Badge>
              </div>
              {editando.convocatoria.estado !== 'borrador' && (
                <button
                  type="button"
                  onClick={alternarEstado}
                  disabled={cambiandoEstado}
                  className={`flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-medium disabled:opacity-50 ${
                    editando.convocatoria.estado === 'cerrada'
                      ? 'border-emerald-300 text-emerald-700 hover:bg-emerald-50'
                      : 'border-red-300 text-red-700 hover:bg-red-50'
                  }`}
                >
                  {cambiandoEstado ? (
                    <Loader2 size={13} className="animate-spin" />
                  ) : editando.convocatoria.estado === 'cerrada' ? (
                    <Unlock size={13} />
                  ) : (
                    <Lock size={13} />
                  )}
                  {editando.convocatoria.estado === 'cerrada' ? 'Reabrir' : 'Cerrar'}
                </button>
              )}
            </div>

            <div className="rounded-lg bg-slate-50 p-3">
              <p className="text-xs font-medium text-slate-600">Enlace para postular</p>
              <div className="mt-1 flex items-center gap-2">
                <code className="flex-1 truncate text-xs text-slate-500">
                  {editando.convocatoria.url_publica ??
                    `${window.location.origin}/vacantes/${editando.convocatoria.slug}`}
                </code>
                <button
                  type="button"
                  onClick={() => copiarEnlace(editando.convocatoria)}
                  className="rounded-md p-1 text-slate-400 hover:bg-slate-200 hover:text-slate-600"
                >
                  <Copy size={14} />
                </button>
              </div>
            </div>

            <div>
              <label className="mb-1 block text-sm font-medium text-slate-700">Fecha límite *</label>
              <input
                type="date"
                required
                value={formEdicion.fecha_limite}
                onChange={(e) => setFormEdicion((f) => ({ ...f, fecha_limite: e.target.value }))}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-brand-500 focus:outline-none focus:ring-1 focus:ring-brand-500"
              />
            </div>

            <div>
              <label className="mb-1 block text-sm font-medium text-slate-700">Asunto del post</label>
              <input
                value={formEdicion.asunto}
                onChange={(e) => setFormEdicion((f) => ({ ...f, asunto: e.target.value }))}
                placeholder="El titular con el que se verá la publicación"
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-brand-500 focus:outline-none focus:ring-1 focus:ring-brand-500"
              />
            </div>

            <div>
              <label className="mb-1 block text-sm font-medium text-slate-700">Texto del post</label>
              <textarea
                rows={3}
                value={formEdicion.post_cuerpo}
                onChange={(e) => setFormEdicion((f) => ({ ...f, post_cuerpo: e.target.value }))}
                placeholder="Si lo dejas vacío se usa la misión del cargo."
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-brand-500 focus:outline-none focus:ring-1 focus:ring-brand-500"
              />
              <div className="mt-1.5 flex items-center gap-2">
                <select
                  value={tonoDelPost}
                  onChange={(e) => setTonoDelPost(e.target.value)}
                  className="rounded-lg border border-slate-300 px-2 py-1.5 text-xs focus:border-brand-500 focus:outline-none focus:ring-1 focus:ring-brand-500"
                >
                  <option value="serio">Serio</option>
                  <option value="divertido">Divertido</option>
                  <option value="emotivo">Emotivo</option>
                  <option value="creativo">Creativo</option>
                </select>
                <button
                  type="button"
                  onClick={generarPostConIa}
                  disabled={generandoPost}
                  className="flex items-center gap-1.5 rounded-lg border border-brand-200 bg-brand-50 px-2.5 py-1.5 text-xs font-medium text-brand-700 hover:border-brand-300 hover:bg-brand-100 disabled:opacity-50"
                >
                  {generandoPost ? <Loader2 size={12} className="animate-spin" /> : <Sparkles size={12} />}
                  Generar con IA
                </button>
              </div>
            </div>

            <div>
              <label className="mb-1 block text-sm font-medium text-slate-700">Imagen del post</label>
              {formEdicion.post_imagen_url ? (
                <div className="overflow-hidden rounded-lg border border-slate-200">
                  <img
                    src={formEdicion.post_imagen_url}
                    alt="Imagen del post"
                    className="max-h-56 w-full bg-slate-50 object-contain"
                  />
                  <div className="flex items-center justify-between gap-3 border-t border-slate-100 px-3 py-2">
                    <span className="truncate text-xs text-slate-500">Así se verá en la tarjeta del post</span>
                    <div className="flex shrink-0 gap-3">
                      <label className="cursor-pointer text-xs font-medium text-brand-600 hover:underline">
                        Cambiar
                        <input
                          type="file"
                          accept="image/jpeg,image/png,image/gif,image/webp"
                          className="hidden"
                          onChange={(e) => {
                            const archivo = e.target.files?.[0]
                            if (archivo) subirImagenEdicion(archivo)
                            e.target.value = ''
                          }}
                        />
                      </label>
                      <button
                        type="button"
                        onClick={() => setFormEdicion((f) => ({ ...f, post_imagen_url: null }))}
                        className="flex items-center gap-1 text-xs text-red-600 hover:underline"
                      >
                        <Trash2 size={13} /> Quitar
                      </button>
                    </div>
                  </div>
                </div>
              ) : (
                <label className="flex cursor-pointer items-center justify-center gap-2 rounded-lg border border-dashed border-slate-300 py-4 text-sm text-slate-500 hover:border-brand-400 hover:text-brand-600">
                  {subiendoImagenEdicion ? <Loader2 size={16} className="animate-spin" /> : <ImageIcon size={16} />}
                  {subiendoImagenEdicion ? 'Subiendo...' : 'JPG, PNG o GIF (máx. 5 MB)'}
                  <input
                    type="file"
                    accept="image/jpeg,image/png,image/gif,image/webp"
                    className="hidden"
                    onChange={(e) => {
                      const archivo = e.target.files?.[0]
                      if (archivo) subirImagenEdicion(archivo)
                      e.target.value = ''
                    }}
                  />
                </label>
              )}
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={cerrarEdicion}
                className="rounded-lg border border-slate-300 px-4 py-2 text-sm font-medium text-slate-600 hover:bg-slate-50"
              >
                Cancelar
              </button>
              <button
                type="submit"
                disabled={guardandoEdicion}
                className="flex items-center gap-2 rounded-lg bg-brand-600 px-4 py-2 text-sm font-medium text-white hover:bg-brand-700 disabled:opacity-50"
              >
                {guardandoEdicion && <Loader2 size={15} className="animate-spin" />}
                Guardar cambios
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
                    Lleva la imagen: WhatsApp arma la tarjeta del enlace con ella al mandar el mensaje.
                    No se adjunta aparte como foto porque eso no se puede hacer por este camino.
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
    </div>
  )
}
