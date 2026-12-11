/** Círculo con las iniciales del postulante (primer nombre + primer apellido), en
 *  los azules institucionales de ANAI. Mismo criterio de iniciales que ya usa el
 *  avatar de la propia cuenta en `Topbar`, pero con el color sólido de marca en vez
 *  del fondo claro: aquí identifica a otra persona, no a quien tiene la sesión. */
export function AvatarIniciales({
  nombres,
  apellidos,
  size = 'md',
}: {
  nombres: string
  apellidos: string
  size?: 'sm' | 'md' | 'lg'
}) {
  const iniciales = `${nombres.trim()[0] ?? ''}${apellidos.trim()[0] ?? ''}`.toUpperCase()
  const medidas = { sm: 'h-8 w-8 text-xs', md: 'h-10 w-10 text-sm', lg: 'h-14 w-14 text-lg' }[size]

  return (
    <div
      className={`flex shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-brand-600 to-brand-900 font-semibold text-white shadow-sm ${medidas}`}
    >
      {iniciales || '?'}
    </div>
  )
}
