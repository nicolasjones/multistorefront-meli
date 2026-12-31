import { describe, expect, it, vi } from 'vitest'
import {
  type ProveedorDolar,
  type TipoDolar,
  aProveedorDolar,
  aTipoDolar,
  calcularCambiosTipos,
  exigeConfirmacion,
  formatearPesosPrevia,
  formatearUsdPrevia,
  guardarCotizacionesTiposRpc,
  mensajeDeErrorDolar,
  motivoBloqueoTipo,
  parsearValorTipo,
  previsualizarCotizacionesTiposRpc,
  previsualizarDolarProveedorRpc,
  textoCambiosPendientes,
  textoCotizacionProveedor,
  textoValorEditable,
  textoVariacionInusual,
  textoUsaDolar,
  validarTipoDolar,
} from './cotizacionProveedor'

const tipo = (extra: Partial<TipoDolar> = {}): TipoDolar => ({ id: 't1', nombre: 'Blue', valor: 1510, activo: true, proveedoresUsan: 0, tieneHistorial: false, ...extra })
const proveedor = (extra: Partial<ProveedorDolar> = {}): ProveedorDolar => ({
  proveedorId: 'p1', nombre: 'Importadora Demo SA', monedaCosto: 'USD', dolarModo: 'tipo', tipoDolarId: 't1', tipoDolarNombre: 'Blue', valor: 1510, productos: 38, ...extra,
})

describe('validarTipoDolar', () => {
  it.each([
    ['', '1510', 'Escribí un nombre'],
    ['  ', '1510', 'Escribí un nombre'],
    ['General', '1510', '«General» y «Propio»'],
    ['propio', '1510', '«General» y «Propio»'],
    ['BLUE', '1510', 'Ya hay un tipo'],
    ['Nuevo', '', 'Ingresá una cotización'],
    ['Nuevo', '0', 'Ingresá una cotización'],
    ['Nuevo', '-5', 'Ingresá una cotización'],
    ['Nuevo', '1.000.001', 'Ingresá una cotización'],
    ['Nuevo', 'abc', 'Ingresá una cotización'],
  ])('rechaza «%s» con «%s»', (nombre, valor, mensaje) => {
    const resultado = validarTipoDolar(nombre, valor, [tipo()])
    expect(resultado.ok).toBe(false)
    if (!resultado.ok) expect(resultado.mensaje).toContain(mensaje)
  })

  it('acepta un nombre y un valor válidos, con coma decimal y en los bordes', () => {
    expect(validarTipoDolar(' Dólar Coldplay ', '1.495,5', [tipo()])).toEqual({ ok: true, nombre: 'Dólar Coldplay', valor: 1495.5 })
    expect(parsearValorTipo('1')).toBe(1)
    expect(parsearValorTipo('1.000.000')).toBe(1_000_000)
  })
})

describe('motivoBloqueoTipo', () => {
  it('con proveedores no deja desactivar ni eliminar y da el aviso de la maqueta', () => {
    expect(motivoBloqueoTipo(tipo({ proveedoresUsan: 2 }), 'desactivar')).toBe('No se puede desactivar «Blue»: 2 proveedor(es) lo usan. Primero cambiales el dólar.')
    expect(motivoBloqueoTipo(tipo({ proveedoresUsan: 2 }), 'eliminar')).toBe('No se puede eliminar «Blue»: 2 proveedor(es) lo usan.')
  })
  it('con historial se puede desactivar pero no eliminar', () => {
    expect(motivoBloqueoTipo(tipo({ tieneHistorial: true }), 'eliminar')).toBe('«Blue» tiene historial: se puede desactivar, no eliminar.')
    expect(motivoBloqueoTipo(tipo({ tieneHistorial: true }), 'desactivar')).toBeNull()
  })
  it('sin proveedores ni historial no bloquea', () => {
    expect(motivoBloqueoTipo(tipo(), 'eliminar')).toBeNull()
  })
})

