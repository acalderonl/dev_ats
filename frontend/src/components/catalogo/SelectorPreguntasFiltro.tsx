import { useEffect, useId, useRef, useState } from 'react'
import { AlertTriangle, Check, Loader2, Pencil, Plus, Trash2, X } from 'lucide-react'
import { toast } from 'sonner'
import { cargosService } from '@/services/cargosService'
import { preguntasFiltroService } from '@/services/preguntasFiltroService'
import { ApiError } from '@/lib/apiClient'
import type { PreguntaFiltro, TipoRespuesta } from '@/types'

function errorMessage(err: unknown): string {
  return err instanceof ApiError ? err.message : 'Ocurrió un error inesperado'
}

/** A partir de aquí dos preguntas se parecen lo bastante como para avisar antes de crear otra. */
const UMBRAL_AVISO = 0.55

const TIPOS_DE_RESPUESTA: { valor: TipoRespuesta; etiqueta: string }[] = [
  { valor: 'texto', etiqueta: 'Texto libre' },
  { valor: 'numero', etiqueta: 'Numérica' },
  { valor: 'booleano', etiqueta: 'Sí / No' },
  { valor: 'unica', etiqueta: 'Opción única' },
  { valor: 'multiple', etiqueta: 'Opción múltiple' },
]

const NECESITA_OPCIONES: TipoRespuesta[] = ['unica', 'multiple']

/** En qué tipos tiene sentido marcar cuál es la respuesta ideal: en texto libre y
 * numérica no hay una "correcta" que elegir de una lista, así que ahí no se
 * pregunta. Esto es solo dato para un proceso interno futuro (la pipeline): al
 * postulante nunca se le dice si acertó o no, esto no es un examen. */
const ADMITE_RESPUESTA_CORRECTA: TipoRespuesta[] = ['booleano', 'unica', 'multiple']

interface FormularioPF {
  pregunta: string
  tipo_respuesta: TipoRespuesta
  /** Una por casilla, no separadas por coma: así una opción puede llevar una coma
   * adentro sin romperse en dos. */
  opciones: string[]
  categoria: string
  es_eliminatoria: boolean
  respuesta_correcta: string
}

const PREGUNTA_NUEVA_INICIAL: FormularioPF = {
  pregunta: '',
  tipo_respuesta: 'texto',
  opciones: [],
  categoria: '',
  es_eliminatoria: false,
  respuesta_correcta: '',
}

function formularioDesdePregunta(p: PreguntaFiltro): FormularioPF {
  return {
    pregunta: p.pregunta,
    tipo_respuesta: p.tipo_respuesta,
    opciones: p.opciones ?? [],
    categoria: p.categoria ?? '',
    es_eliminatoria: p.es_eliminatoria,
    respuesta_correcta: p.respuesta_correcta ?? '',
  }
}

/** El control para marcar la respuesta ideal, con la forma que corresponde al tipo:
 * Sí/No es un par de botones, opción única un radio por alternativa, y opción
 * múltiple un checklist (puede haber más de una respuesta válida). */
