import type { SupabaseClient } from '@supabase/supabase-js'
import { type Moneda, parsearImporte } from './productos'
import { aPesos } from './precios'
import { UNIDADES_MAXIMAS, parsearNumero } from './conceptosEscala'

// Escalas por cantidad de un producto (F-PRE-27). La autoridad es la base (`listar_escalas_producto`, `guardar_escalas_producto`, el
// motor `private.precio_linea_venta`): acá se arma el formulario, se avisa antes de llamar y se calcula el precio c/u de vista previa.

export const ESCALAS_MAXIMAS = 50
export const MENSAJE_SIN_PERMISO_ESCALAS = 'Tu rol no puede cambiar las escalas de los productos.'
export const MENSAJE_ERROR_ESCALAS = 'No pudimos guardar las escalas. Probá de nuevo.'
export const MENSAJE_CONFLICTO_ESCALAS = 'Las escalas cambiaron mientras las editabas: recargamos las vigentes para que las revises.'
export const MENSAJE_ELEGIR_CONCEPTO = 'Elegí el concepto en todas las escalas'
export const MENSAJE_UNIDADES_ESCALAS = 'Las unidades tienen que ser 2 o más y no repetirse'

// Fila tal como la devuelve `listar_escalas_producto`.
type FilaRpc = {
  concepto_id: string
  concepto: string
  unidades_general: number
  descuento_general: number | string
  unidades_propias: number | null
  descuento_propio: number | string | null
}
type RespuestaRpc = { version: string; escalas: FilaRpc[] }

export type EscalaProducto = {
  conceptoId: string
  concepto: string
  unidadesGeneral: number
  descuentoGeneral: number
  // Texto escrito; '' = usa el general.
  unidades: string
  descuento: string
}
export type EscalasCargadas = { version: string; escalas: EscalaProducto[] }

const aTexto = (valor: number | string | null) => (valor === null ? '' : String(Number(valor)).replace('.', ','))

export function aEscalasCargadas(respuesta: RespuestaRpc): EscalasCargadas {
  return {
    version: respuesta.version,
    escalas: (respuesta.escalas ?? []).map((fila) => ({
      conceptoId: fila.concepto_id,
      concepto: fila.concepto,
      unidadesGeneral: fila.unidades_general,
      descuentoGeneral: Number(fila.descuento_general),
      unidades: aTexto(fila.unidades_propias),
      descuento: aTexto(fila.descuento_propio),
    })),
  }
}

export async function listarEscalasProducto(cliente: Pick<SupabaseClient, 'rpc'>, productoId: string): Promise<EscalasCargadas> {
  const { data, error } = await cliente.rpc('listar_escalas_producto', { p_producto: productoId })
  if (error) throw error
  return aEscalasCargadas(data as RespuestaRpc)
}

const aNumeroOpcional = (texto: string) => (texto.trim() === '' ? null : parsearNumero(texto))
// Al servidor viaja el texto normalizado (punto decimal): un número JS muy chico se serializa con exponente (5e-7) y la base lo rechaza.
const aTextoOpcional = (texto: string) => (texto.trim() === '' ? null : texto.trim().replace(',', '.'))

export async function guardarEscalasProducto(
  cliente: Pick<SupabaseClient, 'rpc'>,
  productoId: string,
  version: string,
  escalas: readonly EscalaProducto[],
): Promise<string> {
  const { data, error } = await cliente.rpc('guardar_escalas_producto', {
    p_producto: productoId,
    p_version: version,
    p_escalas: escalas.map((e) => ({ concepto_id: e.conceptoId, unidades: aTextoOpcional(e.unidades), descuento_pct: aTextoOpcional(e.descuento) })),
  })
  if (error) throw error
  return data as string
}

export const unidadesEfectivas = (e: EscalaProducto): number => aNumeroOpcional(e.unidades) ?? e.unidadesGeneral
export const descuentoEfectivo = (e: EscalaProducto): number => aNumeroOpcional(e.descuento) ?? e.descuentoGeneral

