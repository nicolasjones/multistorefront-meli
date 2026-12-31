import { describe, expect, it, vi } from 'vitest'
import {
  AYUDA_MARGEN_MINIMO_EMPRESA,
  AYUDA_MARGEN_MINIMO_PRODUCTO,
  aParametrosAviso,
  cambiaPrecioCostoOMinimo,
  esSinPermisoDeRentabilidad,
  formatearPorcentaje,
  previsualizarMargenMinimo,
  previsualizarMargenMinimoPrecioPropio,
  previsualizarMargenMinimoRegla,
} from './margenMinimo'
import { FORMULARIO_PRODUCTO_VACIO } from './productos'

const base = { ...FORMULARIO_PRODUCTO_VACIO, nombre: 'Joystick', precio_lista: '100', costo: '60', margen_minimo: '30' }

describe('aviso de margen mínimo: cuándo consultar (D18)', () => {
  it('guardar solo el nombre u otros datos no cambia precio, costo ni mínimo', () => {
    expect(cambiaPrecioCostoOMinimo(base, { ...base, nombre: 'Otro nombre', descripcion: 'x', sku: 'S-1' })).toBe(false)
  })

  it.each([
    ['precio de lista', { precio_lista: '90' }],
    ['costo', { costo: '70' }],
    ['mínimo', { margen_minimo: '40' }],
    ['moneda', { moneda: 'ARS' as const }],
  ])('cambiar el %s sí', (_nombre, cambio) => {
    expect(cambiaPrecioCostoOMinimo(base, { ...base, ...cambio })).toBe(true)
  })

  it('los espacios sobrantes no cuentan como cambio', () => {
    expect(cambiaPrecioCostoOMinimo(base, { ...base, precio_lista: ' 100 ' })).toBe(false)
  })
})

describe('parámetros de la consulta de la ficha', () => {
  it('arma precio, costo, moneda y mínimo; el alta lleva producto nulo', () => {
    expect(aParametrosAviso({ ...base, moneda: 'USD', precio_lista: '100,5', costo: '60' }, { productoId: null, conCosto: true })).toEqual({
      productoId: null, precioLista: 100.5, costo: 60, moneda: 'USD', margenMinimo: 30, cambiarMargenMinimo: true,
    })
  })

  it('sin permiso para editar el costo no viaja (nulo = el costo actual) y un mínimo vacío viaja nulo', () => {
    expect(aParametrosAviso({ ...base, margen_minimo: '' }, { productoId: 'p-1', conCosto: false })).toMatchObject({ productoId: 'p-1', costo: null, margenMinimo: null })
  })

  it('un 0 viaja 0: es un mínimo real', () => {
    expect(aParametrosAviso({ ...base, margen_minimo: '0' }, { productoId: 'p-1', conCosto: true })?.margenMinimo).toBe(0)
  })

  it('un mínimo inválido no consulta', () => {
    expect(aParametrosAviso({ ...base, margen_minimo: 'x' }, { productoId: 'p-1', conCosto: true })).toBeNull()
  })
})

