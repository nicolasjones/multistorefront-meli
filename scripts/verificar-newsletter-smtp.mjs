#!/usr/bin/env node
// Verificación del correo de confirmación del newsletter contra un SMTP real o un buzón de pruebas (MSF-978, T034). Manual y
// opt-in: NO corre en `pnpm test` ni en el CI (el CI no tiene Kestra ni SMTP). Guía completa en docs/newsletter.md
// («Verificación contra SMTP real») y códigos de salida abajo.
//
// Qué recorre (el camino real de una persona, sin atajos de base):
//   1. se suscribe con `publico.suscribirse_newsletter` (la RPC pública que usa el pie de la tienda) con un correo único de la corrida;
//   2. espera a que el flow `newsletter-confirmaciones` de Kestra (corre cada minuto) lo envíe por el SMTP de Kestra;
//   3. con MAILPIT_URL, lee el mensaje del buzón de pruebas (API de Mailpit, el que levanta `supabase start` local o un Mailpit/Inbucket
//      compatible con esa API) y comprueba: asunto, remitente con el nombre de la tienda, y UN enlace
//      `https://<dominio>/newsletter/confirmar/<token>` con el dominio de la tienda y un token de 64 hex;
//   4. confirma con `publico.confirmar_newsletter(host, token)` (lo que hace la página del enlace) y repite la confirmación (idempotente).
//
// Códigos de salida (un `0` SÍ significa «verificado por la máquina»):
//   0 = verificado: el correo de ESTA corrida llegó al buzón, con el enlace correcto, y la confirmación funcionó.
//   1 = falló una comprobación (no llegó a tiempo, enlace/asunto/remitente incorrectos, la confirmación no dio `ok`).
//   2 = uso incorrecto: falta una variable de entorno.
//   3 = la suscripción se aceptó y el SMTP/Kestra la procesó, pero SIN buzón de pruebas (sin MAILPIT_URL) la ENTREGA se confirma a mano
//       en CORREO_PRUEBA: el guion no confirma nada en ese caso (el token solo existe dentro del correo).
//
// Variables (nunca se commitean valores reales):
//   SUPABASE_URL        base de la API, p. ej. http://127.0.0.1:54321 (sin /rest/v1)
//   SUPABASE_ANON_KEY   clave anónima (publishable) del entorno; el guion NO usa la service-role
//   TIENDA_HOST         dominio público de la tienda con la bandera y el interruptor del newsletter encendidos
//   CORREO_PRUEBA       casilla destino (obligatoria sin MAILPIT_URL). Con MAILPIT_URL es el prefijo de un correo único `<usuario>+<marca>@<dominio>`;
//                       por omisión `verificacion-newsletter@example.com`
//   MAILPIT_URL         opcional, p. ej. http://127.0.0.1:54324 (buzón de pruebas con API de Mailpit)
//   ESPERA_SEGUNDOS     tope de espera del correo (por omisión 180: el flow corre cada minuto; máximo 900)
import { randomBytes, randomUUID } from 'node:crypto'
import { pathToFileURL } from 'node:url'

export const ESPERA_POR_OMISION_S = 180
export const ESPERA_MAXIMA_S = 900
const SONDEO_MS = 3000
const TOPE_FETCH_MS = 15_000

export class ErrorUso extends Error {}
// Fallo de red o de conexión con la API o el buzón: se informa con un mensaje claro y código de salida 1 (nunca un stack).
export class ErrorRed extends Error {}

// Solo http(s): `file:`, `javascript:` u otro esquema no es una URL de servicio.
export function validarUrlHttp(nombre, valor) {
  let u
  try {
    u = new URL(valor)
  } catch {
    throw new ErrorUso(`${nombre} no es una URL válida.`)
  }
  if (u.protocol !== 'http:' && u.protocol !== 'https:') throw new ErrorUso(`${nombre} debe empezar con http:// o https://.`)
  return valor.replace(/\/$/, '')
}