export const hayCambiosEscalasProducto = (a: readonly EscalaProducto[], b: readonly EscalaProducto[]) =>
  a.length !== b.length || a.some((fila, i) => fila.conceptoId !== b[i]?.conceptoId || fila.unidades.trim() !== b[i].unidades.trim() || fila.descuento.trim() !== b[i].descuento.trim())

export type ErroresEscalaProducto = { unidades?: string; descuento?: string }

// Mismas reglas que la base (D3, D4): unidades enteras de 2 a 100000, % de 0 a menos de 100 con hasta 9 decimales, sin unidades efectivas
// repetidas. Vacío es válido (usa el general). Devuelve un mapa de errores por concepto y si hay alguno.
export function validarEscalasProducto(escalas: readonly EscalaProducto[]): { porConcepto: Record<string, ErroresEscalaProducto>; hayErrores: boolean } {
  const porConcepto: Record<string, ErroresEscalaProducto> = {}
  const vistas = new Map<number, number>()
  for (const fila of escalas) {
    const errores: ErroresEscalaProducto = {}
    if (fila.unidades.trim() !== '') {
      // Solo dígitos: el servidor exige ^[0-9]{1,9}$ y «5,0» o «5.00» no es un entero para él.
      const u = /^\d{1,9}$/.test(fila.unidades.trim()) ? Number(fila.unidades.trim()) : null
      if (u === null || u < 2 || u > UNIDADES_MAXIMAS) errores.unidades = MENSAJE_UNIDADES_ESCALAS
    }
    if (fila.descuento.trim() !== '') {
      const p = parsearNumero(fila.descuento)
      if (p === null || p >= 100 || (fila.descuento.trim().replace(',', '.').split('.')[1]?.length ?? 0) > 9) errores.descuento = 'El descuento tiene que ser de 0 a menos de 100 %.'
    }
    if (!errores.unidades) vistas.set(unidadesEfectivas(fila), (vistas.get(unidadesEfectivas(fila)) ?? 0) + 1)
    porConcepto[fila.conceptoId] = errores
  }
  for (const fila of escalas) {
    if (!porConcepto[fila.conceptoId].unidades && (vistas.get(unidadesEfectivas(fila)) ?? 0) > 1) porConcepto[fila.conceptoId].unidades = MENSAJE_UNIDADES_ESCALAS
  }
  return { porConcepto, hayErrores: Object.values(porConcepto).some((e) => e.unidades || e.descuento) }
}

// Precio por unidad sin IVA de la fila, sobre el PRECIO DE LISTA (sin regla de empresa): vista previa de la ficha. La venta aplica la regla de
// cada tienda, así que este valor no es el que cobra una tienda con ajuste. null si falta el precio de lista o es inválido.
export function precioPorUnidad(precioLista: string, descuentoPct: number): number | null {
  const lista = parsearImporte(precioLista)
  if (lista === null || lista <= 0) return null
  return Math.round(lista * (1 - descuentoPct / 100) * 100) / 100
}

// Solo para quien ya ve costos: el precio c/u en pesos queda por debajo del costo (D13). null si falta algún dato.
export function quedaDebajoDelCosto(
  entrada: { moneda: Moneda; precioLista: string; costo: string },
  descuentoPct: number,
  cotizacion: number | null,
): boolean | null {
  const precio = precioPorUnidad(entrada.precioLista, descuentoPct)
  const costo = parsearImporte(entrada.costo)
  if (precio === null || costo === null) return null
  const precioArs = aPesos(precio, entrada.moneda, cotizacion)
  const costoArs = aPesos(costo, entrada.moneda, cotizacion)
  return precioArs === null || costoArs === null ? null : precioArs < costoArs
}

export function mensajeErrorEscalasProducto(error: unknown): string {
  const e = error as { code?: string; message?: string; hint?: string } | null | undefined
  if (e?.code === '42501') return MENSAJE_SIN_PERMISO_ESCALAS
  if (e?.code === '40001') return MENSAJE_CONFLICTO_ESCALAS
  const mensaje = e?.message?.trim()
  return mensaje && (e?.code === '22023' || e?.code === '23505' || e?.code === 'PT404') ? mensaje : MENSAJE_ERROR_ESCALAS
}
