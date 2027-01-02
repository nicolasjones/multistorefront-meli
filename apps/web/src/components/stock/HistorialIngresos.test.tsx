import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({
  or: vi.fn(),
  useIngresos: vi.fn(),
  rpc: vi.fn(),
  proveedores: vi.fn(),
  useOpcionesCompra: vi.fn(),
  useEmpresasAccesibles: vi.fn(),
  productos: vi.fn(),
  imagenes: new Map<string, string>(),
}))

vi.mock('../../hooks/useIngresos', () => ({
  TAMANO_PAGINA_INGRESOS: 25,
  useIngresos: mocks.useIngresos,
}))

vi.mock('../../hooks/useEmpresasAccesibles', () => ({ useEmpresasAccesibles: mocks.useEmpresasAccesibles }))
vi.mock('../../hooks/useOpcionesCompra', () => ({ useOpcionesCompra: mocks.useOpcionesCompra }))
vi.mock('../../hooks/useImagenesProductos', () => ({ useImagenesProductos: () => mocks.imagenes }))
vi.mock('../../hooks/useNivelSeccion', () => ({ useNivelSeccion: () => ({ nivel: 'edicion', isLoading: false }) }))

vi.mock('../../lib/supabase', () => ({
  supabaseClient: {
    schema: () => ({
      from: (tabla: string) => {
        const cadena = {
          select: () => cadena,
          order: () => cadena,
          or: (...argumentos: unknown[]) => { mocks.or(...argumentos); return cadena },
          limit: () => cadena,
          returns: tabla === 'proveedores' ? mocks.proveedores : mocks.productos,
        }
        return cadena
      },
    }),
    rpc: mocks.rpc,
  },
}))

import { HistorialIngresos } from './HistorialIngresos'

const FILAS = [
  {
    ingreso_id: 'ingreso-1', fecha: '2026-10-20', creado_en: '2026-10-20T10:00:00Z', estado: 'registrado',
    comprobante: 'R-1', motivo_anulacion: null, anulado_en: null, producto_id: 'producto-1',
    producto_nombre: 'Producto Uno', producto_sku: 'SKU-1', cantidad: 5, costo_unitario_usd: 10,
    destino: 'Depósito principal', a_nombre: 'Tienda Uno', proveedor: 'Proveedor Uno', operador: 'Nicolás', total: 2,
  },
  {
    ingreso_id: 'ingreso-2', fecha: '2026-10-19', creado_en: '2026-10-19T10:00:00Z', estado: 'anulado',
    comprobante: 'R-2', motivo_anulacion: 'Carga equivocada', anulado_en: '2026-10-20T10:00:00Z', producto_id: 'producto-2',
    producto_nombre: 'Producto Dos', producto_sku: null, cantidad: 1, costo_unitario_usd: 20,
    destino: 'Depósito principal', a_nombre: 'Mercado Libre', proveedor: 'Proveedor Dos', operador: 'Emilse', total: 2,
  },
]

const OPCIONES = [
  { id: 'empresa-1', tipo: 'empresa', nombre: 'Tienda Uno' },
  { id: 'nombre-1', tipo: 'mercado_libre', nombre: 'Mercado Libre' },
]
const opcionesCompra = (opciones: typeof OPCIONES, extra: Record<string, unknown> = {}) => ({
  opciones, cargando: false, hayError: false, truncado: false, completa: true, buscar: vi.fn(), crear: vi.fn(), recargar: vi.fn(), ...extra,
})

const abrir = () => render(<MemoryRouter><HistorialIngresos revision={0} /></MemoryRouter>)

