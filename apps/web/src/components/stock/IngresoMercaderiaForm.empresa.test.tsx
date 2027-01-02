import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({
  useEmpresasAccesibles: vi.fn(),
  useNivelSeccion: vi.fn(),
  useRegistrarIngreso: vi.fn(),
  useOpcionesCompra: vi.fn(),
  listarOrdenes: vi.fn(),
  lineasOrden: vi.fn(),
}))

vi.mock('../../lib/supabase', () => ({
  supabaseClient: {
    schema: () => ({
      from: () => {
        const cadena = { select: () => cadena, eq: () => cadena, order: () => cadena, or: () => cadena, limit: () => cadena, returns: () => Promise.resolve({ data: [], error: null }) }
        return cadena
      },
    }),
  },
}))
vi.mock('../../lib/depositos', () => ({
  listarDepositosActivos: () => Promise.resolve([{ id: 'dep-1', nombre: 'Depósito principal', por_defecto: true }]),
  listarStockEnTodosLosDepositos: () => Promise.resolve([]),
}))
vi.mock('../../lib/ordenesIngreso', async (original) => ({
  ...(await original<typeof import('../../lib/ordenesIngreso')>()),
  listarOrdenesParaIngreso: mocks.listarOrdenes,
  lineasOrdenParaIngreso: mocks.lineasOrden,
}))
vi.mock('../../hooks/useEmpresasAccesibles', () => ({ useEmpresasAccesibles: mocks.useEmpresasAccesibles }))
vi.mock('../../hooks/useNivelSeccion', () => ({ useNivelSeccion: mocks.useNivelSeccion }))
vi.mock('../../hooks/useRegistrarIngreso', () => ({ useRegistrarIngreso: mocks.useRegistrarIngreso }))
vi.mock('../../hooks/useOpcionesCompra', () => ({ useOpcionesCompra: mocks.useOpcionesCompra }))

import { IngresoMercaderiaForm } from './IngresoMercaderiaForm'

const ORDEN_UNO = '44444444-4444-4444-4444-444444444401'
const ORDEN_DOS = '44444444-4444-4444-4444-444444444402'
const PRODUCTO = '33333333-3333-3333-3333-333333333331'
const PROVEEDOR = '55555555-5555-5555-5555-555555555555'
const ordenDe = (id: string, numero: number, empresaId: string) => ({
  orden_id: id, numero, fecha: '2026-10-01', empresa_id: empresaId, empresa: empresaId === UNO ? 'Tienda Uno' : 'Tienda Dos',
  proveedor_id: PROVEEDOR, proveedor: 'Proveedor Uno', pedido_por_nombre: 'Emilse', lineas: 1,
})

const UNO = '11111111-1111-1111-1111-111111111111'
const DOS = '22222222-2222-2222-2222-222222222222'
const EMPRESAS = [
  { id: UNO, nombre: 'Tienda Uno', esActiva: true, rolId: 'administrador' },
  { id: DOS, nombre: 'Tienda Dos', esActiva: false, rolId: 'administrador' },
]
const OPCIONES = [
  { id: UNO, tipo: 'empresa', nombre: 'Tienda Uno' },
  { id: DOS, tipo: 'empresa', nombre: 'Tienda Dos' },
  { id: '66666666-6666-6666-6666-666666666666', tipo: 'mercado_libre', nombre: 'Mercado Libre' },
]

const selector = () => screen.findByRole('button', { name: /^Compra a nombre de:/ })
const elegir = async (nombre: string) => {
  fireEvent.click(await selector())
  fireEvent.click(await screen.findByRole('option', { name: nombre }))
}

const accesibles = (empresaActivaId: string | null) => ({
  empresas: EMPRESAS, empresaActivaId, isLoading: false, isError: false, refetch: vi.fn(),
})