function RespuestaCorrecta({
  valor,
  onChange,
}: {
  valor: FormularioPF
  onChange: (cambios: Partial<FormularioPF>) => void
}) {
  const nombreDeGrupo = useId()
  const opciones = valor.opciones.map((o) => o.trim()).filter(Boolean)
  const seleccionMultiple = valor.respuesta_correcta ? valor.respuesta_correcta.split(', ').filter(Boolean) : []

  function alternarOpcionMultiple(opcion: string) {
    const siguiente = seleccionMultiple.includes(opcion)
      ? seleccionMultiple.filter((o) => o !== opcion)
      : [...seleccionMultiple, opcion]
    onChange({ respuesta_correcta: siguiente.join(', ') })
  }

  return (
    <div>
      <label className="mb-1 block text-xs font-medium text-slate-700">Respuesta correcta</label>

      {valor.tipo_respuesta === 'booleano' && (
        <div className="flex gap-2">
          {['Sí', 'No'].map((opcion) => (
            <button
              key={opcion}
              type="button"
              onClick={() => onChange({ respuesta_correcta: opcion })}
              className={`flex-1 rounded-lg border px-3 py-2 text-sm font-medium transition-colors ${
                valor.respuesta_correcta === opcion
                  ? 'border-brand-500 bg-brand-50 text-brand-700'
                  : 'border-slate-300 text-slate-600 hover:bg-slate-50'
              }`}
            >
              {opcion}
            </button>
          ))}
        </div>
      )}

      {valor.tipo_respuesta === 'unica' &&
        (opciones.length === 0 ? (
          <p className="text-xs text-slate-400">Agrega las opciones arriba primero.</p>
        ) : (
          <div className="space-y-1.5">
            {opciones.map((o) => (
              <label key={o} className="flex cursor-pointer items-center gap-2 text-sm text-slate-700">
                <input
                  type="radio"
                  name={nombreDeGrupo}
                  checked={valor.respuesta_correcta === o}
                  onChange={() => onChange({ respuesta_correcta: o })}
                  className="h-4 w-4 border-slate-300 text-brand-600 focus:ring-brand-500"
                />
                {o}
              </label>
            ))}
          </div>
        ))}

      {valor.tipo_respuesta === 'multiple' &&
        (opciones.length === 0 ? (
          <p className="text-xs text-slate-400">Agrega las opciones arriba primero.</p>
        ) : (
          <div className="space-y-1.5">
            <p className="text-xs text-slate-400">Puede haber más de una respuesta válida.</p>
            {opciones.map((o) => (
              <label key={o} className="flex cursor-pointer items-center gap-2 text-sm text-slate-700">
                <input
                  type="checkbox"
                  checked={seleccionMultiple.includes(o)}
                  onChange={() => alternarOpcionMultiple(o)}
                  className="h-4 w-4 rounded border-slate-300 text-brand-600 focus:ring-brand-500"
                />
                {o}
              </label>
            ))}
          </div>
        ))}
    </div>
  )
}

/** Los campos compartidos entre "crear" y "editar": son el mismo formulario, solo
 * cambia qué pasa al guardar. */
