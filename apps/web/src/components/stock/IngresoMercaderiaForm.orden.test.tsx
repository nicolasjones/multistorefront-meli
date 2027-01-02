import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({
  useEmpresasAccesibles: vi.fn(),
  useNivelSeccion: vi.fn(),
  useRegistrarIngreso: vi.fn(),
  useOpcionesCompra: vi.fn(),
  listarOrdenes: vi.fn(),
  lineasOrden: vi.fn(),
  personaAvisada: vi.fn(),
  proveedores: vi.fn(),
  productos: vi.fn(),
}))

vi.mock('../../lib/depositos', () => ({
  listarDepositosActivos: () => Promise.resolve([{ id: 'dep-1', nombre: 'Depósito principal', por_defecto: true }]),
  listarStockEnTodosLosDepositos: () => Promise.resolve([]),
}))
vi.mock('../../lib/supabase', () => ({
  supabaseClient: {
    schema: () => ({
      from: (tabla: string) => {
        const cadena = {
          select: () => cadena, eq: () => cadena, order: () => cadena, or: () => cadena, limit: () => cadena,
          returns: tabla === 'proveedores' ? mocks.proveedores : mocks.productos,
        }
        return cadena
      },
    }),
    rpc: (nombre: string, argumentos: Record<string, unknown>) => {
      if (nombre === 'listar_ordenes_para_ingreso') return mocks.listarOrdenes(argumentos)
      if (nombre === 'persona_avisada_orden_compra') return mocks.personaAvisada(argumentos)
      return mocks.lineasOrden(argumentos)
    },
  },
}))
vi.mock('../../hooks/useEmpresasAccesibles', () => ({ useEmpresasAccesibles: mocks.useEmpresasAccesibles }))
vi.mock('../../hooks/useNivelSeccion', () => ({ useNivelSeccion: mocks.useNivelSeccion }))
vi.mock('../../hooks/useRegistrarIngreso', () => ({ useRegistrarIngreso: mocks.useRegistrarIngreso }))
vi.mock('../../hooks/useOpcionesCompra', () => ({ useOpcionesCompra: mocks.useOpcionesCompra }))

import { IngresoMercaderiaForm } from './IngresoMercaderiaForm'

const EMPRESA = '11111111-1111-1111-1111-111111111111'
const PROVEEDOR = '22222222-2222-2222-2222-222222222222'
const PRODUCTO_1 = '33333333-3333-3333-3333-333333333331'
const PRODUCTO_2 = '33333333-3333-3333-3333-333333333332'
const ORDEN_14 = '44444444-4444-4444-4444-444444444414'
const ORDEN_15 = '44444444-4444-4444-4444-444444444415'

const ORDENES = [
  { orden_id: ORDEN_14, numero: 14, fecha: '2026-10-01', empresa_id: EMPRESA, empresa: 'Tienda Uno', proveedor_id: PROVEEDOR, proveedor: 'Proveedor Uno', pedido_por_nombre: 'Emilse', lineas: 2, total: 2 },
  { orden_id: ORDEN_15, numero: 15, fecha: '2026-10-02', empresa_id: EMPRESA, empresa: 'Tienda Uno', proveedor_id: null, proveedor: null, pedido_por_nombre: null, lineas: 1, total: 2 },
]
const LINEAS_14 = {
  orden_id: ORDEN_14, numero: 14, fecha: '2026-10-01', proveedor_id: PROVEEDOR, proveedor: 'Proveedor Uno',
  lineas: [
    { producto_id: PRODUCTO_1, sku: 'SKU-1', nombre: 'Producto Uno', cantidad: 10 },
    { producto_id: PRODUCTO_2, sku: 'SKU-2', nombre: 'Producto Dos', cantidad: 5 },
  ],
  omitidos: [],
}
const LINEAS_15 = {
  orden_id: ORDEN_15, numero: 15, fecha: '2026-10-02', proveedor_id: null, proveedor: null,
  lineas: [{ producto_id: PRODUCTO_1, sku: 'SKU-1', nombre: 'Producto Uno', cantidad: 3 }],
  omitidos: [{ producto_id: PRODUCTO_2, sku: 'SKU-2', nombre: 'Producto Dos', cantidad: 1 }],
}

const selectorOrden = () => screen.findByRole('combobox', { name: 'Traer de una orden de compra' })
const traer = async (etiqueta: string) => {
  fireEvent.mouseDown(await selectorOrden())
  fireEvent.click(await screen.findByRole('option', { name: etiqueta }))
}

