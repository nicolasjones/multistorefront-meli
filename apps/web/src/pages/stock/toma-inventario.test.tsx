import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({
  nivel: vi.fn(),
  categorias: vi.fn(),
  filas: vi.fn(),
  confirmar: vi.fn(),
  depositos: vi.fn(),
  from: vi.fn(),
  arbol: vi.fn(),
}))

vi.mock('../../lib/supabase', () => ({ supabaseClient: { from: mocks.from } }))
vi.mock('../../hooks/useEmpresasAccesibles', () => ({
  useEmpresasAccesibles: () => ({ empresas: [], empresaActivaId: null, isLoading: false, isError: false }),
}))
vi.mock('../../hooks/useNivelSeccion', () => ({ useNivelSeccion: mocks.nivel }))
vi.mock('../../components/pagina/ContextoOrganizacionActiva', () => ({ ContextoOrganizacionActiva: () => null }))
vi.mock('../../lib/categorias', async (importarOriginal) => ({
  ...(await importarOriginal<typeof import('../../lib/categorias')>()),
  leerCategoriasSelector: mocks.categorias,
}))
vi.mock('../../lib/tomaInventario', async (importarOriginal) => ({
  ...(await importarOriginal<typeof import('../../lib/tomaInventario')>()),
  confirmarToma: mocks.confirmar,
}))
vi.mock('../../lib/stockCategorias', async (importarOriginal) => ({
  ...(await importarOriginal<typeof import('../../lib/stockCategorias')>()),
  leerArbolStock: mocks.arbol,
  listarTomaDeRama: (filtros: { depositoId: string | null }, categoria: string | null | undefined, desde: number, limite: number) =>
    mocks.filas(filtros.depositoId, categoria, desde, limite),
}))
vi.mock('../../hooks/useImagenesProductos', () => ({ useImagenesProductos: () => new Map() }))
vi.mock('../../lib/depositos', async (importarOriginal) => ({
  ...(await importarOriginal<typeof import('../../lib/depositos')>()),
  listarDepositosActivos: mocks.depositos,
}))

import { TomaInventario } from './toma-inventario'
import { notificarEmpresaActivaCambiada } from '../../lib/empresaActivaRevision'

const CATEGORIAS = [
  { id: 'c-1', nombre: 'Periféricos', padre_id: null, posicion: 0, empresa_ids: [] },
  { id: 'c-2', nombre: 'Vacía', padre_id: null, posicion: 1, empresa_ids: [] },
]

const DEPOSITOS = [
  { id: 'd-1', nombre: 'Casa central', por_defecto: true },
  { id: 'd-2', nombre: 'Sucursal Norte', por_defecto: false },
]

const FILAS = [
  { producto_id: 'p-1', nombre: 'Joystick', sku: 'JOY-1', sistema: 10, categoria: 'Periféricos' },
  { producto_id: 'p-2', nombre: 'Teclado', sku: 'TEC-1', sistema: 5, categoria: 'Periféricos' },
  { producto_id: 'p-3', nombre: 'Mouse', sku: 'MOU-1', sistema: 7, categoria: 'Periféricos' },
  { producto_id: 'p-4', nombre: 'Auriculares', sku: null, sistema: 0, categoria: null },
]

const tanda = (filas: unknown[]) => ({ filas, total: filas.length })

const abrirSinFiltro = () => render(<MemoryRouter><TomaInventario /></MemoryRouter>)
const abrir = async (categoria?: string) => {
  abrirSinFiltro()
  if (!categoria) return
  fireEvent.mouseDown(await screen.findByRole('combobox', { name: 'Categoría' }))
  fireEvent.click(within(screen.getByRole('listbox')).getByRole('option', { name: categoria }))
}
const botonDeposito = async (nombre: string) =>
  within(await screen.findByRole('group', { name: 'Depósito' })).getByRole('button', { name: nombre })

const contar = (producto: string, valor: string) =>
  fireEvent.change(screen.getByLabelText(`Contado de ${producto}`), { target: { value: valor } })

