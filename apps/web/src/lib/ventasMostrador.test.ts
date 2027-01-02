import { beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({ rpc: vi.fn(), crear: vi.fn(), obtener: vi.fn(), guardar: vi.fn() }))

vi.mock('./supabase', () => ({ supabaseClient: { rpc: mocks.rpc } }))
vi.mock('./ventas', async (original) => ({
  ...(await original<typeof import('./ventas')>()),
  crearComprobante: mocks.crear,
  obtenerComprobante: mocks.obtener,
}))
vi.mock('./ventasLineas', async (original) => ({
  ...(await original<typeof import('./ventasLineas')>()),
  guardarLineasComprobante: mocks.guardar,
}))

import type { Comprobante } from './ventas'
import {
  MENSAJE_CODIGO_INVALIDO, agregarProductoAVenta, buscarProductoPorCodigoBarras, buscarProductosMostrador, esBusquedaPorLector, esEan13,
  cambiarCantidadLinea, lineaSinStockSuficiente, marcaDeStock, stockDeVentaMostrador, MENSAJE_LIMITE_LINEAS, mensajeSinCoincidencias, parsearCantidadMostrador, precioConIva, quitarLinea, esPreciosCambiaron, huboCambioDePrecios,
  mensajeDeEscaneo, repreciarVenta,
} from './ventasMostrador'

const DEPOSITO = '9f1c0a52-0000-4000-8000-000000000001'

// La base guarda el depósito de salida de cada línea (`dominio.comprobantes_venta_lineas.deposito_id` es NOT
// NULL: si la línea llega sin depósito, la base pone el principal de la tienda). El fixture lo refleja.
const venta = (lineas: Array<{ producto_id: string; cantidad: number }> = []) =>
  ({ id: 'c-1', updated_at: 't-1', lineas: lineas.map((l) => ({ ...l, deposito_id: DEPOSITO, precio_manual: false, precio_unitario: 1, sin_stock: false })) }) as unknown as Comprobante

