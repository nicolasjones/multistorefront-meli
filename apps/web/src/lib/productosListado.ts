// Listado de productos (F-CAT-01, MSF-252, FR-001/003/004/005). La vista
// `public.v_productos_listado` (migración 20261020120000) es el contrato de lectura; acá se arma la
// consulta: búsqueda, filtro de estado, orden estable y paginación, todo resuelto en el servidor.
import type { SupabaseClient } from '@supabase/supabase-js'
import type { Disponibilidad } from './productos'
import { normalizarBusqueda } from './busquedaTexto'
import { MAXIMO_IDS_POR_PETICION, enLotes, pedirEnOlas } from './repartoIds'
import { formatearImporte, formatearNumeroImporte } from './formatoImporte'

export const TAMANO_PAGINA_PRODUCTOS = 25
export const LARGO_MAXIMO_BUSQUEDA = 80

export type FiltroEstadoProducto = 'todos' | 'inactivos'
export type ColumnaOrdenProducto = 'nombre' | 'sku' | 'activo'
export type DireccionOrden = 'asc' | 'desc'

export type FilaProductoListado = {
  id: string
  nombre: string
  sku: string | null
  activo: boolean
  imagen_ruta: string | null
  // Empresas que venden el producto (F-CAT-07, FR-012).
  empresa_ids: string[]
  // Categoría (F-CAT-08, FR-022): id y ruta «Padre > Hija»; null si no tiene o no se puede ver.
  categoria_id: string | null
  categoria_ruta: string | null
  // Disponibilidad (F-CAT-17, FR-009): derivada de las existencias o elegida a mano.
  disponibilidad: Disponibilidad
  // Código de barras EAN-13 (F-CAT-14, FR-012): se busca por coincidencia exacta.
  codigo_barras: string | null
  // «Compatible con» (F-CAT-09, FR-004): se muestra como etiquetas; null/vacío = nada.
  compatible_con: string[] | null
  // Margen mínimo (MSF-1090, D22): solo llegan si la consulta pide `conMargen` (persona con `rentabilidad`). `empresas_bajo_minimo` son las
  // empresas accesibles donde el producto queda bajo el mínimo; `ganancia_empresas`, la ganancia sobre el costo (%) por empresa evaluable. El filtro usa `filtro_bajo_minimo` (mismo dato, calculado por conjuntos).
  empresas_bajo_minimo?: string[]
  ganancia_empresas?: Record<string, number>
}

export type ConsultaProductos = {
  texto: string
  estado: FiltroEstadoProducto
  columnaOrden: ColumnaOrdenProducto
  direccion: DireccionOrden
  pagina: number
  // Filtro de tienda (F-CAT-07, FR-013): null = todas.
  empresaId: string | null
  // Filtro de categoría (F-CAT-08, FR-022): una raíz incluye sus subcategorías. null = todas.
  categoriaId: string | null
  // Filtro de disponibilidad (F-CAT-17, FR-009): null = todas.
  disponibilidad: Disponibilidad | null
  // Filtro «Compatible con» (F-CAT-09, FR-003): en el estado de la pantalla son las claves elegidas
  // (en minúsculas); en la consulta al servidor, todas las variantes de mayúsculas de esos valores.
  compatibles: string[]
  // Filtro «Stock bajo» (MSF-611): solo productos cuyo disponible está en o bajo el mínimo (sin llegar a cero), en el servidor.
  stockBajo: boolean
  // Filtro «Bajo el mínimo» (MSF-1090): productos bajo el margen mínimo en la empresa elegida o, sin empresa, en alguna accesible. Se resuelve
  // en el servidor; sin `rentabilidad` el servidor no cambia el resultado (la pantalla tampoco lo ofrece).
  bajoMinimo: boolean
  // Pide las columnas de margen de la vista (solo con `rentabilidad` ≥ lectura: la pantalla lo decide, la autoridad es el servidor).
  conMargen: boolean
}

export const CONSULTA_INICIAL: ConsultaProductos = {
  texto: '',
  estado: 'todos',
  columnaOrden: 'nombre',
  direccion: 'asc',
  pagina: 1,
  empresaId: null,
  categoriaId: null,
  disponibilidad: null,
  compatibles: [],
  stockBajo: false,
  bajoMinimo: false,
  conMargen: false,
}

