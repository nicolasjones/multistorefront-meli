// F-PRV-11: «Traer de una orden…» del ingreso de mercadería. Los tipos espejan las RPC `listar_ordenes_para_ingreso` y
// `lineas_orden_para_ingreso`; la base decide qué órdenes se ven (organización, empresas accesibles, estado emitida).
import { supabaseClient } from './supabase'

// Una orden emitida que se puede traer al ingreso. `proveedor` nulo = la orden no tiene proveedor todavía.
export type OrdenParaIngreso = {
  orden_id: string
  numero: number
  fecha: string
  empresa_id: string
  empresa: string
  proveedor_id: string | null
  proveedor: string | null
  pedido_por_nombre: string | null
  lineas: number
  // Cuántas órdenes emitidas accesibles hay en total (la lista trae como máximo las 100 más recientes).
  total: number
}

export type LineaOrdenParaIngreso = {
  producto_id: string
  sku: string | null
  nombre: string
  cantidad: number
}

export type OrdenConLineas = {
  orden_id: string
  numero: number
  fecha: string
  proveedor_id: string | null
  proveedor: string | null
  // La orden tiene proveedor pero está inactivo: no se precarga y hay que elegir otro.
  proveedor_inactivo?: boolean
  lineas: LineaOrdenParaIngreso[]
  // Productos de la orden que se dieron de baja: no pasan al ingreso.
  omitidos: LineaOrdenParaIngreso[]
}

// La orden que quedó cargada en el formulario (lo que hace falta para validar la fecha y para el mensaje final).
// `conProveedor`: el proveedor del ingreso vino de la orden (si la orden se descarta, ese proveedor también).
export type OrdenCargada = { id: string; numero: number; fecha: string; conProveedor: boolean }

// «Orden 14 · pedida por Emilse» (maqueta); sin «Pedido por» queda solo «Orden 14».
export function etiquetaOrdenParaIngreso(orden: Pick<OrdenParaIngreso, 'numero' | 'pedido_por_nombre'>): string {
  return orden.pedido_por_nombre ? `Orden ${orden.numero} · pedida por ${orden.pedido_por_nombre}` : `Orden ${orden.numero}`
}

// `listar_ordenes_para_ingreso` devuelve las 100 más recientes y el total.
// «Mostramos las 100 más recientes de 140 órdenes.»; null si se ven todas.
export function avisoOrdenesTruncadas(mostradas: number, total: number): string | null {
  return total > mostradas ? `Mostramos las ${mostradas} más recientes de ${total} órdenes.` : null
}

export async function listarOrdenesParaIngreso(empresaId: string | null): Promise<OrdenParaIngreso[]> {
  const { data, error } = await supabaseClient.rpc('listar_ordenes_para_ingreso', { p_empresa: empresaId })
  if (error) throw error
  return (data ?? []) as unknown as OrdenParaIngreso[]
}

export async function lineasOrdenParaIngreso(ordenId: string): Promise<OrdenConLineas> {
  const { data, error } = await supabaseClient.rpc('lineas_orden_para_ingreso', { p_orden: ordenId })
  if (error) throw error
  return data as unknown as OrdenConLineas
}

// F-PRV-12: a quién se le avisó «Llegó tu pedido» de la orden recién recibida (`persona_avisada_orden_compra`). Null si no se
// encoló el aviso (pidió quien recibe, falló, sin acceso, tipo apagado o sin correo) o si la consulta falla: el ingreso ya está
// hecho y el mensaje, entonces, es solo «Orden N recibida».
export async function personaAvisadaDeOrden(ordenId: string): Promise<string | null> {
  try {
    const { data, error } = await supabaseClient.rpc('persona_avisada_orden_compra', { p_orden: ordenId })
    if (error || typeof data !== 'string' || data.trim() === '') return null
    return data.trim()
  } catch {
    return null
  }
}

// «Orden 14 recibida · le avisamos a Emilse que llegó su pedido»; sin persona avisada, solo «Orden 14 recibida».
export function mensajeOrdenRecibida(numero: number, personaAvisada: string | null): string {
  return personaAvisada ? `Orden ${numero} recibida · le avisamos a ${personaAvisada} que llegó su pedido` : `Orden ${numero} recibida`
}

// Texto de la persona para un fallo al traer la orden; el detalle crudo queda en consola.
export function mensajeDeErrorTraerOrden(error: unknown): string {
  console.error('No pudimos traer la orden de compra.', error)
  const codigo = (error as { code?: string } | null)?.code
  const mensaje = String((error as { message?: string } | null)?.message ?? '')
  if (codigo === '22023' && mensaje.includes('ya no está pendiente')) {
    return 'Esa orden ya no está pendiente: otra persona la recibió o la anuló. Elegí otra.'
  }
  if (codigo === '42501') return 'No tenés acceso a esa orden de compra.'
  return 'No pudimos traer la orden. Intentá de nuevo.'
}
