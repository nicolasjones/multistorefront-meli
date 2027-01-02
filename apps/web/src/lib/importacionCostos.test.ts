import { strToU8, zipSync } from 'fflate'
import { describe, expect, it, vi } from 'vitest'
import {
  COLUMNAS_MODELO, ErrorImportacion, MAXIMO_BYTES_IMPORTACION, MAXIMO_FILAS_IMPORTACION, aplicarTandaImportacion, comoTexto, cursorSiguiente, csvDeFallidas,
  etiquetaOrigen, filasParaServidor, leerListaProveedor, listarHistorial, modeloCsv, previsualizarImportacion, tandasDeImportacion,
  type FilaVistaImportacion, type TandaHistorial,
} from './importacionCostos'

type Celda = string | number | { f: string; v: string }

// Arma un .xlsx mínimo (primera hoja con textos compartidos, números y, si se pide, una fórmula).
function xlsx(filas: Celda[][], opciones: { sinRelaciones?: boolean } = {}): Uint8Array {
  const compartidas: string[] = []
  const celdas = (fila: Celda[], numero: number) => fila.map((celda, columna) => {
    const ref = `${String.fromCharCode(65 + columna)}${numero}`
    if (typeof celda === 'number') return `<c r="${ref}"><v>${celda}</v></c>`
    if (typeof celda === 'string') {
      compartidas.push(celda)
      return `<c r="${ref}" t="s"><v>${compartidas.length - 1}</v></c>`
    }
    return `<c r="${ref}"><f>${celda.f}</f><v>${celda.v}</v></c>`
  }).join('')
  const hoja = `<?xml version="1.0"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>${
    filas.map((fila, i) => `<row r="${i + 1}">${celdas(fila, i + 1)}</row>`).join('')}</sheetData></worksheet>`
  const texto = `<?xml version="1.0"?><sst xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">${compartidas.map((t) => `<si><t>${t}</t></si>`).join('')}</sst>`
  return zipSync({
    'xl/workbook.xml': strToU8('<?xml version="1.0"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="Hoja1" sheetId="1" r:id="rId1"/></sheets></workbook>'),
    ...(opciones.sinRelaciones ? {} : { 'xl/_rels/workbook.xml.rels': strToU8('<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="x" Target="worksheets/sheet1.xml"/></Relationships>') }),
    'xl/sharedStrings.xml': strToU8(texto),
    'xl/worksheets/sheet1.xml': strToU8(hoja),
  })
}

const archivo = (nombre: string, contenido: Uint8Array | string) => {
  const bytes = typeof contenido === 'string' ? strToU8(contenido) : contenido
  return { name: nombre, size: bytes.length, arrayBuffer: async () => bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer }
}

describe('leerListaProveedor · .xlsx', () => {
  it('lee el código, el costo y la moneda de la primera hoja, con el número de fila del archivo', async () => {
    const filas = await leerListaProveedor(archivo('lista.xlsx', xlsx([['Código del proveedor', 'Costo', 'Moneda'], ['PV-1', 14.64, 'usd'], ['PV-2', '1.250,50', ''], ['', '', '']])))
    expect(filas).toEqual([
      { fila: 2, codigo: 'PV-1', costo: 14.64, costo_texto: '14.64', moneda: 'USD' },
      { fila: 3, codigo: 'PV-2', costo: null, costo_texto: '1.250,50', moneda: null },
    ])
  })

  it('descarta el ruido de coma flotante de Excel', async () => {
    const filas = await leerListaProveedor(archivo('lista.xlsx', xlsx([['sku', 'costo'], ['A', 14.640000000000001]])))
    expect(filas[0]).toMatchObject({ costo: 14.64, costo_texto: '14.64' })
  })

  it('rechaza un archivo con fórmulas sin evaluarlas', async () => {
    const bytes = xlsx([['sku', 'costo'], ['A', { f: 'SUM(1,2)', v: '3' }]])
    await expect(leerListaProveedor(archivo('lista.xlsx', bytes))).rejects.toThrow(/fórmulas/)
  })

  it('rechaza lo que no es un Excel aunque termine en .xlsx', async () => {
    await expect(leerListaProveedor(archivo('lista.xlsx', 'no soy un zip'))).rejects.toBeInstanceOf(ErrorImportacion)
  })

  it('resuelve la hoja aunque falten las relaciones del libro', async () => {
    const filas = await leerListaProveedor(archivo('lista.xlsx', xlsx([['sku', 'costo'], ['A', 5]], { sinRelaciones: true })))
    expect(filas).toHaveLength(1)
  })

  it('corta un archivo que descomprimido es demasiado grande (no confía en el tamaño comprimido)', async () => {
    const grande = zipSync({
      'xl/workbook.xml': strToU8('<workbook/>'),
      'xl/worksheets/sheet1.xml': strToU8(`<worksheet>${' '.repeat(9 * 1024 * 1024)}</worksheet>`),
    })
    expect(grande.length).toBeLessThan(MAXIMO_BYTES_IMPORTACION)
    await expect(leerListaProveedor(archivo('lista.xlsx', grande))).rejects.toThrow(/demasiado grande/)
  })

  it('exige las columnas de código y de costo', async () => {
    await expect(leerListaProveedor(archivo('lista.xlsx', xlsx([['nombre', 'otra'], ['A', 1]])))).rejects.toThrow(/Faltan columnas/)
  })
})

