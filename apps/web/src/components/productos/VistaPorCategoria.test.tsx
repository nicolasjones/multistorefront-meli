import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({
  listar: vi.fn(),
  contar: vi.fn(),
  chips: vi.fn(),
  useFiltro: vi.fn(),
  elegirEmpresa: vi.fn(),
}))

vi.mock('../../lib/supabase', () => ({ supabaseClient: {} }))
vi.mock('../../lib/productosPorCategoria', async (original) => ({
  ...(await original<typeof import('../../lib/productosPorCategoria')>()),
  listarPorCategoria: mocks.listar,
  contarPorCategoria: mocks.contar,
  categoriasConProductos: mocks.chips,
}))
vi.mock('../../hooks/useFiltroPorEmpresaActiva', () => ({ useFiltroPorEmpresaActiva: mocks.useFiltro }))
vi.mock('../../hooks/useCategorias', () => ({
  useCategorias: () => ({
    categorias: [
      { id: 'cat-1', nombre: 'Joysticks', padre_id: null, posicion: 0, empresa_ids: [] },
      { id: 'cat-2', nombre: 'Cableados', padre_id: 'cat-1', posicion: 0, empresa_ids: [] },
    ],
    isLoading: false,
    isError: false,
    refetch: vi.fn(),
  }),
}))

import { VistaPorCategoria } from './VistaPorCategoria'

const fila = (n: number, extra: Record<string, unknown> = {}) => ({
  producto_id: `p-${n}`, nombre: `Producto ${n}`, sku: `SKU-${n}`, codigo_web: null, stock: 22, tomado: 5, disponible: 17,
  vendidos_30d: 4, activo: true, estado_stock: 'disponible', categoria: 'Joysticks', ...extra,
})

const empresas = [{ id: 'e-1', nombre: 'San Javucho' }, { id: 'e-2', nombre: 'Mundo JC' }]
const estadoEmpresa = { valor: null as string | null }

