// Importar la lista del proveedor y consultar el historial de costos y precios (MSF-1074, F-PRE-21). La autoridad es el servidor
// (`previsualizar_importacion_costos`, `aplicar_actualizacion_precios` modo `excel` y `listar_historial_precios`): acá solo se LEE el
// archivo en el navegador (valores, nunca fórmulas), se normalizan las filas y se muestra lo que devuelve la base. Este módulo no repite
// la fórmula del precio ni decide qué producto corresponde a un código.
import type { SupabaseClient } from '@supabase/supabase-js'
import { Unzip, UnzipInflate, UnzipPassThrough, strFromU8 } from 'fflate'
import { analizarCsv, escaparCampoCsv, generarCsv, type ArchivoCsv } from './migracionCsv'
import { type FilaSimulacion, type VistaSimulacion } from './recalculoPrecios'

export const MAXIMO_FILAS_IMPORTACION = 1500
export const MAXIMO_BYTES_IMPORTACION = 2 * 1024 * 1024
// Tope de lo que se descomprime de un .xlsx (un zip de 2 MB no acota lo que hay adentro) y de cada parte que se lee.
const MAXIMO_BYTES_DESCOMPRIMIDOS = 24 * 1024 * 1024
const MAXIMO_BYTES_XML = 8 * 1024 * 1024
const MAXIMO_CELDAS = 20000
export const NOMBRE_MODELO = 'modelo-lista-proveedor.csv'
export const COLUMNAS_MODELO = ['codigo_proveedor_o_sku', 'costo', 'moneda'] as const

export class ErrorImportacion extends Error {
  constructor(mensaje: string) {
    super(mensaje)
    this.name = 'ErrorImportacion'
  }
}

// Una fila del archivo ya normalizada. `costo` es `null` si el texto no es un importe válido (el servidor la rechaza con su motivo).
export type FilaImportacion = { fila: number; codigo: string; costo: number | null; costo_texto: string; moneda: string | null }
export type FilaParaServidor = { fila: number; codigo: string; costo: number | null; moneda?: string }

export type ArchivoLista = ArchivoCsv & { name: string }

const IMPORTE = /^\d{1,12}([.,]\d{1,2})?$/

const sinAcentos = (texto: string) => texto.normalize('NFD').replace(/[̀-ͯ]/g, '')
const claveColumna = (texto: string) => sinAcentos(texto).trim().toLowerCase().replace(/[\s-]+/g, '_')

const ALIAS_CODIGO = ['codigo_proveedor_o_sku', 'codigo_del_proveedor', 'codigo_proveedor', 'codigo', 'sku']
const ALIAS_COSTO = ['costo', 'costo_sin_iva', 'precio_de_costo']
const ALIAS_MONEDA = ['moneda']

export function modeloCsv(): string {
  return generarCsv(COLUMNAS_MODELO)
}

// Una celda que empieza con estos caracteres la evalúa Excel como fórmula: se escribe como texto (prefijo «'») al devolver un archivo.
const INICIO_DE_FORMULA = /^[=+\-@\t\r]/
export const comoTexto = (valor: string) => (INICIO_DE_FORMULA.test(valor) ? `'${valor}` : valor)

/** Normaliza los textos de las columnas leídas en filas de importación; lanza `ErrorImportacion` si faltan columnas o no hay filas. */
function armarFilas(encabezados: string[], registros: Array<{ numero: number; celdas: string[] }>): FilaImportacion[] {
  const claves = encabezados.map(claveColumna)
  const buscar = (alias: string[]) => claves.findIndex((clave) => alias.includes(clave))
  const columnaCodigo = buscar(ALIAS_CODIGO)
  const columnaCosto = buscar(ALIAS_COSTO)
  const columnaMoneda = buscar(ALIAS_MONEDA)
  if (columnaCodigo < 0 || columnaCosto < 0) {
    throw new ErrorImportacion('Faltan columnas: el archivo necesita el código del proveedor (o SKU) y el costo. Descargá el modelo y completalo.')
  }
  const filas: FilaImportacion[] = []
  for (const registro of registros) {
    const codigo = (registro.celdas[columnaCodigo] ?? '').trim()
    const costo_texto = (registro.celdas[columnaCosto] ?? '').trim()
    const moneda = columnaMoneda >= 0 ? (registro.celdas[columnaMoneda] ?? '').trim().toUpperCase() : ''
    if (codigo === '' && costo_texto === '' && moneda === '') continue
    filas.push({
      fila: registro.numero,
      codigo,
      costo: IMPORTE.test(costo_texto) ? Number(costo_texto.replace(',', '.')) : null,
      costo_texto,
      moneda: moneda === '' ? null : moneda,
    })
  }
  if (filas.length === 0) throw new ErrorImportacion('El archivo no tiene filas para importar.')
  if (filas.length > MAXIMO_FILAS_IMPORTACION) {
    throw new ErrorImportacion(`El archivo supera las ${MAXIMO_FILAS_IMPORTACION.toLocaleString('es-AR')} filas por vez. Dividilo y subí las partes de a una.`)
  }
  return filas
}

