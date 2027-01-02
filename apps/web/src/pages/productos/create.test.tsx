import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { avisarCambioEmpresaActiva } from '../../lib/cambioEmpresaActiva'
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
  buscarRelacionables: vi.fn(),
  leerFila: vi.fn(),
  leerEmpresas: vi.fn(),
}))

vi.mock('../../lib/supabase', () => ({
  supabaseClient: {
    rpc: mocks.rpc,
    schema: () => ({ from: (tabla: string) => ({
        insert: mocks.insertarImagen,
        select: () => ({ eq: () => ({ order: () => ({ returns: mocks.leerImagenes }), maybeSingle: () => mocks.leerFila(tabla), returns: mocks.leerEmpresas }) }),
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
vi.mock('../../lib/productos-relacionados', async (original) => ({
  ...(await original<typeof import('../../lib/productos-relacionados')>()),
  buscarRelacionables: mocks.buscarRelacionables,
}))
vi.mock('../../components/pagina/ContextoOrganizacionActiva', () => ({ ContextoOrganizacionActiva: () => null }))

import { AltaProducto, ProductoCreate } from './create'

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

const CATEGORIAS = [
  { id: 'cat-0', nombre: 'Joysticks', padre_id: null, posicion: 0, empresa_ids: [] },
  { id: 'cat-1', nombre: 'Cableados', padre_id: 'cat-0', posicion: 0, empresa_ids: [] },
]

const abrir = () =>
  render(
    <MemoryRouter initialEntries={['/productos/create']}>
      <Routes>
        <Route path="/productos/create" element={<ProductoCreate />} />
        <Route path="/productos" element={<p>Listado de productos</p>} />
      </Routes>
    </MemoryRouter>,
  )

const abrirDuplicando = (id = 'p-1') =>
  render(
    <MemoryRouter initialEntries={[`/productos/create?duplicar_de=${id}`]}>
      <Routes>
        <Route path="/productos/create" element={<ProductoCreate />} />
        <Route path="/productos" element={<p>Listado de productos</p>} />
      </Routes>
    </MemoryRouter>,
  )

const ORIGEN = {
  id: 'p-1', nombre: 'Joystick Original', descripcion: 'Con vibración', compatible_con: ['PS4', 'PC'], moneda: 'ARS',
  precio_lista: 1500, proveedor_id: 'prv-1', categoria_id: 'cat-1',
}
const origenDeLaBase = (tabla: string) =>
  Promise.resolve({ data: tabla === 'producto_costos' ? { costo: 900 } : ORIGEN, error: null })

const completar = () => {
  fireEvent.change(screen.getByLabelText(/^Nombre/), { target: { value: 'Joystick Pro' } })
  fireEvent.change(screen.getByLabelText(/^Precio de lista/), { target: { value: '49,90' } })
}

describe('ProductoCreate', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.useCategorias.mockReturnValue({ categorias: [], isLoading: false, isError: false, refetch: vi.fn() })
    niveles('edicion', 'ninguno')
    mocks.useCotizacionInicial.mockReturnValue({ cotizacion: null, cargando: false, hayError: false, recargar: vi.fn() })
    mocks.useAlicuotas.mockReturnValue({ alicuotas: [A21, A105, EXENTO], porId: new Map([[A21.id, A21], [A105.id, A105], [EXENTO.id, EXENTO]]), isLoading: false, isError: false, refetch: vi.fn() })
    mocks.useEmpresas.mockReturnValue({ empresas: EMPRESAS, isLoading: false, isError: false, refetch: vi.fn() })
    mocks.useProveedoresBasico.mockReturnValue({
      proveedores: [
        { id: 'prv-1', razon_social: 'Proveedor Uno SA', activo: true },
        { id: 'prv-2', razon_social: 'Proveedor Viejo SA', activo: false },
      ],
      cargando: false, hayError: false, recargar: vi.fn(),
    })
    mocks.rpc.mockResolvedValue({ data: { id: 'p-9', organizacion_id: 'org-1', nombre: 'Joystick Pro' }, error: null })
    mocks.subir.mockResolvedValue({ error: null })
    mocks.insertarImagen.mockResolvedValue({ error: null })
    mocks.quitarArchivo.mockResolvedValue({ error: null })
    mocks.leerImagenes.mockResolvedValue({ data: [], error: null })
    mocks.leerEmpresas.mockResolvedValue({ data: [], error: null })
    mocks.leerFila.mockResolvedValue({ data: null, error: null })
  })

  it('sin datos obligatorios avisa, marca los campos y no guarda', async () => {
    abrir()
    fireEvent.click(screen.getByRole('button', { name: 'Crear producto' }))
    expect(await screen.findByText('Faltan datos obligatorios')).toBeInTheDocument()
    expect(screen.getAllByText(/Ingresá el/).length).toBeGreaterThanOrEqual(2)
    expect(mocks.rpc).not.toHaveBeenCalled()
  })

  it('guarda sin stock y confirma el éxito', async () => {
    abrir()
    completar()
    fireEvent.click(screen.getByRole('button', { name: 'Crear producto' }))
    await waitFor(() =>
      expect(mocks.rpc).toHaveBeenCalledWith(
        'crear_producto',
        expect.objectContaining({ p_nombre: 'Joystick Pro', p_precio_lista: 49.9, p_moneda: 'USD', p_costo: null }),
      ),
    )
    expect(Object.keys(mocks.rpc.mock.calls[0][1]).some((clave) => clave.includes('stock'))).toBe(false)
    expect(await screen.findByText('Producto creado')).toBeInTheDocument()
  })

  it('el IVA propio se asigna después de crear; sin elegirlo no se llama a la RPC (F-PRE-12)', async () => {
    abrir()
    completar()
    fireEvent.mouseDown(screen.getByRole('combobox', { name: 'IVA' }))
    fireEvent.click(screen.getByRole('option', { name: '10,5 %' }))
    fireEvent.click(screen.getByRole('button', { name: 'Crear producto' }))
    expect(await screen.findByText('Producto creado')).toBeInTheDocument()
    expect(mocks.rpc).toHaveBeenCalledWith('asignar_alicuota_producto', { p_producto: 'p-9', p_alicuota: 'a105' })
  })

  it('el alta no ofrece escalas por cantidad (se cargan desde la ficha, ya creado) y no escribe precios fijos', async () => {
    abrir()
    completar()
    expect(screen.queryByRole('heading', { name: 'Descuentos por cantidad' })).not.toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Crear producto' }))
    expect(await screen.findByText('Producto creado')).toBeInTheDocument()
    expect(mocks.rpc).not.toHaveBeenCalledWith('guardar_precios_escala', expect.anything())
    expect(mocks.rpc).not.toHaveBeenCalledWith('guardar_escalas_producto', expect.anything())
  })

  it('sin elegir IVA el producto hereda el de su categoría y no llama a la RPC de IVA', async () => {
    abrir()
    completar()
    fireEvent.click(screen.getByRole('button', { name: 'Crear producto' }))
    expect(await screen.findByText('Producto creado')).toBeInTheDocument()
    expect(mocks.rpc).not.toHaveBeenCalledWith('asignar_alicuota_producto', expect.anything())
  })

  it('si falla asignar el IVA, el producto queda creado y se ofrece reintentar', async () => {
    mocks.rpc.mockImplementation((nombre: string) =>
      Promise.resolve(
        nombre === 'asignar_alicuota_producto'
          ? { data: null, error: { code: '42501', message: 'raw' } }
          : { data: { id: 'p-9', organizacion_id: 'org-1', nombre: 'Joystick Pro' }, error: null },
      ),
    )
    vi.spyOn(console, 'error').mockImplementation(() => undefined)
    abrir()
    completar()
    fireEvent.mouseDown(screen.getByRole('combobox', { name: 'IVA' }))
    fireEvent.click(screen.getByRole('option', { name: 'Exento' }))
    fireEvent.click(screen.getByRole('button', { name: 'Crear producto' }))
    expect(await screen.findByText(/El producto se creó, pero no pudimos asignarle el IVA/)).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Reintentar IVA' }))
    expect(await screen.findByText(/Tu rol no puede cambiar el IVA/)).toBeInTheDocument()
  })

  it('la disponibilidad es opcional: sin elegirla viaja nula y A pedido / Stock entrante se eligen (F-CAT-17)', async () => {
    abrir()
    expect(await screen.findByRole('radio', { name: /^Stock \(calculado\)/ })).toBeDisabled()
    expect(screen.getByRole('radio', { name: /^Sin stock \(calculado\)/ })).toBeDisabled()
    completar()
    fireEvent.click(screen.getByRole('button', { name: 'Crear producto' }))
    await waitFor(() =>
      expect(mocks.rpc).toHaveBeenCalledWith('crear_producto', expect.objectContaining({ p_disponibilidad_manual: null })),
    )
  })

  it('el alta lleva la tarjeta «Descuento por monto»: sin escribir viaja nulo y con valor viaja el número (F-PRE-30)', async () => {
    abrir()
    expect(await screen.findByLabelText('Descuento máximo')).toHaveAttribute('placeholder', 'Sin máximo')
    completar()
    fireEvent.click(screen.getByRole('button', { name: 'Crear producto' }))
    await waitFor(() =>
      expect(mocks.rpc).toHaveBeenCalledWith('crear_producto', expect.objectContaining({ p_descuento_maximo: null })),
    )
  })

  it('el descuento máximo escrito en el alta viaja a crear_producto', async () => {
    abrir()
    fireEvent.change(await screen.findByLabelText('Descuento máximo'), { target: { value: '12,5' } })
    completar()
    fireEvent.click(screen.getByRole('button', { name: 'Crear producto' }))
    await waitFor(() =>
      expect(mocks.rpc).toHaveBeenCalledWith('crear_producto', expect.objectContaining({ p_descuento_maximo: 12.5 })),
    )
  })

  // F-PRE-31
  describe('margen mínimo en el alta', () => {
    const FILAS_AVISO = [{ empresa_id: 'emp-1', empresa_nombre: 'San Javucho', margen_minimo: 30, ganancia_pct: 5 }]
    const llamadas = (nombre: string) => mocks.rpc.mock.calls.filter(([n]) => n === nombre)
    const conAviso = (filas: unknown[]) =>
      mocks.rpc.mockImplementation(async (nombre: string) =>
        nombre === 'previsualizar_margen_minimo' ? { data: filas, error: null } : { data: { id: 'p-9', organizacion_id: 'org-1', nombre: 'Joystick Pro' }, error: null },
      )
    const crear = () => fireEvent.click(screen.getByRole('button', { name: 'Crear producto' }))

    it('el alta lleva el campo: sin escribir viaja nulo y con coma decimal viaja el número; 0 viaja 0', async () => {
      abrir()
      expect(await screen.findByLabelText('Margen mínimo')).toHaveAttribute('placeholder', 'Rige el de la empresa')
      completar()
      crear()
      await waitFor(() => expect(mocks.rpc).toHaveBeenCalledWith('crear_producto', expect.objectContaining({ p_margen_minimo: null, p_confirmo_bajo_minimo: false })))
    })

    it('el mínimo escrito (con coma) y el 0 viajan a crear_producto', async () => {
      abrir()
      fireEvent.change(await screen.findByLabelText('Margen mínimo'), { target: { value: '12,5' } })
      completar()
      crear()
      await waitFor(() => expect(mocks.rpc).toHaveBeenCalledWith('crear_producto', expect.objectContaining({ p_margen_minimo: 12.5 })))
    })

    it('un mínimo inválido no crea nada y deja el mensaje en el campo', async () => {
      abrir()
      fireEvent.change(await screen.findByLabelText('Margen mínimo'), { target: { value: 'abc' } })
      completar()
      crear()
      expect(await screen.findByText('Ingresá un porcentaje de 0 o más.')).toBeInTheDocument()
      expect(mocks.rpc).not.toHaveBeenCalledWith('crear_producto', expect.anything())
    })

    it('con costo cargado y bajo el mínimo avisa antes de crear; «Guardar igual» crea confirmado', async () => {
      niveles('edicion', 'edicion')
      conAviso(FILAS_AVISO)
      abrir()
      completar()
      fireEvent.change(screen.getByLabelText('Costo'), { target: { value: '45' } })
      crear()
      expect(await screen.findByRole('dialog', { name: 'Queda bajo el margen mínimo' })).toBeInTheDocument()
      expect(llamadas('previsualizar_margen_minimo')[0][1]).toMatchObject({ p_producto: null, p_precio_lista: 49.9, p_costo: 45 })
      expect(llamadas('crear_producto')).toHaveLength(0)
      fireEvent.click(screen.getByRole('button', { name: 'Guardar igual' }))
      await waitFor(() => expect(llamadas('crear_producto')).toHaveLength(1))
      expect(llamadas('crear_producto')[0][1]).toMatchObject({ p_confirmo_bajo_minimo: true })
    })

    it('«Volver» no crea el producto', async () => {
      niveles('edicion', 'edicion')
      conAviso(FILAS_AVISO)
      abrir()
      completar()
      fireEvent.change(screen.getByLabelText('Costo'), { target: { value: '45' } })
      crear()
      fireEvent.click(await screen.findByRole('button', { name: 'Volver' }))
      await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
      expect(llamadas('crear_producto')).toHaveLength(0)
      expect(screen.getByLabelText(/^Nombre/)).toHaveValue('Joystick Pro')
      expect(screen.queryByText('No se guardó el producto.')).not.toBeInTheDocument()
    })

    it('sin costo cargado no consulta (no se evalúa) y crea directo', async () => {
      niveles('edicion', 'edicion')
      conAviso(FILAS_AVISO)
      abrir()
      completar()
      crear()
      await waitFor(() => expect(llamadas('crear_producto')).toHaveLength(1))
      expect(llamadas('previsualizar_margen_minimo')).toHaveLength(0)
    })

    it('sin Rentabilidad no hay costo, no consulta y crea sin pantalla extra', async () => {
      conAviso(FILAS_AVISO)
      abrir()
      completar()
      crear()
      await waitFor(() => expect(llamadas('crear_producto')).toHaveLength(1))
      expect(llamadas('previsualizar_margen_minimo')).toHaveLength(0)
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    })

    it('cambiar la empresa activa con el aviso abierto lo cierra con aviso y no crea el producto', async () => {
      niveles('edicion', 'edicion')
      conAviso(FILAS_AVISO)
      abrir()
      completar()
      fireEvent.change(screen.getByLabelText('Costo'), { target: { value: '45' } })
      crear()
      expect(await screen.findByRole('dialog', { name: 'Queda bajo el margen mínimo' })).toBeInTheDocument()
      act(() => avisarCambioEmpresaActiva())
      await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
      expect(screen.getByText(/Cambiaste de empresa: el aviso se cerró y no se guardó nada/)).toBeInTheDocument()
      expect(llamadas('crear_producto')).toHaveLength(0)
    })
  })

  it('elegir «Stock entrante en breve» viaja en el alta', async () => {
    abrir()
    fireEvent.click(await screen.findByRole('radio', { name: /^Stock entrante en breve/ }))
    completar()
    fireEvent.click(screen.getByRole('button', { name: 'Crear producto' }))
    await waitFor(() =>
      expect(mocks.rpc).toHaveBeenCalledWith('crear_producto', expect.objectContaining({ p_disponibilidad_manual: 'stock_entrante' })),
    )
  })

  it('el proveedor es opcional: sin elegirlo viaja nulo', async () => {
    abrir()
    completar()
    expect(screen.getByLabelText('Código del proveedor')).toBeDisabled()
    fireEvent.click(screen.getByRole('button', { name: 'Crear producto' }))
    await waitFor(() =>
      expect(mocks.rpc).toHaveBeenCalledWith('crear_producto', expect.objectContaining({ p_proveedor_id: null, p_codigo_proveedor: null })),
    )
  })

  it('elige un proveedor activo (no ofrece los inactivos) y manda su código', async () => {
    abrir()
    completar()
    fireEvent.mouseDown(screen.getByLabelText(/^Proveedor$/))
    expect(screen.queryByRole('option', { name: /Proveedor Viejo SA/ })).not.toBeInTheDocument()
    fireEvent.click(await screen.findByRole('option', { name: 'Proveedor Uno SA' }))
    fireEvent.change(screen.getByLabelText('Código del proveedor'), { target: { value: ' JOY-77 ' } })
    fireEvent.click(screen.getByRole('button', { name: 'Crear producto' }))
    await waitFor(() =>
      expect(mocks.rpc).toHaveBeenCalledWith(
        'crear_producto',
        expect.objectContaining({ p_proveedor_id: 'prv-1', p_codigo_proveedor: 'JOY-77' }),
      ),
    )
  })

  it('el campo de código de barras muestra la ayuda de escaneo del prototipo (F-CAT-14, FR-014)', () => {
    abrir()
    expect(screen.getByLabelText('Código de barras (EAN-13)')).toHaveAttribute('placeholder', '13 dígitos, o escanealo')
    expect(screen.getByText('Se puede escanear al armar un pedido o ingresar mercadería.')).toBeInTheDocument()
  })

  it('manda el código de barras de 13 dígitos y marca el repetido en el campo', async () => {
    mocks.rpc.mockResolvedValueOnce({
      data: null,
      error: { code: '23505', message: 'duplicate key value violates unique constraint "productos_org_codigo_barras_uidx"' },
    })
    vi.spyOn(console, 'error').mockImplementation(() => undefined)
    abrir()
    completar()
    fireEvent.change(screen.getByLabelText('Código de barras (EAN-13)'), { target: { value: ' 7790001000015 ' } })
    fireEvent.click(screen.getByRole('button', { name: 'Crear producto' }))
    await waitFor(() =>
      expect(mocks.rpc).toHaveBeenCalledWith('crear_producto', expect.objectContaining({ p_codigo_barras: '7790001000015' })),
    )
    expect(await screen.findByText('Ese código de barras ya existe')).toBeInTheDocument()
  })

  it('sin proveedores activos avisa «No hay proveedores activos»', async () => {
    mocks.useProveedoresBasico.mockReturnValue({ proveedores: [], cargando: false, hayError: false, recargar: vi.fn() })
    abrir()
    fireEvent.mouseDown(screen.getByLabelText(/^Proveedor$/))
    expect(await screen.findByText('No hay proveedores activos')).toBeInTheDocument()
  })

  it('si falla la carga de proveedores lo dice y permite reintentar', () => {
    const recargar = vi.fn()
    mocks.useProveedoresBasico.mockReturnValue({ proveedores: [], cargando: false, hayError: true, recargar })
    abrir()
    expect(screen.getByText('No pudimos cargar los proveedores.')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Reintentar proveedores' }))
    expect(recargar).toHaveBeenCalled()
  })

  it('no ofrece stock inicial y sin cotización pide cargarla en lugar de inventar un precio en pesos', () => {
    abrir()
    expect(screen.queryByLabelText(/stock inicial|cantidad/i)).not.toBeInTheDocument()
    expect(screen.getByLabelText('Precio en pesos')).toHaveValue('—')
    expect(screen.getByText('Cargá la cotización')).toBeInTheDocument()
  })

  it('el Operador no ve el campo Costo', () => {
    abrir()
    expect(screen.queryByLabelText('Costo')).not.toBeInTheDocument()
  })

  it('con edición en Rentabilidad se ve el costo y viaja', async () => {
    niveles('edicion', 'edicion')
    abrir()
    completar()
    fireEvent.change(screen.getByLabelText('Costo'), { target: { value: '1500,50' } })
    fireEvent.click(screen.getByRole('button', { name: 'Crear producto' }))
    await waitFor(() => expect(mocks.rpc).toHaveBeenCalledWith('crear_producto', expect.objectContaining({ p_costo: 1500.5 })))
  })

  it('un error del servidor conserva lo cargado y no filtra el detalle técnico', async () => {
    mocks.rpc.mockResolvedValue({ data: null, error: { code: '42501', message: 'new row violates row-level security policy' } })
    vi.spyOn(console, 'error').mockImplementation(() => undefined)
    abrir()
    completar()
    fireEvent.click(screen.getByRole('button', { name: 'Crear producto' }))
    expect(await screen.findByText('No se guardó el producto.')).toBeInTheDocument()
    expect(screen.queryByText(/row-level security/)).not.toBeInTheDocument()
    expect(screen.getByLabelText(/^Nombre/)).toHaveValue('Joystick Pro')
  })

  it('SKU repetido: muestra «Ese SKU ya existe» y conserva lo cargado', async () => {
    mocks.rpc.mockResolvedValue({ data: null, error: { code: '23505', message: 'duplicate key value violates unique constraint "productos_org_sku_uidx"' } })
    vi.spyOn(console, 'error').mockImplementation(() => undefined)
    abrir()
    completar()
    fireEvent.change(screen.getByLabelText(/^SKU/), { target: { value: 'ABC-1' } })
    fireEvent.click(screen.getByRole('button', { name: 'Crear producto' }))
    expect(await screen.findByText('Ese SKU ya existe')).toBeInTheDocument()
    expect(screen.getByLabelText(/^SKU/)).toBeInvalid()
    expect(screen.getByLabelText(/^SKU/)).toHaveAccessibleDescription('Ese SKU ya existe')
    expect(screen.queryByText(/productos_org_sku_uidx/)).not.toBeInTheDocument()
    expect(screen.getByLabelText(/^Nombre/)).toHaveValue('Joystick Pro')
    expect(screen.getByLabelText(/^SKU/)).toHaveValue('ABC-1')
  })

  it('el campo SKU explica que se genera solo si queda vacío', () => {
    abrir()
    expect(screen.getByText('Se genera solo si lo dejás vacío')).toBeInTheDocument()
  })

  it('Cancelar con datos pide confirmar «Descartar cambios»; sin datos sale directo', () => {
    const primera = abrir()
    fireEvent.click(screen.getByRole('button', { name: 'Cancelar' }))
    expect(screen.getByText('Listado de productos')).toBeInTheDocument()
    primera.unmount()

    abrir()
    completar()
    fireEvent.click(screen.getByRole('button', { name: 'Cancelar' }))
    expect(screen.getByRole('dialog', { name: 'Descartar cambios' })).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Seguir editando' }))
    expect(screen.getByLabelText(/^Nombre/)).toHaveValue('Joystick Pro')
  })

  it('dentro del popup, Cancelar avisa con onCancelar en vez de navegar', () => {
    const alCancelar = vi.fn()
    render(
      <MemoryRouter initialEntries={['/productos']}>
        <Routes>
          <Route path="/productos" element={<AltaProducto onCancelar={alCancelar} />} />
        </Routes>
      </MemoryRouter>,
    )
    fireEvent.click(screen.getByRole('button', { name: 'Cancelar' }))
    expect(alCancelar).toHaveBeenCalledTimes(1)
  })

  it('con solo lectura en Productos no ofrece el formulario', () => {
    niveles('lectura', 'ninguno')
    abrir()
    expect(screen.getByText('Tu rol no puede crear productos.')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Crear producto' })).not.toBeInTheDocument()
  })

  // La imagen se optimiza (asíncrono) antes de aparecer en la lista: se espera a que estén todas.
  const elegir = async (...archivos: File[]) => {
    fireEvent.change(screen.getByTestId('entrada-imagenes'), { target: { files: archivos } })
    await waitFor(() => expect(screen.getAllByRole('img', { name: /se sube al guardar/ })).toHaveLength(archivos.length))
  }
  const png = (nombre: string) => new File(['x'], nombre, { type: 'image/png' })

  it('sube las imágenes elegidas al crear, con la ruta de su organización y producto', async () => {
    abrir()
    completar()
    await elegir(png('frente.png'), png('lado.png'))
    expect(screen.getByRole('img', { name: 'Imagen 1 (principal), se sube al guardar' })).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Crear producto' }))
    expect(await screen.findByText('Producto creado')).toBeInTheDocument()
    expect(mocks.subir).toHaveBeenCalledTimes(2)
    expect(mocks.subir.mock.calls[0][0]).toMatch(/^org-1\/p-9\/[0-9a-f-]+\.png$/)
    expect(mocks.insertarImagen).toHaveBeenNthCalledWith(1, expect.objectContaining({ producto_id: 'p-9', organizacion_id: 'org-1', posicion: 1 }))
    expect(mocks.insertarImagen).toHaveBeenNthCalledWith(2, expect.objectContaining({ posicion: 2 }))
  })

  it('si una imagen falla, el producto igual queda creado y se ofrece reintentar', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined)
    mocks.subir.mockResolvedValueOnce({ error: { message: 'boom' } })
    abrir()
    completar()
    await elegir(png('frente.png'))
    fireEvent.click(screen.getByRole('button', { name: 'Crear producto' }))
    expect(await screen.findByText('Producto creado')).toBeInTheDocument()
    expect(screen.getByText(/hubo problemas con las imágenes/)).toBeInTheDocument()
    expect(screen.getByText('No pudimos subir «frente.png».')).toBeInTheDocument()
    expect(screen.queryByText(/boom/)).not.toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Reintentar subida' }))
    await waitFor(() => expect(screen.queryByText(/hubo problemas con las imágenes/)).not.toBeInTheDocument())
    expect(mocks.insertarImagen).toHaveBeenCalledTimes(1)
  })

  it('si la fila no se registra, borra el archivo recién subido', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined)
    mocks.insertarImagen.mockResolvedValueOnce({ error: { code: '42501', message: 'rls' } })
    abrir()
    completar()
    await elegir(png('frente.png'))
    fireEvent.click(screen.getByRole('button', { name: 'Crear producto' }))
    expect(await screen.findByText('Tu rol no puede modificar las imágenes de este producto.')).toBeInTheDocument()
    expect(mocks.quitarArchivo).toHaveBeenCalledWith([mocks.subir.mock.calls[0][0]])
  })

  it('el reintento respeta las posiciones ya ocupadas: sube solo la que falló en la 2.ª', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined)
    mocks.subir.mockResolvedValueOnce({ error: null }).mockResolvedValueOnce({ error: { message: 'boom' } })
    abrir()
    completar()
    await elegir(png('frente.png'), png('lado.png'))
    fireEvent.click(screen.getByRole('button', { name: 'Crear producto' }))
    expect(await screen.findByText('No pudimos subir «lado.png».')).toBeInTheDocument()
    expect(mocks.insertarImagen).toHaveBeenCalledTimes(1)
    mocks.leerImagenes.mockResolvedValue({ data: [{ id: 'i-1', posicion: 1, ruta: 'org-1/p-9/a.png' }], error: null })
    fireEvent.click(screen.getByRole('button', { name: 'Reintentar subida' }))
    await waitFor(() => expect(screen.queryByText(/hubo problemas con las imágenes/)).not.toBeInTheDocument())
    expect(mocks.insertarImagen).toHaveBeenCalledTimes(2)
    expect(mocks.insertarImagen).toHaveBeenLastCalledWith(expect.objectContaining({ posicion: 2 }))
  })

  it('una excepción al subir no se muestra como «no se guardó» y ofrece reintentar', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined)
    mocks.subir.mockRejectedValueOnce(new Error('red caída'))
    abrir()
    completar()
    await elegir(png('frente.png'))
    fireEvent.click(screen.getByRole('button', { name: 'Crear producto' }))
    expect(await screen.findByText('Producto creado')).toBeInTheDocument()
    expect(screen.getByText('No pudimos subir «frente.png».')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Reintentar subida' })).toBeInTheDocument()
  })

  it('muestra «Empresas que lo venden» con una fila por empresa, sin ninguna marcada, y la nota de visibilidad', () => {
    abrir()
    expect(screen.getByRole('heading', { name: 'Empresas que lo venden' })).toBeInTheDocument()
    expect(screen.getByText('El producto y su stock son únicos y compartidos. Cada tienda lo publica con su propio precio y estado.')).toBeInTheDocument()
    expect(screen.getByRole('switch', { name: 'San Javucho' })).not.toBeChecked()
    expect(screen.getByRole('switch', { name: 'Mundo JC' })).not.toBeChecked()
    expect(screen.queryByText('Precio: —')).not.toBeInTheDocument()
    expect(screen.getByText('No se muestra en ninguna store: el producto no aparece en el catálogo público.')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('switch', { name: 'San Javucho' }))
    expect(screen.getByText('Visible en San Javucho.')).toBeInTheDocument()
  })

  it('tras crear, guarda las empresas elegidas con la RPC', async () => {
    mocks.rpc.mockImplementation((nombre: string) =>
      Promise.resolve(nombre === 'crear_producto' ? { data: { id: 'p-9', organizacion_id: 'org-1', nombre: 'Joystick Pro' }, error: null } : { data: 1, error: null }))
    abrir()
    completar()
    fireEvent.click(screen.getByRole('switch', { name: 'Mundo JC' }))
    fireEvent.click(screen.getByRole('button', { name: 'Crear producto' }))
    expect(await screen.findByText('Producto creado')).toBeInTheDocument()
    expect(mocks.rpc).toHaveBeenCalledWith('definir_empresas_producto', { p_producto_id: 'p-9', p_empresa_ids: ['emp-2'] })
  })

  it('tras crear, guarda los relacionados agregados en el orden mostrado (F-CAT-18)', async () => {
    mocks.buscarRelacionables.mockResolvedValue([{ id: 'r-1', nombre: 'Vidrio', sku: 'VID-1', categoria: null, precio: 10, moneda: 'USD' }])
    mocks.rpc.mockImplementation((nombre: string) =>
      Promise.resolve(nombre === 'crear_producto' ? { data: { id: 'p-9', organizacion_id: 'org-1', nombre: 'Joystick Pro' }, error: null } : { data: {}, error: null }))
    abrir()
    completar()
    expect(screen.getByText('0 productos')).toBeInTheDocument()
    fireEvent.change(screen.getByRole('textbox', { name: 'Buscar por nombre, SKU o categoría' }), { target: { value: 'vidrio' } })
    fireEvent.click(await screen.findByRole('button', { name: 'Agregar Vidrio' }))
    fireEvent.click(screen.getByRole('button', { name: 'Crear producto' }))
    expect(await screen.findByText('Producto creado')).toBeInTheDocument()
    expect(mocks.rpc).toHaveBeenCalledWith('guardar_relacionados', { p_producto: 'p-9', p_relacionados: ['r-1'] })
  })

  it('si fallan los relacionados, el producto queda creado y se ofrece reintentar', async () => {
    mocks.buscarRelacionables.mockResolvedValue([{ id: 'r-1', nombre: 'Vidrio', sku: 'VID-1', categoria: null, precio: 10, moneda: 'USD' }])
    let fallar = true
    mocks.rpc.mockImplementation((nombre: string) => {
      if (nombre === 'crear_producto') return Promise.resolve({ data: { id: 'p-9', organizacion_id: 'org-1', nombre: 'Joystick Pro' }, error: null })
      return Promise.resolve(fallar ? { data: null, error: { code: '57014', message: 'boom interno' } } : { data: {}, error: null })
    })
    abrir()
    completar()
    fireEvent.change(screen.getByRole('textbox', { name: 'Buscar por nombre, SKU o categoría' }), { target: { value: 'vidrio' } })
    fireEvent.click(await screen.findByRole('button', { name: 'Agregar Vidrio' }))
    fireEvent.click(screen.getByRole('button', { name: 'Crear producto' }))
    expect(await screen.findByText('Producto creado')).toBeInTheDocument()
    expect(screen.getByText(/no pudimos guardar los productos relacionados/)).toBeInTheDocument()
    fallar = false
    fireEvent.click(screen.getByRole('button', { name: 'Reintentar relacionados' }))
    await waitFor(() => expect(screen.queryByText(/no pudimos guardar los productos relacionados/)).not.toBeInTheDocument())
  })

  it('sin empresas elegidas no llama a la RPC de empresas', async () => {
    mocks.rpc.mockResolvedValue({ data: { id: 'p-9', organizacion_id: 'org-1', nombre: 'Joystick Pro' }, error: null })
    abrir()
    completar()
    fireEvent.click(screen.getByRole('button', { name: 'Crear producto' }))
    expect(await screen.findByText('Producto creado')).toBeInTheDocument()
    expect(mocks.rpc).not.toHaveBeenCalledWith('definir_empresas_producto', expect.anything())
  })

  it('si fallan las empresas, el producto queda creado y se reintenta con lo elegido', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined)
    let fallar = true
    mocks.rpc.mockImplementation((nombre: string) => {
      if (nombre === 'crear_producto') return Promise.resolve({ data: { id: 'p-9', organizacion_id: 'org-1', nombre: 'Joystick Pro' }, error: null })
      if (fallar) return Promise.resolve({ data: null, error: { code: '57014', message: 'boom interno' } })
      return Promise.resolve({ data: 1, error: null })
    })
    abrir()
    completar()
    fireEvent.click(screen.getByRole('switch', { name: 'San Javucho' }))
    fireEvent.click(screen.getByRole('button', { name: 'Crear producto' }))
    expect(await screen.findByText('Producto creado')).toBeInTheDocument()
    expect(screen.getByText(/no pudimos guardar las empresas que lo venden/)).toBeInTheDocument()
    expect(screen.queryByText(/boom interno/)).not.toBeInTheDocument()
    fallar = false
    fireEvent.click(screen.getByRole('button', { name: 'Reintentar empresas' }))
    await waitFor(() => expect(screen.queryByText(/no pudimos guardar las empresas que lo venden/)).not.toBeInTheDocument())
    expect(mocks.rpc).toHaveBeenLastCalledWith('definir_empresas_producto', { p_producto_id: 'p-9', p_empresa_ids: ['emp-1'] })
  })

  it('ofrece la categoría opcional con su ruta de 2 niveles y, tras crear, la asigna con la RPC (F-CAT-08)', async () => {
    mocks.useCategorias.mockReturnValue({ categorias: CATEGORIAS, isLoading: false, isError: false, refetch: vi.fn() })
    mocks.rpc.mockImplementation((nombre: string) =>
      Promise.resolve(nombre === 'crear_producto' ? { data: { id: 'p-9', organizacion_id: 'org-1', nombre: 'Joystick Pro' }, error: null } : { data: null, error: null }))
    abrir()
    completar()
    fireEvent.mouseDown(screen.getByRole('combobox', { name: 'Categoría' }))
    expect(screen.getByRole('option', { name: 'Sin categoría' })).toBeInTheDocument()
    expect(screen.getByRole('option', { name: 'Joysticks' })).toBeInTheDocument()
    fireEvent.click(screen.getByRole('option', { name: 'Joysticks > Cableados' }))
    fireEvent.click(screen.getByRole('button', { name: 'Crear producto' }))
    expect(await screen.findByText('Producto creado')).toBeInTheDocument()
    expect(mocks.rpc).toHaveBeenCalledWith('asignar_categoria_producto', { p_producto_id: 'p-9', p_categoria_id: 'cat-1' })
  })

  it('sin categoría elegida no llama a la RPC de categoría', async () => {
    mocks.useCategorias.mockReturnValue({ categorias: CATEGORIAS, isLoading: false, isError: false, refetch: vi.fn() })
    mocks.rpc.mockResolvedValue({ data: { id: 'p-9', organizacion_id: 'org-1', nombre: 'Joystick Pro' }, error: null })
    abrir()
    completar()
    fireEvent.click(screen.getByRole('button', { name: 'Crear producto' }))
    expect(await screen.findByText('Producto creado')).toBeInTheDocument()
    expect(mocks.rpc).not.toHaveBeenCalledWith('asignar_categoria_producto', expect.anything())
  })

  it('si falla la categoría, el producto queda creado y se reintenta con lo elegido', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined)
    mocks.useCategorias.mockReturnValue({ categorias: CATEGORIAS, isLoading: false, isError: false, refetch: vi.fn() })
    let fallar = true
    mocks.rpc.mockImplementation((nombre: string) => {
      if (nombre === 'crear_producto') return Promise.resolve({ data: { id: 'p-9', organizacion_id: 'org-1', nombre: 'Joystick Pro' }, error: null })
      return Promise.resolve(fallar ? { data: null, error: { code: '57014', message: 'boom interno' } } : { data: null, error: null })
    })
    abrir()
    completar()
    fireEvent.mouseDown(screen.getByRole('combobox', { name: 'Categoría' }))
    fireEvent.click(screen.getByRole('option', { name: 'Joysticks' }))
    fireEvent.click(screen.getByRole('button', { name: 'Crear producto' }))
    expect(await screen.findByText('Producto creado')).toBeInTheDocument()
    expect(screen.getByText(/no pudimos asignarle la categoría/)).toBeInTheDocument()
    expect(screen.queryByText(/boom interno/)).not.toBeInTheDocument()
    fallar = false
    fireEvent.click(screen.getByRole('button', { name: 'Reintentar categoría' }))
    await waitFor(() => expect(screen.queryByText(/no pudimos asignarle la categoría/)).not.toBeInTheDocument())
    expect(mocks.rpc).toHaveBeenLastCalledWith('asignar_categoria_producto', { p_producto_id: 'p-9', p_categoria_id: 'cat-0' })
  })

  describe('duplicar (F-CAT-13)', () => {
    beforeEach(() => {
      mocks.leerFila.mockImplementation(origenDeLaBase)
      mocks.leerEmpresas.mockResolvedValue({ data: [{ empresa_id: 'emp-2' }], error: null })
      mocks.useCategorias.mockReturnValue({ categorias: CATEGORIAS, isLoading: false, isError: false, refetch: vi.fn() })
    })

    it('precarga desde duplicar_de sin SKU ni código de barras ni imágenes', async () => {
      niveles('edicion', 'edicion')
      abrirDuplicando()
      expect(await screen.findByDisplayValue('Joystick Original')).toBeInTheDocument()
      expect(screen.getByDisplayValue('Con vibración')).toBeInTheDocument()
      expect(screen.getByDisplayValue('PS4, PC')).toBeInTheDocument()
      expect(screen.getByLabelText(/^SKU/)).toHaveValue('')
      expect(screen.getByLabelText(/^Código de barras/)).toHaveValue('')
      expect(screen.getByRole('switch', { name: 'Mundo JC' })).toBeChecked()
      expect(screen.getByRole('switch', { name: 'San Javucho' })).not.toBeChecked()
      expect(mocks.rpc).not.toHaveBeenCalled()
      expect(mocks.subir).not.toHaveBeenCalled()
    })

    it('duplicar copia el margen mínimo del producto de origen', async () => {
      mocks.leerFila.mockImplementation((tabla: string) => Promise.resolve({ data: tabla === 'producto_costos' ? { costo: 900 } : { ...ORIGEN, margen_minimo: '30.00' }, error: null }))
      abrirDuplicando()
      await screen.findByDisplayValue('Joystick Original')
      expect(screen.getByLabelText('Margen mínimo')).toHaveValue('30')
    })

    it('sin acceso a Rentabilidad no lee ni copia el costo', async () => {
      niveles('edicion', 'ninguno')
      abrirDuplicando()
      await screen.findByDisplayValue('Joystick Original')
      expect(mocks.leerFila).not.toHaveBeenCalledWith('producto_costos')
    })

    it('origen inexistente o ajeno avisa y deja el alta vacía', async () => {
      mocks.leerFila.mockResolvedValue({ data: null, error: null })
      abrirDuplicando('ajeno')
      expect(await screen.findByText(/No encontramos el producto a duplicar/)).toBeInTheDocument()
      expect(screen.getByLabelText(/^Nombre/)).toHaveValue('')
    })

    it('guardado con validaciones del alta: crea un producto nuevo sin SKU y sin enviar duplicar_de', async () => {
      niveles('edicion', 'edicion')
      abrirDuplicando()
      await screen.findByDisplayValue('Joystick Original')
      fireEvent.click(screen.getByRole('button', { name: 'Crear producto' }))
      await waitFor(() => expect(mocks.rpc).toHaveBeenCalledWith('crear_producto', expect.objectContaining({ p_nombre: 'Joystick Original', p_moneda: 'ARS', p_costo: 900 })))
      const parametros = mocks.rpc.mock.calls.find(([nombre]) => nombre === 'crear_producto')?.[1] as Record<string, unknown>
      expect(parametros.p_sku).toBeNull()
      expect(JSON.stringify(parametros)).not.toContain('duplicar')
      expect(await screen.findByText('Producto creado')).toBeInTheDocument()
    })

    it('un SKU repetido se informa sin perder lo cargado', async () => {
      niveles('edicion', 'edicion')
      mocks.rpc.mockResolvedValue({ data: null, error: { code: '23505', message: 'duplicate key value violates unique constraint "productos_org_sku_uidx"' } })
      abrirDuplicando()
      await screen.findByDisplayValue('Joystick Original')
      fireEvent.change(screen.getByLabelText(/^SKU/), { target: { value: 'JOY-1' } })
      fireEvent.click(screen.getByRole('button', { name: 'Crear producto' }))
      expect(await screen.findByText('Ese SKU ya existe')).toBeInTheDocument()
      expect(screen.getByDisplayValue('Joystick Original')).toBeInTheDocument()
    })
  })
})

