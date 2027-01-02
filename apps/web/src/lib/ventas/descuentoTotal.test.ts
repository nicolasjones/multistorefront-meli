import { beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({ rpc: vi.fn() }))
vi.mock('../supabase', () => ({ supabaseClient: { rpc: mocks.rpc } }))

import {
  borradorATramos, crearColaSerializada, esConflictoDescuentoTotal, guardarDescuentoTotal, leerNumero, MAX_TRAMOS,
  mensajeDeErrorDescuentoTotal, MENSAJES_DESCUENTO_TOTAL, obtenerDescuentoTotal, validarTramos,
} from './descuentoTotal'

describe('lectura de un número del campo', () => {
  it.each([['150000', 150000], [' 1500,5 ', 1500.5], ['1500.25', 1500.25], ['0', 0], ['4', 4]])('lee %j como %d', (texto, valor) => {
    expect(leerNumero(texto)).toBe(valor)
  })
  it.each(['', '  ', 'abc', '-3', '1.234,5', '1,234', '10%', '1e3', '2.5.1'])('no lee %j', (texto) => {
    expect(leerNumero(texto)).toBeNull()
  })
})

describe('validación espejo de los tramos (D2)', () => {
  const t = (desde: number, descuento_pct: number) => ({ desde, descuento_pct })

  it('una lista válida (también con el mismo descuento en un total más alto) no da error', () => {
    expect(validarTramos([t(100000, 3), t(250000, 5)])).toBeNull()
    expect(validarTramos([t(100000, 3), t(250000, 3)])).toBeNull()
    expect(validarTramos([])).toBeNull()
  })
  it('rechaza «Compra desde» fuera de rango', () => {
    expect(validarTramos([t(0, 5)])).toBe('desde_invalido')
    expect(validarTramos([t(1_000_000_000_000, 5)])).toBe('desde_invalido')
    expect(validarTramos([t(999_999_999_999.99, 5)])).toBeNull()
    expect(validarTramos([t(1073741824.01, 5)])).toBeNull()
    expect(validarTramos([t(123456789012.34, 5)])).toBeNull()
    expect(validarTramos([t(123456789012.345, 5)])).toBe('desde_invalido')
  })
  it('rechaza el descuento de 0, 100 o con más de 2 decimales', () => {
    expect(validarTramos([t(1000, 0)])).toBe('descuento_invalido')
    expect(validarTramos([t(1000, 100)])).toBe('descuento_invalido')
    expect(validarTramos([t(1000, 5.123)])).toBe('descuento_invalido')
    expect(validarTramos([t(1000, 99.99)])).toBeNull()
  })
  it('rechaza dos tramos iguales', () => {
    expect(validarTramos([t(1000, 3), t(1000, 5)])).toBe('tramo_repetido')
  })
  it('rechaza un total más alto con menos descuento, sin importar el orden en que se cargaron', () => {
    expect(validarTramos([t(250000, 3), t(100000, 5)])).toBe('descuento_decreciente')
  })
  it(`rechaza más de ${MAX_TRAMOS} tramos`, () => {
    const lista = Array.from({ length: MAX_TRAMOS + 1 }, (_, i) => t((i + 1) * 1000, 5))
    expect(validarTramos(lista)).toBe('demasiados_tramos')
    expect(validarTramos(lista.slice(0, MAX_TRAMOS))).toBeNull()
  })
})

describe('del borrador de la pantalla a los tramos', () => {
  it('ignora la fila nueva sin completar y arma los tramos de las demás', () => {
    expect(borradorATramos([
      { desde: '100000', pct: '3', guardada: true },
      { desde: '', pct: '', guardada: false },
    ])).toEqual({ tramos: [{ desde: 100000, descuento_pct: 3 }] })
  })
  it('una fila a medias o una guardada que se vació es incompleta', () => {
    expect(borradorATramos([{ desde: '1000', pct: '', guardada: false }])).toEqual({ error: 'incompleto' })
    expect(borradorATramos([{ desde: '', pct: '', guardada: true }])).toEqual({ error: 'incompleto' })
  })
  it('un texto que no es número marca el campo con error', () => {
    expect(borradorATramos([{ desde: 'abc', pct: '3', guardada: false }])).toEqual({ error: 'desde_invalido' })
    expect(borradorATramos([{ desde: '1000', pct: 'x', guardada: false }])).toEqual({ error: 'descuento_invalido' })
  })
  it('aplica las reglas de la lista', () => {
    expect(borradorATramos([
      { desde: '100000', pct: '5', guardada: true },
      { desde: '250000', pct: '3', guardada: true },
    ])).toEqual({ error: 'descuento_decreciente' })
  })
})

