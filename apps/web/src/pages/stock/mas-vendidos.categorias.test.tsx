import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({
  empresaActiva: null as string | null,
  leerArbol: vi.fn(),
  listarRama: vi.fn(),
}))

vi.mock('../../lib/stockCategorias', async (original) => ({
  ...(await original<typeof import('../../lib/stockCategorias')>()),
  leerArbolStock: mocks.leerArbol,
  listarMasVendidosDeRama: mocks.listarRama,
}))
vi.mock('../../hooks/useImagenesProductos', () => ({ useImagenesProductos: () => new Map() }))
vi.mock('../../hooks/useEmpresasAccesibles', () => ({
  useEmpresasAccesibles: () => ({
    empresas: [{ id: 'e-1', nombre: 'San Javucho' }, { id: 'e-2', nombre: 'Mundo JC' }],
    empresaActivaId: mocks.empresaActiva,
    isLoading: false,
    isError: false,
  }),
}))
vi.mock('../../hooks/useNivelSeccion', () => ({ useNivelSeccion: () => ({ nivel: 'lectura', isLoading: false }) }))
vi.mock('../../hooks/useOrganizacionActiva', () => ({ useOrganizacionActiva: () => ({ organizacionActiva: { id: 'org-1', nombre: 'Org' }, isLoading: false }) }))
vi.mock('../../components/pagina/ContextoOrganizacionActiva', () => ({ ContextoOrganizacionActiva: () => null }))

import { MasVendidosStock } from './mas-vendidos'

const NODOS = [{
  categoria_id: 'c-1', padre_id: null, nombre: 'Consolas', posicion: 1, nivel: 1, productos: 2, stock: 0, reservado: 0, disponible: 0,
  a_reponer: 0, vendidas: 9, fuera_de_tienda: 0,
}]

describe('MasVendidosStock · vista por categorías', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.empresaActiva = null
    mocks.leerArbol.mockResolvedValue(NODOS)
    mocks.listarRama.mockResolvedValue({ filas: [{ posicion: 1, producto_id: 'p-1', nombre: 'Joystick', sku: 'JOY-1', unidades: 9, total_filas: 1, categoria: 'Consolas', stock: 5 }], total: 1 })
  })

  it('«Por categorías» suma las vendidas y el stock actual por rama, en una sola tabla', async () => {
    render(<MemoryRouter><MasVendidosStock /></MemoryRouter>)
    fireEvent.click(await screen.findByRole('button', { name: 'Por categorías' }))
    const tabla = await screen.findByRole('table', { name: 'Más vendidos por categorías' })
    expect(mocks.leerArbol).toHaveBeenLastCalledWith(expect.objectContaining({ empresaId: null, soloVendidos: true, periodo: expect.objectContaining({ desde: expect.any(String), hasta: expect.any(String) }) }))
    const categoria = within(tabla).getByRole('button', { name: /Consolas/ })
    expect(within(categoria.closest('tr') as HTMLElement).getByText('9')).toBeInTheDocument()
    expect(await within(tabla).findByText('Joystick')).toBeInTheDocument()
    expect(within(tabla).getByRole('columnheader', { name: 'Stock actual' })).toBeInTheDocument()
  })

  it('al cambiar la tienda activa recarga el árbol con la nueva tienda', async () => {
    const { rerender } = render(<MemoryRouter><MasVendidosStock /></MemoryRouter>)
    fireEvent.click(await screen.findByRole('button', { name: 'Por categorías' }))
    await screen.findByRole('button', { name: /Consolas/ })
    mocks.empresaActiva = 'e-2'
    rerender(<MemoryRouter><MasVendidosStock /></MemoryRouter>)
    await waitFor(() => expect(mocks.leerArbol).toHaveBeenLastCalledWith(expect.objectContaining({ empresaId: 'e-2' })))
  })
})
