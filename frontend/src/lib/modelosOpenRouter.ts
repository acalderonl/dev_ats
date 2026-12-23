/**
 * Modelos de OpenRouter que se ofrecen en Configuración para la lectura de CV.
 *
 * OpenRouter da acceso a cientos de modelos, la mayoría sin visión (no sirven: la
 * lectura manda el CV como imagen) o pensados para otra cosa (embeddings, código).
 * Esta es una selección curada de los que sí aceptan imágenes, para que el selector
 * no obligue a copiar un identificador a mano ni a elegir uno que no va a funcionar.
 *
 * El identificador es el mismo que usa OpenRouter en su API (`proveedor/modelo`).
 */
export const MODELOS_OPENROUTER: { valor: string; etiqueta: string }[] = [
  { valor: 'anthropic/claude-opus-5-5', etiqueta: 'Claude Opus 5.5 — el más capaz (por defecto)' },
  { valor: 'anthropic/claude-sonnet-5-5', etiqueta: 'Claude Sonnet 5.5 — equilibrado' },
  { valor: 'anthropic/claude-haiku-5-5', etiqueta: 'Claude Haiku 5.5 — económico y rápido' },
  { valor: 'google/gemini-3.1-pro-preview', etiqueta: 'Gemini 3.1 Pro — muy capaz' },
  { valor: 'google/gemini-3-flash-preview', etiqueta: 'Gemini 3 Flash — equilibrado' },
  { valor: 'google/gemini-2.5-pro', etiqueta: 'Gemini 2.5 Pro' },
  { valor: 'google/gemini-2.5-flash', etiqueta: 'Gemini 2.5 Flash — económico' },
  { valor: 'google/gemini-2.5-flash-lite', etiqueta: 'Gemini 2.5 Flash Lite — el más barato' },
  { valor: 'openai/gpt-5.2', etiqueta: 'GPT-5.2 — muy capaz' },
  { valor: 'openai/gpt-5-mini', etiqueta: 'GPT-5 Mini — equilibrado' },
  { valor: 'openai/gpt-4.1', etiqueta: 'GPT-4.1' },
  { valor: 'openai/gpt-4o', etiqueta: 'GPT-4o' },
  { valor: 'openai/gpt-4o-mini', etiqueta: 'GPT-4o Mini — económico' },
]
