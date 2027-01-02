import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({
  or: vi.fn(),
  proveedores: vi.fn(),
  productos: vi.fn(),
  useEmpresasAccesibles: vi.fn(),
  useNivelSeccion: vi.fn(),
  useRegistrarIngreso: vi.fn(),
  useOpcionesCompra: vi.fn(),
  depositos: vi.fn(),
  stock: vi.fn(),
}))

vi.mock('../../lib/depositos', () => ({ listarDepositosActivos: mocks.depositos, listarStockEnTodosLosDepositos: mocks.stock }))

vi.mock('../../lib/supabase', () => ({
  supabaseClient: {
    schema: () => ({
      from: (tabla: string) => {
        const cadena = {
          select: () => cadena,
          eq: () => cadena,
          order: () => cadena,
          or: (...argumentos: unknown[]) => { mocks.or(...argumentos); return cadena },
          limit: () => cadena,
          returns: tabla === 'proveedores' ? mocks.proveedores : mocks.productos,
        }
        return cadena
      },
    }),
  },
}))
vi.mock('../../hooks/useOrdenesParaIngreso', () => ({
  useOrdenesParaIngreso: () => ({ ordenes: [], cargando: false, hayError: false, recargar: vi.fn() }),
}))
vi.mock('../../hooks/useEmpresasAccesibles', () => ({ useEmpresasAccesibles: mocks.useEmpresasAccesibles }))
vi.mock('../../hooks/useNivelSeccion', () => ({ useNivelSeccion: mocks.useNivelSeccion }))
vi.mock('../../hooks/useOpcionesCompra', () => ({ useOpcionesCompra: mocks.useOpcionesCompra }))
vi.mock('../../hooks/useRegistrarIngreso', () => ({ useRegistrarIngreso: mocks.useRegistrarIngreso }))

import { IngresoMercaderiaForm } from './IngresoMercaderiaForm'

const EMPRESA = '11111111-1111-1111-1111-111111111111'

const NOMBRE_ML = '66666666-6666-6666-6666-666666666666'
const OPCIONES = [
  { id: EMPRESA, tipo: 'empresa', nombre: 'Tienda Uno' },
  { id: '77777777-7777-7777-7777-777777777777', tipo: 'todas', nombre: 'Todas las empresas' },
  { id: NOMBRE_ML, tipo: 'mercado_libre', nombre: 'Mercado Libre' },
]
const opcionesCompra = (extra: Record<string, unknown> = {}) => ({
  opciones: OPCIONES, cargando: false, hayError: false, truncado: false, buscar: vi.fn(), crear: vi.fn(), recargar: vi.fn(), ...extra,
})

// La lista de «Compra a nombre de» está detrás de un botón en forma de chip.
const selector = () => screen.findByRole('button', { name: /^Compra a nombre de:/ })
const abrirLista = async () => { fireEvent.click(await selector()) }
const buscarEnLista = (texto: string) => fireEvent.change(screen.getByPlaceholderText('Buscar o escribir uno nuevo'), { target: { value: texto } })
const elegirCompra = async (nombre: string) => {
  await abrirLista()
  fireEvent.click(await screen.findByRole('option', { name: nombre }))
}
const completar = async () => {
  fireEvent.mouseDown(await screen.findByLabelText('Proveedor'))
  fireEvent.click(await screen.findByRole('option', { name: 'Proveedor Uno' }))
  fireEvent.mouseDown(screen.getByLabelText('Producto 1'))
  fireEvent.click(await screen.findByRole('option', { name: 'Producto Uno · SKU-1' }))
}

const abrir = () => render(<IngresoMercaderiaForm onRegistrado={vi.fn()} />)

