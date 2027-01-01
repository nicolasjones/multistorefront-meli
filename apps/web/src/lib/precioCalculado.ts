import type { SupabaseClient } from '@supabase/supabase-js'
import { mensajeDeErrorBase } from './mensajeErrorBase'

// Precio calculado desde costo y margen (MSF-1074, F-PRE-19). El CÁLCULO es del servidor
// (`previsualizar_precio_producto`, `guardar_precio_calculo`): acá solo se leen los parámetros que la persona
// escribe, se validan en forma y se muestra lo que devuelve la base. Este módulo no repite la fórmula.

export type ModoPrecio = 'calculado' | 'mano'

// Parámetros de la tarjeta «Precio y costo» tal como se editan (texto). El costo y la moneda viven en el formulario del producto.
export type CalculoFormulario = {
  modo: ModoPrecio
  descuento_compra_pct: string
  gastos_adicionales: string
  margen_pct: string
}

export const CALCULO_INICIAL: CalculoFormulario = { modo: 'mano', descuento_compra_pct: '', gastos_adicionales: '', margen_pct: '' }

export type FilaCalculo = {
  modo: ModoPrecio
  descuento_compra_pct: number | string
  gastos_adicionales: number | string
  margen_pct: number | string | null
}

export function aCalculoFormulario(fila: FilaCalculo | null): CalculoFormulario {
  if (!fila) return CALCULO_INICIAL
  const texto = (valor: number | string | null, vacioSiCero = false) => (valor === null || (vacioSiCero && Number(valor) === 0) ? '' : String(Number(valor)))
  return {
    modo: fila.modo === 'calculado' ? 'calculado' : 'mano',
    descuento_compra_pct: texto(fila.descuento_compra_pct, true),
    gastos_adicionales: texto(fila.gastos_adicionales, true),
    margen_pct: texto(fila.margen_pct),
  }
}

export const calculoCambio = (a: CalculoFormulario, b: CalculoFormulario) =>
  (Object.keys(a) as Array<keyof CalculoFormulario>).some((campo) => a[campo] !== b[campo])

const PORCENTAJE = /^\d{1,4}([.,]\d{1,2})?$/
const IMPORTE = /^\d{1,12}([.,]\d{1,2})?$/

// Vacío = sin valor (nulo); `undefined` = texto inválido.
const leer = (texto: string, patron: RegExp): number | null | undefined => {
  const limpio = texto.trim()
  if (limpio === '') return null
  return patron.test(limpio) ? Number(limpio.replace(',', '.')) : undefined
}

export type ErroresCalculo = Partial<Record<'descuento_compra_pct' | 'gastos_adicionales' | 'margen_pct', string>>

export function validarCalculo(calculo: CalculoFormulario): ErroresCalculo {
  const errores: ErroresCalculo = {}
  const descuento = leer(calculo.descuento_compra_pct, PORCENTAJE)
  if (descuento === undefined || (descuento !== null && descuento >= 100)) errores.descuento_compra_pct = 'Ingresá un porcentaje de 0 a menos de 100.'
  if (leer(calculo.gastos_adicionales, IMPORTE) === undefined) errores.gastos_adicionales = 'Ingresá un importe de 0 o más, con hasta 2 decimales.'
  const margen = leer(calculo.margen_pct, PORCENTAJE)
  if (margen === undefined || (margen !== null && margen > 1000)) errores.margen_pct = 'Ingresá un margen de 0 a 1000.'
  return errores
}

