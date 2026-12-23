import { useEffect, useState } from 'react'
import { Link, Navigate, useParams, useSearchParams } from 'react-router-dom'
import {
  ArrowLeft,
  Award,
  Briefcase,
  Building2,
  Calendar,
  CheckCircle2,
  ClipboardList,
  Clock,
  DollarSign,
  GraduationCap,
  Info,
  Loader2,
} from 'lucide-react'
import { toast } from 'sonner'
import { publicService } from '@/services/publicService'
import { ApiError } from '@/lib/apiClient'
import { EXPERIENCIA_TRAMOS } from '@/types'
import type { VacantePublica } from '@/types'

function errorMessage(err: unknown): string {
  return err instanceof ApiError ? err.message : 'No se pudo cargar la vacante'
}

function SeccionTitulo({ icono: Icono, children }: { icono: typeof Briefcase; children: React.ReactNode }) {
  return (
    <h2 className="flex items-center gap-2.5 text-base font-semibold text-slate-900">
      <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-brand-600 text-white">
        <Icono size={16} />
      </span>
      {children}
    </h2>
  )
}

function DatoLateral({
  icono: Icono,
  titulo,
  children,
}: {
  icono: typeof Briefcase
  titulo: string
  children: React.ReactNode
}) {
  return (
    <div>
      <p className="flex items-center gap-2 text-sm font-semibold text-slate-800">
        <Icono size={15} className="text-brand-600" />
        {titulo}
      </p>
      <div className="mt-1.5 pl-[23px] text-sm text-slate-600">{children}</div>
    </div>
  )
}

/**
 * La ficha completa del cargo, antes de postular: lo que en `/cargos` escribe el
 * reclutador (misión, actividades, requisitos), tal como lo necesita leer quien está
 * decidiendo si aplicar. El botón «Postular» es lo único que lleva al formulario real.
 */
