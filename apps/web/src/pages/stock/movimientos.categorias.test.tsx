import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({
  empresaActiva: 'e-1' as string | null,
  leerArbol: vi.fn(),
  listarRama: vi.fn(),
}))

vi.mock('../../lib/stockCategorias', async (original) => ({
  ...(await original<typeof import('../../lib/stockCategorias')>()),
  leerArbolStock: mocks.leerArbol,
  listarResumenDeRama: mocks.listarRama,
}))
vi.mock('../../lib/supabase', () => {
  const constructor: Record<string, unknown> = {}
  for (const nombre of ['select', 'eq', 'order', 'limit']) constructor[nombre] = () => constructor
  constructor.returns = () => Promise.resolve({ data: [], error: null })
  return {
    supabaseClient: {
      rpc: () => Promise.resolve({ data: [], error: null }),
      from: () => constructor,
      schema: () => ({ from: () => ({ select: () => ({ order: () => ({ limit: () => ({ returns: () => Promise.resolve({ data: [{ id: 'p-1', nombre: 'Joystick', sku: 'JOY-1' }], error: null }) }) }) }) }) }),
    },
  }
})
vi.mock('../../hooks/useEmpresasAccesibles', () => ({
  useEmpresasAccesibles: () => ({
    empresas: [{ id: 'e-1', nombre: 'Tienda Uno' }, { id: 'e-2', nombre: 'Tienda Dos' }],
    empresaActivaId: mocks.empresaActiva,
    isLoading: false,
    isError: false,
  }),
}))
vi.mock('../../hooks/useImagenesProductos', () => ({ useImagenesProductos: () => new Map() }))
vi.mock('../../components/pagina/ContextoOrganizacionActiva', () => ({ ContextoOrganizacionActiva: () => null }))

import { MovimientosStock } from './movimientos'

const NODOS = [{
  categoria_id: 'c-1', padre_id: null, nombre: 'Consolas', posicion: 1, nivel: 1, productos: 1, stock: 6, reservado: 1, disponible: 5,
  a_reponer: 0, vendidas: 4, fuera_de_tienda: 0,
}]

describe('MovimientosStock · resumen por categorías', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.empresaActiva = 'e-1'
    mocks.leerArbol.mockResolvedValue(NODOS)
    mocks.listarRama.mockResolvedValue({
      filas: [{ producto_id: 'p-1', nombre: 'Joystick', sku: 'JOY-1', cantidad: 6, reservado: 1, disponible: 5, estado: 'disponible', vendidas: 4, ml_total: null, ml_cuentas: [], total_filas: 1, categoria: 'Consolas' }],
      total: 1,
    })
  })

  it('suma las ventas de los últimos 30 días en una sola tabla, con la columna Mercado Libre', async () => {
    render(<MemoryRouter><MovimientosStock /></MemoryRouter>)
    fireEvent.click(await screen.findByRole('button', { name: 'Por categorías' }))
    const tabla = await screen.findByRole('table', { name: 'Resumen por categorías' })
    const categoria = within(tabla).getByRole('button', { name: /Consolas/ })
    expect(categoria).toHaveTextContent('· 1')
    expect(within(categoria.closest('tr') as HTMLElement).getByText('4')).toBeInTheDocument()
    const filtros = mocks.leerArbol.mock.calls.at(-1)![0]
    expect(filtros.empresaId).toBe('e-1')
    expect(filtros.periodo.desde < filtros.periodo.hasta).toBe(true)
    expect(await within(tabla).findByText('Joystick')).toBeInTheDocument()
    expect(within(tabla).getByText('En stock')).toBeInTheDocument()
    expect(within(tabla).getByRole('columnheader', { name: 'Mercado Libre' })).toBeInTheDocument()
    expect(within(tabla).getByRole('columnheader', { name: 'Ventas (30 días)' })).toBeInTheDocument()
  })

  it('al cambiar la tienda activa recarga el árbol con la nueva tienda', async () => {
    const { rerender } = render(<MemoryRouter><MovimientosStock /></MemoryRouter>)
    fireEvent.click(await screen.findByRole('button', { name: 'Por categorías' }))
    await screen.findByRole('button', { name: /Consolas/ })
    mocks.empresaActiva = 'e-2'
    rerender(<MemoryRouter><MovimientosStock /></MemoryRouter>)
    await waitFor(() => expect(mocks.leerArbol).toHaveBeenLastCalledWith(expect.objectContaining({ empresaId: 'e-2' })))
  })

  it('«Filtrar por producto» acota también el árbol', async () => {
    render(<MemoryRouter><MovimientosStock /></MemoryRouter>)
    fireEvent.click(await screen.findByRole('button', { name: 'Por categorías' }))
    await screen.findByRole('button', { name: /Consolas/ })
    expect(mocks.leerArbol).toHaveBeenLastCalledWith(expect.objectContaining({ productoId: null }))
    fireEvent.mouseDown(screen.getByRole('combobox', { name: 'Filtrar por producto' }))
    fireEvent.click(await screen.findByRole('option', { name: /Joystick/ }))
    await waitFor(() => expect(mocks.leerArbol).toHaveBeenLastCalledWith(expect.objectContaining({ productoId: 'p-1' })))
    await waitFor(() => expect(mocks.listarRama).toHaveBeenLastCalledWith(expect.objectContaining({ productoId: 'p-1' }), 'c-1', 0, 25))
  })
})