describe('textos de error (D14)', () => {
  it('usa los textos de la spec', () => {
    expect(MENSAJES_DESCUENTO_TOTAL.incompleto).toBe('Completá «Compra desde» y «Descuento» para guardar el tramo.')
    expect(MENSAJES_DESCUENTO_TOTAL.descuento_invalido).toBe('El descuento tiene que ser mayor que 0 y menor que 100.')
    expect(MENSAJES_DESCUENTO_TOTAL.tramo_repetido).toBe('Ya hay un tramo que empieza en ese total.')
    expect(MENSAJES_DESCUENTO_TOTAL.descuento_decreciente).toBe('Un total más alto no puede tener menos descuento.')
    expect(MENSAJES_DESCUENTO_TOTAL.conflicto).toBe('Otra persona cambió los tramos. Recargamos la lista.')
  })
  it('traduce 42501, 40001 y los hints de 22023 sin mostrar el mensaje crudo de la base', () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined)
    expect(mensajeDeErrorDescuentoTotal({ code: '42501', message: 'Tu rol...' })).toBe(MENSAJES_DESCUENTO_TOTAL.permiso)
    expect(mensajeDeErrorDescuentoTotal({ code: '40001' })).toBe(MENSAJES_DESCUENTO_TOTAL.conflicto)
    expect(mensajeDeErrorDescuentoTotal({ code: 'PT412' })).toBe(MENSAJES_DESCUENTO_TOTAL.conflicto)
    expect(mensajeDeErrorDescuentoTotal({ code: '22023', hint: 'tramo_repetido' })).toBe(MENSAJES_DESCUENTO_TOTAL.tramo_repetido)
    expect(mensajeDeErrorDescuentoTotal({ code: '22023', hint: 'otra cosa con datos' })).toBe(MENSAJES_DESCUENTO_TOTAL.generico)
    expect(mensajeDeErrorDescuentoTotal(new Error('boom'))).toBe(MENSAJES_DESCUENTO_TOTAL.generico)
    expect(esConflictoDescuentoTotal({ code: '40001' })).toBe(true)
    expect(esConflictoDescuentoTotal({ code: 'PT412' })).toBe(true)
    expect(esConflictoDescuentoTotal({ code: '42501' })).toBe(false)
  })
})

describe('RPC de la configuración', () => {
  beforeEach(() => { mocks.rpc.mockReset() })

  it('lee la configuración de la tienda y la mapea', async () => {
    mocks.rpc.mockResolvedValue({
      data: { activo: true, actualizado_en: '2027-07-13T10:00:00+00:00', tramos: [{ desde: 100000, descuento_pct: 3 }] }, error: null,
    })
    await expect(obtenerDescuentoTotal('e1')).resolves.toEqual({
      activo: true, actualizadoEn: '2027-07-13T10:00:00+00:00', tramos: [{ desde: 100000, descuento_pct: 3 }],
    })
    expect(mocks.rpc).toHaveBeenCalledWith('obtener_descuento_total', { p_empresa: 'e1' })
  })

  it('una tienda sin fila llega apagada, sin tramos y con versión nula', async () => {
    mocks.rpc.mockResolvedValue({ data: { activo: false, actualizado_en: null, tramos: [] }, error: null })
    await expect(obtenerDescuentoTotal('e1')).resolves.toEqual({ activo: false, actualizadoEn: null, tramos: [] })
  })

  it('guarda enviando la versión que se leyó y devuelve la nueva', async () => {
    mocks.rpc.mockResolvedValue({ data: { activo: false, actualizado_en: 'v2', tramos: [] }, error: null })
    const nueva = await guardarDescuentoTotal({ empresaId: 'e1', activo: false, tramos: [{ desde: 5, descuento_pct: 1 }], actualizadoEn: 'v1' })
    expect(nueva.actualizadoEn).toBe('v2')
    expect(mocks.rpc).toHaveBeenCalledWith('guardar_descuento_total', {
      p_empresa: 'e1', p_activo: false, p_tramos: [{ desde: 5, descuento_pct: 1 }], p_actualizado_en: 'v1',
    })
  })

  it('propaga el error de la base', async () => {
    const error = { code: '40001' }
    mocks.rpc.mockResolvedValue({ data: null, error })
    await expect(guardarDescuentoTotal({ empresaId: 'e1', activo: true, tramos: [], actualizadoEn: null })).rejects.toBe(error)
  })
})

describe('cola de guardados serializados (D22)', () => {
  it('un guardado espera al anterior y usa lo que el anterior dejó', async () => {
    const cola = crearColaSerializada()
    const orden: string[] = []
    let version = 'v0'
    let liberar: () => void = () => undefined
    const primero = cola.encolar(async () => {
      orden.push(`inicio 1 con ${version}`)
      await new Promise<void>((resolver) => { liberar = resolver })
      version = 'v1'
      orden.push('fin 1')
    })
    const segundo = cola.encolar(async () => { orden.push(`inicio 2 con ${version}`) })
    await Promise.resolve()
    expect(orden).toEqual(['inicio 1 con v0'])
    liberar()
    await Promise.all([primero, segundo])
    expect(orden).toEqual(['inicio 1 con v0', 'fin 1', 'inicio 2 con v1'])
  })

  it('un guardado que falla no frena a los siguientes', async () => {
    const cola = crearColaSerializada()
    const malo = cola.encolar(async () => { throw new Error('falló') })
    const bueno = cola.encolar(async () => 'ok')
    await expect(malo).rejects.toThrow('falló')
    await expect(bueno).resolves.toBe('ok')
  })

  it('descartar los pendientes saltea lo encolado antes y deja pasar lo nuevo', async () => {
    const cola = crearColaSerializada()
    let liberar: () => void = () => undefined
    const ejecutados: string[] = []
    const enVuelo = cola.encolar(async () => { await new Promise<void>((resolver) => { liberar = resolver }); ejecutados.push('en vuelo') })
    const viejo = cola.encolar(async () => { ejecutados.push('viejo') })
    await Promise.resolve() // el guardado en vuelo ya arrancó
    cola.descartarPendientes()
    const nuevo = cola.encolar(async () => { ejecutados.push('nuevo') })
    liberar()
    await Promise.all([enVuelo, viejo, nuevo])
    expect(ejecutados).toEqual(['en vuelo', 'nuevo'])
  })
})
