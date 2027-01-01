import { beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({ rpc: vi.fn(), readSheet: vi.fn() }))
vi.mock('./supabase', () => ({ supabaseClient: { rpc: mocks.rpc } }))
vi.mock('read-excel-file/browser', () => ({ readSheet: mocks.readSheet }))

import { exportarPublicacionesControl, filasPlanillaControl } from './exportarPublicacionesControl'
import { FILTROS_CONTROL_VACIOS, type PublicacionControl } from './controlPublicaciones'
import {
  ErrorImportacionControl, MAXIMO_BYTES_IMPORTACION, MAXIMO_FILAS_IMPORTACION, diaDeCelda, importarPublicacionesControl, leerPlanillaControl,
  normalizarHojaControl, validarImportacionControl, type FilaImportacion,
} from './importarPublicacionesControl'

const ENCABEZADO = ['Fecha', 'Producto', 'SKU', 'Acción', 'Cuenta', 'Cantidad', 'Suma stock', 'Estado', 'N.º o enlace', 'Cargó']
const archivo = (nombre: string, bytes = 10) => new File([new Uint8Array(bytes)], nombre)
const fila = (indice: number): FilaImportacion => ({
  indice, fecha: '2026-12-01', producto: '', sku: 'P-1', accion: 'Subida', cuenta: 'M1', cantidad: '1', suma_stock: '', estado: '', referencia: '', cargo: '',
})

describe('lectura del Excel de control de publicaciones', () => {
  beforeEach(() => { vi.clearAllMocks() })

  it('rechaza lo que no es .xlsx y lo que pesa más de 5 MB ANTES de parsear', async () => {
    await expect(leerPlanillaControl(archivo('datos.csv'))).rejects.toThrow('.xlsx')
    await expect(leerPlanillaControl(archivo('grande.xlsx', MAXIMO_BYTES_IMPORTACION + 1))).rejects.toThrow('5 MB')
    expect(mocks.readSheet).not.toHaveBeenCalled()
  })

  it('rechaza más de 2000 filas y un archivo sin las columnas esperadas', async () => {
    mocks.readSheet.mockResolvedValueOnce([ENCABEZADO, ...Array.from({ length: MAXIMO_FILAS_IMPORTACION + 1 }, () => ['2026-12-01', '', 'P-1', '', 'M1'])])
    await expect(leerPlanillaControl(archivo('mucho.xlsx'))).rejects.toThrow('más de 2000')
    mocks.readSheet.mockResolvedValueOnce([['Nada', 'Útil'], ['a', 'b']])
    await expect(leerPlanillaControl(archivo('raro.xlsx'))).rejects.toThrow('columnas esperadas')
  })

  it('lee las celdas como TEXTO (una fórmula no se evalúa), con fechas en AAAA-MM-DD y la fila de la hoja', () => {
    const hoja = [ENCABEZADO, [new Date(Date.UTC(2026, 11, 29)), 'Zapato', 1234, 'subida', 'M1', 3, 'Sí', 'Revisar', '=HYPERLINK("http://x")', 'ana@example.com']]
    const [f] = normalizarHojaControl(hoja)
    expect(f).toMatchObject({ indice: 2, fecha: '2026-12-29', sku: '1234', cantidad: '3', referencia: '=HYPERLINK("http://x")', cargo: 'ana@example.com' })
  })

  it('acepta fechas escritas como DD/MM/AAAA y deja vacío lo que no entiende', () => {
    expect(diaDeCelda('5/12/2026')).toBe('2026-12-05')
    expect(diaDeCelda('2026-12-05')).toBe('2026-12-05')
    expect(diaDeCelda('mañana')).toBe('')
  })

  it('ignora las filas totalmente vacías', () => {
    const filas = normalizarHojaControl([ENCABEZADO, [], ['2026-12-01', 'Zapato', 'P-1', '', 'M1'], [null, null]])
    expect(filas).toHaveLength(1)
    expect(filas[0].indice).toBe(3)
  })
})

