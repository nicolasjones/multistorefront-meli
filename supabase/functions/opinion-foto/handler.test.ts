// Pruebas de `opinion-foto` con dependencias inyectadas (sin red ni Supabase): subir, borrar, firmar y barrer.
// Corre con `node --test` (`pnpm test:edge:opinion-foto`).
import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { manejar, SEGUNDOS_URL, type Deps } from './handler.ts'
import { GPS, contiene, jpegConGps, pngConGps } from './fixtures.ts'

const ORG = '11111111-1111-4111-8111-111111111111'
const ORG2 = '99999999-9999-4999-8999-999999999999'
const EMP = '22222222-2222-4222-8222-222222222222'
const OP = '33333333-3333-4333-8333-333333333333'
const FOTO = '44444444-4444-4444-8444-444444444444'
const UID = '55555555-5555-4555-8555-555555555555'
const HOST = 'tienda.example.com'
const BASE = `${ORG}/${EMP}/${OP}/${FOTO}`
const JWT = 'jwt-de-la-cuenta'
const SERVICIO = 'clave-de-servicio-de-prueba'
const BASE_URL = 'https://funcion.example.com/opinion-foto'
const cabIp = { 'x-forwarded-for': '203.0.113.9, 10.0.0.1' }

type Llamada = { nombre: string; args: Record<string, unknown>; jwt?: string }
type Opciones = {
  reservar?: unknown; confirmar?: unknown; quitar?: unknown; ruta?: unknown; cupo?: unknown; firmar?: unknown
  usuarios?: Record<string, string>; admin?: unknown; vigentes?: unknown; objetos?: string[]; falloSubida?: boolean; sal?: string | undefined
}

function montar(o: Opciones = {}) {
  const llamadas: Llamada[] = []
  const subidos: { ruta: string; bytes: Uint8Array; contentType: string }[] = []
  const borrados: string[][] = []
  const firmados: [string, number][] = []
  const usuarios = o.usuarios ?? { [JWT]: UID }
  const respuestas: Record<string, unknown> = {
    reservar_foto_opinion_por_dominio: o.reservar ?? { estado: 'ok', foto_id: FOTO, orden: 1 },
    confirmar_foto_opinion_por_dominio: o.confirmar ?? { estado: 'ok' },
    // Forma real de la RPC: `borrada` es true solo si borró una fila de la propia cuenta.
    quitar_foto_opinion_por_dominio: o.quitar ?? { estado: 'ok', borrada: true },
  }
  const servicio: Record<string, unknown> = {
    ruta_foto_opinion: 'ruta' in o ? o.ruta : BASE,
    limite_foto_visitante: 'cupo' in o ? o.cupo : true,
    foto_opinion_para_firmar: 'firmar' in o ? o.firmar : `${BASE}.jpg`,
    organizacion_del_administrador: 'admin' in o ? o.admin : ORG,
    rutas_fotos_vigentes: 'vigentes' in o ? o.vigentes : [],
  }
  const deps: Deps = {
    sal: 'sal' in o ? o.sal : 'sal-de-prueba',
    claveServicio: SERVICIO,
    usuarioDe: async (jwt) => usuarios[jwt] ?? null,
    rpcUsuario: async (jwt, nombre, args) => { llamadas.push({ nombre, args, jwt }); return { data: respuestas[nombre], error: null } },
    rpcServicio: async (nombre, args) => { llamadas.push({ nombre, args }); return { data: servicio[nombre], error: null } },
    almacen: {
      subir: async (ruta, bytes, contentType) => { subidos.push({ ruta, bytes, contentType }); return o.falloSubida ? { message: 'caída' } : null },
      borrar: async (rutas) => { borrados.push(rutas); return null },
      listar: async (prefijo) => (o.objetos ?? []).filter((x) => x.startsWith(prefijo)),
      firmar: async (ruta, s) => { firmados.push([ruta, s]); return `https://almacen.example.com/firmada/${ruta}?t=x` },
    },
  }
  return { deps, llamadas, subidos, borrados, firmados }
}

