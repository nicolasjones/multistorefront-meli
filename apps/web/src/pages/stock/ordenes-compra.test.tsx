import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({
  useOrdenesCompra: vi.fn(),
  useDetalleOrdenCompra: vi.fn(),
  useCrearOrdenCompra: vi.fn(),
  useCambiarEstadoOrdenCompra: vi.fn(),
  useProductosEnReposicion: vi.fn(),
  useBuscarProductosOrden: vi.fn(),
  usePersonasOrdenCompra: vi.fn(),
  useDefinirProveedorOrden: vi.fn(),
  empresaActiva: vi.fn(),
  nivelSeccion: vi.fn(),
  useEmpresasAccesibles: vi.fn(),
  useProveedoresBasico: vi.fn(),
}))

vi.mock('../../hooks/useOrdenesCompra', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../hooks/useOrdenesCompra')>()),
  useOrdenesCompra: mocks.useOrdenesCompra,
  useDetalleOrdenCompra: mocks.useDetalleOrdenCompra,
  useCrearOrdenCompra: mocks.useCrearOrdenCompra,
  useCambiarEstadoOrdenCompra: mocks.useCambiarEstadoOrdenCompra,
  useProductosEnReposicion: mocks.useProductosEnReposicion,
  useBuscarProductosOrden: mocks.useBuscarProductosOrden,
  usePersonasOrdenCompra: mocks.usePersonasOrdenCompra,
  useDefinirProveedorOrden: mocks.useDefinirProveedorOrden,
}))
vi.mock('../../hooks/useFiltroPorEmpresaActiva', () => ({ useFiltroPorEmpresaActiva: mocks.empresaActiva }))
vi.mock('../../hooks/useNivelSeccion', () => ({ useNivelSeccion: mocks.nivelSeccion }))
vi.mock('../../hooks/useEmpresasAccesibles', () => ({ useEmpresasAccesibles: mocks.useEmpresasAccesibles }))
vi.mock('../../hooks/useProveedoresBasico', () => ({ useProveedoresBasico: mocks.useProveedoresBasico }))
vi.mock('../../components/pagina/ContextoOrganizacionActiva', () => ({ ContextoOrganizacionActiva: () => null }))

import { OrdenesCompra } from './ordenes-compra'

const EMPRESA = '11111111-1111-1111-1111-111111111111'
const PROVEEDOR = '22222222-2222-2222-2222-222222222222'
const PRODUCTO = '33333333-3333-3333-3333-333333333333'
const ORDEN_ENLAZADA = '44444444-4444-4444-4444-444444444414'

const ORDENES = [
  {
    orden_id: 'orden-1',
    numero: 14,
    fecha: '2026-11-05',
    estado: 'emitida' as const,
    proveedor: 'Proveedor Uno' as string | null,
    empresa: 'Tienda Uno',
    pedido_por_nombre: 'Emilse Gómez' as string | null,
    unidades: 12,
    fecha_recepcion: null,
    motivo_anulacion: null,
    total: 1,
  },
]

const PERSONAS = [{ user_id: '77777777-7777-7777-7777-777777777777', nombre: 'Emilse Gómez', rol: 'Operador', es_actual: true }]

const DETALLE = {
  id: 'orden-1',
  numero: 14,
  fecha: '2026-11-05',
  estado: 'emitida' as const,
  observaciones: null,
  fecha_recepcion: null,
  motivo_anulacion: null,
  empresa: 'Tienda Uno',
  proveedor_id: PROVEEDOR as string | null,
  proveedor: 'Proveedor Uno' as string | null,
  pedido_por: '77777777-7777-7777-7777-777777777777' as string | null,
  pedido_por_nombre: 'Emilse Gómez' as string | null,
  lineas: [{ producto_id: PRODUCTO, producto_nombre: 'Producto Uno', producto_sku: 'P-1', cantidad: 12 }],
}

