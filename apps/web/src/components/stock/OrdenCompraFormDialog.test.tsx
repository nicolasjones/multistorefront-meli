import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({
  useCrearOrdenCompra: vi.fn(),
  useProductosEnReposicion: vi.fn(),
  useBuscarProductosOrden: vi.fn(),
  usePersonasOrdenCompra: vi.fn(),
  useEmpresasAccesibles: vi.fn(),
  useProveedoresBasico: vi.fn(),
}))

vi.mock('../../hooks/useOrdenesCompra', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../hooks/useOrdenesCompra')>()),
  useCrearOrdenCompra: mocks.useCrearOrdenCompra,
  useProductosEnReposicion: mocks.useProductosEnReposicion,
  useBuscarProductosOrden: mocks.useBuscarProductosOrden,
  usePersonasOrdenCompra: mocks.usePersonasOrdenCompra,
}))
vi.mock('../../hooks/useEmpresasAccesibles', () => ({ useEmpresasAccesibles: mocks.useEmpresasAccesibles }))
vi.mock('../../hooks/useProveedoresBasico', () => ({ useProveedoresBasico: mocks.useProveedoresBasico }))

import { OrdenCompraFormDialog } from './OrdenCompraFormDialog'

const EMPRESA = '11111111-1111-1111-1111-111111111111'
const OTRA_EMPRESA = '99999999-9999-9999-9999-999999999999'
const PROVEEDOR = '22222222-2222-2222-2222-222222222222'
const YO = '44444444-4444-4444-4444-444444444444'
const EMILSE = '55555555-5555-5555-5555-555555555555'
const P_JOYSTICK = '33333333-3333-3333-3333-333333333331'
const P_VIDRIO = '33333333-3333-3333-3333-333333333332'
const P_TRANSFORMADOR = '33333333-3333-3333-3333-333333333333'

const EMPRESAS = [
  { id: EMPRESA, nombre: 'San Javucho', esActiva: true },
  { id: OTRA_EMPRESA, nombre: 'Mundo JC', esActiva: false },
]
const PROVEEDORES = [
  { id: PROVEEDOR, razon_social: 'Importadora Demo SA', activo: true },
  { id: '66666666-6666-6666-6666-666666666666', razon_social: 'Proveedor Inactivo', activo: false },
]
const PERSONAS = [
  { user_id: EMILSE, nombre: 'Emilse Gómez', rol: 'Operador', es_actual: false },
  { user_id: YO, nombre: 'Javier Pérez', rol: 'Administrador', es_actual: true },
]

const JOYSTICK = { producto_id: P_JOYSTICK, nombre: 'Joystick Switch Pro Controller', sku: '5134a', disponible: 12 }
const VIDRIO = { producto_id: P_VIDRIO, nombre: 'Vidrio templado Nintendo Switch OLED', sku: '9266a', disponible: 41 }

function preparar({ empresaActivaId = EMPRESA as string | null } = {}) {
  const crear = vi.fn().mockResolvedValue({ ok: true, id: 'orden-nueva' })
  const buscar = vi.fn().mockResolvedValue({ ok: true, productos: [JOYSTICK] })
  const obtener = vi.fn().mockResolvedValue({ ok: true, productos: [] })
  mocks.useCrearOrdenCompra.mockReturnValue({ crear, enviando: false })
  mocks.useBuscarProductosOrden.mockReturnValue({ buscar })
  mocks.useProductosEnReposicion.mockReturnValue({ obtener, cargando: false })
  mocks.usePersonasOrdenCompra.mockReturnValue({ personas: PERSONAS, cargando: false, hayError: false })
  mocks.useEmpresasAccesibles.mockReturnValue({ empresas: EMPRESAS, empresaActivaId, isLoading: false, isError: false })
  mocks.useProveedoresBasico.mockReturnValue({ proveedores: PROVEEDORES, cargando: false, hayError: false })
  return { crear, buscar, obtener }
}

const abrir = (onCreada = vi.fn(), onCambioEmpresa = vi.fn()) => {
  const vista = render(<OrdenCompraFormDialog abierto onCerrar={vi.fn()} onCreada={onCreada} onCambioEmpresa={onCambioEmpresa} />)
  return { ...vista, onCreada, onCambioEmpresa }
}

