import { supabaseClient } from './supabaseTienda'

// Fotos de las opiniones (tienda). El archivo viaja a la Edge Function `opinion-foto`, que vuelve a validar todo (firma de bytes,
// tamaño, EXIF) y fija nombre y tipo: acá la validación solo avisa antes de subir. Ninguna llamada manda cliente, cuenta ni ruta:
// la tienda sale del host y la dueña del JWT. El navegador nunca recibe rutas del bucket, solo `foto_id` y una URL firmada de 60 s.

export const MAX_FOTOS_OPINION = 3
export const MAX_BYTES_FOTO = 5 * 1024 * 1024

export type ExtensionFoto = 'jpg' | 'png' | 'webp'
export type FotoOpinion = { fotoId: string; orden: number }

export type ResultadoSubida =
  | { estado: 'ok'; fotoId: string; orden: number }
  | { estado: 'invalido' | 'limite' | 'tope' | 'sin_acceso' | 'error' }
export type ResultadoBorrado = { estado: 'ok' | 'limite' | 'sin_acceso' | 'error' }

export const MENSAJES_FOTO = {
  tipo: 'Solo se aceptan fotos JPG, PNG o WebP.',
  tamano: 'La foto pesa más de 5 MB.',
  vacia: 'El archivo está vacío.',
  cantidad: `Podés adjuntar hasta ${MAX_FOTOS_OPINION} fotos.`,
  invalido: 'No pudimos usar esta foto: revisá que sea JPG, PNG o WebP de hasta 5 MB.',
  limite: 'Hiciste muchas subidas seguidas. Probá de nuevo en un minuto.',
  tope: `Esta opinión ya tiene ${MAX_FOTOS_OPINION} fotos.`,
  sinAcceso: 'Tu cuenta no puede subir fotos en esta tienda.',
  error: 'No pudimos subir esta foto. Probá de nuevo.',
} as const

export function mensajeDeSubida(estado: Exclude<ResultadoSubida['estado'], 'ok'>): string {
  switch (estado) {
    case 'invalido': return MENSAJES_FOTO.invalido
    case 'limite': return MENSAJES_FOTO.limite
    case 'tope': return MENSAJES_FOTO.tope
    case 'sin_acceso': return MENSAJES_FOTO.sinAcceso
    default: return MENSAJES_FOTO.error
  }
}

const ASCII = (bytes: Uint8Array, desde: number, texto: string): boolean => texto.split('').every((letra, i) => bytes[desde + i] === letra.charCodeAt(0))

// Tipo por contenido (los primeros bytes), nunca por extensión ni por `file.type`. SVG, GIF y cualquier otro formato dan `null`.
export function detectarTipoFoto(bytes: Uint8Array): ExtensionFoto | null {
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return 'jpg'
  if (bytes.length >= 8 && bytes[0] === 0x89 && ASCII(bytes, 1, 'PNG') && bytes[4] === 0x0d && bytes[5] === 0x0a && bytes[6] === 0x1a && bytes[7] === 0x0a) return 'png'
  if (bytes.length >= 12 && ASCII(bytes, 0, 'RIFF') && ASCII(bytes, 8, 'WEBP')) return 'webp'
  return null
}

function leerPrimerosBytes(archivo: Blob, cantidad = 16): Promise<Uint8Array> {
  return new Promise((resolver, rechazar) => {
    const lector = new FileReader()
    lector.onerror = () => rechazar(new Error('lectura'))
    lector.onload = () => resolver(new Uint8Array(lector.result as ArrayBuffer))
    lector.readAsArrayBuffer(archivo.slice(0, cantidad))
  })
}

export type ResultadoValidacionFotos = { aceptadas: File[]; errores: string[] }

// Valida los archivos elegidos contra las fotos que ya hay (`yaHay`). Devuelve los aceptados y un mensaje por cada rechazo,
// con el nombre del archivo. Pasar del tope rechaza los que sobran, no todo el lote.
export async function validarFotos(archivos: File[], yaHay: number): Promise<ResultadoValidacionFotos> {
  const aceptadas: File[] = []
  const errores: string[] = []
  for (const archivo of archivos) {
    const nombre = archivo.name || 'La foto'
    if (yaHay + aceptadas.length >= MAX_FOTOS_OPINION) { errores.push(`${nombre}: ${MENSAJES_FOTO.cantidad}`); continue }
    if (archivo.size === 0) { errores.push(`${nombre}: ${MENSAJES_FOTO.vacia}`); continue }
    if (archivo.size > MAX_BYTES_FOTO) { errores.push(`${nombre}: ${MENSAJES_FOTO.tamano}`); continue }
    let tipo: ExtensionFoto | null = null
    try { tipo = detectarTipoFoto(await leerPrimerosBytes(archivo)) } catch { tipo = null }
    if (!tipo) { errores.push(`${nombre}: ${MENSAJES_FOTO.tipo}`); continue }
    aceptadas.push(archivo)
  }
  return { aceptadas, errores }
}

