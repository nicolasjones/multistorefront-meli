import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { MemoryRouter } from 'react-router'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({ listar: vi.fn(), arbol: vi.fn(), useEmpresasAccesibles: vi.fn(), useNivelSeccion: vi.fn(), imagenes: new Map<string, string>() }))
vi.mock('../../hooks/useImagenesProductos', () => ({ useImagenesProductos: () => mocks.imagenes }))

// La capa de datos (RPC) va mockeada; la pantalla, el hook y el filtro de tienda son los reales.
vi.mock('../../lib/stockCategorias', async (original) => ({
  ...(await original<typeof import('../../lib/stockCategorias')>()),
  leerArbolStock: mocks.arbol,
  listarMasVendidosDeRama: (filtros: { empresaId: string | null; periodo: { desde: string; hasta: string } }, _categoria: unknown, inicio: number, tamano: number) =>
    mocks.listar({ empresaId: filtros.empresaId, ...filtros.periodo, inicio, tamano }),
}))
vi.mock('../../lib/periodosRanking', async (original) => {
  const real = await original<typeof import('../../lib/periodosRanking')>()
  // «Hoy» fijo: 15/10/2026.
  return { ...real, rangoDeAtajo: (atajo: Parameters<typeof real.rangoDeAtajo>[0]) => real.rangoDeAtajo(atajo, new Date('2026-10-15T15:00:00Z')) }
})
vi.mock('../../hooks/useEmpresasAccesibles', () => ({ useEmpresasAccesibles: mocks.useEmpresasAccesibles }))
vi.mock('../../hooks/useNivelSeccion', () => ({ useNivelSeccion: mocks.useNivelSeccion }))
vi.mock('../../hooks/useOrganizacionActiva', () => ({ useOrganizacionActiva: () => ({ organizacionActiva: { id: 'org-1', nombre: 'Org' }, isLoading: false }) }))
vi.mock('../../components/pagina/ContextoOrganizacionActiva', () => ({ ContextoOrganizacionActiva: () => null }))

import { MasVendidosStock } from './mas-vendidos'
import { PestanasStock } from './PestanasStock'

type Fila = { posicion: number; producto_id: string; nombre: string; sku: string | null; unidades: number; stock: number; categoria: string | null }

const fila = (n: number, extra: Partial<Fila> = {}): Fila => ({
  posicion: n, producto_id: `p-${n}`, nombre: `Producto ${n}`, sku: `SKU-${n}`, unidades: 100 - n, stock: 3, categoria: 'Consolas', ...extra,
})

const empresas = [{ id: 'e-1', nombre: 'San Javucho' }, { id: 'e-2', nombre: 'Mundo JC' }, { id: 'e-3', nombre: 'Kiosco' }]
const estado = { empresaActivaId: null as string | null, total: 0, error: false }

