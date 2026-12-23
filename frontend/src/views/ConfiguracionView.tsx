import { useEffect, useState } from 'react'
import { AlertTriangle, Check, Clock, Linkedin, Loader2, Plug } from 'lucide-react'
import { toast } from 'sonner'
import { Card } from '@/components/common/Card'
import { Badge } from '@/components/common/Badge'
import { configuracionService } from '@/services/vacantesService'
import { ApiError } from '@/lib/apiClient'
import { MODELOS_OPENROUTER } from '@/lib/modelosOpenRouter'
import type { CifradoSmtp, ConfiguracionGeneral, EstadoLinkedIn, TipoDeCorreo } from '@/types'

function errorMessage(err: unknown): string {
  return err instanceof ApiError ? err.message : 'Ocurrió un error inesperado'
}

/** La página de vuelta del OAuth de LinkedIn en este sitio. Es la que hay que
 *  registrar en la aplicación de LinkedIn, y tiene que coincidir exactamente. */
const RETORNO_DE_ESTE_SITIO = `${window.location.origin}/configuracion/linkedin`

/** Campo de texto normal. */
function Campo({
  etiqueta,
  valor,
  onChange,
  ayuda,
  placeholder,
}: {
  etiqueta: string
  valor: string
  onChange: (v: string) => void
  ayuda?: string
  placeholder?: string
}) {
  return (
    <div>
      <label className="mb-1 block text-sm font-medium text-slate-700">{etiqueta}</label>
      <input
        value={valor}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-brand-500 focus:outline-none focus:ring-1 focus:ring-brand-500"
      />
      {ayuda && <p className="mt-1 text-xs text-slate-500">{ayuda}</p>}
    </div>
  )
}

/** Un `<select>`: a diferencia de `Campo`, aquí solo se puede elegir de la lista, no
 *  escribir cualquier cosa. Para esto sirve justo cuando un valor inventado no
 *  funcionaría (el modelo tiene que existir de verdad en el proveedor). */
function CampoSelector({
  etiqueta,
  valor,
  onChange,
  opciones,
  ayuda,
}: {
  etiqueta: string
  valor: string
  onChange: (v: string) => void
  opciones: { valor: string; etiqueta: string }[]
  ayuda?: string
}) {
  return (
    <div>
      <label className="mb-1 block text-sm font-medium text-slate-700">{etiqueta}</label>
      <select
        value={valor}
        onChange={(e) => onChange(e.target.value)}
        className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-brand-500 focus:outline-none focus:ring-1 focus:ring-brand-500"
      >
        <option value="">Usar el modelo por defecto</option>
        {opciones.map((o) => (
          <option key={o.valor} value={o.valor}>
            {o.etiqueta}
          </option>
        ))}
      </select>
      {ayuda && <p className="mt-1 text-xs text-slate-500">{ayuda}</p>}
    </div>
  )
}

/**
 * Campo de secreto.
 *
 * Nunca muestra el valor guardado, porque la API no lo devuelve: muestra si está
 * puesto y los últimos cuatro caracteres. Dejarlo vacío **no lo borra**; para eso
 * está el botón, que es explícito.
 */
function CampoSecreto({
  etiqueta,
  valor,
  onChange,
  configurado,
  pista,
  ayuda,
}: {
  etiqueta: string
  valor: string
  onChange: (v: string) => void
  configurado: boolean
  pista: string | null
  ayuda?: string
}) {
  return (
    <div>
      <div className="mb-1 flex items-center justify-between">
        <label className="text-sm font-medium text-slate-700">{etiqueta}</label>
        {configurado && (
          <span className="flex items-center gap-1 text-xs text-green-600">
            <Check size={12} /> Configurado {pista}
          </span>
        )}
      </div>
      <input
        type="password"
        value={valor}
        onChange={(e) => onChange(e.target.value)}
        placeholder={configurado ? 'Déjalo vacío para no cambiarlo' : 'Sin configurar'}
        className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-brand-500 focus:outline-none focus:ring-1 focus:ring-brand-500"
      />
      {ayuda && <p className="mt-1 text-xs text-slate-500">{ayuda}</p>}
      {configurado && (
        <button
          type="button"
          onClick={() => onChange('')}
          className="mt-1 text-xs text-red-600 hover:underline"
          title="Lo borra al guardar"
        >
          Borrar el valor guardado
        </button>
      )}
    </div>
  )
}

