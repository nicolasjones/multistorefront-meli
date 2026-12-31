import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({
  listar: vi.fn(),
  contar: vi.fn(),
  useFiltro: vi.fn(),
  elegirEmpresa: vi.fn(),
}))

vi.mock('../../lib/supabase', () => ({ supabaseClient: {} }))
vi.mock('../../lib/productosPorCategoria', async (original) => ({
  ...(await original<typeof import('../../lib/productosPorCategoria')>()),
  listarPorCategoria: mocks.listar,
  contarPorCategoria: mocks.contar,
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
vi.mock('../../hooks/useImagenesProductos', () => ({ useImagenesProductos: () => new Map() }))

import { VistaPorCategoria } from './VistaPorCategoria'

const fila = (n: number, extra: Record<string, unknown> = {}) => ({
  producto_id: `p-${n}`, nombre: `Producto ${n}`, sku: `SKU-${n}`, codigo_web: null, stock: 22, tomado: 5, disponible: 17,
  vendidos_30d: 4, activo: true, estado_stock: 'disponible', ...extra,
})

const empresas = [{ id: 'e-1', nombre: 'San Javucho' }, { id: 'e-2', nombre: 'Mundo JC' }]
const estadoEmpresa = { valor: null as string | null }

describe('VistaPorCategoria (F-CAT-19 y F-CAT-20)', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    estadoEmpresa.valor = null
    mocks.listar.mockResolvedValue([fila(1)])
    mocks.contar.mockResolvedValue({ total: 1, inactivos: 3, stock_bajo: 2 })
    mocks.useFiltro.mockImplementation(() => ({
      empresas, valor: estadoEmpresa.valor, cambiar: mocks.elegirEmpresa, empresaActivaId: estadoEmpresa.valor, cargando: false, hayError: false,
    }))
  })

  it('muestra stock real 22, tomado 5 y disponible 17, y «—» cuando no hay código web', async () => {
    render(<VistaPorCategoria />)

    const celdas = await screen.findAllByRole('cell')
    const textos = celdas.map((celda) => celda.textContent)
    expect(textos).toEqual(expect.arrayContaining(['22', '5', '17', '4', '—']))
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

  it('los accesos «Inactivos» y «Stock bajo» llevan la cantidad de la categoría y filtran', async () => {
    render(<VistaPorCategoria />)

    const stockBajo = await screen.findByRole('button', { name: 'Stock bajo · 2' })
    expect(screen.getByRole('button', { name: 'Inactivos · 3' })).toBeInTheDocument()
    fireEvent.click(stockBajo)

    await waitFor(() => expect(mocks.listar).toHaveBeenLastCalledWith({}, expect.objectContaining({ filtro: 'stock_bajo' }), 0))
    fireEvent.click(screen.getByRole('button', { name: 'Stock bajo · 2' }))
    await waitFor(() => expect(mocks.listar).toHaveBeenLastCalledWith({}, expect.objectContaining({ filtro: 'todos' }), 0))
  })

  it('«Ordenar por» pide el orden al servidor y reinicia la lista', async () => {
    render(<VistaPorCategoria />)
    await screen.findByText('Producto 1')

    fireEvent.mouseDown(screen.getByRole('combobox', { name: 'Ordenar por' }))
    fireEvent.click(within(screen.getByRole('listbox')).getByRole('option', { name: 'Más vendidos' }))

    await waitFor(() => expect(mocks.listar).toHaveBeenLastCalledWith({}, expect.objectContaining({ orden: 'vendidos', direccion: 'desc' }), 0))
  })

  it('elegir una categoría pide su rama y los contadores de esa categoría', async () => {
    render(<VistaPorCategoria />)
    await screen.findByText('Producto 1')

    fireEvent.mouseDown(screen.getByRole('combobox', { name: 'Categoría' }))
    fireEvent.click(within(screen.getByRole('listbox')).getByRole('option', { name: 'Joysticks' }))

    await waitFor(() => expect(mocks.listar).toHaveBeenLastCalledWith({}, expect.objectContaining({ categoria: { tipo: 'categoria', id: 'cat-1' } }), 0))
    await waitFor(() => expect(mocks.contar).toHaveBeenLastCalledWith({}, expect.objectContaining({ categoria: { tipo: 'categoria', id: 'cat-1' } })))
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
    mocks.listar.mockResolvedValueOnce([fila(51)])
    render(<VistaPorCategoria />)

    fireEvent.click(await screen.findByRole('button', { name: /Cargar más/ }))
    expect(await screen.findByText('Producto 51')).toBeInTheDocument()
    expect(screen.getByText('Producto 1')).toBeInTheDocument()
    expect(mocks.listar).toHaveBeenLastCalledWith({}, expect.anything(), 50)
  })

  it('cambia de tienda: recarga lista y contadores con la empresa, y descarta la categoría elegida', async () => {
    const { rerender } = render(<VistaPorCategoria />)
    await screen.findByText('Producto 1')
    fireEvent.mouseDown(screen.getByRole('combobox', { name: 'Categoría' }))
    fireEvent.click(within(screen.getByRole('listbox')).getByRole('option', { name: 'Joysticks' }))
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
