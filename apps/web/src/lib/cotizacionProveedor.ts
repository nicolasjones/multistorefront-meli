import type { SupabaseClient } from '@supabase/supabase-js'
import { formatearCotizacion, parsearCotizacion } from './cotizacion'

// Cotización por proveedor (MSF-1070, F-PRE-16; CotizacionProveedor.dc.html). La autoridad es la base: las RPC
// `guardar_tipo_dolar`, `cambiar_estado_tipo_dolar`, `eliminar_tipo_dolar`, `listar_tipos_dolar`,
// `asignar_dolar_proveedor` y `listar_proveedores_dolar` validan, bloquean y auditan. Acá solo se espeja la
// validación para dar feedback mientras se escribe, se tipan las RPC a mano (todavía no están en los tipos
// generados) y se muestran los errores del servidor, que llegan en castellano, tal cual.

export type MonedaCosto = 'USD' | 'ARS'
export type ModoDolar = 'general' | 'tipo' | 'propio'

export const NOMBRES_RESERVADOS = ['general', 'propio'] as const
export const VALOR_MINIMO_TIPO = 1
export const VALOR_MAXIMO_TIPO = 1_000_000

export const ROTULO_SIN_APLICAR = 'Todavía no se aplica a los precios'
export const AVISO_CAMBIO_MONEDA = 'Al cambiar la moneda, los costos ya cargados no se convierten solos: hay que cargar los nuevos.'
export const AVISO_MONEDA_PESOS = 'En pesos no se usa ningún dólar. El costo cambia solo cuando se carga uno nuevo, en la ficha del producto o con la lista del proveedor.'
export const MENSAJE_VALOR_PROPIO_INVALIDO = 'Cargá un valor propio mayor que cero.'
export const MENSAJE_ERROR_GENERICO = 'No pudimos guardar el cambio. Intentá de nuevo.'
export const MENSAJE_SIN_PERMISO = 'Tu rol no puede modificar los tipos de dólar.'
export const MENSAJE_SIN_PERMISO_ASIGNAR = 'Tu rol no puede cambiar la moneda ni el dólar de un proveedor.'

export type TipoDolar = {
  id: string
  nombre: string
  valor: number
  activo: boolean
  proveedoresUsan: number
  tieneHistorial: boolean
}

export type ProveedorDolar = {
  proveedorId: string
  nombre: string
  monedaCosto: MonedaCosto
  dolarModo: ModoDolar | null
  tipoDolarId: string | null
  tipoDolarNombre: string | null
  // Dólar efectivo del proveedor; null en pesos o cuando el General varía por empresa.
  valor: number | null
  productos: number
}

type TipoDolarRpc = {
  id: string
  nombre: string
  valor: number | string
  activo: boolean
  proveedores_usan: number | string
  tiene_historial: boolean
}

type ProveedorDolarRpc = {
  proveedor_id: string
  nombre: string
  moneda_costo: MonedaCosto
  dolar_modo: ModoDolar | null
  tipo_dolar_id: string | null
  tipo_dolar_nombre: string | null
  valor: number | string | null
  productos: number | string
}

export type ErrorServidor = { code?: string; message?: string; details?: string | null; hint?: string | null } | null | undefined

const aNumeroONulo = (valor: number | string | null | undefined) => (valor === null || valor === undefined ? null : Number(valor))

export function aTipoDolar(fila: TipoDolarRpc): TipoDolar {
  return {
    id: fila.id,
    nombre: fila.nombre,
    valor: Number(fila.valor),
    activo: fila.activo,
    proveedoresUsan: Number(fila.proveedores_usan),
    tieneHistorial: fila.tiene_historial,
  }
}

export function aProveedorDolar(fila: ProveedorDolarRpc): ProveedorDolar {
  return {
    proveedorId: fila.proveedor_id,
    nombre: fila.nombre,
    monedaCosto: fila.moneda_costo,
    dolarModo: fila.dolar_modo,
    tipoDolarId: fila.tipo_dolar_id,
    tipoDolarNombre: fila.tipo_dolar_nombre,
    valor: aNumeroONulo(fila.valor),
    productos: Number(fila.productos),
  }
}

// «$ 1.465» como el prototipo.
export const formatearDolar = (valor: number) => formatearCotizacion(valor)

// Columna `Usa`: «General», el nombre del tipo, «Propio» o «No aplica» (en pesos no se usa dólar).
export function textoUsaDolar(proveedor: ProveedorDolar): string {
  if (proveedor.monedaCosto === 'ARS') return 'No aplica'
  if (proveedor.dolarModo === 'propio') return 'Propio'
  if (proveedor.dolarModo === 'tipo') return proveedor.tipoDolarNombre ?? 'Tipo de dólar'
  return 'General'
}

// Columna `Cotización`: «—» en pesos; el General de una empresa que no está elegida varía por empresa.
export function textoCotizacionProveedor(proveedor: ProveedorDolar, variaPorEmpresa = false, valorGeneral: number | null = null): string {
  if (proveedor.monedaCosto === 'ARS') return '—'
  if (proveedor.valor === null) {
    if ((proveedor.dolarModo ?? 'general') !== 'general') return '—'
    if (variaPorEmpresa) return 'Varía por empresa'
    return valorGeneral === null ? '—' : formatearDolar(valorGeneral)
  }
  return formatearDolar(proveedor.valor)
}

export const textoProveedoresUsan = (cantidad: number) => `${cantidad} proveedor(es) lo usan`

// Valor de un tipo: número mayor que cero, de 1 a 1.000.000 (R4, D8). null si no es válido.
export function parsearValorTipo(texto: string): number | null {
  const valor = parsearCotizacion(texto)
  return valor !== null && valor >= VALOR_MINIMO_TIPO && valor <= VALOR_MAXIMO_TIPO ? valor : null
}

