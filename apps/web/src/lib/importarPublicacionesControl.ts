import { descargarArchivo } from './exportarClientes'
import { supabaseClient } from './supabase'

// Importación del Excel actual del control de publicaciones (F-MLP-11, RF-MLP-13/14). El archivo se lee en el navegador: extensión y 5 MB
// se comprueban ANTES de parsear; las 2000 filas, apenas leída la hoja y antes de enviar nada a la base (un .xlsx muy comprimido igual se
// descomprime en el navegador de quien lo sube; el servidor no se ve afectado). La vista previa la arma `validar_importacion_control` sin escribir y la carga la hace
// `importar_publicaciones_control` en tandas de 200. El servidor revalida cada fila: nada de lo parseado acá es de confianza.

export const MAXIMO_BYTES_IMPORTACION = 5 * 1024 * 1024
export const MAXIMO_FILAS_IMPORTACION = 2000
export const TAMANO_TANDA_IMPORTACION = 200
export const NOMBRE_PLANTILLA_CONTROL = 'control-publicaciones-plantilla.xlsx'
export const COLUMNAS_PLANTILLA_CONTROL = ['Fecha', 'Producto', 'SKU', 'Acción', 'Cuenta', 'Cantidad', 'Suma stock', 'Estado', 'N.º o enlace', 'Cargó'] as const

export class ErrorImportacionControl extends Error {
  /** Lo que alcanzó a cargarse antes de fallar una tanda posterior (la pantalla debe recargar y mostrarlo). */
  readonly parcial?: ResumenImportacion
  constructor(mensaje: string, parcial?: ResumenImportacion) {
    super(mensaje)
    this.name = 'ErrorImportacionControl'
    this.parcial = parcial
  }
}

/** Fila lista para enviar. `indice` es el número de fila de la hoja (el encabezado es la 1), para que los errores se ubiquen. */
export type FilaImportacion = {
  indice: number; fecha: string; producto: string; sku: string; accion: string; cuenta: string; cantidad: string
  suma_stock: string; estado: string; referencia: string; cargo: string
}
export type ResultadoFila = { indice: number; resultado: 'valida' | 'existe' | 'error'; motivo: string | null }
export type VistaPrevia = { filas: ResultadoFila[]; validas: number; existen: number; errores: number; cuentasNuevas: number }
export type ResumenImportacion = { cargadas: number; yaExistian: number; conError: number; errores: Array<{ indice: number; motivo: string }> }

type Celda = string | number | boolean | Date | null | undefined | object