function CamposDePregunta({
  valor,
  onChange,
  categoriasExistentes,
}: {
  valor: FormularioPF
  onChange: (cambios: Partial<FormularioPF>) => void
  /** Las que ya se usan en el catálogo: se elige entre ellas, igual que la
   * clasificación de un cargo, en vez de escribir el nombre cada vez. */
  categoriasExistentes: string[]
}) {
  // Si la categoría actual no está en la lista (una recién creada, o una pregunta
  // que ya la traía así), se parte mostrando el campo para escribirla, no el
  // desplegable: si no, parecería que la categoría se perdió.
  const [categoriaNueva, setCategoriaNueva] = useState(
    () => Boolean(valor.categoria) && !categoriasExistentes.includes(valor.categoria)
  )

  return (
    <>
      <div>
        <label className="mb-1 block text-xs font-medium text-slate-700">Pregunta</label>
        <input
          value={valor.pregunta}
          onChange={(e) => onChange({ pregunta: e.target.value })}
          className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-brand-500 focus:outline-none focus:ring-1 focus:ring-brand-500"
        />
      </div>

      <div>
        <label className="mb-1 block text-xs font-medium text-slate-700">Categoría</label>
        {categoriaNueva ? (
          <div className="flex gap-2">
            <input
              value={valor.categoria}
              onChange={(e) => onChange({ categoria: e.target.value })}
              placeholder="Nombre de la categoría"
              className="min-w-0 flex-1 rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-brand-500 focus:outline-none focus:ring-1 focus:ring-brand-500"
            />
            {categoriasExistentes.length > 0 && (
              <button
                type="button"
                onClick={() => {
                  setCategoriaNueva(false)
                  onChange({ categoria: categoriasExistentes[0] })
                }}
                className="shrink-0 whitespace-nowrap text-xs font-medium text-brand-600 hover:underline"
              >
                Elegir existente
              </button>
            )}
          </div>
        ) : (
          <div className="flex gap-2">
            <select
              value={valor.categoria}
              onChange={(e) => onChange({ categoria: e.target.value })}
              className="min-w-0 flex-1 rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-brand-500 focus:outline-none focus:ring-1 focus:ring-brand-500"
            >
              <option value="">Selecciona...</option>
              {categoriasExistentes.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
            <button
              type="button"
              onClick={() => {
                setCategoriaNueva(true)
                onChange({ categoria: '' })
              }}
              className="shrink-0 whitespace-nowrap text-xs font-medium text-brand-600 hover:underline"
            >
              + Nueva
            </button>
          </div>
        )}
      </div>

      <div>
        <label className="mb-1 block text-xs font-medium text-slate-700">Tipo de respuesta</label>
        <select
          value={valor.tipo_respuesta}
          onChange={(e) => {
            const tipo = e.target.value as TipoRespuesta
            // Al cambiar a un tipo sin respuesta correcta (texto o numérica), se
            // limpia lo que hubiera: si no, quedaría guardado algo que ya no se ve
            // ni tiene con qué compararse.
            onChange(
              ADMITE_RESPUESTA_CORRECTA.includes(tipo)
                ? { tipo_respuesta: tipo }
                : { tipo_respuesta: tipo, es_eliminatoria: false, respuesta_correcta: '' }
            )
          }}
          className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-brand-500 focus:outline-none focus:ring-1 focus:ring-brand-500"
        >
          {TIPOS_DE_RESPUESTA.map((t) => (
            <option key={t.valor} value={t.valor}>
              {t.etiqueta}
            </option>
          ))}
        </select>
      </div>

      {NECESITA_OPCIONES.includes(valor.tipo_respuesta) && (
        <div>
          <label className="mb-1 block text-xs font-medium text-slate-700">Opciones</label>
          <div className="space-y-1.5">
            {valor.opciones.map((opcion, i) => (
              <div key={i} className="flex items-center gap-1.5">
                <input
                  value={opcion}
                  onChange={(e) =>
                    onChange({ opciones: valor.opciones.map((o, idx) => (idx === i ? e.target.value : o)) })
                  }
                  placeholder={`Opción ${i + 1}`}
                  className="min-w-0 flex-1 rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-brand-500 focus:outline-none focus:ring-1 focus:ring-brand-500"
                />
                <button
                  type="button"
                  onClick={() => onChange({ opciones: valor.opciones.filter((_, idx) => idx !== i) })}
                  title="Quitar esta opción"
                  className="shrink-0 rounded-md p-1.5 text-slate-400 hover:bg-red-50 hover:text-red-600"
                >
                  <X size={14} />
                </button>
              </div>
            ))}
            <button
              type="button"
              onClick={() => onChange({ opciones: [...valor.opciones, ''] })}
              className="flex w-full items-center justify-center gap-1.5 rounded-lg border border-dashed border-slate-300 py-1.5 text-xs text-slate-500 hover:border-brand-400 hover:text-brand-600"
            >
              <Plus size={13} /> Agregar opción
            </button>
          </div>
        </div>
      )}

      {ADMITE_RESPUESTA_CORRECTA.includes(valor.tipo_respuesta) && (
        <>
          <label className="flex cursor-pointer items-center gap-2 text-xs text-slate-600">
            <input
              type="checkbox"
              checked={valor.es_eliminatoria}
              onChange={(e) => onChange({ es_eliminatoria: e.target.checked })}
              className="h-3.5 w-3.5 rounded border-slate-300 text-brand-600 focus:ring-brand-500"
            />
            Es eliminatoria: marca cuál es la respuesta ideal
          </label>
          <p className="-mt-2 text-xs text-slate-400">
            Es un dato para un proceso interno que viene más adelante: al postulante nunca se le dice
            si acertó, esto no se le muestra como examen.
          </p>

          {valor.es_eliminatoria && (
            <RespuestaCorrecta valor={valor} onChange={onChange} />
          )}
        </>
      )}
    </>
  )
}

/**
 * Preguntas filtro de un cargo: buscador con sugerencias (igual que las competencias)
 * más un formulario para crear una nueva cuando ninguna existente sirve.
 *
 * Se atan directo al cargo (`cargoId`) en cuanto se eligen o se crean: a diferencia de
 * competencias, esto no espera a que se guarde el formulario de la vacante, porque el
 * cargo ya existe de antes (se elige en la sección 1) y lo que se construye aquí es
 * reutilizable para la próxima vacante de ese mismo cargo.
 *
 * Editar una pregunta cambia el catálogo compartido, no una copia de este cargo: el
 * cambio se ve también en los demás cargos que la usan. Un cargo con una vacante ya
 * activa la sigue leyendo en vivo (el enlace de postular no guarda una copia), así
 * que el cambio llega solo, sin tener que volver a convocar.
 */
export function SelectorPreguntasFiltro({ cargoId }: { cargoId: number }) {
  const [atadas, setAtadas] = useState<PreguntaFiltro[]>([])
  const [cargandoAtadas, setCargandoAtadas] = useState(true)
  const [texto, setTexto] = useState('')
  const [sugerencias, setSugerencias] = useState<PreguntaFiltro[]>([])
  const [buscando, setBuscando] = useState(false)
  const [creandoNueva, setCreandoNueva] = useState(false)
  const [nueva, setNueva] = useState<FormularioPF>(PREGUNTA_NUEVA_INICIAL)
  const [guardandoNueva, setGuardandoNueva] = useState(false)
  const [atandoId, setAtandoId] = useState<number | null>(null)
  const [quitandoId, setQuitandoId] = useState<number | null>(null)
  const [editandoId, setEditandoId] = useState<number | null>(null)
  const [edicion, setEdicion] = useState<FormularioPF>(PREGUNTA_NUEVA_INICIAL)
  const [guardandoEdicion, setGuardandoEdicion] = useState(false)
  const [categoriasExistentes, setCategoriasExistentes] = useState<string[]>([])
  const contenedor = useRef<HTMLDivElement>(null)

  useEffect(() => {
    preguntasFiltroService
      .categorias()
      .then(setCategoriasExistentes)
      .catch((err) => toast.error(errorMessage(err)))
  }, [])

  useEffect(() => {
    let vigente = true
    setCargandoAtadas(true)
    cargosService
      .listarPreguntasFiltro(cargoId)
      .then((datos) => {
        if (vigente) setAtadas(datos)
      })
      .catch((err) => toast.error(errorMessage(err)))
      .finally(() => {
        if (vigente) setCargandoAtadas(false)
      })
    return () => {
      vigente = false
    }
  }, [cargoId])

  useEffect(() => {
    if (!texto.trim()) {
      setSugerencias([])
      return
    }
    setBuscando(true)
    const temporizador = setTimeout(() => {
      preguntasFiltroService
        .buscar(texto)
        .then(setSugerencias)
        .catch((err) => toast.error(errorMessage(err)))
        .finally(() => setBuscando(false))
    }, 250)
    return () => clearTimeout(temporizador)
  }, [texto])

  const yaAtadas = new Set(atadas.map((p) => p.id))
  const disponibles = sugerencias.filter((s) => !yaAtadas.has(s.id))
  const normalizado = texto.trim().toLowerCase()
  const hayExacta = sugerencias.some((s) => s.pregunta.trim().toLowerCase() === normalizado)
  const parecida = hayExacta ? undefined : sugerencias.find((s) => (s.similitud ?? 0) >= UMBRAL_AVISO)
  const parecidaYaAtada = parecida ? yaAtadas.has(parecida.id) : false

  async function atar(pregunta: PreguntaFiltro) {
    setAtandoId(pregunta.id)
    try {
      await cargosService.agregarPreguntaFiltro(cargoId, pregunta.id)
      setAtadas((a) => [...a, pregunta])
      setTexto('')
      setSugerencias([])
    } catch (err) {
      toast.error(errorMessage(err))
    } finally {
      setAtandoId(null)
    }
  }

  async function quitar(pregunta: PreguntaFiltro) {
    setQuitandoId(pregunta.id)
    try {
      await cargosService.quitarPreguntaFiltro(cargoId, pregunta.id)
      setAtadas((a) => a.filter((p) => p.id !== pregunta.id))
    } catch (err) {
      toast.error(errorMessage(err))
    } finally {
      setQuitandoId(null)
    }
  }

  function abrirFormularioNueva() {
    setNueva({ ...PREGUNTA_NUEVA_INICIAL, pregunta: texto.trim() })
    setCreandoNueva(true)
  }

  function payloadDeFormulario(valor: FormularioPF) {
    return {
      pregunta: valor.pregunta.trim(),
      tipo_respuesta: valor.tipo_respuesta,
      opciones: NECESITA_OPCIONES.includes(valor.tipo_respuesta)
        ? valor.opciones.map((o) => o.trim()).filter(Boolean)
        : null,
      categoria: valor.categoria.trim(),
      es_eliminatoria: valor.es_eliminatoria,
      respuesta_correcta: valor.es_eliminatoria && valor.respuesta_correcta.trim() ? valor.respuesta_correcta.trim() : null,
    }
  }

  function agregarCategoriaSiEsNueva(categoria: string) {
    setCategoriasExistentes((cs) => (cs.includes(categoria) ? cs : [...cs, categoria].sort()))
  }

  async function crearYAtar() {
    if (!nueva.pregunta.trim()) return toast.error('Escribe el texto de la pregunta')
    if (!nueva.categoria.trim()) return toast.error('Elige o escribe una categoría')
    if (NECESITA_OPCIONES.includes(nueva.tipo_respuesta) && !nueva.opciones.some((o) => o.trim())) {
      return toast.error('Agrega al menos una opción')
    }
    if (nueva.es_eliminatoria && !nueva.respuesta_correcta.trim()) {
      return toast.error('Marca cuál es la respuesta ideal')
    }
    setGuardandoNueva(true)
    try {
      // Si ya existía escrita de otra forma, el backend devuelve la existente: se ata esa.
      const pregunta = await preguntasFiltroService.crear(payloadDeFormulario(nueva))
      agregarCategoriaSiEsNueva(pregunta.categoria ?? nueva.categoria.trim())
      if (yaAtadas.has(pregunta.id)) {
        toast.info('Esta pregunta ya estaba en el cargo')
      } else {
        await atar(pregunta)
      }
      setCreandoNueva(false)
      setNueva(PREGUNTA_NUEVA_INICIAL)
    } catch (err) {
      toast.error(errorMessage(err))
    } finally {
      setGuardandoNueva(false)
    }
  }

  function abrirEdicion(pregunta: PreguntaFiltro) {
    setEdicion(formularioDesdePregunta(pregunta))
    setEditandoId(pregunta.id)
  }

  async function guardarEdicion() {
    if (editandoId === null) return
    if (!edicion.pregunta.trim()) return toast.error('Escribe el texto de la pregunta')
    if (!edicion.categoria.trim()) return toast.error('Elige o escribe una categoría')
    if (NECESITA_OPCIONES.includes(edicion.tipo_respuesta) && !edicion.opciones.some((o) => o.trim())) {
      return toast.error('Agrega al menos una opción')
    }
    if (edicion.es_eliminatoria && !edicion.respuesta_correcta.trim()) {
      return toast.error('Marca cuál es la respuesta ideal')
    }
    setGuardandoEdicion(true)
    try {
      const actualizada = await preguntasFiltroService.actualizar(editandoId, payloadDeFormulario(edicion))
      agregarCategoriaSiEsNueva(actualizada.categoria ?? edicion.categoria.trim())
      setAtadas((a) => a.map((p) => (p.id === actualizada.id ? actualizada : p)))
      setEditandoId(null)
      toast.success('Pregunta actualizada')
    } catch (err) {
      toast.error(errorMessage(err))
    } finally {
      setGuardandoEdicion(false)
    }
  }

  return (
    <div className="space-y-3">
      <p className="text-xs text-slate-500">
        Se guardan en un catálogo compartido: la próxima vez que se publique este cargo, estas
        mismas preguntas estarán disponibles para reutilizar con el buscador de abajo.
      </p>

      <div ref={contenedor} className="relative">
        <div className="flex gap-2">
          <input
            value={texto}
            onChange={(e) => setTexto(e.target.value)}
            placeholder="Busca una pregunta ya creada, o escribe una nueva..."
            className="min-w-0 flex-1 rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-brand-500 focus:outline-none focus:ring-1 focus:ring-brand-500"
          />
          {buscando && (
            <span className="flex items-center text-slate-300">
              <Loader2 size={16} className="animate-spin" />
            </span>
          )}
        </div>

        {texto.trim() && !creandoNueva && (
          <div className="absolute z-20 mt-1 w-full overflow-hidden rounded-lg border border-slate-200 bg-white shadow-lg">
            {disponibles.map((s) => (
              <button
                key={s.id}
                type="button"
                disabled={atandoId !== null}
                onClick={() => atar(s)}
                className="flex w-full items-center justify-between gap-2 px-3 py-2 text-left text-sm hover:bg-brand-50 disabled:opacity-50"
              >
                <span className="min-w-0 truncate text-slate-700">{s.pregunta}</span>
                <span className="shrink-0 text-xs text-slate-400">
                  {atandoId === s.id ? (
                    <Loader2 size={13} className="animate-spin" />
                  ) : s.usos > 0 ? (
                    `en ${s.usos} cargo${s.usos === 1 ? '' : 's'}`
                  ) : (
                    'sin usar'
                  )}
                </span>
              </button>
            ))}

            {!hayExacta && (
              <button
                type="button"
                onClick={abrirFormularioNueva}
                disabled={Boolean(parecida)}
                title={parecida ? `Demasiado parecida a «${parecida.pregunta}»` : undefined}
                className="flex w-full items-center gap-2 border-t border-slate-100 bg-slate-50 px-3 py-2 text-left text-sm font-medium text-brand-600 hover:bg-brand-50 disabled:cursor-not-allowed disabled:text-slate-400 disabled:hover:bg-slate-50"
              >
                <Plus size={14} />
                Crear «{texto.trim()}»
              </button>
            )}

            {parecida && (
              <p className="flex items-start gap-1.5 border-t border-amber-100 bg-amber-50 px-3 py-2 text-xs text-amber-700">
                <AlertTriangle size={13} className="mt-0.5 shrink-0" />
                <span>
                  {parecidaYaAtada ? (
                    <>
                      Ya tienes <strong>«{parecida.pregunta}»</strong> en este cargo. Crear esta sería
                      duplicarla.
                    </>
                  ) : (
                    <>
                      Ya existe <strong>«{parecida.pregunta}»</strong>. Úsala en vez de crear una
                      parecida, para que no se dupliquen.
                    </>
                  )}
                </span>
              </p>
            )}
          </div>
        )}
      </div>

      {creandoNueva && (
        <div className="space-y-3 rounded-lg border border-brand-200 bg-brand-50/40 p-3">
          <div className="flex items-center justify-between">
            <span className="text-sm font-medium text-brand-900">Nueva pregunta filtro</span>
            <button
              type="button"
              onClick={() => setCreandoNueva(false)}
              className="rounded p-0.5 text-slate-400 hover:bg-slate-100 hover:text-slate-600"
            >
              <X size={14} />
            </button>
          </div>

          <CamposDePregunta
            valor={nueva}
            onChange={(cambios) => setNueva((n) => ({ ...n, ...cambios }))}
            categoriasExistentes={categoriasExistentes}
          />

          <button
            type="button"
            onClick={crearYAtar}
            disabled={guardandoNueva}
            className="flex w-full items-center justify-center gap-2 rounded-lg bg-brand-600 py-2 text-sm font-medium text-white hover:bg-brand-700 disabled:opacity-60"
          >
            {guardandoNueva ? <Loader2 size={15} className="animate-spin" /> : <Plus size={15} />}
            Crear y agregar al cargo
          </button>
        </div>
      )}

      {cargandoAtadas ? (
        <div className="flex items-center gap-2 py-2 text-xs text-slate-400">
          <Loader2 size={13} className="animate-spin" /> Cargando preguntas del cargo...
        </div>
      ) : atadas.length === 0 ? (
        <p className="rounded-lg border border-dashed border-slate-200 px-3 py-4 text-center text-xs text-slate-400">
          Este cargo todavía no tiene preguntas filtro. Búscalas arriba o crea la primera.
        </p>
      ) : (
        <div className="overflow-hidden rounded-lg border border-slate-200">
          {atadas.map((p) =>
            editandoId === p.id ? (
              <div key={p.id} className="space-y-3 border-b border-brand-200 bg-brand-50/40 p-3 last:border-b-0">
                <div className="flex items-center justify-between">
                  <span className="text-sm font-medium text-brand-900">Editar pregunta filtro</span>
                  <button
                    type="button"
                    onClick={() => setEditandoId(null)}
                    className="rounded p-0.5 text-slate-400 hover:bg-slate-100 hover:text-slate-600"
                  >
                    <X size={14} />
                  </button>
                </div>
                <p className="flex items-start gap-1.5 text-xs text-amber-700">
                  <AlertTriangle size={13} className="mt-0.5 shrink-0" />
                  {p.usos > 1
                    ? `Se usa en ${p.usos} cargos: el cambio se ve en todos, no solo en este.`
                    : 'Es del catálogo compartido: si otro cargo la usa más adelante, verá este mismo texto.'}
                </p>

                <CamposDePregunta
                  valor={edicion}
                  onChange={(cambios) => setEdicion((e) => ({ ...e, ...cambios }))}
                  categoriasExistentes={categoriasExistentes}
                />

                <button
                  type="button"
                  onClick={guardarEdicion}
                  disabled={guardandoEdicion}
                  className="flex w-full items-center justify-center gap-2 rounded-lg bg-brand-600 py-2 text-sm font-medium text-white hover:bg-brand-700 disabled:opacity-60"
                >
                  {guardandoEdicion ? <Loader2 size={15} className="animate-spin" /> : <Check size={15} />}
                  Guardar cambios
                </button>
              </div>
            ) : (
              <div
                key={p.id}
                className="flex items-start justify-between gap-3 border-b border-slate-100 px-3 py-2 last:border-b-0"
              >
                <div className="min-w-0">
                  <p className="truncate text-sm text-slate-800">{p.pregunta}</p>
                  <p className="mt-0.5 flex flex-wrap items-center gap-1.5 text-xs text-slate-400">
                    {TIPOS_DE_RESPUESTA.find((t) => t.valor === p.tipo_respuesta)?.etiqueta}
                    {p.categoria && <span className="rounded-full bg-slate-100 px-1.5 py-0.5 text-slate-500">{p.categoria}</span>}
                    {p.es_eliminatoria && (
                      <span className="flex items-center gap-0.5 text-amber-600">
                        <Check size={11} /> Eliminatoria
                      </span>
                    )}
                  </p>
                  {p.es_eliminatoria && p.respuesta_correcta && (
                    <p className="mt-0.5 text-xs text-slate-500">
                      Respuesta ideal: <span className="font-medium text-slate-700">{p.respuesta_correcta}</span>
                    </p>
                  )}
                </div>
                <div className="flex shrink-0 items-center gap-1">
                  <button
                    type="button"
                    onClick={() => abrirEdicion(p)}
                    title="Editar esta pregunta"
                    className="rounded p-1 text-slate-300 hover:bg-slate-100 hover:text-slate-700"
                  >
                    <Pencil size={14} />
                  </button>
                  <button
                    type="button"
                    onClick={() => quitar(p)}
                    disabled={quitandoId === p.id}
                    title="Quitar del cargo"
                    className="rounded p-1 text-slate-300 hover:bg-red-50 hover:text-red-600 disabled:opacity-50"
                  >
                    {quitandoId === p.id ? <Loader2 size={14} className="animate-spin" /> : <Trash2 size={14} />}
                  </button>
                </div>
              </div>
            )
          )}
        </div>
      )}
    </div>
  )
}