type Partes = Map<string, Uint8Array>

/** Descomprime solo las partes del .xlsx que se leen, cortando en cuanto lo descomprimido pasa el tope (no confía en los tamaños declarados). */
function partesDelXlsx(bytes: Uint8Array, nombres: (nombre: string) => boolean): Partes {
  const partes: Partes = new Map()
  let total = 0
  const estado: { fallo: ErrorImportacion | null } = { fallo: null }
  const unzip = new Unzip()
  unzip.register(UnzipInflate)
  unzip.register(UnzipPassThrough)
  unzip.onfile = (archivo) => {
    if (estado.fallo || !nombres(archivo.name)) return
    const trozos: Uint8Array[] = []
    let propio = 0
    archivo.ondata = (error, trozo, ultimo) => {
      if (estado.fallo) return
      if (error) {
        estado.fallo = new ErrorImportacion('El archivo Excel está dañado. Guardalo de nuevo como .xlsx.')
        return
      }
      propio += trozo.length
      total += trozo.length
      if (propio > MAXIMO_BYTES_XML || total > MAXIMO_BYTES_DESCOMPRIMIDOS) {
        estado.fallo = new ErrorImportacion('El archivo Excel es demasiado grande una vez descomprimido. Reducilo y probá de nuevo.')
        archivo.terminate()
        return
      }
      trozos.push(trozo)
      if (!ultimo) return
      const entero = new Uint8Array(propio)
      let desde = 0
      for (const parte of trozos) {
        entero.set(parte, desde)
        desde += parte.length
      }
      partes.set(archivo.name, entero)
    }
    archivo.start()
  }
  try {
    unzip.push(bytes, true)
  } catch {
    throw new ErrorImportacion('El archivo no es un Excel (.xlsx) válido.')
  }
  if (estado.fallo) throw estado.fallo
  return partes
}

function leerXml(partes: Partes, nombre: string): Document | null {
  const bytes = partes.get(nombre)
  if (!bytes) return null
  const documento = new DOMParser().parseFromString(strFromU8(bytes), 'application/xml')
  if (documento.getElementsByTagName('parsererror').length > 0) throw new ErrorImportacion('El archivo Excel está dañado. Guardalo de nuevo como .xlsx.')
  return documento
}

const hijos = (nodo: Element | Document, etiqueta: string) => Array.from(nodo.getElementsByTagName(etiqueta))
const textoDe = (nodo: Element) => hijos(nodo, 't').map((t) => t.textContent ?? '').join('')

// «B7» → columna 1 (A = 0).
function columnaDe(referencia: string): number {
  const letras = /^[A-Z]+/.exec(referencia.toUpperCase())?.[0] ?? ''
  let numero = 0
  for (const letra of letras) numero = numero * 26 + (letra.charCodeAt(0) - 64)
  return numero - 1
}

/** Valor de un número de Excel como texto de importe: descarta el ruido de coma flotante (14.640000000000001 → 14.64). */
function importeDeNumero(texto: string): string {
  const valor = Number(texto)
  if (!Number.isFinite(valor)) return texto
  const redondeado = Math.round(valor * 100) / 100
  return Math.abs(valor - redondeado) < 1e-6 ? String(redondeado) : texto
}

