import { describe, expect, it, vi } from 'vitest'

vi.mock('./supabase', () => ({ supabaseClient: { rpc: vi.fn() } }))

import {
  esCambioDeDescuentoTotal,
  esCambioDeLista,
  esFaltanteDeStock,
  esPreciosCambiaron,
  mensajeDeConfirmacion,
  mensajeDePreciosCambiaronCobro,
  mensajeDePreciosCambiaronConfirmar,
  MENSAJE_ERROR_CONFIRMAR,
} from './ventasConfirmacion'
import {
  MENSAJE_DESCUENTO_CAMBIO_COBRO,
  MENSAJE_DESCUENTO_CAMBIO_CONFIRMAR,
  MENSAJE_LISTA_CAMBIO_CONFIRMAR,
  MENSAJE_LISTA_CAMBIO_COBRO,
  MENSAJE_PRECIOS_CAMBIARON_CONFIRMAR,
  MENSAJE_PRECIOS_CAMBIARON_COBRO,
} from './ventasLineas'

describe('esFaltanteDeStock', () => {
  it('reconoce P0001 con hint stock', () => {
    expect(esFaltanteDeStock({ code: 'P0001', hint: 'stock', message: 'No hay stock suficiente de X' })).toBe(true)
  })

  it('no toma por faltante un P0001 genérico de otra función', () => {
    const error = { code: 'P0001', message: 'error interno de registrar_actividad' }
    expect(esFaltanteDeStock(error)).toBe(false)
    expect(mensajeDeConfirmacion(error)).not.toContain('error interno')
    expect(mensajeDeConfirmacion(error)).toContain(MENSAJE_ERROR_CONFIRMAR.slice(0, 20))
  })
})

describe('precios_cambiaron (F-2, FR-018; el error lo emite el servidor en F-3)', () => {
  const error = { code: '40001', hint: 'precios_cambiaron', message: 'Los precios cambiaron' }

  it.each(['40001', 'PT412'])('reconoce %s con hint precios_cambiaron y lo traduce al aviso, antes del mapeo genérico', (code) => {
    const e = { ...error, code }
    expect(esPreciosCambiaron(e)).toBe(true)
    expect(mensajeDeConfirmacion(e)).toBe(MENSAJE_PRECIOS_CAMBIARON_COBRO)
  })

  it('el cambio de lista se distingue también con el código nuevo', () => {
    expect(esCambioDeLista({ code: 'PT412', hint: 'precios_cambiaron', details: 'lista_precios' })).toBe(true)
    expect(esCambioDeLista({ code: 'PT412', details: 'lista_precios' })).toBe(false)
  })

  it('distingue el cambio de la lista de precios (details = lista_precios) del de una promoción', () => {
    const porLista = { ...error, details: 'lista_precios' }
    expect(esPreciosCambiaron(porLista)).toBe(true)
    expect(esCambioDeLista(porLista)).toBe(true)
    expect(mensajeDeConfirmacion(porLista)).toBe(MENSAJE_LISTA_CAMBIO_COBRO)
    expect(esCambioDeLista(error)).toBe(false)
    expect(esCambioDeLista({ code: '40001', details: 'lista_precios' })).toBe(false)
  })

  it('un 40001 sin ese hint (conflicto de edición) o el hint con otro código NO es precios_cambiaron', () => {
    expect(esPreciosCambiaron({ code: '40001', message: 'otro usuario' })).toBe(false)
    expect(esPreciosCambiaron({ code: 'PT412', message: 'otro usuario' })).toBe(false)
    expect(esPreciosCambiaron({ code: 'P0001', hint: 'precios_cambiaron' })).toBe(false)
    expect(esPreciosCambiaron(null)).toBe(false)
    expect(mensajeDeConfirmacion({ code: '40001', message: 'otro usuario' })).not.toBe(MENSAJE_PRECIOS_CAMBIARON_COBRO)
  })
})

describe('precios_cambiaron por el descuento por total de la compra (F-PRE-23, D12)', () => {
  const base = { code: 'PT412', hint: 'precios_cambiaron' }

  it.each(['descuento_total', 'descuento_maximo'])('reconoce el detalle %s y lo traduce al aviso del descuento', (details) => {
    const error = { ...base, details }
    expect(esPreciosCambiaron(error)).toBe(true)
    expect(esCambioDeDescuentoTotal(error)).toBe(true)
    expect(esCambioDeLista(error)).toBe(false)
    expect(mensajeDeConfirmacion(error)).toBe(MENSAJE_DESCUENTO_CAMBIO_COBRO)
    expect(mensajeDePreciosCambiaronConfirmar(error)).toBe(MENSAJE_DESCUENTO_CAMBIO_CONFIRMAR)
    expect(mensajeDePreciosCambiaronCobro(error)).toBe(MENSAJE_DESCUENTO_CAMBIO_COBRO)
  })

  it('no confunde el detalle con otros cambios de precio ni con un error sin hint', () => {
    expect(esCambioDeDescuentoTotal({ ...base, details: 'lista_precios' })).toBe(false)
    expect(esCambioDeDescuentoTotal(base)).toBe(false)
    expect(esCambioDeDescuentoTotal({ code: 'PT412', details: 'descuento_total' })).toBe(false)
    expect(mensajeDePreciosCambiaronConfirmar(base)).toBe(MENSAJE_PRECIOS_CAMBIARON_CONFIRMAR)
    expect(mensajeDePreciosCambiaronConfirmar({ ...base, details: 'lista_precios' })).toBe(MENSAJE_LISTA_CAMBIO_CONFIRMAR)
  })
})
