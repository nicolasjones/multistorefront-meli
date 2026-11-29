// MSF-978 (T034): el guion de verificación del correo del newsletter no puede dar un verde falso. Se prueba con un `fetch` falso
// (RPC públicas y API de Mailpit): no manda correo ni toca un servidor real.
import assert from 'node:assert/strict'
import test from 'node:test'
import { ErrorRed, ErrorUso, validarUrlHttp, ESPERA_MAXIMA_S, ESPERA_POR_OMISION_S, correoDeCorrida, evaluarMensaje, extraerEnlacesConfirmacion, leerEspera, principal } from './verificar-newsletter-smtp.mjs'

const HOST = 'tienda.example.com'
const TOKEN = 'a'.repeat(64)
const ENV = { SUPABASE_URL: 'http://api.local/', SUPABASE_ANON_KEY: 'anon', TIENDA_HOST: HOST, MAILPIT_URL: 'http://mailpit.local', CORREO_PRUEBA: 'qa@example.com' }
const mensajeOk = (correo, extra = {}) => ({
  Subject: 'Confirmá tu suscripción a Mi Tienda',
  From: { Name: 'Mi Tienda', Address: 'no-responder@example.com' },
  To: [{ Address: correo }],
  HTML: `<p><a href="https://${HOST}/newsletter/confirmar/${TOKEN}">Confirmar mi suscripción</a></p>`,
  ...extra,
})

// Servidor falso: `mensaje` es lo que devuelve Mailpit (null = todavía no llegó); `rpc` responde por función.
function falso({ mensaje = null, alta = { resultado: 'ok' }, confirmar = [{ resultado: 'ok' }, { resultado: 'ok' }], llegaEn = 0 } = {}) {
  const llamadas = []
  let busquedas = 0
  const confirmaciones = [...confirmar]
  const fetchFalso = async (url, opciones = {}) => {
    llamadas.push(url)
    const json = (cuerpo, ok = true) => ({ ok, status: ok ? 200 : 500, text: async () => JSON.stringify(cuerpo), json: async () => cuerpo })
    if (url.includes('/rpc/suscribirse_newsletter')) return json(alta)
    if (url.includes('/rpc/confirmar_newsletter')) return json(confirmaciones.shift() ?? { resultado: 'invalido' })
    if (url.includes('/api/v1/search')) {
      busquedas += 1
      const correo = decodeURIComponent(url.split('query=')[1]).replace('to:', '')
      return json({ messages: mensaje && busquedas > llegaEn ? [{ ID: 'm1', To: [{ Address: correo }] }] : [] })
    }
    if (url.includes('/api/v1/message/')) {
      const correo = decodeURIComponent(llamadas.find((l) => l.includes('/api/v1/search')).split('query=')[1]).replace('to:', '')
      return json(typeof mensaje === 'function' ? mensaje(correo) : mensaje)
    }
    throw new Error(`URL inesperada ${url} ${JSON.stringify(opciones)}`)
  }
  return { fetchFalso, llamadas }
}

// Reloj falso que avanza con cada espera: la prueba no duerme.
const reloj = () => {
  let t = 0
  return { dormir: async (ms) => { t += ms }, ahora: () => t }
}
const correr = (env, servidor, extra = {}) => {
  const salida = []
  return principal(env, { fetch: servidor.fetchFalso, ...reloj(), out: (m) => salida.push(m), marca: 'marca1', ...extra }).then((codigo) => ({ codigo, salida }))
}

test('el correo de la corrida es único y conserva el dominio', () => {
  assert.equal(correoDeCorrida('qa+viejo@example.com', 'abc'), 'qa+abc@example.com')
  assert.equal(correoDeCorrida(undefined, 'abc'), 'verificacion-newsletter+abc@example.com')
  assert.throws(() => correoDeCorrida('sin-arroba', 'abc'), ErrorUso)
})

test('la espera usa el valor por omisión y se acota al máximo', () => {
  assert.equal(leerEspera(undefined), ESPERA_POR_OMISION_S)
  assert.equal(leerEspera('abc'), ESPERA_POR_OMISION_S)
  assert.equal(leerEspera('-5'), ESPERA_POR_OMISION_S)
  assert.equal(leerEspera('999999'), ESPERA_MAXIMA_S)
  assert.equal(leerEspera('60'), 60)
})

test('solo cuentan los enlaces al dominio de la tienda', () => {
  const html = `<a href="https://otro.example.com/newsletter/confirmar/${TOKEN}">x</a><a href="https://${HOST}/newsletter/confirmar/${TOKEN}">y</a>`
  assert.deepEqual(extraerEnlacesConfirmacion(html, HOST).map((e) => e.token), [TOKEN])
  assert.deepEqual(extraerEnlacesConfirmacion('sin enlaces', HOST), [])
})

test('un mensaje bien armado no tiene errores y devuelve el token', () => {
  const r = evaluarMensaje(mensajeOk('qa@example.com'), { host: HOST, correo: 'qa@example.com' })
  assert.deepEqual(r, { errores: [], token: TOKEN })
})

test('detecta asunto, remitente, destinatario, enlace y token incorrectos', () => {
  const malo = { Subject: 'Hola', From: { Name: '' }, To: [{ Address: 'otro@example.com' }], HTML: `<a href="https://${HOST}/newsletter/confirmar/corto">x</a>` }
  const { errores, token } = evaluarMensaje(malo, { host: HOST, correo: 'qa@example.com' })
  assert.equal(token, undefined)
  assert.equal(errores.length, 4)
  assert.match(errores.join('\n'), /asunto inesperado/)
  assert.match(errores.join('\n'), /nombre de la tienda/)
  assert.match(errores.join('\n'), /no está dirigido/)
  assert.match(errores.join('\n'), /64 hex/)
  const dos = evaluarMensaje(mensajeOk('qa@example.com', { HTML: `<a href="https://${HOST}/newsletter/confirmar/${TOKEN}">a</a><a href="https://${HOST}/newsletter/confirmar/${TOKEN}">b</a>` }), { host: HOST, correo: 'qa@example.com' })
  assert.match(dos.errores[0], /exactamente 1 enlace/)
})