// --- Edge Function `opinion-foto` ---
const URL_FUNCION = (): string => `${import.meta.env.VITE_SUPABASE_URL || 'http://localhost:54321'}/functions/v1/opinion-foto`
const CLAVE_PUBLICA = (): string => import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY || 'missing-anon-key'

function direccion(accion: string, parametros: Record<string, string>): string {
  const consulta = new URLSearchParams({ accion, ...parametros })
  return `${URL_FUNCION()}?${consulta.toString()}`
}

function cabeceras(jwt: string | null, extra: Record<string, string> = {}): Record<string, string> {
  return { apikey: CLAVE_PUBLICA(), ...(jwt ? { Authorization: `Bearer ${jwt}` } : {}), ...extra }
}

const comoObjeto = (valor: unknown): Record<string, unknown> | null => (valor !== null && typeof valor === 'object' && !Array.isArray(valor) ? (valor as Record<string, unknown>) : null)
const ESTADOS_SUBIDA = new Set(['invalido', 'limite', 'tope', 'sin_acceso', 'error'])

// JWT de la cuenta en sesión, o `null` si no hay (o no se pudo leer).
export async function jwtDeSesion(): Promise<string | null> {
  try {
    const { data } = await supabaseClient.auth.getSession()
    return data?.session?.access_token ?? null
  } catch {
    return null
  }
}

async function leerJson(respuesta: Response): Promise<Record<string, unknown> | null> {
  try { return comoObjeto(await respuesta.json()) } catch { return null }
}

export async function subirFotoOpinion(host: string, opinionId: string, archivo: Blob, jwt: string | null): Promise<ResultadoSubida> {
  if (!jwt) return { estado: 'sin_acceso' }
  try {
    const respuesta = await fetch(direccion('subir', { host, opinion_id: opinionId }), { method: 'POST', headers: cabeceras(jwt, { 'Content-Type': 'application/octet-stream' }), body: archivo })
    if (respuesta.status === 401 || respuesta.status === 403) return { estado: 'sin_acceso' }
    if (respuesta.status === 429) return { estado: 'limite' }
    const cuerpo = await leerJson(respuesta)
    if (cuerpo?.estado === 'ok' && typeof cuerpo.foto_id === 'string' && typeof cuerpo.orden === 'number') return { estado: 'ok', fotoId: cuerpo.foto_id, orden: cuerpo.orden }
    if (typeof cuerpo?.estado === 'string' && ESTADOS_SUBIDA.has(cuerpo.estado)) return { estado: cuerpo.estado as Exclude<ResultadoSubida['estado'], 'ok'> }
    return { estado: 'error' }
  } catch {
    return { estado: 'error' }
  }
}

// Idempotente: quitar una foto que ya no está también da `ok`.
export async function borrarFotoOpinion(host: string, fotoId: string, jwt: string | null): Promise<ResultadoBorrado> {
  if (!jwt) return { estado: 'sin_acceso' }
  try {
    const respuesta = await fetch(direccion('borrar', { host, foto_id: fotoId }), { method: 'POST', headers: cabeceras(jwt) })
    if (respuesta.status === 401 || respuesta.status === 403) return { estado: 'sin_acceso' }
    if (respuesta.status === 429) return { estado: 'limite' }
    const cuerpo = await leerJson(respuesta)
    if (cuerpo?.estado === 'ok') return { estado: 'ok' }
    if (cuerpo?.estado === 'sin_acceso' || cuerpo?.estado === 'limite') return { estado: cuerpo.estado }
    return { estado: 'error' }
  } catch {
    return { estado: 'error' }
  }
}

// URL firmada (60 s) de una foto, o `null` si el servidor responde 404 (inexistente, no aceptada, otra tienda, función apagada) o
// falla: la interfaz no distingue los casos. La sesión es opcional: sirve para que la dueña vea sus fotos pendientes.
export async function firmarFotoOpinion(host: string, fotoId: string, jwt: string | null = null): Promise<string | null> {
  try {
    const respuesta = await fetch(direccion('firmar', { host, foto_id: fotoId }), { method: 'GET', headers: cabeceras(jwt) })
    if (!respuesta.ok) return null
    const cuerpo = await leerJson(respuesta)
    return typeof cuerpo?.url === 'string' && /^https?:\/\//.test(cuerpo.url) ? cuerpo.url : null
  } catch {
    return null
  }
}
