import { supabaseClient } from './supabase'

// Líneas de los comprobantes de venta (F-VTA-06, MSF-295). La autoridad es la base: `guardar_lineas_comprobante`
// reemplaza las líneas en una transacción y CALCULA el precio, la escala y el IVA (el navegador nunca fija un
// precio salvo `precio_manual`, que la base acepta solo con la acción `editar_precio`). Acá solo se arma la lista
// que se envía y se interpreta lo que vuelve. Contrato en docs/ventas-comprobantes.md.

export type EscalaLinea = 'x1' | 'x5' | 'x10' | 'x50'

export type LineaComprobante = {
  id: string
  orden: number
  // Nulos solo en las líneas `sin_stock` (de una reparación de Service): no mueven stock ni tienen producto.
  producto_id: string | null
  descripcion: string
  codigo: string | null
  cantidad: number
  precio_unitario: number
  // Precio normal del cliente (con su escala y su descuento) cuando ganó una promoción de la tienda: es el «tachado».
  // Null = sin promoción. El servidor NO manda `promocion_id` (un rol de ventas sin `productos` no debe recibirlo).
  precio_referencia?: number | null
  escala: EscalaLinea | null
  precio_manual: boolean
  // F-VTA-32: % de descuento del cliente aplicado al neto de escala (0 = ninguno o precio manual).
  descuento_pct?: number
  // F-PRE-27: escala por cantidad que fijó el precio (concepto, unidades desde las que rige y % al vender). Nulos si no se aplicó una escala
  // (precio normal, precio manual) o si la línea es anterior a los descuentos por cantidad.
  escala_concepto?: string | null
  escala_unidades?: number | null
  escala_descuento_pct?: number | null
  // F-PRE-23: % del descuento por total que fijó el precio de la línea (ya topado por el máximo del producto) y precio de lista de la tienda.
  // Nulos si no rigió un tramo o si la línea es anterior al descuento por total.
  total_descuento_pct?: number | null
  precio_lista_unitario?: number | null
  // F-CLI-21 (D12): lista de precios que fijó el precio normal de la línea. El porcentaje es el congelado al cobrar; el nombre es el
  // actual de la lista. Nulos si no rigió una lista (precio manual, propio, escala, sin lista o bandera apagada).
  lista_ajuste_pct?: number | null
  lista_nombre?: string | null
  alicuota_porcentaje: number
  deposito_id: string | null
  deposito: string | null
  a_pedido: boolean
  // F-SVC-13: la línea no mueve stock (confirmar, anular y notas de crédito la saltean). Ausente = false.
  sin_stock?: boolean
  stock: number
  reservado: number
  subtotal_sin_iva: number
  iva: number
}

// Lo que se envía por línea. `precio_manual` null = que lo calcule la base.
export type EntradaLinea = {
  producto_id: string
  cantidad: number
  deposito_id: string | null
  precio_manual: number | null
}

export const CANTIDAD_MAXIMA_LINEA = 99_999
export const PRECIO_MAXIMO_LINEA = 99_999_999.99

export const TEXTO_AYUDA_LINEAS =
  'El precio sale del precio de lista del producto y, si la cantidad alcanza una escala, de su descuento por cantidad (rige el menor). Disp. = stock del depósito elegido menos lo reservado. Al confirmar la factura se descuenta el stock de cada producto; solo los «A pedido» quedan reservados y se descuentan al entregarlos.'
export const ETIQUETA_A_PEDIDO = 'A pedido · no descuenta stock'
export const MENSAJE_SIN_LINEAS = 'Todavía no agregaste productos. Usá «Agregar producto» para empezar.'
export const MENSAJE_CANTIDAD_LINEA = `Ingresá una cantidad entera de 1 a ${CANTIDAD_MAXIMA_LINEA}.`
export const MENSAJE_PRECIO_LINEA = 'Ingresá un precio de cero o más, con hasta dos decimales.'
export const MENSAJE_SIN_PERMISO_PRECIO = 'Tu rol no puede editar precios: el precio sale del precio de lista del producto o de su descuento por cantidad.'

