import { supabaseClient } from './supabase'
import { MENSAJE_CERRADO, mensajeDeErrorComprobante, type Comprobante } from './ventas'
import { esCodigoDeConflicto, esCodigoDeEstado } from './mensajeErrorBase'
import {
  MENSAJE_DESCUENTO_CAMBIO_CONFIRMAR,
  MENSAJE_DESCUENTO_CAMBIO_COBRO,
  MENSAJE_LISTA_CAMBIO_CONFIRMAR,
  MENSAJE_LISTA_CAMBIO_COBRO,
  MENSAJE_PRECIOS_CAMBIARON_CONFIRMAR,
  MENSAJE_PRECIOS_CAMBIARON_COBRO,
  hayFaltante,
  type LineaComprobante,
} from './ventasLineas'

// Confirmación de la factura (F-VTA-07, MSF-317). La autoridad es la base: `confirmar_comprobante` descuenta el
// stock de cada línea en SU depósito, reserva las líneas «A pedido» y lo hace todo o nada (FR-030…FR-035). Acá
// solo se decide si se ofrece la acción y se traducen sus errores. Contrato en docs/ventas-comprobantes.md.

export const ETIQUETA_CONFIRMAR_FACTURA = 'Confirmar factura'
export const TITULO_CONFIRMAR_FACTURA = 'Confirmar factura'
export const MENSAJE_ERROR_CONFIRMAR = 'No pudimos confirmar la factura. No se descontó nada: probá de nuevo.'

// La acción se ofrece solo en una factura en borrador, editable por esta persona y con al menos una línea.
// Un presupuesto nunca se confirma (FR-030).
export function puedeConfirmarFactura(comprobante: Pick<Comprobante, 'tipo' | 'estado' | 'editable' | 'puede_editar' | 'lineas'>): boolean {
  return (
    comprobante.tipo === 'factura' &&
    comprobante.estado === 'borrador' &&
    comprobante.editable &&
    comprobante.puede_editar &&
    comprobante.lineas.length > 0
  )
}

// Líneas que hoy piden más que el disponible de su depósito: la confirmación fallaría (FR-034).
export const lineasConFaltante = (lineas: readonly LineaComprobante[]): LineaComprobante[] => lineas.filter(hayFaltante)

export const cantidadADejarReservada = (lineas: readonly LineaComprobante[]): number => lineas.filter((linea) => linea.a_pedido).length

type ErrorDeBase = { code?: string; message?: string; hint?: string; details?: string } | null

// El «sin stock suficiente» de la base es P0001 con hint 'stock': su mensaje ya nombra producto y depósito.
// P0001 solo es el errcode por defecto de cualquier `raise exception`, así que no alcanza para distinguirlo.
export const esFaltanteDeStock = (error: unknown): boolean => {
  const e = error as ErrorDeBase
  return e?.code === 'P0001' && e?.hint === 'stock'
}

// F-3 (FR-009): la base rechaza el cobro con `PT412` (antes 40001) y hint 'precios_cambiaron' si una promoción venció, empezó o cambió
// de precio desde el último guardado de las líneas. Ese código también es el conflicto de edición (bloqueo optimista): lo
// que los distingue es el hint, así que se reconoce ANTES del mapeo genérico, que lo trataría como conflicto. Se aceptan los dos
// códigos mientras migración y despliegue no son simultáneos.
export const esPreciosCambiaron = (error: unknown): boolean => {
  const e = error as ErrorDeBase
  return esCodigoDeConflicto(e?.code) && e?.hint === 'precios_cambiaron'
}

// F-CLI-21: la misma señal (`PT412`/40001 + hint `precios_cambiaron`) trae `details = 'lista_precios'` si lo que cambió es la lista de precios del
// cliente (porcentaje, reasignación o bandera) en vez de una promoción. El contrato público no cambia: solo se agrega el detalle.
export const esCambioDeLista = (error: unknown): boolean => esPreciosCambiaron(error) && (error as ErrorDeBase)?.details === 'lista_precios'

// F-PRE-23: `details = 'descuento_total'` (cambió el tramo) o `'descuento_maximo'` (bajó el máximo del producto).
export const esCambioDeDescuentoTotal = (error: unknown): boolean => {
  const detalle = (error as ErrorDeBase)?.details
  return esPreciosCambiaron(error) && (detalle === 'descuento_total' || detalle === 'descuento_maximo')
}

// Aviso del diálogo «Confirmar factura» para un rechazo `precios_cambiaron`, según lo que cambió.
export const mensajeDePreciosCambiaronConfirmar = (error: unknown): string =>
  esCambioDeLista(error)
    ? MENSAJE_LISTA_CAMBIO_CONFIRMAR
    : esCambioDeDescuentoTotal(error)
      ? MENSAJE_DESCUENTO_CAMBIO_CONFIRMAR
      : MENSAJE_PRECIOS_CAMBIARON_CONFIRMAR

// Aviso del cobro del mostrador para un rechazo `precios_cambiaron`, según lo que cambió.
export const mensajeDePreciosCambiaronCobro = (error: unknown): string =>
  esCambioDeLista(error)
    ? MENSAJE_LISTA_CAMBIO_COBRO
    : esCambioDeDescuentoTotal(error)
      ? MENSAJE_DESCUENTO_CAMBIO_COBRO
      : MENSAJE_PRECIOS_CAMBIARON_COBRO

export function mensajeDeConfirmacion(error: unknown): string {
  const e = error as ErrorDeBase
  if (esPreciosCambiaron(error)) return mensajeDePreciosCambiaronCobro(error)
  if (esFaltanteDeStock(error) && e?.message) {
    console.error('Confirmación rechazada por falta de stock.', error)
    return `${e.message}. No se descontó nada: elegí otro depósito o bajá la cantidad.`
  }
  if (esCodigoDeEstado(e?.code)) return MENSAJE_CERRADO
  return mensajeDeErrorComprobante(error, MENSAJE_ERROR_CONFIRMAR)
}

// Confirma la factura. Reintentar sobre una ya confirmada es seguro (idempotente): no duplica movimientos.
export async function confirmarComprobante(comprobanteId: string): Promise<void> {
  const { error } = await supabaseClient.rpc('confirmar_comprobante', { p_id: comprobanteId })
  if (error) throw error
}
