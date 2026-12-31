import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({
  empresaActiva: 'e-1' as string | null,
  leerArbol: vi.fn(),
  listarRama: vi.fn(),
  confirmar: vi.fn(),
}))

vi.mock('../../lib/supabase', () => ({ supabaseClient: {} }))
vi.mock('../../lib/stockCategorias', async (original) => ({
  ...(await original<typeof import('../../lib/stockCategorias')>()),
  leerArbolStock: mocks.leerArbol,
  listarTomaDeRama: mocks.listarRama,
}))
vi.mock('../../hooks/useEmpresasAccesibles', () => ({
  useEmpresasAccesibles: () => ({
    empresas: [{ id: 'e-1', nombre: 'Tienda Uno' }, { id: 'e-2', nombre: 'Tienda Dos' }],
    empresaActivaId: mocks.empresaActiva,
    isLoading: false,
    isError: false,
  }),
}))
vi.mock('../../hooks/useNivelSeccion', () => ({ useNivelSeccion: () => ({ nivel: 'edicion', isLoading: false }) }))
vi.mock('../../hooks/useImagenesProductos', () => ({ useImagenesProductos: () => new Map() }))
vi.mock('../../components/pagina/ContextoOrganizacionActiva', () => ({ ContextoOrganizacionActiva: () => null }))
vi.mock('../../lib/categorias', async (original) => ({
  ...(await original<typeof import('../../lib/categorias')>()),
  leerCategoriasSelector: vi.fn().mockResolvedValue([]),
}))
vi.mock('../../lib/tomaInventario', async (original) => ({
  ...(await original<typeof import('../../lib/tomaInventario')>()),
  confirmarToma: mocks.confirmar,
}))
vi.mock('../../lib/depositos', async (original) => ({
  ...(await original<typeof import('../../lib/depositos')>()),
  listarDepositosActivos: vi.fn().mockResolvedValue([{ id: 'd-1', nombre: 'Casa central', por_defecto: true }]),
}))

import { TomaInventario } from './toma-inventario'

const NODOS = [{
  categoria_id: 'c-1', padre_id: null, nombre: 'Periféricos', posicion: 1, nivel: 1, productos: 2, stock: 15, reservado: 0, disponible: 15,
  a_reponer: 0, vendidas: null, fuera_de_tienda: 0,
}]
const FILAS = [
  { producto_id: 'p-1', nombre: 'Joystick', sku: 'JOY-1', sistema: 10, total_filas: 2 },
  { producto_id: 'p-2', nombre: 'Teclado', sku: 'TEC-1', sistema: 5, total_filas: 2 },
]

const abrir = () => render(<MemoryRouter><TomaInventario /></MemoryRouter>)

describe('TomaInventario · vista por categorías', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.spyOn(console, 'error').mockImplementation(() => undefined)
    mocks.empresaActiva = 'e-1'
    mocks.leerArbol.mockResolvedValue(NODOS)
    mocks.listarRama.mockResolvedValue({ filas: FILAS, total: 2 })
    mocks.confirmar.mockResolvedValue([{ producto: 'p-1', diferencia: -2, saldo: 8, movimiento_id: 'm-1' }])
  })

  const entrarAlArbol = async () => {
    abrir()
    fireEvent.click(await screen.findByRole('button', { name: 'Por categorías (árbol)' }))
    fireEvent.click(await screen.findByRole('button', { name: /Periféricos/ }))
    await screen.findByLabelText('Contado de Joystick')
  }

  it('pide el árbol de la tienda activa y del depósito de la toma, y el conteo es por ese depósito', async () => {
    await entrarAlArbol()
    expect(mocks.leerArbol).toHaveBeenLastCalledWith({ empresaId: 'e-1', depositoId: 'd-1', soloActivos: true })
    expect(mocks.listarRama).toHaveBeenCalledWith({ empresaId: 'e-1', depositoId: 'd-1', soloActivos: true }, 'c-1', 0, 50)
    expect(screen.getByText('La toma corrige el stock de este depósito.')).toBeInTheDocument()
  })

  it('confirma solo lo contado en el árbol', async () => {
    await entrarAlArbol()
    fireEvent.change(screen.getByLabelText('Contado de Joystick'), { target: { value: '8' } })
    expect(screen.getByText('-2')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Confirmar' }))
    await waitFor(() => expect(mocks.confirmar).toHaveBeenCalledWith([{ producto: 'p-1', contado: 8 }], 'd-1'))
  })

  it('al cambiar la tienda activa recarga el árbol y descarta lo contado', async () => {
    const { rerender } = abrir()
    fireEvent.click(await screen.findByRole('button', { name: 'Por categorías (árbol)' }))
    fireEvent.click(await screen.findByRole('button', { name: /Periféricos/ }))
    fireEvent.change(await screen.findByLabelText('Contado de Joystick'), { target: { value: '8' } })

    mocks.empresaActiva = 'e-2'
    rerender(<MemoryRouter><TomaInventario /></MemoryRouter>)
    await waitFor(() => expect(mocks.leerArbol).toHaveBeenLastCalledWith({ empresaId: 'e-2', depositoId: 'd-1', soloActivos: true }))
    fireEvent.click(await screen.findByRole('button', { name: /Periféricos/ }))
    expect(await screen.findByLabelText('Contado de Joystick')).toHaveValue('')
  })
})