describe('IngresoMercaderiaForm · traer de una orden', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.spyOn(console, 'error').mockImplementation(() => undefined)
    mocks.useEmpresasAccesibles.mockReturnValue({
      empresas: [{ id: EMPRESA, nombre: 'Tienda Uno', esActiva: true, rolId: 'administrador' }],
      empresaActivaId: EMPRESA, isLoading: false, isError: false, refetch: vi.fn(),
    })
    mocks.useNivelSeccion.mockReturnValue({ nivel: 'edicion', isLoading: false })
    mocks.useRegistrarIngreso.mockReturnValue({ registrar: vi.fn(), enviando: false })
    mocks.useOpcionesCompra.mockReturnValue({
      opciones: [{ id: EMPRESA, tipo: 'empresa', nombre: 'Tienda Uno' }], cargando: false, hayError: false, truncado: false,
      buscar: vi.fn(), crear: vi.fn(), recargar: vi.fn(),
    })
    mocks.proveedores.mockResolvedValue({ data: [{ id: PROVEEDOR, razon_social: 'Proveedor Uno' }], error: null })
    mocks.productos.mockResolvedValue({ data: [], error: null })
    mocks.listarOrdenes.mockResolvedValue({ data: ORDENES, error: null })
    mocks.personaAvisada.mockResolvedValue({ data: null, error: null })
    mocks.lineasOrden.mockImplementation(({ p_orden }: { p_orden: string }) => Promise.resolve({ data: p_orden === ORDEN_14 ? LINEAS_14 : LINEAS_15, error: null }))
  })

  it('lista las órdenes emitidas («Orden 14 · pedida por Emilse») y pide solo las de la empresa activa', async () => {
    render(<IngresoMercaderiaForm onRegistrado={vi.fn()} />)
    fireEvent.mouseDown(await selectorOrden())
    expect(await screen.findByRole('option', { name: 'Orden 14 · pedida por Emilse' })).toBeInTheDocument()
    expect(screen.getByRole('option', { name: 'Orden 15' })).toBeInTheDocument()
    expect(mocks.listarOrdenes).toHaveBeenCalledWith({ p_empresa: EMPRESA })
  })

  it('carga los productos de la orden, avisa y precarga el proveedor de la orden', async () => {
    render(<IngresoMercaderiaForm onRegistrado={vi.fn()} />)
    await traer('Orden 14 · pedida por Emilse')
    expect(await screen.findByText('Cargamos los productos de la orden 14. Revisá las cantidades que llegaron.')).toBeInTheDocument()
    expect(screen.getByLabelText('Producto 1')).toHaveValue('Producto Uno · SKU-1')
    expect(screen.getByLabelText('Producto 2')).toHaveValue('Producto Dos · SKU-2')
    expect(screen.getAllByLabelText('Cantidad').map((campo) => (campo as HTMLInputElement).value)).toEqual(['10', '5'])
    expect(screen.getByLabelText('Proveedor')).toHaveValue('Proveedor Uno')
    expect(mocks.lineasOrden).toHaveBeenCalledWith({ p_orden: ORDEN_14 })
  })

  it('las cantidades se corrigen y el registro manda la orden con lo realmente recibido', async () => {
    const registrar = vi.fn().mockResolvedValue({ ok: true, data: { id: 'i-1' } })
    mocks.useRegistrarIngreso.mockReturnValue({ registrar, enviando: false })
    const alRegistrar = vi.fn()
    render(<IngresoMercaderiaForm onRegistrado={alRegistrar} />)
    await traer('Orden 14 · pedida por Emilse')
    await screen.findByText(/Cargamos los productos de la orden 14/)
    fireEvent.change(screen.getAllByLabelText('Cantidad')[0], { target: { value: '8' } })
    await waitFor(() => expect(screen.getByRole('button', { name: 'Registrar ingreso' })).not.toBeDisabled())
    fireEvent.click(screen.getByRole('button', { name: 'Registrar ingreso' }))
    await waitFor(() => expect(registrar).toHaveBeenCalled())
    const enviado = registrar.mock.calls[0][0]
    expect(enviado).toMatchObject({ ordenCompraId: ORDEN_14, proveedorId: PROVEEDOR })
    expect(enviado.lineas.map((linea: { cantidad: string }) => linea.cantidad)).toEqual(['8', '5'])
    expect(await screen.findByText('Ingreso registrado · 13 unidades en Depósito principal · Orden 14 recibida')).toBeInTheDocument()
    expect(alRegistrar).toHaveBeenCalled()
    // Tras registrar, el formulario queda sin orden y la lista de órdenes se vuelve a leer.
    expect(screen.queryByText(/Cargamos los productos/)).not.toBeInTheDocument()
    expect(mocks.listarOrdenes.mock.calls.length).toBeGreaterThan(1)
  })

  it('avisa a quién se le avisó «Llegó tu pedido» solo si el aviso se encoló', async () => {
    const registrar = vi.fn().mockResolvedValue({ ok: true, data: { id: 'i-1' } })
    mocks.useRegistrarIngreso.mockReturnValue({ registrar, enviando: false })
    mocks.personaAvisada.mockResolvedValue({ data: 'Emilse', error: null })
    render(<IngresoMercaderiaForm onRegistrado={vi.fn()} />)
    await traer('Orden 14 · pedida por Emilse')
    await screen.findByText(/Cargamos los productos de la orden 14/)
    await waitFor(() => expect(screen.getByRole('button', { name: 'Registrar ingreso' })).not.toBeDisabled())
    fireEvent.click(screen.getByRole('button', { name: 'Registrar ingreso' }))
    expect(await screen.findByText('Ingreso registrado · 15 unidades en Depósito principal · Orden 14 recibida · le avisamos a Emilse que llegó su pedido')).toBeInTheDocument()
    expect(mocks.personaAvisada).toHaveBeenCalledWith({ p_orden: ORDEN_14 })
  })

  it('si la consulta de la persona avisada falla, el ingreso igual se informa como «Orden N recibida»', async () => {
    const registrar = vi.fn().mockResolvedValue({ ok: true, data: { id: 'i-1' } })
    mocks.useRegistrarIngreso.mockReturnValue({ registrar, enviando: false })
    mocks.personaAvisada.mockRejectedValue(new Error('sin red'))
    render(<IngresoMercaderiaForm onRegistrado={vi.fn()} />)
    await traer('Orden 14 · pedida por Emilse')
    await screen.findByText(/Cargamos los productos de la orden 14/)
    await waitFor(() => expect(screen.getByRole('button', { name: 'Registrar ingreso' })).not.toBeDisabled())
    fireEvent.click(screen.getByRole('button', { name: 'Registrar ingreso' }))
    expect(await screen.findByText('Ingreso registrado · 15 unidades en Depósito principal · Orden 14 recibida')).toBeInTheDocument()
  })

  it('una orden sin proveedor deja elegir el del ingreso y avisa de los productos inactivos que no se cargaron', async () => {
    render(<IngresoMercaderiaForm onRegistrado={vi.fn()} />)
    await traer('Orden 15')
    expect(await screen.findByText(/Cargamos los productos de la orden 15\./)).toHaveTextContent('No cargamos 1 producto inactivo: Producto Dos.')
    expect(screen.getByLabelText('Proveedor')).toHaveValue('')
    expect(screen.getAllByLabelText(/^Producto \d/)).toHaveLength(1)
  })

  it('un proveedor inactivo en la orden no se precarga y avisa que hay que elegir otro', async () => {
    mocks.lineasOrden.mockResolvedValue({
      data: { ...LINEAS_14, proveedor_id: null, proveedor: null, proveedor_inactivo: true }, error: null,
    })
    render(<IngresoMercaderiaForm onRegistrado={vi.fn()} />)
    await traer('Orden 14 · pedida por Emilse')
    expect(await screen.findByText(/Cargamos los productos de la orden 14\./)).toHaveTextContent('El proveedor de la orden está inactivo: elegí otro.')
    expect(screen.getByLabelText('Proveedor')).toHaveValue('')
  })

  it('sin tope alcanzado no avisa; con más órdenes que las mostradas dice cuántas hay', async () => {
    const { unmount } = render(<IngresoMercaderiaForm onRegistrado={vi.fn()} />)
    await selectorOrden()
    await waitFor(() => expect(mocks.listarOrdenes).toHaveBeenCalled())
    expect(screen.queryByText(/Mostramos las/)).not.toBeInTheDocument()
    unmount()

    mocks.listarOrdenes.mockResolvedValue({ data: ORDENES.map((orden) => ({ ...orden, total: 140 })), error: null })
    render(<IngresoMercaderiaForm onRegistrado={vi.fn()} />)
    expect(await screen.findByText('Mostramos las 2 más recientes de 140 órdenes.')).toBeInTheDocument()
  })

  it('«Traer de una orden…» vacío quita la orden y conserva las líneas; el ingreso sale sin orden', async () => {
    const registrar = vi.fn().mockResolvedValue({ ok: true, data: { id: 'i-1' } })
    mocks.useRegistrarIngreso.mockReturnValue({ registrar, enviando: false })
    render(<IngresoMercaderiaForm onRegistrado={vi.fn()} />)
    await traer('Orden 14 · pedida por Emilse')
    await screen.findByText(/Cargamos los productos de la orden 14/)
    fireEvent.mouseDown(await selectorOrden())
    fireEvent.click(await screen.findByRole('option', { name: 'Traer de una orden…' }))
    expect(screen.queryByText(/Cargamos los productos/)).not.toBeInTheDocument()
    expect(screen.getByLabelText('Producto 1')).toHaveValue('Producto Uno · SKU-1')
    await waitFor(() => expect(screen.getByRole('button', { name: 'Registrar ingreso' })).not.toBeDisabled())
    fireEvent.click(screen.getByRole('button', { name: 'Registrar ingreso' }))
    await waitFor(() => expect(registrar).toHaveBeenCalled())
    expect(registrar.mock.calls[0][0].ordenCompraId).toBeNull()
  })

  it('«Limpiar» vacía las líneas y suelta la orden', async () => {
    render(<IngresoMercaderiaForm onRegistrado={vi.fn()} />)
    await traer('Orden 14 · pedida por Emilse')
    await screen.findByText(/Cargamos los productos de la orden 14/)
    fireEvent.click(screen.getByRole('button', { name: 'Limpiar' }))
    expect(screen.queryByText(/Cargamos los productos/)).not.toBeInTheDocument()
    expect(screen.getByLabelText('Producto 1')).toHaveValue('')
    expect(screen.getByRole('combobox', { name: 'Traer de una orden de compra' })).toHaveTextContent('Traer de una orden…')
  })

  it('rechaza una fecha anterior a la de la orden antes de enviar', async () => {
    const registrar = vi.fn()
    mocks.useRegistrarIngreso.mockReturnValue({ registrar, enviando: false })
    render(<IngresoMercaderiaForm onRegistrado={vi.fn()} />)
    await traer('Orden 14 · pedida por Emilse')
    await screen.findByText(/Cargamos los productos de la orden 14/)
    fireEvent.change(screen.getByLabelText('Fecha'), { target: { value: '2026-09-30' } })
    await waitFor(() => expect(screen.getByRole('button', { name: 'Registrar ingreso' })).not.toBeDisabled())
    fireEvent.click(screen.getByRole('button', { name: 'Registrar ingreso' }))
    expect(await screen.findByText('La fecha del ingreso no puede ser anterior a la de la orden 14 (01/10).')).toBeInTheDocument()
    expect(registrar).not.toHaveBeenCalled()
  })

  it('si la orden dejó de estar emitida, lo dice, no registra y vuelve a leer la lista', async () => {
    mocks.lineasOrden.mockResolvedValue({ data: null, error: { code: '22023', message: 'La orden 14 ya no está pendiente de recibir: otra persona la recibió o la anuló' } })
    render(<IngresoMercaderiaForm onRegistrado={vi.fn()} />)
    await traer('Orden 14 · pedida por Emilse')
    expect(await screen.findByText('Esa orden ya no está pendiente: otra persona la recibió o la anuló. Elegí otra.')).toBeInTheDocument()
    expect(screen.queryByText(/Cargamos los productos/)).not.toBeInTheDocument()
    expect(mocks.listarOrdenes.mock.calls.length).toBeGreaterThan(1)
  })

  it('si al registrar la orden ya no está pendiente, muestra el rechazo completo y no da el ingreso por hecho', async () => {
    const registrar = vi.fn().mockResolvedValue({ ok: false, error: { code: '22023', message: 'La orden 14 ya no está pendiente de recibir: otra persona la recibió o la anuló' } })
    mocks.useRegistrarIngreso.mockReturnValue({ registrar, enviando: false })
    const alRegistrar = vi.fn()
    render(<IngresoMercaderiaForm onRegistrado={alRegistrar} />)
    await traer('Orden 14 · pedida por Emilse')
    await screen.findByText(/Cargamos los productos de la orden 14/)
    await waitFor(() => expect(screen.getByRole('button', { name: 'Registrar ingreso' })).not.toBeDisabled())
    fireEvent.click(screen.getByRole('button', { name: 'Registrar ingreso' }))
    expect(await screen.findByText(/La orden 14 ya no está pendiente de recibir: otra persona la recibió o la anuló\. No se registró nada/)).toBeInTheDocument()
    expect(alRegistrar).not.toHaveBeenCalled()
    expect(screen.queryByText(/Ingreso registrado/)).not.toBeInTheDocument()
  })

  it('muestra el error al cargar las órdenes y permite reintentar', async () => {
    mocks.listarOrdenes.mockResolvedValueOnce({ data: null, error: { message: 'boom' } })
    render(<IngresoMercaderiaForm onRegistrado={vi.fn()} />)
    const alerta = await screen.findByText('No pudimos cargar las órdenes de compra.')
    fireEvent.click(within(alerta.closest('[role="alert"]') as HTMLElement).getByRole('button', { name: 'Reintentar' }))
    fireEvent.mouseDown(await selectorOrden())
    expect(await screen.findByRole('option', { name: 'Orden 15' })).toBeInTheDocument()
  })
})