const subirReq = (cuerpo: Uint8Array | string, jwt: string | null = JWT, extra: Record<string, string> = {}) =>
  new Request(`${BASE_URL}?accion=subir&host=${HOST}&opinion_id=${OP}`, {
    method: 'POST', body: cuerpo as BodyInit, headers: { ...(jwt ? { authorization: `Bearer ${jwt}` } : {}), ...extra },
  })
const nombres = (llamadas: Llamada[]) => llamadas.map((l) => l.nombre)

describe('subir', () => {
  it('sin sesión devuelve 401 sin llamar a la base', async () => {
    const m = montar()
    const r = await manejar(subirReq(jpegConGps(), null), m.deps)
    assert.equal(r.status, 401)
    assert.equal(m.llamadas.length, 0)
  })
  it('con un JWT que no es de una cuenta devuelve 401', async () => {
    const m = montar()
    assert.equal((await manejar(subirReq(jpegConGps(), 'otro'), m.deps)).status, 401)
  })
  it('reserva con el JWT de la cuenta, sube sin EXIF con nombre y tipo del servidor y confirma con la extensión detectada', async () => {
    const m = montar()
    const r = await manejar(subirReq(jpegConGps(), JWT, { 'content-type': 'image/svg+xml' }), m.deps)
    assert.equal(r.status, 200)
    assert.deepEqual(await r.json(), { estado: 'ok', foto_id: FOTO, orden: 1 })
    assert.deepEqual(nombres(m.llamadas), ['reservar_foto_opinion_por_dominio', 'ruta_foto_opinion', 'confirmar_foto_opinion_por_dominio'])
    assert.equal(m.llamadas[0].jwt, JWT)
    assert.deepEqual(m.llamadas[0].args, { host: HOST, opinion_id: OP })
    assert.equal(m.llamadas[1].jwt, undefined)
    assert.equal(m.subidos.length, 1)
    assert.equal(m.subidos[0].ruta, `${BASE}.jpg`)
    assert.equal(m.subidos[0].contentType, 'image/jpeg')
    assert.equal(contiene(m.subidos[0].bytes, GPS), false)
    assert.deepEqual(m.llamadas[2].args, { host: HOST, foto_id: FOTO, extension: 'jpg' })
  })
  it('la extensión sale de los bytes, no de lo que declara el cliente', async () => {
    const m = montar()
    await manejar(subirReq(pngConGps(), JWT, { 'content-type': 'image/jpeg' }), m.deps)
    assert.equal(m.subidos[0].ruta, `${BASE}.png`)
    assert.equal(m.subidos[0].contentType, 'image/png')
  })
  it('un prefijo que ya trae extensión o punto final no es el de una reserva: error sin subir', async () => {
    for (const ruta of [`${BASE}.`, `${BASE}.png`]) {
      const m = montar({ ruta })
      assert.deepEqual(await (await manejar(subirReq(jpegConGps()), m.deps)).json(), { estado: 'error' })
      assert.equal(m.subidos.length, 0)
    }
  })
  for (const [nombre, cuerpo] of [
    ['un SVG', '<svg xmlns="http://www.w3.org/2000/svg"><script>x()</script></svg>'],
    ['un GIF', 'GIF89a\x01\x00\x01\x00'],
    ['un archivo vacío', ''],
  ] as const) {
    it(`rechaza ${nombre}: invalido, no sube nada y libera la reserva`, async () => {
      const m = montar()
      const r = await manejar(subirReq(cuerpo), m.deps)
      assert.deepEqual(await r.json(), { estado: 'invalido' })
      assert.equal(m.subidos.length, 0)
      assert.ok(nombres(m.llamadas).includes('quitar_foto_opinion_por_dominio'))
      assert.equal(nombres(m.llamadas).includes('confirmar_foto_opinion_por_dominio'), false)
    })
  }
  it('un JPEG con un SVG pegado al final se acepta pero se sube truncado en el primer EOI', async () => {
    const m = montar()
    const j = jpegConGps()
    const p = new Uint8Array(j.length + 18); p.set(j); p.set(new TextEncoder().encode('<svg onload="x()"/>'.slice(0, 18)), j.length)
    const r = await manejar(subirReq(p), m.deps)
    assert.equal((await r.json() as { estado: string }).estado, 'ok')
    assert.equal(m.subidos.length, 1)
    assert.equal(contiene(m.subidos[0].bytes, '<svg'), false)
  })
  it('un cuerpo que supera 5 MB se corta y se rechaza liberando la reserva', async () => {
    const m = montar()
    const grande = new Uint8Array(5 * 1024 * 1024 + 10); grande.set([0xff, 0xd8, 0xff])
    const r = await manejar(subirReq(grande), m.deps)
    assert.deepEqual(await r.json(), { estado: 'invalido' })
    assert.equal(m.subidos.length, 0)
    assert.ok(nombres(m.llamadas).includes('quitar_foto_opinion_por_dominio'))
  })
  it('un Content-Length declarado sobre el tope se rechaza sin reservar', async () => {
    const m = montar()
    const r = await manejar(subirReq(jpegConGps(), JWT, { 'content-length': String(6 * 1024 * 1024) }), m.deps)
    assert.deepEqual(await r.json(), { estado: 'invalido' })
    assert.equal(m.llamadas.length, 0)
  })
  for (const estado of ['sin_acceso', 'limite', 'tope', 'invalido', 'error']) {
    it(`devuelve ${estado} de la reserva tal cual, sin leer ni subir`, async () => {
      const m = montar({ reservar: { estado } })
      const r = await manejar(subirReq(jpegConGps()), m.deps)
      assert.equal(r.status, 200)
      assert.deepEqual(await r.json(), { estado })
      assert.deepEqual(nombres(m.llamadas), ['reservar_foto_opinion_por_dominio'])
      assert.equal(m.subidos.length, 0)
    })
  }
  it('un estado desconocido de la base se informa como error', async () => {
    const m = montar({ reservar: { estado: 'cualquier-cosa', detalle: 'interno' } })
    assert.deepEqual(await (await manejar(subirReq(jpegConGps()), m.deps)).json(), { estado: 'error' })
  })
  it('si falla la subida libera la reserva y borra el objeto', async () => {
    const m = montar({ falloSubida: true })
    const r = await manejar(subirReq(jpegConGps()), m.deps)
    assert.deepEqual(await r.json(), { estado: 'error' })
    assert.ok(nombres(m.llamadas).includes('quitar_foto_opinion_por_dominio'))
    assert.ok(m.borrados.flat().includes(`${BASE}.jpg`))
  })
  it('si la confirmación no es ok borra el objeto subido, libera la reserva y devuelve ese estado', async () => {
    const m = montar({ confirmar: { estado: 'sin_acceso' } })
    const r = await manejar(subirReq(jpegConGps()), m.deps)
    assert.deepEqual(await r.json(), { estado: 'sin_acceso' })
    assert.ok(m.borrados.flat().includes(`${BASE}.jpg`))
    assert.ok(nombres(m.llamadas).includes('quitar_foto_opinion_por_dominio'))
  })
  it('una ruta inválida de la base libera la reserva y no sube', async () => {
    const m = montar({ ruta: '../../otra-cosa' })
    const r = await manejar(subirReq(jpegConGps()), m.deps)
    assert.deepEqual(await r.json(), { estado: 'error' })
    assert.equal(m.subidos.length, 0)
    assert.ok(nombres(m.llamadas).includes('quitar_foto_opinion_por_dominio'))
  })
  it('parámetros mal formados son invalido sin tocar la base', async () => {
    const m = montar()
    const r = await manejar(new Request(`${BASE_URL}?accion=subir&host=${HOST}&opinion_id=no-es-uuid`, { method: 'POST', body: jpegConGps() as BodyInit, headers: { authorization: `Bearer ${JWT}` } }), m.deps)
    assert.deepEqual(await r.json(), { estado: 'invalido' })
    assert.equal(m.llamadas.length, 0)
  })
})

