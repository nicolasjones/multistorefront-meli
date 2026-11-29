import type { SupabaseClient } from '@supabase/supabase-js'

// MSF-1002: la tienda pública NO carga `@supabase/supabase-js` (213 KB, el segundo chunk más pesado del camino crítico)
// mientras el visitante no tenga sesión. Este módulo es el `supabaseClient` que usan los módulos de la tienda:
//
//   * Sin sesión guardada (el visitante anónimo, el caso del LCP): `rpc(...)` y `getSession()` se resuelven con `fetch`
//     directo a PostgREST con la clave pública, con la misma forma de respuesta `{ data, error }` y las mismas cabeceras
//     que manda supabase-js; las URLs firmadas de imágenes se piden igual (`firmarImagenesAnonimo`).
//   * Con sesión guardada, con un enlace de Auth en la URL (invitación, recuperación), o para cualquier otra llamada
//     (`from(...)`, `storage`, `functions`, `auth.signIn…`), se carga el cliente real con `import('./supabase')` y se
//     reproduce la llamada tal cual: mismo resultado que antes, con un viaje de red más la primera vez.
//
// Es un registrador: cada acceso y llamada se anota y la cadena se ejecuta al `await`. Como los constructores de
// PostgREST, es mutable (`q.eq(...)` sin reasignar también cuenta). Lo síncrono (`onAuthStateChange`) no pasa por acá:
// se usa `suscribirCambiosDeAuth`.
//
// Decisión tomada (delegada): fetch propio de las RPC anónimas en lugar de un «cliente PostgREST mínimo» con su propia
// API: conserva los 63 sitios de llamada y sus pruebas (que simulan `supabaseClient`) y deja a supabase-js como único
// camino para todo lo que lleva sesión.

const URL_SUPABASE: string = import.meta.env.VITE_SUPABASE_URL || 'http://localhost:54321'
const CLAVE_PUBLICA: string = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY || 'missing-anon-key'

type Paso = { prop: string; args?: unknown[] }
type Respuesta = { data: unknown; error: ErrorPostgrest | null; status?: number }
type ErrorPostgrest = { message: string; details: string; hint: string; code: string }

let modulo: Promise<typeof import('./supabase')> | null = null
const alCargar: Array<(c: SupabaseClient) => void> = []

/** Carga (una sola vez) el cliente real. Quien llama decide cuándo; el registrador lo hace solo si hace falta. */
export function cargarClienteSupabase(): Promise<SupabaseClient> {
  if (!modulo) {
    modulo = import('./supabase')
    void modulo.then((m) => { for (const cb of alCargar.splice(0)) cb(m.supabaseClient) }, () => { modulo = null })
  }
  return modulo.then((m) => m.supabaseClient)
}

function almacen(tipo: 'sessionStorage' | 'localStorage'): Storage | null {
  try {
    return typeof window === 'undefined' ? null : window[tipo]
  } catch {
    return null
  }
}

function hayTokenEn(a: Storage | null): boolean {
  try {
    return a ? Object.keys(a).some((k) => k.startsWith('sb-') && k.endsWith('-auth-token')) : false
  } catch {
    return false
  }
}

