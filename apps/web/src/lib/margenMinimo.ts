import type { SupabaseClient } from '@supabase/supabase-js'
import type { BaseRegla } from './precios'
import { type FormularioProducto, type Moneda, parsearImporte, parsearMargenMinimo } from './productos'

// Margen mínimo (F-PRE-31, MSF-1089): porcentaje mínimo de ganancia SOBRE EL COSTO. La web nunca calcula con el costo:
// el aviso «Queda bajo el margen mínimo» sale de las RPC de solo lectura `previsualizar_margen_minimo*`, que exigen
// `rentabilidad` (sin ese permiso dan 42501 y la interfaz ni las llama). El aviso NUNCA bloquea un guardado: ante
// cualquier fallo de la consulta se guarda igual.

export const AYUDA_MARGEN_MINIMO_PRODUCTO =
  'Ganancia mínima sobre el costo, no sobre el precio. Vacío: rige el mínimo de cada empresa. 0 %: no vender bajo el costo.'
export const AYUDA_MARGEN_MINIMO_EMPRESA = 'Ganancia mínima sobre el costo, no sobre el precio. Vacío: sin mínimo.'
export const TITULO_BAJO_MINIMO = 'Queda bajo el margen mínimo'

// Una empresa donde el producto quedaría bajo el mínimo: el mínimo que rige y la ganancia (sobre el costo) que queda.
export type AvisoBajoMinimo = { empresaId: string; empresa: string; margenMinimo: number; ganancia: number | null }

export type ContenidoAviso =
  | { tipo: 'productos'; avisos: AvisoBajoMinimo[] }
  // Regla y mínimo de la empresa: el servidor cuenta los productos que quedarían bajo el mínimo (no los lista).
  | { tipo: 'cantidad'; cantidad: number; empresa: string }

type FilaAviso = {
  empresa_id: string
  empresa_nombre?: string | null
  nombre?: string | null
  margen_minimo: number | string
  ganancia_pct?: number | string | null
  ganancia?: number | string | null
}

const aNumeroONulo = (valor: number | string | null | undefined) => (valor === null || valor === undefined ? null : Number(valor))

export const esSinPermisoDeRentabilidad = (error: unknown): boolean => (error as { code?: string } | null)?.code === '42501'

export type ParametrosAvisoProducto = {
  // null = alta (el producto todavía no existe).
  productoId: string | null
  precioLista: number | null
  // null = «el costo actual» (sin permiso de costo, o el campo vacío al editar).
  costo: number | null
  moneda: Moneda
  margenMinimo: number | null
  cambiarMargenMinimo: boolean
}

// Ficha: ¿quedaría bajo el mínimo con lo que se está por guardar? Una fila por empresa donde quedaría.
export async function previsualizarMargenMinimo(cliente: Pick<SupabaseClient, 'rpc'>, parametros: ParametrosAvisoProducto): Promise<AvisoBajoMinimo[]> {
  const { data, error } = await cliente.rpc('previsualizar_margen_minimo', {
    p_producto: parametros.productoId,
    p_precio_lista: parametros.precioLista,
    p_costo: parametros.costo,
    p_moneda: parametros.moneda,
    p_margen_minimo: parametros.margenMinimo,
    p_cambiar_margen_minimo: parametros.cambiarMargenMinimo,
  })
  if (error) throw error
  return ((Array.isArray(data) ? data : []) as FilaAviso[]).map((fila) => ({
    empresaId: fila.empresa_id,
    empresa: fila.empresa_nombre ?? fila.nombre ?? '',
    margenMinimo: Number(fila.margen_minimo),
    ganancia: aNumeroONulo(fila.ganancia_pct ?? fila.ganancia),
  }))
}

export type ParametrosAvisoRegla = { empresaId: string; base: BaseRegla; ajustePct: number; margenMinimo: number | null }

