import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { avisarCambioEmpresaActiva } from '../../lib/cambioEmpresaActiva'
import { MemoryRouter, Route, Routes } from 'react-router'
import { beforeEach, describe, expect, it, vi } from 'vitest'

// Tests de INTEGRACIÓN de la pantalla (varios campos + RPC + esperas). Con la suite shardeada el default de
// 5 s quedaba justo y daba falsos rojos (timeouts) en PRs que no tocaban esta pantalla. Se sube el timeout del
// archivo y las lecturas de campos que dependen de datos async usan `findBy*`.
vi.setConfig({ testTimeout: 20000 })

const mocks = vi.hoisted(() => ({
  useCategorias: vi.fn(),
  rpc: vi.fn(),
  producto: vi.fn(),
  costo: vi.fn(),
  calculo: vi.fn(),
  imagenes: vi.fn(),
  insertarImagen: vi.fn(),
  eliminarImagen: vi.fn(),
  firmar: vi.fn(),
  subir: vi.fn(),
  quitarArchivo: vi.fn(),
  useNivelSeccion: vi.fn(),
  useProveedoresBasico: vi.fn(),
  useCotizacionInicial: vi.fn(),
  useEmpresas: vi.fn(),
  useAlicuotas: vi.fn(),
  empresasProducto: vi.fn(),
  disponibilidad: vi.fn(),
  relacionados: vi.fn(),
  variantes: vi.fn(),
  usePreciosPropios: vi.fn(),
}))

vi.mock('../../lib/supabase', () => ({
  supabaseClient: {
    rpc: mocks.rpc,
    from: (tabla: string) => ({ select: () => ({ eq: () => ({ maybeSingle: mocks.disponibilidad, order: () => ({ returns: tabla === 'v_producto_variantes' ? mocks.variantes : mocks.relacionados }) }) }) }),
    schema: () => ({
      from: (tabla: string) => ({
        select: () => ({
          eq: () =>
            tabla === 'producto_imagenes'
              ? { order: () => ({ returns: mocks.imagenes }), returns: mocks.imagenes }
              : tabla === 'producto_empresa'
                ? { returns: mocks.empresasProducto }
                : { maybeSingle: tabla === 'productos' ? mocks.producto : tabla === 'producto_precio_calculo' ? mocks.calculo : mocks.costo },
        }),
        insert: mocks.insertarImagen,
        delete: () => ({ eq: () => ({ select: mocks.eliminarImagen }) }),
      }),
    }),
    storage: { from: () => ({ createSignedUrls: mocks.firmar, upload: mocks.subir, remove: mocks.quitarArchivo }) },
  },
}))
vi.mock('../../components/productos/EscalasCantidad', () => ({
  EscalasCantidad: ({ productoId, costo }: { productoId: string; costo: string | null }) => (
    <div data-testid="escalas-cantidad" data-producto={productoId} data-costo={costo ?? ''} />
  ),
}))
vi.mock('../../hooks/useNivelSeccion', () => ({ useNivelSeccion: mocks.useNivelSeccion }))
vi.mock('../../hooks/useCategorias', () => ({ useCategorias: mocks.useCategorias }))
vi.mock('../../hooks/useProveedoresBasico', () => ({ useProveedoresBasico: mocks.useProveedoresBasico }))
vi.mock('../../hooks/useCotizacionInicial', () => ({ useCotizacionInicial: mocks.useCotizacionInicial }))
vi.mock('../../hooks/useAlicuotas', () => ({ useAlicuotas: mocks.useAlicuotas }))
vi.mock('../../hooks/useEmpresas', () => ({ useEmpresas: mocks.useEmpresas }))
// El bloque «Precio propio por empresa» (F-PRE-08) tiene su propio test; acá solo se comprueba que se monta.
vi.mock('../../hooks/usePreciosPropios', () => ({ usePreciosPropios: mocks.usePreciosPropios }))
vi.mock('../../components/pagina/ContextoOrganizacionActiva', () => ({ ContextoOrganizacionActiva: () => null }))
// La sección «Proveedores del producto» se prueba aparte (ProveedoresDelProducto.test.tsx): acá solo se verifica cómo se monta.
vi.mock('../../components/productos/ProveedoresDelProducto', () => ({
  ProveedoresDelProducto: (props: { productoId: string; moneda: string; puedeEditar: boolean; veCosto: boolean; editaCosto: boolean; onCambiado?: () => void }) => (
    <section
      aria-label="Proveedores del producto"
      data-producto={props.productoId}
      data-moneda={props.moneda}
      data-puede-editar={String(props.puedeEditar)}
      data-ve-costo={String(props.veCosto)}
      data-edita-costo={String(props.editaCosto)}
    >
      <button type="button" onClick={() => props.onCambiado?.()}>Simular cambio de proveedores</button>
    </section>
  ),
}))

import { ProductoEdit } from './edit'

const niveles = (productos: string, rentabilidad: string) =>
  mocks.useNivelSeccion.mockImplementation((seccion: string) => ({
    nivel: seccion === 'productos' ? productos : rentabilidad,
    isLoading: false,
  }))

const A21 = { id: 'a21', nombre: '21 %', porcentaje: 21, exento: false }
const A105 = { id: 'a105', nombre: '10,5 %', porcentaje: 10.5, exento: false }
const EXENTO = { id: 'ex', nombre: 'Exento', porcentaje: 0, exento: true }

const CATEGORIAS = [
  { id: 'cat-0', nombre: 'Joysticks', padre_id: null, posicion: 0, empresa_ids: [] },
  { id: 'cat-1', nombre: 'Cableados', padre_id: 'cat-0', posicion: 0, empresa_ids: [] },
]

const PRODUCTO = {
  id: 'p-1', organizacion_id: 'org-1', nombre: 'Joystick', descripcion: null, sku: 'JOY-1', compatible_con: ['PS5'],
  moneda: 'USD', precio_lista: 49.9, activo: true, updated_at: '2026-01-01T10:00:00.123456+00:00',
  proveedor_id: 'prv-2', codigo_proveedor: 'VIEJO-1', codigo_barras: '7790001000015', categoria_id: 'cat-1', alicuota_iva_id: null,
}

const abrir = () =>
  render(
    <MemoryRouter initialEntries={['/productos/p-1/edit']}>
      <Routes>
        <Route path="/productos/:id/edit" element={<ProductoEdit />} />
        <Route path="/" element={<p>Inicio</p>} />
      </Routes>
    </MemoryRouter>,
  )