// La exportación antepone un apóstrofo a los textos que empiezan con = + - @ (tab o retorno) para que no se lean como fórmula; al importar
// se quita, así un archivo exportado se puede volver a importar sin que un SKU «-123» o una cuenta «+54» cambien de nombre.
const sinNeutralizar = (t: string) => (/^'[=+\-@\t\r]/.test(t) ? t.slice(1) : t)

const texto = (celda: Celda): string => {
  if (celda === null || celda === undefined) return ''
  if (typeof celda === 'string') return sinNeutralizar(celda.trim())
  if (typeof celda === 'number' || typeof celda === 'boolean') return String(celda)
  return ''
}

// Día de la planilla en AAAA-MM-DD: las celdas de fecha llegan como Date (UTC) y el texto acepta AAAA-MM-DD o DD/MM/AAAA. Lo demás
// viaja vacío y el servidor lo rechaza como «Fecha no válida».
export function diaDeCelda(celda: Celda): string {
  if (celda instanceof Date) return Number.isNaN(celda.getTime()) ? '' : celda.toISOString().slice(0, 10)
  const t = texto(celda)
  if (/^\d{4}-\d{2}-\d{2}$/.test(t)) return t
  const m = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(t)
  return m ? `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}` : ''
}

const sinTildes = (t: string) => t.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase().replace(/[^a-z0-9]/g, '')
const ALIAS: Record<string, keyof Omit<FilaImportacion, 'indice'>> = {
  fecha: 'fecha', producto: 'producto', sku: 'sku', accion: 'accion', cuenta: 'cuenta', cantidad: 'cantidad', sumastock: 'suma_stock',
  estado: 'estado', noenlace: 'referencia', nroenlace: 'referencia', nenlace: 'referencia', referencia: 'referencia', enlace: 'referencia', cargo: 'cargo',
}

export function normalizarHojaControl(hoja: readonly (readonly Celda[])[]): FilaImportacion[] {
  const [encabezado = [], ...cuerpo] = hoja
  const columnas = encabezado.map((c) => ALIAS[sinTildes(texto(c))])
  if (!columnas.includes('fecha') || !(columnas.includes('producto') || columnas.includes('sku')) || !columnas.includes('cuenta')) {
    throw new ErrorImportacionControl('El archivo no tiene las columnas esperadas (Fecha, Producto o SKU y Cuenta). Descargá la plantilla.')
  }
  const filas: FilaImportacion[] = []
  cuerpo.forEach((celdas, posicion) => {
    const fila: FilaImportacion = {
      indice: posicion + 2, fecha: '', producto: '', sku: '', accion: '', cuenta: '', cantidad: '', suma_stock: '', estado: '', referencia: '', cargo: '',
    }
    columnas.forEach((campo, columna) => {
      if (!campo) return
      fila[campo] = campo === 'fecha' ? diaDeCelda(celdas[columna]) : texto(celdas[columna])
    })
    if (Object.values({ ...fila, indice: '' }).some((v) => v !== '')) filas.push(fila)
  })
  if (filas.length === 0) throw new ErrorImportacionControl('El archivo no tiene filas para importar.')
  if (filas.length > MAXIMO_FILAS_IMPORTACION) throw new ErrorImportacionControl(`El archivo tiene más de ${MAXIMO_FILAS_IMPORTACION} filas: dividilo e importalo por partes.`)
  return filas
}

// Antes de parsear: tipo y tamaño. Las filas se cuentan al normalizar la hoja, antes de enviar nada al servidor.
export async function leerPlanillaControl(archivo: File): Promise<FilaImportacion[]> {
  if (!/\.xlsx$/i.test(archivo.name)) throw new ErrorImportacionControl('El archivo debe ser un .xlsx.')
  if (archivo.size > MAXIMO_BYTES_IMPORTACION) throw new ErrorImportacionControl('El archivo pesa más de 5 MB: dividilo e importalo por partes.')
  let hoja: Celda[][]
  try {
    const { readSheet } = await import('read-excel-file/browser')
    hoja = (await readSheet(archivo)) as Celda[][]
  } catch (error) {
    console.error('lectura del .xlsx falló', error)
    throw new ErrorImportacionControl('No pudimos leer el archivo. Verificá que sea un .xlsx válido.')
  }
  return normalizarHojaControl(hoja)
}

// El servidor numera las filas por posición (1, 2, 3…): el número de fila de la hoja no viaja.
const paraRpc = (filas: readonly FilaImportacion[]) => filas.map(({ indice: _hoja, ...resto }) => resto)

function mensajeDeImportacion(error: { code?: string; message?: string } | null): string {
  switch (error?.code) {
    case '54000': return 'Superaste el límite de importación; reintentá en unos minutos'
    case '42501': return 'Tu rol no puede importar publicaciones.'
    case 'PT404': return 'La tienda ya no está disponible. Elegí otra e intentá de nuevo.'
    case '22023': return 'El archivo no es válido. Revisalo e intentá de nuevo.'
    default: return 'No pudimos importar las publicaciones. Intentá de nuevo.'
  }
}

export async function validarImportacionControl(empresaId: string, filas: readonly FilaImportacion[]): Promise<VistaPrevia> {
  const { data, error } = await supabaseClient.rpc('validar_importacion_control', { p_empresa: empresaId, p_filas: paraRpc(filas) })
  if (error) throw new ErrorImportacionControl(mensajeDeImportacion(error))
  const d = data as { filas: ResultadoFila[]; validas: number; existen: number; errores: number; cuentas_nuevas: number }
  // El servidor devuelve la posición dentro del envío: se traduce a la fila de la hoja.
  const filasHoja = d.filas.map((f) => ({ ...f, indice: filas[f.indice - 1]?.indice ?? f.indice }))
  return { filas: filasHoja, validas: Number(d.validas), existen: Number(d.existen), errores: Number(d.errores), cuentasNuevas: Number(d.cuentas_nuevas) }
}

// Carga por tandas de 200 (atómica cada una). Si una tanda falla, se frena y se informa lo ya cargado: volver a importar el mismo archivo
// no duplica nada (las filas ya cargadas figuran «ya existe»).
export async function importarPublicacionesControl(
  empresaId: string,
  filas: readonly FilaImportacion[],
  { alProgresar, signal }: { alProgresar?: (hechas: number, total: number) => void; signal?: AbortSignal } = {},
): Promise<ResumenImportacion> {
  const resumen: ResumenImportacion = { cargadas: 0, yaExistian: 0, conError: 0, errores: [] }
  for (let desde = 0; desde < filas.length; desde += TAMANO_TANDA_IMPORTACION) {
    if (signal?.aborted) throw new ErrorImportacionControl('Importación cancelada')
    const tanda = filas.slice(desde, desde + TAMANO_TANDA_IMPORTACION)
    const { data, error } = await supabaseClient.rpc('importar_publicaciones_control', { p_empresa: empresaId, p_filas: paraRpc(tanda) })
    if (error) {
      const mensaje = mensajeDeImportacion(error)
      throw new ErrorImportacionControl(
        resumen.cargadas > 0 ? `${mensaje} Ya se cargaron ${resumen.cargadas} filas; al reintentar no se duplican.` : mensaje,
        resumen.cargadas > 0 ? resumen : undefined,
      )
    }
    const d = data as { cargadas: number; ya_existian: number; con_error: number; errores: Array<{ indice: number; motivo: string }> }
    resumen.cargadas += Number(d.cargadas)
    resumen.yaExistian += Number(d.ya_existian)
    resumen.conError += Number(d.con_error)
    // El índice que devuelve el servidor es de la tanda: se traduce al de la hoja.
    resumen.errores.push(...d.errores.map((e) => ({ indice: tanda[e.indice - 1]?.indice ?? e.indice, motivo: e.motivo })))
    alProgresar?.(Math.min(desde + TAMANO_TANDA_IMPORTACION, filas.length), filas.length)
  }
  return resumen
}

export async function descargarPlantillaControl(): Promise<void> {
  const { default: escribirXlsx } = await import('write-excel-file/browser')
  const encabezados = COLUMNAS_PLANTILLA_CONTROL.map((nombre) => ({ type: String, value: nombre, fontWeight: 'bold' as const }))
  const ejemplo = ['2026-12-01', 'Zapato de ejemplo', 'SKU-001', 'Subida', 'Cuenta 1', '1', 'No', 'Revisar', 'MLA123456789', ''].map((v) => (v === '' ? null : { type: String, value: v }))
  const blob = await escribirXlsx([encabezados, ejemplo], { sheet: 'Publicaciones', columns: COLUMNAS_PLANTILLA_CONTROL.map(() => ({ width: 18 })), stickyRowsCount: 1 }).toBlob()
  descargarArchivo(blob, NOMBRE_PLANTILLA_CONTROL)
}