describe('IngresoMercaderiaForm', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.spyOn(console, 'error').mockImplementation(() => undefined)
    mocks.useEmpresasAccesibles.mockReturnValue({
      empresas: [{ id: EMPRESA, nombre: 'Tienda Uno', esActiva: true, rolId: 'administrador' }],
      empresaActivaId: EMPRESA,
      isLoading: false,
      isError: false,
      refetch: vi.fn(),
    })
    mocks.useNivelSeccion.mockImplementation((seccion: string) => ({ nivel: seccion === 'rentabilidad' ? 'edicion' : 'edicion', isLoading: false }))
    mocks.useRegistrarIngreso.mockReturnValue({ registrar: vi.fn(), enviando: false })
    mocks.useOpcionesCompra.mockReturnValue(opcionesCompra())
    mocks.depositos.mockResolvedValue([
      { id: 'dep-1', nombre: 'Depósito principal', por_defecto: true },
      { id: 'dep-2', nombre: 'Local mostrador', por_defecto: false },
    ])
    mocks.stock.mockResolvedValue([
      { producto_id: '33333333-3333-3333-3333-333333333333', deposito_id: 'dep-1', cantidad: 8 },
      { producto_id: '33333333-3333-3333-3333-333333333333', deposito_id: 'dep-2', cantidad: 4 },
    ])
    mocks.proveedores.mockResolvedValue({ data: [{ id: '22222222-2222-2222-2222-222222222222', razon_social: 'Proveedor Uno' }], error: null })
    mocks.productos.mockResolvedValue({ data: [{ id: '33333333-3333-3333-3333-333333333333', nombre: 'Producto Uno', sku: 'SKU-1', proveedor_id: '22222222-2222-2222-2222-222222222222' }], error: null })
  })

  it('preselecciona el depósito por defecto, registra en el elegido y lo nombra en la confirmación', async () => {
    const registrar = vi.fn().mockResolvedValue({ ok: true, data: { id: 'i-1' } })
    mocks.useRegistrarIngreso.mockReturnValue({ registrar, enviando: false })
    abrir()
    expect(await screen.findByRole('button', { name: 'Depósito principal' })).toHaveAttribute('aria-pressed', 'true')
    fireEvent.click(screen.getByRole('button', { name: 'Local mostrador' }))
    await completar()
    fireEvent.click(screen.getByRole('button', { name: 'Registrar ingreso' }))
    await waitFor(() => expect(registrar).toHaveBeenCalled())
    expect(registrar.mock.calls[0][0]).toMatchObject({ depositoId: 'dep-2' })
    expect(await screen.findByText('Ingreso registrado · 1 unidad en Local mostrador')).toBeInTheDocument()
  })

  it('muestra el stock resultante por depósito y el total según el destino', async () => {
    abrir()
    await completar()
    const panel = screen.getByRole('region', { name: 'Stock resultante' })
    expect(await within(panel).findByText('Depósito principal 8 → 9 · Local mostrador 4')).toBeInTheDocument()
    expect(within(panel).getByText('Total 12 → 13')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Local mostrador' }))
    expect(within(panel).getByText('Depósito principal 8 · Local mostrador 4 → 5')).toBeInTheDocument()
  })

  it('no registra sin depósitos cargados y permite reintentar', async () => {
    mocks.depositos.mockRejectedValueOnce(new Error('boom'))
    abrir()
    expect(await screen.findByText('No pudimos cargar los depósitos.')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Registrar ingreso' })).toBeDisabled()
    fireEvent.click(screen.getByRole('button', { name: 'Reintentar' }))
    expect(await screen.findByRole('button', { name: 'Depósito principal' })).toHaveAttribute('aria-pressed', 'true')
  })

  it('si el depósito elegido desaparece pide elegir otro en vez de cambiarlo solo', async () => {
    const registrar = vi.fn().mockResolvedValue({ ok: false, error: { code: '22023', message: 'Elegí un depósito de destino activo de la organización' } })
    mocks.useRegistrarIngreso.mockReturnValue({ registrar, enviando: false })
    abrir()
    fireEvent.click(await screen.findByRole('button', { name: 'Local mostrador' }))
    await completar()
    mocks.depositos.mockResolvedValue([{ id: 'dep-1', nombre: 'Depósito principal', por_defecto: true }])
    fireEvent.click(screen.getByRole('button', { name: 'Registrar ingreso' }))
    expect(await screen.findByText('Elegí el depósito de destino.')).toBeInTheDocument()
    expect(screen.getByText('Ese depósito ya no está disponible. Elegí otro.')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Registrar ingreso' })).toBeDisabled()
  })

  it('muestra el formulario y valida los campos obligatorios antes de enviar', async () => {
    abrir()
    expect(await screen.findByText('Nuevo ingreso')).toBeInTheDocument()
    const boton = screen.getByRole('button', { name: 'Registrar ingreso' })
    await waitFor(() => expect(boton).not.toBeDisabled())
    fireEvent.click(boton)

    expect(await screen.findByText('Elegí el proveedor.')).toBeInTheDocument()
    expect(screen.getByText('Elegí un producto.')).toBeInTheDocument()
    // F-PRV-07: el costo es opcional; vacío no es un error.
    expect(screen.queryByText('Costo en USD con hasta dos decimales.')).not.toBeInTheDocument()
  })

  it('acepta el costo unitario vacío y solo rechaza un costo mal escrito', async () => {
    abrir()
    await screen.findByText('Nuevo ingreso')
    const costo = screen.getByLabelText('Costo unit. USD')
    expect(costo).not.toBeRequired()
    const boton = screen.getByRole('button', { name: 'Registrar ingreso' })
    await waitFor(() => expect(boton).not.toBeDisabled())
    fireEvent.click(boton)
    await screen.findByText('Elegí el proveedor.')
    expect(screen.queryByText('Costo en USD con hasta dos decimales.')).not.toBeInTheDocument()

    fireEvent.change(costo, { target: { value: '1.555' } })
    fireEvent.click(screen.getByRole('button', { name: 'Registrar ingreso' }))
    expect(await screen.findByText('Costo en USD con hasta dos decimales.')).toBeInTheDocument()
  })

  it('agrega y quita líneas de producto', async () => {
    abrir()
    await screen.findByText('Nuevo ingreso')
    fireEvent.click(screen.getByRole('button', { name: 'Agregar producto' }))
    expect(screen.getByLabelText('Producto 2')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Quitar el producto 2' }))
    expect(screen.queryByLabelText('Producto 2')).not.toBeInTheDocument()
  })

  it('oculta la casilla de costo sin edición en Rentabilidad', async () => {
    mocks.useNivelSeccion.mockImplementation((seccion: string) => ({ nivel: seccion === 'rentabilidad' ? 'lectura' : 'edicion', isLoading: false }))
    abrir()
    await screen.findByText('Nuevo ingreso')
    expect(screen.queryByLabelText('Actualizar el costo del producto con este ingreso')).not.toBeInTheDocument()
  })

  it('no renderiza el formulario con Stock en solo lectura', async () => {
    mocks.useNivelSeccion.mockImplementation(() => ({ nivel: 'lectura', isLoading: false }))
    abrir()
    await waitFor(() => expect(screen.queryByText('Nuevo ingreso')).not.toBeInTheDocument())
  })

  it('avisa cuando el catálogo de productos supera el tope y no deja de avisar tras elegir', async () => {
    const muchos = Array.from({ length: 501 }, (_, i) => ({ id: `p-${i}`, nombre: `Producto ${String(i).padStart(3, '0')}`, sku: null, proveedor_id: null }))
    mocks.productos.mockResolvedValue({ data: muchos, error: null })
    abrir()
    const campo = await screen.findByLabelText('Producto 1')
    fireEvent.mouseDown(campo)
    expect(await screen.findByText(/Hay más de 500 productos/)).toBeInTheDocument()
    expect(await screen.findAllByRole('option')).toHaveLength(500)
    fireEvent.click(screen.getByRole('option', { name: 'Producto 000' }))
    expect(screen.getByText(/Hay más de 500 productos/)).toBeInTheDocument()
  })

  it('busca en el servidor y permite elegir un producto fuera de los primeros 500', async () => {
    mocks.productos.mockResolvedValueOnce({ data: [{ id: 'p-0', nombre: 'Alfa', sku: null, proveedor_id: null }], error: null })
    abrir()
    const campo = await screen.findByLabelText('Producto 1')
    fireEvent.mouseDown(campo)
    await screen.findByRole('option', { name: 'Alfa' })

    mocks.productos.mockResolvedValue({ data: [{ id: 'p-999', nombre: 'Zeta final', sku: 'Z_1', proveedor_id: null }], error: null })
    fireEvent.change(campo, { target: { value: 'Z_1,(x)' } })
    fireEvent.click(await screen.findByRole('option', { name: 'Zeta final · Z_1' }))

    expect(mocks.or).toHaveBeenCalledWith('nombre.ilike.%Z\\_1  x%,sku.ilike.%Z\\_1  x%')
    expect(campo).toHaveValue('Zeta final · Z_1')
  })

  it('busca el proveedor en el servidor y avisa si el catálogo se cortó', async () => {
    const muchos = Array.from({ length: 501 }, (_, i) => ({ id: `pr-${i}`, razon_social: `Proveedor ${String(i).padStart(3, '0')}` }))
    mocks.proveedores.mockResolvedValue({ data: muchos, error: null })
    abrir()
    const campo = await screen.findByLabelText('Proveedor')
    fireEvent.mouseDown(campo)
    expect(await screen.findByText(/Hay más de 500 proveedores/)).toBeInTheDocument()
    fireEvent.change(campo, { target: { value: 'importadora' } })
    await waitFor(() => expect(mocks.or).toHaveBeenCalledWith('razon_social.ilike.%importadora%'))
  })

  it('conserva el producto elegido cuando cambia la búsqueda', async () => {
    abrir()
    const campoProveedor = await screen.findByLabelText('Proveedor')
    fireEvent.mouseDown(campoProveedor)
    fireEvent.click(await screen.findByRole('option', { name: 'Proveedor Uno' }))

    const campo = await screen.findByLabelText('Producto 1')
    fireEvent.mouseDown(campo)
    fireEvent.click(await screen.findByRole('option', { name: 'Producto Uno · SKU-1' }))
    expect(screen.getByText('Proveedor del producto: coincide')).toBeInTheDocument()

    mocks.productos.mockResolvedValue({ data: [{ id: 'otro', nombre: 'Otro', sku: null, proveedor_id: null }], error: null })
    fireEvent.change(campo, { target: { value: 'otro' } })
    await waitFor(() => expect(mocks.or).toHaveBeenCalled())
    expect(screen.getByText('Proveedor del producto: coincide')).toBeInTheDocument()
  })

  it('muestra el error de búsqueda de productos sin romper el formulario', async () => {
    mocks.productos.mockResolvedValue({ data: null, error: { message: 'boom' } })
    abrir()
    fireEvent.mouseDown(await screen.findByLabelText('Producto 1'))
    expect(await screen.findAllByText('No pudimos buscar productos. Probá de nuevo.')).not.toHaveLength(0)
  })

  describe('Compra a nombre de', () => {
    it('arranca con la empresa activa y ofrece empresas y nombres en una lista con buscador', async () => {
      abrir()
      expect(await selector()).toHaveTextContent('Tienda Uno')
      await abrirLista()
      expect((await screen.findAllByRole('option')).map((opcion) => opcion.textContent)).toEqual(['Tienda Uno', 'Todas las empresas', 'Mercado Libre'])
      expect(screen.getByRole('button', { name: '+ Agregar (escribí el nombre arriba)' })).toBeInTheDocument()
    })

    it('aclara qué significa elegir un nombre', async () => {
      abrir()
      expect(await screen.findByText('Solo indica quién figura en la compra: no crea una empresa ni separa stock. La mercadería entra al depósito elegido y queda disponible para todas las tiendas.')).toBeInTheDocument()
    })

    it('al escribir busca en el servidor', async () => {
      const buscar = vi.fn()
      mocks.useOpcionesCompra.mockReturnValue(opcionesCompra({ buscar }))
      abrir()
      await abrirLista()
      buscarEnLista('merc')
      expect(buscar).toHaveBeenCalledWith('merc')
    })

    it('registra a nombre de «Mercado Libre» sin empresa', async () => {
      const registrar = vi.fn().mockResolvedValue({ ok: true, data: { id: 'i-1' } })
      mocks.useRegistrarIngreso.mockReturnValue({ registrar, enviando: false })
      abrir()
      await elegirCompra('Mercado Libre')
      await completar()
      fireEvent.click(screen.getByRole('button', { name: 'Registrar ingreso' }))
      await waitFor(() => expect(registrar).toHaveBeenCalled())
      expect(registrar.mock.calls[0][0]).toMatchObject({ empresaId: null, nombreCompraId: NOMBRE_ML })
    })

    it('ofrece «Agregar» cuando lo escrito no existe y elige el nombre creado', async () => {
      const crear = vi.fn().mockResolvedValue({ id: '88888888-8888-8888-8888-888888888888', tipo: 'agregado', nombre: 'Mi Socio' })
      mocks.useOpcionesCompra.mockReturnValue(opcionesCompra({ crear }))
      abrir()
      await abrirLista()
      buscarEnLista('Mi Socio')
      fireEvent.click(screen.getByRole('button', { name: '+ Agregar «Mi Socio»' }))
      await waitFor(() => expect(crear).toHaveBeenCalledWith('Mi Socio'))
      await waitFor(async () => expect(await selector()).toHaveTextContent('Mi Socio'))
    })

    it('no ofrece «Agregar» si el nombre ya existe, sin distinguir mayúsculas', async () => {
      abrir()
      await abrirLista()
      buscarEnLista('mercado libre')
      expect(screen.queryByRole('button', { name: /Agregar/ })).not.toBeInTheDocument()
    })

    it('muestra el motivo si el servidor rechaza el nombre', async () => {
      const crear = vi.fn().mockRejectedValue({ message: 'Ese nombre ya es el de una empresa: elegila de la lista' })
      mocks.useOpcionesCompra.mockReturnValue(opcionesCompra({ crear }))
      abrir()
      await abrirLista()
      buscarEnLista('Tienda')
      fireEvent.click(screen.getByRole('button', { name: '+ Agregar «Tienda»' }))
      expect(await screen.findByText('Ese nombre ya es el de una empresa: elegila de la lista.')).toBeInTheDocument()
    })

    it('exige elegir a nombre de quién es la compra', async () => {
      mocks.useEmpresasAccesibles.mockReturnValue({ empresas: [], empresaActivaId: null, isLoading: false, isError: false, refetch: vi.fn() })
      abrir()
      await screen.findByText('Nuevo ingreso')
      const boton = screen.getByRole('button', { name: 'Registrar ingreso' })
      await waitFor(() => expect(boton).not.toBeDisabled())
      fireEvent.click(boton)
      expect(await screen.findByText('Elegí a nombre de quién es la compra.')).toBeInTheDocument()
    })
  })

  const elegirProducto = async (linea: number) => {
    fireEvent.mouseDown(screen.getByLabelText(`Producto ${linea}`))
    fireEvent.click(await screen.findByRole('option', { name: 'Producto Uno · SKU-1' }))
  }

  it('suma en «Stock resultante» las líneas repetidas de un mismo producto', async () => {
    abrir()
    await completar()
    fireEvent.click(screen.getByRole('button', { name: 'Agregar producto' }))
    await elegirProducto(2)
    const panel = screen.getByRole('region', { name: 'Stock resultante' })
    expect(await within(panel).findByText('Total 12 → 14')).toBeInTheDocument()
    expect(within(panel).getByText('Depósito principal 8 → 10 · Local mostrador 4')).toBeInTheDocument()
    expect(within(panel).getAllByText('Producto Uno')).toHaveLength(1)
  })

  it('vuelve a leer «Stock resultante» tras un envío fallido y cuando se anula un ingreso', async () => {
    const registrar = vi.fn().mockResolvedValue({ ok: false, error: { message: 'Failed to fetch' } })
    mocks.useRegistrarIngreso.mockReturnValue({ registrar, enviando: false })
    const onRegistrado = vi.fn()
    const vista = render(<IngresoMercaderiaForm onRegistrado={onRegistrado} />)
    await completar()
    await waitFor(() => expect(mocks.stock).toHaveBeenCalledTimes(1))
    fireEvent.click(screen.getByRole('button', { name: 'Registrar ingreso' }))
    await waitFor(() => expect(mocks.stock).toHaveBeenCalledTimes(2))
    vista.rerender(<IngresoMercaderiaForm onRegistrado={onRegistrado} revisionExterna={1} />)
    await waitFor(() => expect(mocks.stock).toHaveBeenCalledTimes(3))
  })

  it('si el ingreso ya estaba en otro depósito lo dice, recarga el historial y no permite duplicarlo', async () => {
    const registrar = vi.fn().mockResolvedValue({ ok: false, error: { code: '23505', message: 'Este ingreso ya se registró en otro depósito' } })
    mocks.useRegistrarIngreso.mockReturnValue({ registrar, enviando: false })
    const onRegistrado = vi.fn()
    render(<IngresoMercaderiaForm onRegistrado={onRegistrado} />)
    await completar()
    fireEvent.click(screen.getByRole('button', { name: 'Registrar ingreso' }))
    expect(await screen.findByText(/ya había quedado registrado en el depósito anterior/)).toBeInTheDocument()
    expect(onRegistrado).toHaveBeenCalledTimes(1)
    expect(screen.getByLabelText('Producto 1')).toHaveValue('')
    // Las líneas quedaron vacías: otro envío no sale sin volver a cargarlas.
    fireEvent.click(screen.getByRole('button', { name: 'Registrar ingreso' }))
    expect(registrar).toHaveBeenCalledTimes(1)
    // El formulario sigue usable y la carga nueva lleva otra clave.
    await elegirProducto(1)
    fireEvent.click(screen.getByRole('button', { name: 'Registrar ingreso' }))
    await waitFor(() => expect(registrar).toHaveBeenCalledTimes(2))
    expect(registrar.mock.calls[1][0].claveIdempotencia).not.toBe(registrar.mock.calls[0][0].claveIdempotencia)
  })
})
