import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { avisarCambioEmpresaActiva } from '../../lib/cambioEmpresaActiva'

const mocks = vi.hoisted(() => ({
  rpc: vi.fn(),
  descargarCsv: vi.fn(),
  capacidades: { preciosMasivos: true, edicionEnTodasLasTiendas: true, promociones: false, nivelesProductos: {} } as Record<string, unknown>,
}))
vi.mock('../../lib/supabase', () => ({ supabaseClient: { rpc: mocks.rpc } }))
vi.mock('../../hooks/useCapacidadesPrecios', () => ({
  useCapacidadesPrecios: () => ({ capacidades: mocks.capacidades, cargando: false, hayError: false }),
}))
vi.mock('../../lib/migracionCsv', async (original) => ({ ...(await original<typeof import('../../lib/migracionCsv')>()), descargarCsv: mocks.descargarCsv }))

import { ImportarLista } from './ImportarLista'

const fila = (extra: Record<string, unknown>) => ({
  fila: 2, codigo: 'PV-1', producto_id: 'p1', sku: 'S1', nombre: 'Joystick', moneda: 'USD', proveedor_id: 'prov1', proveedor_nombre: 'Proveedor Blue', modo: 'calculado',
  costo_antes: 10, costo_despues: 10.5, lista_antes: 14.5, lista_despues: 15.23, actualizado: '2027-01-01T00:00:00Z', huella: 'h1', error: null,
  no_calculable: null, omitido: null, cambia: true, costo_leido: 10.5, ...extra,
})
const VISTA = {
  afectados: 2, sin_cambio: 0, con_error: 1, no_calculables: 0, bajo_minimo: null,
  filas: [
    fila({}),
    fila({ fila: 3, codigo: 'PV-2', producto_id: 'p2', nombre: 'Cable a mano', modo: 'mano', moneda: 'ARS', costo_antes: 100, costo_despues: 105, lista_antes: 300, lista_despues: 300, huella: 'h2' }),
    fila({ fila: 4, codigo: 'NO-EXISTE', producto_id: null, nombre: null, error: 'Producto no encontrado', cambia: false, huella: null, actualizado: null }),
  ],
}
const CSV = 'codigo_proveedor_o_sku,costo,moneda\nPV-1,10.5,USD\nPV-2,105,\nNO-EXISTE,7,\n'

const llamadas = (nombre: string) => mocks.rpc.mock.calls.filter(([n]) => n === nombre)

function elegir(contenido: string, nombre = 'lista.csv') {
  const bytes = new TextEncoder().encode(contenido)
  const archivo = { name: nombre, size: bytes.length, arrayBuffer: async () => bytes.buffer }
  fireEvent.change(screen.getByLabelText('Elegir Excel'), { target: { files: [archivo] } })
}