describe('leerListaProveedor · CSV y límites', () => {
  it('lee un CSV con punto y coma y el encabezado del modelo', async () => {
    const filas = await leerListaProveedor(archivo('lista.csv', 'codigo_proveedor_o_sku;costo;moneda\nPV-1;14,64;ARS\n'))
    expect(filas).toEqual([{ fila: 2, codigo: 'PV-1', costo: 14.64, costo_texto: '14,64', moneda: 'ARS' }])
  })

  it('rechaza un formato no admitido, un archivo vacío y uno de más de 2 MB', async () => {
    await expect(leerListaProveedor(archivo('lista.pdf', 'x'))).rejects.toThrow(/no es un archivo admitido/)
    await expect(leerListaProveedor(archivo('lista.csv', ''))).rejects.toThrow(/vacío/)
    await expect(leerListaProveedor({ name: 'lista.csv', size: MAXIMO_BYTES_IMPORTACION + 1, arrayBuffer: async () => new ArrayBuffer(0) })).rejects.toThrow(/2 MB/)
  })

  it('rechaza más de 1.500 filas', async () => {
    const lineas = ['sku,costo', ...Array.from({ length: MAXIMO_FILAS_IMPORTACION + 1 }, (_, i) => `A${i},1`)]
    await expect(leerListaProveedor(archivo('lista.csv', lineas.join('\n')))).rejects.toThrow(/1\.500 filas/)
  })

  it('un CSV que no es UTF-8 no avanza', async () => {
    await expect(leerListaProveedor(archivo('lista.csv', new Uint8Array([0x73, 0x6b, 0x75, 0x2c, 0xff, 0xfe])))).rejects.toThrow(/UTF-8/)
  })

  it('el modelo trae las tres columnas', () => {
    expect(modeloCsv().trim().split(',')).toEqual([...COLUMNAS_MODELO])
  })
})

describe('archivo de errores', () => {
  it('antepone «\'» a lo que Excel evaluaría como fórmula', () => {
    expect(comoTexto('=1+1')).toBe("'=1+1")
    expect(comoTexto('+5')).toBe("'+5")
    expect(comoTexto('-3')).toBe("'-3")
    expect(comoTexto('@x')).toBe("'@x")
    expect(comoTexto('\tx')).toBe("'\tx")
    expect(comoTexto('normal')).toBe('normal')
  })

  it('descarga solo las filas que fallan con su motivo', () => {
    const archivoLeido = [
      { fila: 2, codigo: 'OK', costo: 1, costo_texto: '1', moneda: null },
      { fila: 3, codigo: '=HYPERLINK("x")', costo: null, costo_texto: '-3', moneda: 'USD' },
    ]
    const vista = { filas: [
      { fila: 2, codigo: 'OK', error: null },
      { fila: 3, codigo: '=HYPERLINK("x")', error: 'Costo inválido' },
    ] as FilaVistaImportacion[] }
    const csv = csvDeFallidas(vista, archivoLeido)
    expect(csv.split('\n')[0]).toBe('fila,codigo_proveedor_o_sku,costo,moneda,motivo')
    expect(csv).toContain(`3,"'=HYPERLINK(""x"")",'-3,USD,Costo inválido`)
    expect(csv).not.toContain('OK')
  })
})

const fila = (parcial: Partial<FilaVistaImportacion>): FilaVistaImportacion => ({
  fila: 2, codigo: 'A', producto_id: 'p1', sku: 'A', nombre: 'A', moneda: 'ARS', proveedor_id: null, proveedor_nombre: null, modo: 'mano', costo_antes: 1, costo_despues: 2,
  lista_antes: 1, lista_despues: 1, actualizado: '2027-01-01T00:00:00Z', huella: 'h', error: null, no_calculable: null, cambia: true, costo_leido: 2, ...parcial,
})

