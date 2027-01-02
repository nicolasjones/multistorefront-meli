import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router'
import { beforeEach, describe, expect, it, vi } from 'vitest'

// Empresa activa en Órdenes de compra (Principio VIII): al cambiar la empresa se cierran los diálogos con aviso,
// se recarga el listado desde la primera tanda y nada se guarda con la empresa anterior.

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
const OTRA_EMPRESA = '99999999-9999-9999-9999-999999999999'
const PROVEEDOR = '22222222-2222-2222-2222-222222222222'
const PRODUCTO = '33333333-3333-3333-3333-333333333333'

const fila = (indice: number) => ({
  orden_id: `orden-${indice}`,
  numero: 100 - indice,
  fecha: '2026-11-05',
  estado: 'emitida' as const,
  proveedor: 'Proveedor Uno' as string | null,
  empresa: 'Tienda Uno',
  pedido_por_nombre: 'Emilse Gómez' as string | null,
  unidades: 12,
  fecha_recepcion: null,
  motivo_anulacion: null,
  total: 30,
})
const TANDA = Array.from({ length: 25 }, (_, i) => fila(i))

const EMPRESAS = [
  { id: EMPRESA, nombre: 'Tienda Uno', esActiva: true },
  { id: OTRA_EMPRESA, nombre: 'Tienda Dos', esActiva: false },
]

const abrir = () => render(<MemoryRouter><OrdenesCompra /></MemoryRouter>)
const conEmpresa = (id: string | null) => mocks.empresaActiva.mockReturnValue({
  empresas: EMPRESAS, valor: id, cambiar: vi.fn(), cargando: false, hayError: false,
})

function mockAnchoPantalla() {
  window.matchMedia = vi.fn().mockImplementation((query: string) => ({
    matches: false, media: query, onchange: null, addListener: () => {}, removeListener: () => {},
    addEventListener: () => {}, removeEventListener: () => {}, dispatchEvent: () => false,
  })) as unknown as typeof window.matchMedia
}

