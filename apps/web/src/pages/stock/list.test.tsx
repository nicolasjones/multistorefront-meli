import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({
  consulta: vi.fn(),
  contar: vi.fn(),
  arbol: vi.fn(),
  useNivelSeccion: vi.fn(),
  usePuedeEscribir: vi.fn(),
  alCambiarEnVivo: null as null | (() => void),
  depositosActivos: vi.fn(),
  descargarCsv: vi.fn(),
  imagenes: new Map<string, string>(),
}))

vi.mock('../../lib/exportarCsv', async (importarOriginal) => ({
  ...(await importarOriginal<typeof import('../../lib/exportarCsv')>()),
  descargarCsv: mocks.descargarCsv,
}))

// El hook de Realtime se prueba aparte; acá se captura el aviso para simular un cambio en vivo.
vi.mock('../../lib/depositos', () => ({ listarDepositosActivos: mocks.depositosActivos }))
vi.mock('../../lib/useExistenciasRealtime', () => ({
  useExistenciasRealtime: (alCambiar: () => void) => { mocks.alCambiarEnVivo = alCambiar },
}))

// La lista, el resumen de reposición y la exportación leen la misma RPC (`listar_stock`): los pedidos de una fila son los
// conteos del resumen (`contar`); el resto, tandas del listado (`consulta`).
vi.mock('../../lib/stockCategorias', async (original) => ({
  ...(await original<typeof import('../../lib/stockCategorias')>()),
  leerArbolStock: mocks.arbol,
  listarStockDeRama: (filtros: { estado?: string }, categoriaId: string | null | undefined, desde: number, limite: number) =>
    limite === 1 ? mocks.contar(filtros) : mocks.consulta(filtros, categoriaId, desde, limite),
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
  { producto_id: 'p-1', nombre: 'Joystick', sku: 'JOY-1', cantidad: 6, reservado: 1, disponible: 5, minimo: 5, estado: 'disponible', ultimo_movimiento_en: '2026-10-10T12:00:00Z', categoria: 'Consolas', ml_total: null, ml_cuentas: [] },
  { producto_id: 'p-2', nombre: 'Cable', sku: null, cantidad: 0, reservado: 0, disponible: 0, minimo: 3, estado: 'sin_stock', ultimo_movimiento_en: null, categoria: null, ml_total: null, ml_cuentas: [] },
  { producto_id: 'p-3', nombre: 'Mouse', sku: 'MOU-1', cantidad: 2, reservado: 0, disponible: 2, minimo: 2, estado: 'stock_bajo', ultimo_movimiento_en: '2026-10-11T12:00:00Z', categoria: 'Periféricos', ml_total: null, ml_cuentas: [] },
]

const abrir = (ruta = '/stock') => render(<MemoryRouter initialEntries={[ruta]}><StockList /></MemoryRouter>)

const tanda = (filas: unknown[], total = filas.length) => ({ filas, total })
const ultimoPedido = () => mocks.consulta.mock.calls.at(-1) as [Record<string, unknown>, undefined, number, number]
const elegirDeposito = (nombre: string) =>
  fireEvent.click(within(screen.getByRole('group', { name: 'Depósito de mercadería' })).getByRole('button', { name: nombre }))
const botonDeEstado = (nombre: string) =>
  within(screen.getByRole('group', { name: 'Filtrar por estado' })).getByRole('button', { name: nombre })

describe('StockList', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.imagenes = new Map()
    vi.spyOn(console, 'error').mockImplementation(() => undefined)
    mocks.useNivelSeccion.mockReturnValue({ nivel: 'edicion', isLoading: false })
    mocks.usePuedeEscribir.mockReturnValue({ puedeEscribir: false, isLoading: false })
    mocks.consulta.mockResolvedValue(tanda(FILAS))
    mocks.contar.mockResolvedValue(tanda([], 1))
    mocks.arbol.mockResolvedValue([])
    mocks.depositosActivos.mockResolvedValue([
      { id: 'dep-1', nombre: 'Depósito Sur', por_defecto: false },
      { id: 'dep-2', nombre: 'Depósito principal', por_defecto: true },
    ])
  })

  it('muestra las columnas del prototipo en su orden, con «SKU · categoría»', async () => {
    abrir()
    expect(await screen.findByText('Joystick')).toBeInTheDocument()
    expect(screen.getByText('JOY-1 · Consolas')).toBeInTheDocument()
    expect(screen.getByText('— · Sin categoría')).toBeInTheDocument()
    const tabla = screen.getByRole('table', { name: 'Stock actual' })
    expect(within(tabla).getAllByRole('columnheader').map((c) => c.textContent)).toEqual(
      ['Producto', 'Stock', 'Reservado', 'Disponible', 'Mercado Libre', 'Mínimo', 'Estado', 'Último movimiento', 'Acciones'],
    )
    // Las etiquetas también existen como botones del filtro: la de la fila es un chip.
    const chips = Array.from(document.querySelectorAll('.MuiChip-label')).map((c) => c.textContent)
    expect(chips).toEqual(expect.arrayContaining(['Disponible', 'Sin stock', 'Stock bajo']))
    expect(screen.getByText('Sin movimientos')).toBeInTheDocument()
    expect(screen.getByText('3 productos')).toBeInTheDocument()
    expect(screen.getByText(/Disponible = Stock menos Reservado/)).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Más vendidos' })).toHaveAttribute('href', '/stock/mas-vendidos')
    expect(screen.getByRole('link', { name: 'Toma de inventario' })).toHaveAttribute('href', '/stock/toma-inventario')
  })

  it('carga infinita: «Cargar más» suma la tanda siguiente y no hay paginación numerada', async () => {
    const extra = { ...FILAS[0], producto_id: 'p-4', nombre: 'Teclado', sku: 'TEC-1' }
    mocks.consulta.mockResolvedValueOnce(tanda(FILAS, 4))
    mocks.consulta.mockResolvedValueOnce(tanda([extra], 4))
    abrir()
    await screen.findByText('Joystick')
    expect(screen.queryByText(/Productos por página/)).not.toBeInTheDocument()
    expect(screen.getByText('4 productos')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Cargar más' }))
    expect(await screen.findByText('Teclado')).toBeInTheDocument()
    expect(screen.getByText('Joystick')).toBeInTheDocument()
    expect(ultimoPedido().slice(2)).toEqual([25, 25])
    expect(await screen.findByText('No hay más resultados.')).toBeInTheDocument()
  })

  it('buscar reinicia la lista desde la primera tanda', async () => {
    const extra = { ...FILAS[0], producto_id: 'p-4', nombre: 'Teclado', sku: 'TEC-1' }
    mocks.consulta.mockResolvedValueOnce(tanda(FILAS, 4))
    mocks.consulta.mockResolvedValueOnce(tanda([extra], 4))
    abrir()
    await screen.findByText('Joystick')
    fireEvent.click(screen.getByRole('button', { name: 'Cargar más' }))
    await screen.findByText('Teclado')
    mocks.consulta.mockResolvedValue(tanda([FILAS[2]]))
    fireEvent.change(screen.getByLabelText('Buscar por nombre o SKU'), { target: { value: 'mou' } })
    await waitFor(() => expect(screen.queryByText('Teclado')).not.toBeInTheDocument())
    expect(screen.queryByText('Joystick')).not.toBeInTheDocument()
    expect(screen.getByText('Mouse')).toBeInTheDocument()
    expect(ultimoPedido()[0]).toMatchObject({ busqueda: 'mou' })
    expect(ultimoPedido()[2]).toBe(0)
  })

  it('muestra la imagen principal del producto como miniatura junto al nombre', async () => {
    mocks.imagenes = new Map([['p-1', 'https://img.test/joystick.jpg']])
    abrir()
    await screen.findByText('Joystick')
    expect(document.querySelector('img[src="https://img.test/joystick.jpg"]')).not.toBeNull()
  })

  it('elegir un depósito (en botones) pide las cifras de ese depósito', async () => {
    abrir()
    await screen.findByText('Joystick')
    expect(await screen.findByRole('button', { name: 'Depósito principal (por defecto)' })).toBeInTheDocument()
    elegirDeposito('Depósito Sur')
    await waitFor(() => expect(ultimoPedido()[0]).toMatchObject({ depositoId: 'dep-1' }))
  })

  it('el resumen cuenta productos sin stock y con stock bajo, y «Ver solo alertas» filtra', async () => {
    mocks.contar.mockImplementation((filtros: { estado: string }) => Promise.resolve(tanda([], filtros.estado === 'sin_stock' ? 1 : 4)))
    abrir()
    expect(await screen.findByText('1 producto sin stock y 4 con stock bajo.')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Ver solo alertas' }))
    await waitFor(() => expect(ultimoPedido()[0]).toMatchObject({ estado: 'alertas' }))
    expect(await screen.findByRole('button', { name: 'Ver todos' })).toBeInTheDocument()
  })

  it('abre ya filtrado cuando Inicio enlaza con ?filtro=sin_stock (F-INI-04, FR-005)', async () => {
    abrir('/stock?filtro=sin_stock')
    await waitFor(() => expect(mocks.consulta).toHaveBeenCalled())
    expect(ultimoPedido()[0]).toMatchObject({ estado: 'sin_stock' })
  })

  it('un depósito de la URL que no existe vuelve a «Todos los depósitos»', async () => {
    abrir('/stock?deposito=aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa')
    await screen.findByText('Joystick')
    await waitFor(() => expect(
      within(screen.getByRole('group', { name: 'Depósito de mercadería' })).getByRole('button', { name: 'Todos' }),
    ).toHaveAttribute('aria-pressed', 'true'))
  })

  it('sin alertas no muestra el resumen', async () => {
    mocks.contar.mockResolvedValue(tanda([], 0))
    abrir()
    await screen.findByText('Joystick')
    expect(screen.queryByRole('button', { name: 'Ver solo alertas' })).not.toBeInTheDocument()
  })

  it('si falla el resumen el listado sigue visible', async () => {
    mocks.contar.mockRejectedValue(new Error('boom'))
    abrir()
    expect(await screen.findByText('Joystick')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Ver solo alertas' })).not.toBeInTheDocument()
  })

  it('filtra por estado desde los botones', async () => {
    abrir()
    await screen.findByText('Joystick')
    fireEvent.click(botonDeEstado('Stock bajo'))
    await waitFor(() => expect(ultimoPedido()[0]).toMatchObject({ estado: 'stock_bajo' }))
  })

  it('una búsqueda sin resultados avisa y no confunde con el catálogo vacío', async () => {
    abrir()
    await screen.findByText('Joystick')
    mocks.consulta.mockResolvedValue(tanda([]))
    fireEvent.change(screen.getByLabelText('Buscar por nombre o SKU'), { target: { value: 'zzz' } })
    expect(await screen.findByText('Probá con otra búsqueda o cambiá el filtro.')).toBeInTheDocument()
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
    fireEvent.click(botonDeEstado('Stock bajo'))
    fireEvent.change(screen.getByLabelText('Buscar por nombre o SKU'), { target: { value: 'mou' } })
    await waitFor(() => expect(mocks.consulta).toHaveBeenCalledTimes(3))
    const campo = screen.getByLabelText('Buscar por nombre o SKU')
    campo.focus()
    mocks.contar.mockClear()
    mocks.consulta.mockClear()

    mocks.alCambiarEnVivo?.()

    await waitFor(() => expect(mocks.consulta).toHaveBeenCalledTimes(1))
    expect(mocks.contar).toHaveBeenCalledTimes(2)
    expect(ultimoPedido()[0]).toMatchObject({ estado: 'stock_bajo', busqueda: 'mou' })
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
    mocks.consulta.mockResolvedValue(tanda([]))
    abrir()
    expect(await screen.findByText('Todavía no hay productos para llevar stock.')).toBeInTheDocument()
  })

  it('un error de carga se avisa en castellano y permite reintentar', async () => {
    mocks.consulta.mockRejectedValueOnce(new Error('boom'))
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
      expect(lineas[1]).toBe('Joystick · JOY-1;6;1;5;Sin publicar;5;Disponible;' + new Intl.DateTimeFormat('es-AR', { dateStyle: 'short' }).format(new Date('2026-10-10T12:00:00Z')))
      expect(lineas[2]).toBe('Cable;0;0;0;Sin publicar;3;Sin stock;Sin movimientos')
    })

    it('pide todas las filas del filtro por lotes (no solo la tanda) con búsqueda, estado y depósito', async () => {
      abrir()
      await screen.findByRole('table', { name: 'Stock actual' })
      elegirDeposito('Depósito Sur')
      fireEvent.click(screen.getByRole('button', { name: 'Ver solo alertas' }))
      fireEvent.change(screen.getByLabelText('Buscar por nombre o SKU'), { target: { value: 'JOY' } })
      await waitFor(() => expect(ultimoPedido()[0]).toMatchObject({ busqueda: 'JOY' }))
      await screen.findByRole('table', { name: 'Stock actual' })
      const lote = Array.from({ length: 200 }, (_, i) => ({ ...FILAS[0], producto_id: `p-${i}` }))
      mocks.consulta.mockReset()
      mocks.consulta.mockResolvedValueOnce(tanda(lote, 201)).mockResolvedValueOnce(tanda([FILAS[1]], 201))
      fireEvent.click(screen.getByRole('button', { name: 'Exportar' }))
      await waitFor(() => expect(mocks.descargarCsv).toHaveBeenCalledTimes(1))
      expect(mocks.consulta.mock.calls.map((llamada) => llamada.slice(2))).toEqual([[0, 200], [200, 200]])
      for (const llamada of mocks.consulta.mock.calls) {
        expect(llamada[0]).toMatchObject({ busqueda: 'JOY', estado: 'alertas', depositoId: 'dep-1' })
      }
      expect(csvDescargado().lineas).toHaveLength(1 + 201)
    })

    it('neutraliza un nombre que empieza con «=»', async () => {
      abrir()
      await screen.findByRole('table', { name: 'Stock actual' })
      mocks.consulta.mockResolvedValue(tanda([{ ...FILAS[0], nombre: '=HIPERVINCULO("x")', sku: null }]))
      fireEvent.click(screen.getByRole('button', { name: 'Exportar' }))
      await waitFor(() => expect(mocks.descargarCsv).toHaveBeenCalledTimes(1))
      expect(csvDescargado().lineas[1].startsWith('"\'=HIPERVINCULO(""x"")"')).toBe(true)
    })

    it('si la consulta falla no descarga nada y ofrece reintentar', async () => {
      abrir()
      await screen.findByRole('table', { name: 'Stock actual' })
      mocks.consulta.mockRejectedValue(new Error('boom'))
      fireEvent.click(screen.getByRole('button', { name: 'Exportar' }))
      expect(await screen.findByText(/No pudimos exportar/)).toBeInTheDocument()
      expect(mocks.descargarCsv).not.toHaveBeenCalled()
      mocks.consulta.mockResolvedValue(tanda(FILAS))
      fireEvent.click(screen.getByRole('button', { name: 'Reintentar' }))
      await waitFor(() => expect(mocks.descargarCsv).toHaveBeenCalledTimes(1))
    })

    it('sin filas descarga solo los encabezados y avisa «No hay filas para exportar»', async () => {
      abrir()
      await screen.findByRole('table', { name: 'Stock actual' })
      mocks.consulta.mockResolvedValue(tanda([]))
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
      resolver(tanda(FILAS))
      await waitFor(() => expect(mocks.descargarCsv).toHaveBeenCalledTimes(1))
      expect(await screen.findByRole('button', { name: 'Exportar' })).toBeEnabled()
    })

    it('corta en el tope de 100.000 filas y avisa que hay más', async () => {
      abrir()
      await screen.findByRole('table', { name: 'Stock actual' })
      const lote = Array.from({ length: 200 }, (_, i) => ({ ...FILAS[0], producto_id: `p-${i}` }))
      mocks.consulta.mockResolvedValue(tanda(lote, 200_000))
      fireEvent.click(screen.getByRole('button', { name: 'Exportar' }))
      expect(await screen.findByText(/Se exportaron las primeras 100\.000 filas/, undefined, { timeout: 20000 })).toBeInTheDocument()
      expect(csvDescargado().lineas).toHaveLength(1 + 100_000)
    }, 30000)
  })
})