const COLUMNAS = 'id, nombre, sku, activo, imagen_ruta, empresa_ids, categoria_id, categoria_ruta, disponibilidad, codigo_barras, compatible_con'
// Columnas de margen de la vista: se piden aparte para que quien no ve rentabilidad (o el listado sin margen) no pague su cálculo.
const COLUMNAS_MARGEN = `${COLUMNAS}, empresas_bajo_minimo, ganancia_empresas`

// Condición `or` del filtro «Bajo el mínimo» (MSF-1090, D19/D22): `minimo_visible.eq.false` deja pasar todo a quien no tiene `rentabilidad`
// (el filtro no cambia el resultado ni el contador); con permiso exige estar bajo el mínimo en la empresa elegida o, sin empresa, en alguna.
export function filtroBajoMinimo(empresaId: string | null): string {
  return empresaId
    ? `minimo_visible.eq.false,filtro_bajo_minimo.ov.{${empresaId}}`
    : 'minimo_visible.eq.false,filtro_bajo_minimo.not.eq.{}'
}

// Ganancia sobre el costo que muestra la columna (MSF-1090, D22): la de la empresa elegida; con «Todas» la peor de las evaluables. null = sin dato.
export function gananciaListado(fila: Pick<FilaProductoListado, 'ganancia_empresas'>, empresaId: string | null): number | null {
  const ganancias = fila.ganancia_empresas ?? {}
  const valores = (empresaId ? [ganancias[empresaId]] : Object.values(ganancias)).filter((v): v is number => typeof v === 'number' && Number.isFinite(v))
  return valores.length === 0 ? null : Math.min(...valores)
}

// «Bajo el mínimo» de una fila: en la empresa elegida o, sin empresa, en alguna.
export function estaBajoMinimo(fila: Pick<FilaProductoListado, 'empresas_bajo_minimo'>, empresaId: string | null): boolean {
  const empresas = fila.empresas_bajo_minimo ?? []
  return empresaId ? empresas.includes(empresaId) : empresas.length > 0
}

// Arma el filtro `or` de PostgREST para buscar por nombre o SKU (parcial, sin distinguir
// mayúsculas ni tildes: el nombre se compara con la columna calculada `nombre_norm`). Se acota el largo, se quitan los caracteres que separan o agrupan condiciones
// (`,` `(` `)` `"` `\`) y el comodín `*` de PostgREST, y se escapan los comodines de LIKE (`%` `_`), para que lo tipeado
// se busque como texto y no altere la consulta.
export function filtroBusquedaProductos(texto: string): string | null {
  const limpio = normalizarBusqueda(texto)
    .slice(0, LARGO_MAXIMO_BUSQUEDA)
    .replace(/[,()"\\*]/g, ' ')
    .replace(/[%_]/g, (c) => `\\${c}`)
    .trim()
  if (limpio === '') return null
  return `nombre_norm.ilike.%${limpio}%,sku.ilike.%${limpio}%`
}

// F-CAT-14 (FR-012): un texto de exactamente 13 dígitos es un código de barras (lo que teclea el lector);
// cualquier otro texto sigue por nombre/SKU. Devuelve el código sin espacios extremos, o null.
export function codigoBarrasBuscado(texto: string): string | null {
  const limpio = texto.trim()
  return /^[0-9]{13}$/.test(limpio) ? limpio : null
}

export function hayFiltrosActivos(consulta: ConsultaProductos): boolean {
  return consulta.texto.trim() !== '' || consulta.estado !== 'todos' || consulta.empresaId !== null || consulta.categoriaId !== null || consulta.disponibilidad !== null || consulta.compatibles.length > 0 || consulta.stockBajo || consulta.bajoMinimo
}

// F-CAT-09 (FR-003): los valores de «Compatible con» se comparan sin distinguir mayúsculas. La base guarda
// cada valor como se tipeó, así que el selector agrupa por clave (minúsculas) y el filtro envía todas las
// variantes guardadas de las claves elegidas (`compatible_con && {…}`, que usa el índice GIN).
export type GrupoCompatible = { clave: string; etiqueta: string; variantes: string[] }

export function agruparCompatibles(valores: readonly string[]): GrupoCompatible[] {
  const grupos = new Map<string, GrupoCompatible>()
  for (const valor of valores) {
    if (valor.trim() === '') continue
    const clave = valor.toLowerCase()
    const grupo = grupos.get(clave)
    if (grupo) grupo.variantes.push(valor)
    else grupos.set(clave, { clave, etiqueta: valor, variantes: [valor] })
  }
  return [...grupos.values()]
}

// Variantes a enviar al servidor para las claves elegidas; descarta las claves que ya no existen.
export function expandirCompatibles(claves: readonly string[], grupos: readonly GrupoCompatible[]): string[] {
  const elegidas = new Set(claves)
  return grupos.filter((g) => elegidas.has(g.clave)).flatMap((g) => g.variantes)
}

// Literal de array de Postgres para `ov` de PostgREST: cada valor entre comillas con `\` y `"` escapados,
// para que comas, llaves o comillas tipeadas en un valor no alteren el filtro.
export function literalArrayPostgres(valores: readonly string[]): string {
  return `{${valores.map((v) => `"${v.replace(/[\\"]/g, '\\$&')}"`).join(',')}}`
}

