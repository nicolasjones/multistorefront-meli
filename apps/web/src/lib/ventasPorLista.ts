import type { SupabaseClient } from '@supabase/supabase-js'
import { mensajeDeErrorBase } from './mensajeErrorBase'

// Ventas por lista de precios (MSF-975, migraciones 20270512000500 y 20270530000000): `public.ventas_por_lista_precios` agrupa las líneas facturadas del
// período por la lista que fijó su precio (snapshot de la línea). Acá solo se lee y se muestra; el cálculo vive en la base.

export type FilaVentasPorLista = {
  // null = las líneas que no rigieron por una lista.
  listaId: string | null
  listaNombre: string | null
  // Porcentaje actual de la lista (puede haber cambiado desde la venta); null en la fila sin lista.
  ajustePctActual: number | null
  comprobantes: number
  unidades: number
  ventasNetas: number
  // Estimación frente al precio central: negativo = descuento otorgado, positivo = recargo.
  ajusteOtorgado: number
}

type Fila = {
  lista_id: string | null
  lista_nombre: string | null
  ajuste_pct_actual: number | string | null
  comprobantes: number | string
  unidades: number | string
  ventas_netas: number | string
  ajuste_otorgado: number | string
}

export async function leerVentasPorLista(
  cliente: SupabaseClient,
  { desde, hasta, empresaId }: { desde: string; hasta: string; empresaId: string | null },
): Promise<FilaVentasPorLista[]> {
  const { data, error } = await cliente.rpc('ventas_por_lista_precios', { p_desde: desde, p_hasta: hasta, p_empresa_id: empresaId })
  if (error) throw error
  return ((data ?? []) as Fila[]).map((fila) => ({
    listaId: fila.lista_id,
    listaNombre: fila.lista_nombre,
    ajustePctActual: fila.ajuste_pct_actual === null ? null : Number(fila.ajuste_pct_actual),
    comprobantes: Number(fila.comprobantes),
    unidades: Number(fila.unidades),
    ventasNetas: Number(fila.ventas_netas),
    ajusteOtorgado: Number(fila.ajuste_otorgado),
  }))
}

// Margen por lista (`public.margen_por_lista_precios`): solo con Rentabilidad. Usa el costo que la factura guardó en cada línea al
// confirmar, así que no cambia cuando cambia el costo del producto. Las líneas sin costo guardado se informan aparte.
export type FilaMargenPorLista = {
  listaId: string | null
  ventasConCosto: number
  costo: number
  margen: number
  // Porcentaje sobre las ventas con costo (null si esas ventas no son positivas).
  margenPct: number | null
  lineasSinCosto: number
  ventasSinCosto: number
}

type FilaMargen = {
  lista_id: string | null
  ventas_con_costo: number | string
  costo: number | string
  margen: number | string
  margen_pct: number | string | null
  lineas_sin_costo: number | string
  ventas_sin_costo: number | string
}

export async function leerMargenPorLista(
  cliente: SupabaseClient,
  { desde, hasta, empresaId }: { desde: string; hasta: string; empresaId: string | null },
): Promise<FilaMargenPorLista[]> {
  const { data, error } = await cliente.rpc('margen_por_lista_precios', { p_desde: desde, p_hasta: hasta, p_empresa_id: empresaId })
  if (error) throw error
  return ((data ?? []) as FilaMargen[]).map((fila) => ({
    listaId: fila.lista_id,
    ventasConCosto: Number(fila.ventas_con_costo),
    costo: Number(fila.costo),
    margen: Number(fila.margen),
    margenPct: fila.margen_pct === null ? null : Number(fila.margen_pct),
    lineasSinCosto: Number(fila.lineas_sin_costo),
    ventasSinCosto: Number(fila.ventas_sin_costo),
  }))
}

export const NOTA_VENTAS_POR_LISTA =
  'Ventas sin IVA: las facturas suman y las notas de crédito restan. El ajuste es una estimación frente al precio central, con el porcentaje que tenía la lista al vender; no incluye promociones ni precios manuales.'

export const NOTA_MARGEN_POR_LISTA =
  'El margen es bruto: ventas sin IVA menos el costo que cada factura guardó al confirmarse, así que no cambia cuando cambia el costo del producto. Solo cuenta las líneas con costo guardado; las demás figuran en «Sin costo» y no entran al margen.'

export const MENSAJE_ERROR_MARGEN_POR_LISTA = 'No pudimos cargar el margen por lista de precios. Las ventas se muestran igual.'

export function mensajeErrorVentasPorLista(error: unknown): string {
  return mensajeDeErrorBase(error, 'No pudimos cargar las ventas por lista de precios.', {
    '42501': 'Tu rol no puede ver las ventas por lista de precios.',
    '22023': 'Revisá el período elegido: Desde no puede ser posterior a Hasta y el máximo es de 5 años.',
  })
}
