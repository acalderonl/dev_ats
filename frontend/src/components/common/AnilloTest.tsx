import { AnilloPorcentaje } from '@/components/common/AnilloPorcentaje'
import type { Postulacion } from '@/types'

/** El porcentaje del test psicométrico, debajo del match. El color lo da el resultado
 *  y no el número: un "No idóneo" con 80% no puede verse verde. */
export function AnilloTest({ test }: { test: NonNullable<Postulacion['test_psicometrico']> }) {
  const resultado = test.idoneo ? 'Idóneo' : 'No idóneo'
  return (
    <div className="flex flex-col items-center gap-0.5" title={`Test Psicométrico: ${resultado}, ${test.porcentaje}%`}>
      <AnilloPorcentaje porcentaje={test.porcentaje} color={test.idoneo ? '#16a34a' : '#dc2626'} />
      <span className="text-[10px] font-medium uppercase text-slate-500">Test</span>
    </div>
  )
}
