import { beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({ rpcPublico: vi.fn() }))

vi.mock('./supabaseTienda', () => ({
  supabaseClient: { schema: (nombre: string) => ({ rpc: nombre === 'publico' ? mocks.rpcPublico : vi.fn() }) },
}))

import { nuevaClaveEnvioWhatsapp, registrarConsultaWhatsapp } from './registroWhatsapp'

const HOST = 'mundojc.localhost'
const PRODUCTO = '11111111-1111-4111-8111-111111111111'
const CLAVE = '00000000-0000-4000-8000-0000000000a1'

// F-TDA-14 (FR-024): el registro de la consulta por WhatsApp (`registrar_consulta_whatsapp`) nunca bloquea la apertura ni muestra
// fallas o límite al visitante.
describe('registrarConsultaWhatsapp', () => {
  beforeEach(() => vi.clearAllMocks())

  it('llama a publico.registrar_consulta_whatsapp con el host, el producto y la clave de la apertura', async () => {
    mocks.rpcPublico.mockResolvedValue({ data: { estado: 'ok' }, error: null })
    expect(await registrarConsultaWhatsapp(HOST, PRODUCTO, CLAVE)).toBe('ok')
    expect(mocks.rpcPublico).toHaveBeenCalledWith('registrar_consulta_whatsapp', {
      host: HOST,
      producto: PRODUCTO,
      clave_envio: CLAVE,
    })
  })

  it('el límite vuelve como estado (el visitante no lo ve) y no lanza', async () => {
    mocks.rpcPublico.mockResolvedValue({ data: { estado: 'limite' }, error: null })
    expect(await registrarConsultaWhatsapp(HOST, PRODUCTO, CLAVE)).toBe('limite')
  })

  it('un error del servidor o un corte de red vuelven como `error`, sin detalle técnico para el visitante', async () => {
    const consola = vi.spyOn(console, 'error').mockImplementation(() => undefined)
    mocks.rpcPublico.mockResolvedValueOnce({ data: null, error: { message: 'detalle interno' } })
    expect(await registrarConsultaWhatsapp(HOST, PRODUCTO, CLAVE)).toBe('error')
    mocks.rpcPublico.mockRejectedValueOnce(new Error('sin red'))
    expect(await registrarConsultaWhatsapp(HOST, PRODUCTO, CLAVE)).toBe('error')
    mocks.rpcPublico.mockResolvedValueOnce({ data: { estado: 'inventado' }, error: null })
    expect(await registrarConsultaWhatsapp(HOST, PRODUCTO, CLAVE)).toBe('error')
    consola.mockRestore()
  })

  it('un producto que no es un identificador válido ni se envía', async () => {
    const consola = vi.spyOn(console, 'error').mockImplementation(() => undefined)
    expect(await registrarConsultaWhatsapp(HOST, 'no-es-un-id', CLAVE)).toBe('error')
    expect(mocks.rpcPublico).not.toHaveBeenCalled()
    consola.mockRestore()
  })

  // La clave va a una columna `uuid`: si no fuera un uuid, la base la rechazaría y la consulta se
  // perdería en silencio (el visitante no ve fallas, FR-024). La clave se valida antes de enviarla.
  it('una clave de envío que no es un identificador válido ni se envía', async () => {
    const consola = vi.spyOn(console, 'error').mockImplementation(() => undefined)
    expect(await registrarConsultaWhatsapp(HOST, PRODUCTO, 'no-es-un-id')).toBe('error')
    expect(mocks.rpcPublico).not.toHaveBeenCalled()
    consola.mockRestore()
  })
})

describe('nuevaClaveEnvioWhatsapp', () => {
  it('cada apertura tiene su propia clave (idempotencia)', () => {
    expect(nuevaClaveEnvioWhatsapp()).not.toBe(nuevaClaveEnvioWhatsapp())
    // La base guarda la clave en una columna `uuid`: no alcanza con 36 caracteres hex con guiones.
    expect(nuevaClaveEnvioWhatsapp()).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/)
  })

  // Contexto no seguro (la tienda abierta por http sin TLS): `crypto.randomUUID` no existe. La clave
  // se arma igual (uuid v4 con `getRandomValues`) para que el diálogo no se caiga ni repita clave.
  it('sin crypto.randomUUID igual devuelve un uuid válido y distinto en cada llamada', () => {
    const original = globalThis.crypto
    vi.stubGlobal('crypto', { getRandomValues: original.getRandomValues.bind(original) })
    try {
      const primera = nuevaClaveEnvioWhatsapp()
      const segunda = nuevaClaveEnvioWhatsapp()
      expect(primera).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/)
      expect(segunda).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/)
      expect(segunda).not.toBe(primera)
    } finally {
      vi.unstubAllGlobals()
    }
  })

  it('sin Web Crypto tampoco lanza: devuelve un uuid válido y distinto en cada llamada', () => {
    vi.stubGlobal('crypto', undefined)
    try {
      const primera = nuevaClaveEnvioWhatsapp()
      const segunda = nuevaClaveEnvioWhatsapp()
      // La base guarda la clave en una columna `uuid`: tiene que ser un uuid v4, no una cadena cualquiera.
      expect(primera).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/)
      expect(segunda).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/)
      expect(segunda).not.toBe(primera)
    } finally {
      vi.unstubAllGlobals()
    }
  })

  // La base deduplica por (empresa, clave_envio): si dos visitantes compartieran clave, el segundo
  // vería su consulta descartada en silencio (la RPC responde `ok` pero no llega nada a la
  // bandeja). Sin Web Crypto la clave tiene que seguir siendo distinta entre visitantes.
  it('sin Web Crypto, dos visitantes (dos sesiones) no comparten la primera clave', async () => {
    vi.stubGlobal('crypto', undefined)
    try {
      vi.resetModules()
      const primeraSesion = await import('./registroWhatsapp')
      const primera = primeraSesion.nuevaClaveEnvioWhatsapp()
      vi.resetModules()
      const segundaSesion = await import('./registroWhatsapp')
      const segunda = segundaSesion.nuevaClaveEnvioWhatsapp()
      expect(segunda).not.toBe(primera)
    } finally {
      vi.unstubAllGlobals()
    }
  })
})