// Correo único de la corrida: el buzón puede tener mensajes de corridas anteriores y solo vale el de ESTA.
export function correoDeCorrida(base, marca) {
  const texto = String(base ?? '').trim() || 'verificacion-newsletter@example.com'
  const arroba = texto.lastIndexOf('@')
  if (arroba < 1 || arroba === texto.length - 1) throw new ErrorUso(`CORREO_PRUEBA no es un correo válido: ${JSON.stringify(texto)}.`)
  const usuario = texto.slice(0, arroba).split('+')[0]
  return `${usuario}+${marca}${texto.slice(arroba)}`
}

export function leerEspera(crudo) {
  const n = Number(crudo)
  if (crudo === undefined || crudo === '' || !Number.isFinite(n) || n <= 0) return ESPERA_POR_OMISION_S
  return Math.min(n, ESPERA_MAXIMA_S)
}

const escaparRegex = (t) => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

// Extrae los enlaces de confirmación del HTML del correo. Devuelve { enlaces, tokens } con los que apuntan al dominio de la tienda.
export function extraerEnlacesConfirmacion(html, host) {
  const re = new RegExp(`https://${escaparRegex(host)}/newsletter/confirmar/([A-Za-z0-9_-]+)`, 'g')
  const enlaces = [...String(html ?? '').matchAll(re)].map((m) => ({ enlace: m[0], token: m[1] }))
  return enlaces
}

// Evalúa un mensaje de Mailpit (`{ Subject, From: { Name, Address }, To: [{ Address }], HTML }`) contra lo que el flow promete.
// Devuelve { errores: string[], token }.
export function evaluarMensaje(mensaje, { host, correo }) {
  const errores = []
  const asunto = String(mensaje?.Subject ?? '')
  if (!/^Confirmá tu suscripción a .+/.test(asunto)) errores.push(`asunto inesperado: ${JSON.stringify(asunto)}`)
  if (!String(mensaje?.From?.Name ?? '').trim()) errores.push('el remitente no muestra el nombre de la tienda')
  const destinos = (mensaje?.To ?? []).map((t) => String(t.Address ?? '').toLowerCase())
  if (!destinos.includes(correo.toLowerCase())) errores.push('el mensaje no está dirigido al correo de esta corrida')
  const enlaces = extraerEnlacesConfirmacion(mensaje?.HTML, host)
  if (enlaces.length !== 1) errores.push(`se esperaba exactamente 1 enlace de confirmación al dominio ${host} y hay ${enlaces.length}`)
  const token = enlaces[0]?.token
  if (token !== undefined && !/^[0-9a-f]{64}$/.test(token)) errores.push('el token del enlace no tiene la forma esperada (64 hex)')
  return { errores, token: errores.length === 0 ? token : undefined }
}

async function rpcPublico(base, anonKey, funcion, cuerpo, doFetch) {
  let r
  let texto
  try {
    r = await doFetch(`${base}/rest/v1/rpc/${funcion}`, {
      method: 'POST',
      signal: AbortSignal.timeout(TOPE_FETCH_MS),
      headers: { apikey: anonKey, authorization: `Bearer ${anonKey}`, 'content-type': 'application/json', 'content-profile': 'publico', 'accept-profile': 'publico' },
      body: JSON.stringify(cuerpo),
    })
    texto = await r.text()
  } catch (e) {
    throw new ErrorRed(`no se pudo conectar con la API (${funcion}): ${e instanceof Error ? e.message : String(e)}`)
  }
  let datos = null
  try { datos = JSON.parse(texto) } catch { /* cuerpo no JSON */ }
  return { ok: r.ok, estado: r.status, datos }
}

async function buscarMensaje(mailpit, correo, doFetch) {
  const lista = await doFetch(`${mailpit}/api/v1/search?query=${encodeURIComponent(`to:${correo}`)}`, { signal: AbortSignal.timeout(TOPE_FETCH_MS) })
  if (!lista.ok) return null
  const { messages = [] } = await lista.json()
  const primero = messages.find((m) => (m.To ?? []).some((t) => String(t.Address).toLowerCase() === correo.toLowerCase()))
  if (!primero) return null
  const detalle = await doFetch(`${mailpit}/api/v1/message/${encodeURIComponent(String(primero.ID))}`, { signal: AbortSignal.timeout(TOPE_FETCH_MS) })
  return detalle.ok ? detalle.json() : null
}

