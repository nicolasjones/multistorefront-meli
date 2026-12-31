import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({
  useCategorias: vi.fn(),
  rpc: vi.fn(),
  insertarImagen: vi.fn(),
  subir: vi.fn(),
  quitarArchivo: vi.fn(),
  leerImagenes: vi.fn(),
  useNivelSeccion: vi.fn(),
  useProveedoresBasico: vi.fn(),
  useCotizacionInicial: vi.fn(),
  useEmpresas: vi.fn(),
  useAlicuotas: vi.fn(),
}))

vi.mock('../../lib/supabase', () => ({
  supabaseClient: {
    rpc: mocks.rpc,
    schema: () => ({ from: () => ({
        insert: mocks.insertarImagen,
        select: () => ({ eq: () => ({ order: () => ({ returns: mocks.leerImagenes }) }) }),
      }) }),
    storage: { from: () => ({ upload: mocks.subir, remove: mocks.quitarArchivo }) },
  },
}))
vi.mock('../../hooks/useNivelSeccion', () => ({ useNivelSeccion: mocks.useNivelSeccion }))
vi.mock('../../hooks/useCategorias', () => ({ useCategorias: mocks.useCategorias }))
vi.mock('../../hooks/useProveedoresBasico', () => ({ useProveedoresBasico: mocks.useProveedoresBasico }))
vi.mock('../../hooks/useCotizacionInicial', () => ({ useCotizacionInicial: mocks.useCotizacionInicial }))
vi.mock('../../hooks/useAlicuotas', () => ({ useAlicuotas: mocks.useAlicuotas }))
vi.mock('../../hooks/useEmpresas', () => ({ useEmpresas: mocks.useEmpresas }))
vi.mock('../../components/pagina/ContextoOrganizacionActiva', () => ({ ContextoOrganizacionActiva: () => null }))

import { ProductoCreate } from '../../pages/productos/create'

const niveles = (productos: string, rentabilidad: string) =>
  mocks.useNivelSeccion.mockImplementation((seccion: string) => ({
    nivel: seccion === 'productos' ? productos : rentabilidad,
    isLoading: false,
  }))

const A21 = { id: 'a21', nombre: '21 %', porcentaje: 21, exento: false }
const A105 = { id: 'a105', nombre: '10,5 %', porcentaje: 10.5, exento: false }
const EXENTO = { id: 'ex', nombre: 'Exento', porcentaje: 0, exento: true }

const EMPRESAS = [
  { id: 'emp-1', nombre: 'San Javucho', activa: true },
  { id: 'emp-2', nombre: 'Mundo JC', activa: true },
]

const abrir = () =>
  render(
    <MemoryRouter initialEntries={['/productos/create']}>
      <Routes>
        <Route path="/productos/create" element={<ProductoCreate />} />
        <Route path="/" element={<p>Inicio</p>} />
      </Routes>
    </MemoryRouter>,
  )

const PROVEEDOR_BLUE = { id: 'prov-blue', razon_social: 'Proveedor Blue', activo: true }
const PROVEEDOR_GENERAL = { id: 'prov-general', razon_social: 'Proveedor General', activo: true }

// El servidor responde `dolar_de_proveedor`: 1.510 para el proveedor con un tipo de dólar y null para el que usa el General.
const responderDolar = () =>
  mocks.rpc.mockImplementation(async (nombre: string, args: { p_proveedor?: string }) => {
    if (nombre === 'dolar_de_proveedor') return { data: args.p_proveedor === 'prov-blue' ? 1510 : null, error: null }
    return { data: { id: 'p-9', organizacion_id: 'org-1', nombre: 'Joystick Pro' }, error: null }
  })

const elegirProveedor = async (nombre: string) => {
  fireEvent.mouseDown(screen.getByLabelText(/^Proveedor$/))
  fireEvent.click(await screen.findByRole('option', { name: nombre }))
}

const llamadasDolar = () => mocks.rpc.mock.calls.filter(([nombre]) => nombre === 'dolar_de_proveedor')

