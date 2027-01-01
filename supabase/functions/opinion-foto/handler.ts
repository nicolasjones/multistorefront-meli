// Lógica de `opinion-foto` (F-OPI-22): subir, borrar, firmar y barrer las fotos de las opiniones de la tienda. Dependencias
// inyectadas (cliente Supabase, almacenamiento, reloj) para probarla con `node --test` sin red (handler.test.ts); `index.ts` cablea
// los clientes reales. La service-role vive solo en el servidor. Ninguna respuesta devuelve rutas: solo `foto_id` y URLs firmadas de 60 s.
import { Buffer } from 'node:buffer'
import { createHmac, timingSafeEqual } from 'node:crypto'
import { registrarErrorDeBase } from '../_shared/log-seguro.ts'
import { SIN_IP, ipDelCliente } from '../_shared/ip-cliente.ts'
import { EXTENSIONES, TOPE_BYTES, leerConTope, validarYSanear } from './imagen.ts'

export const SEGUNDOS_URL = 60
export const SALTOS_PROXY_CONFIABLES = 1

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const HOST = /^[a-z0-9]([a-z0-9.-]{0,251}[a-z0-9])?$/i
const RUTA = /^[0-9a-f-]{36}\/[0-9a-f-]{36}\/[0-9a-f-]{36}\/[0-9a-f-]{36}(\.(jpg|png|webp))?$/i
// Prefijo de una reserva: la ruta sin extensión.
const PREFIJO = /^[0-9a-f-]{36}\/[0-9a-f-]{36}\/[0-9a-f-]{36}\/[0-9a-f-]{36}$/i
const ESTADOS = new Set(['ok', 'sin_acceso', 'limite', 'tope', 'invalido', 'error'])

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
}
const seguridad = { 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer', 'X-Robots-Tag': 'noindex', 'X-Content-Type-Options': 'nosniff' }
const responder = (cuerpo: unknown, status = 200, extra: Record<string, string> = {}) =>
  new Response(JSON.stringify(cuerpo), { status, headers: { ...cors, ...seguridad, 'Content-Type': 'application/json', ...extra } })
const sinCuerpo = (status: number) => new Response(null, { status, headers: { ...cors, ...seguridad } })
const noEncontrada = () => responder({ estado: 'no_encontrada' }, 404)

type Resultado<T = unknown> = Promise<{ data: T; error: { message?: string; code?: string } | null }>

export type Deps = {
  /** Sal de servidor del HMAC de la IP (SEGUIMIENTO_IP_SALT). */
  sal: string | undefined
  saltosProxy?: number
  /** Service-role key, solo para autorizar el barrido global; nunca se loguea. */
  claveServicio: string | undefined
  /** uid de la cuenta dueña del JWT, o null si no es una sesión válida. */
  usuarioDe(jwt: string): Promise<string | null>
  /** RPC ejecutada con el JWT de la persona (rige su autorización). */
  rpcUsuario(jwt: string, nombre: string, args: Record<string, unknown>): Resultado
  /** RPC con la service-role (solo funciones cerradas a service_role). */
  rpcServicio(nombre: string, args: Record<string, unknown>): Resultado
  almacen: {
    subir(ruta: string, bytes: Uint8Array, contentType: string): Promise<{ message?: string } | null>
    borrar(rutas: string[]): Promise<{ message?: string } | null>
    listar(prefijo: string): Promise<string[]>
    firmar(ruta: string, segundos: number): Promise<string | null>
  }
}

const bearer = (req: Request) => {
  const m = /^Bearer\s+(\S+)$/i.exec(req.headers.get('authorization') ?? '')
  return m ? m[1] : null
}
const estadoDe = (data: unknown): string => {
  const e = (data as { estado?: unknown } | null)?.estado
  return typeof e === 'string' && ESTADOS.has(e) ? e : 'error'
}
// Rutas posibles de una foto cuya extensión se desconoce (reserva sin confirmar): limpiar un objeto huérfano.
const candidatas = (ruta: string): string[] => {
  const base = ruta.replace(/\.(jpg|png|webp)$/i, '')
  return EXTENSIONES.map((e) => `${base}.${e}`)
}

export async function manejar(req: Request, deps: Deps): Promise<Response> {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: { ...cors, ...seguridad } })
  const url = new URL(req.url)
  const accion = url.searchParams.get('accion')
  try {
    if (accion === 'subir' && req.method === 'POST') return await subir(req, url, deps)
    if (accion === 'borrar' && req.method === 'POST') return await borrar(req, url, deps)
    if (accion === 'firmar' && req.method === 'GET') return await firmar(req, url, deps)
    if (accion === 'barrer' && req.method === 'POST') return await barrer(req, deps)
    return responder({ estado: 'invalido' }, ['subir', 'borrar', 'firmar', 'barrer'].includes(accion ?? '') ? 405 : 400)
  } catch (error) {
    registrarErrorDeBase('opinion-foto: fallo inesperado', error)
    return accion === 'firmar' ? responder({ estado: 'error' }, 503) : responder({ estado: 'error' })
  }
}