describe('RPC de aviso (D27)', () => {
  it('previsualizar_margen_minimo usa los nombres de la spec y devuelve una fila por empresa', async () => {
    const rpc = vi.fn().mockResolvedValue({ data: [{ empresa_id: 'e-1', empresa_nombre: 'San Javucho', margen_minimo: '30.00', ganancia_pct: '12.50' }], error: null })
    const avisos = await previsualizarMargenMinimo({ rpc } as never, { productoId: 'p-1', precioLista: 100, costo: null, moneda: 'ARS', margenMinimo: 30, cambiarMargenMinimo: true })
    expect(rpc).toHaveBeenCalledWith('previsualizar_margen_minimo', {
      p_producto: 'p-1', p_precio_lista: 100, p_costo: null, p_moneda: 'ARS', p_margen_minimo: 30, p_cambiar_margen_minimo: true,
    })
    expect(avisos).toEqual([{ empresaId: 'e-1', empresa: 'San Javucho', margenMinimo: 30, ganancia: 12.5 }])
  })

  it('sin filas no hay aviso y un error se propaga', async () => {
    const vacio = vi.fn().mockResolvedValue({ data: [], error: null })
    expect(await previsualizarMargenMinimo({ rpc: vacio } as never, { productoId: null, precioLista: 1, costo: 1, moneda: 'USD', margenMinimo: null, cambiarMargenMinimo: true })).toEqual([])
    const falla = vi.fn().mockResolvedValue({ data: null, error: { code: '42501' } })
    await expect(previsualizarMargenMinimo({ rpc: falla } as never, { productoId: null, precioLista: 1, costo: 1, moneda: 'USD', margenMinimo: null, cambiarMargenMinimo: true })).rejects.toEqual({ code: '42501' })
  })

  it('previsualizar_margen_minimo_regla manda empresa, base, ajuste y mínimo y devuelve la cantidad', async () => {
    const rpc = vi.fn().mockResolvedValue({ data: 7, error: null })
    expect(await previsualizarMargenMinimoRegla({ rpc } as never, { empresaId: 'e-1', base: 'central_ajuste', ajustePct: -5, margenMinimo: 30 })).toBe(7)
    expect(rpc).toHaveBeenCalledWith('previsualizar_margen_minimo_regla', { p_empresa: 'e-1', p_base: 'central_ajuste', p_ajuste_pct: -5, p_margen_minimo: 30 })
  })

  it('la cantidad también se lee de una fila de un solo valor y un valor raro cuenta 0', async () => {
    const fila = vi.fn().mockResolvedValue({ data: [{ cantidad: '3' }], error: null })
    expect(await previsualizarMargenMinimoRegla({ rpc: fila } as never, { empresaId: 'e', base: 'central', ajustePct: 0, margenMinimo: null })).toBe(3)
    const raro = vi.fn().mockResolvedValue({ data: null, error: null })
    expect(await previsualizarMargenMinimoRegla({ rpc: raro } as never, { empresaId: 'e', base: 'central', ajustePct: 0, margenMinimo: null })).toBe(0)
  })

  it('el precio propio consulta con la empresa, la moneda y el importe', async () => {
    const rpc = vi.fn().mockResolvedValue({ data: [{ empresa_id: 'e-2', nombre: 'Mundo JC', margen_minimo: 20, ganancia: 5 }], error: null })
    expect(await previsualizarMargenMinimoPrecioPropio({ rpc } as never, { productoId: 'p-1', empresaId: 'e-2', moneda: 'USD', importe: 12 })).toEqual([
      { empresaId: 'e-2', empresa: 'Mundo JC', margenMinimo: 20, ganancia: 5 },
    ])
    expect(rpc).toHaveBeenCalledWith('previsualizar_margen_minimo_precio_propio', { p_producto: 'p-1', p_empresa: 'e-2', p_moneda: 'USD', p_importe: 12 })
  })
})

describe('textos y formato', () => {
  it('la ayuda distingue «sobre el costo» de «sobre el precio»', () => {
    for (const ayuda of [AYUDA_MARGEN_MINIMO_PRODUCTO, AYUDA_MARGEN_MINIMO_EMPRESA]) {
      expect(ayuda).toContain('sobre el costo')
      expect(ayuda).toContain('no sobre el precio')
    }
  })

  it('el porcentaje usa coma decimal y hasta 2 decimales', () => {
    expect(formatearPorcentaje(12.5)).toBe('12,5 %')
    expect(formatearPorcentaje(30)).toBe('30 %')
    expect(formatearPorcentaje(12.345)).toBe('12,35 %')
  })

  it('solo el 42501 es «sin permiso de rentabilidad»', () => {
    expect(esSinPermisoDeRentabilidad({ code: '42501' })).toBe(true)
    expect(esSinPermisoDeRentabilidad({ code: '22023' })).toBe(false)
    expect(esSinPermisoDeRentabilidad(null)).toBe(false)
  })
})