const TEXTO_NO_SE_SUMAN = 'No se suman: en cada línea rige el que más conviene.'
export const ROTULO_PROMOCION = 'Promoción'
export const TEXTO_PRECIO_PROMOCIONAL = 'Precio promocional'
export const TEXTO_PRECIO_ANTERIOR = 'Precio anterior'
export const MENSAJE_PRECIOS_CAMBIARON = 'Los precios cambiaron: revisá el total.'
export const MENSAJE_PRECIOS_CAMBIARON_COBRO = 'Los precios cambiaron: revisá el total y cobrá de nuevo.'
// En el diálogo «Confirmar factura» no se cobra: se vuelve a confirmar (el cobro es un paso posterior).
export const MENSAJE_PRECIOS_CAMBIARON_CONFIRMAR = 'Los precios cambiaron: revisá el total y confirmá de nuevo.'
// F-CLI-21: el rechazo `precios_cambiaron` llega con `details = 'lista_precios'` cuando lo que cambió es la lista de precios del cliente.
export const MENSAJE_LISTA_CAMBIO_CONFIRMAR = 'El precio de la lista cambió: revisá el total y confirmá de nuevo.'
export const MENSAJE_LISTA_CAMBIO_COBRO = 'El precio de la lista cambió: revisá el total y cobrá de nuevo.'
// F-PRE-23 (D12): el rechazo `precios_cambiaron` llega con `details = 'descuento_total'` (el tramo vigente difiere del guardado) o
// `'descuento_maximo'` (el máximo del producto bajó por debajo del % guardado).
export const MENSAJE_DESCUENTO_CAMBIO_CONFIRMAR = 'El descuento por el total de la compra cambió: revisá el total y confirmá de nuevo.'
export const MENSAJE_DESCUENTO_CAMBIO_COBRO = 'El descuento por el total de la compra cambió: revisá el total y cobrá de nuevo.'
export const MENSAJE_ERROR_ACTUALIZAR_PRECIOS = 'No pudimos actualizar los precios. Probá de nuevo.'

// La línea cobra una promoción de la tienda (F-2, FR-016): el servidor guardó el precio normal como referencia.
// Un precio manual nunca lleva promoción; las líneas `sin_stock` (Service) tampoco.
export const lineaEnPromocion = (linea: Pick<LineaComprobante, 'precio_referencia' | 'precio_manual' | 'sin_stock'>): boolean =>
  !linea.precio_manual && !linea.sin_stock && typeof linea.precio_referencia === 'number'

const formatoPorcentajeLista = new Intl.NumberFormat('es-AR', { minimumFractionDigits: 0, maximumFractionDigits: 2 })

// «Lista: Revendedores −20 %» (CA-CLI-21-9). Null cuando la línea no la fijó una lista: nada nuevo en pantalla.
export function marcaListaLinea(
  linea: Pick<LineaComprobante, 'lista_ajuste_pct' | 'lista_nombre' | 'precio_manual' | 'sin_stock' | 'precio_referencia'>,
): string | null {
  if (linea.precio_manual || linea.sin_stock) return null
  if (typeof linea.lista_ajuste_pct !== 'number' || !linea.lista_nombre) return null
  const signo = linea.lista_ajuste_pct > 0 ? '+' : linea.lista_ajuste_pct < 0 ? '\u2212' : ''
  const marca = `Lista: ${linea.lista_nombre} ${signo}${formatoPorcentajeLista.format(Math.abs(linea.lista_ajuste_pct))} %`
  // Cuando gana la promoción la lista solo explica la referencia: se aclara para no confundir.
  return lineaEnPromocion(linea) ? `${marca} (rige la promoción)` : marca
}

const formatoPorcentajeEscala = new Intl.NumberFormat('es-AR', { maximumFractionDigits: 9 })