describe('textos de la tabla de proveedores', () => {
  it('muestra a quién usa y su cotización', () => {
    expect(textoUsaDolar(proveedor())).toBe('Blue')
    expect(textoUsaDolar(proveedor({ dolarModo: 'propio' }))).toBe('Propio')
    expect(textoUsaDolar(proveedor({ dolarModo: 'general' }))).toBe('General')
    expect(textoCotizacionProveedor(proveedor())).toBe('$ 1.510')
  })
  it('en pesos no aplica ningún dólar', () => {
    const pesos = proveedor({ monedaCosto: 'ARS', dolarModo: null, valor: null })
    expect(textoUsaDolar(pesos)).toBe('No aplica')
    expect(textoCotizacionProveedor(pesos, true)).toBe('—')
  })
  it('el General sin valor varía por empresa solo cuando corresponde', () => {
    const general = proveedor({ dolarModo: 'general', valor: null })
    expect(textoCotizacionProveedor(general, true)).toBe('Varía por empresa')
    expect(textoCotizacionProveedor(general, false)).toBe('—')
  })
})

describe('errores del servidor', () => {
  it('muestra el mensaje en castellano tal cual', () => {
    expect(mensajeDeErrorDolar({ code: '22023', message: 'Ya hay un tipo de dólar con ese nombre.' })).toBe('Ya hay un tipo de dólar con ese nombre.')
  })
  it('sin mensaje o sin permiso usa un texto propio', () => {
    expect(mensajeDeErrorDolar({ code: 'XX000' })).toContain('No pudimos')
    expect(mensajeDeErrorDolar({ code: '42501', message: 'permission denied' })).toContain('tipos de dólar')
    expect(mensajeDeErrorDolar({ code: '42501', message: 'permission denied' }, 'asignar')).toContain('de un proveedor')
    expect(mensajeDeErrorDolar({ code: '08006', message: 'connection failure' })).not.toContain('connection')
  })
  it('22023 con hint de confirmación exige confirmar; sin detalle es un error común', () => {
    expect(exigeConfirmacion({ code: '22023', message: 'x', hint: 'variacion_inusual' })).toBe(true)
    expect(exigeConfirmacion({ code: '22023', message: 'Valor propio inválido' })).toBe(false)
    expect(exigeConfirmacion({ code: '23505', details: 'x' })).toBe(false)
  })
})

describe('mapeo de las RPC', () => {
  it('convierte números en texto a número', () => {
    expect(aTipoDolar({ id: 't', nombre: 'Blue', valor: '1510.5', activo: true, proveedores_usan: '2', tiene_historial: false })).toMatchObject({ valor: 1510.5, proveedoresUsan: 2 })
    expect(aProveedorDolar({
      proveedor_id: 'p', nombre: 'X', moneda_costo: 'ARS', dolar_modo: null, tipo_dolar_id: null, tipo_dolar_nombre: null, valor: null, productos: '54',
    })).toMatchObject({ valor: null, productos: 54, monedaCosto: 'ARS' })
  })
})

describe('calcularCambiosTipos', () => {
  const tipos = [
    tipo({ id: 'a', nombre: 'Blue', valor: 1510 }),
    tipo({ id: 'b', nombre: 'Oficial', valor: 1450 }),
    tipo({ id: 'c', nombre: 'Viejo', valor: 1300, activo: false }),
  ]

  it('solo cuenta los tipos activos con un valor válido y distinto del vigente, con el valor esperado', () => {
    const { cambios, hayInvalido } = calcularCambiosTipos(tipos, { a: '1.600', b: '1450', c: '1400' })
    expect(cambios).toEqual([{ tipoDolarId: 'a', nombre: 'Blue', valor: 1600, valorEsperado: 1510 }])
    expect(hayInvalido).toBe(false)
  })

  it.each(['', '0', '-3', 'abc', '2000000'])('un valor «%s» es inválido y bloquea', (texto) => {
    const { cambios, hayInvalido } = calcularCambiosTipos(tipos, { a: texto })
    expect(hayInvalido).toBe(true)
    expect(cambios).toEqual([])
  })

  it('sin edición no hay cambios ni inválidos', () => {
    expect(calcularCambiosTipos(tipos, {})).toEqual({ cambios: [], hayInvalido: false })
  })

  it('formatea el texto editable con coma y los avisos', () => {
    expect(textoValorEditable(1495.5)).toBe('1495,5')
    expect(textoValorEditable(1510)).toBe('1510')
    expect(textoCambiosPendientes(2)).toBe('2 cambio(s) sin guardar')
    expect(textoVariacionInusual(15)).toBe('Variación inusual: algún tipo cambia más del 15 %. Confirmá para guardar.')
    expect(textoVariacionInusual(12.5)).toContain('12,5 %')
  })
})