const EMPRESAS = [{ id: EMPRESA, nombre: 'Tienda Uno', esActiva: true }]
const PROVEEDORES = [
  { id: PROVEEDOR, razon_social: 'Proveedor Uno', activo: true },
  { id: '55555555-5555-5555-5555-555555555555', razon_social: 'Proveedor Inactivo', activo: false },
]

const abrir = () => render(<MemoryRouter><OrdenesCompra /></MemoryRouter>)

// ContenidoAdaptable cambia de tabla a tarjetas en xs: se emula el ancho con matchMedia.
function mockAnchoPantalla(angosta: boolean) {
  window.matchMedia = vi.fn().mockImplementation((query: string) => ({
    matches: angosta, media: query, onchange: null, addListener: () => {}, removeListener: () => {},
    addEventListener: () => {}, removeEventListener: () => {}, dispatchEvent: () => false,
  })) as unknown as typeof window.matchMedia
}

describe('Órdenes de compra (F-PRV-09)', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mockAnchoPantalla(false)
    vi.spyOn(console, 'error').mockImplementation(() => undefined)
    mocks.empresaActiva.mockReturnValue({
      empresas: EMPRESAS,
      valor: EMPRESA,
      cambiar: vi.fn(),
      cargando: false,
      hayError: false,
    })
    mocks.nivelSeccion.mockReturnValue({ nivel: 'edicion' })
    mocks.useEmpresasAccesibles.mockReturnValue({
      empresas: EMPRESAS,
      empresaActivaId: EMPRESA,
      isLoading: false,
      isError: false,
    })
    mocks.useProveedoresBasico.mockReturnValue({ proveedores: PROVEEDORES, cargando: false, hayError: false })
    mocks.useOrdenesCompra.mockReturnValue({
      filas: ORDENES,
      total: 1,
      hayError: false,
      cargando: false,
      recargar: vi.fn(),
    })
    mocks.useDetalleOrdenCompra.mockReturnValue({ detalle: DETALLE, hayError: false, cargando: false, recargar: vi.fn() })
    mocks.useProductosEnReposicion.mockReturnValue({ obtener: vi.fn().mockResolvedValue({ ok: true, productos: [] }), cargando: false })
    mocks.useBuscarProductosOrden.mockReturnValue({
      buscar: vi.fn().mockResolvedValue({
        ok: true,
        productos: [{ producto_id: PRODUCTO, nombre: 'Producto Uno', sku: 'P-1', disponible: 0 }],
      }),
    })
    mocks.usePersonasOrdenCompra.mockReturnValue({ personas: PERSONAS, cargando: false, hayError: false })
    mocks.useDefinirProveedorOrden.mockReturnValue({ definir: vi.fn().mockResolvedValue({ ok: true }), enviando: false })
    mocks.useCrearOrdenCompra.mockReturnValue({ crear: vi.fn().mockResolvedValue({ ok: true, id: 'orden-2' }), enviando: false })
    mocks.useCambiarEstadoOrdenCompra.mockReturnValue({ cambiar: vi.fn().mockResolvedValue({ ok: true }), enviando: false })
  })

  it('lista las órdenes con número, fecha, proveedor, pedido por, tienda, estado y unidades', async () => {
    abrir()
    const tabla = await screen.findByRole('table', { name: 'Órdenes de compra a proveedores' })
    const encabezados = within(tabla).getAllByRole('columnheader').map((celda) => celda.textContent)
    expect(encabezados).toEqual(['N.º', 'Fecha', 'Proveedor', 'Pedido por', 'Tienda', 'Estado', 'Unidades', 'Acciones'])
    expect(within(tabla).getByText('14')).toBeInTheDocument()
    expect(within(tabla).getByText('Emilse Gómez')).toBeInTheDocument()
    expect(within(tabla).getByText('Proveedor Uno')).toBeInTheDocument()
    expect(within(tabla).getByText('Tienda Uno')).toBeInTheDocument()
    expect(within(tabla).getByText('Emitida')).toBeInTheDocument()
  })

  it('una orden sin proveedor se ve con «Sin definir»', async () => {
    mocks.useOrdenesCompra.mockReturnValue({
      filas: [{ ...ORDENES[0], proveedor: null, pedido_por_nombre: null }],
      total: 1, hayError: false, cargando: false, recargar: vi.fn(),
    })
    abrir()
    const tabla = await screen.findByRole('table', { name: 'Órdenes de compra a proveedores' })
    expect(within(tabla).getByText('Sin definir')).toBeInTheDocument()
  })

  it('carga por tandas con «Cargar más» y sin paginación numerada', async () => {
    const filas = Array.from({ length: 25 }, (_, i) => ({ ...ORDENES[0], orden_id: `orden-${i}`, numero: 40 - i }))
    mocks.useOrdenesCompra.mockReturnValue({ filas, total: 30, hayError: false, cargando: false, recargar: vi.fn() })
    abrir()
    await screen.findByRole('table', { name: 'Órdenes de compra a proveedores' })
    expect(screen.queryByText('Órdenes por página')).not.toBeInTheDocument()
    expect(screen.getByText('Mostrando 25 de 30 órdenes.')).toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: 'Cargar más' }))

    await waitFor(() => expect(mocks.useOrdenesCompra).toHaveBeenCalledWith(expect.objectContaining({ pagina: 2 })))
  })

  it('filtra por la empresa activa de la barra superior', async () => {
    abrir()
    await screen.findByRole('table', { name: 'Órdenes de compra a proveedores' })
    expect(mocks.useOrdenesCompra).toHaveBeenCalledWith(expect.objectContaining({ empresaId: EMPRESA }))
  })

  it('con solo lectura no ofrece crear ni cambiar el estado', async () => {
    mocks.nivelSeccion.mockReturnValue({ nivel: 'lectura' })
    abrir()
    await screen.findByRole('table', { name: 'Órdenes de compra a proveedores' })
    expect(screen.queryByRole('button', { name: 'Nueva orden de compra' })).not.toBeInTheDocument()
    expect(screen.getByText(/no crear ni cambiar su estado/)).toBeInTheDocument()
  })

  it('muestra el estado vacío cuando no hay órdenes', async () => {
    mocks.useOrdenesCompra.mockReturnValue({ filas: [], total: 0, hayError: false, cargando: false, recargar: vi.fn() })
    abrir()
    expect(await screen.findByText('Todavía no hay órdenes de compra.')).toBeInTheDocument()
  })

  it('muestra el error con reintento cuando el listado falla', async () => {
    const recargar = vi.fn()
    mocks.useOrdenesCompra.mockReturnValue({ filas: null, total: 0, hayError: true, cargando: false, recargar })
    abrir()
    expect(await screen.findByText('No pudimos cargar las órdenes de compra.')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Reintentar' }))
    expect(recargar).toHaveBeenCalled()
  })

  it('el alta exige agregar un producto antes de enviar', async () => {
    const crear = vi.fn()
    mocks.useCrearOrdenCompra.mockReturnValue({ crear, enviando: false })
    abrir()
    fireEvent.click(await screen.findByRole('button', { name: 'Nueva orden de compra' }))
    const dialogo = await screen.findByRole('dialog')
    fireEvent.click(within(dialogo).getByRole('button', { name: 'Crear orden' }))
    expect(await within(dialogo).findByText('Agregá al menos un producto a la orden.')).toBeInTheDocument()
    expect(crear).not.toHaveBeenCalled()
  })

  it('crea la orden sin proveedor y avisa quién la pidió', async () => {
    const crear = vi.fn().mockResolvedValue({ ok: true, id: 'orden-2' })
    const recargar = vi.fn()
    mocks.useCrearOrdenCompra.mockReturnValue({ crear, enviando: false })
    mocks.useOrdenesCompra.mockReturnValue({ filas: ORDENES, total: 1, hayError: false, cargando: false, recargar })
    abrir()
    fireEvent.click(await screen.findByRole('button', { name: 'Nueva orden de compra' }))
    const dialogo = await screen.findByRole('dialog')
    const buscador = within(dialogo).getByRole('textbox', { name: 'Agregar producto' })
    fireEvent.change(buscador, { target: { value: 'P-1' } })
    fireEvent.keyDown(buscador, { key: 'Enter' })
    await within(dialogo).findByText('Producto Uno')
    fireEvent.click(within(dialogo).getByRole('button', { name: 'Crear orden' }))
    await waitFor(() => expect(crear).toHaveBeenCalled())
    expect(crear.mock.calls[0][0]).toMatchObject({
      empresa_id: EMPRESA,
      proveedor_id: '',
      items: [{ producto_id: PRODUCTO, cantidad: 1 }],
    })
    expect(await screen.findByText('Orden creada · pedida por Emilse Gómez')).toBeInTheDocument()
    expect(recargar).toHaveBeenCalled()
  })

  it('el detalle muestra el número, «Pedido por» y el proveedor', async () => {
    abrir()
    fireEvent.click(await screen.findByRole('button', { name: 'Ver' }))
    const dialogo = await screen.findByRole('dialog')
    expect(within(dialogo).getByText('Orden 14')).toBeInTheDocument()
    expect(within(dialogo).getByText('Emilse Gómez')).toBeInTheDocument()
    expect(within(dialogo).getByText('Proveedor Uno')).toBeInTheDocument()
    expect(within(dialogo).queryByRole('button', { name: 'Guardar proveedor' })).not.toBeInTheDocument()
  })

  it('una orden emitida sin proveedor permite definirlo desde el detalle', async () => {
    const definir = vi.fn().mockResolvedValue({ ok: true })
    mocks.useDefinirProveedorOrden.mockReturnValue({ definir, enviando: false })
    mocks.useDetalleOrdenCompra.mockReturnValue({
      detalle: { ...DETALLE, proveedor: null, proveedor_id: null }, hayError: false, cargando: false, recargar: vi.fn(),
    })
    abrir()
    fireEvent.click(await screen.findByRole('button', { name: 'Ver' }))
    const dialogo = await screen.findByRole('dialog')
    expect(within(dialogo).getByText('Sin definir')).toBeInTheDocument()

    fireEvent.mouseDown(within(dialogo).getByRole('combobox', { name: 'Definir proveedor' }))
    fireEvent.click(await screen.findByRole('option', { name: 'Proveedor Uno' }))
    fireEvent.click(within(dialogo).getByRole('button', { name: 'Guardar proveedor' }))

    await waitFor(() => expect(definir).toHaveBeenCalledWith('orden-1', PROVEEDOR))
    expect(await screen.findByText('Proveedor definido')).toBeInTheDocument()
  })

  it('con solo lectura el detalle sin proveedor no ofrece definirlo', async () => {
    mocks.nivelSeccion.mockReturnValue({ nivel: 'lectura' })
    mocks.useDetalleOrdenCompra.mockReturnValue({
      detalle: { ...DETALLE, proveedor: null, proveedor_id: null }, hayError: false, cargando: false, recargar: vi.fn(),
    })
    abrir()
    fireEvent.click(await screen.findByRole('button', { name: 'Ver' }))
    const dialogo = await screen.findByRole('dialog')
    expect(within(dialogo).getByText('Sin definir')).toBeInTheDocument()
    expect(within(dialogo).queryByRole('button', { name: 'Guardar proveedor' })).not.toBeInTheDocument()
  })

  it('una orden recibida sin proveedor no ofrece definirlo', async () => {
    mocks.useDetalleOrdenCompra.mockReturnValue({
      detalle: { ...DETALLE, estado: 'recibida', fecha_recepcion: '2026-11-06', proveedor: null, proveedor_id: null },
      hayError: false, cargando: false, recargar: vi.fn(),
    })
    abrir()
    fireEvent.click(await screen.findByRole('button', { name: 'Ver' }))
    const dialogo = await screen.findByRole('dialog')
    expect(within(dialogo).queryByRole('button', { name: 'Guardar proveedor' })).not.toBeInTheDocument()
  })

  it('el detalle ofrece recibir y anular solo con edición en Stock', async () => {
    const cambiar = vi.fn().mockResolvedValue({ ok: true })
    mocks.useCambiarEstadoOrdenCompra.mockReturnValue({ cambiar, enviando: false })
    abrir()
    fireEvent.click(await screen.findByRole('button', { name: 'Ver' }))
    const dialogo = await screen.findByRole('dialog')
    fireEvent.click(within(dialogo).getByRole('button', { name: 'Marcar como recibida' }))
    await waitFor(() => expect(cambiar).toHaveBeenCalledWith('orden-1', 'recibida'))
  })

  it('sin edición el detalle no ofrece cambiar el estado', async () => {
    mocks.nivelSeccion.mockReturnValue({ nivel: 'lectura' })
    abrir()
    fireEvent.click(await screen.findByRole('button', { name: 'Ver' }))
    const dialogo = await screen.findByRole('dialog')
    expect(within(dialogo).queryByRole('button', { name: 'Marcar como recibida' })).not.toBeInTheDocument()
    expect(within(dialogo).queryByRole('button', { name: 'Anular' })).not.toBeInTheDocument()
  })

  it('el detalle no arrastra el error de una orden anterior al abrir otra', async () => {
    const cambiar = vi.fn().mockResolvedValue({ ok: false, error: 'falló' })
    mocks.useCambiarEstadoOrdenCompra.mockReturnValue({ cambiar, enviando: false })
    abrir()
    fireEvent.click(await screen.findByRole('button', { name: 'Ver' }))
    let dialogo = await screen.findByRole('dialog')
    fireEvent.click(within(dialogo).getByRole('button', { name: 'Marcar como recibida' }))
    expect(await within(dialogo).findByRole('alert')).toBeInTheDocument()

    fireEvent.click(within(dialogo).getByRole('button', { name: 'Cerrar' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    fireEvent.click(screen.getByRole('button', { name: 'Ver' }))
    dialogo = await screen.findByRole('dialog')
    expect(within(dialogo).queryByRole('alert')).not.toBeInTheDocument()
  })
  it('el detalle de una orden recibida por un ingreso enlaza con el ingreso', async () => {
    mocks.useDetalleOrdenCompra.mockReturnValue({
      detalle: { ...DETALLE, estado: 'recibida' as const, fecha_recepcion: '2026-11-06', ingreso_id: 'ingreso-1', ingreso_fecha: '2026-11-06' },
      hayError: false, cargando: false, recargar: vi.fn(),
    })
    abrir()
    fireEvent.click(await screen.findByRole('button', { name: 'Ver' }))
    const enlace = await screen.findByRole('link', { name: 'ingreso del 06/11/2026' })
    expect(enlace).toHaveAttribute('href', '/stock/ingresos')
  })

  it('una orden que no vino de un ingreso no muestra enlace al ingreso', async () => {
    abrir()
    fireEvent.click(await screen.findByRole('button', { name: 'Ver' }))
    await screen.findByRole('dialog')
    expect(screen.queryByRole('link', { name: /^ingreso del/ })).not.toBeInTheDocument()
  })

  it('el enlace «Orden N» del historial de ingresos abre el detalle de esa orden', async () => {
    render(<MemoryRouter initialEntries={[`/stock/ordenes-compra?orden=${ORDEN_ENLAZADA}`]}><OrdenesCompra /></MemoryRouter>)
    await waitFor(() => expect(mocks.useDetalleOrdenCompra).toHaveBeenCalledWith(ORDEN_ENLAZADA))
    expect(await screen.findByRole('dialog')).toBeInTheDocument()
  })

  it('ignora un «orden» de la dirección que no es un identificador', async () => {
    render(<MemoryRouter initialEntries={['/stock/ordenes-compra?orden=no-es-un-uuid']}><OrdenesCompra /></MemoryRouter>)
    await screen.findByText('Proveedor Uno')
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(mocks.useDetalleOrdenCompra).not.toHaveBeenCalledWith('no-es-un-uuid')
  })
})