// `deps` permite probar sin red ni reloj real: { fetch, dormir, ahora, out }.
export async function principal(env = process.env, deps = {}) {
  const out = deps.out ?? ((m) => console.log(m))
  try {
    return await verificar(env, deps)
  } catch (e) {
    if (e instanceof ErrorRed) {
      out(`FALLO: ${e.message}. Revisá SUPABASE_URL y que el entorno esté levantado.`)
      return 1
    }
    throw e
  }
}

async function verificar(env, deps) {
  const doFetch = deps.fetch ?? fetch
  const dormir = deps.dormir ?? ((ms) => new Promise((r) => setTimeout(r, ms)))
  const ahora = deps.ahora ?? (() => Date.now())
  const out = deps.out ?? ((m) => console.log(m))
  const requerida = (nombre) => {
    if (!env[nombre]) throw new ErrorUso(`Falta la variable ${nombre}.`)
    return env[nombre]
  }
  const base = validarUrlHttp('SUPABASE_URL', requerida('SUPABASE_URL'))
  const anonKey = requerida('SUPABASE_ANON_KEY')
  const host = requerida('TIENDA_HOST').trim().toLowerCase()
  const mailpit = env.MAILPIT_URL ? validarUrlHttp('MAILPIT_URL', env.MAILPIT_URL) : undefined
  if (!mailpit && !env.CORREO_PRUEBA?.trim()) throw new ErrorUso('Falta CORREO_PRUEBA: sin MAILPIT_URL el guion necesita saber a qué casilla debe llegar el correo.')
  const espera = leerEspera(env.ESPERA_SEGUNDOS)
  const marca = deps.marca ?? randomBytes(4).toString('hex')
  const correo = mailpit ? correoDeCorrida(env.CORREO_PRUEBA, marca) : env.CORREO_PRUEBA.trim()

  const alta = await rpcPublico(base, anonKey, 'suscribirse_newsletter', { p_host: host, p_correo: correo, p_consentimiento: true, p_clave: deps.clave ?? randomUUID(), p_trampa: '' }, doFetch)
  if (!alta.ok || alta.datos?.resultado !== 'ok') {
    out(`FALLO: la suscripción no dio ok (HTTP ${alta.estado}, resultado ${JSON.stringify(alta.datos?.resultado ?? null)}). ¿Bandera newsletter e interruptor de la tienda encendidos para ${host}?`)
    return 1
  }
  out(`Suscripción aceptada para ${correo}.`)
  if (!mailpit) {
    out(`Sin MAILPIT_URL: esperá el correo de confirmación en ${correo} (el flow corre cada minuto) y abrí el enlace a mano. La entrega se confirma a mano.`)
    return 3
  }

  const limite = ahora() + espera * 1000
  let mensaje = null
  while (ahora() < limite) {
    mensaje = await buscarMensaje(mailpit, correo, doFetch).catch(() => null)
    if (mensaje) break
    await dormir(SONDEO_MS)
  }
  if (!mensaje) {
    out(`FALLO: el correo no llegó al buzón en ${espera} s. Revisá que el flow newsletter-confirmaciones esté publicado y activo en Kestra y que KESTRA_SMTP_* apunte al buzón.`)
    return 1
  }
  const { errores, token } = evaluarMensaje(mensaje, { host, correo })
  if (errores.length > 0) {
    for (const e of errores) out(`FALLO: ${e}.`)
    return 1
  }
  out('El correo llegó con el asunto, el remitente y el enlace esperados.')

  for (const vuelta of ['primera', 'repetida']) {
    const c = await rpcPublico(base, anonKey, 'confirmar_newsletter', { p_host: host, p_token: token }, doFetch)
    if (!c.ok || c.datos?.resultado !== 'ok') {
      out(`FALLO: la confirmación ${vuelta} no dio ok (HTTP ${c.estado}, resultado ${JSON.stringify(c.datos?.resultado ?? null)}).`)
      return 1
    }
  }
  out('Confirmación correcta (y repetirla responde igual). VERIFICADO.')
  return 0
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    process.exit(await principal())
  } catch (e) {
    if (e instanceof ErrorUso) {
      console.error(e.message)
      process.exit(2)
    }
    throw e
  }
}
