// Descuento por total de la compra: tramos por tienda (F-PRE-22, MSF-1079, spec descuento-por-total).
// La tabla, las reglas y las RPC viven en 20270714200000_descuento_total_tramos.sql; acá se espejan las
// reglas para avisar antes de viajar (la autoridad es la base) y se traducen sus errores.
import { supabaseClient } from '../supabase'
import { esCodigoDeConflicto } from '../mensajeErrorBase'

export const MAX_TRAMOS = 20
// «Compra desde» es menor que este total; el descuento, menor que 100.
export const DESDE_TOPE = 1_000_000_000_000

export type Tramo = { desde: number; descuento_pct: number }

export type ConfigDescuentoTotal = {
  activo: boolean
  // Versión de la configuración (nula si la tienda todavía no tiene fila).
  actualizadoEn: string | null
  tramos: Tramo[]
}

export type CodigoValidacion =
  | 'incompleto'
  | 'desde_invalido'
  | 'descuento_invalido'
  | 'tramo_repetido'
  | 'descuento_decreciente'
  | 'demasiados_tramos'

export const MENSAJES_DESCUENTO_TOTAL = {
  incompleto: 'Completá «Compra desde» y «Descuento» para guardar el tramo.',
  descuento_invalido: 'El descuento tiene que ser mayor que 0 y menor que 100.',
  tramo_repetido: 'Ya hay un tramo que empieza en ese total.',
  descuento_decreciente: 'Un total más alto no puede tener menos descuento.',
  conflicto: 'Otra persona cambió los tramos. Recargamos la lista.',
  desde_invalido: '«Compra desde» tiene que ser un número mayor que 0 y menor que 1.000.000.000.000, con hasta 2 decimales.',
  demasiados_tramos: `Una tienda admite hasta ${MAX_TRAMOS} tramos.`,
  permiso: 'No tenés permiso para cambiar el descuento por total.',
  generico: 'No pudimos guardar los tramos. Probá de nuevo.',
} as const

// Acepta «150000», «1500,5» o «1500.25» (hasta 2 decimales). Sin separador de miles ni signo.
export function leerNumero(texto: string): number | null {
  const limpio = texto.trim()
  if (!/^\d+([.,]\d{1,2})?$/.test(limpio)) return null
  return Number(limpio.replace(',', '.'))
}

// Con `toFixed` (no con `valor * 100`, que acumula error de coma flotante en montos grandes con centavos).
const tieneHastaDosDecimales = (valor: number) => Number(valor.toFixed(2)) === valor

// Espejo de las reglas de la base (D2); null = sin error.
export function validarTramos(tramos: Tramo[]): Exclude<CodigoValidacion, 'incompleto'> | null {
  if (tramos.length > MAX_TRAMOS) return 'demasiados_tramos'
  for (const tramo of tramos) {
    if (!(tramo.desde > 0 && tramo.desde < DESDE_TOPE) || !tieneHastaDosDecimales(tramo.desde)) return 'desde_invalido'
    if (!(tramo.descuento_pct > 0 && tramo.descuento_pct < 100) || !tieneHastaDosDecimales(tramo.descuento_pct)) return 'descuento_invalido'
  }
  const ordenados = [...tramos].sort((a, b) => a.desde - b.desde)
  for (let i = 1; i < ordenados.length; i += 1) {
    if (ordenados[i].desde === ordenados[i - 1].desde) return 'tramo_repetido'
  }
  for (let i = 1; i < ordenados.length; i += 1) {
    if (ordenados[i].descuento_pct < ordenados[i - 1].descuento_pct) return 'descuento_decreciente'
  }
  return null
}

// Fila de la tabla tal como la escribe la persona. `guardada`: la fila ya existe en la base.
export type FilaBorrador = { desde: string; pct: string; guardada: boolean }