async function subir(req: Request, url: URL, deps: Deps): Promise<Response> {
  const jwt = bearer(req)
  if (!jwt || !(await deps.usuarioDe(jwt))) return sinCuerpo(401)
  const host = (url.searchParams.get('host') ?? '').toLowerCase()
  const opinionId = url.searchParams.get('opinion_id') ?? ''
  if (!HOST.test(host) || !UUID.test(opinionId)) return responder({ estado: 'invalido' })
  // Un cuerpo que ya declara más del tope se rechaza sin gastar una reserva ni cupo.
  const declarado = Number(req.headers.get('content-length'))
  if (Number.isFinite(declarado) && declarado > TOPE_BYTES) return responder({ estado: 'invalido' })

  const reserva = await deps.rpcUsuario(jwt, 'reservar_foto_opinion_por_dominio', { host, opinion_id: opinionId })
  if (reserva.error) { registrarErrorDeBase('opinion-foto: reservar', reserva.error); return responder({ estado: 'error' }) }
  const estado = estadoDe(reserva.data)
  if (estado !== 'ok') return responder({ estado })
  const r = reserva.data as { foto_id?: unknown; orden?: unknown }
  const fotoId = typeof r.foto_id === 'string' && UUID.test(r.foto_id) ? r.foto_id : null
  if (!fotoId) return responder({ estado: 'error' })
  const orden = r.orden

  const quitar = (ruta: string | null, subido: boolean) => limpiar(deps, jwt, host, fotoId, ruta, subido)
  let ruta: string | null = null
  let subido = false
  try {
    const rutaR = await deps.rpcServicio('ruta_foto_opinion', { p_foto_id: fotoId })
    const prefijo = typeof rutaR.data === 'string' ? rutaR.data : null
    if (rutaR.error || !prefijo || !PREFIJO.test(prefijo)) { await quitar(null, false); return responder({ estado: 'error' }) }

    const crudo = await leerConTope(req.body)
    const imagen = crudo ? validarYSanear(crudo) : null
    if (!imagen) { await quitar(null, false); return responder({ estado: 'invalido' }) }

    ruta = `${prefijo}.${imagen.tipo}`
    const falloSubida = await deps.almacen.subir(ruta, imagen.bytes, imagen.contentType)
    if (falloSubida) { registrarErrorDeBase('opinion-foto: subir', falloSubida); await quitar(ruta, true); return responder({ estado: 'error' }) }
    subido = true

    const conf = await deps.rpcUsuario(jwt, 'confirmar_foto_opinion_por_dominio', { host, foto_id: fotoId, extension: imagen.tipo })
    const estadoConf = conf.error ? 'error' : estadoDe(conf.data)
    if (estadoConf !== 'ok') { await quitar(ruta, true); return responder({ estado: estadoConf }) }
    return responder({ estado: 'ok', foto_id: fotoId, orden })
  } catch (error) {
    registrarErrorDeBase('opinion-foto: subir', error)
    await quitar(ruta, subido)
    return responder({ estado: 'error' })
  }
}

async function limpiar(deps: Deps, jwt: string, host: string, fotoId: string, ruta: string | null, subido: boolean) {
  if (subido && ruta) await deps.almacen.borrar(candidatas(ruta)).catch((e) => registrarErrorDeBase('opinion-foto: no se pudo borrar el objeto', e))
  await deps.rpcUsuario(jwt, 'quitar_foto_opinion_por_dominio', { host, foto_id: fotoId }).catch((e) => registrarErrorDeBase('opinion-foto: no se pudo liberar la reserva', e))
}

async function borrar(req: Request, url: URL, deps: Deps): Promise<Response> {
  const jwt = bearer(req)
  if (!jwt || !(await deps.usuarioDe(jwt))) return sinCuerpo(401)
  const host = (url.searchParams.get('host') ?? '').toLowerCase()
  const fotoId = url.searchParams.get('foto_id') ?? ''
  if (!HOST.test(host) || !UUID.test(fotoId)) return responder({ estado: 'invalido' })
  const rutaR = await deps.rpcServicio('ruta_foto_opinion', { p_foto_id: fotoId })
  const ruta = !rutaR.error && typeof rutaR.data === 'string' && RUTA.test(rutaR.data) ? rutaR.data : null
  const quitada = await deps.rpcUsuario(jwt, 'quitar_foto_opinion_por_dominio', { host, foto_id: fotoId })
  if (quitada.error) { registrarErrorDeBase('opinion-foto: quitar', quitada.error); return responder({ estado: 'error' }) }
  const estado = estadoDe(quitada.data)
  if (estado !== 'ok') return responder({ estado })
  // Solo si la RPC borró una fila de ESTA cuenta (`borrada === true`): una foto ajena o inexistente responde ok sin borrada y su
  // archivo no se toca (si no, cualquier cuenta podría borrar archivos ajenos).
  if (ruta && (quitada.data as { borrada?: unknown } | null)?.borrada === true) {
    const falla = await deps.almacen.borrar(candidatas(ruta))
    if (falla) registrarErrorDeBase('opinion-foto: borrar objeto (lo recoge el barrido)', falla)
  }
  return responder({ estado: 'ok' })
}