describe('HistorialIngresos', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.imagenes = new Map()
    vi.spyOn(console, 'error').mockImplementation(() => undefined)
    mocks.proveedores.mockResolvedValue({ data: [{ id: 'proveedor-1', razon_social: 'Proveedor Uno' }], error: null })
    mocks.useOpcionesCompra.mockReturnValue(opcionesCompra(OPCIONES))
    mocks.useEmpresasAccesibles.mockReturnValue({ empresas: [], empresaActivaId: null, isLoading: false, isError: false })
    mocks.productos.mockResolvedValue({ data: [{ id: 'producto-1', nombre: 'Producto Uno', sku: 'SKU-1' }], error: null })
    mocks.rpc.mockResolvedValue({ data: [{ actor_id: 'user-1', actor_nombre: 'Nicolás' }], error: null })
    mocks.useIngresos.mockReturnValue({ filas: FILAS, total: 2, hayError: false, cargando: false, recargar: vi.fn() })
  })

  it('muestra la columna «A nombre de» con empresas y nombres de compra', async () => {
    abrir()
    await screen.findByText('Producto Uno')
    expect(screen.getByRole('columnheader', { name: 'A nombre de' })).toBeInTheDocument()
    expect(screen.queryByRole('columnheader', { name: 'Tienda' })).not.toBeInTheDocument()
    expect(screen.getAllByText('Tienda Uno').length).toBeGreaterThan(0)
    expect(screen.getByText('Mercado Libre', { selector: 'p, span, td' })).toBeInTheDocument()
  })

  it('«Ver compras de» filtra por una empresa o un nombre y reinicia la lista', async () => {
    abrir()
    await screen.findByText('Producto Uno')
    fireEvent.click(screen.getByRole('button', { name: /^Ver compras de:/ }))
    fireEvent.click(await screen.findByRole('option', { name: 'Mercado Libre' }))
    await waitFor(() => expect(mocks.useIngresos.mock.calls.at(-1)?.[0]).toMatchObject({ aNombreId: 'nombre-1', pagina: 1 }))
  })

  it('al cambiar la empresa activa, si la opción elegida ya no existe el filtro vuelve a «Todas»', async () => {
    const { rerender } = abrir()
    await screen.findByText('Producto Uno')
    fireEvent.click(screen.getByRole('button', { name: /^Ver compras de:/ }))
    fireEvent.click(await screen.findByRole('option', { name: 'Tienda Uno' }))
    await waitFor(() => expect(mocks.useIngresos.mock.calls.at(-1)?.[0]).toMatchObject({ aNombreId: 'empresa-1' }))
    mocks.useOpcionesCompra.mockReturnValue(opcionesCompra([OPCIONES[1]]))
    rerender(<MemoryRouter><HistorialIngresos revision={0} /></MemoryRouter>)
    await waitFor(() => expect(mocks.useIngresos.mock.calls.at(-1)?.[0]).toMatchObject({ aNombreId: null }))
  })

  it('«Ver compras de» parte de la empresa activa, la sigue al cambiarla y con «Todas mis empresas» queda en «Todas»', async () => {
    mocks.useEmpresasAccesibles.mockReturnValue({ empresas: [], empresaActivaId: 'empresa-1', isLoading: false, isError: false })
    const { rerender } = abrir()
    await waitFor(() => expect(mocks.useIngresos.mock.calls.at(-1)?.[0]).toMatchObject({ aNombreId: 'empresa-1' }))
    mocks.useEmpresasAccesibles.mockReturnValue({ empresas: [], empresaActivaId: null, isLoading: false, isError: false })
    rerender(<MemoryRouter><HistorialIngresos revision={0} /></MemoryRouter>)
    await waitFor(() => expect(mocks.useIngresos.mock.calls.at(-1)?.[0]).toMatchObject({ aNombreId: null }))
  })

  it('al cambiar la empresa activa cierra con aviso la anulación abierta', async () => {
    mocks.useEmpresasAccesibles.mockReturnValue({ empresas: [], empresaActivaId: 'empresa-1', isLoading: false, isError: false })
    const { rerender } = abrir()
    await screen.findByText('Producto Uno')
    fireEvent.click(screen.getByRole('button', { name: 'Anular' }))
    expect(await screen.findByRole('dialog')).toBeInTheDocument()
    mocks.useEmpresasAccesibles.mockReturnValue({ empresas: [], empresaActivaId: 'empresa-2', isLoading: false, isError: false })
    rerender(<MemoryRouter><HistorialIngresos revision={0} /></MemoryRouter>)
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    expect(await screen.findByText('Cambiaste de tienda: cerramos la anulación que tenías abierta.')).toBeInTheDocument()
  })

  it('«Ver compras de» arranca en «Todas las compras», busca en el servidor y conserva lo elegido fuera de la lista visible', async () => {
    const buscar = vi.fn()
    mocks.useOpcionesCompra.mockReturnValue(opcionesCompra(OPCIONES, { buscar }))
    const { rerender } = abrir()
    await screen.findByText('Producto Uno')
    const boton = screen.getByRole('button', { name: 'Ver compras de: Todas las compras' })
    fireEvent.click(boton)
    fireEvent.change(screen.getByPlaceholderText('Buscar'), { target: { value: 'merc' } })
    expect(buscar).toHaveBeenCalledWith('merc')
    fireEvent.click(screen.getByRole('option', { name: 'Mercado Libre' }))
    mocks.useOpcionesCompra.mockReturnValue(opcionesCompra([OPCIONES[0]], { buscar, completa: false }))
    rerender(<MemoryRouter><HistorialIngresos revision={0} /></MemoryRouter>)
    await waitFor(() => expect(screen.getByRole('button', { name: 'Ver compras de: Mercado Libre', hidden: true })).toBeInTheDocument())
    expect(mocks.useIngresos.mock.calls.at(-1)?.[0]).toMatchObject({ aNombreId: 'nombre-1' })
  })

  it('avisa cuando la lista de «Ver compras de» se cortó en el tope', async () => {
    mocks.useOpcionesCompra.mockReturnValue(opcionesCompra(OPCIONES, { truncado: true }))
    abrir()
    expect(await screen.findByText('Se muestran las primeras 50 opciones.')).toBeInTheDocument()
  })

  it('ofrece anular solo los ingresos registrados', async () => {
    abrir()
    await screen.findByText('Producto Uno')
    expect(screen.getAllByRole('button', { name: 'Anular' })).toHaveLength(1)
    fireEvent.click(screen.getByRole('button', { name: 'Anular' }))
    expect(await screen.findByRole('dialog')).toBeInTheDocument()
    expect(screen.getByLabelText('Motivo de la anulación')).toBeInTheDocument()
  })

  it('muestra las filas, el estado anulado y su motivo', async () => {
    abrir()
    expect(await screen.findByText('Producto Uno')).toBeInTheDocument()
    expect(screen.getByText('+5')).toBeInTheDocument()
    expect(screen.getByText('Proveedor Uno')).toBeInTheDocument()
    expect(screen.getByText('Anulado')).toBeInTheDocument()
    expect(screen.getByText('Carga equivocada')).toBeInTheDocument()
  })

  it('filtra por fecha y vuelve a la primera página', async () => {
    abrir()
    await screen.findByText('Producto Uno')
    fireEvent.change(screen.getByLabelText('Desde'), { target: { value: '2026-10-01' } })
    await waitFor(() => {
      const ultima = mocks.useIngresos.mock.calls.at(-1)?.[0]
      expect(ultima).toMatchObject({ desde: '2026-10-01', pagina: 1 })
    })
  })

  it('limpia los filtros', async () => {
    abrir()
    await screen.findByText('Producto Uno')
    fireEvent.change(screen.getByLabelText('Desde'), { target: { value: '2026-10-01' } })
    fireEvent.click(await screen.findByRole('button', { name: 'Limpiar filtros' }))
    await waitFor(() => {
      const ultima = mocks.useIngresos.mock.calls.at(-1)?.[0]
      expect(ultima).toMatchObject({ desde: null, hasta: null, pagina: 1 })
    })
  })

  it('carga infinita: «Cargar más» pide la tanda siguiente', async () => {
    mocks.useIngresos.mockReturnValue({ filas: FILAS, total: 30, hayError: false, cargando: false, recargar: vi.fn() })
    abrir()
    await screen.findByText('Producto Uno')
    fireEvent.click(screen.getByRole('button', { name: 'Cargar más' }))
    await waitFor(() => {
      const ultima = mocks.useIngresos.mock.calls.at(-1)?.[0]
      expect(ultima).toMatchObject({ pagina: 2 })
    })
  })

  it('«Cargar más» suma la tanda siguiente y cambiar un filtro vuelve a la tanda 1', async () => {
    const tanda2 = [{ ...FILAS[0], ingreso_id: 'ingreso-9', producto_id: 'producto-9', producto_nombre: 'Producto Nueve' }]
    mocks.useIngresos.mockImplementation(({ pagina }: { pagina: number }) => ({
      filas: pagina === 1 ? FILAS : tanda2, total: 3, hayError: false, cargando: false, recargar: vi.fn(),
    }))
    abrir()
    await screen.findByText('Producto Uno')
    fireEvent.click(screen.getByRole('button', { name: 'Cargar más' }))
    expect(await screen.findByText('Producto Nueve')).toBeInTheDocument()
    expect(screen.getByText('Producto Uno')).toBeInTheDocument()
    fireEvent.change(screen.getByLabelText('Desde'), { target: { value: '2026-10-01' } })
    await waitFor(() => expect(screen.queryByText('Producto Nueve')).not.toBeInTheDocument())
    expect(mocks.useIngresos.mock.calls.at(-1)?.[0]).toMatchObject({ desde: '2026-10-01', pagina: 1 })
  })

  it('muestra la imagen principal del producto como miniatura', async () => {
    mocks.imagenes = new Map([['producto-1', 'https://img.test/uno.jpg']])
    abrir()
    await screen.findByText('Producto Uno')
    expect(document.querySelector('img[src="https://img.test/uno.jpg"]')).not.toBeNull()
  })

  it('muestra el vacío con filtros aplicados', async () => {
    mocks.useIngresos.mockReturnValue({ filas: [], total: 0, hayError: false, cargando: false, recargar: vi.fn() })
    abrir()
    expect(await screen.findByText('Todavía no hay ingresos de mercadería.')).toBeInTheDocument()
    fireEvent.change(screen.getByLabelText('Desde'), { target: { value: '2026-10-01' } })
    expect(await screen.findByText('No hay ingresos con esos filtros.')).toBeInTheDocument()
  })

  it('busca el proveedor del filtro en el servidor', async () => {
    abrir()
    const campo = await screen.findByLabelText('Proveedor')
    fireEvent.mouseDown(campo)
    await screen.findByRole('option', { name: 'Proveedor Uno' })
    fireEvent.change(campo, { target: { value: 'import' } })
    await waitFor(() => expect(mocks.or).toHaveBeenCalledWith('razon_social.ilike.%import%'))
  })

  it('avisa cuando el catálogo de productos del filtro se cortó', async () => {
    mocks.productos.mockResolvedValue({ data: Array.from({ length: 501 }, (_, i) => ({ id: `p-${i}`, nombre: `Producto ${i}`, sku: null })), error: null })
    abrir()
    fireEvent.mouseDown(await screen.findByLabelText('Producto'))
    expect(await screen.findByText(/Hay más de 500 productos/)).toBeInTheDocument()
  })
  it('el ingreso que recibió una orden muestra «Orden N» enlazado a esa orden, y el común no', async () => {
    mocks.useIngresos.mockReturnValue({
      filas: [{ ...FILAS[0], orden_compra_id: '44444444-4444-4444-4444-444444444414', orden_numero: 14 }, { ...FILAS[1], orden_compra_id: null, orden_numero: null }],
      total: 2, hayError: false, cargando: false, recargar: vi.fn(),
    })
    abrir()
    const enlace = await screen.findByRole('link', { name: 'Orden 14' })
    expect(enlace).toHaveAttribute('href', '/stock/ordenes-compra?orden=44444444-4444-4444-4444-444444444414')
    expect(screen.getAllByRole('link', { name: /^Orden \d+$/ })).toHaveLength(1)
  })
})