// «Caja −10 %»: el concepto y el % con los que se vendió la línea (F-PRE-27).
export const rotuloDescuentoPorCantidad = (linea: Pick<LineaComprobante, 'escala_concepto' | 'escala_descuento_pct'>) =>
  linea.escala_concepto
    ? `${linea.escala_concepto} \u2212${formatoPorcentajeEscala.format(Number(linea.escala_descuento_pct ?? 0))} %`
    : null

// «Por monto −5 %» (y «(tope del producto)» si el máximo del producto frenó el % del tramo): lo que el servidor guardó en la línea (F-PRE-23).
// `tramoPct` es el % del tramo del encabezado: si el de la línea es menor, lo frenó el máximo. Null si el tramo no fijó el precio.
export function marcaTotalLinea(
  linea: Pick<LineaComprobante, 'total_descuento_pct' | 'precio_manual' | 'sin_stock' | 'precio_referencia'>,
  tramoPct?: number | null,
): string | null {
  if (linea.precio_manual || linea.sin_stock || lineaEnPromocion(linea)) return null
  const pct = Number(linea.total_descuento_pct)
  if (!Number.isFinite(pct) || pct <= 0) return null
  const tope = typeof tramoPct === 'number' && pct < tramoPct ? ' (tope del producto)' : ''
  return `Por monto \u2212${formatoPorcentajeLista.format(pct)} %${tope}`
}

// La frase sobre la tabla (F-PRE-23): «Total de la compra con IVA: $ X → tramo del N %.» o «La compra no llega al primer tramo.».
// Null cuando el comprobante no guardó el total (tienda sin descuento por total o comprobante anterior): no se muestra nada.
export function fraseTotalCompra(
  comprobante: { total_referencia_con_iva?: number | null; total_tramo_pct?: number | null },
  formatearPesos: (valor: number) => string,
): string | null {
  const total = comprobante.total_referencia_con_iva
  if (typeof total !== 'number') return null
  const pct = comprobante.total_tramo_pct
  return typeof pct === 'number'
    ? `Total de la compra con IVA: ${formatearPesos(total)} \u2192 tramo del ${formatoPorcentajeLista.format(pct)} %.`
    : 'La compra no llega al primer tramo.'
}

const redondearCentavos = (valor: number) => Math.round((valor + Number.EPSILON) * 100) / 100

// Ahorro sobre el precio normal (F-PRE-24, D32): suma de (precio de lista de la tienda − precio cobrado) × cantidad de las líneas de catálogo, que
// junta lo que dieron la escala, el tramo, la lista del cliente y la promoción. Todo sale de lo que el servidor guardó en cada línea: no se recalcula
// ningún precio. `conIva` multiplica cada línea por su alícuota (consumidor final). Null si ninguna línea guardó su precio de lista (tienda sin
// descuento por total, bandera apagada o comprobante anterior): no hay frase. El ahorro es por línea: cada una aporta max(0, …), así que una línea con recargo no resta el ahorro de las demás.
export function ahorroSobrePrecioNormal(
  lineas: readonly Pick<LineaComprobante, 'cantidad' | 'precio_unitario' | 'precio_lista_unitario' | 'alicuota_porcentaje' | 'precio_manual' | 'sin_stock'>[],
  conIva: boolean,
): number | null {
  let hay = false
  let total = 0
  for (const linea of lineas) {
    if (linea.precio_manual || linea.sin_stock || typeof linea.precio_lista_unitario !== 'number') continue
    hay = true
    const factor = conIva ? 1 + Number(linea.alicuota_porcentaje ?? 0) / 100 : 1
    total += Math.max(0, redondearCentavos((linea.precio_lista_unitario - linea.precio_unitario) * linea.cantidad * factor))
  }
  return hay ? redondearCentavos(total) : null
}

