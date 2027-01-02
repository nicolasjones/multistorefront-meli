import { supabaseClient } from './supabase'
import { hoyEnArgentina } from './reparaciones'
import { crearComprobante, obtenerComprobante, mensajeDeErrorComprobante, type Comprobante } from './ventas'
import { aEntradas, conProductoAgregado, guardarLineasComprobante, lineaEnPromocion, type EntradaLinea } from './ventasLineas'
import { esPreciosCambiaron, mensajeDeConfirmacion } from './ventasConfirmacion'
import { mensajeDeErrorCobro } from './ventas/cobros'

// Venta de mostrador con lector de código de barras (F-VTA-31, MSF-329). Reutiliza el comprobante, las líneas y
// el cobro ya construidos: la base es la autoridad (precio por escala, stock, saldo). Acá solo se orquestan sus
// RPC y se traducen sus errores. Contrato en specs/20261027-100000-ventas-mejoras/spec.md (FR-001…FR-005).

export const MENSAJE_PRODUCTO_NO_ENCONTRADO = 'Producto no encontrado'
export const MENSAJE_CODIGO_INVALIDO = 'El código de barras debe tener 13 dígitos (EAN-13).'
export const MENSAJE_ERROR_ESCANEO = 'No pudimos agregar el producto. Probá de nuevo.'
export const MENSAJE_ERROR_COBRAR = 'La venta se confirmó pero no pudimos registrar el cobro. Probá de nuevo: no se duplica la venta.'
export const ROTULO_BUSCADOR_MOSTRADOR = 'Escaneá el código de barras o buscá por nombre o código web'
export const PLACEHOLDER_BUSCADOR_MOSTRADOR = 'Probá «joy», «MJC-0142» o escaneá'
export const MENSAJE_ERROR_BUSQUEDA = 'No pudimos buscar productos. Probá de nuevo.'
export const mensajeSinCoincidencias = (texto: string): string => `No encontramos productos para «${texto}»`
export const MENSAJE_SIN_CONSUMIDOR_FINAL = 'No hay un cliente «Consumidor final» en tu organización. Pedile a un administrador que lo cree.'

// Aviso de descarte de la venta en curso al cambiar de tienda (Principio VIII).
export const mensajeDescarteVenta = (empresa: string): string =>
  `Cambiaste de tienda: se descartó la venta en curso (${empresa}). Empezá una nueva escaneando un producto.`

export type ProductoEscaneado = { producto_id: string; nombre: string; sku: string | null; codigo_barras: string }

const EAN13 = /^[0-9]{13}$/

export const esEan13 = (codigo: string): boolean => EAN13.test(codigo.trim())

// Un texto de exactamente 13 dígitos es el lector: va por el escaneo exacto sin esperar la lista (D11).
export const esBusquedaPorLector = (texto: string): boolean => esEan13(texto)

export const MINIMO_CARACTERES_BUSQUEDA = 2
export const MAXIMO_CARACTERES_BUSQUEDA = 100

export type EstadoStock = 'disponible' | 'stock_bajo' | 'sin_stock' | 'a_pedido'

export type SugerenciaProducto = {
  producto_id: string
  nombre: string
  sku: string | null
  codigo_web: string | null
  codigo_barras: string | null
  precio_con_iva: number | null
  disponible: number
  estado_stock: EstadoStock
}

// Sugerencias del mostrador por nombre, código web, SKU o código de barras (F-VTA-40). La base exige `ventas` en
// edición en la tienda pedida, aplica el universo (activos de la organización) y devuelve stock y precio con IVA.
export async function buscarProductosMostrador(empresaId: string, texto: string, limite = 8): Promise<SugerenciaProducto[]> {
  const { data, error } = await supabaseClient.rpc('buscar_productos_mostrador', {
    p_empresa_id: empresaId, p_q: texto.trim().slice(0, MAXIMO_CARACTERES_BUSQUEDA), p_limite: limite,
  })
  if (error) throw error
  return ((data ?? []) as Array<Omit<SugerenciaProducto, 'precio_con_iva'> & { precio_con_iva: number | string | null }>).map((fila) => ({
    ...fila,
    precio_con_iva: fila.precio_con_iva === null ? null : Number(fila.precio_con_iva),
  }))
}

export type MarcaStockVista = { texto: string; color: 'success' | 'warning' | 'error' | 'default' }

// Marca de stock de una sugerencia o una línea (D6). `cantidad` es lo que se pide (1 en una sugerencia): si supera el
// disponible la marca es «Hay N». El texto lleva el estado: el color no es el único canal.
export function marcaDeStock(estado: EstadoStock, disponible: number, cantidad = 1): MarcaStockVista {
  if (estado === 'a_pedido') return { texto: 'A pedido', color: 'default' }
  if (disponible <= 0) return { texto: 'Sin stock', color: 'error' }
  if (cantidad > disponible) return { texto: `Hay ${disponible}`, color: 'error' }
  if (estado === 'stock_bajo') return { texto: `Stock bajo · ${disponible}`, color: 'warning' }
  return { texto: `${disponible} disponibles`, color: 'success' }
}

// Resuelve el producto activo de la organización por su EAN-13; `null` si no existe (FR-001).
export async function buscarProductoPorCodigoBarras(codigo: string): Promise<ProductoEscaneado | null> {
  const { data, error } = await supabaseClient.rpc('buscar_producto_por_codigo_barras', { p_codigo_barras: codigo.trim() })
  if (error) throw error
  const filas = (data ?? []) as ProductoEscaneado[]
  return filas[0] ?? null
}

