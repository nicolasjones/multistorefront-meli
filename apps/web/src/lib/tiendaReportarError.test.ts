import { beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({ rpcPublico: vi.fn() }))

vi.mock('./supabaseTienda', () => ({
  supabaseClient: { schema: (nombre: string) => ({ rpc: nombre === 'publico' ? mocks.rpcPublico : vi.fn() }) },
}))

import {
  enviarReporteError,
  esContactoReporteValido,
  leerCapacidadReportarError,
  reiniciarCapacidadReportarError,
  validarReporte,
} from './tiendaReportarError'

const DATOS = { descripcion: '  La foto no carga en la ficha  ', nombre: '  Ana ', contacto: ' ana@ejemplo.com ' }

describe('saltos de línea de la descripción', () => {
  it('se vuelven un espacio: escribir con Enter es válido y viaja en una sola línea', async () => {
    expect(validarReporte({ descripcion: 'La foto no carga\n\nen la ficha', nombre: '', contacto: '' })).toEqual({})
    mocks.rpcPublico.mockResolvedValue({ data: { estado: 'ok' }, error: null })
    await enviarReporteError('h', { descripcion: 'La foto no carga\r\n\r\nen la ficha', nombre: '', contacto: '' }, 'ficha', null)
    expect(mocks.rpcPublico).toHaveBeenCalledWith('reportar_error_por_dominio', expect.objectContaining({ descripcion: 'La foto no carga en la ficha' }))
  })
})

describe('validarReporte', () => {
  it('solo la descripción es obligatoria: nombre y contacto vacíos son válidos', () => {
    expect(validarReporte({ descripcion: 'La foto no carga', nombre: '', contacto: '   ' })).toEqual({})
  })

  it.each([
    ['corta', 'corta'],
    ['con enlace', 'Mirá https://malo.example que falla'],
    ['con www', 'Falla en www.malo.example siempre'],
    ['de más de 1.000 caracteres', 'a'.repeat(1001)],
  ])('descripción %s: error en descripción', (_n, descripcion) => {
    expect(Object.keys(validarReporte({ descripcion, nombre: '', contacto: '' }))).toEqual(['descripcion'])
  })

  it('nombre largo o con enlace y contacto inválido: error por campo', () => {
    const errores = validarReporte({ descripcion: 'La foto no carga', nombre: 'n'.repeat(101), contacto: 'no es contacto' })
    expect(Object.keys(errores)).toEqual(['nombre', 'contacto'])
    expect(validarReporte({ descripcion: 'La foto no carga', nombre: 'http://x', contacto: '' }).nombre).toBeTruthy()
  })

  it.each([['ana@ejemplo.com', true], ['+54 11 5555-1234', true], ['http://x/@y.co', false], ['123', false], ['a@b', false]])(
    'contacto %s → %s', (contacto, esperado) => expect(esContactoReporteValido(contacto)).toBe(esperado))
})

describe('leerCapacidadReportarError', () => {
  beforeEach(() => { vi.clearAllMocks(); reiniciarCapacidadReportarError() })

  it('true solo con estado ok y bandera encendida; una sola llamada por host', async () => {
    mocks.rpcPublico.mockResolvedValue({ data: { estado: 'ok', reportar_error: true }, error: null })
    expect(await leerCapacidadReportarError('h')).toBe(true)
    expect(await leerCapacidadReportarError('h')).toBe(true)
    expect(mocks.rpcPublico).toHaveBeenCalledTimes(1)
    expect(mocks.rpcPublico).toHaveBeenCalledWith('capacidades_reportar_error_por_dominio', { host: 'h' })
  })

  it.each([[{ estado: 'ok', reportar_error: false }], [{ estado: 'error' }], [null]])('%j → false', async (data) => {
    mocks.rpcPublico.mockResolvedValue({ data, error: null })
    expect(await leerCapacidadReportarError('h')).toBe(false)
  })

  it('un error se propaga y no se guarda: el siguiente uso reintenta', async () => {
    mocks.rpcPublico.mockResolvedValueOnce({ data: null, error: { message: 'caído' } })
    await expect(leerCapacidadReportarError('h')).rejects.toThrow('caído')
    mocks.rpcPublico.mockResolvedValueOnce({ data: { estado: 'ok', reportar_error: true }, error: null })
    expect(await leerCapacidadReportarError('h')).toBe(true)
  })
})

describe('enviarReporteError', () => {
  beforeEach(() => vi.clearAllMocks())

  it('manda solo host, textos recortados, página y producto; vacíos como null', async () => {
    mocks.rpcPublico.mockResolvedValue({ data: { estado: 'ok' }, error: null })
    expect(await enviarReporteError('h', DATOS, 'ficha', 'p1')).toEqual({ estado: 'ok' })
    expect(mocks.rpcPublico).toHaveBeenCalledWith('reportar_error_por_dominio', {
      host: 'h', descripcion: 'La foto no carga en la ficha', pagina: 'ficha', producto_id: 'p1', nombre: 'Ana', contacto: 'ana@ejemplo.com',
    })
    await enviarReporteError('h', { descripcion: 'La foto no carga', nombre: ' ', contacto: '' }, 'carrito', null)
    expect(mocks.rpcPublico).toHaveBeenLastCalledWith('reportar_error_por_dominio', expect.objectContaining({ producto_id: null, nombre: null, contacto: null, pagina: 'carrito' }))
  })

  it.each([
    [{ estado: 'invalido', campos: ['nombre', 'inventado', 'descripcion'] }, { estado: 'invalido', campos: ['nombre', 'descripcion'] }],
    [{ estado: 'limite', espera_segundos: 42 }, { estado: 'limite', esperaSegundos: 42 }],
    [{ estado: 'limite' }, { estado: 'limite', esperaSegundos: 60 }],
    [{ estado: 'sin_acceso' }, { estado: 'sin_acceso' }],
    [{ estado: 'error' }, { estado: 'error' }],
    [{ estado: 'raro' }, { estado: 'error' }],
    ['texto', { estado: 'error' }],
  ])('traduce %j', async (data, esperado) => {
    mocks.rpcPublico.mockResolvedValue({ data, error: null })
    expect(await enviarReporteError('h', DATOS, 'ficha', null)).toEqual(esperado)
  })

  it('un error de red o de la base es {estado: error}', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined)
    mocks.rpcPublico.mockResolvedValue({ data: null, error: { message: 'caído' } })
    expect(await enviarReporteError('h', DATOS, 'ficha', null)).toEqual({ estado: 'error' })
  })
})
