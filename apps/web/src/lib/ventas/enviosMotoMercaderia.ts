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

// Etiqueta de un resultado ya cerrado (textos del prototipo; el cierre por producto llega con F-VTA-50).
export const ETIQUETA_RESULTADO: Record<ResultadoItemEnvioMoto, { texto: string; variante: 'exito' | 'aviso' | 'neutral' }> = {
  entregado: { texto: 'Entregado', variante: 'exito' },
  volvio: { texto: 'Volvió', variante: 'neutral' },
  no_aparecio: { texto: 'No apareció', variante: 'aviso' },
  buen_estado: { texto: 'Vuelve al stock', variante: 'exito' },
  fallado: { texto: 'Apartado como fallado', variante: 'aviso' },
}
