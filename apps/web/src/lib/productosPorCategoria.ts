import type { SupabaseClient } from '@supabase/supabase-js'

// Vista «Por categoría» de Productos (MSF-1106: F-CAT-19 y F-CAT-20). El contrato vive en las RPC
// `listar_productos_por_categoria` y `contar_productos_por_categoria`; acá solo se arma el pedido.

export const TAMANO_TANDA_POR_CATEGORIA = 50

export type FiltroPorCategoria = 'todos' | 'inactivos' | 'stock_bajo' | 'inactivos_stock_bajo'
export type OrdenPorCategoria = 'producto' | 'sku' | 'estado' | 'stock' | 'vendidos'
export type DireccionOrden = 'asc' | 'desc'

// Categoría elegida: todas, una rama (por id) o los productos sin categoría.
export type CategoriaElegida = { tipo: 'todas' } | { tipo: 'sin_categoria' } | { tipo: 'categoria'; id: string }

// Orden del prototipo: «Stock» es por disponible de menor a mayor y «Más vendidos» es el orden de arranque.
export const OPCIONES_ORDEN: ReadonlyArray<{ valor: OrdenPorCategoria; etiqueta: string; direccion: DireccionOrden }> = [
  { valor: 'producto', etiqueta: 'Producto', direccion: 'asc' },
  { valor: 'sku', etiqueta: 'SKU', direccion: 'asc' },
  { valor: 'estado', etiqueta: 'Estado', direccion: 'asc' },
  { valor: 'stock', etiqueta: 'Stock', direccion: 'asc' },
  { valor: 'vendidos', etiqueta: 'Más vendidos', direccion: 'desc' },
]

// Los accesos «Inactivos» y «Stock bajo» son independientes y se combinan.
export const filtroDe = (inactivos: boolean, stockBajo: boolean): FiltroPorCategoria =>
  inactivos ? (stockBajo ? 'inactivos_stock_bajo' : 'inactivos') : stockBajo ? 'stock_bajo' : 'todos'

export type FilaPorCategoria = {
  producto_id: string
  nombre: string
  sku: string | null
  codigo_web: string | null
  stock: number
  tomado: number
  disponible: number
  vendidos_30d: number
  activo: boolean
  estado_stock: 'sin_stock' | 'stock_bajo' | 'disponible'
  // Ausente si la base todavía no tiene la migración que lo devuelve; `null` es un producto sin categoría.
  categoria?: string | null
}

export type ContadoresPorCategoria = { total: number; inactivos: number; stock_bajo: number }

export type ConsultaPorCategoria = {
  empresaId: string | null
  categoria: CategoriaElegida
  filtro: FiltroPorCategoria
  busqueda: string
  orden: OrdenPorCategoria
  direccion: DireccionOrden
}

const paramsCategoria = (categoria: CategoriaElegida) => ({
  p_categoria: categoria.tipo === 'categoria' ? categoria.id : null,
  p_sin_categoria: categoria.tipo === 'sin_categoria',
})

export async function listarPorCategoria(
  cliente: Pick<SupabaseClient, 'rpc'>,
  consulta: ConsultaPorCategoria,
  desde: number,
  limite = TAMANO_TANDA_POR_CATEGORIA,
): Promise<FilaPorCategoria[]> {
  const { data, error } = await cliente.rpc('listar_productos_por_categoria', {
    p_empresa: consulta.empresaId,
    ...paramsCategoria(consulta.categoria),
    p_filtro: consulta.filtro,
    p_busqueda: consulta.busqueda.trim() === '' ? null : consulta.busqueda.trim(),
    p_orden: consulta.orden,
    p_direccion: consulta.direccion,
    p_desde: desde,
    p_limite: limite,
  })
  if (error) throw error
  return ((data ?? []) as FilaPorCategoria[]).map((fila) => ({ ...fila, vendidos_30d: Number(fila.vendidos_30d) }))
}

// Categorías que se ofrecen como chip: visibles en la tienda (o en alguna accesible) y con productos. `null` = «Sin categoría».
export async function categoriasConProductos(cliente: Pick<SupabaseClient, 'rpc'>, empresaId: string | null): Promise<Array<string | null>> {
  const { data, error } = await cliente.rpc('categorias_con_productos', { p_empresa: empresaId })
  if (error) throw error
  return ((data ?? []) as Array<{ categoria_id: string | null }>).map((fila) => fila.categoria_id)
}

export async function contarPorCategoria(
  cliente: Pick<SupabaseClient, 'rpc'>,
  consulta: Pick<ConsultaPorCategoria, 'empresaId' | 'categoria' | 'busqueda'>,
): Promise<ContadoresPorCategoria> {
  const { data, error } = await cliente.rpc('contar_productos_por_categoria', {
    p_empresa: consulta.empresaId,
    ...paramsCategoria(consulta.categoria),
    p_busqueda: consulta.busqueda.trim() === '' ? null : consulta.busqueda.trim(),
  })
  if (error) throw error
  const fila = (Array.isArray(data) ? data[0] : data) as Partial<ContadoresPorCategoria> | undefined
  return { total: Number(fila?.total ?? 0), inactivos: Number(fila?.inactivos ?? 0), stock_bajo: Number(fila?.stock_bajo ?? 0) }
}
