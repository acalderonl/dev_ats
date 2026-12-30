import { create } from 'zustand'
import type {
  AgendaDeEntrevista,
  Cargo,
  CatalogoItem,
  CatalogoTipo,
  Contacto,
  EstadoDelPost,
  EstadoPipeline,
  EstadoVacante,
  Evaluacion,
  Postulacion,
  PostulacionDetalle,
  Usuario,
  Vacante,
  Verificacion,
  VistaPreviaDelPost,
  ResultadoDeEntrevista,
  RolNombre,
} from '@/types'
import { cargosService, type CargoCreate } from '@/services/cargosService'
import { catalogosService } from '@/services/catalogosService'
import {
  convocatoriasService,
  vacantesService,
  type ConvocatoriaPayload,
  type VacantePayload,
} from '@/services/vacantesService'
import { postulacionesService } from '@/services/postulacionesService'
import { contactosService } from '@/services/contactosService'
import { entrevistasService } from '@/services/entrevistasService'
import { usuariosService } from '@/services/usuariosService'

interface DataState {
  cargos: Cargo[]
  catalogos: Record<CatalogoTipo, CatalogoItem[]>
  vacantes: Vacante[]
  postulaciones: Postulacion[]
  contactos: Contacto[]
  evaluacionesPorPostulacion: Record<string, Evaluacion[]>
  verificacionesPorPostulacion: Record<string, Verificacion[]>
  detalleCandidato: PostulacionDetalle | null
  detalleCandidatoCargando: boolean
  /** El candidato cuya entrevista se está agendando: abre el modal. */
  agendando: Postulacion | null
  /** A quién se le está registrando el resultado de la entrevista, y a dónde va después. */
  resultadoPendiente: { postulacion: Postulacion; destino: EstadoPipeline } | null
  usuarios: Usuario[]

  fetchCargos: () => Promise<void>
  createCargo: (data: CargoCreate) => Promise<Cargo>
  updateCargo: (id: number, data: CargoCreate) => Promise<Cargo>
  toggleCargoActivo: (id: number) => Promise<void>

  fetchCatalogo: (tipo: CatalogoTipo) => Promise<void>
  createCatalogoItem: (tipo: CatalogoTipo, nombre: string) => Promise<CatalogoItem>
  updateCatalogoItem: (
    tipo: CatalogoTipo,
    id: number,
    data: { nombre?: string; activo?: boolean }
  ) => Promise<void>
  deleteCatalogoItem: (tipo: CatalogoTipo, id: number) => Promise<void>

  fetchVacantes: () => Promise<void>
  /** Nace en borrador, sin convocatoria: ver `activarVacante`. */
  createVacante: (data: VacantePayload) => Promise<Vacante>
  updateVacante: (id: string, data: VacantePayload) => Promise<Vacante>
  /** Aprueba la vacante y abre su convocatoria 1. */
  activarVacante: (id: string, data: ConvocatoriaPayload) => Promise<Vacante>
  toggleActivaVacante: (id: string) => Promise<void>
  /** Borra la vacante de verdad: solo si no hay convocatoria abierta ni postulantes. */
  eliminarVacante: (id: string) => Promise<void>
  /** Vuelve a convocar la vacante; la ronda anterior se cierra si seguía abierta. */
  abrirConvocatoria: (vacanteId: string, data: ConvocatoriaPayload) => Promise<void>
  // Lo que sigue actúa sobre una **convocatoria** (su id), no sobre la vacante: el
  // ciclo y el post son de la ronda.
  actualizarConvocatoria: (convocatoriaId: string, data: ConvocatoriaPayload) => Promise<void>
  /** Borra la ronda de verdad: solo si no está abierta ni tiene postulantes. */
  eliminarConvocatoria: (convocatoriaId: string) => Promise<void>
  cambiarEstadoConvocatoria: (convocatoriaId: string, estado: EstadoVacante) => Promise<void>
  cambiarEstadoDelPost: (convocatoriaId: string, estado: EstadoDelPost) => Promise<void>
  publicarEnLinkedIn: (convocatoriaId: string) => Promise<{ simulado: boolean; mensaje: string }>
  enviarInterno: (convocatoriaId: string) => Promise<string>
  shareWhatsApp: (convocatoriaId: string) => Promise<{ whatsapp_url: string; previa: VistaPreviaDelPost }>