export async function listarCompatibles(cliente: Pick<SupabaseClient, 'rpc'>): Promise<string[]> {
  const { data, error } = await cliente.rpc('listar_compatibles')
  if (error) throw error
  return Array.isArray(data) ? (data as string[]) : []
}

export type ResultadoProductos = { filas: FilaProductoListado[]; total: number }

export async function consultarProductos(
  cliente: Pick<SupabaseClient, 'from'>,
  consulta: ConsultaProductos,
): Promise<ResultadoProductos> {
  let peticion = cliente.from('v_productos_listado').select(consulta.conMargen ? COLUMNAS_MARGEN : COLUMNAS, { count: 'exact' })
  if (consulta.estado === 'inactivos') peticion = peticion.eq('activo', false)
  // Coincidencia exacta por el índice único (organizacion_id, codigo_barras); si no, nombre/SKU parcial.
  const codigoBarras = codigoBarrasBuscado(consulta.texto)
  const busqueda = codigoBarras ? null : filtroBusquedaProductos(consulta.texto)
  // Un SKU con forma de EAN (13 dígitos) también se encuentra: coincidencia exacta por código de barras o por SKU.
  if (codigoBarras) peticion = peticion.or(`codigo_barras.eq.${codigoBarras},sku.ilike.${codigoBarras}`)
  else if (busqueda) peticion = peticion.or(busqueda)
  // Se resuelve en el servidor: `empresa_ids @> {empresa}` sobre la vista.
  if (consulta.empresaId) peticion = peticion.contains('empresa_ids', [consulta.empresaId])
  // `categoria_ids` = [categoría, su padre]: el filtro de una raíz incluye las subcategorías, en el servidor.
  if (consulta.categoriaId) peticion = peticion.contains('categoria_ids', [consulta.categoriaId])
  // Se resuelve en el servidor sobre la columna `disponibilidad` de la vista.
  if (consulta.disponibilidad) peticion = peticion.eq('disponibilidad', consulta.disponibilidad)
  // Misma regla que la pantalla Stock (`public.stock_estados`), calculada en la vista del listado.
  if (consulta.stockBajo) peticion = peticion.eq('estado_stock', 'stock_bajo')
  // Se resuelve en el servidor con la compuerta `rentabilidad` dentro de la vista (MSF-1090).
  if (consulta.bajoMinimo) peticion = peticion.or(filtroBajoMinimo(consulta.empresaId))
  // Alguno de los valores elegidos (OR), en el servidor.
  if (consulta.compatibles.length > 0) peticion = peticion.overlaps('compatible_con', literalArrayPostgres(consulta.compatibles))
  const desde = (consulta.pagina - 1) * TAMANO_PAGINA_PRODUCTOS
  const { data, error, count } = await peticion
    // Nulos explícitos (los mismos que Postgres usa por defecto, compatibles con los índices de orden):
    // al final en ascendente y al principio en descendente.
    .order(consulta.columnaOrden, { ascending: consulta.direccion === 'asc', nullsFirst: consulta.direccion === 'desc' })
    .order('id', { ascending: true })
    .range(desde, desde + TAMANO_PAGINA_PRODUCTOS - 1)
    .returns<FilaProductoListado[]>()
  if (error) throw error
  return { filas: data ?? [], total: count ?? 0 }
}