test('falta una variable: error de uso (código 2 en la línea de comandos)', async () => {
  const s = falso()
  await assert.rejects(() => correr({ ...ENV, TIENDA_HOST: '' }, s), (e) => e instanceof ErrorUso && /TIENDA_HOST/.test(e.message))
  await assert.rejects(() => correr({ ...ENV, MAILPIT_URL: '', CORREO_PRUEBA: '' }, s), /CORREO_PRUEBA/)
  assert.equal(s.llamadas.length, 0)
})

test('camino feliz: llega, se valida y la confirmación (y su repetición) dan ok → 0', async () => {
  const s = falso({ mensaje: (correo) => mensajeOk(correo), llegaEn: 2 })
  const { codigo, salida } = await correr(ENV, s)
  assert.equal(codigo, 0)
  assert.match(salida.join('\n'), /VERIFICADO/)
  assert.equal(s.llamadas.filter((l) => l.includes('/rpc/confirmar_newsletter')).length, 2)
  assert.ok(s.llamadas[0].startsWith('http://api.local/rest/v1/'), 'la base se normaliza sin doble barra')
})

test('si el correo no llega a tiempo NO hay verde (1)', async () => {
  const { codigo, salida } = await correr({ ...ENV, ESPERA_SEGUNDOS: '10' }, falso({ mensaje: null }))
  assert.equal(codigo, 1)
  assert.match(salida.join('\n'), /no llegó al buzón/)
})

test('un mensaje con el enlace de otra tienda no da verde y no confirma nada', async () => {
  const s = falso({ mensaje: (correo) => mensajeOk(correo, { HTML: `<a href="https://otra.example.com/newsletter/confirmar/${TOKEN}">x</a>` }) })
  const { codigo } = await correr(ENV, s)
  assert.equal(codigo, 1)
  assert.equal(s.llamadas.filter((l) => l.includes('/rpc/confirmar_newsletter')).length, 0)
})

test('si la suscripción no da ok (bandera o interruptor apagados) falla sin esperar', async () => {
  const s = falso({ alta: { resultado: 'error' } })
  const { codigo, salida } = await correr(ENV, s)
  assert.equal(codigo, 1)
  assert.match(salida.join('\n'), /interruptor/)
  assert.equal(s.llamadas.filter((l) => l.includes('/api/v1/')).length, 0)
})

test('si la confirmación no da ok (token vencido o inválido) falla', async () => {
  const s = falso({ mensaje: (correo) => mensajeOk(correo), confirmar: [{ resultado: 'invalido' }] })
  assert.equal((await correr(ENV, s)).codigo, 1)
  const repetida = falso({ mensaje: (correo) => mensajeOk(correo), confirmar: [{ resultado: 'ok' }, { resultado: 'vencido' }] })
  assert.equal((await correr(ENV, repetida)).codigo, 1)
})

test('sin buzón de pruebas termina en 3 (la entrega se confirma a mano) y no consulta ningún buzón', async () => {
  const s = falso()
  const { codigo, salida } = await correr({ ...ENV, MAILPIT_URL: '' }, s)
  assert.equal(codigo, 3)
  assert.match(salida.join('\n'), /a mano/)
  assert.equal(s.llamadas.filter((l) => l.includes('/api/v1/')).length, 0)
})

test('SUPABASE_URL y MAILPIT_URL solo aceptan http(s)', async () => {
  assert.equal(validarUrlHttp('X', 'https://a.example.com/'), 'https://a.example.com')
  assert.throws(() => validarUrlHttp('X', 'file:///etc/passwd'), /http/)
  assert.throws(() => validarUrlHttp('X', 'no es url'), ErrorUso)
  await assert.rejects(() => correr({ ...ENV, MAILPIT_URL: 'javascript:alert(1)' }, falso()), (e) => e instanceof ErrorUso && /MAILPIT_URL/.test(e.message))
  await assert.rejects(() => correr({ ...ENV, SUPABASE_URL: 'ftp://x' }, falso()), /SUPABASE_URL/)
})

test('una excepción de red no termina con un stack: mensaje claro y código 1', async () => {
  const caido = { fetchFalso: async () => { throw new TypeError('fetch failed') }, llamadas: [] }
  const { codigo, salida } = await correr(ENV, caido)
  assert.equal(codigo, 1)
  assert.match(salida.join('\n'), /no se pudo conectar con la API \(suscribirse_newsletter\): fetch failed/)
  assert.ok(ErrorRed)
})

test('el ID del mensaje del buzón se codifica en la ruta', async () => {
  const s = falso({ mensaje: (correo) => mensajeOk(correo) })
  const original = s.fetchFalso
  s.fetchFalso = async (url, o) => {
    if (url.includes('/api/v1/search')) {
      const correo = decodeURIComponent(url.split('query=')[1]).replace('to:', '')
      s.llamadas.push(url)
      return { ok: true, status: 200, json: async () => ({ messages: [{ ID: '../x?y', To: [{ Address: correo }] }] }), text: async () => '' }
    }
    return original(url, o)
  }
  await correr(ENV, s)
  assert.ok(s.llamadas.some((l) => l.endsWith('/api/v1/message/..%2Fx%3Fy')))
})