describe('ImportarLista · importar la lista del proveedor (F-PRE-21)', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.capacidades = { preciosMasivos: true, edicionEnTodasLasTiendas: true, promociones: false, nivelesProductos: {} }
    mocks.rpc.mockImplementation(async (nombre: string) => {
      if (nombre === 'previsualizar_importacion_costos') return { data: VISTA, error: null }
      if (nombre === 'aplicar_actualizacion_precios') return { data: { lote_id: 'l1', aplicados: 2, repetido: false }, error: null }
      return { data: null, error: null }
    })
  })

  it('descarga el modelo con las columnas del archivo', async () => {
    render(<ImportarLista puedeEditar />)
    fireEvent.click(await screen.findByRole('button', { name: 'Descargar modelo' }))
    expect(mocks.descargarCsv).toHaveBeenCalledWith('modelo-lista-proveedor.csv', 'codigo_proveedor_o_sku,costo,moneda\n')
  })

  it('muestra Fila, Código, Costo leído y Resultado, con los motivos de las que fallan, y no escribe nada', async () => {
    render(<ImportarLista puedeEditar />)
    await screen.findByRole('button', { name: 'Descargar modelo' })
    elegir(CSV)
    const tabla = await screen.findByRole('table', { name: 'Resultado de la lectura' })
    for (const encabezado of ['Fila', 'Código', 'Costo leído', 'Resultado']) expect(within(tabla).getByRole('columnheader', { name: encabezado })).toBeInTheDocument()
    expect(within(tabla).getByText('Producto no encontrado')).toBeInTheDocument()
    expect(within(tabla).getByText('Correcta · Joystick')).toBeInTheDocument()
    expect(llamadas('previsualizar_importacion_costos')[0][1]).toEqual({
      p_filas: [{ fila: 2, codigo: 'PV-1', costo: 10.5, moneda: 'USD' }, { fila: 3, codigo: 'PV-2', costo: 105 }, { fila: 4, codigo: 'NO-EXISTE', costo: 7 }],
    })
    expect(screen.getByText('1 falla')).toBeInTheDocument()
    expect(llamadas('aplicar_actualizacion_precios')).toHaveLength(0)
  })

  it('«Descargar las que fallan» baja solo las filas con motivo', async () => {
    render(<ImportarLista puedeEditar />)
    await screen.findByRole('button', { name: 'Descargar modelo' })
    elegir(CSV)
    fireEvent.click(await screen.findByRole('button', { name: 'Descargar las que fallan' }))
    const [nombre, contenido] = mocks.descargarCsv.mock.calls.at(-1) as [string, string]
    expect(nombre).toBe('filas-con-errores.csv')
    expect(contenido).toContain('4,NO-EXISTE,7,,Producto no encontrado')
    expect(contenido).not.toContain('PV-1')
  })

  it('pasa por «Revisar antes de aplicar» y recién al confirmar aplica las correctas, una tanda con versiones', async () => {
    render(<ImportarLista puedeEditar />)
    await screen.findByRole('button', { name: 'Descargar modelo' })
    elegir(CSV)
    fireEvent.click(await screen.findByRole('button', { name: 'Continuar con las correctas' }))
    const revision = await screen.findByRole('table', { name: 'Revisar antes de aplicar' })
    expect(within(revision).getByRole('columnheader', { name: 'Precio nuevo' })).toBeInTheDocument()
    expect(within(revision).queryByText('NO-EXISTE')).not.toBeInTheDocument()
    expect(llamadas('aplicar_actualizacion_precios')).toHaveLength(0)
    fireEvent.click(screen.getByRole('button', { name: 'Aplicar 2 precios' }))
    fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Aplicar' }))
    await waitFor(() => expect(llamadas('aplicar_actualizacion_precios')).toHaveLength(1))
    const cuerpo = llamadas('aplicar_actualizacion_precios')[0][1]
    expect(cuerpo.p_modo).toBe('excel')
    expect(cuerpo.p_parametros.filas).toEqual([{ fila: 2, codigo: 'PV-1', costo: 10.5, moneda: 'USD' }, { fila: 3, codigo: 'PV-2', costo: 105 }])
    expect(cuerpo.p_parametros.versiones).toEqual({ p1: { u: '2027-01-01T00:00:00Z', h: 'h1' }, p2: { u: '2027-01-01T00:00:00Z', h: 'h2' } })
    expect(await screen.findByText('Listo: se importaron 2 costos.')).toBeInTheDocument()
  })

  it('un archivo rechazado (formato, filas) muestra el motivo y no llama al servidor', async () => {
    render(<ImportarLista puedeEditar />)
    await screen.findByRole('button', { name: 'Descargar modelo' })
    elegir('x', 'lista.pdf')
    expect(await screen.findByText(/no es un archivo admitido/)).toBeInTheDocument()
    expect(mocks.rpc).not.toHaveBeenCalled()
  })

  it('un conflicto al aplicar descarta lo revisado y pide leer el archivo de nuevo', async () => {
    mocks.rpc.mockImplementation(async (nombre: string) => (nombre === 'previsualizar_importacion_costos'
      ? { data: VISTA, error: null }
      : { data: null, error: { code: 'PT412', message: 'conflicto' } }))
    render(<ImportarLista puedeEditar />)
    await screen.findByRole('button', { name: 'Descargar modelo' })
    elegir(CSV)
    fireEvent.click(await screen.findByRole('button', { name: 'Continuar con las correctas' }))
    fireEvent.click(await screen.findByRole('button', { name: 'Aplicar 2 precios' }))
    fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Aplicar' }))
    expect(await screen.findByText(/Un producto cambió desde la vista previa/)).toBeInTheDocument()
    expect(screen.queryByRole('table', { name: 'Revisar antes de aplicar' })).not.toBeInTheDocument()
  })

  it('sin permiso de edición solo se puede revisar', async () => {
    render(<ImportarLista puedeEditar={false} />)
    await screen.findByRole('button', { name: 'Descargar modelo' })
    elegir(CSV)
    fireEvent.click(await screen.findByRole('button', { name: 'Continuar con las correctas' }))
    expect(await screen.findByRole('button', { name: 'Aplicar 2 precios' })).toBeDisabled()
  })

  it('con la bandera apagada muestra el mismo bloqueo que «Actualizar precios»', async () => {
    mocks.capacidades = { ...mocks.capacidades, preciosMasivos: false }
    render(<ImportarLista puedeEditar />)
    expect(await screen.findByText(/desactivada en este entorno/)).toBeInTheDocument()
    expect(screen.queryByLabelText('Elegir Excel')).not.toBeInTheDocument()
  })

  it('al cambiar de empresa activa se descarta la importación con aviso y no se aplica nada con los datos anteriores', async () => {
    render(<ImportarLista puedeEditar />)
    await screen.findByRole('button', { name: 'Descargar modelo' })
    elegir(CSV)
    fireEvent.click(await screen.findByRole('button', { name: 'Continuar con las correctas' }))
    fireEvent.click(await screen.findByRole('button', { name: 'Aplicar 2 precios' }))
    expect(await screen.findByRole('dialog')).toBeInTheDocument()
    act(() => avisarCambioEmpresaActiva())
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    expect(screen.getByText(/Cambiaste de empresa: descartamos la importación/)).toBeInTheDocument()
    expect(screen.queryByRole('table', { name: 'Resultado de la lectura' })).not.toBeInTheDocument()
    expect(llamadas('aplicar_actualizacion_precios')).toHaveLength(0)
  })

  it('una lectura que vuelve después de cambiar de empresa se ignora', async () => {
    let resolver: (valor: unknown) => void = () => undefined
    mocks.rpc.mockImplementationOnce(() => new Promise((r) => { resolver = r }))
    render(<ImportarLista puedeEditar />)
    await screen.findByRole('button', { name: 'Descargar modelo' })
    elegir(CSV)
    await waitFor(() => expect(mocks.rpc).toHaveBeenCalled())
    act(() => avisarCambioEmpresaActiva())
    await act(async () => { resolver({ data: VISTA, error: null }) })
    expect(screen.queryByRole('table', { name: 'Resultado de la lectura' })).not.toBeInTheDocument()
  })
})
