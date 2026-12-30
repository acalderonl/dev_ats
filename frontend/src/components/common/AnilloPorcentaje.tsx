const RADIO = 11
const CIRCUNFERENCIA = 2 * Math.PI * RADIO

/** El match_score de una postulación, como anillo de progreso en vez de una
 *  etiqueta plana: verde si lo cumple bien, ámbar a medias, rojo si está lejos. */
export function AnilloPorcentaje({
  porcentaje,
  size = 28,
  color: colorFijo,
}: {
  porcentaje: number
  size?: number
  /** Para cuando el color no depende del número. */
  color?: string
}) {
  const valor = Math.max(0, Math.min(100, porcentaje))
  const color = colorFijo ?? (valor >= 70 ? '#16a34a' : valor >= 40 ? '#d97706' : '#dc2626')
  const offset = CIRCUNFERENCIA - (valor / 100) * CIRCUNFERENCIA

  return (
    <div className="relative shrink-0" style={{ width: size, height: size }}>
      <svg width={size} height={size} viewBox="0 0 28 28" className="-rotate-90">
        <circle cx="14" cy="14" r={RADIO} fill="none" stroke="#e2e8f0" strokeWidth="3" />
        <circle
          cx="14"
          cy="14"
          r={RADIO}
          fill="none"
          stroke={color}
          strokeWidth="3"
          strokeDasharray={CIRCUNFERENCIA}
          strokeDashoffset={offset}
          strokeLinecap="round"
        />
      </svg>
      <span className="absolute inset-0 flex items-center justify-center text-[8px] font-semibold text-slate-700">
        {Math.round(valor)}
      </span>
    </div>
  )
}