async function firmar(req: Request, url: URL, deps: Deps): Promise<Response> {
  const host = (url.searchParams.get('host') ?? '').toLowerCase()
  const fotoId = url.searchParams.get('foto_id') ?? ''
  if (!HOST.test(host) || !UUID.test(fotoId)) return noEncontrada()
  // Cupo por visitante: sin IP resoluble (o sin sal) falla cerrado, sin firmar.
  const ip = ipDelCliente(req.headers, deps.saltosProxy ?? SALTOS_PROXY_CONFIABLES)
  if (ip === SIN_IP || !deps.sal) return responder({ estado: 'limite' }, 429, { 'Retry-After': '60' })
  const visitante = createHmac('sha256', deps.sal).update(ip).digest('hex')
  const cupo = await deps.rpcServicio('limite_foto_visitante', { p_visitante: visitante })
  if (cupo.error) { registrarErrorDeBase('opinion-foto: cupo de firma', cupo.error); return responder({ estado: 'error' }, 503) }
  if (cupo.data !== true) return responder({ estado: 'limite' }, 429, { 'Retry-After': '60' })

  const jwt = bearer(req)
  const uid = jwt ? await deps.usuarioDe(jwt) : null
  const r = await deps.rpcServicio('foto_opinion_para_firmar', { p_host: host, p_foto_id: fotoId, p_uid: uid })
  if (r.error) { registrarErrorDeBase('opinion-foto: autorizar firma', r.error); return responder({ estado: 'error' }, 503) }
  const ruta = typeof r.data === 'string' && RUTA.test(r.data) ? r.data : null
  if (!ruta) return noEncontrada()
  const firmada = await deps.almacen.firmar(ruta, SEGUNDOS_URL)
  return firmada ? responder({ url: firmada }) : noEncontrada()
}

function claveIgual(a: string, b: string): boolean {
  const x = Buffer.from(a)
  const y = Buffer.from(b)
  return x.length === y.length && timingSafeEqual(x, y)
}

async function barrer(req: Request, deps: Deps): Promise<Response> {
  const token = bearer(req)
  if (!token) return sinCuerpo(401)
  let organizacion: string | null = null
  if (deps.claveServicio && claveIgual(token, deps.claveServicio)) {
    organizacion = null // global
  } else {
    const uid = await deps.usuarioDe(token)
    if (!uid) return sinCuerpo(401)
    const org = await deps.rpcServicio('organizacion_del_administrador', { p_uid: uid })
    if (org.error || typeof org.data !== 'string' || !UUID.test(org.data)) return sinCuerpo(403)
    organizacion = org.data
  }
  const prefijo = organizacion ? `${organizacion}/` : ''
  // Orden: PRIMERO el listado del bucket y DESPUÉS las rutas vigentes. Una subida concurrente que reserva, sube y confirma entre
  // ambas lecturas queda en las vigentes (leídas después); al revés, su objeto aparecería «sin fila» y se borraría.
  const objetos = (await deps.almacen.listar(prefijo)).filter((o) => o.startsWith(prefijo))
  const vigentesR = await deps.rpcServicio('rutas_fotos_vigentes', { p_organizacion: organizacion })
  if (vigentesR.error || !Array.isArray(vigentesR.data)) { registrarErrorDeBase('opinion-foto: rutas vigentes', vigentesR.error); return responder({ estado: 'error' }, 500) }
  // Las reservas vigentes devuelven las tres extensiones posibles: la comparación es por igualdad exacta.
  const vigentes = new Set((vigentesR.data as unknown[]).filter((v): v is string => typeof v === 'string'))
  const huerfanos = objetos.filter((o) => !vigentes.has(o))
  let borrados = 0
  for (let i = 0; i < huerfanos.length; i += 100) {
    const lote = huerfanos.slice(i, i + 100)
    const falla = await deps.almacen.borrar(lote)
    if (falla) registrarErrorDeBase('opinion-foto: barrido', falla)
    else borrados += lote.length
  }
  return responder({ borrados })
}