describe('borrar', () => {
  const req = (jwt: string | null = JWT) => new Request(`${BASE_URL}?accion=borrar&host=${HOST}&foto_id=${FOTO}`, { method: 'POST', headers: jwt ? { authorization: `Bearer ${jwt}` } : {} })
  it('sin sesión devuelve 401', async () => {
    assert.equal((await manejar(req(null), montar().deps)).status, 401)
  })
  it('quita con el JWT de la cuenta y borra el objeto', async () => {
    const m = montar({ ruta: `${BASE}.png` })
    const r = await manejar(req(), m.deps)
    assert.deepEqual(await r.json(), { estado: 'ok' })
    assert.equal(m.llamadas.find((l) => l.nombre === 'quitar_foto_opinion_por_dominio')?.jwt, JWT)
    assert.ok(m.borrados.flat().includes(`${BASE}.png`))
  })
  it('si la reserva no tenía extensión borra cualquiera de las tres posibles', async () => {
    const m = montar({ ruta: BASE })
    await manejar(req(), m.deps)
    assert.deepEqual(m.borrados.flat().sort(), [`${BASE}.jpg`, `${BASE}.png`, `${BASE}.webp`])
  })
  it('es idempotente: sin fila sigue siendo ok', async () => {
    const m = montar({ ruta: null })
    assert.deepEqual(await (await manejar(req(), m.deps)).json(), { estado: 'ok' })
    assert.equal(m.borrados.length, 0)
  })
  it('con una foto ajena o inexistente la RPC responde ok con borrada=false y NO se borra el objeto', async () => {
    const m = montar({ ruta: `${BASE}.png`, quitar: { estado: 'ok', borrada: false } })
    assert.deepEqual(await (await manejar(req(), m.deps)).json(), { estado: 'ok' })
    assert.equal(m.borrados.length, 0)
  })
  it('un ok sin el campo borrada tampoco borra el objeto', async () => {
    const m = montar({ ruta: `${BASE}.png`, quitar: { estado: 'ok' } })
    await manejar(req(), m.deps)
    assert.equal(m.borrados.length, 0)
  })
  it('si la base no la deja quitar (sin acceso) no borra el objeto', async () => {
    const m = montar({ quitar: { estado: 'sin_acceso' } })
    assert.deepEqual(await (await manejar(req(), m.deps)).json(), { estado: 'sin_acceso' })
    assert.equal(m.borrados.length, 0)
  })
})

