const API_BASE_URL = import.meta.env.VITE_API_BASE_URL ?? 'http://localhost:8000/api/v1'
const AUTH_STORAGE_KEY = 'ats-auth'

export class ApiError extends Error {
  status: number
  constructor(status: number, message: string) {
    super(message)
    this.status = status
  }
}

function getToken(): string | null {
  try {
    const raw = localStorage.getItem(AUTH_STORAGE_KEY)
    if (!raw) return null
    const parsed = JSON.parse(raw)
    return parsed?.state?.token ?? null
  } catch {
    return null
  }
}

async function handleResponse<T>(response: Response): Promise<T> {
  if (response.status === 401) {
    window.dispatchEvent(new Event('ats:unauthorized'))
  }
  if (!response.ok) {
    let detail = response.statusText
    try {
      const body = await response.json()
      detail = body.detail ?? detail
    } catch {
      /* respuesta sin cuerpo JSON */
    }
    throw new ApiError(response.status, typeof detail === 'string' ? detail : JSON.stringify(detail))
  }
  if (response.status === 204) return undefined as T
  return (await response.json()) as T
}

function authHeaders(): HeadersInit {
  const token = getToken()
  return token ? { Authorization: `Bearer ${token}` } : {}
}

interface RequestOptions {
  params?: Record<string, string | number | boolean | undefined>
}

function buildUrl(path: string, params?: RequestOptions['params']): string {
  // `new URL(..., base)`: si `API_BASE_URL` ya es absoluta (desarrollo), la base se
  // ignora; si es relativa (`/api/v1`, producción detrás de nginx), se resuelve contra
  // el propio origen. Sin la base, una ruta relativa hace que `new URL` lance
  // "Invalid URL" — justo lo que pasaba en producción.
  const url = new URL(`${API_BASE_URL}${path}`, window.location.origin)
  if (params) {
    for (const [key, value] of Object.entries(params)) {
      if (value !== undefined && value !== null && value !== '') url.searchParams.set(key, String(value))
    }
  }
  return url.toString()
}

export async function apiGet<T>(path: string, options?: RequestOptions): Promise<T> {
  const response = await fetch(buildUrl(path, options?.params), { headers: { ...authHeaders() } })
  return handleResponse<T>(response)
}

export async function apiPost<T>(path: string, body?: unknown): Promise<T> {
  const response = await fetch(buildUrl(path), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...authHeaders() },
    body: body === undefined ? undefined : JSON.stringify(body),
  })
  return handleResponse<T>(response)
}

export async function apiPatch<T>(path: string, body?: unknown): Promise<T> {
  const response = await fetch(buildUrl(path), {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json', ...authHeaders() },
    body: body === undefined ? undefined : JSON.stringify(body),
  })
  return handleResponse<T>(response)
}

export async function apiPut<T>(path: string, body?: unknown): Promise<T> {
  const response = await fetch(buildUrl(path), {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json', ...authHeaders() },
    body: body === undefined ? undefined : JSON.stringify(body),
  })
  return handleResponse<T>(response)
}

export async function apiDelete<T>(path: string): Promise<T> {
  const response = await fetch(buildUrl(path), { method: 'DELETE', headers: { ...authHeaders() } })
  return handleResponse<T>(response)
}

/**
 * Para una URL que ya viene absoluta desde el backend (p. ej. `cv_documento_url`,
 * que ya trae el prefijo `/api/v1`), no una ruta relativa a construir con
 * `buildUrl`. Se usa para los archivos privados que hace falta mostrar o imprimir
 * en el navegador (el CV), que necesitan el header de autenticación y por eso no se
 * pueden poner directo en un `src`.
 */
export async function apiGetBlob(pathAbsoluto: string): Promise<Blob> {
  const origen = API_BASE_URL.startsWith('http') ? new URL(API_BASE_URL).origin : window.location.origin
  const response = await fetch(new URL(pathAbsoluto, origen).toString(), { headers: { ...authHeaders() } })
  if (response.status === 401) window.dispatchEvent(new Event('ats:unauthorized'))
  if (!response.ok) throw new ApiError(response.status, response.statusText)
  return response.blob()
}

export async function apiUpload<T>(
  path: string,
  file: File | null,
  datos: Record<string, string> = {}
): Promise<T> {
  const formData = new FormData()
  if (file) formData.append('file', file)
  for (const [campo, valor] of Object.entries(datos)) formData.append(campo, valor)
  const response = await fetch(buildUrl(path), { method: 'POST', headers: { ...authHeaders() }, body: formData })
  return handleResponse<T>(response)
}

/** Para un lote: varios archivos bajo el mismo campo, como espera FastAPI con `list[UploadFile]`. */
export async function apiUploadMuchos<T>(path: string, campo: string, archivos: File[]): Promise<T> {
  const formData = new FormData()
  for (const archivo of archivos) formData.append(campo, archivo)
  const response = await fetch(buildUrl(path), { method: 'POST', headers: { ...authHeaders() }, body: formData })
  return handleResponse<T>(response)
}
