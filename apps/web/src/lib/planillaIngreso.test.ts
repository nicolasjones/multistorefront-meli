// @vitest-environment node
import { strFromU8, unzipSync, zipSync } from 'fflate'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({ rpc: vi.fn() }))
vi.mock('./supabase', () => ({ supabaseClient: { rpc: mocks.rpc } }))

import { ErrorPlanilla } from './cargaStock'
import {
  MAXIMO_FILAS_INGRESO, armarPlantillaIngreso, avisoDeExcel, leerPlanillaIngreso, mensajeDeErrorExcel, resolverSkusIngreso,
} from './planillaIngreso'

type Valor = string | number | null

async function xlsxDe(filas: Valor[][], nombre = 'ingreso.xlsx') {
  const { default: escribirXlsx } = await import('write-excel-file/browser')
  const datos = filas.map((fila) => fila.map((valor) => {
    if (valor === null) return null
    return typeof valor === 'number' ? { type: Number, value: valor } : { type: String, value: valor }
  }))
  return new File([await escribirXlsx(datos).toBlob()], nombre)
}

const ENCABEZADO: Valor[] = ['sku', 'cantidad']

describe('leerPlanillaIngreso (RF-STK-22-1, -4)', () => {
  it('lee sku y cantidad de la primera hoja: el SKU numérico es texto y se recortan los espacios', async () => {
    const filas = await leerPlanillaIngreso(await xlsxDe([ENCABEZADO, ['  ABC-1 ', 30], [1234, '15'], ['00456', 2]]))
    expect(filas).toEqual([
      { fila: 2, sku: 'ABC-1', cantidad: '30' },
      { fila: 3, sku: '1234', cantidad: '15' },
      { fila: 4, sku: '00456', cantidad: '2' },
    ])
  })

  it('ignora las filas en blanco sin correr la numeración y no devuelve la columna motivo', async () => {
    const filas = await leerPlanillaIngreso(await xlsxDe([['SKU', 'Cantidad', 'motivo'], ['A', 1, 'x'], [null, null, null], ['B', 2, null]]))
    expect(filas).toEqual([{ fila: 2, sku: 'A', cantidad: '1' }, { fila: 4, sku: 'B', cantidad: '2' }])
  })

  it('rechaza un archivo que no es .xlsx, sin leerlo', async () => {
    await expect(leerPlanillaIngreso(new File(['sku,cantidad'], 'ingreso.csv'))).rejects.toThrow('debe ser una planilla Excel (.xlsx)')
  })

  it('rechaza un .xlsx de más de 2 MB antes de leerlo', async () => {
    const grande = new File([new Uint8Array(2 * 1024 * 1024 + 1)], 'ingreso.xlsx')
    await expect(leerPlanillaIngreso(grande)).rejects.toThrow('pesa más de 2 MB')
  })

  it('rechaza un archivo vacío o dañado con un mensaje claro', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined)
    await expect(leerPlanillaIngreso(new File([], 'ingreso.xlsx'))).rejects.toThrow('No pudimos leer el archivo')
    await expect(leerPlanillaIngreso(new File(['no soy un zip'], 'ingreso.xlsx'))).rejects.toBeInstanceOf(ErrorPlanilla)
  })

  it('rechaza una planilla sin filas con datos y otra sin los encabezados sku y cantidad', async () => {
    await expect(leerPlanillaIngreso(await xlsxDe([ENCABEZADO, [null, null]]))).rejects.toThrow('no tiene filas con datos')
    await expect(leerPlanillaIngreso(await xlsxDe([['codigo', 'cantidad'], ['A', 1]]))).rejects.toThrow('encabezados «sku» y «cantidad»')
  })

  it('acepta 500 filas y rechaza 501 con el tope de este ingreso', async () => {
    const datos = (n: number): Valor[][] => Array.from({ length: n }, (_, i) => [`S${i}`, 1])
    expect(await leerPlanillaIngreso(await xlsxDe([ENCABEZADO, ...datos(MAXIMO_FILAS_INGRESO)]))).toHaveLength(500)
    await expect(leerPlanillaIngreso(await xlsxDe([ENCABEZADO, ...datos(MAXIMO_FILAS_INGRESO + 1)]))).rejects.toThrow('más de 500 filas')
  })

  it('rechaza un .xlsx muy comprimido (zip bomb) sin descomprimirlo', async () => {
    // 25 MB de ceros entran en unos KB: pesa poco pero declara mucho al abrirse.
    const bomba = zipSync({ 'xl/worksheets/sheet1.xml': new Uint8Array(25 * 1024 * 1024) }, { level: 9 })
    expect(bomba.length).toBeLessThan(2 * 1024 * 1024)
    const inicio = Date.now()
    await expect(leerPlanillaIngreso(new File([bomba], 'ingreso.xlsx'))).rejects.toThrow('demasiado grande al abrirlo')
    expect(Date.now() - inicio).toBeLessThan(2000)
  })

  it('rechaza un .xlsx con demasiadas entradas', async () => {
    const entradas = Object.fromEntries(Array.from({ length: 250 }, (_, i) => [`xl/e${i}.xml`, new Uint8Array(1)]))
    await expect(leerPlanillaIngreso(new File([zipSync(entradas)], 'ingreso.xlsx'))).rejects.toThrow('demasiado grande al abrirlo')
  })
})

