import { descargarArchivo, neutralizarFormula } from './exportarClientes'
import { hoyEnOrganizacion } from './periodosRanking'
import { aPublicacion, parametrosFiltro, type FiltrosControl, type PublicacionControl, type PublicacionRpc } from './controlPublicaciones'
import { supabaseClient } from './supabase'

// Exportación del Registro a .xlsx (F-MLP-11, RF-MLP-12/14). Los lotes salen de `public.exportar_publicaciones_control` (la base exige
// `lectura` y acota a las empresas accesibles; cada lote deja un evento de Actividad con el conteo de sus filas); acá solo se arma el archivo.

export { descargarArchivo }
export const TAMANO_LOTE_EXPORTACION_CONTROL = 1000
export const NOMBRE_HOJA_CONTROL = 'Publicaciones'

export class ErrorExportacionControl extends Error {
  constructor(mensaje: string) {
    super(mensaje)
    this.name = 'ErrorExportacionControl'
  }
}

const COLUMNAS: ReadonlyArray<{ encabezado: string; valor: (p: PublicacionControl) => string | number; ancho: number }> = [
  { encabezado: 'Fecha', valor: (p) => p.fecha, ancho: 12 },
  { encabezado: 'Producto', valor: (p) => p.productoNombre, ancho: 34 },
  { encabezado: 'SKU', valor: (p) => p.productoSku ?? '', ancho: 16 },
  { encabezado: 'Código web', valor: (p) => p.productoCodigoWeb ?? '', ancho: 16 },
  { encabezado: 'Acción', valor: (p) => p.accion, ancho: 12 },
  { encabezado: 'Cuenta', valor: (p) => p.cuentaNombre, ancho: 16 },
  { encabezado: 'Cantidad', valor: (p) => p.cantidad, ancho: 10 },
  { encabezado: 'Suma stock', valor: (p) => (p.sumaStock ? 'Sí' : 'No'), ancho: 12 },
  { encabezado: 'Estado', valor: (p) => p.estado, ancho: 12 },
  { encabezado: 'N.º o enlace', valor: (p) => p.referencia ?? '', ancho: 30 },
  { encabezado: 'Cargó', valor: (p) => p.cargadoPorNombre, ancho: 22 },
]

// Toda celda de texto que empiece con = + - @ sale neutralizada (con apóstrofo previo); la cantidad va como número.
export function filasPlanillaControl(filas: readonly PublicacionControl[]) {
  return filas.map((fila) => COLUMNAS.map((columna) => {
    const valor = columna.valor(fila)
    if (typeof valor === 'number') return { type: Number, value: valor }
    return valor === '' ? null : { type: String, value: neutralizarFormula(valor) }
  }))
}

function mensajeDeExportacion(error: { code?: string } | null): string {
  if (error?.code === '42501') return 'No tenés permiso para exportar el control de publicaciones.'
  if (error?.code === 'PT404') return 'La tienda ya no está disponible. Elegí otra e intentá de nuevo.'
  return 'No pudimos exportar las publicaciones. Intentá de nuevo.'
}

export async function exportarPublicacionesControl(
  filtros: FiltrosControl,
  { alProgresar, signal }: { alProgresar?: (descargadas: number) => void; signal?: AbortSignal } = {},
): Promise<Blob> {
  const filas: PublicacionControl[] = []
  let ultima: PublicacionControl | null = null
  for (;;) {
    if (signal?.aborted) throw new ErrorExportacionControl('Exportación cancelada')
    const respuesta: { data: PublicacionRpc[] | null; error: { code?: string } | null } = await supabaseClient.rpc('exportar_publicaciones_control', {
      ...parametrosFiltro(filtros),
      p_cursor_fecha: ultima?.fecha ?? null,
      p_cursor_creado: ultima?.creadoEn ?? null,
      p_cursor_id: ultima?.id ?? null,
      p_limite: TAMANO_LOTE_EXPORTACION_CONTROL,
    })
    if (respuesta.error) throw new ErrorExportacionControl(mensajeDeExportacion(respuesta.error))
    const lote: PublicacionControl[] = (respuesta.data ?? []).map(aPublicacion)
    filas.push(...lote)
    alProgresar?.(filas.length)
    if (lote.length < TAMANO_LOTE_EXPORTACION_CONTROL) break
    ultima = lote[lote.length - 1]
  }
  try {
    const { default: escribirXlsx } = await import('write-excel-file/browser')
    const encabezados = COLUMNAS.map((columna) => ({ type: String, value: columna.encabezado, fontWeight: 'bold' as const }))
    return await escribirXlsx(
      [encabezados, ...filasPlanillaControl(filas)],
      { sheet: NOMBRE_HOJA_CONTROL, columns: COLUMNAS.map((columna) => ({ width: columna.ancho })), stickyRowsCount: 1 },
    ).toBlob()
  } catch (error) {
    console.error('armado del .xlsx falló', error)
    throw new ErrorExportacionControl('No pudimos armar el archivo. Intentá de nuevo.')
  }
}

export const nombreArchivoControl = (fecha: Date = new Date()) => `control-publicaciones-${hoyEnOrganizacion(fecha)}.xlsx`
