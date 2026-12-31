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
export const MENSAJE_CONCEPTO_EN_USO = 'En uso: por ahora solo se puede cambiar el nombre.'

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
  const mensaje = error?.message?.trim()
  return mensaje && (error?.code === '22023' || error?.code === 'PT404') ? mensaje : MENSAJE_ERROR_CONCEPTOS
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