// Parámetros para el servidor (`p_parametros` de la vista previa y `p_calculo` de guardar). El costo y la moneda los manda la ficha.
export function aParametrosCalculo(calculo: CalculoFormulario, extra: { costo?: string; moneda?: string; proveedorId?: string; categoriaId?: string | null } = {}) {
  const parametros: Record<string, unknown> = {
    modo: calculo.modo,
    descuento_compra_pct: leer(calculo.descuento_compra_pct, PORCENTAJE) ?? 0,
    gastos_adicionales: leer(calculo.gastos_adicionales, IMPORTE) ?? 0,
    margen_pct: leer(calculo.margen_pct, PORCENTAJE) ?? null,
  }
  const costo = extra.costo === undefined ? null : leer(extra.costo, IMPORTE)
  if (costo !== null && costo !== undefined) parametros.costo = costo
  if (extra.moneda) parametros.moneda = extra.moneda
  if (extra.proveedorId !== undefined) parametros.proveedor_id = extra.proveedorId === '' ? null : extra.proveedorId
  if (extra.categoriaId !== undefined) parametros.categoria_id = extra.categoriaId === '' ? null : extra.categoriaId
  return parametros
}

export type VistaPrevia = {
  calculable: boolean
  motivo: string | null
  precio?: number
  precio_pesos?: number
  moneda?: 'USD' | 'ARS'
  costo?: number | null
  dolar?: number | null
  descuento?: number
  gastos?: number
  margen?: number
  margen_origen?: 'producto' | 'categoria' | null
  margen_categoria_nombre?: string | null
  margen_heredado?: boolean
}

export async function previsualizarPrecio(cliente: SupabaseClient, productoId: string | null, parametros: Record<string, unknown>, signal?: AbortSignal): Promise<VistaPrevia> {
  let consulta = cliente.rpc('previsualizar_precio_producto', { p_producto: productoId, p_parametros: parametros })
  if (signal && typeof consulta.abortSignal === 'function') consulta = consulta.abortSignal(signal)
  const { data, error } = await consulta
  if (error) throw error
  return data as VistaPrevia
}

export const mensajeErrorCalculo = (error: unknown) =>
  mensajeDeErrorBase(error, 'No pudimos calcular el precio. Probá de nuevo.', {
    '22023': 'Revisá los datos de costo y margen.',
    '54000': 'Los datos del cálculo son demasiado grandes.',
  })

// Detalle de «Precio de venta (sin IVA)»: solo los valores que devolvió el servidor.
export function detalleCalculo(vista: VistaPrevia, formato: (n: number) => string): string {
  if (!vista.calculable) return vista.motivo ?? 'No se puede calcular.'
  const partes = [`costo ${formato(vista.costo ?? 0)}`]
  if (vista.dolar) partes.push(`dólar ${formato(vista.dolar)}`)
  if ((vista.descuento ?? 0) > 0) partes.push(`descuento ${vista.descuento} %`)
  if ((vista.gastos ?? 0) > 0) partes.push(`gastos ${formato(vista.gastos ?? 0)}`)
  if (vista.margen_origen === 'categoria') {
    partes.push(`margen ${vista.margen} % ${vista.margen_heredado ? 'heredado de' : 'de la categoría'} ${vista.margen_categoria_nombre ?? ''}`.trim())
  } else {
    partes.push(`margen ${vista.margen} %`)
  }
  return partes.join(' · ')
}

export type MargenCategoria = { categoria_id: string; nombre: string; padre_id: string | null; margen_pct: number | string | null; productos_calculados: number | string }

export async function listarMargenesCategoria(cliente: SupabaseClient): Promise<MargenCategoria[]> {
  const { data, error } = await cliente.rpc('listar_margenes_categoria')
  if (error) throw error
  return (data ?? []) as MargenCategoria[]
}

export async function guardarMargenCategoria(cliente: SupabaseClient, categoriaId: string, margen: number | null): Promise<void> {
  const { error } = await cliente.rpc('guardar_margen_categoria', { p_categoria: categoriaId, p_margen: margen })
  if (error) throw error
}

export const mensajeErrorMargen = (error: unknown) =>
  mensajeDeErrorBase(error, 'No pudimos guardar el margen. Probá de nuevo.', { '22023': 'Ingresá un margen de 0 a 1000, con hasta 2 decimales.' })

export const leerMargen = (texto: string) => leer(texto, PORCENTAJE)