describe('ventasMostrador (F-VTA-31)', () => {
  beforeEach(() => vi.clearAllMocks())

  it('valida el formato EAN-13', () => {
    expect(esEan13('7790001000011')).toBe(true)
    expect(esEan13(' 7790001000011 ')).toBe(true)
    expect(esEan13('12345')).toBe(false)
    expect(esEan13('77900010000AB')).toBe(false)
  })

  it('solo 13 dígitos exactos son el lector; cualquier otro texto es una búsqueda', () => {
    expect(esBusquedaPorLector('7790001000011')).toBe(true)
    expect(esBusquedaPorLector('779000100001')).toBe(false)
    expect(esBusquedaPorLector('77900010000111')).toBe(false)
    expect(esBusquedaPorLector('joy')).toBe(false)
    expect(esBusquedaPorLector('MJC-0142')).toBe(false)
  })

  it('buscarProductosMostrador llama a la RPC con la tienda y el texto recortado y convierte el precio', async () => {
    mocks.rpc.mockResolvedValueOnce({
      data: [{ producto_id: 'p-1', nombre: 'Joystick', sku: 'J', codigo_web: 'MJC-0142', codigo_barras: '7790001000011', precio_con_iva: '1210.00', disponible: 12, estado_stock: 'disponible' }],
      error: null,
    })
    const lista = await buscarProductosMostrador('e-1', '  joy  ')
    expect(mocks.rpc).toHaveBeenCalledWith('buscar_productos_mostrador', { p_empresa_id: 'e-1', p_q: 'joy', p_limite: 8 })
    expect(lista[0].precio_con_iva).toBe(1210)
    mocks.rpc.mockResolvedValueOnce({ data: [{ producto_id: 'p-2', precio_con_iva: null }], error: null })
    expect((await buscarProductosMostrador('e-1', 'xx'))[0].precio_con_iva).toBeNull()
    mocks.rpc.mockResolvedValueOnce({ data: null, error: { code: '42501', message: 'no' } })
    await expect(buscarProductosMostrador('e-1', 'joy')).rejects.toEqual({ code: '42501', message: 'no' })
  })

  it('el mensaje de sin coincidencias cita lo escrito', () => {
    expect(mensajeSinCoincidencias('xyz')).toBe('No encontramos productos para «xyz»')
  })

  it('marcaDeStock: «N disponibles», «Stock bajo · N», «Sin stock» y «A pedido» (CA-VTA-41-1)', () => {
    expect(marcaDeStock('disponible', 12)).toEqual({ texto: '12 disponibles', color: 'success' })
    expect(marcaDeStock('stock_bajo', 2)).toEqual({ texto: 'Stock bajo · 2', color: 'warning' })
    expect(marcaDeStock('sin_stock', 0)).toEqual({ texto: 'Sin stock', color: 'error' })
    expect(marcaDeStock('a_pedido', 0)).toEqual({ texto: 'A pedido', color: 'default' })
    expect(marcaDeStock('disponible', 4, 5)).toEqual({ texto: 'Hay 4', color: 'error' })
    expect(marcaDeStock('disponible', 4, 4)).toEqual({ texto: '4 disponibles', color: 'success' })
    expect(marcaDeStock('stock_bajo', 2, 3)).toEqual({ texto: 'Hay 2', color: 'error' })
    expect(marcaDeStock('a_pedido', 0, 9)).toEqual({ texto: 'A pedido', color: 'default' })
  })

  it('lineaSinStockSuficiente frena solo sin stock o cantidad mayor al disponible, nunca «a pedido»', () => {
    expect(lineaSinStockSuficiente('sin_stock', 0, 1)).toBe(true)
    expect(lineaSinStockSuficiente('disponible', 4, 5)).toBe(true)
    expect(lineaSinStockSuficiente('disponible', 4, 4)).toBe(false)
    expect(lineaSinStockSuficiente('stock_bajo', 2, 2)).toBe(false)
    expect(lineaSinStockSuficiente('a_pedido', 0, 3)).toBe(false)
  })

  it('stockDeVentaMostrador pide el stock por comprobante y propaga el error', async () => {
    mocks.rpc.mockResolvedValueOnce({ data: [{ linea_id: 'l', producto_id: 'p', deposito_id: 'd', disponible: 3, estado_stock: 'disponible' }], error: null })
    expect(await stockDeVentaMostrador('c-1')).toHaveLength(1)
    expect(mocks.rpc).toHaveBeenLastCalledWith('stock_de_venta_mostrador', { p_comprobante_id: 'c-1' })
    mocks.rpc.mockResolvedValueOnce({ data: null, error: { code: '42501' } })
    await expect(stockDeVentaMostrador('c-1')).rejects.toEqual({ code: '42501' })
  })

  it('mensajeDeEscaneo traduce el límite de 200 líneas', () => {
    expect(mensajeDeEscaneo({ code: '22023', hint: 'lineas', message: 'x' })).toBe(MENSAJE_LIMITE_LINEAS)
  })

  it('parsearCantidadMostrador acepta enteros de 1 a 9.999.999 y rechaza el resto', () => {
    expect(parsearCantidadMostrador('7')).toBe(7)
    expect(parsearCantidadMostrador(' 12 ')).toBe(12)
    expect(parsearCantidadMostrador('9999999')).toBe(9_999_999)
    for (const malo of ['', '0', '-1', '1,5', '1.5', 'abc', '10000000', '00000000']) expect(parsearCantidadMostrador(malo)).toBeNull()
  })

  it('precioConIva redondea el neto y su IVA como el guardado de líneas', () => {
    expect(precioConIva(1000, 21)).toBe(1210)
    expect(precioConIva(500, 21)).toBe(605)
    expect(precioConIva(100, 0)).toBe(100)
    expect(precioConIva(33.33, 10.5)).toBe(36.83)
    expect(precioConIva(1.005, 0)).toBe(1.01)
    expect(precioConIva(1234.565, 0)).toBe(1234.57)
  })

  it('cambiarCantidadLinea guarda la línea con la nueva cantidad, con la versión, y relee', async () => {
    const actual = venta([{ producto_id: 'p-1', cantidad: 1 }, { producto_id: 'p-2', cantidad: 3 }])
    mocks.obtener.mockResolvedValue(venta())
    await cambiarCantidadLinea(actual, { producto_id: 'p-2', deposito_id: DEPOSITO }, 5)
    expect(mocks.guardar).toHaveBeenCalledWith('c-1', [
      { producto_id: 'p-1', cantidad: 1, deposito_id: DEPOSITO, precio_manual: null },
      { producto_id: 'p-2', cantidad: 5, deposito_id: DEPOSITO, precio_manual: null },
    ], 't-1')
    expect(mocks.obtener).toHaveBeenCalledWith('c-1')
  })

  it('quitarLinea saca solo esa línea y quitar la última guarda la lista vacía', async () => {
    mocks.obtener.mockResolvedValue(venta())
    await quitarLinea(venta([{ producto_id: 'p-1', cantidad: 1 }, { producto_id: 'p-2', cantidad: 3 }]), { producto_id: 'p-1', deposito_id: DEPOSITO })
    expect(mocks.guardar).toHaveBeenLastCalledWith('c-1', [{ producto_id: 'p-2', cantidad: 3, deposito_id: DEPOSITO, precio_manual: null }], 't-1')
    await quitarLinea(venta([{ producto_id: 'p-1', cantidad: 1 }]), { producto_id: 'p-1', deposito_id: DEPOSITO })
    expect(mocks.guardar).toHaveBeenLastCalledWith('c-1', [], 't-1')
  })

  it('cambiar o quitar una línea que ya no está solo relee la venta', async () => {
    mocks.obtener.mockResolvedValue(venta())
    await cambiarCantidadLinea(venta([{ producto_id: 'p-1', cantidad: 1 }]), { producto_id: 'otro', deposito_id: DEPOSITO }, 2)
    await quitarLinea(venta([{ producto_id: 'p-1', cantidad: 1 }]), { producto_id: 'otro', deposito_id: DEPOSITO })
    expect(mocks.guardar).not.toHaveBeenCalled()
    expect(mocks.obtener).toHaveBeenCalledTimes(2)
  })

  it('buscarProductoPorCodigoBarras devuelve la fila o null si no existe', async () => {
    mocks.rpc.mockResolvedValueOnce({ data: [{ producto_id: 'p-1', nombre: 'Joystick', sku: 'J', codigo_barras: '7790001000011' }], error: null })
    expect((await buscarProductoPorCodigoBarras('7790001000011'))?.producto_id).toBe('p-1')
    expect(mocks.rpc).toHaveBeenCalledWith('buscar_producto_por_codigo_barras', { p_codigo_barras: '7790001000011' })
    mocks.rpc.mockResolvedValueOnce({ data: [], error: null })
    expect(await buscarProductoPorCodigoBarras('7790000000000')).toBeNull()
  })

  it('el primer producto crea la factura de mostrador a Consumidor final y agrega la línea', async () => {
    mocks.crear.mockResolvedValue({ id: 'c-1', tipo: 'factura', numero: '1' })
    mocks.obtener.mockResolvedValue(venta())
    await agregarProductoAVenta(null, 'e-1', 'cf-1', 'p-1')
    expect(mocks.crear).toHaveBeenCalledWith(expect.objectContaining({ tipo: 'factura', empresa_id: 'e-1', canal: 'mostrador', cliente: expect.objectContaining({ id: 'cf-1' }) }))
    expect(mocks.guardar).toHaveBeenCalledWith('c-1', [{ producto_id: 'p-1', cantidad: 1, deposito_id: null, precio_manual: null }], 't-1')
  })

  it('escanear un producto que ya está incrementa la cantidad sin crear otro comprobante', async () => {
    mocks.obtener.mockResolvedValue(venta())
    await agregarProductoAVenta(venta([{ producto_id: 'p-1', cantidad: 1 }]), 'e-1', 'cf-1', 'p-1')
    expect(mocks.crear).not.toHaveBeenCalled()
    // Una sola línea con cantidad 2: la línea guardada trae el depósito real y el escaneo lo reutiliza.
    expect(mocks.guardar).toHaveBeenCalledWith('c-1', [{ producto_id: 'p-1', cantidad: 2, deposito_id: DEPOSITO, precio_manual: null }], 't-1')
  })

  it('un producto nuevo en una venta que ya tiene líneas usa el depósito de la venta', async () => {
    mocks.obtener.mockResolvedValue(venta())
    await agregarProductoAVenta(venta([{ producto_id: 'p-1', cantidad: 1 }]), 'e-1', 'cf-1', 'p-2')
    expect(mocks.guardar).toHaveBeenCalledWith('c-1', [
      { producto_id: 'p-1', cantidad: 1, deposito_id: DEPOSITO, precio_manual: null },
      { producto_id: 'p-2', cantidad: 1, deposito_id: DEPOSITO, precio_manual: null },
    ], 't-1')
  })

  it('traduce los errores del escaneo', () => {
    expect(mensajeDeEscaneo({ code: '22023', hint: 'codigo_barras' })).toBe(MENSAJE_CODIGO_INVALIDO)
    expect(mensajeDeEscaneo({ code: '42501' })).toMatch(/No tenés permiso/)
  })

  it('reconoce el rechazo «precios_cambiaron» del cobro', () => {
    expect(esPreciosCambiaron({ code: '40001', hint: 'precios_cambiaron' })).toBe(true)
    expect(esPreciosCambiaron({ code: '40001' })).toBe(false)
  })

  it('repreciarVenta re-guarda las mismas cantidades y precios manuales y relee la venta', async () => {
    const original = {
      id: 'c-1', updated_at: 't-1',
      lineas: [
        { producto_id: 'p-1', cantidad: 2, deposito_id: DEPOSITO, precio_manual: false, precio_unitario: 900, precio_referencia: 1000, sin_stock: false },
        { producto_id: 'p-2', cantidad: 1, deposito_id: DEPOSITO, precio_manual: true, precio_unitario: 50, sin_stock: false },
      ],
    } as unknown as Comprobante
    mocks.obtener.mockResolvedValue({ id: 'c-1', updated_at: 't-2', lineas: [] })
    const recargada = await repreciarVenta(original)
    expect(mocks.guardar).toHaveBeenCalledWith('c-1', [
      { producto_id: 'p-1', cantidad: 2, deposito_id: DEPOSITO, precio_manual: null },
      { producto_id: 'p-2', cantidad: 1, deposito_id: DEPOSITO, precio_manual: 50 },
    ], 't-1')
    expect(recargada.updated_at).toBe('t-2')
  })
})

