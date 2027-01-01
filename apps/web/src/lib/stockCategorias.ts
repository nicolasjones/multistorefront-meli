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
  // Más vendidos: las filas de categoría cuentan solo los productos vendidos en el período.
  soloVendidos?: boolean
  // Movimientos: filtro por producto del resumen (lista y árbol).
  productoId?: string | null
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

// Nota bajo el selector de tienda (prototipo de las pantallas de Stock).
export function notaDeTienda(fuera: number, empresaId: string | null, variante: 'stock' | 'resumen' = 'resumen'): string {
  if (fuera > 0) {
    const inicio = fuera === 1 ? '1 producto no se muestra' : `${fuera} productos no se muestran`
    return `${inicio}: su categoría no es de esta tienda.${variante === 'stock' ? ' El stock es uno solo.' : ''}`
  }
  if (empresaId === null && variante === 'resumen') return 'Todas las tiendas. El stock es uno solo.'
  return 'El stock es uno solo para todas las tiendas.'
}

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

// `categoriaId`: sin definir = todos los productos; nulo = «Sin categoría»; un id = esa categoría, solo sus productos
// directos (árbol) o toda su rama (`soloDirectos` en falso, filtro de la lista).
const parametrosRama = (categoriaId: string | null | undefined, desde: number, limite: number, soloDirectos = categoriaId !== undefined) => ({
  p_categoria: categoriaId ?? null,
  p_sin_categoria: categoriaId === null,
  p_desde: desde,
  p_limite: limite,
  p_solo_directos: soloDirectos,
})

export async function leerArbolStock(filtros: FiltrosArbolStock): Promise<NodoCategoriaStock[]> {
  const { data, error } = await supabaseClient.rpc('stock_resumen_categorias', {
    ...parametrosBase(filtros),
    p_periodo_desde: filtros.periodo?.desde ?? null,
    p_periodo_hasta: filtros.periodo?.hasta ?? null,
    p_solo_activos: filtros.soloActivos ?? false,
    p_solo_vendidos: filtros.soloVendidos ?? false,
    p_producto: filtros.productoId ?? null,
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
  categoria: string | null
}

export const listarStockDeRama = (filtros: FiltrosArbolStock, categoriaId: string | null | undefined, desde: number, limite = TAMANO_TANDA_STOCK) =>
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
  categoria: string | null
}

export const listarResumenDeRama = (filtros: FiltrosArbolStock, categoriaId: string | null | undefined, desde: number, limite = TAMANO_TANDA_STOCK) =>
  pedirTanda<FilaResumenCategoria>('listar_movimientos_resumen', {
    ...parametrosBase(filtros),
    p_periodo_desde: filtros.periodo?.desde ?? null,
    p_periodo_hasta: filtros.periodo?.hasta ?? null,
    ...parametrosRama(categoriaId, desde, limite),
    p_producto: filtros.productoId ?? null,
  })

export type FilaMasVendidoCategoria = {
  posicion: number
  producto_id: string
  nombre: string
  sku: string | null
  unidades: number
  total_filas: number
  categoria: string | null
  stock: number
}

export const listarMasVendidosDeRama = (
  filtros: Pick<FiltrosArbolStock, 'empresaId'> & { periodo: { desde: string; hasta: string } },
  categoriaId: string | null | undefined,
  desde: number,
  limite = TAMANO_TANDA_STOCK,
) =>
  pedirTanda<FilaMasVendidoCategoria>('listar_mas_vendidos_categoria', {
    p_empresa: filtros.empresaId,
    p_periodo_desde: filtros.periodo.desde,
    p_periodo_hasta: filtros.periodo.hasta,
    ...parametrosRama(categoriaId, desde, limite),
  })

export type FilaTomaCategoria = { producto_id: string; nombre: string; sku: string | null; sistema: number; total_filas: number; categoria: string | null }

export const listarTomaDeRama = (filtros: FiltrosArbolStock, categoriaId: string | null | undefined, desde: number, limite = 50, soloDirectos?: boolean) =>
  pedirTanda<FilaTomaCategoria>('listar_toma_inventario', {
    p_empresa: filtros.empresaId,
    p_deposito: filtros.depositoId ?? null,
    p_busqueda: filtros.busqueda?.trim() ? filtros.busqueda.trim() : null,
    ...parametrosRama(categoriaId, desde, limite, soloDirectos),
  })