export function VacanteDetalleView() {
  const { slug } = useParams<{ slug: string }>()
  const [searchParams] = useSearchParams()
  // Lo pone el portal interno en su propio enlace: ver `TarjetaDeVacante`.
  const canal = searchParams.get('canal') === 'interno' ? 'interno' : undefined
  const [vacante, setVacante] = useState<VacantePublica | null>(null)
  const [cargando, setCargando] = useState(true)
  const [expirada, setExpirada] = useState(false)
  const [noEncontrada, setNoEncontrada] = useState(false)

  useEffect(() => {
    if (!slug) return
    publicService
      .getVacante(slug, canal)
      .then(setVacante)
      .catch((err) => {
        if (err instanceof ApiError && err.status === 410) setExpirada(true)
        else if (err instanceof ApiError && err.status === 404) setNoEncontrada(true)
        else toast.error(errorMessage(err))
      })
      .finally(() => setCargando(false))
  }, [slug, canal])

  if (expirada) return <Navigate to="/vacante-expirada" replace />

  if (cargando) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-50">
        <Loader2 className="animate-spin text-slate-400" size={28} />
      </div>
    )
  }

  if (noEncontrada || !vacante) {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center gap-3 bg-slate-50 px-4 text-center">
        <p className="text-sm text-slate-500">Vacante no encontrada.</p>
        <Link to="/" className="text-sm font-medium text-brand-600 hover:underline">
          Ver todas las vacantes
        </Link>
      </div>
    )
  }

  const tramoExperiencia = EXPERIENCIA_TRAMOS.find((t) => t.valor === vacante.experiencia_requerida)?.etiqueta
  const exigenciasDeExperiencia = [
    vacante.experiencia_empresas_similares && 'en empresas similares',
    vacante.experiencia_cargos_similares && 'en cargos similares',
    vacante.experiencia_interna_otros_cargos && 'interna, en otros cargos de la institución',
  ].filter(Boolean) as string[]

  const conocimientos = vacante.competencias.filter((c) => c.tipo === 'academico')
  const habilidades = vacante.competencias.filter((c) => c.tipo === 'blanda')

  return (
    <div className="min-h-screen bg-slate-50">
      <header className="sticky top-0 z-20 border-b border-slate-200 bg-white/90 backdrop-blur">
        <div className="mx-auto flex max-w-6xl items-center justify-between px-5 py-3 sm:px-8">
          <Link to="/" className="flex items-center gap-2 text-sm font-medium text-slate-500 hover:text-slate-700">
            <ArrowLeft size={16} /> Ver todas las vacantes
          </Link>
        </div>
      </header>

      <main className="mx-auto max-w-6xl px-5 py-8 sm:px-8">
        <div>
          <p className="flex items-center gap-1.5 text-sm text-slate-500">
            <Building2 size={14} className="text-slate-400" />
            {vacante.departamento} · {vacante.cargo_nombre}
          </p>
          <h1 className="mt-1 text-2xl font-semibold text-slate-900 sm:text-3xl">{vacante.titulo}</h1>
        </div>

        <div className="mt-8 grid grid-cols-1 gap-8 lg:grid-cols-[1fr_320px]">
          <div className="space-y-8">
            <div className="space-y-3">
              <SeccionTitulo icono={Briefcase}>Descripción del cargo</SeccionTitulo>
              <div className="space-y-4 text-sm leading-relaxed text-slate-700">
                {vacante.cargo_mision && (
                  <p>
                    <strong className="font-medium text-slate-800">Misión: </strong>
                    {vacante.cargo_mision}
                  </p>
                )}
                {/* Solo las favoritas: son las que el cargo marcó como lo más
                    representativo del puesto, no el descriptivo entero. */}
                {vacante.cargo_actividades.some((a) => a.favorita) && (
                  <div>
                    <p className="font-medium text-slate-800">Actividades específicas:</p>
                    <ul className="mt-1.5 list-disc space-y-1 pl-5">
                      {vacante.cargo_actividades
                        .filter((a) => a.favorita)
                        .map((a, i) => (
                          <li key={i}>{a.texto}</li>
                        ))}
                    </ul>
                  </div>
                )}
              </div>
            </div>

            {(vacante.niveles_educacion.length > 0 ||
              vacante.titulos.length > 0 ||
              vacante.areas_academicas.length > 0 ||
              tramoExperiencia ||
              conocimientos.length > 0 ||
              habilidades.length > 0) && (
              <div className="space-y-3">
                <SeccionTitulo icono={ClipboardList}>Requisitos mínimos</SeccionTitulo>
                <ul className="space-y-1.5 text-sm leading-relaxed text-slate-700">
                  {vacante.niveles_educacion.length > 0 && (
                    <li>
                      <strong className="font-medium text-slate-800">Educación: </strong>
                      {vacante.niveles_educacion
                        .map((n) => (n.estado === 'en_curso' ? `${n.nombre} (en curso)` : n.nombre))
                        .join(', ')}
                    </li>
                  )}
                  {vacante.titulos.length > 0 && (
                    <li>
                      <strong className="font-medium text-slate-800">Título: </strong>
                      {vacante.titulos.map((t) => t.nombre).join(', ')}
                    </li>
                  )}
                  {vacante.areas_academicas.length > 0 && (
                    <li>
                      <strong className="font-medium text-slate-800">Área de formación: </strong>
                      {vacante.areas_academicas.map((a) => a.nombre).join(', ')}
                    </li>
                  )}
                  {tramoExperiencia && (
                    <li>
                      <strong className="font-medium text-slate-800">Experiencia: </strong>
                      {tramoExperiencia}
                      {exigenciasDeExperiencia.length > 0 && ` ${exigenciasDeExperiencia.join(', ')}`}
                    </li>
                  )}
                  {conocimientos.length > 0 && (
                    <li>
                      <strong className="font-medium text-slate-800">Conocimientos: </strong>
                      {conocimientos.map((c) => c.nombre).join(', ')}
                    </li>
                  )}
                  {habilidades.length > 0 && (
                    <li>
                      <strong className="font-medium text-slate-800">Habilidades: </strong>
                      {habilidades.map((c) => c.nombre).join(', ')}
                    </li>
                  )}
                </ul>
              </div>
            )}
          </div>

          <aside className="h-fit space-y-5 rounded-2xl border border-slate-100 bg-white p-5 shadow-sm">
            <h2 className="flex items-center gap-2 text-sm font-semibold text-slate-900">
              <Info size={15} className="text-brand-600" /> Datos generales
            </h2>
            <div className="flex flex-wrap gap-1.5">
              <span className="rounded-full bg-slate-100 px-2.5 py-1 text-xs font-medium text-slate-600">
                Convocatoria {vacante.numero}
              </span>
            </div>

            <div className="space-y-4 border-t border-slate-100 pt-4">
              {vacante.tipo_contrato && (
                <DatoLateral icono={Briefcase} titulo="Tipo de contrato">
                  {vacante.tipo_contrato}
                </DatoLateral>
              )}

              <DatoLateral icono={DollarSign} titulo="Remuneración">
                {vacante.remuneracion ? `$${Number(vacante.remuneracion).toFixed(2)}` : 'A convenir'}
              </DatoLateral>

              {tramoExperiencia && (
                <DatoLateral icono={Award} titulo="Experiencia requerida">
                  {tramoExperiencia}
                </DatoLateral>
              )}

              {vacante.niveles_educacion.length > 0 && (
                <DatoLateral icono={GraduationCap} titulo="Nivel de estudios">
                  {vacante.niveles_educacion.map((n) => n.nombre).join(', ')}
                </DatoLateral>
              )}

              <DatoLateral icono={Clock} titulo="Jornada laboral">
                {vacante.hora_entrada && vacante.hora_salida
                  ? `${vacante.hora_entrada.slice(0, 5)} – ${vacante.hora_salida.slice(0, 5)}`
                  : vacante.tipo_contrato ?? 'No especificada'}
              </DatoLateral>

              <DatoLateral icono={Calendar} titulo="Postulaciones hasta">
                {new Date(vacante.fecha_limite).toLocaleDateString('es-EC')}
              </DatoLateral>
            </div>

            <Link
              to={canal ? `/postular/${vacante.slug}?canal=${canal}` : `/postular/${vacante.slug}`}
              className="flex w-full items-center justify-center gap-2 rounded-lg bg-brand-600 py-2.5 text-sm font-medium text-white hover:bg-brand-700"
            >
              <CheckCircle2 size={16} /> Postular a esta vacante
            </Link>
          </aside>
        </div>
      </main>
    </div>
  )
}
