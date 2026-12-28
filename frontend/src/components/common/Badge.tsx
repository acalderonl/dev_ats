import clsx from 'clsx'
import type { ReactNode } from 'react'

type Tone = 'slate' | 'green' | 'red' | 'amber' | 'blue' | 'purple' | 'orange'

const toneClasses: Record<Tone, string> = {
  slate: 'bg-slate-100 text-slate-700',
  green: 'bg-emerald-100 text-emerald-700',
  red: 'bg-red-100 text-red-700',
  amber: 'bg-amber-100 text-amber-700',
  blue: 'bg-blue-100 text-blue-700',
  orange: 'bg-orange-200 text-orange-900',
  purple: 'bg-purple-100 text-purple-700',
}

export function Badge({ children, tone = 'slate' }: { children: ReactNode; tone?: Tone }) {
  return (
    <span className={clsx('inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-medium', toneClasses[tone])}>
      {children}
    </span>
  )
}
