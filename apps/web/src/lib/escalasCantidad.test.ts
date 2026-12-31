import { describe, expect, it, vi } from 'vitest'
import {
  type EscalaProducto,
  aEscalasCargadas,
  descuentoEfectivo,
  guardarEscalasProducto,
  hayCambiosEscalasProducto,
  listarEscalasProducto,
  mensajeErrorEscalasProducto,
  precioPorUnidad,
  quedaDebajoDelCosto,
  unidadesEfectivas,
  validarEscalasProducto,
} from './escalasCantidad'

const fila = (cambio: Partial<EscalaProducto> = {}): EscalaProducto => ({ conceptoId: 'c1', concepto: 'Pack', unidadesGeneral: 5, descuentoGeneral: 10, unidades: '', descuento: '', ...cambio })

describe('escalasCantidad (F-PRE-27)', () => {
  it('convierte la respuesta de la base: nulos = general, números como texto con coma', () => {
    const r = aEscalasCargadas({ version: 'v', escalas: [{ concepto_id: 'c1', concepto: 'Pack', unidades_general: 5, descuento_general: '10.5', unidades_propias: null, descuento_propio: '7.25' }] })
    expect(r.version).toBe('v')
    expect(r.escalas[0]).toMatchObject({ unidades: '', descuento: '7,25', descuentoGeneral: 10.5 })
  })

  it('unidades y descuento efectivos usan el general cuando están vacíos', () => {
    expect(unidadesEfectivas(fila())).toBe(5)
    expect(unidadesEfectivas(fila({ unidades: '8' }))).toBe(8)
    expect(descuentoEfectivo(fila())).toBe(10)
    expect(descuentoEfectivo(fila({ descuento: '2,5' }))).toBe(2.5)
  })

  it('valida unidades (2 a 100000, enteras), % (0 a menos de 100, hasta 9 decimales) y repetidas por unidades efectivas', () => {
    expect(validarEscalasProducto([fila()]).hayErrores).toBe(false)
    expect(validarEscalasProducto([fila({ unidades: '1' })]).porConcepto.c1.unidades).toBeDefined()
    expect(validarEscalasProducto([fila({ unidades: '100001' })]).hayErrores).toBe(true)
    expect(validarEscalasProducto([fila({ unidades: '5,0' })]).porConcepto.c1.unidades).toBeDefined()
    expect(validarEscalasProducto([fila({ unidades: '5.00' })]).hayErrores).toBe(true)
    expect(validarEscalasProducto([fila({ unidades: '2,5' })]).hayErrores).toBe(true)
    expect(validarEscalasProducto([fila({ descuento: '100' })]).porConcepto.c1.descuento).toBeDefined()
    expect(validarEscalasProducto([fila({ descuento: '0' })]).hayErrores).toBe(false)
    expect(validarEscalasProducto([fila({ descuento: '1,1234567891' })]).hayErrores).toBe(true)
    const repetidas = validarEscalasProducto([fila(), fila({ conceptoId: 'c2', concepto: 'Caja', unidadesGeneral: 10, unidades: '5' })])
    expect(repetidas.porConcepto.c1.unidades).toBeDefined()
    expect(repetidas.porConcepto.c2.unidades).toBeDefined()
  })

  it('detecta cambios por concepto, unidades y descuento (ignora espacios)', () => {
    expect(hayCambiosEscalasProducto([fila()], [fila()])).toBe(false)
    expect(hayCambiosEscalasProducto([fila({ descuento: ' ' })], [fila()])).toBe(false)
    expect(hayCambiosEscalasProducto([fila({ descuento: '3' })], [fila()])).toBe(true)
    expect(hayCambiosEscalasProducto([], [fila()])).toBe(true)
  })

  it('precio c/u sobre el precio de lista, redondeado a centavos; null sin lista válida', () => {
    expect(precioPorUnidad('1000', 10)).toBe(900)
    expect(precioPorUnidad('99,99', 33.3333)).toBe(66.66)
    expect(precioPorUnidad('', 10)).toBeNull()
    expect(precioPorUnidad('0', 10)).toBeNull()
  })

  it('«debajo del costo» compara en pesos y es null sin datos (USD sin cotización incluido)', () => {
    expect(quedaDebajoDelCosto({ moneda: 'ARS', precioLista: '1000', costo: '950' }, 10, null)).toBe(true)
    expect(quedaDebajoDelCosto({ moneda: 'ARS', precioLista: '1000', costo: '800' }, 10, null)).toBe(false)
    expect(quedaDebajoDelCosto({ moneda: 'USD', precioLista: '10', costo: '5' }, 10, null)).toBeNull()
    expect(quedaDebajoDelCosto({ moneda: 'USD', precioLista: '10', costo: '5' }, 10, 1000)).toBe(false)
    expect(quedaDebajoDelCosto({ moneda: 'ARS', precioLista: '1000', costo: '' }, 10, null)).toBeNull()
  })

  it('mensajes: sin permiso, conflicto, regla de negocio con su texto y cualquier otro sin texto crudo', () => {
    expect(mensajeErrorEscalasProducto({ code: '42501' })).toMatch(/no puede cambiar/)
    expect(mensajeErrorEscalasProducto({ code: '40001' })).toMatch(/cambiaron/)
    expect(mensajeErrorEscalasProducto({ code: '22023', message: 'Un producto admite hasta 50 escalas.' })).toBe('Un producto admite hasta 50 escalas.')
    expect(mensajeErrorEscalasProducto({ code: 'XX000', message: 'interno' })).toBe('No pudimos guardar las escalas. Probá de nuevo.')
    expect(mensajeErrorEscalasProducto(null)).toBe('No pudimos guardar las escalas. Probá de nuevo.')
  })

  it('listar y guardar llaman a las RPC con sus parámetros y propagan el error', async () => {
    const rpc = vi.fn().mockResolvedValueOnce({ data: { version: 'v', escalas: [] }, error: null }).mockResolvedValueOnce({ data: 'v2', error: null }).mockResolvedValueOnce({ data: null, error: { code: '40001' } })
    expect((await listarEscalasProducto({ rpc }, 'p1')).version).toBe('v')
    expect(rpc).toHaveBeenLastCalledWith('listar_escalas_producto', { p_producto: 'p1' })
    expect(await guardarEscalasProducto({ rpc }, 'p1', 'v', [fila({ unidades: '8', descuento: '' })])).toBe('v2')
    expect(rpc).toHaveBeenLastCalledWith('guardar_escalas_producto', { p_producto: 'p1', p_version: 'v', p_escalas: [{ concepto_id: 'c1', unidades: '8', descuento_pct: null }] })
    await expect(guardarEscalasProducto({ rpc }, 'p1', 'v', [])).rejects.toMatchObject({ code: '40001' })
  })

  it('un % menor a 0,000001 viaja como texto (un número JS saldría como 5e-7 y la base lo rechazaría)', async () => {
    const rpc = vi.fn().mockResolvedValue({ data: 'v2', error: null })
    await guardarEscalasProducto({ rpc }, 'p1', 'v', [fila({ descuento: '0,0000005' })])
    expect(rpc).toHaveBeenCalledWith('guardar_escalas_producto', { p_producto: 'p1', p_version: 'v', p_escalas: [{ concepto_id: 'c1', unidades: null, descuento_pct: '0.0000005' }] })
  })
})