// Regla y mínimo de la empresa: cuántos productos quedarían bajo el mínimo (también al subir el mínimo).
export async function previsualizarMargenMinimoRegla(cliente: Pick<SupabaseClient, 'rpc'>, parametros: ParametrosAvisoRegla): Promise<number> {
  const { data, error } = await cliente.rpc('previsualizar_margen_minimo_regla', {
    p_empresa: parametros.empresaId,
    p_base: parametros.base,
    p_ajuste_pct: parametros.ajustePct,
    p_margen_minimo: parametros.margenMinimo,
  })
  if (error) throw error
  // La RPC devuelve la cantidad; se tolera también una fila con un solo valor.
  const crudo = Array.isArray(data) ? Object.values((data[0] ?? {}) as Record<string, unknown>)[0] : typeof data === 'object' && data !== null ? Object.values(data as Record<string, unknown>)[0] : data
  const cantidad = Number(crudo ?? 0)
  return Number.isFinite(cantidad) ? cantidad : 0
}

export type ParametrosAvisoPrecioPropio = { productoId: string; empresaId: string; moneda: Moneda; importe: number }

// Precio propio de una empresa: ¿queda bajo el mínimo en esa empresa? Devuelve la fila de esa empresa o nada.
export async function previsualizarMargenMinimoPrecioPropio(cliente: Pick<SupabaseClient, 'rpc'>, parametros: ParametrosAvisoPrecioPropio): Promise<AvisoBajoMinimo[]> {
  const { data, error } = await cliente.rpc('previsualizar_margen_minimo_precio_propio', {
    p_producto: parametros.productoId,
    p_empresa: parametros.empresaId,
    p_moneda: parametros.moneda,
    p_importe: parametros.importe,
  })
  if (error) throw error
  return ((Array.isArray(data) ? data : []) as FilaAviso[]).map((fila) => ({
    empresaId: fila.empresa_id,
    empresa: fila.empresa_nombre ?? fila.nombre ?? '',
    margenMinimo: Number(fila.margen_minimo),
    ganancia: aNumeroONulo(fila.ganancia_pct ?? fila.ganancia),
  }))
}

const igual = (a: string, b: string) => a.trim() === b.trim()

// D18: solo un guardado que cambia precio, costo o mínimo del producto puede dejarlo bajo el mínimo (y registrarse).
// Guardar el nombre u otros datos no avisa ni consulta nada.
export function cambiaPrecioCostoOMinimo(inicial: FormularioProducto, actual: FormularioProducto): boolean {
  return !(
    igual(inicial.precio_lista, actual.precio_lista) &&
    inicial.moneda === actual.moneda &&
    igual(inicial.costo, actual.costo) &&
    igual(inicial.margen_minimo, actual.margen_minimo)
  )
}

// Parámetros de la consulta de aviso de la ficha a partir del formulario. `conCosto`: la persona edita el costo (con
// el costo vacío al editar se conserva el actual, que el servidor conoce). Devuelve null si el formulario no es válido.
export function aParametrosAviso(
  formulario: FormularioProducto,
  { productoId, conCosto }: { productoId: string | null; conCosto: boolean },
): ParametrosAvisoProducto | null {
  const margen = parsearMargenMinimo(formulario.margen_minimo)
  if (margen === undefined) return null
  return {
    productoId,
    precioLista: parsearImporte(formulario.precio_lista),
    costo: conCosto ? parsearImporte(formulario.costo) : null,
    moneda: formulario.moneda,
    margenMinimo: margen,
    cambiarMargenMinimo: true,
  }
}

const formatoPorcentaje = new Intl.NumberFormat('es-AR', { maximumFractionDigits: 2 })
export const formatearPorcentaje = (valor: number) => `${formatoPorcentaje.format(valor)} %`

// «Volver» en el aviso: el guardado se corta sin error (la pantalla queda como estaba, con lo escrito).
export class GuardadoCancelado extends Error {
  constructor() {
    super('Guardado cancelado por la persona')
    this.name = 'GuardadoCancelado'
  }
}
