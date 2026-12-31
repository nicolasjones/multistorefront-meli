import { supabaseClient } from './supabase'

// Stock por categorías (F-STK-19, MSF-1107). Las sumas por rama y los listados salen del servidor
// (`stock_resumen_categorias`, `listar_stock`, `listar_movimientos_resumen`, `listar_mas_vendidos_categoria`
// y `listar_toma_inventario`): el navegador no recalcula nada.

export type NodoCategoriaStock = {
  categoria_id: string | null
  padre_id: string | null
  nombre: string
  posicion: number
  nivel: number
  productos: number
  stock: number
  reservado: number
  disponible: number
  a_reponer: number
  vendidas: number | null
  fuera_de_tienda: number
}

export type FiltrosArbolStock = {
  empresaId: string | null
  depositoId?: string | null
  busqueda?: string
  estado?: string
  periodo?: { desde: string; hasta: string } | null
  // La Toma de inventario solo cuenta productos activos (igual que su lista).
  soloActivos?: boolean
}

export type CuentaMercadoLibre = { cuenta: string; unidades: number }

export type EtiquetaMercadoLibre = { texto: string; cuentas: CuentaMercadoLibre[] }

export const TAMANO_TANDA_STOCK = 25

// Período de «vendidas» de las pantallas sin selector de fechas (Movimientos): los últimos `dias` días, hoy incluido.
export function periodoUltimosDias(dias: number, ahora: Date = new Date()): { desde: string; hasta: string } {
  const formato = (fecha: Date) => `${fecha.getFullYear()}-${String(fecha.getMonth() + 1).padStart(2, '0')}-${String(fecha.getDate()).padStart(2, '0')}`
  const desde = new Date(ahora.getFullYear(), ahora.getMonth(), ahora.getDate() - (dias - 1))
  return { desde: formato(desde), hasta: formato(ahora) }
}

export const TEXTO_RESERVADO =
  'Reservado: unidades vendidas «a pedido» que esperan mercadería. Los pedidos y presupuestos de la web no reservan stock.'

// Sin publicaciones («ml_total» nulo) se dice «Sin publicar»; con una cuenta, el total; con varias, «en N cuentas».
export function etiquetaMercadoLibre(total: number | null, cuentas: CuentaMercadoLibre[]): EtiquetaMercadoLibre {
  if (total === null || total === undefined) return { texto: 'Sin publicar', cuentas: [] }
  if (cuentas.length > 1) return { texto: `${total} en ${cuentas.length} cuentas`, cuentas }
  return { texto: String(total), cuentas }
}

const parametrosBase = (filtros: FiltrosArbolStock) => ({
  p_empresa: filtros.empresaId,
  p_deposito: filtros.depositoId ?? null,
  p_busqueda: filtros.busqueda?.trim() ? filtros.busqueda.trim() : null,
  p_estado: filtros.estado ?? 'todos',
})

const parametrosRama = (categoriaId: string | null, desde: number, limite: number) => ({
  p_categoria: categoriaId,
  p_sin_categoria: categoriaId === null,
  p_desde: desde,
  p_limite: limite,
})

export async function leerArbolStock(filtros: FiltrosArbolStock): Promise<NodoCategoriaStock[]> {
  const { data, error } = await supabaseClient.rpc('stock_resumen_categorias', {
    ...parametrosBase(filtros),
    p_periodo_desde: filtros.periodo?.desde ?? null,
    p_periodo_hasta: filtros.periodo?.hasta ?? null,
    p_solo_activos: filtros.soloActivos ?? false,
  })
  if (error) throw error
  return (data ?? []) as unknown as NodoCategoriaStock[]
}

export type TandaStock<T> = { filas: T[]; total: number }

async function pedirTanda<T extends { total_filas: number }>(
  nombre: string,
  parametros: Record<string, unknown>,
): Promise<TandaStock<T>> {
  const { data, error } = await supabaseClient.rpc(nombre, parametros)
  if (error) throw error
  const filas = (data ?? []) as unknown as T[]
  return { filas, total: filas.length > 0 ? Number(filas[0].total_filas) : 0 }
}

export type FilaStockCategoria = {
  producto_id: string
  nombre: string
  sku: string | null
  cantidad: number
  reservado: number
  disponible: number
  minimo: number
  estado: 'sin_stock' | 'stock_bajo' | 'disponible'
  ultimo_movimiento_en: string | null
  ml_total: number | null
  ml_cuentas: CuentaMercadoLibre[]
  total_filas: number
}

export const listarStockDeRama = (filtros: FiltrosArbolStock, categoriaId: string | null, desde: number, limite = TAMANO_TANDA_STOCK) =>
  pedirTanda<FilaStockCategoria>('listar_stock', { ...parametrosBase(filtros), ...parametrosRama(categoriaId, desde, limite) })

export type FilaResumenCategoria = {
  producto_id: string
  nombre: string
  sku: string | null
  cantidad: number
  reservado: number
  disponible: number
  estado: 'sin_stock' | 'stock_bajo' | 'disponible'
  vendidas: number | null
  ml_total: number | null
  ml_cuentas: CuentaMercadoLibre[]
  total_filas: number
}

export const listarResumenDeRama = (filtros: FiltrosArbolStock, categoriaId: string | null, desde: number, limite = TAMANO_TANDA_STOCK) =>
  pedirTanda<FilaResumenCategoria>('listar_movimientos_resumen', {
    ...parametrosBase(filtros),
    p_periodo_desde: filtros.periodo?.desde ?? null,
    p_periodo_hasta: filtros.periodo?.hasta ?? null,
    ...parametrosRama(categoriaId, desde, limite),
  })

export type FilaMasVendidoCategoria = {
  posicion: number
  producto_id: string
  nombre: string
  sku: string | null
  unidades: number
  total_filas: number
}

export const listarMasVendidosDeRama = (
  filtros: Pick<FiltrosArbolStock, 'empresaId'> & { periodo: { desde: string; hasta: string } },
  categoriaId: string | null,
  desde: number,
  limite = TAMANO_TANDA_STOCK,
) =>
  pedirTanda<FilaMasVendidoCategoria>('listar_mas_vendidos_categoria', {
    p_empresa: filtros.empresaId,
    p_periodo_desde: filtros.periodo.desde,
    p_periodo_hasta: filtros.periodo.hasta,
    ...parametrosRama(categoriaId, desde, limite),
  })

export type FilaTomaCategoria = { producto_id: string; nombre: string; sku: string | null; sistema: number; total_filas: number }

export const listarTomaDeRama = (filtros: FiltrosArbolStock, categoriaId: string | null, desde: number, limite = 50) =>
  pedirTanda<FilaTomaCategoria>('listar_toma_inventario', {
    p_empresa: filtros.empresaId,
    p_deposito: filtros.depositoId ?? null,
    p_busqueda: filtros.busqueda?.trim() ? filtros.busqueda.trim() : null,
    ...parametrosRama(categoriaId, desde, limite),
  })
