// Simulación y recálculo de precios calculados (MSF-1074, F-PRE-20). Usa el modo `costo` de «Actualizar precios» (F-PRE-10): la autoridad es
// la base (`previsualizar_actualizacion_precios` y `aplicar_actualizacion_precios`). Acá solo se arma el alcance, se valida el porcentaje en
// forma y se muestra lo que devuelve el servidor; este módulo no repite la fórmula del precio.
import type { SupabaseClient } from '@supabase/supabase-js'
import { esCodigoDeConflicto } from './mensajeErrorBase'
import { type FilaVistaPrevia, type VistaPrevia, mensajeErrorActualizacion } from './preciosMasivos'

export type ModoFila = 'calculado' | 'mano'

export type FilaSimulacion = FilaVistaPrevia & {
  proveedor_id: string | null
  proveedor_nombre: string | null
  modo: ModoFila
  // Huella de los insumos de hoy: el servidor la compara al aplicar (si algo cambió, conflicto).
  huella: string
  // Motivo por el que el precio no se puede calcular (la fila no se aplica y no bloquea al resto).
  no_calculable: string | null
}

export type VistaSimulacion = Omit<VistaPrevia, 'filas'> & { no_calculables: number; filas: FilaSimulacion[] }

// `todos`, `proveedor:<id>` o `categoria:<id>` (una sola cosa a la vez).
export type AlcanceSimulacion = string

export type ParametrosSimulacion = { porcentaje: number; proveedor?: string; categoria?: string }

export function parametrosSimulacion(alcance: AlcanceSimulacion, porcentaje: number): ParametrosSimulacion {
  if (alcance.startsWith('proveedor:')) return { porcentaje, proveedor: alcance.slice('proveedor:'.length) }
  if (alcance.startsWith('categoria:')) return { porcentaje, categoria: alcance.slice('categoria:'.length) }
  return { porcentaje }
}

/** Porcentaje del cambio de costo («10», «-5,5», «0»): número mayor a −100 con hasta 2 decimales, o `null` si no sirve. */
export function leerPorcentajeCosto(texto: string): number | null {
  const limpio = texto.trim().replace(',', '.')
  if (!/^-?\d{1,6}(\.\d{1,2})?$/.test(limpio)) return null
  const valor = Number(limpio)
  return valor > -100 && valor <= 100000 ? valor : null
}

export async function simularCostos(cliente: Pick<SupabaseClient, 'rpc'>, parametros: ParametrosSimulacion): Promise<VistaSimulacion> {
  const { data, error } = await cliente.rpc('previsualizar_actualizacion_precios', { p_modo: 'costo', p_parametros: parametros })
  if (error) throw error
  return data as VistaSimulacion
}

/** Versiones de la vista previa: `updated_at` (`u`) y huella de insumos (`h`) de cada producto que cambia. */
export function versionesSimulacion(vista: Pick<VistaSimulacion, 'filas'>): Record<string, { u: string | null; h: string }> {
  const versiones: Record<string, { u: string | null; h: string }> = {}
  for (const fila of vista.filas) {
    if (fila.producto_id && fila.cambia) versiones[fila.producto_id] = { u: fila.actualizado, h: fila.huella }
  }
  return versiones
}

// El servidor aplica hasta 200 productos por llamada (los disparadores de `productos` cuestan y el rol `authenticated` corta a los 8 s):
// la pantalla revisa hasta 1.500 y aplica en tandas secuenciales, cada una idempotente con su clave.
export const TAMANO_TANDA = 200

/** Las filas que cambian, en tandas de hasta `TAMANO_TANDA` productos. */
export function tandasDeAplicacion(vista: Pick<VistaSimulacion, 'filas'>): FilaSimulacion[][] {
  const filas = vista.filas.filter((fila) => fila.producto_id && fila.cambia)
  const tandas: FilaSimulacion[][] = []
  for (let desde = 0; desde < filas.length; desde += TAMANO_TANDA) tandas.push(filas.slice(desde, desde + TAMANO_TANDA))
  return tandas
}

/** Clave de la tanda `indice` de una operación: estable (reintentar la tanda repite su clave) y distinta de las demás. */
export function claveDeTanda(claveBase: string, indice: number): string {
  return `${claveBase.slice(0, 24)}${indice.toString(16).padStart(12, '0')}`
}

export async function aplicarTanda(
  cliente: Pick<SupabaseClient, 'rpc'>,
  parametros: ParametrosSimulacion,
  filas: FilaSimulacion[],
  clave: string,
  confirmoBajoMinimo = false,
): Promise<{ lote_id: string; aplicados: number; repetido: boolean }> {
  const { data, error } = await cliente.rpc('aplicar_actualizacion_precios', {
    p_modo: 'costo',
    p_parametros: { ...parametros, ids: filas.map((fila) => fila.producto_id), versiones: versionesSimulacion({ filas }) },
    p_clave: clave,
    p_confirmo_bajo_minimo: confirmoBajoMinimo,
  })
  if (error) throw error
  return data as { lote_id: string; aplicados: number; repetido: boolean }
}

type ErrorRpc = { code?: string; message?: string }

// Un conflicto o un dato inválido (22023), el tope (54000) o un permiso que faltó (42501, 55000) hacen inútil la vista previa revisada.
// Cualquier otro error (corte de red, 57014) puede haber ocurrido después de aplicar: se conserva la vista previa y su clave para reintentar.
export const invalidaLaVista = (error: unknown) => {
  const codigo = (error as ErrorRpc | null)?.code
  return esCodigoDeConflicto(codigo) || ['22023', '54000', '42501', '55000'].includes(codigo ?? '')
}

export const mensajeErrorSimulacion = (error: unknown) => {
  if ((error as ErrorRpc | null)?.code === '57014') return 'La operación tardó demasiado y se canceló: no se cambió nada. Acotá el alcance (un proveedor o una categoría) y probá de nuevo.'
  return mensajeErrorActualizacion(error as ErrorRpc)
}

export const etiquetaModo = (modo: ModoFila) => (modo === 'calculado' ? 'Calculado' : 'A mano')
