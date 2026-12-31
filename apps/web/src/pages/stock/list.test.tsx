import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({
  consulta: vi.fn(),
  contar: vi.fn(),
  llamadas: [] as Array<[string, ...unknown[]]>,
  useNivelSeccion: vi.fn(),
  usePuedeEscribir: vi.fn(),
  alCambiarEnVivo: null as null | (() => void),
  depositosActivos: vi.fn(),
  stockPorDeposito: vi.fn(),
  descargarCsv: vi.fn(),
  imagenes: new Map<string, string>(),
}))

vi.mock('../../lib/exportarCsv', async (importarOriginal) => ({
  ...(await importarOriginal<typeof import('../../lib/exportarCsv')>()),
  descargarCsv: mocks.descargarCsv,
}))

// El hook de Realtime se prueba aparte; acá se captura el aviso para simular un cambio en vivo.
vi.mock('../../lib/depositos', () => ({
  listarDepositosActivos: mocks.depositosActivos,
  listarStockPorDepositoDe: mocks.stockPorDeposito,
}))
vi.mock('../../lib/useExistenciasRealtime', () => ({
  useExistenciasRealtime: (alCambiar: () => void) => { mocks.alCambiarEnVivo = alCambiar },
}))

// Constructor de consultas mínimo: registra cada filtro y resuelve en `returns` (listado) o
// en `eq` de la consulta con `head` (conteos del resumen).
vi.mock('../../lib/supabase', () => ({
  supabaseClient: {
    from: (tabla: string) => {
      const registrar = (nombre: string) => (...args: unknown[]) => {
        mocks.llamadas.push([nombre, ...args])
        return constructor
      }
      const constructor = {
        select: (_columnas: string, opciones?: { head?: boolean }) =>
          opciones?.head
            ? { eq: (_campo: string, estado: string) => mocks.contar(tabla, estado) }
            : constructor,
        in: registrar('in'),
        eq: registrar('eq'),
        or: registrar('or'),
        order: registrar('order'),
        range: registrar('range'),
        returns: mocks.consulta,
      }
      return constructor
    },
  },
}))
vi.mock('../../hooks/useImagenesProductos', () => ({ useImagenesProductos: () => mocks.imagenes }))
vi.mock('../../hooks/useEmpresasAccesibles', () => ({
  useEmpresasAccesibles: () => ({ empresas: [], empresaActivaId: null, isLoading: false, isError: false }),
}))
vi.mock('../../hooks/useNivelSeccion', () => ({ useNivelSeccion: mocks.useNivelSeccion }))
vi.mock('../../hooks/usePuedeEscribir', () => ({ usePuedeEscribir: mocks.usePuedeEscribir }))
vi.mock('../../components/pagina/ContextoOrganizacionActiva', () => ({ ContextoOrganizacionActiva: () => null }))
vi.mock('./NuevoMovimientoDialog', () => ({
  default: (props: { productoId?: string; onCerrar: () => void; onRegistrado: () => void }) => (
    <div role="dialog" aria-label="Registrar movimiento de stock">
      <span>producto:{props.productoId || 'ninguno'}</span>
      <button type="button" onClick={props.onRegistrado}>simular registrado</button>
      <button type="button" onClick={props.onCerrar}>simular cierre</button>
    </div>
  ),
}))
vi.mock('./EditarMinimoDialog', () => ({
  default: (props: { producto: { id: string; minimo: number }; onCerrar: () => void; onGuardado: () => void }) => (
    <div role="dialog" aria-label="Stock mínimo">
      <span>minimo:{props.producto.id}:{props.producto.minimo}</span>
      <button type="button" onClick={props.onGuardado}>simular guardado</button>
    </div>
  ),
}))

vi.mock('./TrasladarDialog', () => ({
  default: (props: { producto: { id: string; nombre: string }; onCerrar: () => void; onRegistrado: () => void }) => (
    <div role="dialog" aria-label="Trasladar stock entre depósitos">
      <span>traslado:{props.producto.id}:{props.producto.nombre}</span>
      <button type="button" onClick={props.onRegistrado}>simular traslado</button>
      <button type="button" onClick={props.onCerrar}>cerrar traslado</button>
    </div>
  ),
}))

import { StockList } from './list'

