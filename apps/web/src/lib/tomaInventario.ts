import { supabaseClient } from './supabase'
import { fechaDeHoy, mensajeDeErrorStock, parsearCantidad } from './stock'

// Toma de inventario (F-STK-11, MSF-415). La regla vive en la RPC `confirmar_toma_inventario`
// (migraciones 20261202130100_stock_confirmar_toma.sql y 20270507210000_toma_inventario_elegir_deposito.sql); acá se espejan solo la validación y el
// rotulado (la autoridad es la base: RLS, nivel de la sección Stock y el depósito por defecto).

export const MENSAJE_TOMA_CONFIRMADA = 'Toma de inventario confirmada'

// Valor del selector para los productos activos que no tienen categoría.
export const SIN_CATEGORIA = 'sin-categoria'

export type FilaToma = {
  producto_id: string
  nombre: string
  sku: string | null
  // Stock del depósito elegido para la toma (por defecto, el principal).
  sistema: number
}

export type ItemToma = { producto: string; contado: number }

export type AjusteToma = { producto: string; diferencia: number; saldo: number; movimiento_id: string }

export type EstadoContado = { estado: 'vacio' } | { estado: 'invalido' } | { estado: 'ok'; valor: number }

// Campo vacío = no se toca el producto; entero de cero o más = contado; cualquier otra cosa es inválida.
export function leerContado(texto: string | undefined): EstadoContado {
  const limpio = (texto ?? '').trim()
  if (limpio === '') return { estado: 'vacio' }
  const valor = parsearCantidad(limpio)
  return valor === null ? { estado: 'invalido' } : { estado: 'ok', valor }
}

// Diferencia (contado − sistema) con la que se rotula la fila; null mientras no haya un contado válido.
export function diferenciaToma(sistema: number, texto: string | undefined): number | null {
  const contado = leerContado(texto)
  return contado.estado === 'ok' ? contado.valor - sistema : null
}

export function rotularDiferencia(diferencia: number): string {
  return diferencia > 0 ? `+${diferencia}` : String(diferencia)
}

export const ERROR_CONTADO = 'Ingresá un entero de cero o más.'

// Errores por producto (id → mensaje) de los contados con un valor inválido.
export function validarToma(contados: Readonly<Record<string, string>>): Record<string, string> {
  const errores: Record<string, string> = {}
  for (const [producto, texto] of Object.entries(contados)) {
    if (leerContado(texto).estado === 'invalido') errores[producto] = ERROR_CONTADO
  }
  return errores
}

// Ítems a enviar: solo los productos de la tabla con un contado válido (los vacíos no se tocan).
export function armarItemsToma(filas: readonly FilaToma[], contados: Readonly<Record<string, string>>): ItemToma[] {
  return filas.flatMap((fila) => {
    const contado = leerContado(contados[fila.producto_id])
    return contado.estado === 'ok' ? [{ producto: fila.producto_id, contado: contado.valor }] : []
  })
}

// `depositoId` null = depósito por defecto (la base lo resuelve); con id, la RPC exige que sea de la organización y esté activo.
export async function confirmarToma(items: readonly ItemToma[], depositoId: string | null = null): Promise<AjusteToma[]> {
  const { data, error } = await supabaseClient.rpc('confirmar_toma_inventario', {
    p_items: items,
    p_fecha: fechaDeHoy(),
    p_deposito_id: depositoId,
  })
  if (error) throw error
  return ((data ?? []) as AjusteToma[]).map((fila) => ({
    producto: fila.producto,
    diferencia: Number(fila.diferencia),
    saldo: Number(fila.saldo),
    movimiento_id: fila.movimiento_id,
  }))
}

// Rechazos de la RPC que vienen en castellano y son seguros de mostrar tal cual.
const MENSAJES_DE_LA_BASE: ReadonlySet<string> = new Set([
  'El motivo «Toma de inventario» no está disponible: activalo desde Motivos',
  'No encontramos ese producto',
  'La toma admite hasta 1000 productos por confirmación',
  'No encontramos ese depósito',
  'El depósito está inactivo y no admite movimientos',
])

export function mensajeDeErrorToma(error: unknown, porDefecto: string): string {
  const mensaje = (error as { message?: string } | null)?.message
  if (mensaje && MENSAJES_DE_LA_BASE.has(mensaje)) {
    console.error(porDefecto, error)
    return mensaje
  }
  return mensajeDeErrorStock(error, porDefecto)
}