// Cierre de la frase sobre la tabla (prototipo `VentasComprobante`): el consumidor final ve el ahorro con IVA y sin sufijo; el resto, sin IVA y con « + IVA».
export function fraseAhorroCompra(
  lineas: Parameters<typeof ahorroSobrePrecioNormal>[0],
  consumidorFinal: boolean,
  formatearPesos: (valor: number) => string,
): string | null {
  const ahorro = ahorroSobrePrecioNormal(lineas, consumidorFinal)
  if (ahorro === null) return null
  return `Ahorro sobre el precio normal: ${formatearPesos(ahorro)}${consumidorFinal ? '' : ' + IVA'}, contando escalas, total de la compra, lista del cliente y promociones. ${TEXTO_NO_SE_SUMAN}`
}

// Texto de ayuda bajo los datos del cliente (`cliHelp` del prototipo).
export const textoAyudaCliente = (tipo?: 'minorista' | 'mayorista' | null): string =>
  tipo === 'mayorista'
    ? 'Cliente mayorista: rige el descuento que más conviene.'
    : 'Cada línea usa el precio que más conviene: por cantidad de unidades, por el total de la compra o en promoción.'

export const rotuloEscalaLinea = (
  linea: Pick<LineaComprobante, 'escala' | 'precio_manual' | 'descuento_pct' | 'precio_referencia' | 'sin_stock' | 'escala_concepto' | 'escala_descuento_pct'>,
) =>
  linea.precio_manual
    ? 'precio manual'
    : lineaEnPromocion(linea)
      ? 'promoción'
      : linea.escala_concepto
      ? (rotuloDescuentoPorCantidad(linea) as string)
      : linea.descuento_pct
      ? `escala ${linea.escala} · ${linea.descuento_pct} % de descuento`
      : `escala ${linea.escala}`

// Disponible = stock del depósito menos lo reservado (FR-017); nunca negativo.
export const disponibleDeLinea = (linea: Pick<LineaComprobante, 'stock' | 'reservado'>) => Math.max(0, linea.stock - linea.reservado)

// Faltante (FR-018): una cantidad mayor al disponible. Los productos «A pedido» no descuentan stock: no hay faltante.
export const hayFaltante = (linea: Pick<LineaComprobante, 'a_pedido' | 'sin_stock' | 'cantidad' | 'stock' | 'reservado'>) =>
  !linea.a_pedido && !linea.sin_stock && linea.cantidad > disponibleDeLinea(linea)

export function mensajeFaltante(linea: Pick<LineaComprobante, 'cantidad' | 'stock' | 'reservado' | 'deposito'>): string {
  return `Hay ${disponibleDeLinea(linea)} disponibles en ${linea.deposito ?? 'el depósito'} y la línea pide ${linea.cantidad}. Para confirmar la factura elegí otro depósito o bajá la cantidad.`
}

export function parsearCantidadLinea(texto: string): number | null {
  const limpio = texto.trim()
  if (!/^\d{1,5}$/.test(limpio)) return null
  const valor = Number(limpio)
  return valor >= 1 && valor <= CANTIDAD_MAXIMA_LINEA ? valor : null
}

// Vacío = quitar el precio manual (vuelve el de la escala): devuelve null. Inválido: `undefined`.
export function parsearPrecioLinea(texto: string): number | null | undefined {
  const limpio = texto.trim()
  if (limpio === '') return null
  if (!/^\d{1,8}([.,]\d{1,2})?$/.test(limpio)) return undefined
  const valor = Number(limpio.replace(',', '.'))
  return valor <= PRECIO_MAXIMO_LINEA ? valor : undefined
}

// --- Edición de la lista (puras: devuelven una lista nueva para enviar) ---

// Las líneas `sin_stock` (de Service) no se editan en Ventas y no se envían: la base las conserva al guardar.
export function aEntradas(lineas: readonly LineaComprobante[]): EntradaLinea[] {
  return lineas.filter((linea) => !linea.sin_stock).map((linea) => ({
    producto_id: linea.producto_id as string,
    cantidad: linea.cantidad,
    deposito_id: linea.deposito_id,
    precio_manual: linea.precio_manual ? linea.precio_unitario : null,
  }))
}

// Posición de una línea de la lista completa dentro de las entradas que se envían (sin las `sin_stock`).
export const indiceEnEntradas = (lineas: readonly LineaComprobante[], indice: number): number =>
  lineas.slice(0, indice).filter((linea) => !linea.sin_stock).length