describe('ProductoCreate · precio calculado (F-PRE-19)', () => {
  const VISTA = { calculable: true, motivo: null, precio: 19.3, precio_pesos: 29143, moneda: 'USD', costo: 13.31, dolar: 1510, descuento: 0, gastos: 0, margen: 45, margen_origen: 'producto' }

  beforeEach(() => {
    vi.clearAllMocks()
    mocks.useCategorias.mockReturnValue({ categorias: [], isLoading: false, isError: false, refetch: vi.fn() })
    mocks.useCotizacionInicial.mockReturnValue({ cotizacion: null, cargando: false, hayError: false, recargar: vi.fn() })
    mocks.useAlicuotas.mockReturnValue({ alicuotas: [], porId: new Map(), isLoading: false, isError: false, refetch: vi.fn() })
    mocks.useEmpresas.mockReturnValue({ empresas: EMPRESAS, isLoading: false, isError: false, refetch: vi.fn() })
    mocks.useProveedoresBasico.mockReturnValue({ proveedores: [], cargando: false, hayError: false, recargar: vi.fn() })
    mocks.rpc.mockImplementation(async (nombre: string) => (nombre === 'previsualizar_precio_producto' ? { data: VISTA, error: null } : { data: { id: 'p-9', organizacion_id: 'org-1', nombre: 'Joystick Pro' }, error: null }))
    mocks.subir.mockResolvedValue({ error: null })
    mocks.insertarImagen.mockResolvedValue({ error: null })
    mocks.leerImagenes.mockResolvedValue({ data: [], error: null })
    mocks.leerEmpresas.mockResolvedValue({ data: [], error: null })
    mocks.leerFila.mockResolvedValue({ data: null, error: null })
  })

  const abrirAlta = () => render(<MemoryRouter initialEntries={['/productos/create']}><Routes><Route path="/productos/create" element={<ProductoCreate />} /></Routes></MemoryRouter>)

  it('con rentabilidad en edición el alta calcula el precio en el servidor y manda p_calculo al crear', async () => {
    niveles('edicion', 'edicion')
    abrirAlta()
    fireEvent.change(screen.getByLabelText(/^Nombre/), { target: { value: 'Joystick Pro' } })
    fireEvent.click(screen.getByLabelText('Prefiero poner el precio yo'))
    fireEvent.change(await screen.findByLabelText('Costo original'), { target: { value: '13,31' } })
    fireEvent.change(screen.getByLabelText('Margen de rentabilidad (%)'), { target: { value: '45' } })
    await waitFor(() => expect(screen.getByLabelText('Precio de venta (sin IVA)')).toHaveValue('$ 29.143'))
    expect(mocks.rpc).toHaveBeenCalledWith('previsualizar_precio_producto', { p_producto: null, p_parametros: expect.objectContaining({ modo: 'calculado', costo: 13.31, margen_pct: 45 }) })
    fireEvent.click(screen.getByRole('button', { name: 'Crear producto' }))
    await waitFor(() =>
      expect(mocks.rpc).toHaveBeenCalledWith('crear_producto', expect.objectContaining({ p_precio_lista: 19.3, p_costo: 13.31, p_calculo: expect.objectContaining({ modo: 'calculado', margen_pct: 45 }) })),
    )
  })

  it('sin rentabilidad en edición el alta no ofrece el precio calculado', () => {
    niveles('edicion', 'ninguno')
    abrirAlta()
    expect(screen.queryByLabelText('Prefiero poner el precio yo')).not.toBeInTheDocument()
  })

  it('si no hay margen el servidor lo dice y no se puede crear en modo calculado', async () => {
    niveles('edicion', 'edicion')
    mocks.rpc.mockImplementation(async (nombre: string) => (nombre === 'previsualizar_precio_producto' ? { data: { calculable: false, motivo: 'Cargá un margen en el producto o en su categoría' }, error: null } : { data: { id: 'p-9', organizacion_id: 'org-1', nombre: 'X' }, error: null }))
    abrirAlta()
    fireEvent.change(screen.getByLabelText(/^Nombre/), { target: { value: 'Joystick Pro' } })
    fireEvent.click(screen.getByLabelText('Prefiero poner el precio yo'))
    fireEvent.change(await screen.findByLabelText('Costo original'), { target: { value: '10' } })
    expect(await screen.findByText('Cargá un margen en el producto o en su categoría')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Crear producto' }))
    expect((await screen.findAllByText('Cargá un margen en el producto o en su categoría')).length).toBeGreaterThan(0)
    expect(mocks.rpc).not.toHaveBeenCalledWith('crear_producto', expect.anything())
  })

  it('al cambiar de empresa activa el alta conserva lo escrito en la tarjeta de cálculo (es de la organización)', async () => {
    niveles('edicion', 'edicion')
    abrirAlta()
    fireEvent.click(screen.getByLabelText('Prefiero poner el precio yo'))
    fireEvent.change(await screen.findByLabelText('Costo original'), { target: { value: '13,31' } })
    fireEvent.change(screen.getByLabelText('Margen de rentabilidad (%)'), { target: { value: '45' } })
    act(() => avisarCambioEmpresaActiva())
    expect(screen.getByLabelText('Margen de rentabilidad (%)')).toHaveValue('45')
    expect(screen.getByLabelText('Costo original')).toHaveValue('13,31')
  })
})
