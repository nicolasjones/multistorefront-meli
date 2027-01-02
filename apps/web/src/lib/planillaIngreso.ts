import { unzipSync } from 'fflate'
import { ErrorPlanilla, leerPlanilla } from './cargaStock'
import { descargarArchivo } from './exportarClientes'
import { MAXIMO_LINEAS } from './ingresos'
import { supabaseClient } from './supabase'

// Ingreso de mercadería por Excel (F-STK-22, MSF-1105). El `.xlsx` se lee en el navegador y la base resuelve los SKU
// (`resolver_skus_ingreso`, migración 20270718000000_ingreso_excel.sql); las filas reconocidas solo cargan el formulario:
// el stock sube al registrar el ingreso. Acá se valida el archivo ANTES de llamar al servidor y se arma el aviso.

export const MAXIMO_FILAS_INGRESO = 500
const NOMBRE_PLANTILLA_INGRESO = 'ingreso.xlsx'
const COLUMNAS_INGRESO = ['sku', 'cantidad'] as const

const MAXIMO_BYTES_INGRESO = 2 * 1024 * 1024
// Tope de lo que el archivo declara al descomprimirse: un .xlsx de 500 filas pesa muy poco; uno «muy comprimido» (una hoja
// de cientos de MB que entra en unos KB) se rechaza sin descomprimirlo.
const MAXIMO_BYTES_DESCOMPRIMIDOS = 20 * 1024 * 1024
const MAXIMO_ENTRADAS_ZIP = 200

type FilaIngresoExcel = { fila: number; sku: string; cantidad: string }

type ValidaIngresoExcel = { fila: number; producto_id: string; sku: string; nombre: string; cantidad: number }
type RechazadaIngresoExcel = { fila: number; sku: string; motivo: string }
type ResolucionIngresoExcel = { validas: ValidaIngresoExcel[]; rechazadas: RechazadaIngresoExcel[] }

const ILEGIBLE = 'No pudimos leer el archivo. Verificá que sea un .xlsx válido.'

// Lee solo el directorio central del zip (el filtro descarta cada entrada sin descomprimirla) y corta si declara
// demasiado contenido. Si el archivo miente sobre su tamaño, fflate no descomprime más de lo declarado.
async function revisarContenido(archivo: File): Promise<void> {
  let entradas = 0
  let total = 0
  try {
    unzipSync(new Uint8Array(await archivo.arrayBuffer()), {
      filter: (entrada) => {
        entradas += 1
        total += entrada.originalSize
        if (entradas > MAXIMO_ENTRADAS_ZIP || total > MAXIMO_BYTES_DESCOMPRIMIDOS) throw new ErrorPlanilla('El archivo es demasiado grande al abrirlo. Usá la plantilla ingreso.xlsx.')
        return false
      },
    })
  } catch (error) {
    if (error instanceof ErrorPlanilla) throw error
    console.error('revisión del .xlsx falló', error)
    throw new ErrorPlanilla(ILEGIBLE)
  }
}

// Valida tipo, tamaño (2 MB), contenido y encabezados `sku`/`cantidad`, y devuelve hasta 500 filas con datos (las en blanco
// se ignoran). Cualquier rechazo lanza `ErrorPlanilla` con un mensaje para la persona y no toca nada.
export async function leerPlanillaIngreso(archivo: File): Promise<FilaIngresoExcel[]> {
  const { filas } = await leerPlanilla(archivo, { maximoBytes: MAXIMO_BYTES_INGRESO, maximoFilas: MAXIMO_FILAS_INGRESO, revisar: revisarContenido })
  return filas.map(({ fila, sku, cantidad }) => ({ fila, sku, cantidad }))
}

// Plantilla sin fórmulas: solo los dos encabezados en texto.
export async function armarPlantillaIngreso(): Promise<Blob> {
  const { default: escribirXlsx } = await import('write-excel-file/browser')
  const encabezados = COLUMNAS_INGRESO.map((nombre) => ({ type: String, value: nombre, fontWeight: 'bold' as const }))
  return escribirXlsx(
    [encabezados],
    { sheet: 'Ingreso', columns: COLUMNAS_INGRESO.map(() => ({ width: 18 })), stickyRowsCount: 1 },
  ).toBlob()
}

export async function descargarPlantillaIngreso(): Promise<void> {
  descargarArchivo(await armarPlantillaIngreso(), NOMBRE_PLANTILLA_INGRESO)
}

