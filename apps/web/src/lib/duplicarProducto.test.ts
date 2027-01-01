import { describe, expect, it, vi } from 'vitest'

vi.mock('./productoEmpresas', () => ({ leerEmpresasProducto: vi.fn().mockResolvedValue(['emp-1']) }))

import { leerOrigenDuplicado } from './duplicarProducto'

const clienteCon = (fila: Record<string, unknown> | null) => {
  const select = vi.fn(() => ({ eq: () => ({ maybeSingle: () => Promise.resolve({ data: fila, error: null }) }) }))
  return { cliente: { schema: () => ({ from: () => ({ select }) }) } as never, select }
}

const ORIGEN = { id: 'p-1', nombre: 'Joystick', descripcion: null, compatible_con: ['PS5'], moneda: 'USD', precio_lista: 10, proveedor_id: null, categoria_id: 'cat-1' }

describe('duplicar producto copia el descuento máximo (F-PRE-30)', () => {
  it('pide la columna y la precarga en el alta', async () => {
    const { cliente, select } = clienteCon({ ...ORIGEN, descuento_maximo: '15.00' })
    const origen = await leerOrigenDuplicado(cliente, 'p-1', { conCosto: false })
    expect(select).toHaveBeenCalledWith(expect.stringContaining('descuento_maximo'))
    expect(origen?.formulario.descuento_maximo).toBe('15')
  })

  it('conserva 0 como 0 y «sin máximo» como vacío', async () => {
    const cero = await leerOrigenDuplicado(clienteCon({ ...ORIGEN, descuento_maximo: 0 }).cliente, 'p-1', { conCosto: false })
    expect(cero?.formulario.descuento_maximo).toBe('0')
    const sin = await leerOrigenDuplicado(clienteCon({ ...ORIGEN, descuento_maximo: null }).cliente, 'p-1', { conCosto: false })
    expect(sin?.formulario.descuento_maximo).toBe('')
  })
})

describe('duplicar producto copia el margen mínimo (F-PRE-31)', () => {
  it('pide la columna y la precarga en el alta', async () => {
    const { cliente, select } = clienteCon({ ...ORIGEN, margen_minimo: '30.00' })
    const origen = await leerOrigenDuplicado(cliente, 'p-1', { conCosto: false })
    expect(select).toHaveBeenCalledWith(expect.stringContaining('margen_minimo'))
    expect(origen?.formulario.margen_minimo).toBe('30')
  })

  it('conserva 0 como 0 y «rige el de la empresa» como vacío', async () => {
    const cero = await leerOrigenDuplicado(clienteCon({ ...ORIGEN, margen_minimo: 0 }).cliente, 'p-1', { conCosto: false })
    expect(cero?.formulario.margen_minimo).toBe('0')
    const sin = await leerOrigenDuplicado(clienteCon({ ...ORIGEN, margen_minimo: null }).cliente, 'p-1', { conCosto: false })
    expect(sin?.formulario.margen_minimo).toBe('')
  })
})