// Contrato de ruta (FR-401): la ruta vive en `App.tsx`; se lee el fuente para comprobar que
// quedó registrada, con carga diferida y protegida por la sección `stock`.
const fuenteApp = readFileSync(path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../App.tsx'), 'utf8')
const bloqueRuta = (() => {
  const inicio = fuenteApp.indexOf('path="/stock/mas-vendidos"')
  if (inicio < 0) return ''
  return fuenteApp.slice(inicio, fuenteApp.indexOf('</Route>', inicio))
})()

const abrir = () => render(<MemoryRouter><MasVendidosStock /></MemoryRouter>)
const abrirPestanas = () => render(<MemoryRouter><PestanasStock activa="mas-vendidos" /></MemoryRouter>)
const elegirTienda = (nombre: string) => {
  fireEvent.mouseDown(screen.getByRole('combobox', { name: 'Filtrar por tienda' }))
  fireEvent.click(screen.getByRole('option', { name: nombre }))
}
const ultimosFiltros = () => mocks.listar.mock.calls.at(-1)![0]
const pedidosDe = (empresaId: string) => mocks.listar.mock.calls.filter(([filtros]) => filtros.empresaId === empresaId)

describe('MasVendidosStock · reporte de productos más vendidos (F-STK-18)', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    estado.empresaActivaId = null
    estado.total = 0
    estado.error = false
    mocks.arbol.mockResolvedValue([])
    mocks.useEmpresasAccesibles.mockReturnValue({
      empresas, empresaActivaId: estado.empresaActivaId, isLoading: false, isError: false, refetch: vi.fn(),
    })
    // Rol de lectura por defecto: «Más vendidos» es un reporte de lectura (FR-401).
    mocks.useNivelSeccion.mockReturnValue({ nivel: 'lectura', isLoading: false })
    mocks.listar.mockImplementation(async ({ empresaId }: { empresaId: string | null }) => {
      if (estado.error) throw new Error('boom')
      const filas = empresaId === 'e-2' ? [fila(2)] : empresaId === 'e-3' ? [fila(3)] : [fila(1), fila(2)]
      return { filas, total: estado.total || filas.length }
    })
  })

  it('muestra las columnas Posición · Producto (nombre y SKU) · Unidades vendidas (FR-405)', async () => {
    abrir()
    expect(await screen.findByText('Producto 1')).toBeInTheDocument()
    for (const encabezado of ['Posición', 'Producto', 'Unidades vendidas', 'Stock actual']) {
      expect(screen.getByRole('columnheader', { name: encabezado })).toBeInTheDocument()
    }
    expect(screen.getByText('SKU-1 · Consolas')).toBeInTheDocument()
    expect(screen.getByRole('cell', { name: '99' })).toBeInTheDocument()
  })

  it('la tabla se anuncia con su nombre y el total en una región viva (FR-405, FR-407)', async () => {
    abrir()
    expect(await screen.findByText('Producto 1')).toBeInTheDocument()
    expect(screen.getByRole('table', { name: 'Productos más vendidos' })).toBeInTheDocument()
    expect(screen.getByRole('status')).toHaveTextContent('2 productos más vendidos')
  })

  it('aclara qué comprobantes cuentan y cuáles no (FR-402)', async () => {
    abrir()
    expect(await screen.findByText('Producto 1')).toBeInTheDocument()
    // El pie dice exactamente lo que cuenta el predicado único de la base: facturas que no están
    // en borrador ni anuladas; los presupuestos no suman.
    expect(screen.getByText(/Cuentan las facturas que no están en borrador ni anuladas/)).toBeInTheDocument()
    expect(screen.getByText(/los presupuestos no suman/)).toBeInTheDocument()
    expect(screen.getByText(/Unidades vendidas del 01\/10\/2026 al 15\/10\/2026/)).toBeInTheDocument()
  })

  it('un producto sin SKU ni categoría no muestra un identificador interno (FR-405)', async () => {
    mocks.listar.mockResolvedValue({ filas: [fila(1, { sku: null, categoria: null })], total: 1 })
    abrir()
    expect(await screen.findByText('Producto 1')).toBeInTheDocument()
    expect(screen.getByText('— · Sin categoría')).toBeInTheDocument()
    expect(screen.queryByText(/p-1/)).not.toBeInTheDocument()
  })

  it('carga infinita de a 25: «Cargar más» pide la tanda siguiente y la suma (FR-405)', async () => {
    estado.total = 60
    abrir()
    await screen.findByText('Producto 1')
    expect(ultimosFiltros()).toMatchObject({ inicio: 0, tamano: 25 })
    expect(screen.queryByRole('button', { name: /next page|siguiente/i })).not.toBeInTheDocument()
    expect(screen.getByText('60 productos')).toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: 'Cargar más' }))
    await waitFor(() => expect(ultimosFiltros()).toMatchObject({ inicio: 2, tamano: 25 }))
    // La tanda 1 sigue a la vista: se suma, no se reemplaza.
    expect(screen.getAllByText('Producto 1').length).toBeGreaterThan(0)
  })

  it('muestra la imagen principal del producto como miniatura', async () => {
    mocks.imagenes = new Map([['p-1', 'https://img.test/uno.jpg']])
    abrir()
    await screen.findByText('Producto 1')
    expect(document.querySelector('img[src="https://img.test/uno.jpg"]')).not.toBeNull()
    mocks.imagenes = new Map()
  })

  it('el filtro de tienda ofrece «Todas las tiendas» y una por empresa (FR-406)', async () => {
    abrir()
    expect(await screen.findByText('Producto 1')).toBeInTheDocument()
    fireEvent.mouseDown(screen.getByRole('combobox', { name: 'Filtrar por tienda' }))
    expect(screen.getAllByRole('option').map((opcion) => opcion.textContent)).toEqual(['Todas las tiendas', 'San Javucho', 'Mundo JC', 'Kiosco'])
    expect(ultimosFiltros()).toMatchObject({ empresaId: null })
  })

  it('la nota de la tienda es la del prototipo (FR-406)', async () => {
    abrir()
    expect(await screen.findByText('Producto 1')).toBeInTheDocument()
    expect(screen.getByText('Todas las tiendas. El stock es uno solo.')).toBeInTheDocument()
  })

  it('elegir una tienda recarga acotada a ella desde el principio (FR-406)', async () => {
    estado.total = 60
    abrir()
    await screen.findByText('Producto 1')
    fireEvent.click(screen.getByRole('button', { name: 'Cargar más' }))
    await waitFor(() => expect(ultimosFiltros()).toMatchObject({ inicio: 2 }))

    elegirTienda('Mundo JC')
    await waitFor(() => expect(ultimosFiltros()).toMatchObject({ empresaId: 'e-2', inicio: 0 }))
  })

  it('con una empresa activa en la barra superior filtra por esa tienda (FR-406, Principio VIII)', async () => {
    estado.empresaActivaId = 'e-1'
    mocks.useEmpresasAccesibles.mockReturnValue({
      empresas, empresaActivaId: estado.empresaActivaId, isLoading: false, isError: false, refetch: vi.fn(),
    })
    abrir()
    await screen.findByText('Producto 1')
    expect(ultimosFiltros()).toMatchObject({ empresaId: 'e-1' })
  })

  it('cambiar la empresa activa reencuadra: primera página y sin filas de la empresa anterior (FR-406, SC-402)', async () => {
    estado.empresaActivaId = 'e-1'
    estado.total = 60
    mocks.useEmpresasAccesibles.mockReturnValue({
      empresas, empresaActivaId: estado.empresaActivaId, isLoading: false, isError: false, refetch: vi.fn(),
    })
    const { rerender } = abrir()
    await screen.findByText('Producto 1')
    fireEvent.click(screen.getByRole('button', { name: 'Cargar más' }))
    await waitFor(() => expect(ultimosFiltros()).toMatchObject({ inicio: 2 }))

    // La respuesta de la nueva empresa tarda: no puede verse nada de la anterior.
    let resolver: (valor: unknown) => void = () => undefined
    mocks.listar.mockImplementationOnce(() => new Promise((resuelto) => { resolver = resuelto }))
    estado.empresaActivaId = 'e-2'
    mocks.useEmpresasAccesibles.mockReturnValue({
      empresas, empresaActivaId: estado.empresaActivaId, isLoading: false, isError: false, refetch: vi.fn(),
    })
    rerender(<MemoryRouter><MasVendidosStock /></MemoryRouter>)

    expect(screen.queryByText('Producto 1')).not.toBeInTheDocument()
    expect(screen.getByLabelText('Cargando contenido')).toBeInTheDocument()
    await waitFor(() => expect(ultimosFiltros()).toMatchObject({ empresaId: 'e-2', inicio: 0 }))

    resolver({ filas: [fila(2)], total: 1 })
    expect(await screen.findByText('Producto 2')).toBeInTheDocument()
    expect(screen.queryByText('Producto 1')).not.toBeInTheDocument()
    expect(pedidosDe('e-2')).toHaveLength(1)
  })

  it('elegir una tienda y cambiar la empresa de la barra superior descarta la elección y reencuadra (FR-406, SC-402)', async () => {
    estado.empresaActivaId = 'e-1'
    mocks.useEmpresasAccesibles.mockReturnValue({
      empresas, empresaActivaId: estado.empresaActivaId, isLoading: false, isError: false, refetch: vi.fn(),
    })
    const { rerender } = abrir()
    await screen.findByText('Producto 1')

    // La persona acota el reporte a una tienda desde el filtro de la pantalla.
    elegirTienda('Mundo JC')
    await waitFor(() => expect(ultimosFiltros()).toMatchObject({ empresaId: 'e-2', inicio: 0 }))

    // Ahora cambia la empresa activa de la barra superior: la elección de la pantalla se descarta
    // (el filtro vuelve a seguir a la activa) y el reporte se reencuadra sin filas de la anterior.
    let resolver: (valor: unknown) => void = () => undefined
    mocks.listar.mockImplementationOnce(() => new Promise((resuelto) => { resolver = resuelto }))
    estado.empresaActivaId = 'e-3'
    mocks.useEmpresasAccesibles.mockReturnValue({
      empresas, empresaActivaId: estado.empresaActivaId, isLoading: false, isError: false, refetch: vi.fn(),
    })
    rerender(<MemoryRouter><MasVendidosStock /></MemoryRouter>)

    expect(screen.queryByText('Producto 2')).not.toBeInTheDocument()
    await waitFor(() => expect(ultimosFiltros()).toMatchObject({ empresaId: 'e-3', inicio: 0 }))

    resolver({ filas: [fila(3)], total: 1 })
    expect(await screen.findByText('Producto 3')).toBeInTheDocument()
    expect(screen.queryByText('Producto 2')).not.toBeInTheDocument()
  })

  it('cambiar de período recalcula y vuelve a la primera página (FR-404, SC-402)', async () => {
    estado.total = 60
    abrir()
    await screen.findByText('Producto 1')
    fireEvent.click(screen.getByRole('button', { name: 'Cargar más' }))
    await waitFor(() => expect(ultimosFiltros()).toMatchObject({ inicio: 2 }))

    fireEvent.click(screen.getByRole('button', { name: 'Mes anterior' }))
    await waitFor(() => expect(ultimosFiltros()).toMatchObject({ desde: '2026-09-01', hasta: '2026-09-30', inicio: 0 }))
  })

  it('arranca en «Este mes» y los atajos completan el período (FR-404)', async () => {
    abrir()
    expect(screen.getByLabelText('Desde')).toHaveValue('2026-10-01')
    expect(screen.getByLabelText('Hasta')).toHaveValue('2026-10-15')
    await waitFor(() => expect(ultimosFiltros()).toMatchObject({ desde: '2026-10-01', hasta: '2026-10-15' }))

    fireEvent.click(screen.getByRole('button', { name: 'Año en curso' }))
    await waitFor(() => expect(ultimosFiltros()).toMatchObject({ desde: '2026-01-01', hasta: '2026-10-15' }))
  })

  it('un rango inválido muestra el error en el campo y no consulta (FR-404)', async () => {
    abrir()
    await screen.findByText('Producto 1')
    const consultas = mocks.listar.mock.calls.length
    fireEvent.change(screen.getByLabelText('Hasta'), { target: { value: '2026-09-01' } })
    fireEvent.click(screen.getByRole('button', { name: 'Aplicar' }))
    expect(screen.getByText('Hasta no puede ser anterior a Desde.')).toBeInTheDocument()
    expect(mocks.listar.mock.calls.length).toBe(consultas)
  })

  it('un rango de más de 5 años se marca en el campo y no consulta (FR-404)', async () => {
    abrir()
    await screen.findByText('Producto 1')
    const consultas = mocks.listar.mock.calls.length
    fireEvent.change(screen.getByLabelText('Desde'), { target: { value: '2020-01-01' } })
    fireEvent.click(screen.getByRole('button', { name: 'Aplicar' }))
    // El mismo máximo de 5 años que el del ranking de clientes y que revalida el servidor.
    expect(screen.getByText('El rango máximo es de 5 años.')).toBeInTheDocument()
    expect(mocks.listar.mock.calls.length).toBe(consultas)
  })

  it('mientras carga muestra el estado de carga y no la tabla (FR-407)', async () => {
    let resolver: (valor: unknown) => void = () => undefined
    mocks.listar.mockImplementationOnce(() => new Promise((resuelto) => { resolver = resuelto }))
    abrir()
    expect(screen.getByLabelText('Cargando contenido')).toBeInTheDocument()
    expect(screen.queryByRole('table')).not.toBeInTheDocument()
    resolver({ filas: [], total: 0 })
  })

  it('sin ventas muestra el vacío «No hay ventas en el período» (FR-407)', async () => {
    mocks.listar.mockResolvedValue({ filas: [], total: 0 })
    abrir()
    expect(await screen.findByText('No hay ventas en el período')).toBeInTheDocument()
    expect(screen.getByText('Probá con otro rango de fechas o con otra tienda.')).toBeInTheDocument()
  })

  it('ante un error muestra el estado de error y el reintento recupera el ranking (FR-407)', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined)
    estado.error = true
    abrir()
    expect(await screen.findByText('No pudimos cargar los productos más vendidos.')).toBeInTheDocument()
    expect(screen.queryByRole('table')).not.toBeInTheDocument()

    // El reintento no solo vuelve a pedir: si la base responde, el error se va y la tabla aparece.
    estado.error = false
    fireEvent.click(screen.getByRole('button', { name: 'Reintentar' }))
    expect(await screen.findByText('Producto 1')).toBeInTheDocument()
    expect(screen.queryByText('No pudimos cargar los productos más vendidos.')).not.toBeInTheDocument()
    await waitFor(() => expect(mocks.listar.mock.calls.length).toBeGreaterThan(1))
  })

  it('la pestaña «Más vendidos» está disponible con rol de lectura (FR-401)', () => {
    mocks.useNivelSeccion.mockReturnValue({ nivel: 'lectura', isLoading: false })
    abrirPestanas()
    expect(screen.getByRole('tab', { name: 'Más vendidos' })).toHaveAttribute('href', '/stock/mas-vendidos')
  })

  it('la pestaña «Más vendidos» está disponible con rol de edición (FR-401)', () => {
    mocks.useNivelSeccion.mockReturnValue({ nivel: 'edicion', isLoading: false })
    abrirPestanas()
    expect(screen.getByRole('tab', { name: 'Más vendidos' })).toHaveAttribute('href', '/stock/mas-vendidos')
  })

  it('la pestaña «Más vendidos» va al final, después de «Actualizar por Excel» (FR-401)', () => {
    mocks.useNivelSeccion.mockReturnValue({ nivel: 'edicion', isLoading: false })
    abrirPestanas()
    const pestanas = screen.getAllByRole('tab')
    const indice = (nombre: string) => pestanas.findIndex((pestana) => pestana.textContent === nombre)
    expect(indice('Actualizar por Excel')).toBeGreaterThan(-1)
    expect(indice('Más vendidos')).toBe(indice('Actualizar por Excel') + 1)
    expect(pestanas.at(-1)).toHaveAttribute('href', '/stock/mas-vendidos')
  })

  it('la pantalla abre con la pestaña «Más vendidos» marcada (FR-401)', async () => {
    abrir()
    expect(await screen.findByText('Producto 1')).toBeInTheDocument()
    expect(screen.getByRole('tab', { name: 'Más vendidos', selected: true })).toBeInTheDocument()
  })

  it('la ruta /stock/mas-vendidos está registrada, con carga diferida y protegida por la sección stock (FR-401)', () => {
    expect(fuenteApp).toContain("const MasVendidosStock = lazy(() => import('./pages/stock/mas-vendidos')")
    expect(bloqueRuta).toContain('<MasVendidosStock />')
    expect(bloqueRuta).toContain('seccion="stock"')
  })
})