// ¿La URL trae un enlace de Auth (supabase-js lo procesa al cargarse: `detectSessionInUrl`)?
function hayEnlaceDeAuth(): boolean {
  if (typeof window === 'undefined') return false
  const hash = new URLSearchParams(window.location.hash.replace(/^#/, ''))
  const consulta = new URLSearchParams(window.location.search)
  return hash.has('access_token') || ['recovery', 'invite'].includes(hash.get('type') ?? '') || consulta.has('code') || consulta.has('token_hash')
}

/** `true` si hay algo que el cliente real tiene que atender: una sesión guardada o un enlace de Auth en la URL. */
export function hayQueAtenderSesion(): boolean {
  return hayTokenEn(almacen('sessionStorage')) || hayTokenEn(almacen('localStorage')) || hayEnlaceDeAuth()
}

/** Arranque (main.tsx): si ya se sabe que hará falta el cliente real, empieza a bajarlo en paralelo con el resto. */
export function precargarClienteSiHaceFalta(): void {
  if (hayQueAtenderSesion()) void cargarClienteSupabase().catch(() => undefined)
}

/** Suscripción a los cambios de sesión sin cargar el cliente: queda pendiente hasta que alguien lo cargue. */
export function suscribirCambiosDeAuth(callback: (evento: string) => void): () => void {
  let baja: (() => void) | null = null
  let cancelada = false
  const conectar = (c: SupabaseClient) => {
    if (cancelada) return
    const { data } = c.auth.onAuthStateChange((evento) => callback(evento))
    baja = () => data.subscription.unsubscribe()
  }
  if (modulo) void modulo.then((m) => conectar(m.supabaseClient), () => undefined)
  else alCargar.push(conectar)
  return () => {
    cancelada = true
    baja?.()
    const i = alCargar.indexOf(conectar)
    if (i >= 0) alCargar.splice(i, 1)
  }
}

function cabeceras(esquema?: string): Record<string, string> {
  const h: Record<string, string> = { apikey: CLAVE_PUBLICA, Authorization: `Bearer ${CLAVE_PUBLICA}`, 'Content-Type': 'application/json', 'X-Client-Info': 'msf-tienda-anonima' }
  // PostgREST: en POST el esquema va en `Content-Profile` (lo mismo que hace postgrest-js).
  if (esquema) h['Content-Profile'] = esquema
  return h
}

async function errorDeRespuesta(r: Response): Promise<ErrorPostgrest> {
  try {
    const j = (await r.json()) as Partial<ErrorPostgrest>
    return { message: j.message ?? r.statusText, details: j.details ?? '', hint: j.hint ?? '', code: j.code ?? '' }
  } catch {
    return { message: r.statusText || `HTTP ${r.status}`, details: '', hint: '', code: '' }
  }
}

/** Forma `{ data, error, status }` de postgrest-js para una RPC anónima (POST). Exportado para las pruebas. */
export async function rpcAnonima(nombre: string, args: unknown, esquema?: string): Promise<Respuesta> {
  try {
    const r = await fetch(`${URL_SUPABASE}/rest/v1/rpc/${nombre}`, { method: 'POST', headers: cabeceras(esquema), body: JSON.stringify(args ?? {}) })
    if (!r.ok) return { data: null, error: await errorDeRespuesta(r), status: r.status }
    const texto = await r.text()
    return { data: texto ? JSON.parse(texto) : null, error: null, status: r.status }
  } catch (e) {
    const message = e instanceof Error ? e.message : String(e)
    return { data: null, error: { message, details: '', hint: '', code: '' }, status: 0 }
  }
}

/** Equivalente de `storage.from(bucket).createSignedUrls(rutas, segundos)` con la clave pública y sin sesión. */
export async function firmarImagenesAnonimo(bucket: string, rutas: string[], segundos: number): Promise<{ data: Array<{ path: string | null; signedUrl: string | null; error: string | null }> | null; error: { message: string } | null }> {
  try {
    const r = await fetch(`${URL_SUPABASE}/storage/v1/object/sign/${bucket}`, { method: 'POST', headers: cabeceras(), body: JSON.stringify({ expiresIn: segundos, paths: rutas }) })
    if (!r.ok) return { data: null, error: { message: (await errorDeRespuesta(r)).message } }
    const filas = (await r.json()) as Array<{ error: string | null; path: string | null; signedURL: string | null }>
    return { data: filas.map((f) => ({ ...f, signedUrl: f.signedURL ? encodeURI(`${URL_SUPABASE}/storage/v1${f.signedURL}`) : null })), error: null }
  } catch (e) {
    return { data: null, error: { message: e instanceof Error ? e.message : String(e) } }
  }
}

/** URL pública de un archivo de un bucket público (lo mismo que `getPublicUrl`, síncrono y sin cliente). */
export function urlPublicaDeStorage(bucket: string, ruta: string): string {
  return `${URL_SUPABASE}/storage/v1/object/public/${bucket}/${ruta.split('/').map(encodeURIComponent).join('/')}`
}

// Atajos sin cliente: devuelven la respuesta o `undefined` si hay que usar el cliente real.
function atajo(pasos: Paso[]): Promise<unknown> | undefined {
  if (hayQueAtenderSesion()) return undefined
  const p = pasos
  // auth.getSession() sin sesión guardada: no hay nada que leer.
  if (p.length === 2 && p[0].prop === 'auth' && p[1].prop === 'getSession' && p[1].args) {
    return Promise.resolve({ data: { session: null }, error: null })
  }
  // rpc(nombre, args) anónima, con o sin `schema(x)` delante y sin opciones ni encadenados.
  const rpc = p[p.length - 1]
  const antes = p.slice(0, -1)
  if (rpc?.prop === 'rpc' && rpc.args && rpc.args.length <= 2 && typeof rpc.args[0] === 'string' && antes.every((x) => x.prop === 'schema') && antes.length <= 1) {
    const esquema = antes[0]?.args?.[0]
    return rpcAnonima(rpc.args[0], rpc.args[1], typeof esquema === 'string' ? esquema : undefined)
  }
  return undefined
}

async function reproducir(pasos: Paso[]): Promise<unknown> {
  const rapido = atajo(pasos)
  if (rapido) return rapido
  let actual: unknown = await cargarClienteSupabase()
  let padre: unknown = null
  for (const paso of pasos) {
    padre = actual
    actual = (actual as Record<string, unknown>)[paso.prop]
    if (paso.args) actual = (actual as (...a: unknown[]) => unknown).apply(padre, paso.args)
  }
  return actual
}

function registrador(pasos: Paso[]): unknown {
  const destino = function () {} as unknown as Record<string, unknown>
  const proxy: unknown = new Proxy(destino, {
    get(_t, prop) {
      if (typeof prop === 'symbol') return undefined
      if (prop === 'then') {
        // Un `await` sobre la cadena registrada: se ejecuta una sola vez y se comparte el resultado.
        const resultado = reproducir(pasos)
        return (ok: (v: unknown) => unknown, ko: (e: unknown) => unknown) => resultado.then(ok, ko)
      }
      pasos.push({ prop })
      return proxy
    },
    apply(_t, _this, args) {
      const ultimo = pasos[pasos.length - 1]
      if (ultimo) ultimo.args = args
      return proxy
    },
  })
  return proxy
}

/** Reemplazo de `supabaseClient` para los módulos de la tienda (ver el comentario del módulo). */
export const supabaseClient = new Proxy({} as SupabaseClient, {
  get(_t, prop) {
    if (typeof prop === 'symbol' || prop === 'then') return undefined
    return registrador([{ prop }])
  },
})

/** Cliente `anon` sin sesión (para firmar imágenes): la RPC y la firma anónimas ya no dependen de él. */
export const supabaseSinSesion = new Proxy({} as SupabaseClient, {
  get(_t, prop) {
    if (typeof prop === 'symbol' || prop === 'then') return undefined
    if (prop === 'storage') {
      return {
        from: (bucket: string) => ({
          createSignedUrls: (rutas: string[], segundos: number) => firmarImagenesAnonimo(bucket, rutas, segundos),
        }),
      }
    }
    return registrador([{ prop: '__sinSesion' }])
  },
})