describe('FormularioProducto · dólar del proveedor en la vista previa del precio (R1)', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.useCategorias.mockReturnValue({ categorias: [], isLoading: false, isError: false, refetch: vi.fn() })
    niveles('edicion', 'edicion')
    mocks.useCotizacionInicial.mockReturnValue({ cotizacion: { valor: 1465, fecha: '2026-09-25T15:00:00Z' }, cargando: false, hayError: false, recargar: vi.fn() })
    mocks.useAlicuotas.mockReturnValue({ alicuotas: [A21, A105, EXENTO], porId: new Map([[A21.id, A21], [A105.id, A105], [EXENTO.id, EXENTO]]), isLoading: false, isError: false, refetch: vi.fn() })
    mocks.useEmpresas.mockReturnValue({ empresas: EMPRESAS, isLoading: false, isError: false, refetch: vi.fn() })
    mocks.useProveedoresBasico.mockReturnValue({ proveedores: [PROVEEDOR_BLUE, PROVEEDOR_GENERAL], cargando: false, hayError: false, recargar: vi.fn() })
    mocks.leerImagenes.mockResolvedValue({ data: [], error: null })
    responderDolar()
  })

  const ponerPrecioEnDolares = () => {
    fireEvent.change(screen.getByLabelText(/^Precio de lista/), { target: { value: '10' } })
  }

  it('sin proveedor usa el General y no le pregunta nada al servidor', () => {
    abrir()
    ponerPrecioEnDolares()
    expect(screen.getByLabelText('Precio en pesos')).toHaveValue('$ 14.650')
    expect(llamadasDolar()).toHaveLength(0)
  })

  it('con un proveedor que usa un tipo de dólar convierte con el dólar que entrega el servidor', async () => {
    abrir()
    ponerPrecioEnDolares()
    await elegirProveedor('Proveedor Blue')
    await waitFor(() => expect(screen.getByLabelText('Precio en pesos')).toHaveValue('$ 15.100'))
    expect(screen.getByText(/Con el dólar de Proveedor Blue/)).toBeInTheDocument()
    expect(llamadasDolar()[0][1]).toEqual({ p_proveedor: 'prov-blue' })
  })

  it('con un proveedor que usa el General mantiene el General', async () => {
    abrir()
    ponerPrecioEnDolares()
    await elegirProveedor('Proveedor General')
    await waitFor(() => expect(llamadasDolar()).toHaveLength(1))
    expect(screen.getByLabelText('Precio en pesos')).toHaveValue('$ 14.650')
    expect(screen.queryByText(/Con el dólar de/)).not.toBeInTheDocument()
  })

  it('en pesos no pregunta por el dólar del proveedor', async () => {
    abrir()
    fireEvent.mouseDown(screen.getByRole('combobox', { name: /^Moneda/ }))
    fireEvent.click(await screen.findByRole('option', { name: 'ARS · pesos' }))
    await elegirProveedor('Proveedor Blue')
    expect(llamadasDolar()).toHaveLength(0)
    expect(screen.getByText('El precio ya está en pesos.')).toBeInTheDocument()
  })

  it('mientras lee el dólar del proveedor avisa que lo está leyendo y no muestra el General', async () => {
    mocks.rpc.mockImplementation((nombre: string) =>
      nombre === 'dolar_de_proveedor' ? new Promise(() => undefined) : Promise.resolve({ data: null, error: null }),
    )
    abrir()
    ponerPrecioEnDolares()
    await elegirProveedor('Proveedor Blue')
    expect(await screen.findByText('Leyendo la cotización…')).toBeInTheDocument()
    expect(screen.getByLabelText('Precio en pesos')).toHaveValue('—')
  })

  it('si falla la lectura del dólar del proveedor avisa, no muestra el General y permite reintentar', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined)
    let intentos = 0
    mocks.rpc.mockImplementation(async (nombre: string) => {
      if (nombre !== 'dolar_de_proveedor') return { data: null, error: null }
      intentos += 1
      return intentos === 1 ? { data: null, error: { code: '500' } } : { data: 1510, error: null }
    })
    abrir()
    ponerPrecioEnDolares()
    await elegirProveedor('Proveedor Blue')
    expect(await screen.findByRole('alert')).toHaveTextContent('No pudimos leer el dólar del proveedor.')
    expect(screen.getByLabelText('Precio en pesos')).toHaveValue('—')
    fireEvent.click(screen.getByRole('button', { name: 'Reintentar' }))
    await waitFor(() => expect(screen.getByLabelText('Precio en pesos')).toHaveValue('$ 15.100'))
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
    expect(llamadasDolar()).toHaveLength(2)
  })
})