// F-CAT-16 (FR-002): costo de los productos indicados, desde `dominio.producto_costos` (la vista no lo expone).
// Solo se llama con acceso a Rentabilidad; la autoridad es RLS, que devuelve 0 filas a quien no corresponde.
// Los ids viajan en el `in.(…)` de la URL GET: se reparten en lotes (`lib/repartoIds.ts`) como el stock
// de la toma (MSF-716), así que un llamador con muchos ids no excede el límite del proxy.
export async function consultarCostos(
  cliente: Pick<SupabaseClient, 'schema'>,
  productoIds: readonly string[],
): Promise<Map<string, number | string>> {
  if (productoIds.length === 0) return new Map()
  const lotes = enLotes([...new Set(productoIds)], MAXIMO_IDS_POR_PETICION)
  const filas = await pedirEnOlas(lotes, async (lote) => {
    const { data, error } = await cliente
      .schema('dominio')
      .from('producto_costos')
      .select('producto_id, costo')
      .in('producto_id', lote)
      .returns<Array<{ producto_id: string; costo: number | string }>>()
    if (error) throw error
    return data ?? []
  })
  return new Map(filas.map((fila) => [fila.producto_id, fila.costo]))
}

// `margen` lo calcula la base con el mismo dólar que el precio (el de su proveedor o el General); sin la sección `rentabilidad` llega null.
export type PrecioListado = { moneda: 'USD' | 'ARS'; precioLista: number; precioArs: number | null; margen: number | null }

// Precio de lista de los productos de la página, desde la vista `productos_precio_costo` (F-PRE-01).
// `precio_central_ars` y `margen` ya vienen calculados por la base con el dólar efectivo del producto (el de su proveedor o el General),
// así que acá no se recalcula nada (null si es USD y no hay cotización).
export async function consultarPrecios(
  cliente: Pick<SupabaseClient, 'from'>,
  productoIds: readonly string[],
): Promise<Map<string, PrecioListado>> {
  if (productoIds.length === 0) return new Map()
  const { data, error } = await cliente
    .from('productos_precio_costo')
    .select('producto_id, moneda, precio_lista, precio_central_ars, margen')
    .in('producto_id', [...productoIds])
    .returns<Array<{ producto_id: string; moneda: 'USD' | 'ARS'; precio_lista: number | string | null; precio_central_ars: number | string | null; margen: number | string | null }>>()
  if (error) throw error
  const precios = new Map<string, PrecioListado>()
  for (const fila of data ?? []) {
    if (fila.precio_lista === null || fila.precio_lista === '') continue
    precios.set(fila.producto_id, {
      moneda: fila.moneda,
      precioLista: Number(fila.precio_lista),
      precioArs: fila.precio_central_ars === null ? null : Number(fila.precio_central_ars),
      margen: fila.margen === null || fila.margen === undefined ? null : Number(fila.margen),
    })
  }
  return precios
}

// Siempre dos decimales (precio de lista) y punto de miles también en cuatro dígitos (`formatoImporte.ts`); el signo menos va después del `$`.
const numeroPrecio = (valor: number) => formatearNumeroImporte(valor, { centavos: 'siempre' })
const pesos = (valor: number) => formatearImporte(valor, { centavos: 'siempre', menos: 'despues' })

// Precio para el listado, siempre en pesos: «$ 1.000,00» si el producto está en ARS;
// «$ 1.570.000,00 (USD 1.000,00)» si está en USD (pesos que calculó la base con el dólar efectivo del producto);
// «USD 1.000,00 (sin cotización)» si falta la cotización; «—» si no tiene precio.
export function formatearPrecioListado(precio: PrecioListado | undefined): string {
  if (!precio || !Number.isFinite(precio.precioLista)) return '—'
  if (precio.moneda === 'ARS') return pesos(precio.precioLista)
  const usd = `USD ${numeroPrecio(precio.precioLista)}`
  return precio.precioArs === null || !Number.isFinite(precio.precioArs) ? `${usd} (sin cotización)` : `${pesos(precio.precioArs)} (${usd})`
}

// Margen del listado: lo entrega la base (`productos_precio_costo.margen`, = (precio − costo) / precio en pesos con el mismo dólar efectivo
// para precio y costo). null sin precio, sin costo, con precio cero o sin la sección `rentabilidad`: no se inventa un margen.
export function margenListado(precio: PrecioListado | undefined): number | null {
  return precio?.margen ?? null
}

// Costo para mostrar en el listado; «—» si el producto no tiene costo cargado.
export function formatearCosto(costo: number | string | null | undefined): string {
  if (costo === null || costo === undefined || costo === '') return '—'
  const numero = Number(costo)
  return Number.isFinite(numero) ? numeroPrecio(numero) : '—'
}