describe('VistaPorCategoria (F-CAT-19 y F-CAT-20)', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    estadoEmpresa.valor = null
    mocks.listar.mockResolvedValue([fila(1)])
    mocks.chips.mockResolvedValue(['cat-1', 'cat-2', null])
    mocks.contar.mockResolvedValue({ total: 1, inactivos: 3, stock_bajo: 2 })
    mocks.useFiltro.mockImplementation(() => ({
      empresas, valor: estadoEmpresa.valor, cambiar: mocks.elegirEmpresa, empresaActivaId: estadoEmpresa.valor, cargando: false, hayError: false,
    }))
  })

  it('muestra stock real 22, tomado 5 y disponible 17, y «—» cuando no hay código web', async () => {
    render(<VistaPorCategoria />)

    const celdas = await screen.findAllByRole('cell')
    const textos = celdas.map((celda) => celda.textContent)
    expect(textos).toEqual(expect.arrayContaining(['22', '5', '17Hay', '4', '—']))
    for (const encabezado of ['Producto', 'SKU', 'Código web', 'Stock real', 'Tomado', 'Disponible', 'Vendidos 30 días', 'Estado']) {
      expect(screen.getByRole('columnheader', { name: encabezado })).toBeInTheDocument()
    }
    expect(screen.getByText(/Disponible = stock real menos lo tomado/)).toBeInTheDocument()
    expect(screen.getByText(/Hay unidades tomadas/)).toBeInTheDocument()
  })

  it('muestra el código web cuando el producto lo tiene', async () => {
    mocks.listar.mockResolvedValue([fila(1, { codigo_web: 'WEB-9' })])
    render(<VistaPorCategoria />)
    expect(await screen.findByRole('cell', { name: 'WEB-9' })).toBeInTheDocument()
  })

  it('sin unidades tomadas no avisa', async () => {
    mocks.listar.mockResolvedValue([fila(1, { tomado: 0, disponible: 22 })])
    render(<VistaPorCategoria />)
    await screen.findByText('Producto 1')
    expect(screen.queryByText(/Hay unidades tomadas/)).not.toBeInTheDocument()
  })

  it('«Inactivos» y «Stock bajo» llevan la cantidad, son independientes y se combinan', async () => {
    render(<VistaPorCategoria />)

    const bajo = await screen.findByRole('button', { name: 'Stock bajo · 2' })
    const inactivos = screen.getByRole('button', { name: 'Inactivos · 3' })
    fireEvent.click(bajo)
    await waitFor(() => expect(mocks.listar).toHaveBeenLastCalledWith({}, expect.objectContaining({ filtro: 'stock_bajo' }), 0))
    fireEvent.click(inactivos)
    await waitFor(() => expect(mocks.listar).toHaveBeenLastCalledWith({}, expect.objectContaining({ filtro: 'inactivos_stock_bajo' }), 0))
    expect(bajo).toHaveAttribute('aria-pressed', 'true')
    fireEvent.click(bajo)
    await waitFor(() => expect(mocks.listar).toHaveBeenLastCalledWith({}, expect.objectContaining({ filtro: 'inactivos' }), 0))
    fireEvent.click(inactivos)
    await waitFor(() => expect(mocks.listar).toHaveBeenLastCalledWith({}, expect.objectContaining({ filtro: 'todos' }), 0))
  })

  it('los accesos se mantienen al cambiar de categoría', async () => {
    render(<VistaPorCategoria />)
    fireEvent.click(await screen.findByRole('button', { name: 'Stock bajo · 2' }))
    fireEvent.click(await screen.findByRole('button', { name: 'Joysticks > Cableados' }))

    await waitFor(() => expect(mocks.listar).toHaveBeenLastCalledWith({}, expect.objectContaining({ filtro: 'stock_bajo', categoria: { tipo: 'categoria', id: 'cat-2' } }), 0))
  })

  it('muestra la categoría bajo el producto, el chip del disponible y solo Activo o Inactivo en Estado', async () => {
    mocks.listar.mockResolvedValue([
      fila(1, { disponible: 0, estado_stock: 'sin_stock' }),
      fila(2, { disponible: 2, estado_stock: 'stock_bajo', activo: false, categoria: null }),
      fila(3),
    ])
    render(<VistaPorCategoria />)

    const filas = (await screen.findAllByRole('row')).slice(1)
    expect(within(filas[0]).getByText('Joysticks')).toBeInTheDocument()
    expect(within(filas[0]).getByText('Sin stock')).toBeInTheDocument()
    expect(within(filas[0]).getByText('Activo')).toBeInTheDocument()
    expect(within(filas[1]).getByText('Sin categoría')).toBeInTheDocument()
    expect(within(filas[1]).getByText('Bajo')).toBeInTheDocument()
    expect(within(filas[1]).getByText('Inactivo')).toBeInTheDocument()
    expect(within(filas[2]).getByText('Hay')).toBeInTheDocument()
    expect(screen.queryByRole('img')).not.toBeInTheDocument()
  })

  it('arranca por «Más vendidos» y «Stock» pide el disponible de menor a mayor', async () => {
    render(<VistaPorCategoria />)
    await screen.findByText('Producto 1')
    expect(mocks.listar).toHaveBeenLastCalledWith({}, expect.objectContaining({ orden: 'vendidos', direccion: 'desc' }), 0)
    const orden = screen.getByRole('group', { name: 'Ordenar por' })
    expect(within(orden).getAllByRole('button').map((b) => b.textContent)).toEqual(['Producto', 'SKU', 'Estado', 'Stock', 'Más vendidos'])

    fireEvent.click(within(orden).getByRole('button', { name: 'Stock' }))

    await waitFor(() => expect(mocks.listar).toHaveBeenLastCalledWith({}, expect.objectContaining({ orden: 'stock', direccion: 'asc' }), 0))
  })

  it('elegir una categoría pide su rama y los contadores de esa categoría', async () => {
    render(<VistaPorCategoria />)
    await screen.findByText('Producto 1')

    fireEvent.click(await screen.findByRole('button', { name: 'Joysticks' }))

    await waitFor(() => expect(mocks.listar).toHaveBeenLastCalledWith({}, expect.objectContaining({ categoria: { tipo: 'categoria', id: 'cat-1' } }), 0))
    await waitFor(() => expect(mocks.contar).toHaveBeenLastCalledWith({}, expect.objectContaining({ categoria: { tipo: 'categoria', id: 'cat-1' } })))
  })

  it('al cambiar de tienda no muestra filas ni cantidades de la anterior mientras llegan las nuevas', async () => {
    const { rerender } = render(<VistaPorCategoria />)
    await screen.findByText('Producto 1')
    await screen.findByRole('button', { name: 'Inactivos · 3' })
    mocks.listar.mockReturnValue(new Promise(() => undefined))
    mocks.contar.mockReturnValue(new Promise(() => undefined))

    estadoEmpresa.valor = 'e-2'
    rerender(<VistaPorCategoria />)

    expect(screen.queryByText('Producto 1')).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Inactivos' })).toBeInTheDocument()
  })

  it('ofrece solo las categorías de la tienda y no deja las de la anterior al cambiar', async () => {
    mocks.chips.mockImplementation(async (_: unknown, empresaId: string | null) => (empresaId === 'e-2' ? ['cat-1'] : ['cat-1', 'cat-2', null]))
    const { rerender } = render(<VistaPorCategoria />)
    await screen.findByRole('button', { name: 'Joysticks > Cableados' })
    expect(screen.getByRole('button', { name: 'Sin categoría' })).toBeInTheDocument()

    estadoEmpresa.valor = 'e-2'
    rerender(<VistaPorCategoria />)

    expect(screen.queryByRole('button', { name: 'Joysticks > Cableados' })).not.toBeInTheDocument()
    expect(await screen.findByRole('button', { name: 'Joysticks' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Joysticks > Cableados' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Sin categoría' })).not.toBeInTheDocument()
    expect(mocks.chips).toHaveBeenLastCalledWith({}, 'e-2')
  })

  it('la cantidad de productos es la de lo listado según los accesos marcados', async () => {
    mocks.contar.mockResolvedValue({ total: 9, inactivos: 3, stock_bajo: 2 })
    render(<VistaPorCategoria />)
    expect(await screen.findByText('9 productos')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Stock bajo · 2' }))
    expect(await screen.findByText('2 productos')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Inactivos · 3' }))
    expect(await screen.findByText('0 productos')).toBeInTheDocument()
  })

  it('si la base no devuelve la categoría no la inventa', async () => {
    mocks.listar.mockResolvedValue([fila(1, { categoria: undefined })])
    render(<VistaPorCategoria />)
    await screen.findByText('Producto 1')
    expect(within(screen.getAllByRole('row')[1]).queryByText('Sin categoría')).not.toBeInTheDocument()
  })

  it('sin resultados muestra el estado vacío compartido', async () => {
    mocks.listar.mockResolvedValue([])
    render(<VistaPorCategoria />)
    expect(await screen.findByText('Todavía no hay productos en esta tienda.')).toBeInTheDocument()
  })

  it('un error de la primera tanda ofrece reintentar', async () => {
    mocks.listar.mockRejectedValueOnce(new Error('falló'))
    vi.spyOn(console, 'error').mockImplementation(() => undefined)
    render(<VistaPorCategoria />)

    fireEvent.click(await screen.findByRole('button', { name: 'Reintentar' }))
    expect(await screen.findByText('Producto 1')).toBeInTheDocument()
  })

  it('carga más productos al pedirlo y los suma a los ya mostrados', async () => {
    mocks.listar.mockResolvedValueOnce(Array.from({ length: 50 }, (_, i) => fila(i + 1)))
    // La tanda siguiente repite el último (el orden cambió entre pedidos): no se duplica.
    mocks.listar.mockResolvedValueOnce([fila(50), fila(51)])
    render(<VistaPorCategoria />)

    fireEvent.click(await screen.findByRole('button', { name: /Cargar más/ }))
    expect(await screen.findByText('Producto 51')).toBeInTheDocument()
    expect(screen.getByText('Producto 1')).toBeInTheDocument()
    expect(screen.getAllByText('Producto 50')).toHaveLength(1)
    expect(mocks.listar).toHaveBeenLastCalledWith({}, expect.anything(), 50)
  })

  it('cambia de tienda: recarga lista y contadores con la empresa, y descarta la categoría elegida', async () => {
    const { rerender } = render(<VistaPorCategoria />)
    await screen.findByText('Producto 1')
    fireEvent.click(await screen.findByRole('button', { name: 'Joysticks' }))
    fireEvent.click(screen.getByRole('button', { name: /^Inactivos/ }))
    await waitFor(() => expect(mocks.listar).toHaveBeenLastCalledWith({}, expect.objectContaining({ categoria: { tipo: 'categoria', id: 'cat-1' } }), 0))

    estadoEmpresa.valor = 'e-2'
    rerender(<VistaPorCategoria />)

    await waitFor(() => expect(mocks.listar).toHaveBeenLastCalledWith({}, expect.objectContaining({ empresaId: 'e-2', categoria: { tipo: 'todas' }, filtro: 'todos' }), 0))
    await waitFor(() => expect(mocks.contar).toHaveBeenLastCalledWith({}, expect.objectContaining({ empresaId: 'e-2', categoria: { tipo: 'todas' } })))

    estadoEmpresa.valor = null
    rerender(<VistaPorCategoria />)
    await waitFor(() => expect(mocks.listar).toHaveBeenLastCalledWith({}, expect.objectContaining({ empresaId: null }), 0))
    await waitFor(() => expect(mocks.contar).toHaveBeenLastCalledWith({}, expect.objectContaining({ empresaId: null })))
  })
})
