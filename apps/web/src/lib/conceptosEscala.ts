import type { SupabaseClient } from '@supabase/supabase-js'

// Conceptos de escala (F-PRE-26): catálogo de la organización con nombre, unidades y % general. La autoridad de las reglas es la base;
// acá se valida lo mismo para avisar antes de llamar.

export type ConceptoEscala = {
  id: string
  nombre: string
  unidades: number
  descuentoPct: number
  // Cuántos productos lo usan: con uso no se elimina ni cambian sus valores generales.
  enUso: number
}

type ConceptoEscalaRpc = { id: string; nombre: string; unidades: number; descuento_pct: number | string; en_uso: number }
type ErrorServidor = { code?: string; message?: string; hint?: string } | null | undefined

export const UNIDADES_MAXIMAS = 100000
export const MENSAJE_SIN_PERMISO_CONCEPTOS = 'Tu rol no puede cambiar los conceptos de escala.'
export const MENSAJE_ERROR_CONCEPTOS = 'No pudimos guardar el concepto. Probá de nuevo.'
export const MENSAJE_CONCEPTO_EN_USO = 'En uso: al cambiar unidades o % te avisamos qué pasa con los productos.'
export const MENSAJE_CONFLICTO_CONCEPTO = 'El concepto cambió mientras mirabas el aviso: cerralo y tocá «Listo» otra vez.'
export const LIMITE_PRODUCTOS_ELEGIDOS = 200

const aConcepto = (fila: ConceptoEscalaRpc): ConceptoEscala => ({
  id: fila.id,
  nombre: fila.nombre,
  unidades: fila.unidades,
  descuentoPct: Number(fila.descuento_pct),
  enUso: fila.en_uso,
})

// Texto escrito (con coma o punto) → número, o null si no es un número válido.
export function parsearNumero(texto: string): number | null {
  const limpio = texto.trim().replace(',', '.')
  if (!/^\d+(\.\d+)?$/.test(limpio)) return null
  return Number(limpio)
}

export function formatearPct(valor: number): string {
  return String(valor).replace('.', ',')
}

export type DatosConcepto = { nombre: string; unidades: number; descuentoPct: number }
export type ValidacionConcepto = { ok: true; datos: DatosConcepto } | { ok: false; mensaje: string }

// Reglas de RF-PRE-26-1/2 y CA-PRE-26-3: nombre no vacío ni repetido (sin distinguir mayúsculas ni espacios sobrantes), unidades de
// 2 o más y % de 0 a menos de 100. `ignorarId` deja afuera al concepto que se está editando de la comprobación de nombre.
export function validarConcepto(nombre: string, unidades: string, pct: string, existentes: readonly ConceptoEscala[], ignorarId: string | null = null): ValidacionConcepto {
  const nombreLimpio = nombre.trim()
  if (nombreLimpio === '') return { ok: false, mensaje: 'Escribí un nombre para el concepto.' }
  if (nombreLimpio.length > 60) return { ok: false, mensaje: 'El nombre admite hasta 60 caracteres.' }
  if (existentes.some((c) => c.id !== ignorarId && c.nombre.trim().toLowerCase() === nombreLimpio.toLowerCase())) {
    return { ok: false, mensaje: 'Ya existe un concepto con ese nombre.' }
  }
  const u = parsearNumero(unidades)
  if (u === null || !Number.isInteger(u) || u < 2 || u > UNIDADES_MAXIMAS) {
    return { ok: false, mensaje: 'Las unidades tienen que ser 2 o más.' }
  }
  const p = parsearNumero(pct)
  if (p === null || p >= 100 || (pct.trim().replace(',', '.').split('.')[1]?.length ?? 0) > 9) {
    return { ok: false, mensaje: 'El descuento tiene que ser de 0 a menos de 100 %.' }
  }
  return { ok: true, datos: { nombre: nombreLimpio, unidades: u, descuentoPct: p } }
}

export function mensajeDeErrorConcepto(error: ErrorServidor): string {
  if (error?.code === '42501') return MENSAJE_SIN_PERMISO_CONCEPTOS
  if (error?.code === '40001') return MENSAJE_CONFLICTO_CONCEPTO
  const mensaje = error?.message?.trim()
  const choqueDeUnidades = error?.code === '23505' && error?.hint === 'unidades_repetidas'
  return mensaje && (error?.code === '22023' || error?.code === 'PT404' || choqueDeUnidades) ? mensaje : MENSAJE_ERROR_CONCEPTOS
}

export async function listarConceptosEscalaRpc(cliente: SupabaseClient): Promise<ConceptoEscala[]> {
  const { data, error } = await cliente.rpc('listar_conceptos_escala')
  if (error) throw error
  return ((data ?? []) as ConceptoEscalaRpc[]).map(aConcepto)
}

export async function guardarConceptoEscalaRpc(cliente: SupabaseClient, id: string | null, datos: DatosConcepto): Promise<string> {
  const { data, error } = await cliente.rpc('guardar_concepto_escala', {
    p_id: id,
    p_nombre: datos.nombre,
    p_unidades: datos.unidades,
    p_descuento_pct: datos.descuentoPct,
  })
  if (error) throw error
  return data as string
}

