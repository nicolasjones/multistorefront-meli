import type { SupabaseClient } from '@supabase/supabase-js'
import { UMBRAL_RECALCULO_PCT, textoPrecios, textoSinCambios } from './cotizacion'

// Historial de cargas de la cotización del dólar (F-PRE-04, MSF-286; FR-017/FR-018). La autoridad es la
// base (migración 20261023140400: `listar_cotizaciones`, tabla `dominio.cotizaciones` inmutable); acá
// solo se traduce la respuesta y se arma el texto de cada celda.

export const TAMANO_PAGINA_HISTORIAL_COTIZACIONES = 10

export const PIE_TRAZABILIDAD_COTIZACION =
  'Cada cambio de precio guarda la cotización usada, para reconstruir la rentabilidad de cualquier fecha.'

export type CargaCotizacion = {
  id: string
  cargadaEn: string
  valor: number
  // Contra la carga anterior; null en la primera de la organización.
  variacionPct: number | null
  // null si quien cargó ya no existe (FK on delete set null).
  cargadaPorNombre: string | null
  recalculoAplicado: boolean
  preciosRecalculados: number
  // Umbral (%) con el que se decidió el recálculo; null en las cargas anteriores a F-PRE-06 (rigió 1 %).
  umbralPct: number | null
  // F-PRE-17: serie de la carga. «General» (sin tipo ni proveedor), el nombre del tipo o «Propio» (valor propio de un proveedor).
  tipo: string
  tipoDolarId: string | null
  proveedorId: string | null
  proveedorNombre: string | null
  // Productos en USD alcanzados por la carga de un tipo o de un valor propio (0 en el General).
  productosAlcanzados: number
}

// `tipo`: `general` (por omisión), `todos`, `propio` o el id de un tipo de dólar. `buscar`: nombre del tipo o del proveedor.
export type FiltroHistorialCotizaciones = { tipo?: string; buscar?: string }

export type PaginaHistorialCotizaciones = {
  filas: CargaCotizacion[]
  siguienteCursor: string | null
}

type CargaRpc = {
  id: string
  cargada_en: string
  valor: number | string
  variacion_pct: number | string | null
  cargada_por_nombre: string | null
  recalculo_aplicado: boolean
  precios_recalculados: number | string
  umbral_pct?: number | string | null
  tipo?: string | null
  tipo_dolar_id?: string | null
  proveedor_id?: string | null
  proveedor_nombre?: string | null
  productos_alcanzados?: number | string | null
}

type PaginaRpc = { filas: CargaRpc[]; siguiente_cursor: string | null }

export async function listarCotizacionesRpc(
  cliente: SupabaseClient,
  cursor: string | null,
  limite: number = TAMANO_PAGINA_HISTORIAL_COTIZACIONES,
  empresaId?: string | null,
  filtro?: FiltroHistorialCotizaciones,
): Promise<PaginaHistorialCotizaciones> {
  // Con alcance «una por empresa» el historial es el de la empresa (F-PRE-06); sin ella, la llamada es la de siempre.
  // Sin filtro es el historial del General de siempre; con filtro (F-PRE-17) suma tipos y valores propios y busca por nombre.
  const { data, error } = await cliente.rpc('listar_cotizaciones', {
    p_limite: limite,
    p_cursor: cursor,
    ...(empresaId ? { p_empresa: empresaId } : {}),
    ...(filtro?.tipo ? { p_tipo: filtro.tipo } : {}),
    ...(filtro?.buscar ? { p_buscar: filtro.buscar } : {}),
  })
  if (error) throw error
  const pagina = data as PaginaRpc
  return {
    filas: pagina.filas.map((fila) => ({
      id: fila.id,
      cargadaEn: fila.cargada_en,
      valor: Number(fila.valor),
      variacionPct: fila.variacion_pct === null ? null : Number(fila.variacion_pct),
      cargadaPorNombre: fila.cargada_por_nombre,
      recalculoAplicado: fila.recalculo_aplicado,
      preciosRecalculados: Number(fila.precios_recalculados),
      umbralPct: fila.umbral_pct === undefined || fila.umbral_pct === null ? null : Number(fila.umbral_pct),
      tipo: fila.tipo ?? 'General',
      tipoDolarId: fila.tipo_dolar_id ?? null,
      proveedorId: fila.proveedor_id ?? null,
      proveedorNombre: fila.proveedor_nombre ?? null,
      productosAlcanzados: Number(fila.productos_alcanzados ?? 0),
    })),
    siguienteCursor: pagina.siguiente_cursor,
  }
}

// Columna «Precios»: «38 precios» si recalculó; si no, «Sin cambios (< 1 %)» con el umbral usado en esa carga.
export const textoPreciosCarga = (carga: Pick<CargaCotizacion, 'recalculoAplicado' | 'preciosRecalculados'> & { umbralPct?: number | null }) =>
  carga.recalculoAplicado ? textoPrecios(carga.preciosRecalculados) : textoSinCambios(carga.umbralPct ?? UMBRAL_RECALCULO_PCT)

export type TonoVariacion = 'sube' | 'baja' | 'igual'

// Como el prototipo: sube = aviso (el dólar más caro encarece los precios), baja = ok, sin dato o igual = neutro.
export function tonoVariacion(pct: number | null): TonoVariacion {
  if (pct === null || !Number.isFinite(pct)) return 'igual'
  const redondeada = Math.round(pct * 10) / 10
  if (redondeada > 0) return 'sube'
  if (redondeada < 0) return 'baja'
  return 'igual'
}

const formatoFechaHora = new Intl.DateTimeFormat('es-AR', {
  weekday: 'short', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
  timeZone: 'America/Argentina/Buenos_Aires',
})

// «vie 25/09 · 09:12» (hora de Buenos Aires); fecha inválida → «—».
export function formatearFechaHoraCarga(iso: string): string {
  const fecha = new Date(iso)
  if (Number.isNaN(fecha.getTime())) return '—'
  const partes = formatoFechaHora.formatToParts(fecha)
  const buscar = (tipo: string) => partes.find((parte) => parte.type === tipo)?.value ?? ''
  return `${buscar('weekday').replace('.', '')} ${buscar('day')}/${buscar('month')} · ${buscar('hour')}:${buscar('minute')}`
}

// Columna «Tipo de dólar» del historial: «General», el nombre del tipo o «Propio · <proveedor>».
export const etiquetaTipoCarga = (carga: Pick<CargaCotizacion, 'tipo' | 'proveedorNombre'>) =>
  carga.tipo === 'Propio' && carga.proveedorNombre ? `Propio · ${carga.proveedorNombre}` : carga.tipo

// Columna «Precios»: el General cuenta precios recalculados; un tipo o un valor propio cuenta los costos que alcanza (todavía no mueve precios).
export const textoPreciosCargaTipo = (carga: CargaCotizacion) =>
  carga.tipoDolarId === null && carga.proveedorId === null
    ? textoPreciosCarga(carga)
    : `${carga.productosAlcanzados} ${carga.productosAlcanzados === 1 ? 'costo' : 'costos'}`
