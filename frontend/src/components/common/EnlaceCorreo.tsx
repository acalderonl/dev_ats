import { useEffect, useRef, useState } from 'react'
import { ChevronDown } from 'lucide-react'

/** Un correo clicable: en vez de abrir siempre el mismo cliente de mail (que puede
 *  no ser el que la persona usa de verdad), despliega las opciones más comunes —
 *  Gmail y Outlook en el navegador, o el cliente que tenga configurado el sistema. */
export function EnlaceCorreo({ email }: { email: string }) {
  const [abierto, setAbierto] = useState(false)
  const contenedor = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!abierto) return
    function alHacerClicFuera(e: MouseEvent) {
      if (contenedor.current && !contenedor.current.contains(e.target as Node)) setAbierto(false)
    }
    document.addEventListener('mousedown', alHacerClicFuera)
    return () => document.removeEventListener('mousedown', alHacerClicFuera)
  }, [abierto])

  const opciones = [
    { etiqueta: 'Gmail', href: `https://mail.google.com/mail/?view=cm&fs=1&to=${encodeURIComponent(email)}` },
    { etiqueta: 'Outlook', href: `https://outlook.office.com/mail/deeplink/compose?to=${encodeURIComponent(email)}` },
    { etiqueta: 'Cliente de correo del equipo', href: `mailto:${email}` },
  ]

  return (
    <div ref={contenedor} className="relative inline-block">
      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation()
          setAbierto((v) => !v)
        }}
        className="flex items-center gap-1 text-sm text-slate-600 hover:text-brand-600 hover:underline"
      >
        {email}
        <ChevronDown size={12} className="text-slate-400" />
      </button>
      {abierto && (
        <div
          onClick={(e) => e.stopPropagation()}
          className="absolute left-0 top-full z-20 mt-1 w-56 overflow-hidden rounded-lg border border-slate-200 bg-white py-1 shadow-lg"
        >
          {opciones.map((o) => (
            <a
              key={o.etiqueta}
              href={o.href}
              target={o.href.startsWith('mailto:') ? undefined : '_blank'}
              rel="noopener noreferrer"
              onClick={() => setAbierto(false)}
              className="block px-3 py-1.5 text-sm text-slate-700 hover:bg-brand-50 hover:text-brand-700"
            >
              {o.etiqueta}
            </a>
          ))}
        </div>
      )}
    </div>
  )
}