describe('IngresoMercaderiaForm · empresa activa', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.spyOn(console, 'error').mockImplementation(() => undefined)
    mocks.useEmpresasAccesibles.mockReturnValue(accesibles(UNO))
    mocks.useNivelSeccion.mockReturnValue({ nivel: 'edicion', isLoading: false })
    mocks.useRegistrarIngreso.mockReturnValue({ registrar: vi.fn(), enviando: false })
    mocks.useOpcionesCompra.mockReturnValue({ opciones: OPCIONES, cargando: false, hayError: false, truncado: false, buscar: vi.fn(), crear: vi.fn(), recargar: vi.fn() })
    mocks.listarOrdenes.mockImplementation((empresaId: string | null) => Promise.resolve(
      [ordenDe(ORDEN_UNO, 14, UNO), ordenDe(ORDEN_DOS, 20, DOS)].filter((orden) => empresaId === null || orden.empresa_id === empresaId),
    ))
    mocks.lineasOrden.mockResolvedValue({
      orden_id: ORDEN_UNO, numero: 14, fecha: '2026-10-01', proveedor_id: PROVEEDOR, proveedor: 'Proveedor Uno',
      lineas: [{ producto_id: PRODUCTO, sku: 'SKU-1', nombre: 'Producto Uno', cantidad: 4 }], omitidos: [],
    })
  })

  const selectorOrden = () => screen.findByRole('combobox', { name: 'Traer de una orden de compra' })

  it('sigue a la empresa activa mientras la persona no elija otra cosa, y queda vacío con «Todas mis empresas»', async () => {
    const { rerender } = render(<IngresoMercaderiaForm onRegistrado={vi.fn()} />)
    expect(await selector()).toHaveTextContent('Tienda Uno')

    mocks.useEmpresasAccesibles.mockReturnValue({ ...accesibles(DOS) })
    rerender(<IngresoMercaderiaForm onRegistrado={vi.fn()} />)
    await waitFor(() => expect(screen.getByRole('button', { name: /^Compra a nombre de:/, hidden: true })).toHaveTextContent('Tienda Dos'))

    mocks.useEmpresasAccesibles.mockReturnValue({ ...accesibles(null) })
    rerender(<IngresoMercaderiaForm onRegistrado={vi.fn()} />)
    await waitFor(() => expect(screen.getByRole('button', { name: /^Compra a nombre de:/ })).toHaveTextContent('Elegí una opción'))
  })

  it('lo elegido a mano no se pisa al cambiar la empresa activa', async () => {
    const { rerender } = render(<IngresoMercaderiaForm onRegistrado={vi.fn()} />)
    await elegir('Mercado Libre')
    expect(screen.getByRole('button', { name: /^Compra a nombre de:/, hidden: true })).toHaveTextContent('Mercado Libre')

    mocks.useEmpresasAccesibles.mockReturnValue({ ...accesibles(DOS) })
    rerender(<IngresoMercaderiaForm onRegistrado={vi.fn()} />)
    await act(async () => { await new Promise((resolver) => setTimeout(resolver, 0)) })
    expect(screen.getByRole('button', { name: /^Compra a nombre de:/, hidden: true })).toHaveTextContent('Mercado Libre')
  })

  it('una empresa elegida a mano que deja de ser accesible vuelve a seguir a la empresa activa', async () => {
    const { rerender } = render(<IngresoMercaderiaForm onRegistrado={vi.fn()} />)
    await elegir('Tienda Dos')
    expect(screen.getByRole('button', { name: /^Compra a nombre de:/, hidden: true })).toHaveTextContent('Tienda Dos')

    mocks.useEmpresasAccesibles.mockReturnValue({ ...accesibles(UNO), empresas: [EMPRESAS[0]] })
    rerender(<IngresoMercaderiaForm onRegistrado={vi.fn()} />)
    await waitFor(() => expect(screen.getByRole('button', { name: /^Compra a nombre de:/, hidden: true })).toHaveTextContent('Tienda Uno'))
  })
  it('las órdenes del selector son las de la empresa activa y se vuelven a pedir al cambiarla', async () => {
    const { rerender } = render(<IngresoMercaderiaForm onRegistrado={vi.fn()} />)
    fireEvent.mouseDown(await selectorOrden())
    expect(await screen.findByRole('option', { name: 'Orden 14 · pedida por Emilse' })).toBeInTheDocument()
    expect(screen.queryByRole('option', { name: 'Orden 20 · pedida por Emilse' })).not.toBeInTheDocument()
    fireEvent.keyDown(screen.getByRole('listbox'), { key: 'Escape' })

    mocks.useEmpresasAccesibles.mockReturnValue({ ...accesibles(DOS) })
    rerender(<IngresoMercaderiaForm onRegistrado={vi.fn()} />)
    await waitFor(() => expect(mocks.listarOrdenes).toHaveBeenLastCalledWith(DOS))
    fireEvent.mouseDown(await selectorOrden())
    expect(await screen.findByRole('option', { name: 'Orden 20 · pedida por Emilse' })).toBeInTheDocument()
    expect(screen.queryByRole('option', { name: 'Orden 14 · pedida por Emilse' })).not.toBeInTheDocument()
  })

  it('con «Todas mis empresas» se ofrecen las órdenes de todas las empresas accesibles', async () => {
    mocks.useEmpresasAccesibles.mockReturnValue({ ...accesibles(null) })
    render(<IngresoMercaderiaForm onRegistrado={vi.fn()} />)
    fireEvent.mouseDown(await selectorOrden())
    expect(await screen.findByRole('option', { name: 'Orden 14 · pedida por Emilse' })).toBeInTheDocument()
    expect(screen.getByRole('option', { name: 'Orden 20 · pedida por Emilse' })).toBeInTheDocument()
    expect(mocks.listarOrdenes).toHaveBeenCalledWith(null)
  })

  it('cambiar de empresa descarta la orden cargada, sus productos y su proveedor con un aviso, y no la manda al registrar', async () => {
    const registrar = vi.fn().mockResolvedValue({ ok: true, data: { id: 'i-1' } })
    mocks.useRegistrarIngreso.mockReturnValue({ registrar, enviando: false })
    const { rerender } = render(<IngresoMercaderiaForm onRegistrado={vi.fn()} />)
    fireEvent.mouseDown(await selectorOrden())
    fireEvent.click(await screen.findByRole('option', { name: 'Orden 14 · pedida por Emilse' }))
    expect(await screen.findByText(/Cargamos los productos de la orden 14/)).toBeInTheDocument()
    expect(screen.getByLabelText('Producto 1')).toHaveValue('Producto Uno · SKU-1')
    expect(screen.getByLabelText('Proveedor')).toHaveValue('Proveedor Uno')

    mocks.useEmpresasAccesibles.mockReturnValue({ ...accesibles(DOS) })
    rerender(<IngresoMercaderiaForm onRegistrado={vi.fn()} />)

    expect(await screen.findByText('Cambiaste de empresa: descartamos la orden 14 y sus productos. Volvé a traerla si corresponde.')).toBeInTheDocument()
    expect(screen.queryByText(/Cargamos los productos/)).not.toBeInTheDocument()
    expect(screen.getByLabelText('Producto 1')).toHaveValue('')
    expect(screen.getByLabelText('Proveedor')).toHaveValue('')
    expect(screen.getByRole('combobox', { name: 'Traer de una orden de compra' })).toHaveTextContent('Traer de una orden…')

    // Lo que se registre ahora ya no lleva la orden de la empresa anterior.
    await waitFor(() => expect(screen.getByRole('button', { name: 'Registrar ingreso' })).not.toBeDisabled())
    fireEvent.click(screen.getByRole('button', { name: 'Registrar ingreso' }))
    expect(registrar).not.toHaveBeenCalled()
  })

  it('cambiar de empresa con la orden descartada también limpia los errores del intento y del envío anteriores', async () => {
    const registrar = vi.fn().mockResolvedValue({ ok: false, error: { code: '22023', message: 'La orden 14 ya no está pendiente de recibir: otra persona la recibió o la anuló' } })
    mocks.useRegistrarIngreso.mockReturnValue({ registrar, enviando: false })
    const { rerender } = render(<IngresoMercaderiaForm onRegistrado={vi.fn()} />)
    fireEvent.mouseDown(await selectorOrden())
    fireEvent.click(await screen.findByRole('option', { name: 'Orden 14 · pedida por Emilse' }))
    await screen.findByText(/Cargamos los productos de la orden 14/)
    await waitFor(() => expect(screen.getByRole('button', { name: 'Registrar ingreso' })).not.toBeDisabled())
    fireEvent.click(screen.getByRole('button', { name: 'Registrar ingreso' }))
    expect(await screen.findByText(/No se registró nada/)).toBeInTheDocument()

    mocks.useEmpresasAccesibles.mockReturnValue({ ...accesibles(DOS) })
    rerender(<IngresoMercaderiaForm onRegistrado={vi.fn()} />)

    expect(await screen.findByText(/Cambiaste de empresa: descartamos la orden 14/)).toBeInTheDocument()
    // El error del envío anterior no queda pegado a un formulario que ya es otro.
    expect(screen.queryByText(/No se registró nada/)).not.toBeInTheDocument()
    // Y el formulario vacío no arranca marcando campos obligatorios como si la persona ya hubiera intentado registrar.
    expect(screen.queryByText('Elegí el proveedor.')).not.toBeInTheDocument()
  })

  it('una orden que llega cuando la empresa ya cambió no se carga', async () => {
    let resolver: (valor: unknown) => void = () => undefined
    mocks.lineasOrden.mockReturnValue(new Promise((resolve) => { resolver = resolve }))
    const { rerender } = render(<IngresoMercaderiaForm onRegistrado={vi.fn()} />)
    fireEvent.mouseDown(await selectorOrden())
    fireEvent.click(await screen.findByRole('option', { name: 'Orden 14 · pedida por Emilse' }))

    mocks.useEmpresasAccesibles.mockReturnValue({ ...accesibles(DOS) })
    rerender(<IngresoMercaderiaForm onRegistrado={vi.fn()} />)
    await act(async () => {
      resolver({
        orden_id: ORDEN_UNO, numero: 14, fecha: '2026-10-01', proveedor_id: PROVEEDOR, proveedor: 'Proveedor Uno',
        lineas: [{ producto_id: PRODUCTO, sku: 'SKU-1', nombre: 'Producto Uno', cantidad: 4 }], omitidos: [],
      })
      await new Promise((resolver2) => setTimeout(resolver2, 0))
    })
    expect(screen.queryByText(/Cargamos los productos/)).not.toBeInTheDocument()
    expect(screen.getByLabelText('Producto 1')).toHaveValue('')
  })
})
