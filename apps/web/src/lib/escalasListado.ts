import type { SupabaseClient } from '@supabase/supabase-js'
import type { ConceptoEscala } from './conceptosEscala'
import type { EscalaProducto } from './escalasCantidad'

// Vista «Descuentos por cantidad» de Productos (F-PRE-29): una fila por producto y una columna por concepto. La autoridad es la base
// (`listar_escalas_productos`, `contar_escalas_productos`); los valores generales salen del catálogo de conceptos. Sin costo ni margen.

export const TANDA_ESCALAS_LISTADO = 50

export type EscalaPropia = { conceptoId: string; unidadesPropias: number | null; descuentoPropio: number | null }
export type FilaEscalasListado = { productoId: string; sku: string | null; nombre: string; ordenNombre: string; escalas: EscalaPropia[] }
export type ConsultaEscalasListado = { buscar: string; soloPropios: boolean; despues: { orden: string; id: string } | null }
export type ContadoresEscalasListado = { total: number; conPropios: number }

type FilaRpc = {
  producto_id: string
  sku: string | null
  nombre: string
  orden_nombre: string
  escalas: Array<{ concepto_id: string; unidades_propias: number | null; descuento_propio: number | string | null }> | null
}

export async function listarEscalasProductosRpc(
  cliente: Pick<SupabaseClient, 'rpc'>,
  consulta: ConsultaEscalasListado,
  limite = TANDA_ESCALAS_LISTADO,
): Promise<FilaEscalasListado[]> {
  const { data, error } = await cliente.rpc('listar_escalas_productos', {
    p_buscar: consulta.buscar.trim() === '' ? null : consulta.buscar.trim(),
    p_solo_propios: consulta.soloPropios,
    p_despues_orden: consulta.despues?.orden ?? null,
    p_despues_id: consulta.despues?.id ?? null,
    p_limite: limite,
  })
  if (error) throw error
  return ((data ?? []) as FilaRpc[]).map((fila) => ({
    productoId: fila.producto_id,
    sku: fila.sku,
    nombre: fila.nombre,
    ordenNombre: fila.orden_nombre,
    escalas: (fila.escalas ?? []).map((e) => ({
      conceptoId: e.concepto_id,
      unidadesPropias: e.unidades_propias,
      descuentoPropio: e.descuento_propio === null ? null : Number(e.descuento_propio),
    })),
  }))
}

export async function contarEscalasProductosRpc(
  cliente: Pick<SupabaseClient, 'rpc'>,
  consulta: Pick<ConsultaEscalasListado, 'buscar' | 'soloPropios'>,
): Promise<ContadoresEscalasListado> {
  const { data, error } = await cliente.rpc('contar_escalas_productos', {
    p_buscar: consulta.buscar.trim() === '' ? null : consulta.buscar.trim(),
    p_solo_propios: consulta.soloPropios,
  })
  if (error) throw error
  const fila = (Array.isArray(data) ? data[0] : data) as { total: number; con_propios: number } | undefined
  return { total: fila?.total ?? 0, conPropios: fila?.con_propios ?? 0 }
}

export type ValorCelda =
  | { tipo: 'sin_escala' }
  | { tipo: 'propio' | 'general'; unidades: number; descuento: number }

// Lo que rige en la casilla: «—» si el producto no usa el concepto; «propio» si tiene unidades o % propios; si no, el general.
export function valorDeCelda(fila: FilaEscalasListado, concepto: ConceptoEscala): ValorCelda {
  const escala = fila.escalas.find((e) => e.conceptoId === concepto.id)
  if (!escala) return { tipo: 'sin_escala' }
  const propio = escala.unidadesPropias !== null || escala.descuentoPropio !== null
  return {
    tipo: propio ? 'propio' : 'general',
    unidades: escala.unidadesPropias ?? concepto.unidades,
    descuento: escala.descuentoPropio ?? concepto.descuentoPct,
  }
}

export const textoCelda = (valor: ValorCelda): string =>
  valor.tipo === 'sin_escala' ? '—' : `${valor.unidades} u. · ${String(valor.descuento).replace('.', ',')} %`

// Escalas completas del producto (las que devolvió `listar_escalas_producto`) con la del concepto cambiada o quitada. `null` = quitar.
export function conEscalaCambiada(
  actuales: readonly EscalaProducto[],
  concepto: ConceptoEscala,
  nueva: { unidades: string; descuento: string } | null,
): EscalaProducto[] {
  const otras = actuales.filter((e) => e.conceptoId !== concepto.id)
  if (nueva === null) return otras
  return [
    ...otras,
    { conceptoId: concepto.id, concepto: concepto.nombre, unidadesGeneral: concepto.unidades, descuentoGeneral: concepto.descuentoPct, unidades: nueva.unidades, descuento: nueva.descuento },
  ]
}
