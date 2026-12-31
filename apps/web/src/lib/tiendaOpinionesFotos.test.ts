import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({ getSession: vi.fn() }))
vi.mock('./supabaseTienda', () => ({ supabaseClient: { auth: { getSession: mocks.getSession } } }))

import { borrarFotoOpinion, detectarTipoFoto, firmarFotoOpinion, jwtDeSesion, MAX_BYTES_FOTO, MENSAJES_FOTO, subirFotoOpinion, validarFotos } from './tiendaOpinionesFotos'

const HOST = 'mundojc.localhost'
const OPINION = '0c000000-0000-4000-8000-000000000001'
const FOTO = 'f0000000-0000-4000-8000-000000000001'
const JPG = [0xff, 0xd8, 0xff, 0xe0, 0, 0x10, 0x4a, 0x46, 0x49, 0x46]
const PNG = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]
const WEBP = [0x52, 0x49, 0x46, 0x46, 1, 0, 0, 0, 0x57, 0x45, 0x42, 0x50]
const GIF = [0x47, 0x49, 0x46, 0x38, 0x39, 0x61, 1, 0, 1, 0]
const SVG = Array.from(new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg"></svg>'))
const archivo = (bytes: number[], nombre: string, tipo = 'image/jpeg') => new File([new Uint8Array(bytes)], nombre, { type: tipo })

describe('detectarTipoFoto', () => {
  it('reconoce JPEG, PNG y WebP por sus primeros bytes', () => {
    expect(detectarTipoFoto(new Uint8Array(JPG))).toBe('jpg')
    expect(detectarTipoFoto(new Uint8Array(PNG))).toBe('png')
    expect(detectarTipoFoto(new Uint8Array(WEBP))).toBe('webp')
  })
  it('rechaza GIF, SVG, RIFF que no es WebP y bytes vacíos', () => {
    expect(detectarTipoFoto(new Uint8Array(GIF))).toBeNull()
    expect(detectarTipoFoto(new Uint8Array(SVG))).toBeNull()
    expect(detectarTipoFoto(new Uint8Array([0x52, 0x49, 0x46, 0x46, 1, 0, 0, 0, 0x57, 0x41, 0x56, 0x45]))).toBeNull()
    expect(detectarTipoFoto(new Uint8Array())).toBeNull()
  })
})

describe('validarFotos', () => {
  it('acepta hasta 3 fotos válidas y avisa por cada una que sobra', async () => {
    const lote = [archivo(JPG, 'a.jpg'), archivo(PNG, 'b.png', 'image/png'), archivo(WEBP, 'c.webp', 'image/webp'), archivo(JPG, 'd.jpg')]
    const { aceptadas, errores } = await validarFotos(lote, 0)
    expect(aceptadas.map((f) => f.name)).toEqual(['a.jpg', 'b.png', 'c.webp'])
    expect(errores).toEqual([`d.jpg: ${MENSAJES_FOTO.cantidad}`])
  })
  it('cuenta las fotos que ya tiene la opinión', async () => {
    const { aceptadas, errores } = await validarFotos([archivo(JPG, 'a.jpg'), archivo(JPG, 'b.jpg')], 2)
    expect(aceptadas).toHaveLength(1)
    expect(errores).toHaveLength(1)
  })
  it('valida por contenido: un SVG o GIF con extensión y tipo de imagen se rechaza', async () => {
    const { aceptadas, errores } = await validarFotos([archivo(SVG, 'logo.jpg', 'image/jpeg'), archivo(GIF, 'anim.png', 'image/png')], 0)
    expect(aceptadas).toEqual([])
    expect(errores).toEqual([`logo.jpg: ${MENSAJES_FOTO.tipo}`, `anim.png: ${MENSAJES_FOTO.tipo}`])
  })
  it('rechaza el archivo vacío y el que pasa de 5 MB', async () => {
    const grande = archivo(JPG, 'grande.jpg')
    Object.defineProperty(grande, 'size', { value: MAX_BYTES_FOTO + 1 })
    const { aceptadas, errores } = await validarFotos([archivo([], 'vacia.jpg'), grande], 0)
    expect(aceptadas).toEqual([])
    expect(errores).toEqual([`vacia.jpg: ${MENSAJES_FOTO.vacia}`, `grande.jpg: ${MENSAJES_FOTO.tamano}`])
  })
  it('acepta exactamente 5 MB', async () => {
    const justo = archivo(JPG, 'justo.jpg')
    Object.defineProperty(justo, 'size', { value: MAX_BYTES_FOTO })
    expect((await validarFotos([justo], 0)).aceptadas).toHaveLength(1)
  })
})

describe('Edge Function opinion-foto', () => {
  const respuesta = (estado: number, cuerpo?: unknown) => new Response(cuerpo === undefined ? null : JSON.stringify(cuerpo), { status: estado })
  const pedido = vi.fn()
  beforeEach(() => { pedido.mockReset(); vi.stubGlobal('fetch', pedido) })
  afterEach(() => { vi.unstubAllGlobals() })

  it('subir manda host y opinión por la URL, el JWT en la cabecera y los bytes crudos', async () => {
    pedido.mockResolvedValue(respuesta(200, { estado: 'ok', foto_id: FOTO, orden: 2 }))
    const cuerpo = new Blob([new Uint8Array(JPG)])
    expect(await subirFotoOpinion(HOST, OPINION, cuerpo, 'jwt-de-prueba')).toEqual({ estado: 'ok', fotoId: FOTO, orden: 2 })
    const [url, opciones] = pedido.mock.calls[0] as [string, RequestInit]
    const direccion = new URL(url)
    expect(direccion.pathname).toBe('/functions/v1/opinion-foto')
    expect(Object.fromEntries(direccion.searchParams)).toEqual({ accion: 'subir', host: HOST, opinion_id: OPINION })
    expect(opciones.method).toBe('POST')
    expect((opciones.headers as Record<string, string>).Authorization).toBe('Bearer jwt-de-prueba')
    expect(opciones.body).toBe(cuerpo)
  })
  it('subir sin sesión no llama a la red', async () => {
    expect(await subirFotoOpinion(HOST, OPINION, new Blob(), null)).toEqual({ estado: 'sin_acceso' })
    expect(pedido).not.toHaveBeenCalled()
  })
  it.each(['invalido', 'limite', 'tope', 'sin_acceso', 'error'] as const)('subir devuelve el estado de negocio %s', async (estado) => {
    pedido.mockResolvedValue(respuesta(200, { estado }))
    expect(await subirFotoOpinion(HOST, OPINION, new Blob(), 'jwt')).toEqual({ estado })
  })
  it('subir tolera 401, 429, cuerpos raros y fallas de red', async () => {
    pedido.mockResolvedValueOnce(respuesta(401))
    expect(await subirFotoOpinion(HOST, OPINION, new Blob(), 'jwt')).toEqual({ estado: 'sin_acceso' })
    pedido.mockResolvedValueOnce(respuesta(429))
    expect(await subirFotoOpinion(HOST, OPINION, new Blob(), 'jwt')).toEqual({ estado: 'limite' })
    pedido.mockResolvedValueOnce(respuesta(200, { estado: 'ok', foto_id: 7 }))
    expect(await subirFotoOpinion(HOST, OPINION, new Blob(), 'jwt')).toEqual({ estado: 'error' })
    pedido.mockResolvedValueOnce(respuesta(500, 'texto'))
    expect(await subirFotoOpinion(HOST, OPINION, new Blob(), 'jwt')).toEqual({ estado: 'error' })
    pedido.mockRejectedValueOnce(new Error('red'))
    expect(await subirFotoOpinion(HOST, OPINION, new Blob(), 'jwt')).toEqual({ estado: 'error' })
  })
  it('borrar usa la acción borrar con el foto_id y es ok', async () => {
    pedido.mockResolvedValue(respuesta(200, { estado: 'ok' }))
    expect(await borrarFotoOpinion(HOST, FOTO, 'jwt')).toEqual({ estado: 'ok' })
    const direccion = new URL((pedido.mock.calls[0] as [string])[0])
    expect(Object.fromEntries(direccion.searchParams)).toEqual({ accion: 'borrar', host: HOST, foto_id: FOTO })
    pedido.mockRejectedValueOnce(new Error('red'))
    expect(await borrarFotoOpinion(HOST, FOTO, 'jwt')).toEqual({ estado: 'error' })
  })
  it('firmar devuelve la URL, y null ante 404, cuerpo sin url, url no http o red caída', async () => {
    pedido.mockResolvedValueOnce(respuesta(200, { url: 'https://almacen.example/firmada?token=abc' }))
    expect(await firmarFotoOpinion(HOST, FOTO)).toBe('https://almacen.example/firmada?token=abc')
    const [url, opciones] = pedido.mock.calls[0] as [string, RequestInit]
    expect(Object.fromEntries(new URL(url).searchParams)).toEqual({ accion: 'firmar', host: HOST, foto_id: FOTO })
    expect((opciones.headers as Record<string, string>).Authorization).toBeUndefined()
    pedido.mockResolvedValueOnce(respuesta(404))
    expect(await firmarFotoOpinion(HOST, FOTO)).toBeNull()
    pedido.mockResolvedValueOnce(respuesta(200, {}))
    expect(await firmarFotoOpinion(HOST, FOTO)).toBeNull()
    pedido.mockResolvedValueOnce(respuesta(200, { url: `${'java' + 'script'}:alert(1)` }))
    expect(await firmarFotoOpinion(HOST, FOTO)).toBeNull()
    pedido.mockRejectedValueOnce(new Error('red'))
    expect(await firmarFotoOpinion(HOST, FOTO)).toBeNull()
  })
  it('firmar manda el JWT cuando hay sesión', async () => {
    pedido.mockResolvedValue(respuesta(200, { url: 'https://almacen.example/x' }))
    await firmarFotoOpinion(HOST, FOTO, 'jwt-de-prueba')
    expect(((pedido.mock.calls[0] as [string, RequestInit])[1].headers as Record<string, string>).Authorization).toBe('Bearer jwt-de-prueba')
  })
})

describe('jwtDeSesion', () => {
  it('devuelve el token, o null sin sesión o si falla', async () => {
    mocks.getSession.mockResolvedValueOnce({ data: { session: { access_token: 'jwt-de-prueba' } } })
    expect(await jwtDeSesion()).toBe('jwt-de-prueba')
    mocks.getSession.mockResolvedValueOnce({ data: { session: null } })
    expect(await jwtDeSesion()).toBeNull()
    mocks.getSession.mockRejectedValueOnce(new Error('x'))
    expect(await jwtDeSesion()).toBeNull()
  })
})
