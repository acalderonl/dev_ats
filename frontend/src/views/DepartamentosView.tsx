/**
 * Departamentos: la unidad organizativa a la que pertenecen los cargos.
 *
 * Se desactivan, no se borran, como todo lo que tiene historia detrás. Al desactivar
 * uno, sus cargos pasan a «Sin asignar»; la confirmación lo dice con el número, para
 * que nadie desactive un departamento sin saber qué mueve.
 */

import { useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { ArrowLeft, Briefcase, Building2, Loader2, Pencil, Plus, Power, PowerOff } from 'lucide-react'
import { toast } from 'sonner'
import { Badge } from '@/components/common/Badge'
import { Card } from '@/components/common/Card'
import { Modal } from '@/components/common/Modal'
import { ApiError } from '@/lib/apiClient'
import { huboCambios } from '@/lib/formDirty'
import { departamentosService } from '@/services/departamentosService'
import type { Departamento } from '@/types'

function errorMessage(err: unknown): string {
  return err instanceof ApiError ? err.message : 'Ocurrió un error inesperado'
}

const FORM_VACIO = { nombre: '', descripcion: '' }

export function DepartamentosView() {
  const [departamentos, setDepartamentos] = useState<Departamento[]>([])
  const [cargando, setCargando] = useState(true)
  const [pestana, setPestana] = useState<'activos' | 'inactivos'>('activos')

  const [modalAbierto, setModalAbierto] = useState(false)
  const [enEdicion, setEnEdicion] = useState<Departamento | null>(null)
  const [form, setForm] = useState(FORM_VACIO)
  // Lo que había al abrir el modal, para saber si hay algo que perder al cerrarlo.
  const [formInicial, setFormInicial] = useState(FORM_VACIO)
  const [guardando, setGuardando] = useState(false)

  const [aConfirmar, setAConfirmar] = useState<Departamento | null>(null)
  const [cambiando, setCambiando] = useState(false)

  const activos = useMemo(() => departamentos.filter((d) => d.activo), [departamentos])
  const inactivos = useMemo(() => departamentos.filter((d) => !d.activo), [departamentos])
  const visibles = pestana === 'activos' ? activos : inactivos

  async function cargar() {
    try {
      setDepartamentos(await departamentosService.list())
    } catch (err) {
      toast.error(errorMessage(err))
    } finally {
      setCargando(false)
    }
  }

  useEffect(() => {
    cargar()
  }, [])

  function abrirNuevo() {
    setEnEdicion(null)
    setForm(FORM_VACIO)
    setFormInicial(FORM_VACIO)
    setModalAbierto(true)
  }

  function abrirEdicion(d: Departamento) {
    const datos = { nombre: d.nombre, descripcion: d.descripcion ?? '' }
    setEnEdicion(d)
    setForm(datos)
    setFormInicial(datos)
    setModalAbierto(true)
  }

  async function guardar(e: React.FormEvent) {
    e.preventDefault()
    if (!form.nombre.trim()) return toast.error('El nombre es obligatorio')
    setGuardando(true)
    try {
      const datos = { nombre: form.nombre.trim(), descripcion: form.descripcion.trim() || null }
      if (enEdicion) {
        await departamentosService.update(enEdicion.id, datos)
        toast.success('Departamento actualizado')
      } else {
        await departamentosService.create(datos)
        toast.success(`Departamento «${datos.nombre}» creado`)
      }
      setModalAbierto(false)
      await cargar()
    } catch (err) {
      toast.error(errorMessage(err))
    } finally {
      setGuardando(false)
    }
  }

  async function confirmarCambio() {
    if (!aConfirmar) return
    setCambiando(true)
    try {
      await departamentosService.toggleActivo(aConfirmar.id)
      toast.success(aConfirmar.activo ? 'Departamento desactivado' : 'Departamento reactivado')
      setAConfirmar(null)
      await cargar()
    } catch (err) {
      toast.error(errorMessage(err))
    } finally {
      setCambiando(false)
    }
  }

  return (
    <div className="space-y-6">
      {/* Departamentos no tiene entrada propia en el menú lateral: se entra desde un
          botón en Cargos, así que hace falta uno explícito para volver. */}
      <Link
        to="/cargos"
        className="inline-flex items-center gap-1.5 text-sm font-medium text-slate-500 hover:text-slate-700"
      >
        <ArrowLeft size={15} /> Volver a Cargos
      </Link>

      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold text-slate-900">Departamentos</h1>
          <p className="text-sm text-slate-500">
            Las unidades de la institución. Cada cargo pertenece a una, y esta pantalla se
            organiza por ellas.
          </p>
        </div>
        {pestana === 'activos' && (
          <button
            onClick={abrirNuevo}
            className="flex items-center gap-2 rounded-lg bg-brand-600 px-4 py-2 text-sm font-medium text-white hover:bg-brand-700"
          >
            <Plus size={16} /> Nuevo departamento
          </button>
        )}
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

      {cargando ? (
        <div className="flex justify-center py-12 text-slate-400">
          <Loader2 className="animate-spin" size={24} />
        </div>
      ) : visibles.length === 0 ? (
        <Card className="p-10">
          <p className="text-center text-sm text-slate-500">
            {pestana === 'activos'
              ? 'No hay departamentos activos.'
              : 'No hay departamentos inactivos. Los que desactives aparecerán aquí.'}
          </p>
        </Card>
      ) : (
        // Lista, no tarjetas: a propósito distinta de Cargos. Son pocos registros y de
        // una sola línea cada uno; una grilla de tarjetas repetiría un patrón pensado
        // para fichas con contenido (actividades, competencias...) que aquí no hay.
        <Card className="divide-y divide-slate-100 overflow-hidden p-0">
          {visibles.map((d) => (
            <div
              key={d.id}
              className="flex flex-wrap items-center gap-x-4 gap-y-2 px-4 py-3.5 transition-colors hover:bg-slate-50/70"
            >
              <span
                className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-full ${
                  d.activo || d.es_sistema ? 'bg-brand-50 text-brand-600' : 'bg-slate-100 text-slate-400'
                }`}
              >
                <Building2 size={18} />
              </span>

              <div className="min-w-[160px] flex-1">
                <p className="font-medium text-slate-800">{d.nombre}</p>
                {d.descripcion && <p className="mt-0.5 line-clamp-1 text-xs text-slate-500">{d.descripcion}</p>}
              </div>

              <span className="flex shrink-0 items-center gap-1.5 rounded-full bg-slate-100 px-2.5 py-1 text-xs font-medium text-slate-600">
                <Briefcase size={12} className="text-slate-400" />
                {d.cargos} {d.cargos === 1 ? 'cargo' : 'cargos'}
              </span>

              {d.es_sistema ? (
                <Badge tone="slate">Del sistema</Badge>
              ) : (
                <Badge tone={d.activo ? 'green' : 'slate'}>{d.activo ? 'Activo' : 'Inactivo'}</Badge>
              )}

              {!d.es_sistema && (
                <div className="ml-auto flex shrink-0 gap-1.5">
                  <button
                    onClick={() => abrirEdicion(d)}
                    title="Editar"
                    className="rounded-lg border border-slate-200 bg-white p-1.5 text-slate-500 hover:border-brand-300 hover:text-brand-700"
                  >
                    <Pencil size={14} />
                  </button>
                  <button
                    onClick={() => setAConfirmar(d)}
                    title={d.activo ? 'Desactivar' : 'Reactivar'}
                    className={`rounded-lg border p-1.5 ${
                      d.activo
                        ? 'border-slate-200 bg-white text-slate-500 hover:border-red-300 hover:bg-red-50 hover:text-red-600'
                        : 'border-brand-200 bg-white text-brand-600 hover:border-brand-300 hover:bg-brand-50'
                    }`}
                  >
                    {d.activo ? <PowerOff size={14} /> : <Power size={14} />}
                  </button>
                </div>
              )}
            </div>
          ))}
        </Card>
      )}

      <Modal
        open={modalAbierto}
        onClose={() => setModalAbierto(false)}
        title={enEdicion ? `Editar: ${enEdicion.nombre}` : 'Nuevo departamento'}
        confirmarCierre={huboCambios(form, formInicial) && 'Se perderá lo que hayas escrito.'}
      >
        <form onSubmit={guardar} className="space-y-4">
          <div>
            <label className="mb-1 block text-sm font-medium text-slate-700">
              Nombre <span className="text-red-500">*</span>
            </label>
            <input
              value={form.nombre}
              onChange={(e) => setForm({ ...form, nombre: e.target.value })}
              maxLength={120}
              autoFocus
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-brand-500 focus:outline-none focus:ring-1 focus:ring-brand-500"
            />
          </div>
          <div>
            <label className="mb-1 block text-sm font-medium text-slate-700">Descripción</label>
            <textarea
              value={form.descripcion}
              onChange={(e) => setForm({ ...form, descripcion: e.target.value })}
              rows={3}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-brand-500 focus:outline-none focus:ring-1 focus:ring-brand-500"
            />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setModalAbierto(false)}
              className="rounded-lg border border-slate-300 px-4 py-2 text-sm font-medium text-slate-600 hover:bg-slate-50"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={guardando}
              className="flex items-center gap-2 rounded-lg bg-brand-600 px-4 py-2 text-sm font-medium text-white hover:bg-brand-700 disabled:opacity-50"
            >
              {guardando && <Loader2 size={15} className="animate-spin" />}
              {enEdicion ? 'Guardar cambios' : 'Crear'}
            </button>
          </div>
        </form>
      </Modal>

      <Modal
        open={aConfirmar !== null}
        onClose={() => setAConfirmar(null)}
        title={aConfirmar?.activo ? '¿Desactivar este departamento?' : '¿Reactivar este departamento?'}
      >
        {aConfirmar && (
          <div className="space-y-4">
            <p className="text-sm text-slate-700">
              <strong>{aConfirmar.nombre}</strong>
              {aConfirmar.activo ? (
                aConfirmar.cargos > 0 ? (
                  <>
                    {' '}
                    tiene {aConfirmar.cargos === 1 ? 'un cargo' : `${aConfirmar.cargos} cargos`}. Al
                    desactivarlo, {aConfirmar.cargos === 1 ? 'pasa' : 'pasan'} a{' '}
                    <strong>«Sin asignar»</strong>, para que ningún cargo quede sin sitio. Podrás
                    reasignarlos desde Cargos.
                  </>
                ) : (
                  <> no tiene cargos. Dejará de ofrecerse al crear un cargo, pero no se borra.</>
                )
              ) : (
                <> volverá a ofrecerse al crear o editar un cargo.</>
              )}
            </p>
            <p className="text-xs text-slate-500">
              No se elimina: un departamento puede tener historia detrás y borrarlo la dejaría sin
              contexto.
            </p>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setAConfirmar(null)}
                className="rounded-lg border border-slate-300 px-4 py-2 text-sm font-medium text-slate-600 hover:bg-slate-50"
              >
                Cancelar
              </button>
              <button
                type="button"
                onClick={confirmarCambio}
                disabled={cambiando}
                className={`flex items-center gap-2 rounded-lg px-4 py-2 text-sm font-medium text-white disabled:opacity-50 ${
                  aConfirmar.activo ? 'bg-red-600 hover:bg-red-700' : 'bg-brand-600 hover:bg-brand-700'
                }`}
              >
                {cambiando && <Loader2 size={15} className="animate-spin" />}
                {aConfirmar.activo ? 'Desactivar' : 'Reactivar'}
              </button>
            </div>
          </div>
        )}
      </Modal>
    </div>
  )
}