describe('vista previa y carga por tandas', () => {
  beforeEach(() => { vi.clearAllMocks() })

  it('la vista previa traduce las filas del servidor (por posición) a las de la hoja', async () => {
    mocks.rpc.mockResolvedValueOnce({
      data: { filas: [{ indice: 2, resultado: 'error', motivo: 'Producto ambiguo' }], validas: 1, existen: 0, errores: 1, cuentas_nuevas: 1 }, error: null,
    })
    const previa = await validarImportacionControl('e1', [fila(5), fila(9)])
    expect(previa.filas[0]).toMatchObject({ indice: 9, motivo: 'Producto ambiguo' })
    expect(previa.cuentasNuevas).toBe(1)
    // El número de fila de la hoja no viaja al servidor.
    expect(mocks.rpc.mock.calls[0][1].p_filas[0]).not.toHaveProperty('indice')
  })

  it('carga en tandas de 200 y suma los resultados; los errores vuelven con la fila de la hoja', async () => {
    mocks.rpc
      .mockResolvedValueOnce({ data: { cargadas: 199, ya_existian: 0, con_error: 1, errores: [{ indice: 3, motivo: 'Cantidad no válida' }] }, error: null })
      .mockResolvedValueOnce({ data: { cargadas: 200, ya_existian: 0, con_error: 0, errores: [] }, error: null })
      .mockResolvedValueOnce({ data: { cargadas: 40, ya_existian: 10, con_error: 0, errores: [] }, error: null })
    const filas = Array.from({ length: 450 }, (_, i) => fila(i + 2))
    const progreso = vi.fn()
    const resumen = await importarPublicacionesControl('e1', filas, { alProgresar: progreso })
    expect(mocks.rpc).toHaveBeenCalledTimes(3)
    expect(mocks.rpc.mock.calls.map(([, a]) => a.p_filas.length)).toEqual([200, 200, 50])
    expect(resumen).toEqual({ cargadas: 439, yaExistian: 10, conError: 1, errores: [{ indice: 4, motivo: 'Cantidad no válida' }] })
    expect(progreso).toHaveBeenLastCalledWith(450, 450)
  })

  it('el tope por persona se informa con su texto y avisa lo ya cargado', async () => {
    mocks.rpc
      .mockResolvedValueOnce({ data: { cargadas: 200, ya_existian: 0, con_error: 0, errores: [] }, error: null })
      .mockResolvedValueOnce({ data: null, error: { code: '54000', message: 'x' } })
    const filas = Array.from({ length: 300 }, (_, i) => fila(i + 2))
    await expect(importarPublicacionesControl('e1', filas)).rejects.toThrow(/Superaste el límite de importación; reintentá en unos minutos.*200/)
    mocks.rpc.mockResolvedValueOnce({ data: null, error: { code: '54000' } })
    await expect(importarPublicacionesControl('e1', [fila(2)])).rejects.toBeInstanceOf(ErrorImportacionControl)
  })

  it('si falla una tanda posterior, el error trae lo ya cargado para que la pantalla lo muestre y recargue', async () => {
    mocks.rpc
      .mockResolvedValueOnce({ data: { cargadas: 150, ya_existian: 30, con_error: 20, errores: [] }, error: null })
      .mockResolvedValueOnce({ data: null, error: { code: '54000' } })
    const error = await importarPublicacionesControl('e1', Array.from({ length: 300 }, (_, i) => fila(i + 2))).catch((e: ErrorImportacionControl) => e)
    expect(error).toBeInstanceOf(ErrorImportacionControl)
    expect((error as ErrorImportacionControl).parcial).toMatchObject({ cargadas: 150, yaExistian: 30, conError: 20 })
  })

  it('una importación cancelada corta antes de la tanda siguiente', async () => {
    const control = new AbortController()
    mocks.rpc.mockImplementationOnce(async () => {
      control.abort()
      return { data: { cargadas: 200, ya_existian: 0, con_error: 0, errores: [] }, error: null }
    })
    await expect(importarPublicacionesControl('e1', Array.from({ length: 400 }, (_, i) => fila(i + 2)), { signal: control.signal })).rejects.toThrow('cancelada')
    expect(mocks.rpc).toHaveBeenCalledTimes(1)
  })
})

