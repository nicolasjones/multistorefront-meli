// Mercadería de un envío en moto (MSF-1122): lo que lleva la moto y lo que trae del cliente. Las RPC viven en las
// migraciones 20270714100100_envios_moto_items.sql y 20270714100200_envios_moto_rpc_motivo.sql; la autoridad es la base.
import { supabaseClient } from '../supabase'

export type SentidoItemEnvioMoto = 'lleva' | 'trae'
export type ResultadoItemEnvioMoto = 'entregado' | 'volvio' | 'no_aparecio' | 'buen_estado' | 'fallado'

// Fila de `public.listar_items_envio_moto`.
export type ItemEnvioMoto = {
  id: string
  sentido: SentidoItemEnvioMoto
  producto_id: string
  producto: string
  sku: string | null
  cantidad: number
  // Nulo = abierto.
  resultado: ResultadoItemEnvioMoto | null
  cerrado_en: string | null
}

export async function listarItemsEnvioMoto(envioId: string): Promise<ItemEnvioMoto[]> {
  const { data, error } = await supabaseClient.rpc('listar_items_envio_moto', { p_envio_id: envioId })
  if (error) throw error
  return ((data ?? []) as ItemEnvioMoto[]).map((item) => ({
    ...item,
    sku: item.sku ?? null,
    cantidad: Number(item.cantidad),
    resultado: item.resultado ?? null,
    cerrado_en: item.cerrado_en ?? null,
  }))
}

// Etiqueta de un resultado ya cerrado (textos del prototipo).
export const ETIQUETA_RESULTADO: Record<ResultadoItemEnvioMoto, { texto: string; variante: 'exito' | 'aviso' | 'neutral' }> = {
  entregado: { texto: 'Entregado', variante: 'exito' },
  volvio: { texto: 'Volvió', variante: 'neutral' },
  no_aparecio: { texto: 'No apareció', variante: 'aviso' },
  buen_estado: { texto: 'Vuelve al stock', variante: 'exito' },
  fallado: { texto: 'Apartado como fallado', variante: 'aviso' },
}

// Las RPC de cierre y alta de «trae» viven en 20270716010000_envios_moto_cierre.sql.
// Respuesta de `public.cerrar_item_envio_moto`: `movio_stock` es falso al repetir un cierre o cuando el resultado no mueve stock.
export type CierreItemEnvioMoto = { item_id: string; resultado: ResultadoItemEnvioMoto; movio_stock: boolean }

export async function cerrarItemEnvioMoto(itemId: string, resultado: ResultadoItemEnvioMoto): Promise<CierreItemEnvioMoto> {
  const { data, error } = await supabaseClient.rpc('cerrar_item_envio_moto', { p_item_id: itemId, p_resultado: resultado })
  if (error) throw error
  const fila = (Array.isArray(data) ? data[0] : data) as CierreItemEnvioMoto | undefined
  if (!fila) throw new Error('Respuesta vacía al cerrar el producto')
  return fila
}

export async function agregarItemTraeEnvioMoto(envioId: string, productoId: string): Promise<void> {
  const { error } = await supabaseClient.rpc('agregar_item_trae_envio_moto', { p_envio_id: envioId, p_producto_id: productoId })
  if (error) throw error
}

// Aviso que sigue a un cierre (textos de US3). Una Venta que vuelve no mueve stock: se repone con una nota de crédito.
export function avisoDeCierre(resultado: ResultadoItemEnvioMoto, motivo: string, mensajero: string): string {
  switch (resultado) {
    case 'entregado': return 'Entregado al cliente'
    case 'volvio': return motivo === 'cambio' ? 'Volvió: sumado al stock' : 'Volvió: hacé la nota de crédito para sumarlo al stock'
    case 'no_aparecio': return `Queda pendiente a nombre de ${mensajero}`
    case 'buen_estado': return 'Sumado al stock'
    case 'fallado': return 'Apartado: no se vende'
  }
}

// Mensaje de un error de cierre o de alta de «trae»; nunca muestra el texto crudo de la base.
export function mensajeDeErrorCierre(falla: unknown, porDefecto: string, alta = false): string {
  const e = falla as { code?: string } | null
  if (e?.code === '42501') return 'No tenés permiso para hacer este cambio en la mercadería.'
  if (e?.code === '55000') return 'Ese producto ya estaba cerrado con otro resultado: actualizamos la lista.'
  if (e?.code === 'P0002') return 'El producto o el envío ya no está disponible: actualizamos la lista.'
  if (e?.code === '22023') {
    return alta
      ? 'No se puede registrar ese producto (revisá que esté activo, sin variantes y que el envío no pase de 20 productos traídos).'
      : 'Ese resultado no corresponde a este producto.'
  }
  return porDefecto
}
