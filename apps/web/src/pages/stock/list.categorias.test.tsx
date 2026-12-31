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
  listarStockDeRama: mocks.listarRama,
}))
vi.mock('../../hooks/useEmpresasAccesibles', () => ({
  useEmpresasAccesibles: () => ({
    empresas: [{ id: 'e-1', nombre: 'Tienda Uno' }, { id: 'e-2', nombre: 'Tienda Dos' }],
    empresaActivaId: mocks.empresaActiva,
    isLoading: false,
    isError: false,
  }),
}))
vi.mock('../../lib/depositos', () => ({
  listarDepositosActivos: vi.fn().mockResolvedValue([]),
  listarStockPorDepositoDe: vi.fn().mockResolvedValue({}),
}))
vi.mock('../../lib/useExistenciasRealtime', () => ({ useExistenciasRealtime: () => undefined }))
vi.mock('../../hooks/useImagenesProductos', () => ({ useImagenesProductos: () => new Map() }))
vi.mock('../../hooks/useNivelSeccion', () => ({ useNivelSeccion: () => ({ nivel: 'edicion', isLoading: false }) }))
vi.mock('../../hooks/usePuedeEscribir', () => ({ usePuedeEscribir: () => ({ puedeEscribir: false, isLoading: false }) }))
vi.mock('../../components/pagina/ContextoOrganizacionActiva', () => ({ ContextoOrganizacionActiva: () => null }))
vi.mock('./NuevoMovimientoDialog', () => ({
  default: () => <div role="dialog" aria-label="Registrar movimiento de stock" />,
}))

import { StockList } from './list'

const FILA = { producto_id: 'p-1', nombre: 'Joystick', sku: 'JOY-1', cantidad: 6, reservado: 1, disponible: 5, minimo: 5, estado: 'disponible', ultimo_movimiento_en: null, categoria: 'Consolas' }
const NODOS = [{
  categoria_id: 'c-1', padre_id: null, nombre: 'Consolas', posicion: 1, nivel: 1, productos: 1, stock: 6, reservado: 1, disponible: 5,
  a_reponer: 0, vendidas: null, fuera_de_tienda: 0,
}]

const abrir = () => render(<MemoryRouter><StockList /></MemoryRouter>)

describe('StockList · vista por categorías', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.empresaActiva = 'e-1'
    mocks.leerArbol.mockResolvedValue(NODOS)
    mocks.listarRama.mockResolvedValue({ filas: [{ ...FILA, ml_total: null, ml_cuentas: [], total_filas: 1 }], total: 1 })
  })

  it('explica «Reservado» y «Mercado Libre» con el texto del prototipo', async () => {
    abrir()
    expect(await screen.findByText(/unidades vendidas «a pedido» que esperan mercadería. Los pedidos y presupuestos de la web no reservan/)).toBeInTheDocument()
    expect(screen.getByText('El stock es uno solo para todas las tiendas.')).toBeInTheDocument()
  })

  it('abre en la lista y «Por categorías» pide el árbol de la tienda activa con los filtros de la pantalla', async () => {
    abrir()
    await screen.findByText('Joystick')
    fireEvent.click(screen.getByRole('button', { name: 'Por categorías' }))
    await screen.findByRole('table', { name: 'Stock por categorías' })
    expect(mocks.leerArbol).toHaveBeenLastCalledWith({ empresaId: 'e-1', depositoId: null, busqueda: '', estado: 'todos' })
    expect(screen.getByRole('combobox', { name: 'Filtrar por tienda' })).toHaveValue('Tienda Uno')
  })

  it('es una sola tabla: la categoría abierta, con sus totales, y sus productos con las acciones de la lista', async () => {
    abrir()
    fireEvent.click(await screen.findByRole('button', { name: 'Por categorías' }))
    const tabla = await screen.findByRole('table', { name: 'Stock por categorías' })
    const categoria = within(tabla).getByRole('button', { name: /Consolas/ })
    expect(categoria).toHaveAttribute('aria-expanded', 'true')
    expect(categoria).toHaveTextContent('· 1 producto')
    expect(await within(tabla).findByText('JOY-1 · Consolas')).toBeInTheDocument()
    expect(within(tabla).getByRole('button', { name: 'Nuevo movimiento de Joystick' })).toBeInTheDocument()
    expect(within(tabla).getByText('sin publicar')).toBeInTheDocument()
    fireEvent.click(categoria)
    await waitFor(() => expect(within(tabla).queryByText('Joystick')).not.toBeInTheDocument())
  })

  it('al cambiar la tienda activa recarga el árbol con la nueva tienda y cierra «Nuevo movimiento» con aviso', async () => {
    const { rerender } = abrir()
    fireEvent.click(await screen.findByRole('button', { name: 'Por categorías' }))
    await screen.findByRole('button', { name: /Consolas/ })
    fireEvent.click(screen.getByRole('button', { name: 'Nuevo movimiento' }))
    expect(await screen.findByRole('dialog', { name: 'Registrar movimiento de stock' })).toBeInTheDocument()

    mocks.empresaActiva = 'e-2'
    rerender(<MemoryRouter><StockList /></MemoryRouter>)
    await waitFor(() => expect(mocks.leerArbol).toHaveBeenLastCalledWith(expect.objectContaining({ empresaId: 'e-2' })))
    expect(screen.queryByRole('dialog', { name: 'Registrar movimiento de stock' })).not.toBeInTheDocument()
    expect(screen.getByText(/Cambió la tienda activa/)).toBeInTheDocument()
  })

  it('«Todas las tiendas» pide el árbol sin tienda y la tienda elegida reinicia lo cargado', async () => {
    abrir()
    fireEvent.click(await screen.findByRole('button', { name: 'Por categorías' }))
    await screen.findByRole('button', { name: /Consolas/ })
    const campo = screen.getByRole('combobox', { name: 'Filtrar por tienda' })
    fireEvent.mouseDown(campo)
    fireEvent.click(screen.getByRole('option', { name: 'Todas las tiendas' }))
    await waitFor(() => expect(mocks.leerArbol).toHaveBeenLastCalledWith(expect.objectContaining({ empresaId: null })))
  })
})