/** Lee la primera hoja de un .xlsx: solo valores. Una celda con fórmula se rechaza (nunca se evalúa). */
export function leerXlsx(bytes: Uint8Array): { encabezados: string[]; registros: Array<{ numero: number; celdas: string[] }> } {
  const partes = partesDelXlsx(bytes, (nombre) =>
    nombre === 'xl/workbook.xml' || nombre === 'xl/_rels/workbook.xml.rels' || nombre === 'xl/sharedStrings.xml' || /^xl\/worksheets\/[^/]+\.xml$/.test(nombre))
  const libro = leerXml(partes, 'xl/workbook.xml')
  if (!libro) throw new ErrorImportacion('El archivo no es un Excel (.xlsx) válido.')
  const primera = hijos(libro, 'sheet')[0]
  if (!primera) throw new ErrorImportacion('El archivo Excel no tiene hojas.')
  const idHoja = primera.getAttribute('r:id') ?? primera.getAttributeNS('http://schemas.openxmlformats.org/officeDocument/2006/relationships', 'id')
  const relaciones = leerXml(partes, 'xl/_rels/workbook.xml.rels')
  const destino = relaciones ? hijos(relaciones, 'Relationship').find((r) => r.getAttribute('Id') === idHoja)?.getAttribute('Target') : null
  const ruta = destino ? (destino.startsWith('/') ? destino.slice(1) : `xl/${destino}`) : 'xl/worksheets/sheet1.xml'
  const hoja = leerXml(partes, ruta)
  if (!hoja) throw new ErrorImportacion('No pudimos leer la primera hoja del archivo Excel.')

  const compartidas = leerXml(partes, 'xl/sharedStrings.xml')
  const textos = compartidas ? hijos(compartidas, 'si').map(textoDe) : []

  const celdasTotales = hijos(hoja, 'c')
  if (celdasTotales.length > MAXIMO_CELDAS) throw new ErrorImportacion('La hoja tiene demasiadas celdas. Dejá solo el código, el costo y la moneda.')
  if (celdasTotales.some((celda) => hijos(celda, 'f').length > 0)) {
    throw new ErrorImportacion('El archivo tiene celdas con fórmulas. Pegalas como valores y volvé a subirlo: solo se leen valores.')
  }

  const registros: Array<{ numero: number; celdas: string[] }> = []
  let siguiente = 0
  for (const fila of hijos(hoja, 'row')) {
    siguiente += 1
    const declarado = Number(fila.getAttribute('r'))
    const numero = Number.isInteger(declarado) && declarado >= 1 ? declarado : siguiente
    const celdas: string[] = []
    for (const celda of hijos(fila, 'c')) {
      const columna = columnaDe(celda.getAttribute('r') ?? '')
      if (columna < 0 || columna > 50) continue
      const tipo = celda.getAttribute('t')
      const valor = hijos(celda, 'v')[0]?.textContent ?? ''
      let texto: string
      if (tipo === 's') texto = textos[Number(valor)] ?? ''
      else if (tipo === 'inlineStr') texto = textoDe(celda)
      else if (tipo === 'str' || tipo === 'b' || tipo === 'e') texto = valor
      else texto = valor === '' ? '' : importeDeNumero(valor)
      celdas[columna] = texto
    }
    registros.push({ numero, celdas: Array.from(celdas, (c) => c ?? '') })
  }
  const [cabecera, ...resto] = registros
  if (!cabecera) throw new ErrorImportacion('La primera hoja está vacía.')
  return { encabezados: cabecera.celdas, registros: resto }
}

/** Lee el archivo elegido (.xlsx o .csv) y devuelve las filas normalizadas. Lanza `ErrorImportacion` con un motivo listo para mostrar. */
export async function leerListaProveedor(archivo: ArchivoLista): Promise<FilaImportacion[]> {
  const nombre = archivo.name.toLowerCase()
  const esXlsx = nombre.endsWith('.xlsx')
  if (!esXlsx && !nombre.endsWith('.csv')) {
    throw new ErrorImportacion(`«${archivo.name}» no es un archivo admitido. Usá un Excel (.xlsx) o un CSV.`)
  }
  if (archivo.size === 0) throw new ErrorImportacion('El archivo está vacío.')
  if (archivo.size > MAXIMO_BYTES_IMPORTACION) throw new ErrorImportacion('El archivo supera los 2 MB. Dividilo y subí las partes de a una.')
  let bytes: ArrayBuffer
  try {
    bytes = await archivo.arrayBuffer()
  } catch {
    throw new ErrorImportacion('No pudimos leer el archivo. Elegilo de nuevo.')
  }
  if (bytes.byteLength > MAXIMO_BYTES_IMPORTACION) throw new ErrorImportacion('El archivo supera los 2 MB. Dividilo y subí las partes de a una.')
  if (esXlsx) {
    const { encabezados, registros } = leerXlsx(new Uint8Array(bytes))
    return armarFilas(encabezados, registros)
  }
  let texto: string
  try {
    texto = new TextDecoder('utf-8', { fatal: true }).decode(bytes)
  } catch {
    throw new ErrorImportacion('El archivo no está en UTF-8. Guardalo como CSV UTF-8 y volvé a subirlo.')
  }
  try {
    const csv = analizarCsv(texto)
    return armarFilas(csv.encabezados, csv.filas)
  } catch (error) {
    if (error instanceof ErrorImportacion) throw error
    throw new ErrorImportacion(error instanceof Error ? error.message : 'No pudimos leer el CSV.')
  }
}

export const filasParaServidor = (filas: FilaImportacion[]): FilaParaServidor[] =>
  filas.map((f) => ({ fila: f.fila, codigo: f.codigo, costo: f.costo, ...(f.moneda ? { moneda: f.moneda } : {}) }))