describe('ProductoEdit', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.useCategorias.mockReturnValue({ categorias: CATEGORIAS, isLoading: false, isError: false, refetch: vi.fn() })
    vi.spyOn(console, 'error').mockImplementation(() => undefined)
    niveles('edicion', 'edicion')
    mocks.producto.mockResolvedValue({ data: PRODUCTO, error: null })
    mocks.useCotizacionInicial.mockReturnValue({ cotizacion: null, cargando: false, hayError: false, recargar: vi.fn() })
    mocks.useProveedoresBasico.mockReturnValue({
      proveedores: [
        { id: 'prv-1', razon_social: 'Proveedor Uno SA', activo: true },
        { id: 'prv-2', razon_social: 'Proveedor Viejo SA', activo: false },
      ],
      cargando: false, hayError: false, recargar: vi.fn(),
    })
    mocks.costo.mockResolvedValue({ data: { costo: 20 }, error: null })
    mocks.calculo.mockResolvedValue({ data: null, error: null })
    mocks.useAlicuotas.mockReturnValue({ alicuotas: [A21, A105, EXENTO], porId: new Map([[A21.id, A21], [A105.id, A105], [EXENTO.id, EXENTO]]), isLoading: false, isError: false, refetch: vi.fn() })
    mocks.useEmpresas.mockReturnValue({
      empresas: [{ id: 'emp-1', nombre: 'San Javucho', activa: true }, { id: 'emp-2', nombre: 'Mundo JC', activa: true }],
      isLoading: false, isError: false, refetch: vi.fn(),
    })
    mocks.empresasProducto.mockResolvedValue({ data: [{ empresa_id: 'emp-1' }], error: null })
    mocks.disponibilidad.mockResolvedValue({ data: { disponibilidad: 'sin_stock' }, error: null })
    mocks.relacionados.mockResolvedValue({ data: [], error: null })
    mocks.variantes.mockResolvedValue({ data: [], error: null })
    mocks.usePreciosPropios.mockReturnValue({
      precios: [], netos: new Map(), cargando: false, hayError: false, fijar: vi.fn(), quitar: vi.fn(),
    })
    mocks.rpc.mockResolvedValue({ data: PRODUCTO, error: null })
    mocks.imagenes.mockResolvedValue({ data: [], error: null })
    mocks.firmar.mockResolvedValue({ data: [], error: null })
    mocks.subir.mockResolvedValue({ error: null })
    mocks.quitarArchivo.mockResolvedValue({ error: null })
    mocks.insertarImagen.mockResolvedValue({ error: null })
    mocks.eliminarImagen.mockResolvedValue({ data: [{ id: 'i-1' }], error: null })
  })

  it('carga el producto y guarda con el updated_at leído (persistencia)', async () => {
    abrir()
    const nombre = await screen.findByLabelText(/^Nombre/)
    expect(nombre).toHaveValue('Joystick')
    expect(screen.getByLabelText('Costo')).toHaveValue('20')
    fireEvent.change(nombre, { target: { value: 'Joystick Pro' } })
    fireEvent.change(screen.getByLabelText(/^Precio de lista/), { target: { value: '59,90' } })
    fireEvent.click(screen.getByRole('button', { name: 'Guardar cambios' }))
    await waitFor(() =>
      expect(mocks.rpc).toHaveBeenCalledWith(
        'actualizar_producto',
        expect.objectContaining({
          p_id: 'p-1', p_actualizado_en: PRODUCTO.updated_at, p_nombre: 'Joystick Pro', p_precio_lista: 59.9, p_costo: 20,
        }),
      ),
    )
    expect(await screen.findByText('Producto guardado')).toBeInTheDocument()
  })

  it('monta «Proveedores del producto» con el producto, su moneda y los permisos, y un cambio recarga la ficha', async () => {
    abrir()
    const seccion = await screen.findByRole('region', { name: 'Proveedores del producto' })
    expect(seccion).toHaveAttribute('data-producto', 'p-1')
    expect(seccion).toHaveAttribute('data-moneda', PRODUCTO.moneda)
    expect(seccion).toHaveAttribute('data-puede-editar', 'true')
    expect(seccion).toHaveAttribute('data-ve-costo', 'true')
    expect(seccion).toHaveAttribute('data-edita-costo', 'true')
    const lecturasAntes = mocks.producto.mock.calls.length
    fireEvent.click(screen.getByRole('button', { name: 'Simular cambio de proveedores' }))
    await waitFor(() => expect(mocks.producto.mock.calls.length).toBe(lecturasAntes + 1))
  })

  it('al cambiar solo el stock de una variante, manda solo esa fila con lo que se leyó y no toca el producto (F-CAT-15)', async () => {
    mocks.variantes.mockResolvedValue({
      data: [
        { id: 'v1', nombre: 'Negro', codigo: 'JOY-N', codigo_barras: null, activa: true, stock: 4 },
        { id: 'v2', nombre: 'Blanco', codigo: 'JOY-B', codigo_barras: null, activa: true, stock: 3 },
      ],
      error: null,
    })
    abrir()
    const stock = await screen.findByLabelText('Stock de la variante 1')
    expect(stock).toHaveValue(4)
    fireEvent.change(stock, { target: { value: '9' } })
    fireEvent.click(screen.getByRole('button', { name: 'Guardar cambios' }))
    await waitFor(() => expect(mocks.rpc).toHaveBeenCalledWith('guardar_variantes_producto', expect.anything()))
    const llamada = mocks.rpc.mock.calls.find(([nombre]) => nombre === 'guardar_variantes_producto')
    const variantes = (llamada?.[1] as { p_variantes: Array<Record<string, unknown>> }).p_variantes
    expect(variantes[0]).toMatchObject({ id: 'v1', stock: 9, stock_leido: 4 })
    // Blanco no se tocó: su stock no viaja, así que la base no puede interpretarlo como un conteo que pise un movimiento ajeno.
    expect(variantes[1]).toMatchObject({ id: 'v2' })
    expect(variantes[1]).not.toHaveProperty('stock')
    expect(mocks.rpc).not.toHaveBeenCalledWith('actualizar_producto', expect.anything())
  })

  it('conserva el proveedor desactivado ya asignado y reenvía proveedor y código al guardar', async () => {
    abrir()
    expect(await screen.findByLabelText(/^Proveedor$/)).toHaveValue('Proveedor Viejo SA (inactivo)')
    expect(await screen.findByLabelText('Código del proveedor')).toHaveValue('VIEJO-1')
    fireEvent.change(screen.getByLabelText(/^Nombre/), { target: { value: 'Joystick Pro' } })
    fireEvent.click(screen.getByRole('button', { name: 'Guardar cambios' }))
    await waitFor(() =>
      expect(mocks.rpc).toHaveBeenCalledWith(
        'actualizar_producto',
        expect.objectContaining({ p_proveedor_id: 'prv-2', p_codigo_proveedor: 'VIEJO-1' }),
      ),
    )
  })

  it('muestra el código de barras y lo reenvía al guardar', async () => {
    abrir()
    const campo = await screen.findByLabelText('Código de barras (EAN-13)')
    expect(campo).toHaveValue('7790001000015')
    fireEvent.click(screen.getByRole('button', { name: 'Guardar cambios' }))
    await waitFor(() =>
      expect(mocks.rpc).toHaveBeenCalledWith(
        'actualizar_producto',
        expect.objectContaining({ p_codigo_barras: '7790001000015', p_cambiar_codigo_barras: true }),
      ),
    )
  })

  it('muestra la disponibilidad calculada y reenvía la elección manual al guardar (F-CAT-17)', async () => {
    abrir()
    const sinStock = await screen.findByRole('radio', { name: /^Sin stock/ })
    expect(sinStock).toBeChecked()
    expect(sinStock).toBeDisabled()
    expect(screen.getByRole('radio', { name: /^Stock \(calculado\)/ })).toBeDisabled()
    fireEvent.click(screen.getByRole('radio', { name: /^A pedido/ }))
    expect(screen.getByText('Se consigue bajo pedido.')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Guardar cambios' }))
    await waitFor(() =>
      expect(mocks.rpc).toHaveBeenCalledWith(
        'actualizar_producto',
        expect.objectContaining({ p_disponibilidad_manual: 'a_pedido', p_cambiar_disponibilidad: true }),
      ),
    )
  })

  it('quitar la elección manual de disponibilidad viaja nulo (vuelve a la calculada)', async () => {
    mocks.producto.mockResolvedValue({ data: { ...PRODUCTO, disponibilidad_manual: 'stock_entrante' }, error: null })
    abrir()
    expect(await screen.findByRole('radio', { name: /^Stock entrante en breve/ })).toBeChecked()
    fireEvent.click(screen.getByRole('button', { name: 'Quitar la elección manual' }))
    expect(screen.getByRole('radio', { name: /^Sin stock/ })).toBeChecked()
    fireEvent.click(screen.getByRole('button', { name: 'Guardar cambios' }))
    await waitFor(() =>
      expect(mocks.rpc).toHaveBeenCalledWith(
        'actualizar_producto',
        expect.objectContaining({ p_disponibilidad_manual: null, p_cambiar_disponibilidad: true }),
      ),
    )
  })

  // F-PRE-30
  it('reenvía el descuento máximo guardado (15)', async () => {
    mocks.producto.mockResolvedValue({ data: { ...PRODUCTO, descuento_maximo: '15.00' }, error: null })
    abrir()
    expect(await screen.findByLabelText('Descuento máximo')).toHaveValue('15')
    fireEvent.click(screen.getByRole('button', { name: 'Guardar cambios' }))
    await waitFor(() =>
      expect(mocks.rpc).toHaveBeenCalledWith('actualizar_producto', expect.objectContaining({ p_descuento_maximo: 15, p_cambiar_descuento_maximo: true })),
    )
  })

  it('un 0 viaja 0 (no admite descuento)', async () => {
    mocks.producto.mockResolvedValue({ data: { ...PRODUCTO, descuento_maximo: '15.00' }, error: null })
    abrir()
    const campo = await screen.findByLabelText('Descuento máximo')
    fireEvent.change(campo, { target: { value: '0' } })
    fireEvent.click(screen.getByRole('button', { name: 'Guardar cambios' }))
    await waitFor(() =>
      expect(mocks.rpc).toHaveBeenCalledWith('actualizar_producto', expect.objectContaining({ p_descuento_maximo: 0, p_cambiar_descuento_maximo: true })),
    )
  })

  it('vaciar el descuento máximo viaja nulo (sin máximo)', async () => {
    mocks.producto.mockResolvedValue({ data: { ...PRODUCTO, descuento_maximo: '15.00' }, error: null })
    abrir()
    const campo = await screen.findByLabelText('Descuento máximo')
    fireEvent.change(campo, { target: { value: '' } })
    fireEvent.click(screen.getByRole('button', { name: 'Guardar cambios' }))
    await waitFor(() =>
      expect(mocks.rpc).toHaveBeenCalledWith('actualizar_producto', expect.objectContaining({ p_descuento_maximo: null, p_cambiar_descuento_maximo: true })),
    )
  })

  it('cambiar de empresa activa no altera ni recarga el descuento máximo: es del producto (Principio VIII)', async () => {
    mocks.producto.mockResolvedValue({ data: { ...PRODUCTO, descuento_maximo: '15.00' }, error: null })
    const vista = abrir()
    expect(await screen.findByLabelText('Descuento máximo')).toHaveValue('15')
    const lecturas = mocks.producto.mock.calls.length
    mocks.useEmpresas.mockReturnValue({
      empresas: [{ id: 'emp-2', nombre: 'Mundo JC', activa: true }],
      isLoading: false, isError: false, refetch: vi.fn(),
    })
    vista.rerender(
      <MemoryRouter initialEntries={['/productos/p-1/edit']}>
        <Routes>
          <Route path="/productos/:id/edit" element={<ProductoEdit />} />
        </Routes>
      </MemoryRouter>,
    )
    expect(screen.getByLabelText('Descuento máximo')).toHaveValue('15')
    expect(mocks.producto.mock.calls.length).toBe(lecturas)
  })

  // F-PRE-31
  describe('margen mínimo del producto', () => {
    const FILAS_AVISO = [{ empresa_id: 'emp-1', empresa_nombre: 'San Javucho', margen_minimo: 30, ganancia_pct: 12.5 }]
    const rpcConAviso = (filas: unknown[] | { error: { code: string } }) =>
      mocks.rpc.mockImplementation(async (nombre: string) => {
        if (nombre === 'previsualizar_margen_minimo') return Array.isArray(filas) ? { data: filas, error: null } : { data: null, error: filas.error }
        return { data: PRODUCTO, error: null }
      })
    const llamadas = (nombre: string) => mocks.rpc.mock.calls.filter(([n]) => n === nombre)
    const guardar = () => fireEvent.click(screen.getByRole('button', { name: 'Guardar cambios' }))

    it('muestra el valor guardado, el vacío y el 0 sin confundirlos', async () => {
      mocks.producto.mockResolvedValue({ data: { ...PRODUCTO, margen_minimo: '30.00' }, error: null })
      const vista = abrir()
      expect(await screen.findByLabelText('Margen mínimo')).toHaveValue('30')
      vista.unmount()
      mocks.producto.mockResolvedValue({ data: { ...PRODUCTO, margen_minimo: 0 }, error: null })
      const cero = abrir()
      expect(await screen.findByLabelText('Margen mínimo')).toHaveValue('0')
      cero.unmount()
      mocks.producto.mockResolvedValue({ data: { ...PRODUCTO, margen_minimo: null }, error: null })
      abrir()
      expect(await screen.findByLabelText('Margen mínimo')).toHaveValue('')
    })

    it('reenvía el mínimo y pide cambiarlo; vaciarlo viaja nulo y 0 viaja 0', async () => {
      mocks.producto.mockResolvedValue({ data: { ...PRODUCTO, margen_minimo: '30.00' }, error: null })
      abrir()
      const campo = await screen.findByLabelText('Margen mínimo')
      fireEvent.change(campo, { target: { value: '' } })
      guardar()
      await waitFor(() => expect(mocks.rpc).toHaveBeenCalledWith('actualizar_producto', expect.objectContaining({ p_margen_minimo: null, p_cambiar_margen_minimo: true })))
    })

    it('un mínimo con coma decimal viaja como número', async () => {
      abrir()
      fireEvent.change(await screen.findByLabelText('Margen mínimo'), { target: { value: '12,5' } })
      guardar()
      await waitFor(() => expect(mocks.rpc).toHaveBeenCalledWith('actualizar_producto', expect.objectContaining({ p_margen_minimo: 12.5 })))
    })

    it('un mínimo inválido no viaja y deja el mensaje en el campo', async () => {
      abrir()
      fireEvent.change(await screen.findByLabelText('Margen mínimo'), { target: { value: '-1' } })
      guardar()
      expect(await screen.findByText('Ingresá un porcentaje de 0 o más.')).toBeInTheDocument()
      expect(mocks.rpc).not.toHaveBeenCalledWith('actualizar_producto', expect.anything())
    })

    it('con solo lectura en Productos el mínimo se ve pero no se escribe', async () => {
      niveles('lectura', 'ninguno')
      mocks.producto.mockResolvedValue({ data: { ...PRODUCTO, margen_minimo: '30.00' }, error: null })
      abrir()
      const campo = await screen.findByLabelText('Margen mínimo')
      expect(campo).toBeDisabled()
      expect(campo).toHaveValue('30')
    })

    it('cambiar de empresa activa no altera ni recarga el mínimo del producto: es de toda la organización', async () => {
      mocks.producto.mockResolvedValue({ data: { ...PRODUCTO, margen_minimo: '30.00' }, error: null })
      abrir()
      expect(await screen.findByLabelText('Margen mínimo')).toHaveValue('30')
      const lecturas = mocks.producto.mock.calls.length
      act(() => avisarCambioEmpresaActiva())
      expect(screen.getByLabelText('Margen mínimo')).toHaveValue('30')
      expect(mocks.producto.mock.calls.length).toBe(lecturas)
    })

    it('cambiar precio, costo o mínimo y quedar bajo el mínimo muestra «Queda bajo el margen mínimo» antes de guardar', async () => {
      rpcConAviso(FILAS_AVISO)
      abrir()
      fireEvent.change(await screen.findByLabelText(/^Precio de lista/), { target: { value: '21' } })
      guardar()
      const dialogo = await screen.findByRole('dialog', { name: 'Queda bajo el margen mínimo' })
      expect(within(dialogo).getByText(/San Javucho/)).toBeInTheDocument()
      expect(within(dialogo).getByText(/mínimo 30 %, ganancia que queda 12,5 %/)).toBeInTheDocument()
      expect(llamadas('previsualizar_margen_minimo')[0][1]).toEqual({
        p_producto: 'p-1', p_precio_lista: 21, p_costo: 20, p_moneda: 'USD', p_margen_minimo: null, p_cambiar_margen_minimo: true,
      })
      expect(llamadas('actualizar_producto')).toHaveLength(0)
    })

    it('«Guardar igual» guarda con la confirmación y muestra el éxito', async () => {
      rpcConAviso(FILAS_AVISO)
      abrir()
      fireEvent.change(await screen.findByLabelText('Costo'), { target: { value: '90' } })
      guardar()
      fireEvent.click(await screen.findByRole('button', { name: 'Guardar igual' }))
      await waitFor(() => expect(llamadas('actualizar_producto')).toHaveLength(1))
      expect(llamadas('actualizar_producto')[0][1]).toMatchObject({ p_costo: 90, p_confirmo_bajo_minimo: true })
      expect(await screen.findByText('Producto guardado')).toBeInTheDocument()
    })

    it('«Volver» no guarda nada, no muestra error y conserva lo escrito', async () => {
      rpcConAviso(FILAS_AVISO)
      abrir()
      fireEvent.change(await screen.findByLabelText('Margen mínimo'), { target: { value: '50' } })
      guardar()
      fireEvent.click(await screen.findByRole('button', { name: 'Volver' }))
      await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
      expect(llamadas('actualizar_producto')).toHaveLength(0)
      expect(screen.queryByText('No se guardó el producto.')).not.toBeInTheDocument()
      expect(screen.queryByText('Producto guardado')).not.toBeInTheDocument()
      expect(screen.getByLabelText('Margen mínimo')).toHaveValue('50')
      expect(screen.getByRole('button', { name: 'Guardar cambios' })).toBeEnabled()
    })

    it('guardar solo el nombre no consulta ni avisa', async () => {
      rpcConAviso(FILAS_AVISO)
      abrir()
      fireEvent.change(await screen.findByLabelText(/^Nombre/), { target: { value: 'Joystick Pro' } })
      guardar()
      await waitFor(() => expect(llamadas('actualizar_producto')).toHaveLength(1))
      expect(llamadas('previsualizar_margen_minimo')).toHaveLength(0)
      expect(llamadas('actualizar_producto')[0][1]).toMatchObject({ p_confirmo_bajo_minimo: false })
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    })

    it('sin la sección Rentabilidad no llama a la consulta y guarda sin pantalla extra', async () => {
      niveles('edicion', 'ninguno')
      rpcConAviso(FILAS_AVISO)
      abrir()
      fireEvent.change(await screen.findByLabelText(/^Precio de lista/), { target: { value: '21' } })
      guardar()
      await waitFor(() => expect(llamadas('actualizar_producto')).toHaveLength(1))
      expect(llamadas('previsualizar_margen_minimo')).toHaveLength(0)
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    })

    it('nunca bloquea: si la consulta da 42501 o falla, guarda igual', async () => {
      rpcConAviso({ error: { code: '42501' } })
      abrir()
      fireEvent.change(await screen.findByLabelText(/^Precio de lista/), { target: { value: '21' } })
      guardar()
      await waitFor(() => expect(llamadas('actualizar_producto')).toHaveLength(1))
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    })

    it('si cambia la empresa activa con el aviso abierto, se cierra con aviso y no guarda', async () => {
      rpcConAviso(FILAS_AVISO)
      abrir()
      fireEvent.change(await screen.findByLabelText(/^Precio de lista/), { target: { value: '21' } })
      guardar()
      expect(await screen.findByRole('dialog', { name: 'Queda bajo el margen mínimo' })).toBeInTheDocument()
      act(() => avisarCambioEmpresaActiva())
      await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
      expect(screen.getByText(/Cambiaste de empresa: el aviso se cerró y no se guardó nada/)).toBeInTheDocument()
      expect(llamadas('actualizar_producto')).toHaveLength(0)
    })
  })

  it('un descuento máximo inválido no viaja y deja el mensaje en el campo', async () => {
    abrir()
    fireEvent.change(await screen.findByLabelText('Descuento máximo'), { target: { value: '101' } })
    fireEvent.click(screen.getByRole('button', { name: 'Guardar cambios' }))
    expect(await screen.findByText('Ingresá un porcentaje entre 0 y 100.')).toBeInTheDocument()
    expect(mocks.rpc).not.toHaveBeenCalledWith('actualizar_producto', expect.anything())
  })

  it('con solo lectura en Productos el descuento máximo se ve pero no se escribe', async () => {
    niveles('lectura', 'ninguno')
    mocks.producto.mockResolvedValue({ data: { ...PRODUCTO, descuento_maximo: '15.00' }, error: null })
    abrir()
    const campo = await screen.findByLabelText('Descuento máximo')
    expect(campo).toBeDisabled()
    expect(campo).toHaveValue('15')
  })

  it('con solo lectura en Productos la disponibilidad se ve pero no se elige', async () => {
    niveles('lectura', 'ninguno')
    abrir()
    expect(await screen.findByRole('radio', { name: /^A pedido/ })).toBeDisabled()
    expect(screen.queryByRole('button', { name: 'Quitar la elección manual' })).not.toBeInTheDocument()
  })

  it('vaciar el código de barras viaja nulo', async () => {
    abrir()
    fireEvent.change(await screen.findByLabelText('Código de barras (EAN-13)'), { target: { value: '' } })
    fireEvent.click(screen.getByRole('button', { name: 'Guardar cambios' }))
    await waitFor(() =>
      expect(mocks.rpc).toHaveBeenCalledWith('actualizar_producto', expect.objectContaining({ p_codigo_barras: null })),
    )
  })

  it('un código de barras que no tiene 13 dígitos no se envía', async () => {
    abrir()
    fireEvent.change(await screen.findByLabelText('Código de barras (EAN-13)'), { target: { value: '123' } })
    fireEvent.click(screen.getByRole('button', { name: 'Guardar cambios' }))
    expect(await screen.findByText('Ingresá 13 dígitos, sin espacios ni guiones.')).toBeInTheDocument()
    expect(mocks.rpc).not.toHaveBeenCalledWith('actualizar_producto', expect.anything())
  })

  it('quitar el proveedor borra el código y viaja nulo', async () => {
    abrir()
    const selector = await screen.findByLabelText(/^Proveedor$/)
    fireEvent.change(selector, { target: { value: '' } })
    expect(selector).toHaveValue('')
    expect(await screen.findByLabelText('Código del proveedor')).toHaveValue('')
    expect(await screen.findByLabelText('Código del proveedor')).toBeDisabled()
    fireEvent.click(screen.getByRole('button', { name: 'Guardar cambios' }))
    await waitFor(() =>
      expect(mocks.rpc).toHaveBeenCalledWith(
        'actualizar_producto',
        expect.objectContaining({ p_proveedor_id: null, p_codigo_proveedor: null }),
      ),
    )
  })

  it('con cambios sin guardar, cancelar pide «Descartar cambios»', async () => {
    abrir()
    fireEvent.change(await screen.findByLabelText(/^Nombre/), { target: { value: 'Otro' } })
    fireEvent.click(screen.getByRole('button', { name: 'Cancelar' }))
    expect(await screen.findByRole('dialog', { name: 'Descartar cambios' })).toBeInTheDocument()
  })

  it('ante un conflicto avisa, conserva lo escrito y permite recargar', async () => {
    mocks.rpc.mockResolvedValue({ data: null, error: { code: '40001', message: 'x' } })
    abrir()
    const nombre = await screen.findByLabelText(/^Nombre/)
    fireEvent.change(nombre, { target: { value: 'Mi cambio' } })
    fireEvent.click(screen.getByRole('button', { name: 'Guardar cambios' }))
    expect(await screen.findByText(/Otra persona modificó este producto/)).toBeInTheDocument()
    expect(screen.getByLabelText(/^Nombre/)).toHaveValue('Mi cambio')
    mocks.producto.mockResolvedValue({ data: { ...PRODUCTO, nombre: 'Del otro', updated_at: '2026-01-02T00:00:00+00:00' }, error: null })
    fireEvent.click(screen.getByRole('button', { name: 'Recargar producto' }))
    await waitFor(() => expect(screen.getByLabelText(/^Nombre/)).toHaveValue('Del otro'))
  })

  it.each([
    ['PT409', 'rentabilidad', /necesitás edición en Rentabilidad/],
    ['22023', 'costo_y_proveedor', /guardá primero el proveedor y después el costo/],
  ])('al guardar, el rechazo %s (%s) del costo y el proveedor se explica y conserva lo escrito', async (code, details, texto) => {
    mocks.rpc.mockResolvedValue({ data: null, error: { code, details, message: 'texto interno' } })
    abrir()
    const nombre = await screen.findByLabelText(/^Nombre/)
    fireEvent.change(nombre, { target: { value: 'Mi cambio' } })
    fireEvent.click(screen.getByRole('button', { name: 'Guardar cambios' }))
    expect((await screen.findAllByText(texto)).length).toBeGreaterThan(0)
    expect(screen.queryByText('texto interno')).not.toBeInTheDocument()
    expect(screen.getByLabelText(/^Nombre/)).toHaveValue('Mi cambio')
  })

  it('sin acceso a Rentabilidad oculta el costo y no lo consulta ni lo envía', async () => {
    niveles('edicion', 'ninguno')
    abrir()
    await screen.findByLabelText(/^Nombre/)
    expect(screen.queryByLabelText('Costo')).not.toBeInTheDocument()
    expect(mocks.costo).not.toHaveBeenCalled()
    fireEvent.change(screen.getByLabelText(/^Nombre/), { target: { value: 'Nuevo' } })
    fireEvent.click(screen.getByRole('button', { name: 'Guardar cambios' }))
    await waitFor(() => expect(mocks.rpc).toHaveBeenCalledWith('actualizar_producto', expect.objectContaining({ p_costo: null, p_borrar_costo: false })))
  })

  it('con lectura en Rentabilidad muestra el costo de solo lectura', async () => {
    niveles('edicion', 'lectura')
    abrir()
    expect(await screen.findByLabelText('Costo')).toBeDisabled()
    fireEvent.change(screen.getByLabelText(/^Nombre/), { target: { value: 'Nuevo' } })
    fireEvent.click(screen.getByRole('button', { name: 'Guardar cambios' }))
    await waitFor(() => expect(mocks.rpc).toHaveBeenCalledWith('actualizar_producto', expect.objectContaining({ p_costo: null })))
  })

  it('la ficha incluye la tarjeta de descuentos por cantidad del producto, con su precio de lista y el costo solo a quien lo ve', async () => {
    abrir()
    const tarjeta = await screen.findByTestId('escalas-cantidad')
    expect(tarjeta).toHaveAttribute('data-producto', 'p-1')
    expect(tarjeta).toHaveAttribute('data-costo', '20')
  })

  it('sin ver costos la tarjeta no recibe el costo', async () => {
    niveles('edicion', 'ninguno')
    abrir()
    expect(await screen.findByTestId('escalas-cantidad')).toHaveAttribute('data-costo', '')
  })

  it('con solo lectura muestra la ficha sin acción de guardar', async () => {
    niveles('lectura', 'ninguno')
    abrir()
    expect(await screen.findByLabelText(/^Nombre/)).toBeDisabled()
    expect(screen.queryByRole('button', { name: 'Guardar cambios' })).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Volver' })).toBeInTheDocument()
  })

  it('un producto inexistente o de otra organización se informa', async () => {
    mocks.producto.mockResolvedValue({ data: null, error: null })
    abrir()
    expect(await screen.findByText('Producto no encontrado')).toBeInTheDocument()
  })

  it('un error de carga permite reintentar', async () => {
    mocks.producto.mockResolvedValueOnce({ data: null, error: { code: 'XX000' } })
    abrir()
    expect(await screen.findByText('No pudimos cargar el producto.', { exact: false })).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Reintentar' }))
    expect(await screen.findByLabelText(/^Nombre/)).toHaveValue('Joystick')
  })

  it('muestra el estado y desactiva con la RPC; recarga la ficha para tomar el updated_at nuevo', async () => {
    abrir()
    await screen.findByLabelText(/^Nombre/)
    expect(screen.getByText('Activo')).toBeInTheDocument()
    mocks.producto.mockResolvedValue({ data: { ...PRODUCTO, activo: false, updated_at: '2026-01-02T10:00:00+00:00' }, error: null })
    fireEvent.click(screen.getByRole('button', { name: 'Desactivar Joystick' }))
    fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Desactivar' }))
    await waitFor(() => expect(mocks.rpc).toHaveBeenCalledWith('cambiar_estado_producto', { p_id: 'p-1', p_activo: false }))
    expect(await screen.findByText('Inactivo')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Activar Joystick' })).toBeInTheDocument()
  })

  it.each([
    ['P0002', 'El producto ya no existe o no pertenece a tu organización.'],
    [undefined, 'No pudimos desactivar el producto. Intentá de nuevo.'],
  ])('si la RPC de estado falla (%s) muestra la alerta en castellano', async (code, mensaje) => {
    abrir()
    await screen.findByLabelText(/^Nombre/)
    mocks.rpc.mockResolvedValue({ data: null, error: { code, message: 'x' } })
    fireEvent.click(screen.getByRole('button', { name: 'Desactivar Joystick' }))
    fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Desactivar' }))
    expect(await screen.findByRole('alert')).toHaveTextContent(mensaje)
    expect(screen.getByText('Activo')).toBeInTheDocument()
  })

  it('con solo lectura muestra el estado pero no la acción de activar/desactivar', async () => {
    niveles('lectura', 'lectura')
    abrir()
    await screen.findByLabelText(/^Nombre/)
    expect(screen.getByText('Activo')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /^(Activar|Desactivar)/ })).not.toBeInTheDocument()
  })

  const IMAGENES = [
    { id: 'i-1', posicion: 1, ruta: 'org-1/p-1/a.png' },
    { id: 'i-2', posicion: 2, ruta: 'org-1/p-1/b.png' },
  ]
  const conImagenes = () => {
    mocks.imagenes.mockResolvedValue({ data: IMAGENES, error: null })
    mocks.firmar.mockResolvedValue({
      data: IMAGENES.map((imagen) => ({ path: imagen.ruta, signedUrl: `https://firmada/${imagen.ruta}`, error: null })),
      error: null,
    })
  }

  it('muestra las imágenes con URL firmada y marca la primera como principal', async () => {
    conImagenes()
    abrir()
    const principal = await screen.findByRole('img', { name: 'Imagen 1 (principal)' })
    expect(principal).toHaveAttribute('src', 'https://firmada/org-1/p-1/a.png')
    expect(screen.getByText('Principal')).toBeInTheDocument()
    expect(mocks.firmar).toHaveBeenCalledWith(['org-1/p-1/a.png', 'org-1/p-1/b.png'], 300)
  })

  it('quitar la principal elimina fila y archivo al guardar y promueve a la siguiente', async () => {
    conImagenes()
    abrir()
    await screen.findByRole('img', { name: 'Imagen 1 (principal)' })
    fireEvent.click(screen.getByRole('button', { name: 'Quitar imagen 1' }))
    expect(screen.getByRole('img', { name: 'Imagen 1 (principal)' })).toHaveAttribute('src', 'https://firmada/org-1/p-1/b.png')
    expect(mocks.eliminarImagen).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole('button', { name: 'Guardar cambios' }))
    expect(await screen.findByText('Producto guardado')).toBeInTheDocument()
    expect(mocks.eliminarImagen).toHaveBeenCalledTimes(1)
    expect(mocks.quitarArchivo).toHaveBeenCalledWith(['org-1/p-1/a.png'])
  })

  it('una imagen nueva toma la primera posición libre', async () => {
    conImagenes()
    mocks.eliminarImagen.mockResolvedValue({ data: [{ id: 'i-1' }], error: null })
    abrir()
    await screen.findByRole('img', { name: 'Imagen 1 (principal)' })
    fireEvent.click(screen.getByRole('button', { name: 'Quitar imagen 1' }))
    fireEvent.change(screen.getByTestId('entrada-imagenes'), { target: { files: [new File(['x'], 'nueva.webp', { type: 'image/webp' })] } })
    await screen.findByRole('img', { name: /se sube al guardar/ })
    fireEvent.click(screen.getByRole('button', { name: 'Guardar cambios' }))
    expect(await screen.findByText('Producto guardado')).toBeInTheDocument()
    expect(mocks.insertarImagen).toHaveBeenCalledWith(expect.objectContaining({ producto_id: 'p-1', organizacion_id: 'org-1', posicion: 1 }))
  })

  it('si no se pudo eliminar la fila no se borra el archivo y se avisa', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined)
    conImagenes()
    mocks.eliminarImagen.mockResolvedValue({ data: [], error: null })
    abrir()
    await screen.findByRole('img', { name: 'Imagen 1 (principal)' })
    fireEvent.click(screen.getByRole('button', { name: 'Quitar imagen 1' }))
    fireEvent.click(screen.getByRole('button', { name: 'Guardar cambios' }))
    expect(await screen.findByText('No pudimos quitar la imagen 1.')).toBeInTheDocument()
    expect(mocks.quitarArchivo).not.toHaveBeenCalled()
  })

  it('con solo lectura se ven las imágenes sin quitar ni agregar', async () => {
    niveles('lectura', 'ninguno')
    conImagenes()
    abrir()
    expect(await screen.findByRole('img', { name: 'Imagen 1 (principal)' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /Quitar imagen/ })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Agregar imágenes' })).not.toBeInTheDocument()
  })

  it('carga las empresas del producto y guarda solo el cambio de empresas sin tocar actualizar_producto', async () => {
    abrir()
    expect(await screen.findByRole('switch', { name: 'San Javucho' })).toBeChecked()
    expect(screen.getByRole('switch', { name: 'Mundo JC' })).not.toBeChecked()
    expect(screen.getByText('Visible en San Javucho.')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('switch', { name: 'Mundo JC' }))
    expect(screen.getByText('Visible en San Javucho y Mundo JC.')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Guardar cambios' }))
    expect(await screen.findByText('Producto guardado')).toBeInTheDocument()
    expect(mocks.rpc).toHaveBeenCalledWith('definir_empresas_producto', { p_producto_id: 'p-1', p_empresa_ids: ['emp-1', 'emp-2'] })
    expect(mocks.rpc).not.toHaveBeenCalledWith('actualizar_producto', expect.anything())
  })

  it('si el producto no tiene empresas lo dice y, sin cambios en ellas, no llama a la RPC de empresas', async () => {
    mocks.empresasProducto.mockResolvedValue({ data: [], error: null })
    abrir()
    expect(await screen.findByText('No se muestra en ninguna store: el producto no aparece en el catálogo público.')).toBeInTheDocument()
    fireEvent.change(screen.getByLabelText(/^Nombre/), { target: { value: 'Joystick Pro' } })
    fireEvent.click(screen.getByRole('button', { name: 'Guardar cambios' }))
    expect(await screen.findByText('Producto guardado')).toBeInTheDocument()
    expect(mocks.rpc).not.toHaveBeenCalledWith('definir_empresas_producto', expect.anything())
  })

  it('si fallan las empresas, los datos quedan guardados y se ofrece reintentar', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined)
    let fallar = true
    mocks.rpc.mockImplementation((nombre: string) => {
      if (nombre !== 'definir_empresas_producto') return Promise.resolve({ data: PRODUCTO, error: null })
      return Promise.resolve(fallar ? { data: null, error: { code: '57014', message: 'boom interno' } } : { data: 1, error: null })
    })
    abrir()
    fireEvent.click(await screen.findByRole('switch', { name: 'San Javucho' }))
    fireEvent.click(screen.getByRole('button', { name: 'Guardar cambios' }))
    expect(await screen.findByText('Producto guardado')).toBeInTheDocument()
    expect(screen.getByText(/no pudimos guardar las empresas que lo venden/)).toBeInTheDocument()
    expect(screen.queryByText(/boom interno/)).not.toBeInTheDocument()
    fallar = false
    fireEvent.click(screen.getByRole('button', { name: 'Reintentar empresas' }))
    await waitFor(() => expect(screen.queryByText(/no pudimos guardar las empresas que lo venden/)).not.toBeInTheDocument())
  })

  it('carga los relacionados y guarda solo el cambio de orden con guardar_relacionados (F-CAT-18)', async () => {
    mocks.relacionados.mockResolvedValue({
      data: [
        { relacionado_id: 'r-1', orden: 1, nombre: 'Vidrio', sku: 'VID-1', categoria: null, precio: 10, moneda: 'USD' },
        { relacionado_id: 'r-2', orden: 2, nombre: 'Funda', sku: 'FUN-1', categoria: null, precio: 15, moneda: 'USD' },
      ],
      error: null,
    })
    abrir()
    expect(await screen.findByText('2 productos')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Subir Funda' }))
    fireEvent.click(screen.getByRole('button', { name: 'Guardar cambios' }))
    expect(await screen.findByText('Producto guardado')).toBeInTheDocument()
    expect(mocks.rpc).toHaveBeenCalledWith('guardar_relacionados', { p_producto: 'p-1', p_relacionados: ['r-2', 'r-1'] })
    expect(mocks.rpc).not.toHaveBeenCalledWith('actualizar_producto', expect.anything())
  })

  it('si no cambian los relacionados no llama a guardar_relacionados', async () => {
    abrir()
    expect(await screen.findByText('0 productos')).toBeInTheDocument()
    fireEvent.change(screen.getByLabelText(/^Nombre/), { target: { value: 'Joystick Pro' } })
    fireEvent.click(screen.getByRole('button', { name: 'Guardar cambios' }))
    expect(await screen.findByText('Producto guardado')).toBeInTheDocument()
    expect(mocks.rpc).not.toHaveBeenCalledWith('guardar_relacionados', expect.anything())
  })

  it('si falla guardar los relacionados, los datos quedan guardados y se ofrece reintentar', async () => {
    mocks.relacionados.mockResolvedValue({
      data: [{ relacionado_id: 'r-1', orden: 1, nombre: 'Vidrio', sku: 'VID-1', categoria: null, precio: 10, moneda: 'USD' }],
      error: null,
    })
    let fallar = true
    mocks.rpc.mockImplementation((nombre: string) => {
      if (nombre !== 'guardar_relacionados') return Promise.resolve({ data: PRODUCTO, error: null })
      return Promise.resolve(fallar ? { data: null, error: { code: '57014', message: 'boom interno' } } : { data: {}, error: null })
    })
    abrir()
    fireEvent.click(await screen.findByRole('button', { name: 'Quitar Vidrio' }))
    fireEvent.click(screen.getByRole('button', { name: 'Guardar cambios' }))
    expect(await screen.findByText('Producto guardado')).toBeInTheDocument()
    expect(screen.getByText(/no pudimos guardar los productos relacionados/)).toBeInTheDocument()
    expect(screen.queryByText(/boom interno/)).not.toBeInTheDocument()
    fallar = false
    fireEvent.click(screen.getByRole('button', { name: 'Reintentar relacionados' }))
    await waitFor(() => expect(screen.queryByText(/no pudimos guardar los productos relacionados/)).not.toBeInTheDocument())
  })

  it('si la lectura de los relacionados falla, tras el reintento muestra la lista y no la borra al guardar', async () => {
    let fallar = true
    mocks.relacionados.mockImplementation(async () =>
      fallar
        ? { data: null, error: { code: 'XX000' } }
        : { data: [{ relacionado_id: 'r-1', orden: 1, nombre: 'Vidrio', sku: 'VID-1', categoria: null, precio: 10, moneda: 'USD' }], error: null },
    )
    abrir()
    expect(await screen.findByText('No pudimos cargar los productos relacionados.')).toBeInTheDocument()
    fallar = false
    fireEvent.click(screen.getByRole('button', { name: 'Reintentar relacionados' }))
    expect(await screen.findByText('1 producto')).toBeInTheDocument()
    fireEvent.change(screen.getByLabelText(/^Nombre/), { target: { value: 'Joystick Pro' } })
    fireEvent.click(screen.getByRole('button', { name: 'Guardar cambios' }))
    expect(await screen.findByText('Producto guardado')).toBeInTheDocument()
    // La lista que ya estaba guardada no se manda vacía: los relacionados siguen en pie.
    expect(mocks.rpc).not.toHaveBeenCalledWith('guardar_relacionados', expect.anything())
  })

  it('con solo lectura los relacionados se ven sin controles', async () => {
    mocks.relacionados.mockResolvedValue({
      data: [{ relacionado_id: 'r-1', orden: 1, nombre: 'Vidrio', sku: 'VID-1', categoria: null, precio: 10, moneda: 'USD' }],
      error: null,
    })
    niveles('lectura', 'ninguno')
    abrir()
    expect(await screen.findByText('Vidrio')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Quitar Vidrio' })).not.toBeInTheDocument()
    expect(screen.queryByRole('textbox', { name: 'Buscar por nombre, SKU o categoría' })).not.toBeInTheDocument()
  })

  it('con solo lectura las empresas se ven pero no se pueden cambiar', async () => {
    niveles('lectura', 'ninguno')
    abrir()
    const interruptor = await screen.findByRole('switch', { name: 'San Javucho' })
    expect(interruptor).toBeChecked()
    expect(interruptor).toBeDisabled()
    expect(screen.getByRole('switch', { name: 'Mundo JC' })).toBeDisabled()
    expect(screen.queryByRole('button', { name: 'Guardar cambios' })).not.toBeInTheDocument()
  })

  it('carga la categoría actual y guarda solo el cambio de categoría con asignar_categoria_producto (F-CAT-08)', async () => {
    abrir()
    const selector = await screen.findByRole('combobox', { name: 'Categoría' })
    expect(selector).toHaveTextContent('Joysticks > Cableados')
    fireEvent.mouseDown(selector)
    fireEvent.click(screen.getByRole('option', { name: 'Sin categoría' }))
    fireEvent.click(screen.getByRole('button', { name: 'Guardar cambios' }))
    expect(await screen.findByText('Producto guardado')).toBeInTheDocument()
    expect(mocks.rpc).toHaveBeenCalledWith('asignar_categoria_producto', { p_producto_id: 'p-1', p_categoria_id: null })
    expect(mocks.rpc).not.toHaveBeenCalledWith('actualizar_producto', expect.anything())
  })

  it('el IVA hereda de la categoría y cambiarlo guarda solo asignar_alicuota_producto (F-PRE-12)', async () => {
    abrir()
    const selector = await screen.findByRole('combobox', { name: 'IVA' })
    expect(selector).toHaveTextContent('Heredar de la categoría')
    fireEvent.mouseDown(selector)
    fireEvent.click(screen.getByRole('option', { name: '10,5 %' }))
    fireEvent.click(screen.getByRole('button', { name: 'Guardar cambios' }))
    expect(await screen.findByText('Producto guardado')).toBeInTheDocument()
    expect(mocks.rpc).toHaveBeenCalledWith('asignar_alicuota_producto', { p_producto: 'p-1', p_alicuota: 'a105' })
    expect(mocks.rpc).not.toHaveBeenCalledWith('actualizar_producto', expect.anything())
  })

  it('si falla el IVA, los datos quedan guardados y se ofrece reintentar', async () => {
    let fallar = true
    mocks.rpc.mockImplementation((nombre: string) =>
      Promise.resolve(nombre === 'asignar_alicuota_producto' && fallar ? { data: null, error: { code: '42501', message: 'raw' } } : { data: null, error: null }),
    )
    vi.spyOn(console, 'error').mockImplementation(() => undefined)
    abrir()
    fireEvent.mouseDown(await screen.findByRole('combobox', { name: 'IVA' }))
    fireEvent.click(screen.getByRole('option', { name: 'Exento' }))
    fireEvent.click(screen.getByRole('button', { name: 'Guardar cambios' }))
    expect(await screen.findByText('Los datos se guardaron, pero no pudimos guardar el IVA.')).toBeInTheDocument()
    fallar = false
    fireEvent.click(screen.getByRole('button', { name: 'Reintentar IVA' }))
    await waitFor(() => expect(screen.queryByText('Los datos se guardaron, pero no pudimos guardar el IVA.')).not.toBeInTheDocument())
  })

  it('sin cambiar el IVA no llama a la RPC de IVA', async () => {
    abrir()
    fireEvent.change(await screen.findByLabelText(/^Nombre/), { target: { value: 'Joystick Pro' } })
    fireEvent.click(screen.getByRole('button', { name: 'Guardar cambios' }))
    expect(await screen.findByText('Producto guardado')).toBeInTheDocument()
    expect(mocks.rpc).not.toHaveBeenCalledWith('asignar_alicuota_producto', expect.anything())
  })

  it('sin cambiar la categoría no llama a la RPC de categoría', async () => {
    abrir()
    fireEvent.change(await screen.findByLabelText(/^Nombre/), { target: { value: 'Joystick Pro' } })
    fireEvent.click(screen.getByRole('button', { name: 'Guardar cambios' }))
    expect(await screen.findByText('Producto guardado')).toBeInTheDocument()
    expect(mocks.rpc).not.toHaveBeenCalledWith('asignar_categoria_producto', expect.anything())
  })

  it('si falla la categoría, los datos quedan guardados y se ofrece reintentar', async () => {
    let fallar = true
    mocks.rpc.mockImplementation((nombre: string) => {
      if (nombre !== 'asignar_categoria_producto') return Promise.resolve({ data: PRODUCTO, error: null })
      return Promise.resolve(fallar ? { data: null, error: { code: '57014', message: 'boom interno' } } : { data: null, error: null })
    })
    abrir()
    fireEvent.mouseDown(await screen.findByRole('combobox', { name: 'Categoría' }))
    fireEvent.click(screen.getByRole('option', { name: 'Joysticks' }))
    fireEvent.click(screen.getByRole('button', { name: 'Guardar cambios' }))
    expect(await screen.findByText('Producto guardado')).toBeInTheDocument()
    expect(screen.getByText(/no pudimos guardar la categoría/)).toBeInTheDocument()
    expect(screen.queryByText(/boom interno/)).not.toBeInTheDocument()
    fallar = false
    fireEvent.click(screen.getByRole('button', { name: 'Reintentar categoría' }))
    await waitFor(() => expect(screen.queryByText(/no pudimos guardar la categoría/)).not.toBeInTheDocument())
  })

  it('con solo lectura la categoría se ve pero no se puede cambiar', async () => {
    niveles('lectura', 'ninguno')
    abrir()
    const selector = await screen.findByRole('combobox', { name: 'Categoría' })
    expect(selector).toHaveAttribute('aria-disabled', 'true')
  })

  it('la ficha monta «Precio propio por empresa» con las empresas del producto', async () => {
    abrir()
    expect(await screen.findByRole('heading', { name: 'Precio propio por empresa' })).toBeInTheDocument()
    // Solo San Javucho vende el producto (emp-1); Mundo JC no tiene fila.
    expect(await screen.findByLabelText('Precio propio (San Javucho)')).toBeInTheDocument()
    expect(screen.queryByLabelText('Precio propio (Mundo JC)')).not.toBeInTheDocument()
  })

  describe('precio calculado (F-PRE-19)', () => {
    const VISTA = { calculable: true, motivo: null, precio: 29.0, precio_pesos: 43790, moneda: 'USD', costo: 20, dolar: 1510, descuento: 0, gastos: 0, margen: 45, margen_origen: 'producto' }
    const configurarRpc = () =>
      mocks.rpc.mockImplementation(async (nombre: string) => (nombre === 'previsualizar_precio_producto' ? { data: VISTA, error: null } : { data: PRODUCTO, error: null }))

    it('un producto calculado muestra el precio que calculó el servidor y al guardar manda los parámetros del cálculo', async () => {
      mocks.calculo.mockResolvedValue({ data: { modo: 'calculado', descuento_compra_pct: 0, gastos_adicionales: 0, margen_pct: 45 }, error: null })
      configurarRpc()
      abrir()
      expect(await screen.findByLabelText('Precio de venta (sin IVA)')).toBeInTheDocument()
      await waitFor(() => expect(mocks.rpc).toHaveBeenCalledWith('previsualizar_precio_producto', { p_producto: 'p-1', p_parametros: expect.objectContaining({ modo: 'calculado', margen_pct: 45, costo: 20 }) }))
      await waitFor(() => expect(screen.getByLabelText('Precio de venta (sin IVA)')).toHaveValue('$ 43.790'))
      fireEvent.click(screen.getByRole('button', { name: 'Guardar cambios' }))
      await waitFor(() =>
        expect(mocks.rpc).toHaveBeenCalledWith('actualizar_producto', expect.objectContaining({ p_id: 'p-1', p_precio_lista: 29, p_calculo: expect.objectContaining({ modo: 'calculado', margen_pct: 45 }) })),
      )
    })

    it('un producto a mano no manda p_calculo ni consulta al servidor', async () => {
      configurarRpc()
      abrir()
      expect(await screen.findByLabelText('Prefiero poner el precio yo')).toBeChecked()
      fireEvent.change(screen.getByLabelText(/^Nombre/), { target: { value: 'Otro nombre' } })
      fireEvent.click(screen.getByRole('button', { name: 'Guardar cambios' }))
      await waitFor(() => expect(mocks.rpc).toHaveBeenCalledWith('actualizar_producto', expect.not.objectContaining({ p_calculo: expect.anything() })))
      expect(mocks.rpc).not.toHaveBeenCalledWith('previsualizar_precio_producto', expect.anything())
    })

    it('un producto a mano que cambia su costo lo guarda por el cálculo para que el historial lo registre', async () => {
      configurarRpc()
      abrir()
      expect(await screen.findByLabelText('Prefiero poner el precio yo')).toBeChecked()
      fireEvent.change(screen.getByLabelText(/^Costo/), { target: { value: '25' } })
      fireEvent.click(screen.getByRole('button', { name: 'Guardar cambios' }))
      await waitFor(() => expect(mocks.rpc).toHaveBeenCalledWith('actualizar_producto', expect.objectContaining({ p_costo: 25, p_calculo: expect.objectContaining({ modo: 'mano' }) })))
    })

    it('desmarcar «Prefiero poner el precio yo» calcula y marcarla de nuevo conserva el último precio como importe a mano', async () => {
      configurarRpc()
      abrir()
      fireEvent.click(await screen.findByLabelText('Prefiero poner el precio yo'))
      fireEvent.change(await screen.findByLabelText('Margen de rentabilidad (%)'), { target: { value: '45' } })
      await waitFor(() => expect(screen.getByLabelText('Precio de venta (sin IVA)')).toHaveValue('$ 43.790'))
      fireEvent.click(screen.getByLabelText('Prefiero poner el precio yo'))
      expect(await screen.findByLabelText(/^Precio de lista/)).toHaveValue('29')
    })

    it('sin rentabilidad en edición no hay tarjeta de cálculo', async () => {
      niveles('edicion', 'lectura')
      configurarRpc()
      abrir()
      await screen.findByLabelText(/^Nombre/)
      expect(screen.queryByLabelText('Prefiero poner el precio yo')).not.toBeInTheDocument()
      expect(mocks.rpc).not.toHaveBeenCalledWith('previsualizar_precio_producto', expect.anything())
    })

    it('al cambiar de empresa activa la ficha no cambia ni guarda con datos de otra empresa (organización)', async () => {
      mocks.calculo.mockResolvedValue({ data: { modo: 'calculado', descuento_compra_pct: 0, gastos_adicionales: 0, margen_pct: 45 }, error: null })
      configurarRpc()
      abrir()
      expect(await screen.findByLabelText('Margen de rentabilidad (%)')).toHaveValue('45')
      fireEvent.change(screen.getByLabelText('Margen de rentabilidad (%)'), { target: { value: '50' } })
      const lecturasCalculo = mocks.calculo.mock.calls.length
      act(() => avisarCambioEmpresaActiva())
      // Empresa activa: no aplica a la tarjeta (es del producto, de toda la organización): no recarga y conserva lo escrito.
      expect(screen.getByLabelText('Margen de rentabilidad (%)')).toHaveValue('50')
      expect(mocks.calculo.mock.calls.length).toBe(lecturasCalculo)
    })
  })
})
