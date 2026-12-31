import { describe, expect, it } from 'vitest'
import {
  type ProveedorDolar,
  type TipoDolar,
  aProveedorDolar,
  aTipoDolar,
  exigeConfirmacion,
  mensajeDeErrorDolar,
  motivoBloqueoTipo,
  parsearValorTipo,
  textoCotizacionProveedor,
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