export function ConfiguracionView() {
  const [config, setConfig] = useState<ConfiguracionGeneral | null>(null)
  const [estadoLinkedIn, setEstadoLinkedIn] = useState<EstadoLinkedIn | null>(null)
  const [cargando, setCargando] = useState(true)
  const [guardando, setGuardando] = useState(false)
  const [tokenPegado, setTokenPegado] = useState('')
  const [guardandoToken, setGuardandoToken] = useState(false)

  // Lo que el usuario escribe. Separado de `config` porque los secretos no se
  // devuelven: aquí vacío significa "no lo toques", no "bórralo".
  const [edicion, setEdicion] = useState<Record<string, string>>({})
  const [probando, setProbando] = useState(false)
  const [resultadoPrueba, setResultadoPrueba] = useState<{ ok: boolean; mensaje: string } | null>(null)
  const [saldoOpenRouter, setSaldoOpenRouter] = useState<{
    usado: number | null
    limite: number | null
    restante: number | null
  } | null>(null)
  const [cargandoSaldo, setCargandoSaldo] = useState(false)

  // Sin elegir, Gmail: es lo que había antes de existir el selector, y no debe
  // cambiarle la conexión a quien ya la tenía puesta.
  const tipoDeCorreo = (edicion.correo_tipo || 'gmail') as TipoDeCorreo
  const cifrado = (edicion.smtp_cifrado || 'starttls') as CifradoSmtp
  const correoListo =
    tipoDeCorreo === 'gmail'
      ? config?.gmail_password_app_configurado && Boolean(config?.gmail_remitente)
      : config?.smtp_password_configurado && Boolean(config?.smtp_servidor && config?.smtp_remitente)

  async function recargar() {
    const [c, e] = await Promise.all([configuracionService.leer(), configuracionService.estadoLinkedIn()])
    setConfig(c)
    setEstadoLinkedIn(e)
    setEdicion({
      empresa_nombre: c.empresa_nombre ?? '',
      linkedin_client_id: c.linkedin_client_id ?? '',
      linkedin_redirect_uri: c.linkedin_redirect_uri ?? '',
      correo_tipo: c.correo_tipo ?? 'gmail',
      gmail_remitente: c.gmail_remitente ?? '',
      smtp_servidor: c.smtp_servidor ?? '',
      smtp_puerto: c.smtp_puerto ?? '',
      smtp_cifrado: c.smtp_cifrado ?? 'starttls',
      smtp_usuario: c.smtp_usuario ?? '',
      smtp_remitente: c.smtp_remitente ?? '',
      dominios_corporativos: c.dominios_corporativos ?? '',
      openrouter_modelo: c.openrouter_modelo ?? '',
      anthropic_modelo: c.anthropic_modelo ?? '',
      linkedin_client_secret: '',
      gmail_password_app: '',
      smtp_password: '',
      openrouter_api_key: '',
      anthropic_api_key: '',
    })
  }

  useEffect(() => {
    recargar()
      .catch((err) => toast.error(errorMessage(err)))
      .finally(() => setCargando(false))
  }, [])

  // El saldo se consulta en vivo a OpenRouter, no se guarda: se vuelve a pedir cada
  // vez que la clave queda configurada (al cargar la pantalla, o justo después de
  // guardarla).
  useEffect(() => {
    if (!config?.openrouter_api_key_configurado) {
      setSaldoOpenRouter(null)
      return
    }
    setCargandoSaldo(true)
    configuracionService
      .saldoOpenRouter()
      .then((s) => setSaldoOpenRouter(s.configurado ? s : null))
      .catch(() => setSaldoOpenRouter(null))
      .finally(() => setCargandoSaldo(false))
  }, [config?.openrouter_api_key_configurado])

  function actualizar(clave: string, valor: string) {
    setEdicion((e) => ({ ...e, [clave]: valor }))
  }

  async function guardar() {
    setGuardando(true)
    try {
      // Los secretos vacíos no se mandan: mandarlos los borraría.
      const payload = { ...edicion }
      for (const clave of [
        'linkedin_client_secret',
        'gmail_password_app',
        'smtp_password',
        'openrouter_api_key',
        'anthropic_api_key',
      ]) {
        if (!payload[clave]) delete payload[clave]
      }
      await configuracionService.guardar(payload)
      await recargar()
      setResultadoPrueba(null)
      toast.success('Configuración guardada')
    } catch (err) {
      toast.error(errorMessage(err))
    } finally {
      setGuardando(false)
    }
  }

  async function probarCorreo() {
    setProbando(true)
    setResultadoPrueba(null)
    try {
      setResultadoPrueba(await configuracionService.probarCorreo())
    } catch (err) {
      setResultadoPrueba({ ok: false, mensaje: errorMessage(err) })
    } finally {
      setProbando(false)
    }
  }

  /**
   * El atajo del generador de tokens del portal de LinkedIn.
   *
   * El backend se lo pregunta a LinkedIn antes de guardarlo, así que un token mal
   * copiado o sin permisos se rechaza aquí y no al intentar publicar.
   */
  async function guardarTokenPegado() {
    setGuardandoToken(true)
    try {
      const estado = await configuracionService.guardarTokenLinkedIn(tokenPegado)
      setEstadoLinkedIn(estado)
      setTokenPegado('')
      toast.success(`Conectado como ${estado.nombre_en_linkedin ?? 'tu cuenta de LinkedIn'}`)
    } catch (err) {
      toast.error(errorMessage(err))
    } finally {
      setGuardandoToken(false)
    }
  }

  async function conectarLinkedIn() {
    try {
      const { url } = await configuracionService.conectarLinkedIn()
      window.location.href = url
    } catch (err) {
      toast.error(errorMessage(err))
    }
  }

  async function desconectarLinkedIn() {
    try {
      await configuracionService.desconectarLinkedIn()
      await recargar()
      toast.success('Cuenta de LinkedIn desconectada')
    } catch (err) {
      toast.error(errorMessage(err))
    }
  }

  if (cargando || !config) {
    return (
      <div className="flex h-64 items-center justify-center text-slate-400">
        <Loader2 className="animate-spin" />
      </div>
    )
  }

  const caducaPronto =
    estadoLinkedIn?.expira_en &&
    new Date(estadoLinkedIn.expira_en).getTime() - Date.now() < 7 * 24 * 60 * 60 * 1000

  return (
    <div className="max-w-3xl space-y-6">
      <div>
        <h1 className="text-xl font-semibold text-slate-900">Configuración</h1>
        <p className="text-sm text-slate-500">
          Credenciales y parámetros de la empresa. Los secretos se guardan cifrados y no vuelven a
          mostrarse.
        </p>
      </div>

      <Card className="p-5 sm:p-6">
        <h2 className="mb-4 text-sm font-semibold text-slate-800">Empresa</h2>
        <div className="space-y-4">
          <Campo
            etiqueta="Nombre de la empresa"
            valor={edicion.empresa_nombre ?? ''}
            onChange={(v) => actualizar('empresa_nombre', v)}
            placeholder="ACME S.A."
          />
          <Campo
            etiqueta="Dominios corporativos"
            valor={edicion.dominios_corporativos ?? ''}
            onChange={(v) => actualizar('dominios_corporativos', v)}
            placeholder="empresa.com, empresa.ec"
            ayuda="Separados por comas. Una vacante interna solo se envía a correos de estos dominios. Si lo dejas vacío, no se restringe."
          />
        </div>
      </Card>

      <Card className="p-5 sm:p-6">
        <div className="mb-4 flex items-center justify-between">
          <h2 className="text-sm font-semibold text-slate-800">LinkedIn</h2>
          {estadoLinkedIn?.cuenta_conectada ? (
            <Badge tone="green">Conectado</Badge>
          ) : (
            <Badge tone="slate">Sin conectar</Badge>
          )}
        </div>

        <div className="mb-4 space-y-2 rounded-lg bg-slate-50 p-3 text-xs text-slate-600">
          <p>
            <strong className="text-slate-800">Esto es opcional.</strong> Para llevar una vacante a
            LinkedIn no hace falta conectar nada aquí: el botón <strong>LinkedIn</strong> de la
            tarjeta de la vacante copia el texto y abre el compositor para que la publiques tú.
          </p>
          <p>
            Conectar sirve para lo otro: que el sistema <strong>publique solo</strong>, sin abrir
            LinkedIn. Para eso LinkedIn exige una aplicación propia —no hay otra vía—, y hay dos
            maneras de enlazarla: pegar un token ya generado, o dejar que la aplicación pida
            permiso.
          </p>
          <p className="flex items-start gap-1.5 text-amber-800">
            <AlertTriangle size={14} className="mt-0.5 shrink-0" />
            <span>
              Se publique como se publique, sale en <strong>el muro de quien conecta su cuenta</strong>.
              La página de empresa y el tablón de empleos exigen ser partner aprobado por LinkedIn.
            </span>
          </p>
        </div>

        {!estadoLinkedIn?.cuenta_conectada && (
          <div className="mb-4 rounded-lg border border-brand-200 bg-brand-50/50 p-3">
            <p className="mb-2 text-xs font-semibold text-slate-800">
              Atajo: pega un token del portal
            </p>
            <p className="mb-2 text-xs text-slate-600">
              En developer.linkedin.com, pestaña <em>Token generator</em>, genera un token con los
              permisos <code className="rounded bg-white px-1">openid</code>,{' '}
              <code className="rounded bg-white px-1">profile</code> y{' '}
              <code className="rounded bg-white px-1">w_member_social</code>, y pégalo aquí. Así no
              hacen falta ni el Client Secret ni la Redirect URI. Caduca a los ~60 días y habrá que
              pegar otro: LinkedIn no lo renueva solo.
            </p>
            <textarea
              value={tokenPegado}
              onChange={(e) => setTokenPegado(e.target.value)}
              rows={3}
              placeholder="AQX..."
              className="w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-xs focus:border-brand-500 focus:outline-none focus:ring-1 focus:ring-brand-500"
            />
            <button
              type="button"
              onClick={guardarTokenPegado}
              disabled={guardandoToken || tokenPegado.trim().length === 0}
              className="mt-2 flex items-center gap-1.5 rounded-lg bg-[#0a66c2] px-3 py-1.5 text-xs font-medium text-white hover:bg-[#004182] disabled:opacity-50"
            >
              {guardandoToken ? <Loader2 size={14} className="animate-spin" /> : <Linkedin size={14} />}
              Conectar con este token
            </button>
          </div>
        )}

        <p className="mb-2 text-xs font-semibold text-slate-800">
          La otra vía: que la aplicación pida permiso ella misma
        </p>
        <p className="mb-3 text-xs text-slate-600">
          Con estos tres datos el botón de abajo lleva a LinkedIn a pedir permiso, y el token se
          renueva sin pegar nada a mano. Necesita que la Redirect URI esté registrada en tu
          aplicación tal cual.
        </p>
        <div className="space-y-4">
          <Campo
            etiqueta="Client ID"
            valor={edicion.linkedin_client_id ?? ''}
            onChange={(v) => actualizar('linkedin_client_id', v)}
            ayuda="De tu app en developer.linkedin.com, pestaña Auth."
          />
          <CampoSecreto
            etiqueta="Client Secret"
            valor={edicion.linkedin_client_secret ?? ''}
            onChange={(v) => actualizar('linkedin_client_secret', v)}
            configurado={config.linkedin_client_secret_configurado}
            pista={config.linkedin_client_secret_pista}
          />
          <div>
            <Campo
              etiqueta="Redirect URI"
              valor={edicion.linkedin_redirect_uri ?? ''}
              onChange={(v) => actualizar('linkedin_redirect_uri', v)}
              placeholder={RETORNO_DE_ESTE_SITIO}
              ayuda="Tiene que coincidir carácter por carácter con la que registraste en LinkedIn; si no, la conexión se corta ahí."
            />
            {edicion.linkedin_redirect_uri !== RETORNO_DE_ESTE_SITIO && (
              <button
                type="button"
                onClick={() => actualizar('linkedin_redirect_uri', RETORNO_DE_ESTE_SITIO)}
                className="mt-1 text-xs text-brand-600 hover:underline"
              >
                Usar la de este sitio: {RETORNO_DE_ESTE_SITIO}
              </button>
            )}
          </div>
        </div>

        <div className="mt-4 flex items-center gap-2 border-t border-slate-100 pt-4">
          {estadoLinkedIn?.cuenta_conectada ? (
            <>
              <div className="flex-1 text-xs text-slate-600">
                Conectado como <strong>{estadoLinkedIn.nombre_en_linkedin}</strong>
                {estadoLinkedIn.expira_en && (
                  <span className={caducaPronto ? 'text-amber-600' : 'text-slate-400'}>
                    {' '}
                    · caduca el {new Date(estadoLinkedIn.expira_en).toLocaleDateString()}
                  </span>
                )}
              </div>
              <button
                onClick={desconectarLinkedIn}
                className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-medium text-slate-600 hover:bg-slate-50"
              >
                Desconectar
              </button>
            </>
          ) : (
            <>
              <p className="flex-1 text-xs text-slate-500">
                {estadoLinkedIn?.credenciales_configuradas
                  ? 'Credenciales listas. Conecta tu cuenta para poder publicar.'
                  : 'Guarda Client ID, Secret y Redirect URI antes de conectar.'}
              </p>
              <button
                onClick={conectarLinkedIn}
                disabled={!estadoLinkedIn?.credenciales_configuradas}
                className="flex items-center gap-1.5 rounded-lg bg-[#0a66c2] px-3 py-1.5 text-xs font-medium text-white hover:bg-[#004182] disabled:opacity-50"
              >
                <Linkedin size={14} /> Conectar cuenta
              </button>
            </>
          )}
        </div>

        {estadoLinkedIn?.cuenta_conectada && caducaPronto && (
          <p className="mt-2 flex items-start gap-1.5 text-xs text-amber-700">
            <Clock size={13} className="mt-0.5 shrink-0" />
            El acceso caduca pronto. LinkedIn no da renovación automática fuera del programa de
            partners: habrá que volver a conectar.
          </p>
        )}
      </Card>

      <Card className="p-5 sm:p-6">
        <div className="mb-4 flex items-center justify-between">
          <h2 className="text-sm font-semibold text-slate-800">Correo</h2>
          {correoListo ? <Badge tone="green">Configurado</Badge> : <Badge tone="slate">Sin configurar</Badge>}
        </div>

        {/* Se eligen los dos por separado porque lo que hay que pedirle a una persona
            es distinto: para Gmail, una contraseña de aplicación; para un servidor
            propio, cinco datos que le tiene que dar su departamento de sistemas. */}
        <div className="mb-5 grid grid-cols-2 gap-3">
          {(
            [
              ['gmail', 'Gmail / Workspace', 'Servidor y puerto ya puestos'],
              ['smtp', 'Servidor propio', 'Correo institucional, cualquier SMTP'],
            ] as [TipoDeCorreo, string, string][]
          ).map(([valor, titulo, detalle]) => (
            <button
              key={valor}
              type="button"
              onClick={() => actualizar('correo_tipo', valor)}
              className={`rounded-lg border p-3 text-left transition-colors ${
                tipoDeCorreo === valor
                  ? 'border-brand-500 bg-brand-50'
                  : 'border-slate-200 hover:border-slate-300 hover:bg-slate-50'
              }`}
            >
              <span
                className={`block text-sm font-medium ${
                  tipoDeCorreo === valor ? 'text-brand-700' : 'text-slate-700'
                }`}
              >
                {titulo}
              </span>
              <span className="mt-0.5 block text-xs text-slate-500">{detalle}</span>
            </button>
          ))}
        </div>

        {tipoDeCorreo === 'gmail' ? (
          <div className="space-y-4">
            <Campo
              etiqueta="Correo remitente"
              valor={edicion.gmail_remitente ?? ''}
              onChange={(v) => actualizar('gmail_remitente', v)}
              placeholder="talento@empresa.com"
            />
            <CampoSecreto
              etiqueta="Contraseña de aplicación"
              valor={edicion.gmail_password_app ?? ''}
              onChange={(v) => actualizar('gmail_password_app', v)}
              configurado={config.gmail_password_app_configurado}
              pista={config.gmail_password_app_pista}
              ayuda="No es la contraseña de la cuenta. Con la verificación en dos pasos activada, genérala en la cuenta de Google (16 caracteres)."
            />
          </div>
        ) : (
          <div className="space-y-4">
            <div className="grid grid-cols-3 gap-3">
              <div className="col-span-2">
                <Campo
                  etiqueta="Servidor"
                  valor={edicion.smtp_servidor ?? ''}
                  onChange={(v) => actualizar('smtp_servidor', v)}
                  placeholder="mail.institucion.edu.ec"
                />
              </div>
              <Campo
                etiqueta="Puerto"
                valor={edicion.smtp_puerto ?? ''}
                onChange={(v) => actualizar('smtp_puerto', v)}
                placeholder="587"
              />
            </div>

            <div>
              <label className="mb-1 block text-sm font-medium text-slate-700">Cifrado</label>
              <div className="grid grid-cols-3 gap-2">
                {(
                  [
                    ['starttls', 'STARTTLS', '587'],
                    ['ssl', 'SSL/TLS', '465'],
                    ['ninguna', 'Ninguno', '25'],
                  ] as [CifradoSmtp, string, string][]
                ).map(([valor, titulo, puerto]) => (
                  <button
                    key={valor}
                    type="button"
                    onClick={() => {
                      actualizar('smtp_cifrado', valor)
                      // El puerto casi siempre va con el cifrado. Se propone, no se impone:
                      // solo se rellena si está vacío, para no pisar un puerto a medida.
                      if (!edicion.smtp_puerto) actualizar('smtp_puerto', puerto)
                    }}
                    className={`rounded-lg border px-3 py-2 text-sm font-medium ${
                      cifrado === valor
                        ? 'border-brand-500 bg-brand-50 text-brand-700'
                        : 'border-slate-300 text-slate-600 hover:bg-slate-50'
                    }`}
                  >
                    {titulo}
                  </button>
                ))}
              </div>
              {cifrado === 'ninguna' && (
                <p className="mt-1 flex items-start gap-1.5 text-xs text-amber-700">
                  <AlertTriangle size={13} className="mt-0.5 shrink-0" />
                  Sin cifrado la contraseña viaja en claro por la red. Úsalo solo en un servidor
                  interno y de confianza.
                </p>
              )}
            </div>

            <Campo
              etiqueta="Correo remitente"
              valor={edicion.smtp_remitente ?? ''}
              onChange={(v) => actualizar('smtp_remitente', v)}
              placeholder="talento@institucion.edu.ec"
              ayuda="La dirección desde la que llegará el correo."
            />
            <Campo
              etiqueta="Usuario (opcional)"
              valor={edicion.smtp_usuario ?? ''}
              onChange={(v) => actualizar('smtp_usuario', v)}
              placeholder="Déjalo vacío si es el mismo que el remitente"
              ayuda="Algunos servidores piden entrar con otra cuenta, por ejemplo dominio\\usuario."
            />
            <CampoSecreto
              etiqueta="Contraseña"
              valor={edicion.smtp_password ?? ''}
              onChange={(v) => actualizar('smtp_password', v)}
              configurado={config.smtp_password_configurado}
              pista={config.smtp_password_pista}
            />
          </div>
        )}

        <div className="mt-5 flex items-center gap-3 border-t border-slate-100 pt-4">
          <p className="flex-1 text-xs text-slate-500">
            Se conecta y autentica sin enviar nada. Guarda antes de probar.
          </p>
          <button
            type="button"
            onClick={probarCorreo}
            disabled={probando}
            className="flex items-center gap-1.5 rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-medium text-slate-600 hover:bg-slate-50 disabled:opacity-50"
          >
            {probando ? <Loader2 size={13} className="animate-spin" /> : <Plug size={13} />}
            Probar conexión
          </button>
        </div>

        {resultadoPrueba && (
          <p
            className={`mt-3 flex items-start gap-1.5 rounded-lg p-3 text-xs ${
              resultadoPrueba.ok ? 'bg-emerald-50 text-emerald-800' : 'bg-red-50 text-red-800'
            }`}
          >
            {resultadoPrueba.ok ? (
              <Check size={14} className="mt-0.5 shrink-0" />
            ) : (
              <AlertTriangle size={14} className="mt-0.5 shrink-0" />
            )}
            {resultadoPrueba.mensaje}
          </p>
        )}
      </Card>

      <Card className="p-5 sm:p-6">
        <div className="mb-4 flex items-center justify-between">
          <h2 className="text-sm font-semibold text-slate-800">Lectura automática del CV</h2>
          {config.openrouter_api_key_configurado || config.anthropic_api_key_configurado ? (
            <Badge tone="green">Configurado</Badge>
          ) : (
            <Badge tone="slate">Sin configurar</Badge>
          )}
        </div>

        <div className="mb-4 space-y-2 rounded-lg bg-slate-50 p-3 text-xs text-slate-600">
          <p>
            Sin ninguna de las dos claves de abajo, el formulario de postulación solo saca unos
            pocos datos del CV con expresiones regulares (nombre, correo, cédula, teléfono) y pide
            completar el resto a mano.
          </p>
          <p>
            Con una clave puesta, lee el documento entero: educación, idiomas y experiencia
            incluidos. Se prueba primero <strong>OpenRouter</strong>; si no está configurado, o si
            falla, se usa <strong>Claude directo</strong> como respaldo.
          </p>
        </div>

        <div className="space-y-4">
          <CampoSecreto
            etiqueta="Clave de OpenRouter"
            valor={edicion.openrouter_api_key ?? ''}
            onChange={(v) => actualizar('openrouter_api_key', v)}
            configurado={config.openrouter_api_key_configurado}
            pista={config.openrouter_api_key_pista}
            ayuda="De openrouter.ai, sección Keys. Es el proveedor que se prueba primero."
          />
          {config.openrouter_api_key_configurado && (
            <div className="rounded-lg bg-slate-50 px-3 py-2 text-xs text-slate-600">
              {cargandoSaldo ? (
                <span className="flex items-center gap-1.5 text-slate-400">
                  <Loader2 size={12} className="animate-spin" /> Consultando saldo de OpenRouter...
                </span>
              ) : saldoOpenRouter ? (
                <span>
                  Gastado en OpenRouter: <strong>${saldoOpenRouter.usado?.toFixed(2) ?? '—'}</strong>
                  {saldoOpenRouter.restante !== null ? (
                    <>
                      {' '}
                      · Disponible: <strong>${saldoOpenRouter.restante.toFixed(2)}</strong> de $
                      {saldoOpenRouter.limite?.toFixed(2)}
                    </>
                  ) : (
                    <> · Sin límite puesto en la clave (paga por consumo)</>
                  )}
                </span>
              ) : (
                <span className="text-slate-400">No se pudo consultar el saldo de OpenRouter ahora mismo.</span>
              )}
            </div>
          )}
          <CampoSelector
            etiqueta="Modelo de OpenRouter"
            valor={edicion.openrouter_modelo ?? ''}
            onChange={(v) => actualizar('openrouter_modelo', v)}
            opciones={MODELOS_OPENROUTER}
            ayuda="Solo se ofrecen los que aceptan imágenes (visión): la lectura manda el CV como foto de cada página."
          />
          <div className="border-t border-slate-100 pt-4">
            <CampoSecreto
              etiqueta="Clave de Claude (respaldo)"
              valor={edicion.anthropic_api_key ?? ''}
              onChange={(v) => actualizar('anthropic_api_key', v)}
              configurado={config.anthropic_api_key_configurado}
              pista={config.anthropic_api_key_pista}
              ayuda="De console.anthropic.com. Opcional: solo se usa si OpenRouter no está configurado o falla."
            />
            <div className="mt-4">
              <Campo
                etiqueta="Modelo de Claude"
                valor={edicion.anthropic_modelo ?? ''}
                onChange={(v) => actualizar('anthropic_modelo', v)}
                placeholder="claude-opus-5-5"
                ayuda="Déjalo vacío para usar el modelo por defecto."
              />
            </div>
          </div>
        </div>
      </Card>

      <button
        onClick={guardar}
        disabled={guardando}
        className="flex w-full items-center justify-center gap-2 rounded-lg bg-brand-600 py-2.5 text-sm font-medium text-white hover:bg-brand-700 disabled:opacity-60"
      >
        {guardando && <Loader2 size={15} className="animate-spin" />}
        Guardar configuración
      </button>
    </div>
  )
}
