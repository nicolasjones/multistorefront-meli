// Cierre de caja diario (F-VTA-33, FR-021, FR-023, FR-024). El esquema y las RPC viven en las
// migraciones 20270605000000_cierres_caja.sql … 20270605000200_bloqueo_cobros_cerrados.sql; acá se
// espejan para la pantalla: la autoridad es la base (ella exige Administrador, filtra por empresa
// accesible y bloquea los cobros de un día cerrado).
// Contrato: specs/20261027-100000-ventas-mejoras/contracts/ventas-mejoras.md
import { esCodigoDeEstado } from './mensajeErrorBase'
import { supabaseClient } from './supabase'

export type DetalleCierre = {
  forma_pago_id: string
  forma_pago: string
  cuenta_cobro_id: string | null
  cuenta_cobro: string | null
  total: number
}

// Fila del listado: lo que devuelve `public.listar_cierres_caja`.
export type CierreCaja = {
  id: string
  empresa_id: string
  empresa: string
  fecha: string
  estado: 'abierta' | 'cerrada' | 'reabierta'
  total: number
  cerrado_por: string | null
  cerrado_en: string | null
  reabierto_en: string | null
  reabierto_motivo: string | null
  detalle: DetalleCierre[]
}

export type ListadoCierres = { cierres: CierreCaja[]; total: number }

type FilaListado = Omit<CierreCaja, 'total' | 'detalle'> & {
  total: number | string
  detalle: Array<Omit<DetalleCierre, 'total'> & { total: number | string }> | null
  filas: number | string
}

export const ETIQUETA_ESTADO: Record<CierreCaja['estado'], string> = {
  abierta: 'Abierta',
  cerrada: 'Cerrada',
  reabierta: 'Reabierta',
}

export async function listarCierresCaja(
  empresaId: string | null,
  pagina: number,
  tamano: number,
): Promise<ListadoCierres> {
  const { data, error } = await supabaseClient.rpc('listar_cierres_caja', {
    p_empresa_id: empresaId,
    p_pagina: pagina,
    p_tamano: tamano,
  })
  if (error) throw error
  const filas = (data ?? []) as FilaListado[]
  return {
    cierres: filas.map(({ filas: _filas, ...fila }) => ({
      ...fila,
      total: Number(fila.total),
      detalle: (fila.detalle ?? []).map((d) => ({ ...d, total: Number(d.total) })),
    })),
    total: filas.length > 0 ? Number(filas[0].filas) : 0,
  }
}

// `public.cerrar_caja`: idempotente (un segundo cierre del mismo día devuelve el existente). Sin fecha cierra «hoy» en la
// zona horaria de la organización: el día lo decide la base, no el navegador. Devuelve la fecha que se cerró.
export async function cerrarCaja(empresaId: string, fecha: string | null = null): Promise<{ fecha: string }> {
  const { data, error } = await supabaseClient.rpc('cerrar_caja', { p_empresa_id: empresaId, p_fecha: fecha })
  if (error) throw error
  const cierre = (Array.isArray(data) ? data[0] : data) as { fecha?: string } | null
  return { fecha: cierre?.fecha ?? fecha ?? '' }
}

export const LARGO_MAXIMO_MOTIVO_REAPERTURA = 300
export const MENSAJE_MOTIVO_REAPERTURA = 'Escribí el motivo de la reapertura.'

export function validarMotivoReapertura(motivo: string): string | null {
  const limpio = motivo.trim()
  if (limpio === '') return MENSAJE_MOTIVO_REAPERTURA
  if (limpio.length > LARGO_MAXIMO_MOTIVO_REAPERTURA) return `El motivo admite hasta ${LARGO_MAXIMO_MOTIVO_REAPERTURA} caracteres.`
  return null
}

// `public.reabrir_caja`: motivo obligatorio (queda en el cierre y en el registro de actividad); idempotente.
export async function reabrirCaja(cierreId: string, motivo: string): Promise<void> {
  const { error } = await supabaseClient.rpc('reabrir_caja', { p_cierre_id: cierreId, p_motivo: motivo.trim() })
  if (error) throw error
}

export const MENSAJE_CAJA_CERRADA = 'La caja de ese día está cerrada: reabrila para registrar o modificar cobros.'

// El disparador de cobros responde un conflicto de estado (`PT409`, antes `55000`) con este mensaje; otras funciones usan
// el mismo código para «la factura no admite cobros». Se distingue por el texto de la base, que no nombra tablas ni columnas.
export function esErrorDeCajaCerrada(error: unknown): boolean {
  const e = error as { code?: string; message?: string } | null
  return esCodigoDeEstado(e?.code) && /caja de ese d[ií]a est[aá] cerrada/i.test(e?.message ?? '')
}

type ErrorBase = { code?: string; message?: string }

// El mensaje crudo de Postgres/PostgREST puede nombrar políticas o columnas: al usuario va solo el
// texto en castellano. A la consola va solo el código.
export function mensajeDeErrorCierreCaja(error: unknown, porDefecto: string): string {
  const e = error as ErrorBase
  console.error(porDefecto, e?.code ?? 'sin código')
  if (e?.code === '42501') return 'Solo un administrador puede cerrar o reabrir la caja.'
  if (e?.code === 'P0002' || e?.code === 'PT404') return 'Ese cierre o esa tienda no existe o no pertenece a tu organización.'
  if (esErrorDeCajaCerrada(error)) return MENSAJE_CAJA_CERRADA
  if (e?.code === '22023' && e?.message) return e.message
  return porDefecto
}