describe('huboCambioDePrecios (FR-017)', () => {
  const l = (producto_id: string, precio_unitario: number, precio_referencia: number | null = null, cantidad = 1) =>
    ({ producto_id, deposito_id: DEPOSITO, precio_unitario, precio_referencia, precio_manual: false, cantidad, sin_stock: false })
  const v = (...lineas: ReturnType<typeof l>[]) => ({ id: 'c-1', updated_at: 't', lineas }) as unknown as Comprobante

  it('sin venta previa no hay cambio', () => {
    expect(huboCambioDePrecios(null, v(l('p-1', 900, 1000)), 'p-1')).toBe(false)
  })

  it('detecta que una línea ya cargada cambió de precio (promoción vencida o iniciada)', () => {
    expect(huboCambioDePrecios(v(l('p-1', 900, 1000)), v(l('p-1', 1000), l('p-2', 5)), 'p-2')).toBe(true)
    expect(huboCambioDePrecios(v(l('p-1', 1000)), v(l('p-1', 900, 1000), l('p-2', 5)), 'p-2')).toBe(true)
  })

  it('no avisa si los precios de las líneas previas no cambiaron', () => {
    expect(huboCambioDePrecios(v(l('p-1', 900, 1000)), v(l('p-1', 900, 1000), l('p-2', 5)), 'p-2')).toBe(false)
  })

  it('la promoción vence o empieza en la línea que se vuelve a escanear: avisa', () => {
    expect(huboCambioDePrecios(v(l('p-1', 900, 1000, 1)), v(l('p-1', 1000, null, 2)), 'p-1')).toBe(true)
    expect(huboCambioDePrecios(v(l('p-1', 1000, null, 1)), v(l('p-1', 900, 1000, 2)), 'p-1')).toBe(true)
  })

  it('el monto de la promoción cambia en OTRA línea (900 → 850): avisa', () => {
    expect(huboCambioDePrecios(v(l('p-1', 900, 1000)), v(l('p-1', 850, 1000), l('p-2', 5)), 'p-2')).toBe(true)
  })

  it('el monto de la promoción cambia en la línea escaneada (ambas en promoción, 900 → 850): avisa', () => {
    expect(huboCambioDePrecios(v(l('p-1', 900, 1000, 1)), v(l('p-1', 850, 1000, 2)), 'p-1')).toBe(true)
  })

  it('con la misma promoción en la línea escaneada (solo sube la cantidad) no avisa', () => {
    expect(huboCambioDePrecios(v(l('p-1', 900, 1000, 1)), v(l('p-1', 900, 1000, 2)), 'p-1')).toBe(false)
  })

  it('un cambio de escala por cantidad sin promoción en la línea escaneada NO avisa', () => {
    expect(huboCambioDePrecios(v(l('p-1', 1000, null, 4)), v(l('p-1', 900, null, 5)), 'p-1')).toBe(false)
  })

  it('un producto nuevo con promoción no avisa (no estaba en la venta)', () => {
    expect(huboCambioDePrecios(v(l('p-1', 500)), v(l('p-1', 500), l('p-2', 900, 1000)), 'p-2')).toBe(false)
  })

  it('una línea con precio manual que no cambia no avisa', () => {
    const manual = { ...l('p-1', 50), precio_manual: true }
    expect(huboCambioDePrecios(v(manual), v(manual, l('p-2', 5)), 'p-2')).toBe(false)
  })
})