const FILAS = [
  { producto_id: 'p-1', nombre: 'Joystick', sku: 'JOY-1', cantidad: 6, reservado: 1, disponible: 5, minimo: 5, estado: 'disponible', ultimo_movimiento_en: '2026-10-10T12:00:00Z' },
  { producto_id: 'p-2', nombre: 'Cable', sku: null, cantidad: 0, reservado: 0, disponible: 0, minimo: 3, estado: 'sin_stock', ultimo_movimiento_en: null },
  { producto_id: 'p-3', nombre: 'Mouse', sku: 'MOU-1', cantidad: 2, reservado: 0, disponible: 2, minimo: 2, estado: 'stock_bajo', ultimo_movimiento_en: '2026-10-11T12:00:00Z' },
]

const abrir = (ruta = '/stock') => render(<MemoryRouter initialEntries={[ruta]}><StockList /></MemoryRouter>)

const llamadasDe = (nombre: string) => mocks.llamadas.filter(([n]) => n === nombre).map(([, ...args]) => args)

describe('StockList', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.llamadas.length = 0
    mocks.imagenes = new Map()
    vi.spyOn(console, 'error').mockImplementation(() => undefined)
    mocks.useNivelSeccion.mockReturnValue({ nivel: 'edicion', isLoading: false })
    mocks.usePuedeEscribir.mockReturnValue({ puedeEscribir: false, isLoading: false })
    mocks.consulta.mockResolvedValue({ data: FILAS, error: null, count: 3 })
    mocks.contar.mockImplementation((_tabla: string, estado: string) =>
      Promise.resolve({ count: estado === 'sin_stock' ? 1 : 1, error: null }))
    mocks.depositosActivos.mockResolvedValue([
      { id: 'dep-1', nombre: 'Depósito Sur', por_defecto: false },
      { id: 'dep-2', nombre: 'Depósito principal', por_defecto: true },
    ])
    mocks.stockPorDeposito.mockResolvedValue({
      'p-1': { deposito_id: 'dep-1', cantidad: 1, reservado: 0, disponible: 1 },
      'p-2': { deposito_id: 'dep-1', cantidad: 0, reservado: 0, disponible: 0 },
      'p-3': { deposito_id: 'dep-1', cantidad: 5, reservado: 2, disponible: 3 },
    })
  })

  it('muestra producto, SKU, stock, reservado, disponible, mínimo, estado y último movimiento', async () => {
    abrir()
    expect(await screen.findByText('Joystick')).toBeInTheDocument()
    expect(screen.getByText('JOY-1')).toBeInTheDocument()
    expect(screen.getByText('6')).toBeInTheDocument()
    // Las etiquetas también existen como botones del filtro: la de la fila es un chip.
    const chips = Array.from(document.querySelectorAll('.MuiChip-label')).map((c) => c.textContent)
    expect(chips).toEqual(expect.arrayContaining(['Disponible', 'Sin stock', 'Stock bajo']))
    expect(screen.getByText('Sin movimientos')).toBeInTheDocument()
    expect(screen.getByText('3 productos')).toBeInTheDocument()
    expect(screen.getByRole('columnheader', { name: 'Reservado' })).toBeInTheDocument()
    expect(screen.getByRole('columnheader', { name: 'Disponible' })).toBeInTheDocument()
  })

  it('carga infinita: «Cargar más» suma la tanda siguiente y no hay paginación numerada', async () => {
    const extra = { producto_id: 'p-4', nombre: 'Teclado', sku: 'TEC-1', cantidad: 9, reservado: 0, disponible: 9, minimo: 1, estado: 'disponible', ultimo_movimiento_en: null }
    mocks.consulta.mockResolvedValueOnce({ data: FILAS, error: null, count: 4 })
    mocks.consulta.mockResolvedValueOnce({ data: [extra], error: null, count: 4 })
    abrir()
    await screen.findByText('Joystick')
    expect(screen.queryByText(/Productos por página/)).not.toBeInTheDocument()
    expect(screen.getByText('4 productos')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Cargar más' }))
    expect(await screen.findByText('Teclado')).toBeInTheDocument()
    expect(screen.getByText('Joystick')).toBeInTheDocument()
    expect(llamadasDe('range').at(-1)).toEqual([25, 49])
    expect(await screen.findByText('No hay más resultados.')).toBeInTheDocument()
  })

  it('buscar reinicia la lista desde la primera tanda', async () => {
    const extra = { producto_id: 'p-4', nombre: 'Teclado', sku: 'TEC-1', cantidad: 9, reservado: 0, disponible: 9, minimo: 1, estado: 'disponible', ultimo_movimiento_en: null }
    mocks.consulta.mockResolvedValueOnce({ data: FILAS, error: null, count: 4 })
    mocks.consulta.mockResolvedValueOnce({ data: [extra], error: null, count: 4 })
    abrir()
    await screen.findByText('Joystick')
    fireEvent.click(screen.getByRole('button', { name: 'Cargar más' }))
    await screen.findByText('Teclado')
    mocks.consulta.mockResolvedValue({ data: [FILAS[2]], error: null, count: 1 })
    fireEvent.change(screen.getByLabelText('Buscar por nombre o SKU'), { target: { value: 'mou' } })
    await waitFor(() => expect(screen.queryByText('Teclado')).not.toBeInTheDocument())
    expect(screen.queryByText('Joystick')).not.toBeInTheDocument()
    expect(screen.getByText('Mouse')).toBeInTheDocument()
    expect(llamadasDe('range').at(-1)).toEqual([0, 24])
  })

  it('muestra la imagen principal del producto como miniatura junto al nombre', async () => {
    mocks.imagenes = new Map([['p-1', 'https://img.test/joystick.jpg']])
    abrir()
    await screen.findByText('Joystick')
    expect(document.querySelector('img[src="https://img.test/joystick.jpg"]')).not.toBeNull()
  })

  it('el control de depósito cambia las cifras del listado', async () => {
    abrir()
    await screen.findByText('Joystick')
    fireEvent.mouseDown(screen.getByRole('combobox', { name: 'Depósito de mercadería' }))
    fireEvent.click(await screen.findByRole('option', { name: 'Depósito Sur' }))
    await waitFor(() => expect(mocks.stockPorDeposito).toHaveBeenCalledWith(['p-1', 'p-2', 'p-3'], 'dep-1'))
    const tabla = screen.getByRole('table', { name: 'Stock actual' })
    const filaMouse = within(tabla).getAllByRole('row').find((fila) => within(fila).queryByText('Mouse'))
    expect(filaMouse).toBeTruthy()
    expect(within(filaMouse as HTMLElement).getByText('5')).toBeInTheDocument()
    expect(within(filaMouse as HTMLElement).getByText('3')).toBeInTheDocument()
  })

  it('el resumen cuenta productos sin stock y con stock bajo, y «Ver solo alertas» filtra', async () => {
    mocks.contar.mockImplementation((_t: string, estado: string) =>
      Promise.resolve({ count: estado === 'sin_stock' ? 1 : 4, error: null }))
    abrir()
    expect(await screen.findByText('1 producto sin stock y 4 con stock bajo.')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Ver solo alertas' }))
    await waitFor(() => expect(llamadasDe('in')).toContainEqual(['estado', ['sin_stock', 'stock_bajo']]))
    expect(await screen.findByRole('button', { name: 'Ver todos' })).toBeInTheDocument()
  })

  it('abre ya filtrado cuando Inicio enlaza con ?filtro=sin_stock (F-INI-04, FR-005)', async () => {
    abrir('/stock?filtro=sin_stock')
    await waitFor(() => expect(llamadasDe('eq')).toContainEqual(['estado', 'sin_stock']))
  })

  it('un depósito de la URL que no existe vuelve a «Todos los depósitos»', async () => {
    abrir('/stock?deposito=aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa')
    await screen.findByText('Joystick')
    await waitFor(() => expect(screen.getByRole('combobox', { name: 'Depósito de mercadería' })).toHaveTextContent('Todos los depósitos'))
  })

  it('sin alertas no muestra el resumen', async () => {
    mocks.contar.mockResolvedValue({ count: 0, error: null })
    abrir()
    await screen.findByText('Joystick')
    expect(screen.queryByRole('button', { name: 'Ver solo alertas' })).not.toBeInTheDocument()
  })

  it('si falla el resumen el listado sigue visible', async () => {
    mocks.contar.mockResolvedValue({ count: null, error: { code: 'XX000', message: 'boom' } })
    abrir()
    expect(await screen.findByText('Joystick')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Ver solo alertas' })).not.toBeInTheDocument()
  })

  it('filtra por estado desde los botones', async () => {
    abrir()
    await screen.findByText('Joystick')
    fireEvent.click(screen.getByRole('button', { name: 'Stock bajo' }))
    await waitFor(() => expect(llamadasDe('eq')).toContainEqual(['estado', 'stock_bajo']))
  })

  it('busca por nombre o SKU escapando comodines y separadores', async () => {
    abrir()
    await screen.findByText('Joystick')
    fireEvent.change(screen.getByLabelText('Buscar por nombre o SKU'), { target: { value: 'JOY_1,(x)' } })
    await waitFor(() => expect(llamadasDe('or')).toContainEqual(['nombre_norm.ilike.%joy\\_1  x%,sku.ilike.%joy\\_1  x%']))
  })

  it('búsqueda con carga infinita: muestra solo coincidencias y «Cargar más» pide la tanda siguiente con el mismo filtro', async () => {
    const mouse2 = { ...FILAS[2], producto_id: 'p-9', nombre: 'Mouse gamer', sku: 'MOU-2' }
    abrir()
    await screen.findByText('Joystick')
    mocks.consulta.mockResolvedValueOnce({ data: [FILAS[2]], error: null, count: 2 })
    fireEvent.change(screen.getByLabelText('Buscar por nombre o SKU'), { target: { value: 'mou' } })
    expect(await screen.findByText('2 productos')).toBeInTheDocument()
    expect(screen.queryByText('Joystick')).not.toBeInTheDocument()
    mocks.consulta.mockResolvedValueOnce({ data: [mouse2], error: null, count: 2 })
    fireEvent.click(screen.getByRole('button', { name: 'Cargar más' }))
    expect(await screen.findByText('Mouse gamer')).toBeInTheDocument()
    expect(screen.getByText('Mouse')).toBeInTheDocument()
    expect(screen.queryByText('Joystick')).not.toBeInTheDocument()
    expect(llamadasDe('or').at(-1)).toEqual(['nombre_norm.ilike.%mou%,sku.ilike.%mou%'])
    expect(llamadasDe('range').at(-1)).toEqual([25, 49])
  })

  it('una búsqueda sin resultados avisa y no confunde con el catálogo vacío', async () => {
    abrir()
    await screen.findByText('Joystick')
    mocks.consulta.mockResolvedValue({ data: [], error: null, count: 0 })
    fireEvent.change(screen.getByLabelText('Buscar por nombre o SKU'), { target: { value: 'zzz' } })
    expect(await screen.findByText('Ningún producto coincide con la búsqueda o el filtro.')).toBeInTheDocument()
    expect(screen.queryByText('Todavía no hay productos para llevar stock.')).not.toBeInTheDocument()
  })

  it('con edición ofrece «Nuevo movimiento» general y por fila, y abre el diálogo con el producto', async () => {
    abrir()
    await screen.findByText('Joystick')
    fireEvent.click(screen.getByRole('button', { name: 'Nuevo movimiento' }))
    expect(await screen.findByText('producto:ninguno')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'simular cierre' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    fireEvent.click(screen.getByRole('button', { name: 'Nuevo movimiento de Cable' }))
    expect(await screen.findByText('producto:p-2')).toBeInTheDocument()
  })

  it('con edición permite editar el mínimo de una fila y recarga al guardar', async () => {
    abrir()
    await screen.findByText('Joystick')
    fireEvent.click(screen.getByRole('button', { name: 'Editar mínimo de Mouse' }))
    expect(await screen.findByText('minimo:p-3:2')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'simular guardado' }))
    await waitFor(() => expect(mocks.consulta).toHaveBeenCalledTimes(2))
  })

  it('al registrar un movimiento recarga el listado', async () => {
    abrir()
    await screen.findByText('Joystick')
    fireEvent.click(screen.getByRole('button', { name: 'Nuevo movimiento' }))
    fireEvent.click(await screen.findByRole('button', { name: 'simular registrado' }))
    await waitFor(() => expect(mocks.consulta).toHaveBeenCalledTimes(2))
  })

  it('un aviso en vivo recarga listado y resumen conservando búsqueda y filtro, sin vaciar la tabla', async () => {
    abrir()
    await screen.findByText('Joystick')
    fireEvent.click(screen.getByRole('button', { name: 'Stock bajo' }))
    fireEvent.change(screen.getByLabelText('Buscar por nombre o SKU'), { target: { value: 'mou' } })
    await waitFor(() => expect(llamadasDe('or')).toContainEqual(['nombre_norm.ilike.%mou%,sku.ilike.%mou%']))
    await waitFor(() => expect(mocks.consulta).toHaveBeenCalledTimes(3))
    const campo = screen.getByLabelText('Buscar por nombre o SKU')
    campo.focus()
    mocks.llamadas.length = 0
    mocks.contar.mockClear()
    mocks.consulta.mockClear()

    mocks.alCambiarEnVivo?.()

    await waitFor(() => expect(mocks.consulta).toHaveBeenCalledTimes(1))
    expect(mocks.contar).toHaveBeenCalledTimes(2)
    expect(llamadasDe('eq')).toContainEqual(['estado', 'stock_bajo'])
    expect(llamadasDe('or')).toContainEqual(['nombre_norm.ilike.%mou%,sku.ilike.%mou%'])
    expect(screen.getByText('Joystick')).toBeInTheDocument()
    expect(screen.getByLabelText('Buscar por nombre o SKU')).toBe(campo)
    expect(campo).toHaveFocus()
  })

  it('con edición ofrece «Trasladar» por fila y abre el diálogo con el producto (FR-025)', async () => {
    abrir()
    await screen.findByText('Joystick')
    fireEvent.click(screen.getByRole('button', { name: 'Trasladar Joystick' }))
    expect(await screen.findByText('traslado:p-1:Joystick')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'cerrar traslado' }))
    expect(screen.queryByRole('dialog', { name: 'Trasladar stock entre depósitos' })).not.toBeInTheDocument()
  })

  it('con solo lectura (Consulta) ve todo sin botones de movimiento ni de mínimo', async () => {
    mocks.useNivelSeccion.mockReturnValue({ nivel: 'lectura', isLoading: false })
    abrir()
    await screen.findByText('Joystick')
    expect(screen.queryByRole('button', { name: /Nuevo movimiento/ })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /Editar mínimo/ })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /Trasladar/ })).not.toBeInTheDocument()
    expect(screen.getByText('6')).toBeInTheDocument()
    expect(screen.getByText('Stock bajo', { selector: '.MuiChip-label' })).toBeInTheDocument()
  })

  it('el acceso a Motivos aparece solo para quien puede administrarlos', async () => {
    abrir()
    await screen.findByText('Joystick')
    expect(screen.queryByRole('link', { name: 'Motivos de movimiento' })).not.toBeInTheDocument()
  })

  it('el Administrador ve el enlace a /stock/motivos', async () => {
    mocks.usePuedeEscribir.mockReturnValue({ puedeEscribir: true, isLoading: false })
    abrir()
    await screen.findByText('Joystick')
    expect(screen.getByRole('link', { name: 'Motivos de movimiento' })).toHaveAttribute('href', '/stock/motivos')
  })

  it('sin productos muestra el estado vacío', async () => {
    mocks.consulta.mockResolvedValue({ data: [], error: null, count: 0 })
    abrir()
    expect(await screen.findByText('Todavía no hay productos para llevar stock.')).toBeInTheDocument()
  })

  it('un error de carga se avisa en castellano y permite reintentar', async () => {
    mocks.consulta.mockResolvedValueOnce({ data: null, error: { code: 'XX000', message: 'boom' }, count: null })
    abrir()
    expect(await screen.findByText('No pudimos cargar el stock.')).toBeInTheDocument()
    expect(screen.queryByText(/boom/)).not.toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Reintentar' }))
    expect(await screen.findByText('Joystick')).toBeInTheDocument()
  })

  // Exportar (F-STK-08): «Exportar» descarga el CSV con la misma consulta que la pantalla.
  describe('Exportar', () => {
    const exportar = async () => {
      await screen.findByRole('table', { name: 'Stock actual' })
      fireEvent.click(screen.getByRole('button', { name: 'Exportar' }))
    }
    const csvDescargado = () => {
      const [contenido, nombre] = mocks.descargarCsv.mock.calls[0] as [string, string]
      return { lineas: contenido.slice(1).split('\r\n').filter(Boolean), nombre, contenido }
    }

    it('con rol lectura exporta las mismas columnas y filas que la tabla, sin acciones', async () => {
      mocks.useNivelSeccion.mockReturnValue({ nivel: 'lectura', isLoading: false })
      abrir()
      const tabla = await screen.findByRole('table', { name: 'Stock actual' })
      const encabezados = within(tabla).getAllByRole('columnheader').map((c) => c.textContent).filter((t) => t && t !== 'Acciones')
      await exportar()
      await waitFor(() => expect(mocks.descargarCsv).toHaveBeenCalledTimes(1))
      const { lineas, nombre, contenido } = csvDescargado()
      expect(contenido.startsWith('\uFEFF')).toBe(true)
      expect(nombre).toMatch(/^stock-actual-\d{4}-\d{2}-\d{2}\.csv$/)
      expect(lineas[0].split(';')).toEqual(encabezados)
      expect(lineas).toHaveLength(1 + FILAS.length)
      expect(lineas[1]).toBe('Joystick · JOY-1;6;1;5;5;Disponible;Sin publicar;' + new Intl.DateTimeFormat('es-AR', { dateStyle: 'short' }).format(new Date('2026-10-10T12:00:00Z')))
      expect(lineas[2]).toBe('Cable;0;0;0;3;Sin stock;Sin publicar;Sin movimientos')
    })

    it('pide todas las filas del filtro por lotes (no solo la página) con búsqueda y estado', async () => {
      abrir()
      await screen.findByRole('table', { name: 'Stock actual' })
      fireEvent.click(screen.getByRole('button', { name: 'Ver solo alertas' }))
      fireEvent.change(screen.getByLabelText('Buscar por nombre o SKU'), { target: { value: 'JOY' } })
      await waitFor(() => expect(llamadasDe('or')).toContainEqual(['nombre_norm.ilike.%joy%,sku.ilike.%joy%']))
      await screen.findByRole('table', { name: 'Stock actual' })
      mocks.llamadas.length = 0
      const lote = Array.from({ length: 200 }, (_, i) => ({ ...FILAS[0], producto_id: `p-${i}` }))
      mocks.consulta.mockReset()
      mocks.consulta.mockResolvedValueOnce({ data: lote, error: null }).mockResolvedValueOnce({ data: [FILAS[1]], error: null })
      fireEvent.click(screen.getByRole('button', { name: 'Exportar' }))
      await waitFor(() => expect(mocks.descargarCsv).toHaveBeenCalledTimes(1))
      expect(llamadasDe('range')).toEqual([[0, 199], [200, 399]])
      expect(llamadasDe('in')).toEqual([[ 'estado', ['sin_stock', 'stock_bajo']], ['estado', ['sin_stock', 'stock_bajo']]])
      expect(llamadasDe('or')).toEqual([['nombre_norm.ilike.%joy%,sku.ilike.%joy%'], ['nombre_norm.ilike.%joy%,sku.ilike.%joy%']])
      expect(csvDescargado().lineas).toHaveLength(1 + 201)
    })

    it('con un depósito elegido exporta las cifras de ese depósito, como la pantalla', async () => {
      abrir()
      await screen.findByRole('table', { name: 'Stock actual' })
      fireEvent.mouseDown(screen.getByRole('combobox', { name: 'Depósito de mercadería' }))
      fireEvent.click(await screen.findByRole('option', { name: 'Depósito Sur' }))
      await waitFor(() => expect(mocks.stockPorDeposito).toHaveBeenCalled())
      await exportar()
      await waitFor(() => expect(mocks.descargarCsv).toHaveBeenCalledTimes(1))
      expect(csvDescargado().lineas[1].startsWith('Joystick · JOY-1;1;0;1;5;Disponible')).toBe(true)
    })

    it('al exportar con otro depósito sin fila para un producto sale 0, no la cifra del depósito anterior', async () => {
      abrir()
      await screen.findByRole('table', { name: 'Stock actual' })
      const elegir = async (nombre: string) => {
        fireEvent.mouseDown(screen.getByRole('combobox', { name: 'Depósito de mercadería' }))
        fireEvent.click(await screen.findByRole('option', { name: nombre }))
      }
      await elegir('Depósito Sur')
      await waitFor(() => expect(mocks.stockPorDeposito).toHaveBeenCalled())
      await exportar()
      await waitFor(() => expect(mocks.descargarCsv).toHaveBeenCalledTimes(1))
      expect(csvDescargado().lineas[1].startsWith('Joystick · JOY-1;1;0;1;5')).toBe(true)

      mocks.stockPorDeposito.mockResolvedValue({})
      await elegir('Depósito principal (por defecto)')
      await waitFor(() => expect(screen.getByRole('button', { name: 'Exportar' })).toBeEnabled())
      mocks.descargarCsv.mockClear()
      fireEvent.click(screen.getByRole('button', { name: 'Exportar' }))
      await waitFor(() => expect(mocks.descargarCsv).toHaveBeenCalledTimes(1))
      expect(csvDescargado().lineas[1].startsWith('Joystick · JOY-1;0;0;0;5')).toBe(true)
    })

    it('neutraliza un nombre que empieza con «=»', async () => {
      abrir()
      await screen.findByRole('table', { name: 'Stock actual' })
      mocks.consulta.mockResolvedValue({ data: [{ ...FILAS[0], nombre: '=HIPERVINCULO("x")', sku: null }], error: null })
      fireEvent.click(screen.getByRole('button', { name: 'Exportar' }))
      await waitFor(() => expect(mocks.descargarCsv).toHaveBeenCalledTimes(1))
      expect(csvDescargado().lineas[1].startsWith('"\'=HIPERVINCULO(""x"")"')).toBe(true)
    })

    it('si la consulta falla no descarga nada y ofrece reintentar', async () => {
      abrir()
      await screen.findByRole('table', { name: 'Stock actual' })
      mocks.consulta.mockResolvedValue({ data: null, error: { message: 'boom' } })
      fireEvent.click(screen.getByRole('button', { name: 'Exportar' }))
      expect(await screen.findByText(/No pudimos exportar/)).toBeInTheDocument()
      expect(mocks.descargarCsv).not.toHaveBeenCalled()
      mocks.consulta.mockResolvedValue({ data: FILAS, error: null })
      fireEvent.click(screen.getByRole('button', { name: 'Reintentar' }))
      await waitFor(() => expect(mocks.descargarCsv).toHaveBeenCalledTimes(1))
    })

    it('sin filas descarga solo los encabezados y avisa «No hay filas para exportar»', async () => {
      abrir()
      await screen.findByRole('table', { name: 'Stock actual' })
      mocks.consulta.mockResolvedValue({ data: [], error: null })
      fireEvent.click(screen.getByRole('button', { name: 'Exportar' }))
      expect(await screen.findByText(/No hay filas para exportar/)).toBeInTheDocument()
      expect(csvDescargado().lineas).toHaveLength(1)
    })

    it('muestra «Exportando…» y no permite un segundo clic mientras corre', async () => {
      abrir()
      await screen.findByRole('table', { name: 'Stock actual' })
      let resolver: (valor: unknown) => void = () => undefined
      mocks.consulta.mockReturnValue(new Promise((r) => { resolver = r }))
      fireEvent.click(screen.getByRole('button', { name: 'Exportar' }))
      const boton = await screen.findByRole('button', { name: 'Exportando…' })
      expect(boton).toBeDisabled()
      resolver({ data: FILAS, error: null })
      await waitFor(() => expect(mocks.descargarCsv).toHaveBeenCalledTimes(1))
      expect(await screen.findByRole('button', { name: 'Exportar' })).toBeEnabled()
    })

    it('corta en el tope de 100.000 filas y avisa que hay más', async () => {
      abrir()
      await screen.findByRole('table', { name: 'Stock actual' })
      const lote = Array.from({ length: 200 }, (_, i) => ({ ...FILAS[0], producto_id: `p-${i}` }))
      mocks.consulta.mockResolvedValue({ data: lote, error: null })
      fireEvent.click(screen.getByRole('button', { name: 'Exportar' }))
      expect(await screen.findByText(/Se exportaron las primeras 100\.000 filas/, undefined, { timeout: 20000 })).toBeInTheDocument()
      expect(csvDescargado().lineas).toHaveLength(1 + 100_000)
    }, 30000)

    it('cambiar de filtro exporta con el filtro nuevo (no uno viejo)', async () => {
      abrir()
      await screen.findByRole('table', { name: 'Stock actual' })
      fireEvent.click(screen.getByRole('button', { name: 'Sin stock' }))
      await waitFor(() => expect(llamadasDe('eq')).toContainEqual(['estado', 'sin_stock']))
      await screen.findByRole('table', { name: 'Stock actual' })
      mocks.llamadas.length = 0
      fireEvent.click(screen.getByRole('button', { name: 'Exportar' }))
      await waitFor(() => expect(mocks.descargarCsv).toHaveBeenCalledTimes(1))
      expect(llamadasDe('eq')).toEqual([['estado', 'sin_stock']])
    })
  })
})
