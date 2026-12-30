import { useRef, type KeyboardEvent, type PointerEvent } from 'react'

const LADO = 120
const CENTRO = LADO / 2
const RADIO = 48
const CONTORNO = 2 * Math.PI * RADIO

/**
 * Un porcentaje que se pone arrastrando alrededor de un círculo: arriba es 0 y se
 * avanza como las agujas del reloj. También con el teclado (flechas, RePág/AvPág,
 * Inicio y Fin), que además sirve para afinar de uno en uno.
 */
export function DialPorcentaje({
  valor,
  onChange,
  etiqueta,
  disabled,
}: {
  /** `null` mientras nadie lo ha puesto: no es lo mismo que un 0. */
  valor: number | null
  onChange: (valor: number) => void
  etiqueta: string
  disabled?: boolean
}) {
  const arrastrando = useRef(false)
  const actual = valor ?? 0

  function ponerSegunPuntero(e: PointerEvent<SVGSVGElement>) {
    const caja = e.currentTarget.getBoundingClientRect()
    const x = e.clientX - (caja.left + caja.width / 2)
    const y = e.clientY - (caja.top + caja.height / 2)
    const vuelta = (Math.atan2(x, -y) / (2 * Math.PI) + 1) % 1
    let nuevo = Math.round(vuelta * 100)
    // El 0 y el 100 se tocan arriba: sin este tope, pasarse un poco del 100 lo volvería 0.
    // Solo en la mitad de arriba, para que nunca se quede trabado al seguir girando.
    if (arrastrando.current && y < 0 && Math.abs(nuevo - actual) > 50) nuevo = actual > 50 ? 100 : 0
    onChange(nuevo)
  }

  function alPulsar(e: PointerEvent<SVGSVGElement>) {
    if (disabled) return
    e.currentTarget.setPointerCapture(e.pointerId)
    ponerSegunPuntero(e)
    arrastrando.current = true
  }

  function alTeclear(e: KeyboardEvent) {
    const destinos: Record<string, number> = {
      ArrowUp: actual + 1,
      ArrowRight: actual + 1,
      ArrowDown: actual - 1,
      ArrowLeft: actual - 1,
      PageUp: actual + 10,
      PageDown: actual - 10,
      Home: 0,
      End: 100,
    }
    if (disabled || !(e.key in destinos)) return
    e.preventDefault()
    onChange(Math.min(100, Math.max(0, destinos[e.key])))
  }

  const angulo = (actual / 100) * 2 * Math.PI
  return (
    <svg
      viewBox={`0 0 ${LADO} ${LADO}`}
      role="slider"
      tabIndex={disabled ? -1 : 0}
      aria-label={etiqueta}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={actual}
      aria-valuetext={valor === null ? 'Sin poner' : `${valor}%`}
      aria-disabled={disabled}
      onPointerDown={alPulsar}
      onPointerMove={(e) => arrastrando.current && ponerSegunPuntero(e)}
      onPointerUp={() => (arrastrando.current = false)}
      onPointerCancel={() => (arrastrando.current = false)}
      onKeyDown={alTeclear}
      className={`h-32 w-32 touch-none select-none rounded-full outline-none focus-visible:ring-2 focus-visible:ring-brand-400 ${
        disabled ? 'opacity-60' : 'cursor-grab active:cursor-grabbing'
      }`}
    >
      <circle cx={CENTRO} cy={CENTRO} r={RADIO} fill="white" strokeWidth={10} className="stroke-slate-200" />
      <circle
        cx={CENTRO}
        cy={CENTRO}
        r={RADIO}
        fill="none"
        strokeWidth={10}
        strokeDasharray={`${(actual / 100) * CONTORNO} ${CONTORNO}`}
        transform={`rotate(-90 ${CENTRO} ${CENTRO})`}
        className="stroke-brand-600"
      />
      <circle
        cx={CENTRO + RADIO * Math.sin(angulo)}
        cy={CENTRO - RADIO * Math.cos(angulo)}
        r={9}
        strokeWidth={3}
        className="fill-white stroke-brand-600"
      />
      <text
        x={CENTRO}
        y={CENTRO}
        textAnchor="middle"
        dominantBaseline="central"
        className={valor === null ? 'fill-slate-500 text-[13px]' : 'fill-slate-800 text-[24px] font-semibold'}
      >
        {valor === null ? 'Arrastra' : `${valor}%`}
      </text>
    </svg>
  )
}