const buscador = () => screen.getByRole('textbox', { name: 'Agregar producto' })
// Escribe en el buscador y pulsa Enter (agrega el primer producto hallado).
const escribirYEnter = (valor: string) => {
  fireEvent.change(buscador(), { target: { value: valor } })
  fireEvent.keyDown(buscador(), { key: 'Enter' })
}

describe('OrdenCompraFormDialog · orden rápida (F-PRV-10)', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.spyOn(console, 'error').mockImplementation(() => undefined)
  })

  it('tiene los campos y botones de la maqueta, con el proveedor opcional', async () => {
    preparar()
    abrir()
    const dialogo = await screen.findByRole('dialog', { name: 'Nueva orden de compra' })
    expect(within(dialogo).getByRole('combobox', { name: 'Empresa de la compra' })).toBeInTheDocument()
    expect(within(dialogo).getByRole('combobox', { name: 'Proveedor (opcional)' })).toHaveTextContent('Sin definir')
    expect(within(dialogo).getByLabelText('Fecha de la orden')).toBeInTheDocument()
    expect(within(dialogo).getByRole('combobox', { name: 'Pedido por' })).toBeInTheDocument()
    expect(within(dialogo).getByPlaceholderText('Escribí el SKU o el nombre, y Enter')).toBeInTheDocument()
    expect(within(dialogo).getByRole('button', { name: 'Sumar los que están por faltar' })).toBeInTheDocument()
    expect(within(dialogo).getByLabelText('Observaciones (opcional)')).toBeInTheDocument()
    expect(within(dialogo).getByRole('button', { name: 'Cancelar' })).toBeInTheDocument()
    expect(within(dialogo).getByRole('button', { name: 'Crear orden' })).toBeInTheDocument()
    expect(within(dialogo).getByText('0 unidades a pedir')).toBeInTheDocument()
  })

  it('«Pedido por» arranca en quien crea la orden y muestra nombre y rol', async () => {
    preparar()
    abrir()
    const dialogo = await screen.findByRole('dialog')
    await waitFor(() => expect(within(dialogo).getByRole('combobox', { name: 'Pedido por' })).toHaveTextContent('Javier Pérez · Administrador'))
    fireEvent.mouseDown(within(dialogo).getByRole('combobox', { name: 'Pedido por' }))
    expect(await screen.findByRole('option', { name: 'Emilse Gómez · Operador' })).toBeInTheDocument()
  })

  it('crea la orden sin proveedor: busca por SKU, Enter agrega el primero y no envía el formulario', async () => {
    const { crear, buscar } = preparar()
    const { onCreada } = abrir()
    await screen.findByRole('dialog')

    escribirYEnter('5134a')
    expect(await screen.findByText('5134a · disponible 12')).toBeInTheDocument()
    expect(buscar).toHaveBeenCalledWith('5134a')
    // Enter agrega el producto: todavía no se creó nada.
    expect(crear).not.toHaveBeenCalled()
    expect(screen.getByText('5134a · disponible 12')).toBeInTheDocument()
    expect(screen.getByText('1 unidades a pedir')).toBeInTheDocument()

    fireEvent.change(screen.getByRole('spinbutton', { name: 'Cantidad a pedir de Joystick Switch Pro Controller' }), { target: { value: '10' } })
    fireEvent.click(screen.getByRole('button', { name: 'Crear orden' }))

    await waitFor(() => expect(crear).toHaveBeenCalled())
    expect(crear.mock.calls[0][0]).toMatchObject({
      empresa_id: EMPRESA,
      proveedor_id: '',
      pedido_por: YO,
      items: [{ producto_id: P_JOYSTICK, cantidad: 10 }],
    })
    await waitFor(() => expect(onCreada).toHaveBeenCalledWith('orden-nueva', 'Javier Pérez'))
  })

  it('agregar dos veces el mismo producto suma una unidad y no repite la línea', async () => {
    preparar()
    abrir()
    await screen.findByRole('dialog')

    escribirYEnter('5134a')
    await screen.findByText('5134a · disponible 12')
    escribirYEnter('5134a')
    await waitFor(() => expect(screen.getByRole('spinbutton', { name: 'Cantidad a pedir de Joystick Switch Pro Controller' })).toHaveValue(2))
    expect(screen.getAllByText('Joystick Switch Pro Controller')).toHaveLength(1)
  })

  it('muestra los productos hallados al escribir y permite elegir uno con el mouse', async () => {
    const { buscar } = preparar()
    buscar.mockResolvedValue({ ok: true, productos: [JOYSTICK, VIDRIO] })
    abrir()
    await screen.findByRole('dialog')

    fireEvent.change(buscador(), { target: { value: 'switch' } })
    fireEvent.click(await screen.findByRole('button', { name: /Vidrio templado Nintendo Switch OLED/ }))

    expect(await screen.findByText('9266a · disponible 41')).toBeInTheDocument()
    expect(buscador()).toHaveValue('')
  })

  it('avisa «No encontramos productos.» cuando la búsqueda no trae nada', async () => {
    const { buscar } = preparar()
    buscar.mockResolvedValue({ ok: true, productos: [] })
    abrir()
    await screen.findByRole('dialog')

    fireEvent.change(buscador(), { target: { value: 'inexistente' } })
    expect(await screen.findByText('No encontramos productos.')).toBeInTheDocument()
  })

  it('«Sumar los que están por faltar» sin proveedor pide todos y suma con la cantidad sugerida, sin duplicar', async () => {
    const { obtener } = preparar()
    obtener.mockResolvedValue({
      ok: true,
      productos: [
        { ...JOYSTICK, minimo: 10, estado: 'stock_bajo', cantidad_sugerida: 5 },
        { producto_id: P_TRANSFORMADOR, nombre: 'Transformador Nintendo Switch', sku: '2430a', disponible: 3, minimo: 8, estado: 'stock_bajo', cantidad_sugerida: 5 },
      ],
    })
    abrir()
    await screen.findByRole('dialog')
    // Ya hay un producto cargado con otra cantidad: no se duplica ni se pisa.
    escribirYEnter('5134a')
    await screen.findByText('5134a · disponible 12')

    fireEvent.click(screen.getByRole('button', { name: 'Sumar los que están por faltar' }))

    expect(await screen.findByText('Transformador Nintendo Switch')).toBeInTheDocument()
    expect(obtener).toHaveBeenCalledWith(null)
    expect(screen.getAllByText('Joystick Switch Pro Controller')).toHaveLength(1)
    expect(screen.getByRole('spinbutton', { name: 'Cantidad a pedir de Joystick Switch Pro Controller' })).toHaveValue(1)
    expect(screen.getByRole('spinbutton', { name: 'Cantidad a pedir de Transformador Nintendo Switch' })).toHaveValue(5)
    expect(screen.getByText('Sumamos 1 producto que está por faltar.')).toBeInTheDocument()
  })

  it('si la lista viene completa (tope de 200) avisa que puede haber más y no dice que ya están todos', async () => {
    const { obtener } = preparar()
    const productos = Array.from({ length: 200 }, (_, i) => ({
      producto_id: `aaaaaaaa-0000-0000-0000-${String(i).padStart(12, '0')}`, nombre: `Producto ${i}`, sku: `S${i}`,
      disponible: 0, minimo: 1, estado: 'sin_stock', cantidad_sugerida: 1,
    }))
    obtener.mockResolvedValue({ ok: true, productos })
    abrir()
    await screen.findByRole('dialog')
    fireEvent.click(screen.getByRole('button', { name: 'Sumar los que están por faltar' }))
    expect(await screen.findByText(/Sumamos 200 productos que están por faltar\. Hay más productos por faltar que los que se pueden sumar de una vez/)).toBeInTheDocument()

    // Repetir con todo ya cargado: no es «ya están todos», porque pudo quedar más afuera.
    fireEvent.click(screen.getByRole('button', { name: 'Sumar los que están por faltar' }))
    await waitFor(() => expect(screen.getByText(/^Hay más productos por faltar que los que se pueden sumar de una vez/)).toBeInTheDocument())
    expect(screen.queryByText('Los productos que están por faltar ya están en la orden.')).not.toBeInTheDocument()
  })

  it('«Pedido por» ofrece «Quien crea la orden» y envía null si la lista de personas falló', async () => {
    const { crear } = preparar()
    mocks.usePersonasOrdenCompra.mockReturnValue({ personas: [], cargando: false, hayError: true })
    abrir()
    const dialogo = await screen.findByRole('dialog')
    expect(within(dialogo).getByText(/la orden queda pedida por quien la crea/)).toBeInTheDocument()
    expect(within(dialogo).getByRole('combobox', { name: 'Pedido por' })).toBeInTheDocument()
    escribirYEnter('5134a')
    await screen.findByText('5134a · disponible 12')
    fireEvent.click(within(dialogo).getByRole('button', { name: 'Crear orden' }))
    await waitFor(() => expect(crear).toHaveBeenCalledWith(expect.objectContaining({ pedido_por: '' })))
  })

  it('con un proveedor elegido «Sumar los que están por faltar» pide los de ese proveedor', async () => {
    const { obtener } = preparar()
    abrir()
    await screen.findByRole('dialog')
    fireEvent.mouseDown(screen.getByRole('combobox', { name: 'Proveedor (opcional)' }))
    fireEvent.click(await screen.findByRole('option', { name: 'Importadora Demo SA' }))

    fireEvent.click(screen.getByRole('button', { name: 'Sumar los que están por faltar' }))

    await waitFor(() => expect(obtener).toHaveBeenCalledWith(PROVEEDOR))
    expect(await screen.findByText('No hay productos por faltar.')).toBeInTheDocument()
  })

  it('no ofrece proveedores inactivos', async () => {
    preparar()
    abrir()
    await screen.findByRole('dialog')
    fireEvent.mouseDown(screen.getByRole('combobox', { name: 'Proveedor (opcional)' }))
    expect(await screen.findByRole('option', { name: 'Quien crea la orden' })).toBeInTheDocument()
    expect(screen.queryByRole('option', { name: 'Proveedor Inactivo' })).not.toBeInTheDocument()
  })

  it('con «Todas mis empresas» no preselecciona empresa y exige elegirla', async () => {
    const { crear } = preparar({ empresaActivaId: null })
    abrir()
    await screen.findByRole('dialog')
    expect(screen.getByRole('combobox', { name: 'Empresa de la compra' })).not.toHaveTextContent('San Javucho')

    escribirYEnter('5134a')
    await screen.findByText('5134a · disponible 12')
    fireEvent.click(screen.getByRole('button', { name: 'Crear orden' }))

    expect(await screen.findByText('Elegí la empresa de la compra.')).toBeInTheDocument()
    expect(crear).not.toHaveBeenCalled()
  })

  it('no deja crear una orden sin productos', async () => {
    const { crear } = preparar()
    abrir()
    await screen.findByRole('dialog')
    fireEvent.click(screen.getByRole('button', { name: 'Crear orden' }))
    expect(await screen.findByText('Agregá al menos un producto a la orden.')).toBeInTheDocument()
    expect(crear).not.toHaveBeenCalled()
  })

  it('muestra el error de la base en castellano y deja el formulario como estaba', async () => {
    const { crear } = preparar()
    crear.mockResolvedValue({ ok: false, error: { code: '22023', message: 'Elegí una persona de la organización con acceso a Stock y a la empresa de la compra' } })
    abrir()
    await screen.findByRole('dialog')
    escribirYEnter('5134a')
    await screen.findByText('5134a · disponible 12')

    fireEvent.click(screen.getByRole('button', { name: 'Crear orden' }))

    expect(await screen.findByText('Elegí una persona de la organización con acceso a Stock y a la empresa de la compra.')).toBeInTheDocument()
    expect(screen.getByText('Joystick Switch Pro Controller')).toBeInTheDocument()
  })

  it('quitar un producto lo saca de la orden y de las unidades', async () => {
    preparar()
    abrir()
    await screen.findByRole('dialog')
    escribirYEnter('5134a')
    await screen.findByText('5134a · disponible 12')

    fireEvent.click(screen.getByRole('button', { name: 'Quitar Joystick Switch Pro Controller' }))

    expect(screen.queryByText('Joystick Switch Pro Controller')).not.toBeInTheDocument()
    expect(screen.getByText('0 unidades a pedir')).toBeInTheDocument()
  })

  it('avisa que cambió la empresa activa con el diálogo abierto (Principio VIII)', async () => {
    preparar()
    const { rerender, onCambioEmpresa } = abrir()
    await screen.findByRole('dialog')
    expect(onCambioEmpresa).not.toHaveBeenCalled()

    mocks.useEmpresasAccesibles.mockReturnValue({ empresas: EMPRESAS, empresaActivaId: OTRA_EMPRESA, isLoading: false, isError: false })
    rerender(<OrdenCompraFormDialog abierto onCerrar={vi.fn()} onCreada={vi.fn()} onCambioEmpresa={onCambioEmpresa} />)

    await waitFor(() => expect(onCambioEmpresa).toHaveBeenCalledTimes(1))
  })
})