// El servidor rechaza entera una lista con un SKU de más de 100 caracteres o una cantidad de más de 20 (22023). Un SKU tan largo
// no puede existir: el navegador lo informa como «SKU no existe» (recortado) sin enviarlo. Una cantidad tan larga sí se envía,
// reemplazada por un valor inválido de un carácter, para que el servidor aplique su orden de motivos (SKU vacío, repetido, no existe,
// inactivo y, al final, cantidad inválida) y cuente la fila en los SKU repetidos.
export const MAXIMO_LARGO_SKU = 100
export const MAXIMO_LARGO_CANTIDAD = 20
const CANTIDAD_INVALIDA = '?'

export async function resolverSkusIngreso(filas: readonly FilaIngresoExcel[]): Promise<ResolucionIngresoExcel> {
  const demasiadoLargas: RechazadaIngresoExcel[] = []
  const aEnviar: FilaIngresoExcel[] = []
  for (const fila of filas) {
    if (fila.sku.length > MAXIMO_LARGO_SKU) demasiadoLargas.push({ fila: fila.fila, sku: fila.sku.slice(0, MAXIMO_LARGO_SKU), motivo: 'SKU no existe' })
    else aEnviar.push(fila.cantidad.length > MAXIMO_LARGO_CANTIDAD ? { ...fila, cantidad: CANTIDAD_INVALIDA } : fila)
  }
  if (aEnviar.length === 0 && demasiadoLargas.length > 0) return { validas: [], rechazadas: demasiadoLargas }
  const { data, error } = await supabaseClient.rpc('resolver_skus_ingreso', { p_filas: aEnviar })
  if (error) throw error
  const resolucion = data as Partial<ResolucionIngresoExcel> | null
  const rechazadas = [...(resolucion?.rechazadas ?? []), ...demasiadoLargas].sort((a, b) => a.fila - b.fila)
  return { validas: resolucion?.validas ?? [], rechazadas }
}

export function mensajeDeErrorExcel(error: unknown): string {
  if (error instanceof ErrorPlanilla) return error.message
  console.error('No pudimos procesar el Excel de ingreso.', error)
  const e = error as { code?: string; message?: string } | null
  if (e?.code === '42501') return 'Tu rol no puede cargar ingresos por Excel. Puede que haya cambiado: recargá la página.'
  if (e?.code === '22023' && e.message) return e.message
  return 'No pudimos procesar el Excel. Intentá de nuevo.'
}

const MAXIMO_SKU_EN_AVISO = 5
const MAXIMO_DETALLES = 10

const nombreFila = (rechazada: RechazadaIngresoExcel) => (rechazada.sku === '' ? `fila ${rechazada.fila}` : `SKU ${rechazada.sku}`)

// Texto del aviso del formulario: «Cargamos 2 productos del Excel. 1 fila no se reconoció: SKU 9999x.» (prototipo), más el
// motivo de cada fila rechazada. El SKU es texto de la planilla: quien lo muestra lo hace siempre como texto plano.
export function avisoDeExcel(cargados: number, rechazadas: readonly RechazadaIngresoExcel[], sinCargar = 0): { texto: string; detalle: string[] } {
  const cabeza = cargados === 0
    ? 'No cargamos ningún producto del Excel.'
    : `Cargamos ${cargados} ${cargados === 1 ? 'producto' : 'productos'} del Excel.`
  const partes = [cabeza]
  if (rechazadas.length > 0) {
    const nombres = rechazadas.slice(0, MAXIMO_SKU_EN_AVISO).map(nombreFila)
    const resto = rechazadas.length - nombres.length
    partes.push(
      `${rechazadas.length} ${rechazadas.length === 1 ? 'fila no se reconoció' : 'filas no se reconocieron'}: ${nombres.join(', ')}${resto > 0 ? ` y ${resto} más` : ''}.`,
    )
  }
  if (sinCargar > 0) {
    partes.push(`El ingreso admite hasta ${MAXIMO_LINEAS} productos: ${sinCargar === 1 ? 'quedó 1 producto sin cargar' : `quedaron ${sinCargar} productos sin cargar`}. Registrá este ingreso y subí el resto en otro.`)
  }
  const detalle = rechazadas.slice(0, MAXIMO_DETALLES).map((rechazada) => `Fila ${rechazada.fila}: ${nombreFila(rechazada)} · ${rechazada.motivo}`)
  if (rechazadas.length > MAXIMO_DETALLES) detalle.push(`y ${rechazadas.length - MAXIMO_DETALLES} filas más`)
  return { texto: partes.join(' '), detalle }
}
