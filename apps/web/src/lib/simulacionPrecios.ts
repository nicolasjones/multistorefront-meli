// Simulación y recálculo de precios calculados (MSF-1074, F-PRE-20). La autoridad es la base: `previsualizar_actualizacion_precios` y
// `aplicar_actualizacion_precios` en modo `simulacion` calculan y revalidan todo (el navegador no repite la fórmula del precio).
// Acá: los tipos, las llamadas a las RPC y los mensajes de error.
import type { SupabaseClient } from '@supabase/supabase-js'
import { esCodigoDeConflicto } from './mensajeErrorBase'

export type AlcanceSimulacion = 'todos' | 'proveedor' | 'categoria'

export type ParametrosSimulacion = { alcance: AlcanceSimulacion; alcance_id?: string; cambio_costo_pct: number }

export type FilaSimulacion = {
  producto_id: string
  sku: string | null
  nombre: string | null
  moneda: string | null
  proveedor_id: string | null
  proveedor_nombre: string | null
  modo: 'calculado' | 'mano'
  costo_antes: number | null
  costo_despues: number | null
  lista_antes: number | null
  lista_despues: number | null
  huella: string | null
  actualizado: string | null
  // Motivo por el que el producto calculado no se puede recalcular; la fila no se aplica y no bloquea al resto.
  no_calculable: string | null
  cambia: boolean
}

export type VistaSimulacion = { afectados: number; sin_cambio: number; no_calculables: number; filas: FilaSimulacion[] }

export const TOPE_SIMULACION = 5000

export const MENSAJE_CONFLICTO_SIMULACION = 'Algo cambió desde la vista previa (un costo, el dólar o un margen). No se aplicó nada: simulá de nuevo.'
const MENSAJE_GENERICO = 'No pudimos completar la operación. Probá de nuevo en unos minutos.'

type ErrorRpc = { code?: string; message?: string } | null

export function mensajeErrorSimulacion(error: unknown): string {
  const e = error as ErrorRpc
  if (esCodigoDeConflicto(e?.code)) return MENSAJE_CONFLICTO_SIMULACION
  if (e?.code === '42501' || e?.code === '22023' || e?.code === '54000' || e?.code === '55000') return e.message || MENSAJE_GENERICO
  return MENSAJE_GENERICO
}

export async function previsualizarSimulacion(cliente: Pick<SupabaseClient, 'rpc'>, parametros: ParametrosSimulacion): Promise<VistaSimulacion> {
  const { data, error } = await cliente.rpc('previsualizar_actualizacion_precios', { p_modo: 'simulacion', p_parametros: parametros })
  if (error) throw error
  return data as VistaSimulacion
}

// La vista previa devuelve la versión (`updated_at`) y la huella de insumos de cada producto; se reenvían al confirmar.
export function comprobantesDe(vista: VistaSimulacion): { versiones: Record<string, string>; huellas: Record<string, string> } {
  const versiones: Record<string, string> = {}
  const huellas: Record<string, string> = {}
  for (const fila of vista.filas) {
    if (fila.actualizado) versiones[fila.producto_id] = fila.actualizado
    if (fila.huella) huellas[fila.producto_id] = fila.huella
  }
  return { versiones, huellas }
}

export async function aplicarSimulacion(
  cliente: Pick<SupabaseClient, 'rpc'>,
  parametros: ParametrosSimulacion,
  vista: VistaSimulacion,
  clave: string,
): Promise<{ lote_id: string; aplicados: number; repetido: boolean }> {
  const { data, error } = await cliente.rpc('aplicar_actualizacion_precios', {
    p_modo: 'simulacion',
    p_parametros: { ...parametros, ...comprobantesDe(vista) },
    p_clave: clave,
    p_confirmo_bajo_minimo: false,
  })
  if (error) throw error
  return data as { lote_id: string; aplicados: number; repetido: boolean }
}