describe('llamadas al servidor', () => {
  it('previsualiza con las filas normalizadas (sin texto de más)', async () => {
    const rpc = vi.fn().mockResolvedValue({ data: { afectados: 0, sin_cambio: 0, con_error: 0, no_calculables: 0, filas: [] }, error: null })
    await previsualizarImportacion({ rpc } as never, [{ fila: 2, codigo: 'A', costo: 1, costo_texto: '1', moneda: null }])
    expect(rpc).toHaveBeenCalledWith('previsualizar_importacion_costos', { p_filas: [{ fila: 2, codigo: 'A', costo: 1 }] })
    expect(filasParaServidor([{ fila: 3, codigo: 'B', costo: null, costo_texto: 'x', moneda: 'USD' }])).toEqual([{ fila: 3, codigo: 'B', costo: null, moneda: 'USD' }])
  })

  it('arma tandas de hasta el tamaño pedido con solo las filas correctas que cambian', () => {
    const vista = { filas: [fila({ fila: 2 }), fila({ fila: 3, error: 'x', producto_id: null, cambia: false }), fila({ fila: 4, producto_id: 'p2' }), fila({ fila: 5, producto_id: 'p3', cambia: false })] }
    const tandas = tandasDeImportacion(vista, 1)
    expect(tandas.map((t) => t.map((f) => f.fila))).toEqual([[2], [4]])
  })

  it('aplica una tanda con sus versiones y las filas del archivo, modo excel', async () => {
    const rpc = vi.fn().mockResolvedValue({ data: { lote_id: 'l', aplicados: 1, repetido: false }, error: null })
    const archivoLeido = [{ fila: 2, codigo: 'A', costo: 2, costo_texto: '2', moneda: null }, { fila: 3, codigo: 'B', costo: 5, costo_texto: '5', moneda: null }]
    await aplicarTandaImportacion({ rpc } as never, archivoLeido, [fila({ fila: 2 })], 'clave', true)
    expect(rpc).toHaveBeenCalledWith('aplicar_actualizacion_precios', {
      p_modo: 'excel',
      p_parametros: { filas: [{ fila: 2, codigo: 'A', costo: 2 }], versiones: { p1: { u: '2027-01-01T00:00:00Z', h: 'h' } } },
      p_clave: 'clave',
      p_confirmo_bajo_minimo: true,
    })
  })

  it('propaga el error de la base', async () => {
    const error = { code: 'PT412', message: 'conflicto' }
    await expect(aplicarTandaImportacion({ rpc: vi.fn().mockResolvedValue({ data: null, error }) } as never, [], [fila({})], 'c')).rejects.toBe(error)
  })
})

describe('historial', () => {
  const tanda = (hay_mas: boolean): TandaHistorial => ({ total: 3, hay_mas, filas: [
    { id: 'a', creado_en: '2027-01-03T00:00:00Z', producto_id: 'p', producto_nombre: 'P', sku: 'S', moneda: 'ARS', proveedor_id: null, proveedor_nombre: null, campo: 'costo', valor_anterior: 1, valor_nuevo: 2, origen: 'excel', usuario: 'Ana' },
    { id: 'b', creado_en: '2027-01-02T00:00:00Z', producto_id: 'p', producto_nombre: 'P', sku: 'S', moneda: 'ARS', proveedor_id: null, proveedor_nombre: null, campo: 'precio', valor_anterior: null, valor_nuevo: 2, origen: 'ficha', usuario: 'Ana' },
  ] })

  it('pide la tanda con los filtros y el cursor (vacíos = sin filtro)', async () => {
    const rpc = vi.fn().mockResolvedValue({ data: tanda(true), error: null })
    await listarHistorial({ rpc } as never, { proveedor: '', busqueda: '  ' }, null)
    await listarHistorial({ rpc } as never, { proveedor: 'pv', busqueda: ' caja ' }, { creado_en: 'x', id: 'y' })
    expect(rpc).toHaveBeenNthCalledWith(1, 'listar_historial_precios', { p_proveedor: null, p_busqueda: null, p_cursor: null })
    expect(rpc).toHaveBeenNthCalledWith(2, 'listar_historial_precios', { p_proveedor: 'pv', p_busqueda: 'caja', p_cursor: { creado_en: 'x', id: 'y' } })
  })

  it('el cursor es la última fila si hay más y ninguno si no', () => {
    expect(cursorSiguiente(tanda(true))).toEqual({ creado_en: '2027-01-02T00:00:00Z', id: 'b' })
    expect(cursorSiguiente(tanda(false))).toBeNull()
    expect(etiquetaOrigen('excel')).toBe('Excel')
    expect(etiquetaOrigen('recalculo')).toBe('Recálculo')
  })
})