describe('RPC de la carga por tipo', () => {
  const cambio = { tipoDolarId: 't1', nombre: 'Blue', valor: 1600, valorEsperado: 1510 }

  it('previsualizar manda los cambios con el valor esperado y convierte la respuesta', async () => {
    const rpc = vi.fn().mockResolvedValue({
      data: {
        confirmacion_pct: '15.000', requiere_confirmacion: true,
        filas: [{ tipo_dolar_id: 't1', nombre: 'Blue', valor_anterior: '1510.0000', valor: 1600, variacion_pct: '5.9603', inusual: false, conflicto: false, activo: true, proveedores: 2, productos: '38' }],
      },
      error: null,
    })
    const vista = await previsualizarCotizacionesTiposRpc({ rpc } as never, [cambio])
    expect(rpc).toHaveBeenCalledWith('previsualizar_cotizaciones_tipos', { p_cambios: [{ tipo_dolar_id: 't1', valor: 1600, valor_esperado: 1510 }] })
    expect(vista).toEqual({
      confirmacionPct: 15, requiereConfirmacion: true,
      filas: [{ tipoDolarId: 't1', nombre: 'Blue', valorAnterior: 1510, valor: 1600, variacionPct: 5.9603, inusual: false, conflicto: false, activo: true, proveedores: 2, productos: 38 }],
    })
  })

  it('guardar manda p_confirmar y propaga el error de la base', async () => {
    const rpc = vi.fn().mockResolvedValue({ data: { guardados: '1', sin_cambios: 0, filas: [] }, error: null })
    expect(await guardarCotizacionesTiposRpc({ rpc } as never, [cambio], true)).toEqual({ guardados: 1, sinCambios: 0 })
    expect(rpc).toHaveBeenCalledWith('guardar_cotizaciones_tipos', { p_cambios: [{ tipo_dolar_id: 't1', valor: 1600, valor_esperado: 1510 }], p_confirmar: true })
    rpc.mockResolvedValue({ data: null, error: { code: '22023', hint: 'conflicto' } })
    await expect(guardarCotizacionesTiposRpc({ rpc } as never, [cambio], false)).rejects.toMatchObject({ hint: 'conflicto' })
  })

  it('la vista previa del proveedor convierte importes y respeta los costos nulos', async () => {
    const rpc = vi.fn().mockResolvedValue({
      data: {
        ver_costos: false, dolar_hoy: '1510.0000', dolar_nuevo: 1450, productos_total: 3,
        filas: [{ producto_id: 'x', producto: 'Joystick', costo_usd: null, costo_hoy: null, costo_nuevo: null, venta_hoy: '30200.00', venta_nueva: 29000 }],
      },
      error: null,
    })
    const vista = await previsualizarDolarProveedorRpc({ rpc } as never, { proveedorId: 'p1', moneda: 'USD', modo: 'propio', tipoDolarId: null, valorPropio: 1450 })
    expect(rpc).toHaveBeenCalledWith('previsualizar_dolar_proveedor', { p_proveedor: 'p1', p_moneda: 'USD', p_modo: 'propio', p_tipo_dolar: null, p_valor_propio: 1450 })
    expect(vista).toEqual({
      verCostos: false, dolarHoy: 1510, dolarNuevo: 1450, productosTotal: 3,
      filas: [{ productoId: 'x', producto: 'Joystick', costoUsd: null, costoHoy: null, costoNuevo: null, ventaHoy: 30200, ventaNueva: 29000 }],
    })
    expect(formatearPesosPrevia(30200)).toBe('$ 30.200')
    expect(formatearPesosPrevia(null)).toBe('—')
    expect(formatearUsdPrevia(10)).toBe('US$ 10')
    expect(formatearUsdPrevia(null)).toBe('—')
  })
})