describe('exportación del Registro', () => {
  const publicacion = (extra: Partial<PublicacionControl>): PublicacionControl => ({
    id: 'p1', empresaId: 'e1', empresaNombre: 'Tienda', fecha: '2026-12-01', productoId: 'pr', productoNombre: 'Zapato', productoSku: null, productoCodigoWeb: null,
    cuentaId: 'c', cuentaNombre: 'M1', accion: 'Subida', cantidad: 2, sumaStock: false, estado: 'Revisar', referencia: null,
    cargadoPor: 'u', cargadoPorNombre: 'Ana Admin', creadoEn: '2026-12-01T10:00:00Z', actualizadoEn: '2026-12-01T10:00:00Z', ...extra,
  })

  it('neutraliza toda celda de texto que empiece con = + - @ y deja la cantidad como número', () => {
    const [celdas] = filasPlanillaControl([publicacion({ productoNombre: '=SUMA(A1)', referencia: '@x', cuentaNombre: '+54', cargadoPorNombre: '-1', productoSku: 'SKU' })])
    expect(celdas.map((c) => (c ? c.value : null))).toEqual(['2026-12-01', "'=SUMA(A1)", 'SKU', null, 'Subida', "'+54", 2, 'No', 'Revisar', "'@x", "'-1"])
  })

  it('pide los lotes con el cursor del anterior hasta el último y manda los filtros', async () => {
    const rpc = (n: number, prefijo: string) => Array.from({ length: n }, (_, i) => ({
      id: `${prefijo}${i}`, empresa_id: 'e1', empresa_nombre: 'T', fecha: '2026-12-01', producto_id: 'pr', producto_nombre: 'Z', producto_sku: null, cuenta_id: 'c',
      cuenta_nombre: 'M1', accion: 'Subida', cantidad: 1, suma_stock: false, estado: 'Revisar', referencia: null, cargado_por: 'u', cargado_por_nombre: 'Ana',
      created_at: `2026-12-01T10:00:${String(i % 60).padStart(2, '0')}Z`, updated_at: '2026-12-01T10:00:00Z',
    }))
    mocks.rpc.mockResolvedValueOnce({ data: rpc(1000, 'a'), error: null }).mockResolvedValueOnce({ data: rpc(5, 'b'), error: null })
    vi.doMock('write-excel-file/browser', () => ({ default: () => ({ toBlob: async () => new Blob(['x']) }) }))
    const progreso = vi.fn()
    await exportarPublicacionesControl({ ...FILTROS_CONTROL_VACIOS, empresaId: 'e1', estado: 'Publicar' }, { alProgresar: progreso })
    expect(mocks.rpc).toHaveBeenCalledTimes(2)
    expect(mocks.rpc.mock.calls[0][1]).toMatchObject({ p_empresa: 'e1', p_estado: 'Publicar', p_cursor_id: null, p_limite: 1000 })
    // El cursor viaja entero (fecha, momento de carga e id) y es el de la última fila del lote anterior; el segundo lote no repite filas.
    expect(mocks.rpc.mock.calls[1][1]).toMatchObject({ p_cursor_id: 'a999', p_cursor_fecha: '2026-12-01', p_cursor_creado: '2026-12-01T10:00:39Z' })
    expect(mocks.rpc.mock.calls[0][1]).toMatchObject({ p_cursor_fecha: null, p_cursor_creado: null })
    expect(progreso).toHaveBeenLastCalledWith(1005)
  })

  it('lleva «Código web» después del SKU', () => {
    const exportada = filasPlanillaControl([publicacion({ productoSku: 'SKU', productoCodigoWeb: '1042' })])
    expect(exportada[0][3]).toMatchObject({ value: '1042' })
  })

  it('un archivo exportado se puede volver a importar: se quita el apóstrofo de neutralización', () => {
    const exportada = filasPlanillaControl([publicacion({ productoNombre: 'Zapato', productoSku: '-123', cuentaNombre: '+54 Norte', cargadoPorNombre: '@ana' })])
    // La exportación suma «Código web» tras el SKU; la importación ignora esa columna.
    const hoja = [[...ENCABEZADO.slice(0, 3), 'Código web', ...ENCABEZADO.slice(3)], exportada[0].map((c) => (c ? c.value : null))]
    const [f] = normalizarHojaControl(hoja)
    expect(f).toMatchObject({ sku: '-123', cuenta: '+54 Norte', cargo: '@ana', producto: 'Zapato', fecha: '2026-12-01', cantidad: '2' })
  })

  it('una exportación cancelada no pide nada', async () => {
    const control = new AbortController()
    control.abort()
    await expect(exportarPublicacionesControl(FILTROS_CONTROL_VACIOS, { signal: control.signal })).rejects.toThrow('cancelada')
    expect(mocks.rpc).not.toHaveBeenCalled()
  })

  it('un permiso faltante se informa sin exponer el error del servidor', async () => {
    mocks.rpc.mockResolvedValueOnce({ data: null, error: { code: '42501', message: 'detalle interno' } })
    await expect(exportarPublicacionesControl(FILTROS_CONTROL_VACIOS)).rejects.toThrow('No tenés permiso para exportar el control de publicaciones.')
  })
})
