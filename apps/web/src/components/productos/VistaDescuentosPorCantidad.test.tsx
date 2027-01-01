import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({
  cargarPrimera: vi.fn(),
  cargarMas: vi.fn(),
  actualizarFila: vi.fn(),
  refrescar: vi.fn(),
  listado: {} as Record<string, unknown>,
  escalasProducto: {} as Record<string, unknown>,
  recargarEscalas: vi.fn(),
  guardar: vi.fn(),
  empresa: { empresaId: 'emp-1' },
  usoListado: vi.fn(),
  usoEscalas: vi.fn(),
}))

vi.mock('../../hooks/useEmpresaActiva', () => ({ useEmpresaActiva: () => mocks.empresa }))
vi.mock('../../lib/supabase', () => ({ supabaseClient: {} }))
vi.mock('../../hooks/useEscalasListado', () => ({ useEscalasListado: (...args: unknown[]) => { mocks.usoListado(...args); return mocks.listado } }))
vi.mock('../../hooks/useEscalasProducto', () => ({ useEscalasProducto: (...args: unknown[]) => { mocks.usoEscalas(...args); return mocks.escalasProducto } }))
vi.mock('../../hooks/useConceptosEscala', () => ({
  useConceptosEscala: () => ({
    conceptos: [{ id: 'c-1', nombre: 'Caja', unidades: 10, descuentoPct: 10, enUso: 2 }],
    cargando: false,
    hayError: false,
    recargar: vi.fn(),
  }),
}))
vi.mock('../../hooks/useImagenesProductos', () => ({ useImagenesProductos: () => new Map() }))
vi.mock('./DialogoProducto', () => ({ DialogoProducto: ({ productoId }: { productoId: string }) => <div role="dialog" aria-label={`Ficha ${productoId}`} /> }))
vi.mock('../../lib/escalasCantidad', async (original) => ({
  ...(await original<typeof import('../../lib/escalasCantidad')>()),
  guardarEscalasProducto: mocks.guardar,
}))

import { useEmpresaActiva } from '../../hooks/useEmpresaActiva'
import { VistaDescuentosPorCantidad } from './VistaDescuentosPorCantidad'

// Barra superior: lee la empresa activa como lo hace el panel y la vista convive con ella.
function ConBarra() {
  const { empresaId } = useEmpresaActiva() as unknown as { empresaId: string }
  return (<><span data-testid="empresa">{empresaId}</span><VistaDescuentosPorCantidad soloLectura={false} /></>)
}

const FILAS = [
  { productoId: 'p-1', sku: 'JOY-1', nombre: 'Joystick', ordenNombre: 'joystick', escalas: [{ conceptoId: 'c-1', unidadesPropias: 12, descuentoPropio: null }] },
  { productoId: 'p-2', sku: 'CAB-1', nombre: 'Cable', ordenNombre: 'cable', escalas: [{ conceptoId: 'c-1', unidadesPropias: null, descuentoPropio: null }] },
  { productoId: 'p-3', sku: null, nombre: 'Funda', ordenNombre: 'funda', escalas: [] },
]
const ESCALAS = {
  datos: { version: 'v1', escalas: [{ conceptoId: 'c-1', concepto: 'Caja', unidadesGeneral: 10, descuentoGeneral: 10, unidades: '12', descuento: '' }] },
  cargando: false,
  hayError: false,
  recargar: mocks.recargarEscalas,
}