// El cliente «Consumidor final» de la organización (RLS de `clientes`); `null` si no hay (FR-003).
// Con `organizacionId` filtra explícitamente por la organización (no depende solo de la RLS: un superadmin con varias organizaciones a la vista no recibe la ajena).
export async function obtenerConsumidorFinal(organizacionId?: string | null): Promise<string | null> {
  let consulta = supabaseClient
    .schema('dominio').from('clientes')
    .select('id')
    .eq('es_consumidor_final', true)
    .is('archivado_en', null)
  if (organizacionId) consulta = consulta.eq('organizacion_id', organizacionId)
  const { data, error } = await consulta.limit(1)
  if (error) throw error
  return ((data ?? [])[0] as { id: string } | undefined)?.id ?? null
}

// Depósito de salida de la línea que se está agregando. La base lo resuelve y lo guarda (si la línea llega sin
// depósito, usa el principal de la tienda), así que el `deposito_id` que vuelve del comprobante SIEMPRE es el
// real. Por eso la línea nueva usa el depósito que ya usa la venta: si se mandara `null`, el segundo escaneo del
// MISMO producto no encontraría la línea guardada y la duplicaría en vez de incrementarla (FR-002, caso borde de
// la spec: «escanear el mismo código varias veces incrementa la cantidad, no crea duplicados»).
export function depositoParaAgregar(entradas: readonly EntradaLinea[], productoId: string): string | null {
  const delProducto = entradas.find((entrada) => entrada.producto_id === productoId)
  return delProducto?.deposito_id ?? entradas[0]?.deposito_id ?? null
}

// Agrega un producto a la venta en curso (cantidad 1; si ya estaba, incrementa). Si todavía no hay comprobante
// lo crea: factura `borrador`, canal Mostrador, Consumidor final y la empresa indicada (FR-002, FR-003). Los
// precios y totales los calcula la base: se relee el comprobante.
export async function agregarProductoAVenta(
  venta: Comprobante | null,
  empresaId: string,
  clienteId: string,
  productoId: string,
): Promise<Comprobante> {
  let actual = venta
  if (!actual) {
    const creado = await crearComprobante({
      tipo: 'factura',
      empresa_id: empresaId,
      cliente: { id: clienteId, nombre: '', contacto: '' },
      canal: 'mostrador',
      fecha: hoyEnArgentina(),
      valido_hasta: '',
    })
    actual = await obtenerComprobante(creado.id)
  }
  const entradas = aEntradas(actual.lineas)
  const conProducto = conProductoAgregado(entradas, productoId, depositoParaAgregar(entradas, productoId))
  await guardarLineasComprobante(actual.id, conProducto, actual.updated_at)
  return obtenerComprobante(actual.id)
}

// Compara la venta antes y después de un escaneo (FR-017). Cada guardado reprecia TODAS las líneas, así que si entre dos
// escaneos una promoción venció, empezó o cambió de monto, el precio de alguna línea ya cargada cambia. Se compara cada
// línea previa con la misma (producto + depósito): distinto precio cobrado. En el producto recién escaneado la cantidad
// cambió y la escala puede mover el precio sin que haya promoción de por medio: ahí solo cuenta que haya pasado a (o
// dejado de estar en) promoción, o que con promoción en las dos lecturas el monto sea otro.
export function huboCambioDePrecios(antes: Comprobante | null, despues: Comprobante, productoEscaneadoId: string): boolean {
  if (!antes) return false
  return antes.lineas.some((previa) => {
    if (previa.sin_stock || !previa.producto_id) return false
    const actual = despues.lineas.find(
      (linea) => linea.producto_id === previa.producto_id && linea.deposito_id === previa.deposito_id,
    )
    if (!actual) return false
    if (previa.producto_id === productoEscaneadoId) {
      const antesEnPromocion = lineaEnPromocion(previa)
      if (antesEnPromocion !== lineaEnPromocion(actual)) return true
      return antesEnPromocion && previa.precio_unitario !== actual.precio_unitario
    }
    return previa.precio_unitario !== actual.precio_unitario
  })
}

// Tras un `precios_cambiaron` al cobrar (FR-018): la base ya rechazó sin efectos. Se vuelven a guardar las MISMAS líneas
// (cantidades y precios manuales; la base reprecia el resto) y se relee la venta: el total nuevo es el que se cobra.
export async function repreciarVenta(venta: Comprobante): Promise<Comprobante> {
  await guardarLineasComprobante(venta.id, aEntradas(venta.lineas), venta.updated_at)
  return obtenerComprobante(venta.id)
}

export { esPreciosCambiaron }
export { esCambioDeLista } from './ventasConfirmacion'

export function mensajeDeEscaneo(error: unknown): string {
  const e = error as { code?: string; hint?: string; message?: string } | null
  if (e?.code === '22023' && e.hint === 'codigo_barras') return MENSAJE_CODIGO_INVALIDO
  if (e?.code === '42501') return 'No tenés permiso para vender en el mostrador de esta tienda. Puede que tu rol haya cambiado: recargá la página.'
  return mensajeDeErrorComprobante(error, MENSAJE_ERROR_ESCANEO)
}

export const mensajeDeConfirmarVenta = (error: unknown): string => mensajeDeConfirmacion(error)

export const mensajeDeCobroVenta = (error: unknown): string => mensajeDeErrorCobro(error, MENSAJE_ERROR_COBRAR)
