import type { EducacionItem, ExperienciaItem } from '@/types'

/** De menor a mayor. Los niveles que no aparecen aquí (poco frecuentes, o que la IA
 *  escribió distinto a como los dicta el formulario) se tratan como el más bajo: no
 *  hay forma de saber dónde va algo que no se reconoce, y subestimarlo es más seguro
 *  que adivinar que es el más alto. */
const RANGO_NIVEL_ESTUDIO: Record<string, number> = {
  secundaria: 1,
  técnico: 2,
  tecnico: 2,
  universitario: 3,
  posgrado: 4,
  máster: 4,
  master: 4,
  maestría: 4,
  maestria: 4,
  doctorado: 5,
}

function rangoDe(nivel: string | null): number {
  if (!nivel) return 0
  return RANGO_NIVEL_ESTUDIO[nivel.trim().toLowerCase()] ?? 0
}

/** La formación de mayor nivel, o null si no hay ninguna. Empate: la más reciente
 *  (mayor año de fin, o en curso). */
export function formacionMasAlta(educacion: EducacionItem[]): EducacionItem | null {
  if (educacion.length === 0) return null
  return educacion.reduce((mejor, actual) => {
    const rangoActual = rangoDe(actual.nivel_estudio)
    const rangoMejor = rangoDe(mejor.nivel_estudio)
    if (rangoActual > rangoMejor) return actual
    if (rangoActual < rangoMejor) return mejor
    const anioActual = actual.actualmente ? Infinity : (actual.fin_anio ?? 0)
    const anioMejor = mejor.actualmente ? Infinity : (mejor.fin_anio ?? 0)
    return anioActual > anioMejor ? actual : mejor
  })
}

/** Meses entre inicio y fin (o hoy, si sigue). `null` si no hay año de inicio: no hay
 *  nada que sumar sin eso. */
function mesesDe(exp: ExperienciaItem): number | null {
  if (!exp.inicio_anio) return null
  const inicioMes = exp.inicio_mes ?? 1
  const inicioTotal = exp.inicio_anio * 12 + (inicioMes - 1)

  let finAnio: number
  let finMes: number
  if (exp.actualmente) {
    const hoy = new Date()
    finAnio = hoy.getFullYear()
    finMes = hoy.getMonth() + 1
  } else if (exp.fin_anio) {
    finAnio = exp.fin_anio
    finMes = exp.fin_mes ?? 12
  } else {
    return null
  }
  const finTotal = finAnio * 12 + (finMes - 1)
  return Math.max(0, finTotal - inicioTotal + 1)
}

/** "X años Y meses". Si no hay nada que calcular, null. */
export function formatearDuracion(meses: number): string {
  const anios = Math.floor(meses / 12)
  const restoMeses = meses % 12
  const partes: string[] = []
  if (anios > 0) partes.push(`${anios} ${anios === 1 ? 'año' : 'años'}`)
  if (restoMeses > 0 || partes.length === 0) partes.push(`${restoMeses} ${restoMeses === 1 ? 'mes' : 'meses'}`)
  return partes.join(' ')
}

/** La suma de todos los rangos de experiencia, cada uno por separado (no se fusionan
 *  solapamientos: dos trabajos en paralelo suman los dos). */
export function experienciaTotal(experiencia: ExperienciaItem[]): string | null {
  const meses = experiencia.map(mesesDe).filter((m): m is number => m !== null)
  if (meses.length === 0) return null
  const total = meses.reduce((a, b) => a + b, 0)
  return formatearDuracion(total)
}

/** La más reciente (primera de la lista: ya viene ordenada así desde el backend). */
export function ultimaExperiencia(experiencia: ExperienciaItem[]): { texto: string; duracion: string | null } | null {
  const ultima = experiencia[0]
  if (!ultima) return null
  const lugarYCargo = [ultima.empresa, ultima.puesto].filter(Boolean).join(', ')
  const meses = mesesDe(ultima)
  return {
    texto: lugarYCargo || 'Sin especificar',
    duracion: meses !== null ? formatearDuracion(meses) : null,
  }
}

/** Fecha de nacimiento (ISO, como la manda el backend) a edad en años, si no vino ya
 *  calculada por `postulante.edad`. */
export function edadDesdeFechaNacimiento(fechaNacimiento: string | null): number | null {
  if (!fechaNacimiento) return null
  const nacimiento = new Date(fechaNacimiento)
  if (Number.isNaN(nacimiento.getTime())) return null
  const hoy = new Date()
  let edad = hoy.getFullYear() - nacimiento.getFullYear()
  const aunNoCumple =
    hoy.getMonth() < nacimiento.getMonth() ||
    (hoy.getMonth() === nacimiento.getMonth() && hoy.getDate() < nacimiento.getDate())
  if (aunNoCumple) edad -= 1
  return edad
}