describe('plantilla ingreso.xlsx', () => {
  it('trae solo los encabezados sku y cantidad, como texto y sin fórmulas', async () => {
    const archivos = unzipSync(new Uint8Array(await (await armarPlantillaIngreso()).arrayBuffer()))
    const ruta = Object.keys(archivos).find((r) => r.endsWith('sharedStrings.xml'))
    const textos = ruta ? strFromU8(archivos[ruta]) : ''
    for (const columna of ['sku', 'cantidad']) expect(textos).toContain(`>${columna}<`)
    expect(textos).not.toContain('>motivo<')
    for (const [nombre, contenido] of Object.entries(archivos)) {
      if (nombre.includes('worksheets/')) expect(strFromU8(contenido)).not.toMatch(/<f[ >]/)
    }
  })
})

describe('resolverSkusIngreso', () => {
  beforeEach(() => { vi.clearAllMocks() })

  it('envía las filas tal como salen de la planilla y devuelve lo resuelto', async () => {
    const resolucion = { validas: [{ fila: 2, producto_id: 'p1', sku: 'A', nombre: 'Uno', cantidad: 3 }], rechazadas: [{ fila: 3, sku: 'Z', motivo: 'SKU no existe' }] }
    mocks.rpc.mockResolvedValue({ data: resolucion, error: null })
    const filas = [{ fila: 2, sku: 'A', cantidad: '3' }, { fila: 3, sku: 'Z', cantidad: '1' }]
    expect(await resolverSkusIngreso(filas)).toEqual(resolucion)
    expect(mocks.rpc).toHaveBeenCalledWith('resolver_skus_ingreso', { p_filas: filas })
  })

  it('no envía un SKU de más de 100 caracteres y reemplaza una cantidad de más de 20 por un valor inválido para que el servidor decida el motivo', async () => {
    mocks.rpc.mockResolvedValue({ data: { validas: [], rechazadas: [{ fila: 4, sku: 'B', motivo: 'Cantidad inválida' }] }, error: null })
    const resolucion = await resolverSkusIngreso([
      { fila: 2, sku: 'A', cantidad: '3' },
      { fila: 3, sku: 'x'.repeat(101), cantidad: '1' },
      { fila: 4, sku: 'B', cantidad: '9'.repeat(21) },
      { fila: 5, sku: '', cantidad: '9'.repeat(21) },
    ])
    expect(mocks.rpc).toHaveBeenCalledWith('resolver_skus_ingreso', {
      p_filas: [{ fila: 2, sku: 'A', cantidad: '3' }, { fila: 4, sku: 'B', cantidad: '?' }, { fila: 5, sku: '', cantidad: '?' }],
    })
    expect(resolucion.rechazadas).toEqual([
      { fila: 3, sku: 'x'.repeat(100), motivo: 'SKU no existe' },
      { fila: 4, sku: 'B', motivo: 'Cantidad inválida' },
    ])
  })

  it('si todas las filas se rechazan en el navegador no llama al servidor', async () => {
    mocks.rpc.mockClear()
    const resolucion = await resolverSkusIngreso([{ fila: 2, sku: 'x'.repeat(101), cantidad: '1' }])
    expect(mocks.rpc).not.toHaveBeenCalled()
    expect(resolucion.validas).toEqual([])
    expect(resolucion.rechazadas).toHaveLength(1)
  })

  it('propaga el error de la base y tolera una respuesta vacía', async () => {
    const error = { code: '42501', message: 'Tu rol no puede registrar ingresos de mercadería' }
    mocks.rpc.mockResolvedValueOnce({ data: null, error })
    await expect(resolverSkusIngreso([])).rejects.toBe(error)
    mocks.rpc.mockResolvedValueOnce({ data: null, error: null })
    expect(await resolverSkusIngreso([])).toEqual({ validas: [], rechazadas: [] })
  })
})