describe('VistaDescuentosPorCantidad', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.listado = { filas: FILAS, hayMas: false, cargando: false, error: null, contadores: { total: 3, conPropios: 1 }, cargarPrimera: mocks.cargarPrimera, cargarMas: mocks.cargarMas, actualizarFila: mocks.actualizarFila, refrescar: mocks.refrescar }
    mocks.escalasProducto = ESCALAS
    mocks.guardar.mockResolvedValue('v2')
  })

  it('muestra una fila por producto y una casilla por concepto: propio, general y sin escala', () => {
    render(<VistaDescuentosPorCantidad soloLectura={false} />)
    expect(screen.getByRole('button', { name: 'Caja de Joystick: 12 u. · 10 % (propio)' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Caja de Cable: 10 u. · 10 %' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Caja de Funda: sin escala' })).toBeInTheDocument()
    expect(screen.getByText('3 productos.', { exact: false })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /Solo los que tienen valores propios · 1/ })).toBeInTheDocument()
  })

  it('«Cargar más» pide la tanda siguiente y no hay paginación', () => {
    mocks.listado = { ...mocks.listado, hayMas: true }
    render(<VistaDescuentosPorCantidad soloLectura={false} />)
    fireEvent.click(screen.getByRole('button', { name: /Cargar más/ }))
    expect(mocks.cargarMas).toHaveBeenCalled()
    expect(screen.queryByRole('navigation', { name: /paginación/i })).not.toBeInTheDocument()
  })

  it('sin coincidencias muestra «Ningún producto coincide.»', () => {
    mocks.listado = { ...mocks.listado, filas: [], contadores: { total: 0, conPropios: 0 } }
    render(<VistaDescuentosPorCantidad soloLectura={false} />)
    fireEvent.click(screen.getByRole('button', { name: /Solo los que tienen valores propios/ }))
    expect(screen.getByText('Ningún producto coincide.')).toBeInTheDocument()
  })

  it('un error de la primera carga ofrece reintentar', () => {
    mocks.listado = { ...mocks.listado, filas: [], error: 'primera' }
    render(<VistaDescuentosPorCantidad soloLectura={false} />)
    fireEvent.click(screen.getByRole('button', { name: /Reintentar/ }))
    expect(mocks.cargarPrimera).toHaveBeenCalled()
  })

  it('tocar una casilla abre la ventana con los generales como ayuda y guarda el conjunto del producto', async () => {
    render(<VistaDescuentosPorCantidad soloLectura={false} />)
    fireEvent.click(screen.getByRole('button', { name: 'Caja de Joystick: 12 u. · 10 % (propio)' }))
    const ventana = await screen.findByRole('dialog', { name: /Caja/ })
    expect(within(ventana).getByText('Joystick')).toBeInTheDocument()
    expect(within(ventana).getByLabelText('Descuento')).toHaveAttribute('placeholder', '10')
    expect(within(ventana).getByText(/Vacío: usa el general \(10 u\. · 10 %\)/)).toBeInTheDocument()
    fireEvent.change(within(ventana).getByLabelText('Desde unidades'), { target: { value: '15' } })
    fireEvent.click(within(ventana).getByRole('button', { name: 'Guardar' }))
    await waitFor(() => expect(mocks.guardar).toHaveBeenCalled())
    const [, producto, version, escalas] = mocks.guardar.mock.calls[0]
    expect(producto).toBe('p-1')
    expect(version).toBe('v1')
    expect(escalas).toEqual([expect.objectContaining({ conceptoId: 'c-1', unidades: '15' })])
    await waitFor(() => expect(mocks.actualizarFila).toHaveBeenCalledWith('p-1', [{ conceptoId: 'c-1', unidadesPropias: 15, descuentoPropio: null }]))
    expect(mocks.cargarPrimera).not.toHaveBeenCalled()
  })

  it('«Quitar escala» guarda el conjunto sin esa escala', async () => {
    render(<VistaDescuentosPorCantidad soloLectura={false} />)
    fireEvent.click(screen.getByRole('button', { name: 'Caja de Joystick: 12 u. · 10 % (propio)' }))
    fireEvent.click(await screen.findByRole('button', { name: 'Quitar escala' }))
    await waitFor(() => expect(mocks.guardar).toHaveBeenCalled())
    expect(mocks.guardar.mock.calls[0][3]).toEqual([])
  })

  it('unidades inválidas bloquean «Guardar»', async () => {
    render(<VistaDescuentosPorCantidad soloLectura={false} />)
    fireEvent.click(screen.getByRole('button', { name: 'Caja de Joystick: 12 u. · 10 % (propio)' }))
    const ventana = await screen.findByRole('dialog', { name: /Caja/ })
    fireEvent.change(within(ventana).getByLabelText('Desde unidades'), { target: { value: '1' } })
    expect(within(ventana).getByRole('button', { name: 'Guardar' })).toBeDisabled()
  })

  it('un conflicto (40001) muestra el aviso y relee las escalas vigentes', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    mocks.guardar.mockRejectedValue({ code: '40001' })
    render(<VistaDescuentosPorCantidad soloLectura={false} />)
    fireEvent.click(screen.getByRole('button', { name: 'Caja de Joystick: 12 u. · 10 % (propio)' }))
    const ventana = await screen.findByRole('dialog', { name: /Caja/ })
    fireEvent.change(within(ventana).getByLabelText('Desde unidades'), { target: { value: '15' } })
    fireEvent.click(within(ventana).getByRole('button', { name: 'Guardar' }))
    expect(await screen.findByText(/cambiaron mientras las editabas/)).toBeInTheDocument()
    expect(mocks.recargarEscalas).toHaveBeenCalled()
  })

  it('con solo lectura se ve la ventana pero no hay «Guardar» ni «Quitar escala»', async () => {
    render(<VistaDescuentosPorCantidad soloLectura />)
    fireEvent.click(screen.getByRole('button', { name: 'Caja de Joystick: 12 u. · 10 % (propio)' }))
    const ventana = await screen.findByRole('dialog', { name: /Caja/ })
    expect(within(ventana).queryByRole('button', { name: 'Guardar' })).not.toBeInTheDocument()
    expect(within(ventana).queryByRole('button', { name: 'Quitar escala' })).not.toBeInTheDocument()
    expect(within(ventana).getByLabelText('Desde unidades')).toBeDisabled()
  })

  it('«Ver ficha» abre la ficha del producto', async () => {
    render(<VistaDescuentosPorCantidad soloLectura={false} />)
    fireEvent.click(screen.getByRole('button', { name: 'Ver ficha de Cable' }))
    expect(await screen.findByRole('dialog', { name: 'Ficha p-2' })).toBeInTheDocument()
  })

  it('Empresa activa: no aplica. Cambiar la empresa con la ventana abierta no la cierra, no recarga y no cambia lo que piden los hooks', async () => {
    mocks.empresa = { empresaId: 'emp-1' }
    const { rerender } = render(<ConBarra />)
    fireEvent.click(screen.getByRole('button', { name: 'Caja de Joystick: 12 u. · 10 % (propio)' }))
    const ventana = await screen.findByRole('dialog', { name: /Caja/ })
    fireEvent.change(within(ventana).getByLabelText('Desde unidades'), { target: { value: '20' } })
    const llamadasListado = mocks.usoListado.mock.calls.length
    mocks.empresa = { empresaId: 'emp-2' }
    rerender(<ConBarra />)
    expect(screen.getByTestId('empresa')).toHaveTextContent('emp-2')
    expect(screen.getByRole('dialog', { name: /Caja/ })).toBeInTheDocument()
    expect(screen.getByLabelText('Desde unidades')).toHaveValue('20')
    // Los hooks de la vista siguen pidiendo lo mismo (sin empresa) y nada se recarga.
    expect(mocks.usoListado.mock.calls.length).toBeGreaterThan(llamadasListado)
    expect(new Set(mocks.usoListado.mock.calls.map((c) => JSON.stringify(c)))).toEqual(new Set([JSON.stringify(['', false])]))
    expect(new Set(mocks.usoEscalas.mock.calls.map((c) => JSON.stringify(c)))).toEqual(new Set([JSON.stringify(['p-1'])]))
    expect(mocks.cargarPrimera).not.toHaveBeenCalled()
    expect(mocks.recargarEscalas).not.toHaveBeenCalled()
  })

  it('escribir en el buscador (con espera) y activar el filtro llegan al hook como buscar y soloPropios', async () => {
    vi.useFakeTimers()
    try {
      render(<VistaDescuentosPorCantidad soloLectura={false} />)
      fireEvent.change(screen.getByRole('textbox', { name: 'Buscar producto por nombre o código' }), { target: { value: 'joy' } })
      expect(mocks.usoListado).not.toHaveBeenCalledWith('joy', false)
      await act(async () => { vi.advanceTimersByTime(350) })
      expect(mocks.usoListado).toHaveBeenLastCalledWith('joy', false)
      fireEvent.click(screen.getByRole('button', { name: /Solo los que tienen valores propios/ }))
      expect(mocks.usoListado).toHaveBeenLastCalledWith('joy', true)
    } finally {
      vi.useRealTimers()
    }
  })
})