describe('firmar', () => {
  const req = (extra: Record<string, string> = cabIp, foto = FOTO) => new Request(`${BASE_URL}?accion=firmar&host=${HOST}&foto_id=${foto}`, { method: 'GET', headers: extra })
  it('devuelve la URL firmada por 60 segundos', async () => {
    const m = montar()
    const r = await manejar(req(), m.deps)
    assert.equal(r.status, 200)
    const cuerpo = await r.json() as { url: string }
    assert.match(cuerpo.url, /^https:\/\/almacen\.example\.com\//)
    assert.deepEqual(m.firmados, [[`${BASE}.jpg`, 60]])
    assert.equal(SEGUNDOS_URL, 60)
    assert.equal(r.headers.get('cache-control'), 'no-store')
  })
  it('pasa el uid de la cuenta si hay JWT válido y null si no', async () => {
    const con = montar()
    await manejar(req({ ...cabIp, authorization: `Bearer ${JWT}` }), con.deps)
    assert.equal(con.llamadas.find((l) => l.nombre === 'foto_opinion_para_firmar')?.args.p_uid, UID)
    const sin = montar()
    await manejar(req({ ...cabIp, authorization: 'Bearer anon-key' }), sin.deps)
    assert.equal(sin.llamadas.find((l) => l.nombre === 'foto_opinion_para_firmar')?.args.p_uid, null)
  })
  it('el visitante del cupo es un HMAC de la IP, nunca la IP en claro', async () => {
    const m = montar()
    await manejar(req(), m.deps)
    const p = m.llamadas.find((l) => l.nombre === 'limite_foto_visitante')!.args.p_visitante as string
    assert.match(p, /^[0-9a-f]{64}$/)
    assert.equal(JSON.stringify(m.llamadas).includes('203.0.113.9'), false)
  })
  it('sin IP resoluble falla cerrado: 429 limite y no firma', async () => {
    const m = montar()
    const r = await manejar(req({}), m.deps)
    assert.equal(r.status, 429)
    assert.deepEqual(await r.json(), { estado: 'limite' })
    assert.equal(m.firmados.length, 0)
    assert.equal(m.llamadas.length, 0)
  })
  it('con una cadena de proxies más corta que la esperada también falla cerrado', async () => {
    const m = montar()
    const r = await manejar(req({ 'x-forwarded-for': '203.0.113.9' }), m.deps)
    assert.equal(r.status, 429)
    assert.equal(m.firmados.length, 0)
  })
  it('sin sal de servidor falla cerrado', async () => {
    const m = montar({ sal: undefined })
    assert.equal((await manejar(req(), m.deps)).status, 429)
    assert.equal(m.firmados.length, 0)
  })
  it('sobre el cupo por visitante: 429 limite sin firmar', async () => {
    const m = montar({ cupo: false })
    const r = await manejar(req(), m.deps)
    assert.equal(r.status, 429)
    assert.equal(m.firmados.length, 0)
    assert.equal(nombres(m.llamadas).includes('foto_opinion_para_firmar'), false)
  })
  it('inexistente, de otra tienda, no aceptada y bandera apagada dan el MISMO 404, byte a byte', async () => {
    const casos = [
      montar({ firmar: null }).deps,
      montar({ firmar: undefined }).deps,
      montar({ firmar: '' }).deps,
    ]
    const cuerpos: string[] = []
    for (const d of casos) {
      const r = await manejar(req(), d)
      assert.equal(r.status, 404)
      cuerpos.push(await r.text())
    }
    const malFormado = await manejar(req(cabIp, 'no-es-uuid'), montar().deps)
    assert.equal(malFormado.status, 404)
    cuerpos.push(await malFormado.text())
    const sinObjeto = montar(); sinObjeto.deps.almacen.firmar = async () => null
    const r2 = await manejar(req(), sinObjeto.deps)
    assert.equal(r2.status, 404)
    cuerpos.push(await r2.text())
    assert.equal(new Set(cuerpos).size, 1)
  })
  it('el cuerpo solo trae la URL firmada (la ruta va dentro de ella, firmada y por 60 s), nunca ids sueltos', async () => {
    const r = await manejar(req(), montar().deps)
    assert.deepEqual(Object.keys(await r.json() as object), ['url'])
  })
})

describe('barrer', () => {
  const req = (token: string | null) => new Request(`${BASE_URL}?accion=barrer`, { method: 'POST', headers: token ? { authorization: `Bearer ${token}` } : {} })
  const huerfana = `${ORG}/${EMP}/${OP}/aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa.jpg`
  const vigente = `${BASE}.jpg`
  const ajena = `${ORG2}/${EMP}/${OP}/bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb.jpg`
  it('sin Authorization devuelve 401 sin detalle y no toca nada', async () => {
    const m = montar({ objetos: [huerfana] })
    const r = await manejar(req(null), m.deps)
    assert.equal(r.status, 401)
    assert.equal(await r.text(), '')
    assert.equal(m.borrados.length, 0)
  })
  it('con la clave anónima o un JWT que no es de una cuenta devuelve 401', async () => {
    const m = montar({ objetos: [huerfana] })
    assert.equal((await manejar(req('anon-key'), m.deps)).status, 401)
    assert.equal(m.borrados.length, 0)
  })
  it('una cuenta que no es Administrador recibe 403 sin detalle', async () => {
    const m = montar({ admin: null, objetos: [huerfana] })
    const r = await manejar(req(JWT), m.deps)
    assert.equal(r.status, 403)
    assert.equal(await r.text(), '')
    assert.equal(m.borrados.length, 0)
  })
  it('con la service-role barre todo el bucket y respeta lo que tiene fila', async () => {
    const m = montar({ objetos: [huerfana, vigente, ajena], vigentes: [vigente] })
    const r = await manejar(req(SERVICIO), m.deps)
    assert.deepEqual(await r.json(), { borrados: 2 })
    assert.deepEqual(m.borrados.flat().sort(), [ajena, huerfana].sort())
    assert.equal(m.llamadas.find((l) => l.nombre === 'rutas_fotos_vigentes')?.args.p_organizacion, null)
  })
  it('un Administrador solo barre el prefijo de su organización', async () => {
    const m = montar({ objetos: [huerfana, vigente, ajena], vigentes: [vigente] })
    const r = await manejar(req(JWT), m.deps)
    assert.deepEqual(await r.json(), { borrados: 1 })
    assert.deepEqual(m.borrados.flat(), [huerfana])
    assert.equal(m.llamadas.find((l) => l.nombre === 'rutas_fotos_vigentes')?.args.p_organizacion, ORG)
  })
  it('una reserva sin extensión mantiene vivo el objeto subido con cualquier extensión', async () => {
    // La RPC devuelve, para una reserva vigente, las tres rutas posibles (igualdad exacta).
    const m = montar({ objetos: [`${BASE}.webp`, huerfana], vigentes: [`${BASE}.jpg`, `${BASE}.png`, `${BASE}.webp`] })
    const r = await manejar(req(SERVICIO), m.deps)
    assert.deepEqual(await r.json(), { borrados: 1 })
    assert.deepEqual(m.borrados.flat(), [huerfana])
  })
  it('lista el bucket ANTES de pedir las rutas vigentes', async () => {
    const m = montar({ objetos: [huerfana], vigentes: [] })
    const orden: string[] = []
    const listar = m.deps.almacen.listar
    const servicio = m.deps.rpcServicio
    m.deps.almacen.listar = async (p) => { orden.push('listar'); return listar(p) }
    m.deps.rpcServicio = async (n, a) => { if (n === 'rutas_fotos_vigentes') orden.push('vigentes'); return servicio(n, a) }
    await manejar(req(SERVICIO), m.deps)
    assert.deepEqual(orden, ['listar', 'vigentes'])
  })
  it('una subida concurrente confirmada entre el listado y las vigentes no se borra', async () => {
    const nueva = `${ORG}/${EMP}/${OP}/cccccccc-cccc-4ccc-8ccc-cccccccccccc.png`
    const m = montar({ objetos: [huerfana] })
    // El listado no ve el objeto nuevo (todavía no existía); cuando se piden las vigentes ya está confirmado.
    const servicio = m.deps.rpcServicio
    m.deps.rpcServicio = async (n, a) => n === 'rutas_fotos_vigentes' ? { data: [nueva], error: null } : servicio(n, a)
    const r = await manejar(req(SERVICIO), m.deps)
    assert.deepEqual(await r.json(), { borrados: 1 })
    assert.deepEqual(m.borrados.flat(), [huerfana])
    // Y si el objeto sí estaba listado pero ya figura vigente, tampoco.
    const m2 = montar({ objetos: [huerfana, nueva] })
    const s2 = m2.deps.rpcServicio
    m2.deps.rpcServicio = async (n, a) => n === 'rutas_fotos_vigentes' ? { data: [nueva], error: null } : s2(n, a)
    await manejar(req(SERVICIO), m2.deps)
    assert.deepEqual(m2.borrados.flat(), [huerfana])
  })
  it('si falla el listado de vigentes no borra nada', async () => {
    const m = montar({ objetos: [huerfana], vigentes: null })
    const r = await manejar(req(SERVICIO), m.deps)
    assert.equal(r.status, 500)
    assert.equal(m.borrados.length, 0)
  })
})

describe('transporte', () => {
  it('responde al preflight de CORS', async () => {
    const r = await manejar(new Request(BASE_URL, { method: 'OPTIONS' }), montar().deps)
    assert.equal(r.status, 200)
    assert.equal(r.headers.get('access-control-allow-origin'), '*')
  })
  it('una acción desconocida o con otro método no hace nada', async () => {
    const m = montar()
    assert.equal((await manejar(new Request(`${BASE_URL}?accion=otra`, { method: 'POST' }), m.deps)).status, 400)
    assert.equal((await manejar(new Request(`${BASE_URL}?accion=subir`, { method: 'GET' }), m.deps)).status, 405)
    assert.equal(m.llamadas.length, 0)
  })
})