describe('avisoDeExcel y mensajes (RF-STK-22-3)', () => {
  it('usa la redacción del prototipo con una fila no reconocida', () => {
    const { texto, detalle } = avisoDeExcel(2, [{ fila: 4, sku: '9999x', motivo: 'SKU no existe' }])
    expect(texto).toBe('Cargamos 2 productos del Excel. 1 fila no se reconoció: SKU 9999x.')
    expect(detalle).toEqual(['Fila 4: SKU 9999x · SKU no existe'])
  })

  it('pluraliza, nombra la fila cuando el SKU está vacío y resume las que sobran', () => {
    const rechazadas = Array.from({ length: 7 }, (_, i) => ({ fila: i + 2, sku: i === 0 ? '' : `X${i}`, motivo: 'SKU no existe' }))
    const { texto } = avisoDeExcel(1, rechazadas)
    expect(texto).toBe('Cargamos 1 producto del Excel. 7 filas no se reconocieron: fila 2, SKU X1, SKU X2, SKU X3, SKU X4 y 2 más.')
  })

  it('sin ninguna fila válida lo dice y avisa cuántos productos pasan el tope de 100', () => {
    expect(avisoDeExcel(0, [{ fila: 2, sku: 'Z', motivo: 'SKU no existe' }]).texto).toBe('No cargamos ningún producto del Excel. 1 fila no se reconoció: SKU Z.')
    expect(avisoDeExcel(100, [], 20).texto).toContain('quedaron 20 productos sin cargar')
  })

  it('el SKU de la planilla queda como texto tal cual, sin interpretarse', () => {
    const { texto } = avisoDeExcel(0, [{ fila: 2, sku: '=HYPERLINK("http://x")<b>', motivo: 'SKU no existe' }])
    expect(texto).toContain('SKU =HYPERLINK("http://x")<b>')
  })

  it('traduce los errores del Excel y del servidor', () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined)
    expect(mensajeDeErrorExcel(new ErrorPlanilla('La planilla está vacía.'))).toBe('La planilla está vacía.')
    expect(mensajeDeErrorExcel({ code: '42501' })).toContain('Tu rol no puede')
    expect(mensajeDeErrorExcel({ code: '22023', message: 'La planilla admite hasta 500 filas' })).toBe('La planilla admite hasta 500 filas')
    expect(mensajeDeErrorExcel(new Error('boom'))).toBe('No pudimos procesar el Excel. Intentá de nuevo.')
  })
})