  fetchPostulaciones: (filters?: { vacante_id?: string }) => Promise<void>
  rescatarPostulacion: (id: string) => Promise<void>
  movePostulacionStage: (id: string, estado: EstadoPipeline) => Promise<void>
  abrirAgenda: (postulacion: Postulacion) => void
  cerrarAgenda: () => void
  /** Agenda y pasa a "entrevista"; si ya estaba en esa etapa, solo cambia los datos. */
  agendarEntrevista: (postulacion: Postulacion, datos: AgendaDeEntrevista) => Promise<void>
  abrirResultado: (postulacion: Postulacion, destino: EstadoPipeline) => void
  cerrarResultado: () => void
  /** Registra el resultado y mueve al candidato, las dos cosas a la vez. */
  registrarResultado: (id: string, destino: EstadoPipeline, resultado: ResultadoDeEntrevista) => Promise<void>
  descartarManualPostulacion: (id: string) => Promise<void>
  deshacerDescarteManualPostulacion: (id: string) => Promise<void>
  borrarPostulacionCompleta: (id: string) => Promise<void>

  fetchContactos: (filters?: { q?: string; nivel_instruccion?: string }) => Promise<void>

  fetchEvaluaciones: (postulacionId: string) => Promise<void>
  addEvaluacion: (
    postulacionId: string,
    data: { tipo_evaluacion: string; puntaje: number; observaciones?: string }
  ) => Promise<void>

  abrirDetalleCandidato: (postulacionId: string) => Promise<void>
  cerrarDetalleCandidato: () => void
  generarAnalisisIA: (postulacionId: string) => Promise<void>

  registrarAntecedentes: (postulacionId: string, file: File | null, observacion: string) => Promise<void>
  registrarTestPsicometrico: (
    postulacionId: string,
    file: File | null,
    idoneo: boolean,
    porcentaje: number
  ) => Promise<void>

  fetchVerificaciones: (postulacionId: string) => Promise<void>
  subirDocumentoVerificacion: (postulacionId: string, verificacionId: string, file: File) => Promise<void>
  confirmarVerificacion: (
    postulacionId: string,
    verificacionId: string,
    data: { tiene_hallazgo?: boolean | null; detalle?: string | null }
  ) => Promise<void>

  fetchUsuarios: () => Promise<void>
  setUsuarioRol: (id: string, rol: RolNombre) => Promise<void>
  toggleUsuarioActivo: (id: string, activo: boolean) => Promise<void>
}