describe('Órdenes de compra · empresa activa (Principio VIII)', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mockAnchoPantalla()
    vi.spyOn(console, 'error').mockImplementation(() => undefined)
    conEmpresa(EMPRESA)
    mocks.nivelSeccion.mockReturnValue({ nivel: 'edicion' })
    mocks.useEmpresasAccesibles.mockReturnValue({ empresas: EMPRESAS, empresaActivaId: EMPRESA, isLoading: false, isError: false })
    mocks.useProveedoresBasico.mockReturnValue({
      proveedores: [{ id: PROVEEDOR, razon_social: 'Proveedor Uno', activo: true }], cargando: false, hayError: false,
    })
    mocks.useOrdenesCompra.mockReturnValue({ filas: TANDA, total: 30, hayError: false, cargando: false, recargar: vi.fn() })
    mocks.useDetalleOrdenCompra.mockReturnValue({
      detalle: {
        id: 'orden-0', numero: 100, fecha: '2026-11-05', estado: 'emitida', observaciones: null, fecha_recepcion: null,
        motivo_anulacion: null, empresa: 'Tienda Uno', proveedor_id: PROVEEDOR, proveedor: 'Proveedor Uno',
        pedido_por: null, pedido_por_nombre: null,
        lineas: [{ producto_id: PRODUCTO, producto_nombre: 'Producto Uno', producto_sku: 'P-1', cantidad: 12 }],
      },
      hayError: false, cargando: false, recargar: vi.fn(),
    })
    mocks.useCrearOrdenCompra.mockReturnValue({ crear: vi.fn().mockResolvedValue({ ok: true, id: 'orden-nueva' }), enviando: false })
    mocks.useCambiarEstadoOrdenCompra.mockReturnValue({ cambiar: vi.fn().mockResolvedValue({ ok: true }), enviando: false })
    mocks.useProductosEnReposicion.mockReturnValue({ obtener: vi.fn().mockResolvedValue({ ok: true, productos: [] }), cargando: false })
    mocks.useBuscarProductosOrden.mockReturnValue({ buscar: vi.fn().mockResolvedValue({ ok: true, productos: [] }) })
    mocks.usePersonasOrdenCompra.mockReturnValue({ personas: [], cargando: false, hayError: false })
    mocks.useDefinirProveedorOrden.mockReturnValue({ definir: vi.fn().mockResolvedValue({ ok: true }), enviando: false })
  })

  it('al cambiar la empresa se recarga el listado desde la primera tanda', async () => {
    const vista = abrir()
    await screen.findByRole('table', { name: 'Órdenes de compra a proveedores' })
    expect(mocks.useOrdenesCompra).toHaveBeenLastCalledWith(expect.objectContaining({ empresaId: EMPRESA, pagina: 1 }))

    fireEvent.click(screen.getByRole('button', { name: 'Cargar más' }))
    await waitFor(() => expect(mocks.useOrdenesCompra).toHaveBeenCalledWith(expect.objectContaining({ empresaId: EMPRESA, pagina: 2 })))

    conEmpresa(OTRA_EMPRESA)
    vista.rerender(<MemoryRouter><OrdenesCompra /></MemoryRouter>)

    await waitFor(() => expect(mocks.useOrdenesCompra).toHaveBeenLastCalledWith(expect.objectContaining({ empresaId: OTRA_EMPRESA, pagina: 1 })))
  })

  it('con «Todas mis empresas» el listado no se acota a una empresa', async () => {
    conEmpresa(null)
    abrir()
    await screen.findByRole('table', { name: 'Órdenes de compra a proveedores' })
    expect(mocks.useOrdenesCompra).toHaveBeenLastCalledWith(expect.objectContaining({ empresaId: null }))
  })

  it('al cambiar la empresa se cierra el alta abierta con un aviso y no se guarda nada', async () => {
    const crear = vi.fn()
    mocks.useCrearOrdenCompra.mockReturnValue({ crear, enviando: false })
    const vista = abrir()
    fireEvent.click(await screen.findByRole('button', { name: 'Nueva orden de compra' }))
    await screen.findByRole('dialog')

    conEmpresa(OTRA_EMPRESA)
    mocks.useEmpresasAccesibles.mockReturnValue({ empresas: EMPRESAS, empresaActivaId: OTRA_EMPRESA, isLoading: false, isError: false })
    vista.rerender(<MemoryRouter><OrdenesCompra /></MemoryRouter>)

    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    expect(await screen.findByText('Cambiaste de empresa: se cerró el alta de la orden.')).toBeInTheDocument()
    expect(crear).not.toHaveBeenCalled()
  })

  it('al cambiar la empresa se cierra el detalle abierto con un aviso', async () => {
    const vista = abrir()
    fireEvent.click((await screen.findAllByRole('button', { name: 'Ver' }))[0])
    await screen.findByRole('dialog')

    conEmpresa(OTRA_EMPRESA)
    vista.rerender(<MemoryRouter><OrdenesCompra /></MemoryRouter>)

    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    expect(await screen.findByText('Cambiaste de empresa: se cerró el detalle de la orden.')).toBeInTheDocument()
  })

  it('al cambiar la empresa se cierra la anulación en curso', async () => {
    const vista = abrir()
    fireEvent.click((await screen.findAllByRole('button', { name: 'Ver' }))[0])
    const detalle = await screen.findByRole('dialog')
    fireEvent.click(within(detalle).getByRole('button', { name: 'Anular' }))
    expect(await screen.findByText('Anular orden de compra')).toBeInTheDocument()

    conEmpresa(OTRA_EMPRESA)
    vista.rerender(<MemoryRouter><OrdenesCompra /></MemoryRouter>)

    await waitFor(() => expect(screen.queryByText('Anular orden de compra')).not.toBeInTheDocument())
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(await screen.findByText('Cambiaste de empresa: se cerró la anulación de la orden.')).toBeInTheDocument()
  })

  it('si las empresas del alta cargan tarde no se interpreta como un cambio de empresa', async () => {
    mocks.useEmpresasAccesibles.mockReturnValue({ empresas: [], empresaActivaId: null, isLoading: true, isError: false })
    const vista = abrir()
    fireEvent.click(await screen.findByRole('button', { name: 'Nueva orden de compra' }))
    await screen.findByRole('dialog')

    mocks.useEmpresasAccesibles.mockReturnValue({ empresas: EMPRESAS, empresaActivaId: EMPRESA, isLoading: false, isError: false })
    vista.rerender(<MemoryRouter><OrdenesCompra /></MemoryRouter>)

    await waitFor(() => expect(screen.getByRole('dialog')).toBeInTheDocument())
    expect(screen.queryByText(/Cambiaste de empresa/)).not.toBeInTheDocument()
  })
})