export type FilaVistaImportacion = FilaSimulacion & { fila: number; codigo: string; costo_leido: number | null }
export type VistaImportacion = Omit<VistaSimulacion, 'filas'> & { filas: FilaVistaImportacion[] }

export async function previsualizarImportacion(cliente: Pick<SupabaseClient, 'rpc'>, filas: FilaImportacion[]): Promise<VistaImportacion> {
  const { data, error } = await cliente.rpc('previsualizar_importacion_costos', { p_filas: filasParaServidor(filas) })
  if (error) throw error
  return data as VistaImportacion
}

/** Las filas que se aplican (correctas y con cambio), en tandas de hasta `tamano` filas. */
export function tandasDeImportacion(vista: Pick<VistaImportacion, 'filas'>, tamano: number): FilaVistaImportacion[][] {
  const filas = vista.filas.filter((fila) => fila.error === null && fila.producto_id && fila.cambia)
  const tandas: FilaVistaImportacion[][] = []
  for (let desde = 0; desde < filas.length; desde += tamano) tandas.push(filas.slice(desde, desde + tamano))
  return tandas
}

export async function aplicarTandaImportacion(
  cliente: Pick<SupabaseClient, 'rpc'>,
  archivo: FilaImportacion[],
  tanda: FilaVistaImportacion[],
  clave: string,
  confirmoBajoMinimo = false,
): Promise<{ lote_id: string; aplicados: number; repetido: boolean }> {
  const numeros = new Set(tanda.map((fila) => fila.fila))
  const versiones: Record<string, { u: string | null; h: string | null }> = {}
  for (const fila of tanda) if (fila.producto_id) versiones[fila.producto_id] = { u: fila.actualizado, h: fila.huella }
  const { data, error } = await cliente.rpc('aplicar_actualizacion_precios', {
    p_modo: 'excel',
    p_parametros: { filas: filasParaServidor(archivo.filter((f) => numeros.has(f.fila))), versiones },
    p_clave: clave,
    p_confirmo_bajo_minimo: confirmoBajoMinimo,
  })
  if (error) throw error
  return data as { lote_id: string; aplicados: number; repetido: boolean }
}

/** CSV con las filas que fallaron y su motivo, para corregirlas y volver a subirlas. Las celdas con texto del archivo van como texto. */
export function csvDeFallidas(vista: Pick<VistaImportacion, 'filas'>, archivo: FilaImportacion[]): string {
  const porFila = new Map(archivo.map((f) => [f.fila, f]))
  const lineas = [['fila', ...COLUMNAS_MODELO, 'motivo'].map(escaparCampoCsv).join(',')]
  for (const fila of vista.filas) {
    if (fila.error === null) continue
    const origen = porFila.get(fila.fila)
    lineas.push([String(fila.fila), comoTexto(origen?.codigo ?? fila.codigo), comoTexto(origen?.costo_texto ?? ''), comoTexto(origen?.moneda ?? ''), comoTexto(fila.error)]
      .map(escaparCampoCsv).join(','))
  }
  return `${lineas.join('\n')}\n`
}

// Historial ------------------------------------------------------------------------------------------------------------------------------

export type OrigenHistorial = 'ficha' | 'simulacion' | 'recalculo' | 'excel'
export type FilaHistorial = {
  id: string
  creado_en: string
  producto_id: string
  producto_nombre: string
  sku: string | null
  moneda: string | null
  proveedor_id: string | null
  proveedor_nombre: string | null
  campo: 'costo' | 'precio'
  valor_anterior: number | null
  valor_nuevo: number
  origen: OrigenHistorial
  usuario: string
}
export type TandaHistorial = { total: number; hay_mas: boolean; filas: FilaHistorial[] }
export type CursorHistorial = { creado_en: string; id: string }

export const etiquetaOrigen = (origen: OrigenHistorial) =>
  ({ ficha: 'Ficha', simulacion: 'Simulación', recalculo: 'Recálculo', excel: 'Excel' })[origen] ?? origen

export async function listarHistorial(
  cliente: Pick<SupabaseClient, 'rpc'>,
  filtros: { proveedor: string; busqueda: string },
  cursor: CursorHistorial | null,
): Promise<TandaHistorial> {
  const { data, error } = await cliente.rpc('listar_historial_precios', {
    p_proveedor: filtros.proveedor === '' ? null : filtros.proveedor,
    p_busqueda: filtros.busqueda.trim() === '' ? null : filtros.busqueda.trim(),
    p_cursor: cursor,
  })
  if (error) throw error
  return data as TandaHistorial
}

export const cursorSiguiente = (tanda: TandaHistorial): CursorHistorial | null => {
  const ultima = tanda.filas[tanda.filas.length - 1]
  return tanda.hay_mas && ultima ? { creado_en: ultima.creado_en, id: ultima.id } : null
}