export async function eliminarConceptoEscalaRpc(cliente: SupabaseClient, id: string): Promise<void> {
  const { error } = await cliente.rpc('eliminar_concepto_escala', { p_id: id })
  if (error) throw error
}

// ----------------------------------------------------------------------------
// Aviso al cambiar un valor general (F-PRE-28)
// ----------------------------------------------------------------------------

export type ModoCambioConcepto = 'dejar' | 'todos' | 'elegidos'

// Cuántos productos usan el general y cambian (`usan`), cuántos tienen valores propios del campo que cambia (`propios`) y la versión del
// concepto que se leyó (se devuelve al aplicar: si otra persona lo editó en el medio, el servidor responde conflicto).
export type ImpactoConcepto = { usan: number; propios: number; actualizadoEn: string }

export type FilaImpacto = {
  productoId: string
  sku: string
  nombre: string
  hoyUnidades: number
  hoyUnidadesPropias: boolean
  hoyDescuento: number
  hoyDescuentoPropio: boolean
  quedariaUnidades: number
  quedariaDescuento: number
}

type ImpactoRpc = { usan: number; propios: number; concepto_updated_at: string }
type FilaImpactoRpc = {
  producto_id: string; sku: string; nombre: string
  hoy_unidades: number; hoy_unidades_propias: boolean; hoy_descuento: number | string; hoy_descuento_propio: boolean
  quedaria_unidades: number; quedaria_descuento: number | string
}

export const TANDA_IMPACTO = 50

// Qué campos cambian respecto del concepto de hoy.
export const camposQueCambian = (concepto: Pick<ConceptoEscala, 'unidades' | 'descuentoPct'>, datos: DatosConcepto) => ({
  unidades: datos.unidades !== concepto.unidades,
  descuento: datos.descuentoPct !== concepto.descuentoPct,
})

// «Caja cambia: 10 → 12 unidades y 10 → 12 %» (ProductoEditar.dc.html).
export function tituloAviso(concepto: ConceptoEscala, datos: DatosConcepto): string {
  const cambia = camposQueCambian(concepto, datos)
  const partes = [
    cambia.unidades ? `${concepto.unidades} → ${datos.unidades} unidades` : '',
    cambia.descuento ? `${formatearPct(concepto.descuentoPct)} → ${formatearPct(datos.descuentoPct)} %` : '',
  ].filter(Boolean)
  return `${concepto.nombre} cambia: ${partes.join(' y ')}`
}

// «12 u. · 8 %», con «(general)» si el valor no es propio del producto.
export const valorEscala = (unidades: number, unidadesPropias: boolean, descuento: number, descuentoPropio: boolean): string =>
  `${unidades} u.${unidadesPropias ? '' : ' (general)'} · ${formatearPct(descuento)} %${descuentoPropio ? '' : ' (general)'}`

export async function contarImpactoConceptoRpc(cliente: SupabaseClient, id: string, datos: DatosConcepto): Promise<ImpactoConcepto> {
  const { data, error } = await cliente.rpc('contar_impacto_concepto', { p_concepto: id, p_unidades: datos.unidades, p_descuento_pct: datos.descuentoPct })
  if (error) throw error
  const fila = ((data ?? []) as ImpactoRpc[])[0]
  if (!fila) throw new Error('Sin respuesta al contar el impacto del concepto')
  return { usan: fila.usan, propios: fila.propios, actualizadoEn: fila.concepto_updated_at }
}

export async function listarImpactoConceptoRpc(
  cliente: SupabaseClient, id: string, datos: DatosConcepto, buscar: string, despues: string | null,
): Promise<FilaImpacto[]> {
  const { data, error } = await cliente.rpc('listar_impacto_concepto', {
    p_concepto: id, p_unidades: datos.unidades, p_descuento_pct: datos.descuentoPct,
    p_buscar: buscar.trim() === '' ? null : buscar.trim(), p_despues: despues, p_limite: TANDA_IMPACTO,
  })
  if (error) throw error
  return ((data ?? []) as FilaImpactoRpc[]).map((fila) => ({
    productoId: fila.producto_id, sku: fila.sku, nombre: fila.nombre,
    hoyUnidades: fila.hoy_unidades, hoyUnidadesPropias: fila.hoy_unidades_propias,
    hoyDescuento: Number(fila.hoy_descuento), hoyDescuentoPropio: fila.hoy_descuento_propio,
    quedariaUnidades: fila.quedaria_unidades, quedariaDescuento: Number(fila.quedaria_descuento),
  }))
}

export async function aplicarCambioConceptoRpc(
  cliente: SupabaseClient, id: string, datos: DatosConcepto, actualizadoEn: string, modo: ModoCambioConcepto, productos: readonly string[],
): Promise<void> {
  const { error } = await cliente.rpc('aplicar_cambio_concepto', {
    p_concepto: id, p_nombre: datos.nombre, p_unidades: datos.unidades, p_descuento_pct: datos.descuentoPct,
    p_updated_at: actualizadoEn, p_modo: modo, p_productos: modo === 'elegidos' ? [...productos] : null,
  })
  if (error) throw error
}
