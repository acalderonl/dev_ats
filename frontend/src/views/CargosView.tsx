import { useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import {
  Archive,
  ArchiveRestore,
  ChevronDown,
  ChevronRight,
  Plus,
  Trash2,
  Loader2,
  Settings,
  Users,
  Star,
  Building2,
  FolderTree,
  Sparkles,
} from 'lucide-react'
import { toast } from 'sonner'
import { departamentosService } from '@/services/departamentosService'
import { cargosService } from '@/services/cargosService'
import { Card } from '@/components/common/Card'
import { Badge } from '@/components/common/Badge'
import { Modal } from '@/components/common/Modal'
import { GestionCatalogoModal } from '@/components/catalogo/GestionCatalogoModal'
import { SelectorCompetencias } from '@/components/catalogo/SelectorCompetencias'
import {
  SelectorMultipleCatalogo,
  type FilaDeCatalogo,
} from '@/components/catalogo/SelectorMultipleCatalogo'
import { BarraExperiencia } from '@/components/catalogo/BarraExperiencia'
import { useDataStore } from '@/store/dataStore'
import { ApiError } from '@/lib/apiClient'
import { huboCambios } from '@/lib/formDirty'
import {
  EXPERIENCIA_TRAMOS,
  type Cargo,
  type CatalogoItem,
  type CatalogoTipo,
  type CompetenciaDelCargo,
  type Departamento,
  type EstadoEducacion,
  type ExperienciaRequerida,
} from '@/types'

const CATALOGO_TITULOS: Record<CatalogoTipo, string> = {
  'nombres-cargo': 'nombres de cargo',
  clasificaciones: 'clasificaciones',
  'niveles-educacion': 'niveles de educación',
  titulos: 'títulos',
  'areas-academicas': 'áreas académicas',
  'tipos-contrato': 'tipos de contrato',
}

/** Las actividades se reordenan al marcar favoritas, así que cada fila necesita una clave
 *  estable: con el índice, React reutilizaría el cuadro de texto equivocado. */
interface ActividadForm {
  id: string
  texto: string
  favorita: boolean
}

function actividadNueva(): ActividadForm {
  return { id: crypto.randomUUID(), texto: '', favorita: false }
}

/** Vuelca un cargo existente al formulario. Las actividades reciben su `id` local. */
function formDesdeCargo(cargo: Cargo) {
  return {
    nombre_id: cargo.nombre_id as number | null,
    departamento_id: cargo.departamento_id as number | null,
    tiene_personal_a_cargo: cargo.tiene_personal_a_cargo,
    clasificacion_id: cargo.clasificacion_id,
    mision: cargo.mision ?? '',
    actividades:
      cargo.actividades.length > 0
        ? cargo.actividades.map((a) => ({ id: crypto.randomUUID(), texto: a.texto, favorita: a.favorita }))
        : [actividadNueva()],
    niveles_educacion:
      cargo.niveles_educacion.length > 0
        ? cargo.niveles_educacion.map((n) => ({
            catalogo_id: n.nivel_id,
            estado: n.estado,
            requiere_documento: n.requiere_documento,
          }))
        : [filaVacia(true)],
    titulos: cargo.titulos.length > 0 ? cargo.titulos.map((t) => ({ catalogo_id: t.id })) : [filaVacia()],
    areas_academicas:
      cargo.areas_academicas.length > 0
        ? cargo.areas_academicas.map((a) => ({ catalogo_id: a.id }))
        : [filaVacia()],
    experiencia_requerida: cargo.experiencia_requerida,
    experiencia_empresas_similares: cargo.experiencia_empresas_similares,
    experiencia_cargos_similares: cargo.experiencia_cargos_similares,
    experiencia_interna_otros_cargos: cargo.experiencia_interna_otros_cargos,
    competencias: cargo.competencias,
  }
}

/** Fila vacía del selector múltiple; con estado solo para el nivel de educación. */
function filaVacia(conEstado = false): FilaDeCatalogo {
  return {
    catalogo_id: null,
    ...(conEstado ? { estado: 'completa' as EstadoEducacion, requiere_documento: false } : {}),
  }
}

const FORM_VACIO = {
  nombre_id: null as number | null,
  departamento_id: null as number | null,
  tiene_personal_a_cargo: false,
  clasificacion_id: null as number | null,
  mision: '',
  actividades: [actividadNueva()] as ActividadForm[],
  niveles_educacion: [filaVacia(true)] as FilaDeCatalogo[],
  titulos: [filaVacia()] as FilaDeCatalogo[],
  areas_academicas: [filaVacia()] as FilaDeCatalogo[],
  experiencia_requerida: null as ExperienciaRequerida | null,
  experiencia_empresas_similares: false,
  experiencia_cargos_similares: false,
  experiencia_interna_otros_cargos: false,
  competencias: [] as CompetenciaDelCargo[],
}

/** Las tres exigencias sueltas que acompañan al tramo de años (sección 7). */
const EXIGENCIAS_DE_EXPERIENCIA = [
  { campo: 'experiencia_empresas_similares', etiqueta: 'Experiencia en empresas similares' },
  { campo: 'experiencia_cargos_similares', etiqueta: 'Experiencia en cargos similares' },
  { campo: 'experiencia_interna_otros_cargos', etiqueta: 'Experiencia interna en otros cargos' },
] as const

function errorMessage(err: unknown): string {
  return err instanceof ApiError ? err.message : 'Ocurrió un error inesperado'
}

/** Cabecera numerada de cada bloque del formulario. */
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

/** Selector alimentado por un catálogo, con el engranaje que lo gestiona al lado. */
function SelectorDeCatalogo({
  label,
  requerido,
  valor,
  onChange,
  items,
  onGestionar,
}: {
  label: string
  requerido?: boolean
  valor: number | null
  onChange: (id: number | null) => void
  items: CatalogoItem[]
  onGestionar: () => void
}) {
  // Un elemento desactivado se sigue mostrando si es el que está seleccionado,
  // para no vaciar el campo en silencio.
  const visibles = items.filter((i) => i.activo || i.id === valor)

  return (
    <div>
      <label className="mb-1 block text-sm font-medium text-slate-700">
        {label} {requerido && <span className="text-red-500">*</span>}
      </label>
      <div className="flex gap-2">
        <select
          required={requerido}
          value={valor ?? ''}
          onChange={(e) => onChange(e.target.value ? Number(e.target.value) : null)}
          className="min-w-0 flex-1 rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-brand-500 focus:outline-none focus:ring-1 focus:ring-brand-500"
        >
          <option value="">Selecciona...</option>
          {visibles.map((i) => (
            <option key={i.id} value={i.id}>
              {i.nombre}
              {!i.activo ? ' (inactivo)' : ''}
            </option>
          ))}
        </select>
        <button
          type="button"
          onClick={onGestionar}
          title={`Gestionar ${label.toLowerCase()}`}
          className="shrink-0 rounded-lg border border-slate-300 px-3 text-slate-500 transition-colors hover:bg-slate-50 hover:text-brand-600"
        >
          <Settings size={16} />
        </button>
      </div>
      {visibles.length === 0 && (
        <p className="mt-1 text-xs text-amber-600">
          No hay opciones todavía: usa el engranaje para crear la primera.
        </p>
      )}
    </div>
  )
}

export function CargosView() {
  const { cargos, catalogos, fetchCargos, fetchCatalogo, createCargo, updateCargo, toggleCargoActivo } =
    useDataStore()

  const [loading, setLoading] = useState(true)
  const [guardando, setGuardando] = useState(false)
  const [pestana, setPestana] = useState<'activos' | 'inactivos'>('activos')
  // Recogidos por nombre de departamento: con pocos cargos no hace falta tocar nada,
  // pero con muchos departamentos la lista entera abierta obliga a hacer scroll para
  // llegar al que interesa.
  const [departamentosRecogidos, setDepartamentosRecogidos] = useState<Set<string>>(new Set())

  function alternarDepartamento(nombre: string) {
    setDepartamentosRecogidos((actuales) => {
      const siguiente = new Set(actuales)
      if (siguiente.has(nombre)) siguiente.delete(nombre)
      else siguiente.add(nombre)
      return siguiente
    })
  }
  const [showNewCargo, setShowNewCargo] = useState(false)
  /** Cargo que se está editando; `null` cuando el modal crea uno nuevo. */
  const [cargoEnEdicion, setCargoEnEdicion] = useState<Cargo | null>(null)
  const [gestionando, setGestionando] = useState<CatalogoTipo | null>(null)
  /** Cargo cuyo estado se va a cambiar, a la espera de confirmación. */
  const [cargoAConfirmar, setCargoAConfirmar] = useState<Cargo | null>(null)
  const [cambiandoEstado, setCambiandoEstado] = useState(false)
  const [generandoConIa, setGenerandoConIa] = useState(false)

  const [form, setForm] = useState(FORM_VACIO)
  // Lo que había al abrir el modal, para saber si hay algo que perder al cerrarlo.
  const [formInicial, setFormInicial] = useState(FORM_VACIO)

  const activos = useMemo(() => cargos.filter((c) => c.activo), [cargos])
  const inactivos = useMemo(() => cargos.filter((c) => !c.activo), [cargos])
  const visibles = pestana === 'activos' ? activos : inactivos

  // Los departamentos no viven en el store: solo los usa esta pantalla y la suya.
  const [departamentos, setDepartamentos] = useState<Departamento[]>([])
  useEffect(() => {
    departamentosService
      .list()
      .then(setDepartamentos)
      .catch((err) => toast.error(errorMessage(err)))
  }, [])
  const departamentosActivos = useMemo(() => departamentos.filter((d) => d.activo), [departamentos])

  /**
   * Los cargos agrupados por departamento, en el orden de la lista de departamentos
   * («Sin asignar» al final). Un cargo cuyo departamento no esté en la lista todavía
   * —recién creado en la otra pantalla— cae en un grupo con su propio nombre, no se
   * pierde.
   */
  const grupos = useMemo(() => {
    const porId = new Map<number, { nombre: string; cargos: Cargo[] }>()
    for (const d of departamentos) porId.set(d.id, { nombre: d.nombre, cargos: [] })
    for (const c of visibles) {
      if (!porId.has(c.departamento_id)) porId.set(c.departamento_id, { nombre: c.departamento, cargos: [] })
      porId.get(c.departamento_id)!.cargos.push(c)
    }
    return [...porId.values()].filter((g) => g.cargos.length > 0)
  }, [departamentos, visibles])

  useEffect(() => {
    Promise.all([
      fetchCargos(),
      fetchCatalogo('nombres-cargo'),
      fetchCatalogo('clasificaciones'),
      fetchCatalogo('niveles-educacion'),
      fetchCatalogo('titulos'),
      fetchCatalogo('areas-academicas'),
    ])
      .catch((err) => toast.error(errorMessage(err)))
      .finally(() => setLoading(false))
  }, [fetchCargos, fetchCatalogo])

  async function generarConIa() {
    if (!form.nombre_id) return toast.error('Elige primero el nombre del cargo')
    const nombreCargo = catalogos['nombres-cargo'].find((i) => i.id === form.nombre_id)?.nombre
    if (!nombreCargo) return
    setGenerandoConIa(true)
    try {
      const perfil = await cargosService.generarPerfil(nombreCargo)
      setForm((f) => ({
        ...f,
        mision: perfil.mision ?? f.mision,
        actividades:
          perfil.actividades.length > 0
            ? perfil.actividades.map((texto, i) => ({ id: crypto.randomUUID(), texto, favorita: i === 0 }))
            : f.actividades,
        experiencia_requerida: perfil.experiencia_requerida ?? f.experiencia_requerida,
      }))
      toast.success('Borrador generado: revísalo antes de guardar')
    } catch (err) {
      toast.error(errorMessage(err))
    } finally {
      setGenerandoConIa(false)
    }
  }

  async function handleCreateCargo(e: React.FormEvent) {
    e.preventDefault()
    if (!form.nombre_id) {
      toast.error('Elige el nombre del cargo')
      return
    }
    if (!form.departamento_id) {
      toast.error('Elige el departamento: todo cargo pertenece a uno')
      return
    }
    setGuardando(true)
    const datos = {
      nombre_id: form.nombre_id,
      departamento_id: form.departamento_id,
      tiene_personal_a_cargo: form.tiene_personal_a_cargo,
      clasificacion_id: form.clasificacion_id,
      mision: form.mision.trim() || null,
      // El `id` local no viaja: solo sirve para que React identifique cada fila.
      actividades: form.actividades.map(({ texto, favorita }) => ({ texto, favorita })),
      // Las filas sin elegir no viajan: el formulario siempre muestra una vacía al final.
      niveles_educacion: form.niveles_educacion
        .filter((f) => f.catalogo_id !== null)
        .map((f) => ({
          nivel_id: f.catalogo_id as number,
          estado: f.estado ?? 'completa',
          requiere_documento: f.requiere_documento ?? false,
        })),
      titulos_ids: form.titulos.filter((f) => f.catalogo_id !== null).map((f) => f.catalogo_id as number),
      areas_academicas_ids: form.areas_academicas
        .filter((f) => f.catalogo_id !== null)
        .map((f) => f.catalogo_id as number),
      experiencia_requerida: form.experiencia_requerida,
      experiencia_empresas_similares: form.experiencia_empresas_similares,
      experiencia_cargos_similares: form.experiencia_cargos_similares,
      experiencia_interna_otros_cargos: form.experiencia_interna_otros_cargos,
      competencias: form.competencias.map(({ competencia_id, requerido, deseado }) => ({
        competencia_id,
        requerido,
        deseado,
      })),
    }
    try {
      if (cargoEnEdicion) {
        await updateCargo(cargoEnEdicion.id, datos)
        toast.success('Cargo actualizado')
      } else {
        await createCargo(datos)
        toast.success('Cargo creado correctamente')
      }
      setForm(FORM_VACIO)
      setCargoEnEdicion(null)
      setShowNewCargo(false)
    } catch (err) {
      toast.error(errorMessage(err))
    } finally {
      setGuardando(false)
    }
  }

  function cambiarActividad(id: string, texto: string) {
    setForm((f) => ({
      ...f,
      actividades: f.actividades.map((a) => (a.id === id ? { ...a, texto } : a)),
    }))
  }

  /** Marcar como favorita sube la actividad al principio; desmarcarla la devuelve abajo. */
  function alternarFavorita(id: string) {
    setForm((f) => {
      const cambiadas = f.actividades.map((a) => (a.id === id ? { ...a, favorita: !a.favorita } : a))
      // `sort` de JavaScript es estable: dentro de cada grupo se conserva el orden actual.
      return { ...f, actividades: [...cambiadas].sort((a, b) => Number(b.favorita) - Number(a.favorita)) }
    })
  }

  function agregarActividad() {
    setForm((f) => ({ ...f, actividades: [...f.actividades, actividadNueva()] }))
  }

  function quitarActividad(id: string) {
    setForm((f) => {
      const restantes = f.actividades.filter((a) => a.id !== id)
      return { ...f, actividades: restantes.length > 0 ? restantes : [actividadNueva()] }
    })
  }

  function abrirNuevo() {
    setCargoEnEdicion(null)
    setForm(FORM_VACIO)
    setFormInicial(FORM_VACIO)
    setShowNewCargo(true)
  }

  function abrirEdicion(cargo: Cargo) {
    const datos = formDesdeCargo(cargo)
    setCargoEnEdicion(cargo)
    setForm(datos)
    setFormInicial(datos)
    setShowNewCargo(true)
  }

  async function confirmarCambioDeEstado() {
    if (!cargoAConfirmar) return
    setCambiandoEstado(true)
    try {
      await toggleCargoActivo(cargoAConfirmar.id)
      toast.success(cargoAConfirmar.activo ? 'Cargo archivado' : 'Cargo reactivado')
      setCargoAConfirmar(null)
    } catch (err) {
      toast.error(errorMessage(err))
    } finally {
      setCambiandoEstado(false)
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold text-slate-900">Cargos</h1>
          <p className="text-sm text-slate-500">
            Descriptivos de puesto. Pulsa el estado de un cargo para archivarlo o reactivarlo.
          </p>
        </div>
        <div className="flex items-center gap-2">
          {/* Departamentos no es su propio módulo grande: es dónde se organizan los
              cargos. Vive como botón aquí, no como entrada aparte en el menú lateral. */}
          <Link
            to="/departamentos"
            className="flex items-center gap-2 rounded-lg border border-slate-300 px-4 py-2 text-sm font-medium text-slate-600 hover:bg-slate-50"
          >
            <FolderTree size={16} /> Departamentos
          </Link>
          {/* En Inactivos no hay nada que crear: lo que se hace ahí es reactivar. */}
          {pestana === 'activos' && (
            <button
              onClick={abrirNuevo}
              className="flex items-center gap-2 rounded-lg bg-brand-600 px-4 py-2 text-sm font-medium text-white hover:bg-brand-700"
            >
              <Plus size={16} /> Nuevo Cargo
            </button>
          )}
        </div>
      </div>

      <div className="flex gap-1 border-b border-slate-200">
        {(
          [
            ['activos', `Activos (${activos.length})`],
            ['inactivos', `Inactivos (${inactivos.length})`],
          ] as const
        ).map(([valor, etiqueta]) => (
          <button
            key={valor}
            onClick={() => setPestana(valor)}
            className={`-mb-px border-b-2 px-4 py-2 text-sm font-medium transition-colors ${
              pestana === valor
                ? 'border-brand-600 text-brand-700'
                : 'border-transparent text-slate-500 hover:text-slate-700'
            }`}
          >
            {etiqueta}
          </button>
        ))}
      </div>

      {loading ? (
        <div className="flex justify-center py-12 text-slate-400">
          <Loader2 className="animate-spin" size={24} />
        </div>
      ) : visibles.length === 0 ? (
        <Card className="p-10">
          <p className="text-center text-sm text-slate-500">
            {pestana === 'activos'
              ? 'No hay cargos activos. Crea uno o reactiva alguno de los inactivos.'
              : 'No hay cargos inactivos. Los que desactives aparecerán aquí.'}
          </p>
        </Card>
      ) : (
        /* Contenido por departamentos: un bloque por cada uno, con sus cargos dentro.
           Se puede recoger para no tener que bajar por todos para llegar al que
           interesa. */
        grupos.map((grupo) => {
          const recogido = departamentosRecogidos.has(grupo.nombre)
          return (
          <section key={grupo.nombre} className="space-y-3">
            <button
              type="button"
              onClick={() => alternarDepartamento(grupo.nombre)}
              className="flex w-full items-center gap-2 text-left text-sm font-semibold text-slate-700 hover:text-slate-900"
            >
              {recogido ? (
                <ChevronRight size={15} className="shrink-0 text-slate-400" />
              ) : (
                <ChevronDown size={15} className="shrink-0 text-slate-400" />
              )}
              <Building2 size={15} className="text-slate-400" />
              {grupo.nombre}
              <span className="rounded-full bg-slate-100 px-2 py-0.5 text-xs font-medium text-slate-500">
                {grupo.cargos.length}
              </span>
            </button>
        {!recogido && (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {grupo.cargos.map((cargo) => (
            <Card
              key={cargo.id}
              className="flex flex-col justify-between overflow-hidden p-0 transition-shadow hover:border-brand-300 hover:shadow-md"
            >
              <div
                role="button"
                tabIndex={0}
                onClick={() => abrirEdicion(cargo)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault()
                    abrirEdicion(cargo)
                  }
                }}
                title="Abrir para ver o modificar este cargo"
                className="cursor-pointer p-4 focus:outline-none focus:ring-2 focus:ring-inset focus:ring-brand-400"
              >
                <div className="flex items-start justify-between gap-2">
                  <h3 className="font-medium text-slate-900">{cargo.nombre}</h3>
                  <span
                    className={`shrink-0 rounded-full px-2.5 py-0.5 text-xs font-medium ${
                      cargo.activo ? 'bg-emerald-100 text-emerald-700' : 'bg-slate-100 text-slate-700'
                    }`}
                  >
                    {cargo.activo ? 'Activo' : 'Inactivo'}
                  </span>
                </div>
                <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                  {cargo.clasificacion && <Badge tone="slate">{cargo.clasificacion}</Badge>}
                  {cargo.tiene_personal_a_cargo && (
                    <Badge tone="purple">
                      <Users size={11} className="mr-1 inline" />
                      Personal a cargo
                    </Badge>
                  )}
                </div>
                {cargo.mision && <p className="mt-2 line-clamp-3 text-sm text-slate-600">{cargo.mision}</p>}
                <p className="mt-2 text-xs text-slate-400">
                  {cargo.actividades.length} actividad{cargo.actividades.length === 1 ? '' : 'es'}
                  {cargo.competencias.length > 0 && ` · ${cargo.competencias.length} competencias`}
                  {cargo.experiencia_requerida &&
                    ` · ${EXPERIENCIA_TRAMOS.find((t) => t.valor === cargo.experiencia_requerida)?.etiqueta}`}
                </p>
              </div>

              <div className="flex justify-end border-t border-slate-100 bg-slate-50 px-4 py-2.5">
                <button
                  type="button"
                  onClick={() => setCargoAConfirmar(cargo)}
                  className="flex items-center gap-1.5 rounded-md border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-600 shadow-sm transition-colors hover:border-slate-300 hover:text-slate-900"
                >
                  {cargo.activo ? <Archive size={13} /> : <ArchiveRestore size={13} />}
                  {cargo.activo ? 'Archivar' : 'Reactivar'}
                </button>
              </div>
            </Card>
          ))}
        </div>
        )}
          </section>
          )
        })
      )}

      {/* ---------- Nuevo cargo ---------- */}
      <Modal
        open={showNewCargo}
        onClose={() => {
          setShowNewCargo(false)
          setCargoEnEdicion(null)
        }}
        title={cargoEnEdicion ? `Editar: ${cargoEnEdicion.nombre}` : 'Nuevo Cargo'}
        wide
        confirmarCierre={
          huboCambios(form, formInicial) && 'Se perderá lo que hayas escrito en las siete secciones.'
        }
      >
        <form onSubmit={handleCreateCargo} className="space-y-6">
          <Seccion numero={1} titulo="Identificación del puesto">
            <SelectorDeCatalogo
              label="Nombre del cargo"
              requerido
              valor={form.nombre_id}
              onChange={(id) => setForm({ ...form, nombre_id: id })}
              items={catalogos['nombres-cargo']}
              onGestionar={() => setGestionando('nombres-cargo')}
            />
            <button
              type="button"
              onClick={generarConIa}
              disabled={!form.nombre_id || generandoConIa}
              title="Genera un borrador de misión, actividades y experiencia con IA, a partir del nombre del cargo"
              className="flex items-center gap-1.5 self-start rounded-lg border border-brand-200 bg-brand-50 px-3 py-1.5 text-xs font-medium text-brand-700 hover:border-brand-300 hover:bg-brand-100 disabled:cursor-not-allowed disabled:opacity-50"
            >
              {generandoConIa ? <Loader2 size={13} className="animate-spin" /> : <Sparkles size={13} />}
              Generar misión, actividades y experiencia con IA
            </button>

            <div>
              <div className="mb-1 flex items-center justify-between">
                <label className="text-sm font-medium text-slate-700">
                  Departamento <span className="text-red-500">*</span>
                </label>
                {/* Se administran en su propia pantalla, no con el engranaje: tienen
                    descripción y cargos colgando, y desactivar uno mueve cargos. */}
                <Link
                  to="/departamentos"
                  className="flex items-center gap-1 text-xs font-medium text-brand-600 hover:underline"
                >
                  <Building2 size={12} /> Administrar
                </Link>
              </div>
              <select
                required
                value={form.departamento_id ?? ''}
                onChange={(e) => setForm({ ...form, departamento_id: e.target.value ? Number(e.target.value) : null })}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-brand-500 focus:outline-none focus:ring-1 focus:ring-brand-500"
              >
                <option value="">Selecciona...</option>
                {departamentosActivos.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.nombre}
                  </option>
                ))}
              </select>
              <p className="mt-1 text-xs text-slate-500">
                Dónde está el puesto en la institución. No es lo mismo que la clasificación.
              </p>
            </div>

            <label className="flex cursor-pointer items-center gap-2.5 rounded-lg border border-slate-200 px-3 py-2.5">
              <input
                type="checkbox"
                checked={form.tiene_personal_a_cargo}
                onChange={(e) => setForm({ ...form, tiene_personal_a_cargo: e.target.checked })}
                className="h-4 w-4 rounded border-slate-300 text-brand-600 focus:ring-brand-500"
              />
              <span className="text-sm text-slate-700">¿Tiene personal a cargo?</span>
            </label>

            <SelectorDeCatalogo
              label="Clasificación"
              valor={form.clasificacion_id}
              onChange={(id) => setForm({ ...form, clasificacion_id: id })}
              items={catalogos.clasificaciones}
              onGestionar={() => setGestionando('clasificaciones')}
            />
          </Seccion>

          <Seccion numero={2} titulo="Misión del cargo">
            <textarea
              value={form.mision}
              onChange={(e) => setForm({ ...form, mision: e.target.value })}
              rows={5}
              placeholder="¿Para qué existe este puesto? Describe en pocas líneas su propósito dentro de la organización."
              className="w-full resize-y rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-brand-500 focus:outline-none focus:ring-1 focus:ring-brand-500"
            />
          </Seccion>

          <Seccion numero={3} titulo="Actividades del cargo">
            <div className="overflow-hidden rounded-lg border border-slate-300">
              {form.actividades.map((actividad, i) => (
                <div
                  key={actividad.id}
                  className={`flex items-stretch border-b border-slate-200 last:border-b-0 ${
                    actividad.favorita ? 'bg-amber-50/60' : ''
                  }`}
                >
                  <span className="flex w-9 shrink-0 justify-center bg-slate-50 pt-2.5 text-xs font-semibold text-slate-400">
                    {i + 1}
                  </span>
                  <textarea
                    value={actividad.texto}
                    onChange={(e) => cambiarActividad(actividad.id, e.target.value)}
                    rows={2}
                    placeholder="Describe la actividad..."
                    className="min-w-0 flex-1 resize-y border-0 bg-transparent px-3 py-2 text-sm focus:outline-none focus:ring-1 focus:ring-inset focus:ring-brand-500"
                  />
                  <button
                    type="button"
                    onClick={() => alternarFavorita(actividad.id)}
                    title={actividad.favorita ? 'Quitar de destacadas' : 'Destacar: sube al principio'}
                    aria-pressed={actividad.favorita}
                    className={`shrink-0 px-2.5 transition-colors ${
                      actividad.favorita
                        ? 'text-amber-500 hover:text-amber-600'
                        : 'text-slate-300 hover:bg-amber-50 hover:text-amber-500'
                    }`}
                  >
                    <Star size={15} fill={actividad.favorita ? 'currentColor' : 'none'} />
                  </button>
                  <button
                    type="button"
                    onClick={() => quitarActividad(actividad.id)}
                    title="Quitar actividad"
                    className="shrink-0 px-3 text-slate-300 transition-colors hover:bg-red-50 hover:text-red-600"
                  >
                    <Trash2 size={15} />
                  </button>
                </div>
              ))}
              <button
                type="button"
                onClick={agregarActividad}
                className="flex w-full items-center justify-center gap-1.5 border-t border-dashed border-slate-300 bg-slate-50 py-2.5 text-xs font-medium text-brand-600 transition-colors hover:bg-brand-50"
              >
                <Plus size={14} /> Agregar actividad
              </button>
            </div>
            <p className="text-xs text-slate-400">
              La estrella destaca una actividad y la sube al principio. Las vacías no se guardan:
              puedes dejar filas de sobra sin problema.
            </p>
          </Seccion>

          <Seccion numero={4} titulo="Educación formal requerida">
            <SelectorMultipleCatalogo
              label="Nivel de educación formal"
              filas={form.niveles_educacion}
              onChange={(filas) => setForm((f) => ({ ...f, niveles_educacion: filas }))}
              items={catalogos['niveles-educacion']}
              onGestionar={() => setGestionando('niveles-educacion')}
              conEstado
              conDocumentoObligatorio
              textoAgregar="Agregar otro nivel"
            />

            <SelectorMultipleCatalogo
              label="Título requerido"
              filas={form.titulos}
              onChange={(filas) => setForm((f) => ({ ...f, titulos: filas }))}
              items={catalogos.titulos}
              onGestionar={() => setGestionando('titulos')}
              textoAgregar="Agregar otro título"
            />

            <SelectorMultipleCatalogo
              label="Área académica de especialización"
              filas={form.areas_academicas}
              onChange={(filas) => setForm((f) => ({ ...f, areas_academicas: filas }))}
              items={catalogos['areas-academicas']}
              onGestionar={() => setGestionando('areas-academicas')}
              textoAgregar="Agregar otra área"
            />
          </Seccion>

          <Seccion numero={5} titulo="Formación">
            <SelectorCompetencias
              tipo="academico"
              etiqueta="Conocimientos académicos"
              placeholder="Ej. Contabilidad de costos, SQL, Normas NIIF..."
              clasificacionActual={form.clasificacion_id}
              seleccionadas={form.competencias.filter((c) => c.tipo === 'academico')}
              onChange={(academicos) =>
                setForm((f) => ({
                  ...f,
                  competencias: [...f.competencias.filter((c) => c.tipo !== 'academico'), ...academicos],
                }))
              }
            />
          </Seccion>

          <Seccion numero={6} titulo="Habilidades blandas">
            <SelectorCompetencias
              tipo="blanda"
              etiqueta="Destrezas y habilidades"
              placeholder="Ej. Trabajo en equipo, Comunicación efectiva..."
              clasificacionActual={form.clasificacion_id}
              seleccionadas={form.competencias.filter((c) => c.tipo === 'blanda')}
              onChange={(blandas) =>
                setForm((f) => ({
                  ...f,
                  competencias: [...f.competencias.filter((c) => c.tipo !== 'blanda'), ...blandas],
                }))
              }
            />
          </Seccion>

          <Seccion numero={7} titulo="Experiencia requerida">
            <BarraExperiencia
              valor={form.experiencia_requerida}
              onChange={(valor) => setForm((f) => ({ ...f, experiencia_requerida: valor }))}
            />

            <div className="overflow-hidden rounded-lg border border-slate-200">
              {EXIGENCIAS_DE_EXPERIENCIA.map(({ campo, etiqueta }) => (
                <label
                  key={campo}
                  className="flex cursor-pointer items-center gap-2.5 border-b border-slate-100 px-3 py-2.5 last:border-b-0 hover:bg-slate-50"
                >
                  <input
                    type="checkbox"
                    checked={form[campo]}
                    onChange={(e) => setForm((f) => ({ ...f, [campo]: e.target.checked }))}
                    className="h-4 w-4 rounded border-slate-300 text-brand-600 focus:ring-brand-500"
                  />
                  <span className="text-sm text-slate-700">{etiqueta}</span>
                </label>
              ))}
            </div>
          </Seccion>

          <button
            type="submit"
            disabled={guardando}
            className="flex w-full items-center justify-center gap-2 rounded-lg bg-brand-600 py-2.5 text-sm font-medium text-white hover:bg-brand-700 disabled:opacity-60"
          >
            {guardando && <Loader2 size={15} className="animate-spin" />}
            {cargoEnEdicion ? 'Guardar cambios' : 'Crear Cargo'}
          </button>
        </form>
      </Modal>

      {/* Hermano del modal anterior, no hijo: así se dibuja encima sin pelear por el z-index. */}
      <GestionCatalogoModal
        tipo={gestionando ?? 'nombres-cargo'}
        titulo={gestionando ? CATALOGO_TITULOS[gestionando] : ''}
        abierto={gestionando !== null}
        onClose={() => setGestionando(null)}
        onItemCreado={(id) => {
          // Si el campo estaba vacío, se selecciona lo recién creado.
          if (gestionando === 'nombres-cargo' && !form.nombre_id) setForm((f) => ({ ...f, nombre_id: id }))
          if (gestionando === 'clasificaciones' && !form.clasificacion_id)
            setForm((f) => ({ ...f, clasificacion_id: id }))
        }}
      />

      {/* ---------- Confirmar activar / desactivar ---------- */}
      <Modal
        open={cargoAConfirmar !== null}
        onClose={() => setCargoAConfirmar(null)}
        title={cargoAConfirmar?.activo ? 'Archivar cargo' : 'Reactivar cargo'}
      >
        <div className="space-y-5">
          <p className="text-sm text-slate-600">
            {cargoAConfirmar?.activo ? (
              <>
                ¿Seguro que quieres archivar <strong>{cargoAConfirmar?.nombre}</strong>? Pasará a
                la pestaña <strong>Inactivos</strong> y dejará de ofrecerse al crear vacantes
                nuevas. <strong>No se borra</strong>: las vacantes que ya lo usan no se tocan, y
                puedes reactivarlo cuando quieras.
              </>
            ) : (
              <>
                ¿Seguro que quieres reactivar <strong>{cargoAConfirmar?.nombre}</strong>? Volverá a la
                pestaña <strong>Activos</strong> y estará disponible al crear vacantes.
              </>
            )}
          </p>
          <div className="flex gap-2">
            <button
              type="button"
              onClick={() => setCargoAConfirmar(null)}
              className="flex-1 rounded-lg border border-slate-300 py-2.5 text-sm font-medium text-slate-600 hover:bg-slate-50"
            >
              Cancelar
            </button>
            <button
              type="button"
              onClick={confirmarCambioDeEstado}
              disabled={cambiandoEstado}
              className={`flex flex-1 items-center justify-center gap-2 rounded-lg py-2.5 text-sm font-medium text-white disabled:opacity-60 ${
                cargoAConfirmar?.activo
                  ? 'bg-red-600 hover:bg-red-700'
                  : 'bg-brand-600 hover:bg-brand-700'
              }`}
            >
              {cambiandoEstado && <Loader2 size={15} className="animate-spin" />}
              Sí
            </button>
          </div>
        </div>
      </Modal>
    </div>
  )
}