describe('TomaInventario', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.spyOn(console, 'error').mockImplementation(() => undefined)
    mocks.nivel.mockReturnValue({ nivel: 'edicion', isLoading: false })
    mocks.categorias.mockResolvedValue(CATEGORIAS)
    mocks.depositos.mockResolvedValue(DEPOSITOS)
    mocks.arbol.mockResolvedValue([])
    mocks.filas.mockImplementation(async (_deposito: string, categoria?: string | null) => tanda(categoria === 'c-2' ? [] : FILAS))
    mocks.confirmar.mockResolvedValue([
      { producto: 'p-2', diferencia: -3, saldo: 2, movimiento_id: 'm-1' },
      { producto: 'p-4', diferencia: 4, saldo: 4, movimiento_id: 'm-2' },
    ])
  })

  it('la lista muestra todos los productos sin elegir categoría, con las columnas del prototipo', async () => {
    await abrir()
    const tabla = await screen.findByRole('table', { name: 'Productos de la toma de inventario' })
    expect(within(tabla).getAllByRole('columnheader').map((c) => c.textContent)).toEqual(['Producto', 'Stock en el sistema', 'Contado', 'Diferencia'])
    expect(within(tabla).getAllByRole('row')).toHaveLength(5)
    expect(within(tabla).getByText('JOY-1 · Periféricos')).toBeInTheDocument()
    expect(mocks.filas).toHaveBeenCalledWith('d-1', undefined, 0, 50)
    expect(screen.getByRole('button', { name: 'Lista' })).toHaveAttribute('aria-pressed', 'true')
  })

  it('el depósito se elige en botones y el filtro de categoría ofrece «Sin categoría»', async () => {
    await abrir('Sin categoría')
    expect(await botonDeposito('Casa central')).toHaveAttribute('aria-pressed', 'true')
    await waitFor(() => expect(mocks.filas).toHaveBeenLastCalledWith('d-1', null, 0, 50))
  })

  it('si falla la carga del depósito avisa con «Reintentar» y al reintentar lo muestra', async () => {
    mocks.depositos.mockRejectedValueOnce(new Error('red caída'))
    abrirSinFiltro()
    expect(await screen.findByText('No pudimos cargar esta información.')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: /Reintentar/ }))
    expect(await botonDeposito('Casa central')).toHaveAttribute('aria-pressed', 'true')
  })

  it('una categoría sin productos muestra el estado vacío y no deja confirmar', async () => {
    await abrir('Vacía')
    expect(await screen.findByText('Sin resultados')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Confirmar' })).toBeDisabled()
  })

  it('muestra la diferencia con signo (contado − sistema)', async () => {
    await abrir()
    await screen.findByRole('table')
    contar('Teclado', '2')
    contar('Auriculares', '4')
    contar('Joystick', '10')
    const fila = (nombre: string) => screen.getByText(nombre).closest('tr') as HTMLElement
    expect(within(fila('Teclado')).getByText('-3')).toBeInTheDocument()
    expect(within(fila('Auriculares')).getByText('+4')).toBeInTheDocument()
    expect(within(fila('Joystick')).getAllByText('0').length).toBeGreaterThan(0)
  })

  it('un contado inválido se rechaza y no se envía', async () => {
    await abrir()
    await screen.findByRole('table')
    contar('Teclado', '-1')
    expect(await screen.findByText('Ingresá un entero de cero o más.')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Confirmar' }))
    contar('Teclado', '1.5')
    fireEvent.click(screen.getByRole('button', { name: 'Confirmar' }))
    expect(mocks.confirmar).not.toHaveBeenCalled()
  })

  it('el campo vacío no se toca: solo se envían los productos con contado', async () => {
    await abrir()
    await screen.findByRole('table')
    expect(screen.getByRole('button', { name: 'Confirmar' })).toBeDisabled()
    contar('Teclado', '2')
    contar('Auriculares', '4')
    fireEvent.click(screen.getByRole('button', { name: 'Confirmar' }))
    await waitFor(() => expect(mocks.confirmar).toHaveBeenCalledTimes(1))
    expect(mocks.confirmar).toHaveBeenCalledWith([
      { producto: 'p-2', contado: 2 },
      { producto: 'p-4', contado: 4 },
    ], 'd-1')
  })

  it('muestra el resultado con los ajustes generados (producto, diferencia, saldo)', async () => {
    await abrir()
    await screen.findByRole('table')
    contar('Teclado', '2')
    contar('Auriculares', '4')
    fireEvent.click(screen.getByRole('button', { name: 'Confirmar' }))
    expect(await screen.findByText('Toma de inventario confirmada')).toBeInTheDocument()
    const tabla = screen.getByRole('table', { name: 'Ajustes generados por la toma' })
    const filaTeclado = within(tabla).getByText('Teclado').closest('tr') as HTMLElement
    expect(within(filaTeclado).getByText('-3')).toBeInTheDocument()
    expect(within(filaTeclado).getByText('2')).toBeInTheDocument()
    const filaAuriculares = within(tabla).getByText('Auriculares').closest('tr') as HTMLElement
    expect(within(filaAuriculares).getByText('+4')).toBeInTheDocument()
  })

  it('ante un error avisa que no se guardó nada y permite reintentar', async () => {
    mocks.confirmar.mockRejectedValueOnce({ code: 'XX000', message: 'boom' })
    await abrir()
    await screen.findByRole('table')
    contar('Teclado', '2')
    fireEvent.click(screen.getByRole('button', { name: 'Confirmar' }))
    expect(await screen.findByText(/No se guardó ningún ajuste/)).toBeInTheDocument()
    expect(screen.getByLabelText('Contado de Teclado')).toHaveValue('2')
    fireEvent.click(screen.getByRole('button', { name: 'Confirmar' }))
    expect(await screen.findByText('Toma de inventario confirmada')).toBeInTheDocument()
    expect(mocks.confirmar).toHaveBeenCalledTimes(2)
  })

  it('sin nivel de edición no muestra «Confirmar»', async () => {
    mocks.nivel.mockReturnValue({ nivel: 'lectura', isLoading: false })
    await abrir()
    await screen.findByRole('table')
    expect(screen.getByText('Tu rol puede ver la toma, pero no confirmarla.')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Confirmar' })).not.toBeInTheDocument()
  })

  it('no consulta tablas por empresa: el stock es único por organización', async () => {
    await abrir()
    await screen.findByRole('table')
    expect(mocks.from).not.toHaveBeenCalled()
  })

  it('ofrece el depósito principal elegido y lo lista junto a los demás', async () => {
    abrirSinFiltro()
    const grupo = await screen.findByRole('group', { name: 'Depósito' })
    expect(within(grupo).getAllByRole('button').map((b) => b.textContent)).toEqual(['Casa central', 'Sucursal Norte'])
  })

  it('cambiar de depósito recarga los productos con el stock de ese depósito y descarta lo contado', async () => {
    await abrir()
    await screen.findByRole('table')
    contar('Teclado', '2')
    fireEvent.click(await botonDeposito('Sucursal Norte'))
    await waitFor(() => expect(mocks.filas).toHaveBeenLastCalledWith('d-2', undefined, 0, 50))
    await screen.findByRole('table')
    expect(screen.getByLabelText('Contado de Teclado')).toHaveValue('')
  })

  it('confirma la toma sobre el depósito elegido', async () => {
    await abrir()
    await screen.findByRole('table')
    fireEvent.click(await botonDeposito('Sucursal Norte'))
    await screen.findByRole('table')
    contar('Teclado', '2')
    fireEvent.click(screen.getByRole('button', { name: 'Confirmar' }))
    await waitFor(() => expect(mocks.confirmar).toHaveBeenCalledTimes(1))
    expect(mocks.confirmar).toHaveBeenCalledWith([{ producto: 'p-2', contado: 2 }], 'd-2')
    expect(await screen.findByText(/en Sucursal Norte/)).toBeInTheDocument()
  })

  it('al cambiar la empresa activa recarga los depósitos y los productos y descarta lo contado', async () => {
    await abrir()
    await screen.findByRole('table')
    contar('Teclado', '2')
    const llamadasDepositos = mocks.depositos.mock.calls.length
    const llamadasFilas = mocks.filas.mock.calls.length
    act(() => notificarEmpresaActivaCambiada())
    await waitFor(() => expect(mocks.depositos.mock.calls.length).toBeGreaterThan(llamadasDepositos))
    await waitFor(() => expect(mocks.filas.mock.calls.length).toBeGreaterThan(llamadasFilas))
    await waitFor(() => expect(screen.getByLabelText('Contado de Teclado')).toHaveValue(''))
  })

  it('si el depósito elegido ya no existe tras recargar, vuelve al principal', async () => {
    abrirSinFiltro()
    fireEvent.click(await botonDeposito('Sucursal Norte'))
    mocks.depositos.mockResolvedValue([DEPOSITOS[0]])
    act(() => notificarEmpresaActivaCambiada())
    await waitFor(async () => expect(await botonDeposito('Casa central')).toHaveAttribute('aria-pressed', 'true'))
  })

  it('sin depósitos activos avisa y no ofrece contar', async () => {
    mocks.depositos.mockResolvedValue([])
    render(<MemoryRouter><TomaInventario /></MemoryRouter>)
    expect(await screen.findByText('No hay depósitos activos')).toBeInTheDocument()
  })
})