export type ValidacionTipo = { ok: true; nombre: string; valor: number } | { ok: false; mensaje: string }

// Espejo de R4 para el formulario «+ Nuevo tipo de dólar»; la base lo vuelve a exigir.
export function validarTipoDolar(nombre: string, textoValor: string, existentes: ReadonlyArray<Pick<TipoDolar, 'nombre'>> = []): ValidacionTipo {
  const limpio = nombre.trim()
  if (limpio === '') return { ok: false, mensaje: 'Escribí un nombre para el tipo de dólar.' }
  const minuscula = limpio.toLocaleLowerCase('es-AR')
  if ((NOMBRES_RESERVADOS as ReadonlyArray<string>).includes(minuscula)) {
    return { ok: false, mensaje: '«General» y «Propio» ya tienen un significado propio: elegí otro nombre.' }
  }
  if (existentes.some((tipo) => tipo.nombre.trim().toLocaleLowerCase('es-AR') === minuscula)) {
    return { ok: false, mensaje: 'Ya hay un tipo de dólar con ese nombre.' }
  }
  const valor = parsearValorTipo(textoValor)
  if (valor === null) return { ok: false, mensaje: 'Ingresá una cotización mayor que cero, entre 1 y 1.000.000.' }
  return { ok: true, nombre: limpio, valor }
}

// Avisos de la maqueta cuando un tipo con proveedores no se puede desactivar ni eliminar (D9). null si se puede intentar.
export function motivoBloqueoTipo(tipo: TipoDolar, accion: 'desactivar' | 'eliminar'): string | null {
  if (tipo.proveedoresUsan > 0) {
    return accion === 'desactivar'
      ? `No se puede desactivar «${tipo.nombre}»: ${textoProveedoresUsan(tipo.proveedoresUsan)}. Primero cambiales el dólar.`
      : `No se puede eliminar «${tipo.nombre}»: ${textoProveedoresUsan(tipo.proveedoresUsan)}.`
  }
  if (accion === 'eliminar' && tipo.tieneHistorial) return `«${tipo.nombre}» tiene historial: se puede desactivar, no eliminar.`
  return null
}

// Las reglas de negocio (22023) y «no existe» (PT404) llegan en castellano y se muestran tal cual; cualquier otro error
// (red, Postgres) va con un texto propio para no filtrar mensajes técnicos.
export function mensajeDeErrorDolar(error: ErrorServidor, accion: 'tipo' | 'asignar' = 'tipo'): string {
  if (error?.code === '42501') return accion === 'asignar' ? MENSAJE_SIN_PERMISO_ASIGNAR : MENSAJE_SIN_PERMISO
  const mensaje = error?.message?.trim()
  return mensaje && (error?.code === '22023' || error?.code === 'PT404') ? mensaje : MENSAJE_ERROR_GENERICO
}

// `asignar_dolar_proveedor` rechaza con 22023 y un detalle cuando la variación del dólar efectivo supera el umbral
// (o hay cambio de moneda con productos en USD): se muestra la alerta y se reintenta con `p_confirmar = true`.
export const exigeConfirmacion = (error: ErrorServidor): boolean =>
  error?.code === '22023' && (error.hint === 'variacion_inusual' || error.hint === 'cambio_moneda')

export type ParametrosAsignacion = {
  proveedorId: string
  moneda: MonedaCosto
  modo: ModoDolar
  tipoDolarId: string | null
  valorPropio: number | null
  confirmar: boolean
}

export async function listarTiposDolarRpc(cliente: SupabaseClient): Promise<TipoDolar[]> {
  const { data, error } = await cliente.rpc('listar_tipos_dolar')
  if (error) throw error
  return ((data ?? []) as TipoDolarRpc[]).map(aTipoDolar)
}

export async function listarProveedoresDolarRpc(cliente: SupabaseClient, empresaId?: string | null): Promise<ProveedorDolar[]> {
  const { data, error } = await (empresaId ? cliente.rpc('listar_proveedores_dolar', { p_empresa: empresaId }) : cliente.rpc('listar_proveedores_dolar'))
  if (error) throw error
  return ((data ?? []) as ProveedorDolarRpc[]).map(aProveedorDolar)
}

export async function guardarTipoDolarRpc(cliente: SupabaseClient, id: string | null, nombre: string, valor: number): Promise<string> {
  const { data, error } = await cliente.rpc('guardar_tipo_dolar', { p_id: id, p_nombre: nombre, p_valor: valor })
  if (error) throw error
  return data as string
}

export async function cambiarEstadoTipoDolarRpc(cliente: SupabaseClient, id: string, activo: boolean): Promise<void> {
  const { error } = await cliente.rpc('cambiar_estado_tipo_dolar', { p_id: id, p_activo: activo })
  if (error) throw error
}

export async function eliminarTipoDolarRpc(cliente: SupabaseClient, id: string): Promise<void> {
  const { error } = await cliente.rpc('eliminar_tipo_dolar', { p_id: id })
  if (error) throw error
}

export async function asignarDolarProveedorRpc(cliente: SupabaseClient, p: ParametrosAsignacion): Promise<void> {
  const { error } = await cliente.rpc('asignar_dolar_proveedor', {
    p_proveedor: p.proveedorId,
    p_moneda: p.moneda,
    p_modo: p.modo,
    p_tipo_dolar: p.tipoDolarId,
    p_valor_propio: p.valorPropio,
    p_confirmar: p.confirmar,
  })
  if (error) throw error
}
