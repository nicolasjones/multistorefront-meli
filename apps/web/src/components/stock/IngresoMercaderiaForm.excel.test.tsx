import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({
  useEmpresasAccesibles: vi.fn(),
  useNivelSeccion: vi.fn(),
  useRegistrarIngreso: vi.fn(),
  useOpcionesCompra: vi.fn(),
  listarOrdenes: vi.fn(),
  lineasOrden: vi.fn(),
  leerPlanilla: vi.fn(),
  resolverSkus: vi.fn(),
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
vi.mock('../../lib/planillaIngreso', async (original) => ({
  ...(await original<typeof import('../../lib/planillaIngreso')>()),
  leerPlanillaIngreso: mocks.leerPlanilla,
  resolverSkusIngreso: mocks.resolverSkus,
}))
// Con 100 líneas reales el formulario tarda demasiado en dibujarse: el tope se achica para probar el corte.
vi.mock('../../lib/ingresos', async (original) => ({ ...(await original<typeof import('../../lib/ingresos')>()), MAXIMO_LINEAS: 3 }))
vi.mock('../../hooks/useEmpresasAccesibles', () => ({ useEmpresasAccesibles: mocks.useEmpresasAccesibles }))
vi.mock('../../hooks/useNivelSeccion', () => ({ useNivelSeccion: mocks.useNivelSeccion }))
vi.mock('../../hooks/useRegistrarIngreso', () => ({ useRegistrarIngreso: mocks.useRegistrarIngreso }))
vi.mock('../../hooks/useOpcionesCompra', () => ({ useOpcionesCompra: mocks.useOpcionesCompra }))

import { ErrorPlanilla } from '../../lib/cargaStock'
import { IngresoMercaderiaForm } from './IngresoMercaderiaForm'

const ORDEN_UNO = '44444444-4444-4444-4444-444444444401'
const PROVEEDOR = '55555555-5555-5555-5555-555555555555'
const UNO = '11111111-1111-1111-1111-111111111111'
const DOS = '22222222-2222-2222-2222-222222222222'
const EMPRESAS = [
  { id: UNO, nombre: 'Tienda Uno', esActiva: true, rolId: 'administrador' },
  { id: DOS, nombre: 'Tienda Dos', esActiva: false, rolId: 'administrador' },
]
const OPCIONES = [
  { id: UNO, tipo: 'empresa', nombre: 'Tienda Uno' },
  { id: DOS, tipo: 'empresa', nombre: 'Tienda Dos' },
]
const accesibles = (empresaActivaId: string | null) => ({
  empresas: EMPRESAS, empresaActivaId, isLoading: false, isError: false, refetch: vi.fn(),
})
const valida = (fila: number, n: number, cantidad: number) => ({
  fila, producto_id: `00000000-0000-0000-0000-${String(n).padStart(12, '0')}`, sku: `SKU-${n}`, nombre: `Producto ${n}`, cantidad,
})
const FILAS_EXCEL = [{ fila: 2, sku: 'SKU-1', cantidad: '30' }]

describe('IngresoMercaderiaForm · Subir Excel (F-STK-22)', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.spyOn(console, 'error').mockImplementation(() => undefined)
    mocks.useEmpresasAccesibles.mockReturnValue(accesibles(UNO))
    mocks.useNivelSeccion.mockReturnValue({ nivel: 'edicion', isLoading: false })
    mocks.useRegistrarIngreso.mockReturnValue({ registrar: vi.fn(), enviando: false })
    mocks.useOpcionesCompra.mockReturnValue({ opciones: OPCIONES, cargando: false, hayError: false, truncado: false, buscar: vi.fn(), crear: vi.fn(), recargar: vi.fn() })
    mocks.listarOrdenes.mockResolvedValue([{
      orden_id: ORDEN_UNO, numero: 14, fecha: '2026-10-01', empresa_id: UNO, empresa: 'Tienda Uno',
      proveedor_id: PROVEEDOR, proveedor: 'Proveedor Uno', pedido_por_nombre: 'Emilse', lineas: 1,
    }])
    mocks.lineasOrden.mockResolvedValue({
      orden_id: ORDEN_UNO, numero: 14, fecha: '2026-10-01', proveedor_id: PROVEEDOR, proveedor: 'Proveedor Uno',
      lineas: [{ producto_id: '33333333-3333-3333-3333-333333333331', sku: 'O-1', nombre: 'Producto de la orden', cantidad: 4 }], omitidos: [],
    })
    mocks.leerPlanilla.mockResolvedValue(FILAS_EXCEL)
    mocks.resolverSkus.mockResolvedValue({
      validas: [valida(2, 1, 30), valida(3, 2, 15)],
      rechazadas: [{ fila: 4, sku: '9999x', motivo: 'SKU no existe' }],
    })
  })

  const subir = async (archivo = new File(['x'], 'ingreso.xlsx')) => {
    const entrada = await screen.findByTestId('entrada-excel-ingreso')
    fireEvent.change(entrada, { target: { files: [archivo] } })
  }
  const selectorOrden = () => screen.findByRole('combobox', { name: 'Traer de una orden de compra' })

  it('carga las filas reconocidas como líneas, avisa las no reconocidas y no registra nada', async () => {
    const registrar = vi.fn()
    mocks.useRegistrarIngreso.mockReturnValue({ registrar, enviando: false })
    render(<IngresoMercaderiaForm onRegistrado={vi.fn()} />)
    await screen.findByRole('button', { name: 'Subir Excel' })
    await subir()

    expect(await screen.findByText('Cargamos 2 productos del Excel. 1 fila no se reconoció: SKU 9999x.')).toBeInTheDocument()
    expect(screen.getByText('Fila 4: SKU 9999x · SKU no existe')).toBeInTheDocument()
    expect(screen.getByLabelText('Producto 1')).toHaveValue('Producto 1 · SKU-1')
    expect(screen.getByLabelText('Producto 2')).toHaveValue('Producto 2 · SKU-2')
    expect(screen.getAllByLabelText('Cantidad').map((campo) => (campo as HTMLInputElement).value)).toEqual(['30', '15'])
    expect(mocks.resolverSkus).toHaveBeenCalledWith(FILAS_EXCEL)
    expect(registrar).not.toHaveBeenCalled()
  })

  it('un SKU de la planilla se muestra como texto, nunca interpretado', async () => {
    mocks.resolverSkus.mockResolvedValue({ validas: [valida(2, 1, 3)], rechazadas: [{ fila: 3, sku: '<img src=x onerror=alert(1)>', motivo: 'SKU no existe' }] })
    const { container } = render(<IngresoMercaderiaForm onRegistrado={vi.fn()} />)
    await subir()
    expect(await screen.findByText(/SKU <img src=x onerror=alert\(1\)>/, { selector: 'div' })).toBeInTheDocument()
    expect(container.querySelector('img')).toBeNull()
  })

  it('sin ninguna fila válida no toca el formulario y explica por qué', async () => {
    mocks.resolverSkus.mockResolvedValue({ validas: [], rechazadas: [{ fila: 2, sku: 'Z', motivo: 'SKU no existe' }] })
    render(<IngresoMercaderiaForm onRegistrado={vi.fn()} />)
    fireEvent.mouseDown(await selectorOrden())
    fireEvent.click(await screen.findByRole('option', { name: 'Orden 14 · pedida por Emilse' }))
    await screen.findByText(/Cargamos los productos de la orden 14/)

    await subir()
    expect(await screen.findByText('No cargamos ningún producto del Excel. 1 fila no se reconoció: SKU Z.')).toBeInTheDocument()
    // El aviso de la orden cargada no se pisa.
    expect(screen.getByText(/Cargamos los productos de la orden 14/)).toBeInTheDocument()
    // La orden y sus líneas siguen como estaban.
    expect(screen.getByLabelText('Producto 1')).toHaveValue('Producto de la orden · O-1')
    expect(screen.getByRole('combobox', { name: 'Traer de una orden de compra' })).toHaveTextContent('Orden 14')
  })

  it('«Registrar ingreso» queda deshabilitado mientras se resuelve el Excel', async () => {
    let terminar: (valor: { validas: never[]; rechazadas: never[] }) => void = () => undefined
    mocks.resolverSkus.mockReturnValue(new Promise((resolver) => { terminar = resolver }))
    render(<IngresoMercaderiaForm onRegistrado={vi.fn()} />)
    const registrar = await screen.findByRole('button', { name: 'Registrar ingreso' })
    await waitFor(() => expect(registrar).toBeEnabled())
    await subir()
    await waitFor(() => expect(screen.getByRole('button', { name: 'Leyendo…' })).toBeDisabled())
    expect(screen.getByRole('button', { name: 'Registrar ingreso' })).toBeDisabled()
    terminar({ validas: [], rechazadas: [] })
    await waitFor(() => expect(screen.getByRole('button', { name: 'Registrar ingreso' })).toBeEnabled())
  })

  it('un archivo rechazado muestra el motivo, no llama al servidor y deja el formulario intacto', async () => {
    mocks.leerPlanilla.mockRejectedValue(new ErrorPlanilla('La planilla tiene más de 500 filas. Dividila en archivos más chicos.'))
    render(<IngresoMercaderiaForm onRegistrado={vi.fn()} />)
    await subir(new File(['x'], 'ingreso.csv'))
    expect(await screen.findByText('La planilla tiene más de 500 filas. Dividila en archivos más chicos.')).toBeInTheDocument()
    expect(mocks.resolverSkus).not.toHaveBeenCalled()
    expect(screen.getByLabelText('Producto 1')).toHaveValue('')
  })

  it('un error del servidor se informa y no carga nada', async () => {
    mocks.resolverSkus.mockRejectedValue({ code: '42501', message: 'Tu rol no puede registrar ingresos de mercadería' })
    render(<IngresoMercaderiaForm onRegistrado={vi.fn()} />)
    await subir()
    expect(await screen.findByText(/Tu rol no puede cargar ingresos por Excel/)).toBeInTheDocument()
    expect(screen.getByLabelText('Producto 1')).toHaveValue('')
  })

  it('excel y orden se excluyen: el Excel suelta la orden y traer una orden reemplaza lo del Excel (RF-STK-22-6)', async () => {
    const registrar = vi.fn().mockResolvedValue({ ok: true, data: { id: 'i-1' } })
    mocks.useRegistrarIngreso.mockReturnValue({ registrar, enviando: false })
    render(<IngresoMercaderiaForm onRegistrado={vi.fn()} />)
    fireEvent.mouseDown(await selectorOrden())
    fireEvent.click(await screen.findByRole('option', { name: 'Orden 14 · pedida por Emilse' }))
    expect(await screen.findByLabelText('Proveedor')).toHaveValue('Proveedor Uno')

    await subir()
    await screen.findByText(/Cargamos 2 productos del Excel/)
    expect(screen.queryByText(/Cargamos los productos de la orden 14/)).not.toBeInTheDocument()
    expect(screen.getByRole('combobox', { name: 'Traer de una orden de compra' })).toHaveTextContent('Traer de una orden…')
    expect(screen.getByLabelText('Proveedor')).toHaveValue('')
    expect(screen.getByLabelText('Producto 1')).toHaveValue('Producto 1 · SKU-1')

    fireEvent.mouseDown(await selectorOrden())
    fireEvent.click(await screen.findByRole('option', { name: 'Orden 14 · pedida por Emilse' }))
    expect(await screen.findByText(/Cargamos los productos de la orden 14/)).toBeInTheDocument()
    expect(screen.queryByText(/del Excel/)).not.toBeInTheDocument()
    expect(screen.getByLabelText('Producto 1')).toHaveValue('Producto de la orden · O-1')
  })

  it('con más productos válidos que el tope del ingreso carga los primeros y avisa cuántos quedaron', async () => {
    mocks.resolverSkus.mockResolvedValue({ validas: Array.from({ length: 5 }, (_, i) => valida(i + 2, i + 1, 1)), rechazadas: [] })
    render(<IngresoMercaderiaForm onRegistrado={vi.fn()} />)
    await subir()
    expect(await screen.findByText(/Cargamos 3 productos del Excel\. El ingreso admite hasta 3 productos: quedaron 2 productos sin cargar/)).toBeInTheDocument()
    expect(screen.getAllByLabelText('Cantidad')).toHaveLength(3)
  })

  it('cambiar de empresa no descarta las líneas del Excel ni su aviso, pero «Compra a nombre de» sigue a la empresa activa', async () => {
    const { rerender } = render(<IngresoMercaderiaForm onRegistrado={vi.fn()} />)
    expect(await screen.findByRole('button', { name: /^Compra a nombre de:/ })).toHaveTextContent('Tienda Uno')
    await subir()
    await screen.findByText(/Cargamos 2 productos del Excel/)

    mocks.useEmpresasAccesibles.mockReturnValue(accesibles(DOS))
    rerender(<IngresoMercaderiaForm onRegistrado={vi.fn()} />)
    await waitFor(() => expect(screen.getByRole('button', { name: /^Compra a nombre de:/, hidden: true })).toHaveTextContent('Tienda Dos'))
    expect(screen.getByText(/Cargamos 2 productos del Excel/)).toBeInTheDocument()
    expect(screen.getByLabelText('Producto 1')).toHaveValue('Producto 1 · SKU-1')
    expect(screen.getByLabelText('Producto 2')).toHaveValue('Producto 2 · SKU-2')
    expect(mocks.listarOrdenes).toHaveBeenLastCalledWith(DOS)
  })

  it('«Limpiar» saca las líneas y el aviso del Excel', async () => {
    render(<IngresoMercaderiaForm onRegistrado={vi.fn()} />)
    await subir()
    await screen.findByText(/Cargamos 2 productos del Excel/)
    fireEvent.click(screen.getByRole('button', { name: 'Limpiar' }))
    expect(screen.queryByText(/del Excel/)).not.toBeInTheDocument()
    expect(screen.getByLabelText('Producto 1')).toHaveValue('')
  })
})