export const useDataStore = create<DataState>((set, get) => ({
  cargos: [],
  catalogos: {
    'nombres-cargo': [],
    clasificaciones: [],
    'niveles-educacion': [],
    titulos: [],
    'areas-academicas': [],
    'tipos-contrato': [],
  },
  vacantes: [],
  postulaciones: [],
  contactos: [],
  evaluacionesPorPostulacion: {},
  verificacionesPorPostulacion: {},
  detalleCandidato: null,
  detalleCandidatoCargando: false,
  agendando: null,
  resultadoPendiente: null,
  usuarios: [],

  fetchCargos: async () => set({ cargos: await cargosService.list() }),
  createCargo: async (data) => {
    const cargo = await cargosService.create(data)
    set((s) => ({ cargos: [...s.cargos, cargo] }))
    return cargo
  },
  updateCargo: async (id, data) => {
    const cargo = await cargosService.update(id, data)
    set((s) => ({ cargos: s.cargos.map((c) => (c.id === id ? cargo : c)) }))
    return cargo
  },
  toggleCargoActivo: async (id) => {
    const cargo = await cargosService.toggleActivo(id)
    set((s) => ({ cargos: s.cargos.map((c) => (c.id === id ? cargo : c)) }))
  },

  fetchCatalogo: async (tipo) => {
    const items = await catalogosService.list(tipo)
    set((s) => ({ catalogos: { ...s.catalogos, [tipo]: items } }))
  },
  createCatalogoItem: async (tipo, nombre) => {
    const item = await catalogosService.create(tipo, nombre)
    await get().fetchCatalogo(tipo)
    return item
  },
  updateCatalogoItem: async (tipo, id, data) => {
    await catalogosService.update(tipo, id, data)
    await get().fetchCatalogo(tipo)
    // El nombre o la clasificación mostrados en las tarjetas vienen del catálogo.
    await get().fetchCargos()
  },
  deleteCatalogoItem: async (tipo, id) => {
    await catalogosService.remove(tipo, id)
    await get().fetchCatalogo(tipo)
  },

  fetchVacantes: async () => set({ vacantes: await vacantesService.list() }),
  createVacante: async (data) => {
    const vacante = await vacantesService.create(data)
    set((s) => ({ vacantes: [vacante, ...s.vacantes] }))
    return vacante
  },
  updateVacante: async (id, data) => {
    const vacante = await vacantesService.update(id, data)
    set((s) => ({ vacantes: s.vacantes.map((v) => (v.id === id ? vacante : v)) }))
    return vacante
  },
  activarVacante: async (id, data) => {
    const vacante = await vacantesService.activar(id, data)
    set((s) => ({ vacantes: s.vacantes.map((v) => (v.id === id ? vacante : v)) }))
    return vacante
  },
  toggleActivaVacante: async (id) => {
    const vacante = await vacantesService.toggleActiva(id)
    set((s) => ({ vacantes: s.vacantes.map((v) => (v.id === id ? vacante : v)) }))
  },
  eliminarVacante: async (id) => {
    await vacantesService.eliminar(id)
    set((s) => ({ vacantes: s.vacantes.filter((v) => v.id !== id) }))
  },
  abrirConvocatoria: async (vacanteId, data) => {
    await vacantesService.abrirConvocatoria(vacanteId, data)
    await get().fetchVacantes()
  },
  // Las acciones sobre una convocatoria devuelven la convocatoria, no la vacante, así
  // que se vuelve a pedir la lista: es lo que mantiene a `convocatoria_actual` al día.
  actualizarConvocatoria: async (convocatoriaId, data) => {
    await convocatoriasService.update(convocatoriaId, data)
    await get().fetchVacantes()
  },
  eliminarConvocatoria: async (convocatoriaId) => {
    await convocatoriasService.eliminar(convocatoriaId)
    await get().fetchVacantes()
  },
  cambiarEstadoConvocatoria: async (convocatoriaId, estado) => {
    await convocatoriasService.cambiarEstado(convocatoriaId, estado)
    await get().fetchVacantes()
  },
  cambiarEstadoDelPost: async (convocatoriaId, estado) => {
    await convocatoriasService.cambiarEstadoDelPost(convocatoriaId, estado)
    await get().fetchVacantes()
  },
  publicarEnLinkedIn: async (convocatoriaId) => {
    const resultado = await convocatoriasService.publicarEnLinkedIn(convocatoriaId)
    await get().fetchVacantes()
    return { simulado: resultado.simulado, mensaje: resultado.mensaje }
  },
  enviarInterno: async (convocatoriaId) => {
    const { mensaje } = await convocatoriasService.enviarInterno(convocatoriaId)
    await get().fetchVacantes()
    return mensaje
  },
  shareWhatsApp: (convocatoriaId) => convocatoriasService.shareWhatsApp(convocatoriaId),

  fetchPostulaciones: async (filters) => set({ postulaciones: await postulacionesService.list(filters) }),
  rescatarPostulacion: async (id) => {
    const actualizada = await postulacionesService.rescatar(id)
    // El panel abierto también vive de su propia copia (como en `abrirDetalleCandidato`):
    // se actualiza aparte, sin esperar a que el pipeline la vuelva a traer.
    set((s) =>
      s.detalleCandidato?.id === id ? { detalleCandidato: { ...s.detalleCandidato, rescatado: actualizada.rescatado } } : {}
    )
    await get().fetchPostulaciones()
  },
  movePostulacionStage: async (id, estado) => {
    await postulacionesService.cambiarEstado(id, estado)
    await get().fetchPostulaciones()
  },
  abrirAgenda: (postulacion) => set({ agendando: postulacion }),
  cerrarAgenda: () => set({ agendando: null }),
  agendarEntrevista: async ({ id, estado_pipeline }, datos) => {
    const actualizada =
      estado_pipeline === 'entrevista'
        ? await entrevistasService.reagendar(id, datos)
        : await postulacionesService.cambiarEstado(id, 'entrevista', { entrevista: datos })
    set((s) => ({
      agendando: null,
      detalleCandidato:
        s.detalleCandidato?.id === id
          ? {
              ...s.detalleCandidato,
              estado_pipeline: actualizada.estado_pipeline,
              entrevista: actualizada.entrevista,
            }
          : s.detalleCandidato,
    }))
    await get().fetchPostulaciones()
  },
  abrirResultado: (postulacion, destino) => set({ resultadoPendiente: { postulacion, destino } }),
  cerrarResultado: () => set({ resultadoPendiente: null }),
  registrarResultado: async (id, destino, resultado) => {
    const actualizada = await postulacionesService.cambiarEstado(id, destino, { resultado_entrevista: resultado })
    set((s) => ({
      resultadoPendiente: null,
      detalleCandidato:
        s.detalleCandidato?.id === id
          ? {
              ...s.detalleCandidato,
              estado_pipeline: actualizada.estado_pipeline,
              resultado_entrevista: actualizada.resultado_entrevista,
            }
          : s.detalleCandidato,
    }))
    await get().fetchPostulaciones()
  },
  descartarManualPostulacion: async (id) => {
    const actualizada = await postulacionesService.descartarManual(id)
    set((s) =>
      s.detalleCandidato?.id === id
        ? { detalleCandidato: { ...s.detalleCandidato, descartado_manual: actualizada.descartado_manual } }
        : {}
    )
    await get().fetchPostulaciones()
  },
  deshacerDescarteManualPostulacion: async (id) => {
    const actualizada = await postulacionesService.deshacerDescarteManual(id)
    set((s) =>
      s.detalleCandidato?.id === id
        ? { detalleCandidato: { ...s.detalleCandidato, descartado_manual: actualizada.descartado_manual } }
        : {}
    )
    await get().fetchPostulaciones()
  },
  registrarAntecedentes: async (id, file, observacion) => {
    const actualizada = await postulacionesService.registrarAntecedentes(id, file, observacion)
    set((s) =>
      s.detalleCandidato?.id === id
        ? { detalleCandidato: { ...s.detalleCandidato, antecedentes: actualizada.antecedentes } }
        : {}
    )
    await get().fetchPostulaciones()
  },
  registrarTestPsicometrico: async (id, file, idoneo, porcentaje) => {
    const actualizada = await postulacionesService.registrarTestPsicometrico(id, file, idoneo, porcentaje)
    set((s) =>
      s.detalleCandidato?.id === id
        ? { detalleCandidato: { ...s.detalleCandidato, test_psicometrico: actualizada.test_psicometrico } }
        : {}
    )
    await get().fetchPostulaciones()
  },
  borrarPostulacionCompleta: async (id) => {
    await postulacionesService.borrarCompleto(id)
    set((s) => (s.detalleCandidato?.id === id ? { detalleCandidato: null } : {}))
    await get().fetchPostulaciones()
  },

  fetchContactos: async (filters) => set({ contactos: await contactosService.list(filters) }),

  fetchEvaluaciones: async (postulacionId) => {
    const evaluaciones = await postulacionesService.listEvaluaciones(postulacionId)
    set((s) => ({ evaluacionesPorPostulacion: { ...s.evaluacionesPorPostulacion, [postulacionId]: evaluaciones } }))
  },
  addEvaluacion: async (postulacionId, data) => {
    await postulacionesService.addEvaluacion(postulacionId, data)
    await get().fetchEvaluaciones(postulacionId)
  },

  abrirDetalleCandidato: async (postulacionId) => {
    set({ detalleCandidato: null, detalleCandidatoCargando: true })
    try {
      const detalle = await postulacionesService.detalle(postulacionId)
      set({ detalleCandidato: detalle })
    } finally {
      set({ detalleCandidatoCargando: false })
    }
  },
  cerrarDetalleCandidato: () => set({ detalleCandidato: null }),
  generarAnalisisIA: async (postulacionId) => {
    const analisis = await postulacionesService.generarAnalisisIA(postulacionId)
    // Solo se pisa el análisis: el resto del panel (etapa, preguntas filtro...) se
    // queda como está, sin recargar todo el detalle por esto.
    set((s) => (s.detalleCandidato ? { detalleCandidato: { ...s.detalleCandidato, analisis_ia: analisis } } : {}))
  },

  fetchVerificaciones: async (postulacionId) => {
    const verificaciones = await postulacionesService.listVerificaciones(postulacionId)
    set((s) => ({ verificacionesPorPostulacion: { ...s.verificacionesPorPostulacion, [postulacionId]: verificaciones } }))
  },
  subirDocumentoVerificacion: async (postulacionId, verificacionId, file) => {
    await postulacionesService.subirDocumentoVerificacion(postulacionId, verificacionId, file)
    await get().fetchVerificaciones(postulacionId)
  },
  confirmarVerificacion: async (postulacionId, verificacionId, data) => {
    await postulacionesService.confirmarVerificacion(postulacionId, verificacionId, data)
    await get().fetchVerificaciones(postulacionId)
  },

  fetchUsuarios: async () => set({ usuarios: await usuariosService.list() }),
  setUsuarioRol: async (id, rol) => {
    const usuario = await usuariosService.setRol(id, rol)
    set((s) => ({ usuarios: s.usuarios.map((u) => (u.id === id ? usuario : u)) }))
  },
  toggleUsuarioActivo: async (id, activo) => {
    const usuario = await usuariosService.setActivo(id, activo)
    set((s) => ({ usuarios: s.usuarios.map((u) => (u.id === id ? usuario : u)) }))
  },
}))