// Agregar el mismo producto desde el mismo depósito suma una unidad a la línea existente en vez de duplicarla.
export function conProductoAgregado(entradas: readonly EntradaLinea[], productoId: string, depositoId: string | null): EntradaLinea[] {
  const indice = entradas.findIndex(
    (entrada) => entrada.producto_id === productoId && entrada.deposito_id === depositoId && entrada.precio_manual === null,
  )
  if (indice >= 0) {
    return entradas.map((entrada, i) => (i === indice ? { ...entrada, cantidad: Math.min(entrada.cantidad + 1, CANTIDAD_MAXIMA_LINEA) } : entrada))
  }
  return [...entradas, { producto_id: productoId, cantidad: 1, deposito_id: depositoId, precio_manual: null }]
}

export const conCambio = (entradas: readonly EntradaLinea[], indice: number, cambio: Partial<EntradaLinea>): EntradaLinea[] =>
  entradas.map((entrada, i) => (i === indice ? { ...entrada, ...cambio } : entrada))

export const sinLinea = (entradas: readonly EntradaLinea[], indice: number): EntradaLinea[] => entradas.filter((_, i) => i !== indice)

// --- Base ---

function numero(valor: unknown): number {
  return Number(valor ?? 0)
}

export function aLineas(dato: unknown): LineaComprobante[] {
  if (!Array.isArray(dato)) return []
  return dato.map((bruto) => {
    // `promocion_id` y `lista_precio_id` nunca se conservan en el cliente (el servidor no los manda; si llegaran, se descartan).
    const { promocion_id: _promocionId, lista_precio_id: _listaId, ...linea } = bruto as Record<string, unknown>
    return {
      ...(linea as unknown as LineaComprobante),
      cantidad: numero(linea.cantidad),
      precio_unitario: numero(linea.precio_unitario),
      precio_referencia: linea.precio_referencia === null || linea.precio_referencia === undefined ? null : numero(linea.precio_referencia),
      lista_ajuste_pct: linea.lista_ajuste_pct === null || linea.lista_ajuste_pct === undefined ? null : numero(linea.lista_ajuste_pct),
      lista_nombre: typeof linea.lista_nombre === 'string' ? linea.lista_nombre : null,
      total_descuento_pct: linea.total_descuento_pct === null || linea.total_descuento_pct === undefined ? null : numero(linea.total_descuento_pct),
      precio_lista_unitario: linea.precio_lista_unitario === null || linea.precio_lista_unitario === undefined ? null : numero(linea.precio_lista_unitario),
      alicuota_porcentaje: numero(linea.alicuota_porcentaje),
      stock: numero(linea.stock),
      reservado: numero(linea.reservado),
      sin_stock: Boolean(linea.sin_stock),
      subtotal_sin_iva: numero(linea.subtotal_sin_iva),
      iva: numero(linea.iva),
    }
  })
}

// Reemplaza todas las líneas del comprobante. Quien llama relee el comprobante después (los precios, la escala y
// los totales los calcula la base). `actualizadoEn` es el bloqueo optimista: un cambio ajeno da PT412 (antes 40001).
export async function guardarLineasComprobante(comprobanteId: string, entradas: readonly EntradaLinea[], actualizadoEn: string): Promise<void> {
  const { error } = await supabaseClient.rpc('guardar_lineas_comprobante', {
    p_id: comprobanteId,
    p_lineas: entradas,
    p_actualizado_en: actualizadoEn,
  })
  if (error) throw error
}

// Stock vendible de un producto en un depósito (existencias − reservado). null si no es de la organización.
export async function disponibleParaVenta(productoId: string, depositoId: string): Promise<number | null> {
  const { data, error } = await supabaseClient.rpc('disponible_para_venta', { p_producto_id: productoId, p_deposito_id: depositoId })
  if (error) throw error
  return data === null || data === undefined ? null : Number(data)
}