// Borrador → tramos para guardar. Una fila nueva sin nada escrito no cuenta; una a medias (o una guardada
// que se vació) es «incompleto» y no se guarda.
export function borradorATramos(filas: FilaBorrador[]): { tramos: Tramo[] } | { error: CodigoValidacion } {
  const tramos: Tramo[] = []
  for (const fila of filas) {
    const desdeVacio = fila.desde.trim() === ''
    const pctVacio = fila.pct.trim() === ''
    if (desdeVacio && pctVacio && !fila.guardada) continue
    if (desdeVacio || pctVacio) return { error: 'incompleto' }
    const desde = leerNumero(fila.desde)
    if (desde === null) return { error: 'desde_invalido' }
    const pct = leerNumero(fila.pct)
    if (pct === null) return { error: 'descuento_invalido' }
    tramos.push({ desde, descuento_pct: pct })
  }
  const error = validarTramos(tramos)
  return error === null ? { tramos } : { error }
}

type ErrorBase = { code?: unknown; hint?: unknown } | null | undefined

export const esConflictoDescuentoTotal = (error: unknown): boolean => esCodigoDeConflicto((error as ErrorBase)?.code)

const HINTS_CONOCIDOS: Readonly<Record<string, keyof typeof MENSAJES_DESCUENTO_TOTAL>> = {
  desde_invalido: 'desde_invalido',
  descuento_invalido: 'descuento_invalido',
  tramo_repetido: 'tramo_repetido',
  descuento_decreciente: 'descuento_decreciente',
  demasiados_tramos: 'demasiados_tramos',
}

// Texto en castellano para un error de la base. El `message` crudo nunca va a la pantalla; del `hint` solo se
// usan los códigos propios de esta RPC.
export function mensajeDeErrorDescuentoTotal(error: unknown): string {
  const { code, hint } = (error ?? {}) as NonNullable<ErrorBase>
  if (esCodigoDeConflicto(code)) return MENSAJES_DESCUENTO_TOTAL.conflicto
  if (code === '42501') return MENSAJES_DESCUENTO_TOTAL.permiso
  if (code === '22023' && typeof hint === 'string' && hint in HINTS_CONOCIDOS) return MENSAJES_DESCUENTO_TOTAL[HINTS_CONOCIDOS[hint]]
  console.error('No pudimos guardar el descuento por total.', typeof code === 'string' ? code : 'sin código')
  return MENSAJES_DESCUENTO_TOTAL.generico
}

type RespuestaConfig = { activo: boolean; actualizado_en: string | null; tramos: Tramo[] }

const aConfig = (datos: RespuestaConfig): ConfigDescuentoTotal => ({
  activo: datos.activo,
  actualizadoEn: datos.actualizado_en,
  tramos: (datos.tramos ?? []).map((tramo) => ({ desde: Number(tramo.desde), descuento_pct: Number(tramo.descuento_pct) })),
})

export async function obtenerDescuentoTotal(empresaId: string): Promise<ConfigDescuentoTotal> {
  const { data, error } = await supabaseClient.rpc('obtener_descuento_total', { p_empresa: empresaId })
  if (error) throw error
  return aConfig(data as RespuestaConfig)
}

// Guarda el interruptor y la lista completa de una vez; `actualizadoEn` es la versión que se leyó (nula si no había fila).
export async function guardarDescuentoTotal(datos: {
  empresaId: string
  activo: boolean
  tramos: Tramo[]
  actualizadoEn: string | null
}): Promise<ConfigDescuentoTotal> {
  const { data, error } = await supabaseClient.rpc('guardar_descuento_total', {
    p_empresa: datos.empresaId,
    p_activo: datos.activo,
    p_tramos: datos.tramos,
    p_actualizado_en: datos.actualizadoEn,
  })
  if (error) throw error
  return aConfig(data as RespuestaConfig)
}

// Cola de guardados serializados (D22): uno en vuelo a la vez; los demás esperan y, al correr, leen la versión que
// dejó el anterior. Un guardado que falla no frena a los siguientes. `descartarPendientes` saltea lo ya encolado
// (p. ej. tras un conflicto real y la recarga de la lista).
export function crearColaSerializada() {
  let cola: Promise<unknown> = Promise.resolve()
  let generacion = 0
  return {
    encolar<T>(tarea: () => Promise<T>): Promise<T | undefined> {
      const mia = generacion
      const corrida = cola.then(() => (mia === generacion ? tarea() : undefined))
      cola = corrida.catch(() => undefined)
      return corrida
    },
    descartarPendientes() {
      generacion += 1
    },
  }
}
