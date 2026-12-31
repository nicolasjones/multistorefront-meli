import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({
  empresaActiva: 'e-1' as string | null,
  alCambiarEnVivo: null as null | (() => void),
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
vi.mock('../../lib/useExistenciasRealtime', () => ({
  useExistenciasRealtime: (alCambiar: () => void) => { mocks.alCambiarEnVivo = alCambiar },
}))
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

  it('un aviso en vivo actualiza el árbol sin desmontarlo y conserva las tandas cargadas y el foco', async () => {
    const fila = (id: string, nombre: string) => ({ ...FILA, producto_id: id, nombre, ml_total: null, ml_cuentas: [], total_filas: 2 })
    mocks.leerArbol.mockResolvedValue([{ ...NODOS[0], productos: 2 }])
    mocks.listarRama.mockImplementation((_f: unknown, categoria: unknown, desde: number, limite: number) => Promise.resolve(
      categoria === undefined || limite === 1
        ? { filas: [fila('p-1', 'Joystick')], total: 1 }
        : { filas: desde === 0 ? [fila('p-1', 'Joystick')] : [fila('p-2', 'Teclado')], total: 2 },
    ))
    abrir()
    fireEvent.click(await screen.findByRole('button', { name: 'Por categorías' }))
    const tabla = await screen.findByRole('table', { name: 'Stock por categorías' })
    fireEvent.click(await within(tabla).findByRole('button', { name: 'Cargar más' }))
    await within(tabla).findByText('Teclado')
    const boton = within(tabla).getByRole('button', { name: 'Nuevo movimiento de Teclado' })
    boton.focus()

    mocks.leerArbol.mockResolvedValue([{ ...NODOS[0], productos: 2, stock: 99 }])
    mocks.listarRama.mockImplementation(() => Promise.resolve({ filas: [{ ...fila('p-1', 'Joystick'), cantidad: 41 }, fila('p-2', 'Teclado')], total: 2 }))
    act(() => mocks.alCambiarEnVivo?.())
    // Mientras llega lo nuevo no desaparece nada.
    expect(screen.getByRole('table', { name: 'Stock por categorías' })).toBe(tabla)
    expect(within(tabla).getByText('Teclado')).toBeInTheDocument()
    expect(await within(tabla).findByText('99')).toBeInTheDocument()
    expect(await within(tabla).findByText('41')).toBeInTheDocument()
    expect(within(tabla).getByRole('button', { name: 'Nuevo movimiento de Teclado' })).toBe(boton)
    expect(boton).toHaveFocus()
  })

  it('al cambiar de tienda no quedan filas, total ni resumen de la anterior, aunque su respuesta llegue tarde', async () => {
    type Filtros = { empresaId: string | null }
    const pendientes: Array<{ tienda: string | null; limite: number; resolver: (valor: unknown) => void }> = []
    mocks.listarRama.mockImplementation((filtros: Filtros, _c: unknown, _d: number, limite: number) =>
      new Promise((resolver) => { pendientes.push({ tienda: filtros.empresaId, limite, resolver }) }))
    const responder = (tienda: string, nombre: string, total: number) => act(async () => {
      for (const p of pendientes.filter((x) => x.tienda === tienda)) {
        p.resolver({ filas: [{ ...FILA, nombre, ml_total: null, ml_cuentas: [] }], total: p.limite === 1 ? total * 10 : total })
      }
    })
    const { rerender } = abrir()
    mocks.empresaActiva = 'e-2'
    rerender(<MemoryRouter><StockList /></MemoryRouter>)
    await waitFor(() => expect(pendientes.some((p) => p.tienda === 'e-2')).toBe(true))
    await responder('e-2', 'De la dos', 2)
    await responder('e-1', 'De la uno', 7)
    expect(screen.getByText('De la dos')).toBeInTheDocument()
    expect(screen.queryByText('De la uno')).not.toBeInTheDocument()
    expect(screen.getByText('2 productos')).toBeInTheDocument()
    expect(screen.getByText('20 productos sin stock y 20 con stock bajo.')).toBeInTheDocument()

    mocks.empresaActiva = 'e-1'
    rerender(<MemoryRouter><StockList /></MemoryRouter>)
    expect(screen.queryByText('De la dos')).not.toBeInTheDocument()
    expect(screen.queryByText('2 productos')).not.toBeInTheDocument()
    expect(screen.queryByText(/con stock bajo\./)).not.toBeInTheDocument()
  })
})
