import { useState } from 'react'
import { act, fireEvent, render, screen, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { anularAperturaDeAviso, registrarAperturaDeAviso } from '../../lib/aperturaDeAviso'

const mocks = vi.hoisted(() => ({
  useOpcionesEstado: vi.fn(),
  useBandejaConsultas: vi.fn(),
  useConsulta: vi.fn(),
  useConsultasNuevas: vi.fn(),
  useResponsablesConsultas: vi.fn(),
  useNivelSeccion: vi.fn(),
  useRespuestasRapidas: vi.fn(),
  useItemsConsulta: vi.fn(),
  useFiltroPorEmpresaActiva: vi.fn(),
  refetch: vi.fn(),
  refetchDetalle: vi.fn(),
  imagenes: new Map<string, string>(),
}))

vi.mock('../../hooks/useOpcionesEstadoConsulta', () => ({ useOpcionesEstadoConsulta: mocks.useOpcionesEstado }))
vi.mock('../../hooks/useImagenesProductos', () => ({ useImagenesProductos: () => mocks.imagenes }))

vi.mock('../../hooks/useConsultas', () => ({
  useBandejaConsultas: mocks.useBandejaConsultas,
  useConsulta: mocks.useConsulta,
  useConsultasNuevas: mocks.useConsultasNuevas,
  useResponsablesConsultas: mocks.useResponsablesConsultas,
}))
vi.mock('../../hooks/useRespuestasRapidas', () => ({ useRespuestasRapidas: mocks.useRespuestasRapidas }))
vi.mock('../../hooks/useItemsConsulta', () => ({ useItemsConsulta: mocks.useItemsConsulta }))
vi.mock('../../hooks/useContextoPanel', () => ({ useContextoPanel: () => ({ contexto: { organizacion_id: 'org-1' } }) }))
vi.mock('../../hooks/useNivelSeccion', () => ({ useNivelSeccion: mocks.useNivelSeccion }))
vi.mock('../../hooks/useFiltroPorEmpresaActiva', () => ({ useFiltroPorEmpresaActiva: mocks.useFiltroPorEmpresaActiva }))
vi.mock('../../components/pagina/ContextoOrganizacionActiva', () => ({ ContextoOrganizacionActiva: () => null }))
// El contacto de la libreta (F-CON-05) tiene su propio test: acá no se monta.
vi.mock('./ContactoConsulta', () => ({ ContactoConsulta: () => null }))
// El diálogo real tiene su propio test; acá se usa el botón real (con su gate de permiso) y se aíslan sus datos.
vi.mock('../../hooks/useEmpresasAccesibles', () => ({ useEmpresasAccesibles: () => ({ empresas: [], empresaActivaId: null, isLoading: false }) }))

import type { Consulta } from '../../lib/consultas'
import { ConsultaList } from './list'
import { violacionesAxe } from '../../test/axe'

const ID_CONSULTA = 'c1000000-0000-0000-0000-000000000001'

const consulta = (extra: Partial<Consulta> = {}): Consulta => ({
  id: ID_CONSULTA,
  empresa_id: 'e-1',
  empresa_nombre: 'San Javucho',
  origen: 'formulario',
  nombre: 'Ana Pérez',
  contacto: 'ana@example.com',
  mensaje: 'Hola, ¿tienen stock?',
  producto_id: null,
  producto_nombre: null,
  estado: 'nueva',
  responsable_id: null,
  responsable_nombre: null,
  nota_interna: null,
  created_at: '2026-10-23T11:48:00.000Z',
  updated_at: '2026-10-23T11:48:00.000Z',
  ...extra,
})

const bandeja = (filas: Consulta[], extra: Record<string, unknown> = {}) => ({
  consultas: filas,
  total: filas.length,
  isLoading: false,
  isFetching: false,
  isError: false,
  refetch: mocks.refetch,
  ...extra,
})

const detalle = (fila: Consulta | null, extra: Record<string, unknown> = {}) => ({
  consulta: fila,
  isLoading: false,
  isError: false,
  noEncontrada: fila === null,
  refetch: mocks.refetchDetalle,
  ...extra,
})

const empresas = [
  { id: 'e-1', nombre: 'San Javucho' },
  { id: 'e-2', nombre: 'Mundo JC' },
]

const estadoFiltro = {
  empresaActivaId: null as string | null,
  cargando: false,
  hayError: false,
}

const abrir = (ruta = '/consultas') =>
  render(<MemoryRouter initialEntries={[ruta]}><ConsultaList /></MemoryRouter>)

const ultimosFiltros = () => mocks.useBandejaConsultas.mock.calls.at(-1)![0]

describe('ConsultaList (F-CON-01, FR-006)', () => {
  beforeEach(() => {
    anularAperturaDeAviso()
    vi.clearAllMocks()
    mocks.imagenes.clear()
    mocks.useNivelSeccion.mockReturnValue({ nivel: 'edicion', isLoading: false })
    mocks.useConsultasNuevas.mockReturnValue({ total: 3 })
    mocks.useResponsablesConsultas.mockReturnValue({ responsables: [], isLoading: false, isError: false })
    mocks.useRespuestasRapidas.mockReturnValue({ respuestas: [], isLoading: false, isError: false, refetch: vi.fn() })
    mocks.useItemsConsulta.mockReturnValue({ fase: 'lista', items: [], reintentar: vi.fn() })
    mocks.useBandejaConsultas.mockReturnValue(bandeja([consulta()]))
    mocks.useConsulta.mockImplementation((id: string | null) => detalle(id === ID_CONSULTA ? consulta() : null))
    mocks.useOpcionesEstado.mockReturnValue({ opciones: null, hayError: false })
    estadoFiltro.empresaActivaId = null
    estadoFiltro.cargando = false
    estadoFiltro.hayError = false
    mocks.useFiltroPorEmpresaActiva.mockImplementation(() => {
      const [sobrescritura, setSobrescritura] = useState<{ base: string | null; valor: string | null } | null>(null)
      const valor = sobrescritura && sobrescritura.base === estadoFiltro.empresaActivaId
        ? sobrescritura.valor
        : estadoFiltro.empresaActivaId
      return {
        empresas,
        valor,
        cambiar: (id: string | null) => setSobrescritura({ base: estadoFiltro.empresaActivaId, valor: id }),
        empresaActivaId: estadoFiltro.empresaActivaId,
        cargando: estadoFiltro.cargando,
        hayError: estadoFiltro.hayError,
      }
    })
  })

  afterEach(() => vi.useRealTimers())

  it('muestra título, subtítulo, aviso, fila Tienda y las columnas del prototipo', () => {
    abrir()
    expect(screen.getByRole('heading', { name: 'Consultas', level: 1 })).toBeInTheDocument()
    expect(screen.getByText(/Mensajes del formulario de contacto de las tiendas/)).toBeInTheDocument()
    expect(screen.getByText(/avisa por correo a cada persona según sus preferencias en «Avisos por correo»/)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Todas las tiendas' })).toBeInTheDocument()
    expect(screen.getByText(/Si elegís una empresa en la barra superior, se filtra por esa tienda/)).toBeInTheDocument()
    for (const nombre of ['Estado', 'Cuándo', 'Empresa', 'Contacto', 'Producto', 'Origen']) {
      expect(screen.getByRole('columnheader', { name: nombre })).toBeInTheDocument()
    }
  })

  it('lista la consulta con estado, empresa, contacto, producto y origen, y muestra el pie «N consultas»', () => {
    mocks.useBandejaConsultas.mockReturnValue(bandeja([consulta(), consulta({ id: 'otra', nombre: 'Carlos', contacto: 'carlos@example.com', producto_nombre: 'Funda', origen: 'whatsapp', estado: 'resuelta' })], { total: 2 }))
    abrir()
    const tabla = within(screen.getByRole('table', { name: 'Consultas' }))
    expect(tabla.getByText('Ana Pérez')).toBeInTheDocument()
    expect(tabla.getByText('ana@example.com')).toBeInTheDocument()
    expect(tabla.getByText('Sin producto')).toBeInTheDocument()
    expect(tabla.getByText('Funda')).toBeInTheDocument()
    expect(tabla.getByText('Formulario')).toBeInTheDocument()
    expect(tabla.getByText('WhatsApp')).toBeInTheDocument()
    expect(tabla.getByText('Nueva')).toBeInTheDocument()
    expect(tabla.getByText('Resuelta')).toBeInTheDocument()
    expect(screen.getAllByText('2 consultas').length).toBeGreaterThan(0)
  })

  it('singulariza el pie con una consulta', () => {
    abrir()
    expect(screen.getAllByText('1 consulta').length).toBeGreaterThan(0)
  })

  it('busca por nombre, producto o mensaje después de la pausa de tipeo y vuelve a la página 1', () => {
    vi.useFakeTimers()
    mocks.useBandejaConsultas.mockReturnValue(bandeja([consulta()], { total: 60 }))
    abrir()
    fireEvent.click(screen.getByRole('button', { name: 'Cargar más' }))
    expect(ultimosFiltros().pagina).toBe(2)
    fireEvent.change(screen.getByRole('searchbox', { name: 'Buscar consultas' }), { target: { value: '  ana, (pérez)  ' } })
    act(() => { vi.advanceTimersByTime(300) })
    expect(ultimosFiltros()).toMatchObject({ texto: '  ana, (pérez)  ', pagina: 1 })
  })

  // MSF-595 y MSF-616: estados configurados y aclaración del contador.
  it('los estados configurados de la organización aparecen como filtros y su nombre en la columna Estado', () => {
    mocks.useOpcionesEstado.mockReturnValue({
      opciones: [
        { clave: 'nueva', nombre: 'Nueva', activo: true },
        { clave: 'en_curso', nombre: 'En curso', activo: true },
        { clave: 'resuelta', nombre: 'Resuelta', activo: true },
        { clave: 'c-1', nombre: 'Descartada', activo: true },
        { clave: 'c-2', nombre: 'Archivada', activo: false },
      ],
      hayError: false,
    })
    mocks.useBandejaConsultas.mockReturnValue(bandeja([consulta({ estado: 'c-2' })]))
    abrir()
    const filtros = within(screen.getByRole('group', { name: 'Filtrar por estado' }))
    expect(filtros.getAllByRole('button').map((b) => b.textContent)).toEqual(['Todas', 'Nuevas (3)', 'En curso', 'Resuelta', 'Descartada', 'Archivada (desactivado)'])
    expect(within(screen.getByRole('table')).getByText('Archivada')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Descartada' }))
    expect(ultimosFiltros().estado).toBe('c-1')
  })

  it('con estados configurados y la aclaración del contador, la pantalla no tiene violaciones de axe', async () => {
    estadoFiltro.empresaActivaId = 'e-1'
    mocks.useOpcionesEstado.mockReturnValue({
      opciones: [
        { clave: 'nueva', nombre: 'Nueva', activo: true },
        { clave: 'c-1', nombre: 'Descartada', activo: true },
        { clave: 'c-2', nombre: 'Archivada', activo: false },
      ],
      hayError: false,
    })
    const { container } = abrir()
    fireEvent.click(screen.getByRole('button', { name: 'Todas las tiendas' }))
    expect(await violacionesAxe(container)).toEqual([])
  })

  it('con el filtro de pantalla distinto de la empresa de la barra superior aclara por qué «Nuevas» no coincide con el menú', () => {
    estadoFiltro.empresaActivaId = 'e-1'
    abrir()
    expect(screen.queryByRole('note', { name: /Nuevas/ })).not.toBeInTheDocument()
    expect(screen.queryByText(/El número del menú sigue a la empresa de la barra superior/)).not.toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Todas las tiendas' }))
    expect(screen.getByText(/«Nuevas» cuenta las consultas de la tienda elegida en este filtro. El número del menú sigue a la empresa de la barra superior/)).toBeInTheDocument()
  })

  it('filtra por estado con los chips de la épica (Todas, Nuevas (n), En curso, Resuelta)', () => {
    abrir()
    expect(screen.getByRole('button', { name: 'Nuevas (3)' })).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'En curso' }))
    expect(ultimosFiltros()).toMatchObject({ estado: 'en_curso', pagina: 1 })
    fireEvent.click(screen.getByRole('button', { name: 'Resuelta' }))
    expect(ultimosFiltros()).toMatchObject({ estado: 'resuelta', pagina: 1 })
    fireEvent.click(screen.getByRole('button', { name: 'Todas' }))
    expect(ultimosFiltros()).toMatchObject({ estado: null, pagina: 1 })
  })

  it('filtra por rango de fechas y reinicia la paginación', () => {
    abrir()
    fireEvent.change(screen.getByLabelText('Desde'), { target: { value: '2026-10-01' } })
    fireEvent.change(screen.getByLabelText('Hasta'), { target: { value: '2026-10-23' } })
    expect(ultimosFiltros()).toMatchObject({ desde: '2026-10-01', hasta: '2026-10-23', pagina: 1 })
  })

  it('filtra por tienda desde la fila Tienda', () => {
    abrir()
    expect(ultimosFiltros()).toMatchObject({ empresaId: null })
    fireEvent.click(screen.getByRole('button', { name: 'Mundo JC' }))
    expect(ultimosFiltros()).toMatchObject({ empresaId: 'e-2', pagina: 1 })
  })

  it('con una empresa concreta en la barra superior filtra por ella', () => {
    estadoFiltro.empresaActivaId = 'e-1'
    abrir()
    expect(ultimosFiltros()).toMatchObject({ empresaId: 'e-1' })
  })

  it('«Cargar más» suma la tanda siguiente y cambiar un filtro reinicia desde la tanda 1', () => {
    mocks.useBandejaConsultas.mockImplementation((f: { pagina: number; estado: string | null }) =>
      f.estado === 'resuelta' ? bandeja([consulta({ id: 'r', nombre: 'Rosa' })], { total: 1 })
        : f.pagina === 2 ? bandeja([consulta({ id: 'b', nombre: 'Beto' })], { total: 2 })
          : bandeja([consulta({ id: 'a', nombre: 'Alma' })], { total: 2 }))
    abrir()
    expect(screen.queryByText(/por página/i)).not.toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Cargar más' }))
    expect(ultimosFiltros().pagina).toBe(2)
    expect(screen.getByText('Alma')).toBeInTheDocument()
    expect(screen.getByText('Beto')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Resuelta' }))
    expect(ultimosFiltros()).toMatchObject({ estado: 'resuelta', pagina: 1 })
    expect(screen.getByText('Rosa')).toBeInTheDocument()
    expect(screen.queryByText('Alma')).not.toBeInTheDocument()
    expect(screen.queryByText('Beto')).not.toBeInTheDocument()
  })

  it('búsqueda: reinicia en la tanda 1, solo ve coincidencias y «Cargar más» pide la siguiente con el mismo texto', () => {
    vi.useFakeTimers()
    mocks.useBandejaConsultas.mockImplementation((f: { pagina: number; texto: string }) =>
      f.texto === 'ana'
        ? bandeja([consulta({ id: `a${f.pagina}`, nombre: `Ana ${f.pagina}` })], { total: 2 })
        : bandeja([consulta({ id: `t${f.pagina}`, nombre: `Todos ${f.pagina}` })], { total: 3 }))
    abrir()
    fireEvent.click(screen.getByRole('button', { name: 'Cargar más' }))
    fireEvent.click(screen.getByRole('button', { name: 'Cargar más' }))
    expect(screen.getByText('Todos 3')).toBeInTheDocument()
    fireEvent.change(screen.getByRole('searchbox', { name: 'Buscar consultas' }), { target: { value: 'ana' } })
    act(() => { vi.advanceTimersByTime(300) })
    expect(ultimosFiltros()).toMatchObject({ texto: 'ana', pagina: 1 })
    expect(screen.getByText('Ana 1')).toBeInTheDocument()
    expect(screen.queryByText(/Todos/)).not.toBeInTheDocument()
    expect(screen.getAllByText('2 consultas').length).toBeGreaterThan(0)
    fireEvent.click(screen.getByRole('button', { name: 'Cargar más' }))
    expect(ultimosFiltros()).toMatchObject({ texto: 'ana', pagina: 2 })
    expect(screen.getByText('Ana 1')).toBeInTheDocument()
    expect(screen.getByText('Ana 2')).toBeInTheDocument()
    expect(screen.queryByText(/Todos/)).not.toBeInTheDocument()
  })

  it('muestra la imagen principal solo en las consultas con producto', () => {
    mocks.imagenes.set('prod-1', 'https://ejemplo/prod1.png')
    mocks.useBandejaConsultas.mockReturnValue(bandeja([
      consulta({ producto_id: 'prod-1', producto_nombre: 'Funda' }),
      consulta({ id: 'otra', nombre: 'Carlos' }),
    ], { total: 2 }))
    const { container } = abrir()
    expect(container.querySelector('img[src="https://ejemplo/prod1.png"]')).not.toBeNull()
    expect(container.querySelectorAll('img')).toHaveLength(1)
  })

  it('sin consultas ni filtros muestra el vacío inicial; con filtros, «sin resultados»', () => {
    mocks.useBandejaConsultas.mockReturnValue(bandeja([]))
    abrir()
    expect(screen.getByText('Todavía no hay consultas.')).toBeInTheDocument()
    expect(screen.queryByText('Sin resultados para el filtro.')).not.toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Resuelta' }))
    expect(screen.getByText('Sin resultados para el filtro.')).toBeInTheDocument()
  })

  it('muestra la carga y el error con reintento', () => {
    mocks.useBandejaConsultas.mockReturnValue(bandeja([], { isLoading: true }))
    const { unmount } = abrir()
    expect(screen.getByRole('status', { name: 'Cargando contenido' })).toBeInTheDocument()
    unmount()
    mocks.useBandejaConsultas.mockReturnValue(bandeja([], { isError: true }))
    abrir()
    expect(screen.getByText('No pudimos cargar las consultas.')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Reintentar' }))
    expect(mocks.refetch).toHaveBeenCalledTimes(1)
  })

  it('abrir la fila carga el detalle y deja `?consulta=<id>` en la URL', () => {
    abrir()
    fireEvent.click(screen.getByRole('button', { name: 'Abrir la consulta de Ana Pérez' }))
    expect(mocks.useConsulta).toHaveBeenLastCalledWith(ID_CONSULTA)
    expect(screen.getByText('Consulta de Ana Pérez')).toBeInTheDocument()
  })

  it('el enlace `?consulta=<id>` abre directo el detalle', () => {
    abrir(`/consultas?consulta=${ID_CONSULTA}`)
    expect(mocks.useConsulta).toHaveBeenCalledWith(ID_CONSULTA)
    expect(screen.getByText('Consulta de Ana Pérez')).toBeInTheDocument()
  })

  it('un `?consulta=` que no es un id válido se ignora y no revela nada', () => {
    abrir('/consultas?consulta=no-es-un-id')
    expect(mocks.useConsulta).toHaveBeenLastCalledWith(null)
    expect(screen.queryByText(/^Consulta de /)).not.toBeInTheDocument()
  })

  it('cambiar la empresa activa recarga, vuelve a la página 1 y cierra el detalle abierto', () => {
    vi.useFakeTimers()
    mocks.useBandejaConsultas.mockReturnValue(bandeja([consulta()], { total: 60 }))
    const { rerender } = render(
      <MemoryRouter initialEntries={[`/consultas?consulta=${ID_CONSULTA}`]}>
        <ConsultaList />
      </MemoryRouter>,
    )
    expect(screen.getByText('Consulta de Ana Pérez')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Cargar más', hidden: true }))
    expect(ultimosFiltros().pagina).toBe(2)

    estadoFiltro.empresaActivaId = 'e-2'
    rerender(
      <MemoryRouter initialEntries={[`/consultas?consulta=${ID_CONSULTA}`]}>
        <ConsultaList />
      </MemoryRouter>,
    )
    expect(screen.queryByText('Consulta de Ana Pérez')).not.toBeInTheDocument()
    expect(ultimosFiltros()).toMatchObject({ empresaId: 'e-2', pagina: 1 })
  })

  it('si el cambio de empresa lo produjo la apertura de un aviso de la campana, el detalle pedido queda abierto', () => {
    vi.useFakeTimers()
    mocks.useBandejaConsultas.mockReturnValue(bandeja([consulta()], { total: 60 }))
    const { rerender } = render(
      <MemoryRouter initialEntries={[`/consultas?consulta=${ID_CONSULTA}`]}>
        <ConsultaList />
      </MemoryRouter>,
    )
    registrarAperturaDeAviso('e-2')
    estadoFiltro.empresaActivaId = 'e-2'
    rerender(
      <MemoryRouter initialEntries={[`/consultas?consulta=${ID_CONSULTA}`]}>
        <ConsultaList />
      </MemoryRouter>,
    )
    expect(screen.getByText('Consulta de Ana Pérez')).toBeInTheDocument()
    expect(ultimosFiltros()).toMatchObject({ empresaId: 'e-2', pagina: 1 })

    // La marca se consumió: un segundo cambio de empresa a mano cierra el detalle como siempre (Principio VIII).
    estadoFiltro.empresaActivaId = 'e-3'
    rerender(
      <MemoryRouter initialEntries={[`/consultas?consulta=${ID_CONSULTA}`]}>
        <ConsultaList />
      </MemoryRouter>,
    )
    expect(screen.queryByText('Consulta de Ana Pérez')).not.toBeInTheDocument()
  })

  it('el encabezado ofrece el botón «Interés por WhatsApp» junto a «Respuestas rápidas»', () => {
    abrir()
    expect(screen.getByRole('button', { name: 'Interés por WhatsApp' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Respuestas rápidas' })).toBeInTheDocument()
  })

  it('«Interés por WhatsApp» respeta el permiso: sin nivel de lectura ni edición no aparece', () => {
    mocks.useNivelSeccion.mockReturnValue({ nivel: 'ninguno', isLoading: false })
    abrir()
    expect(screen.queryByRole('button', { name: 'Interés por WhatsApp' })).not.toBeInTheDocument()
  })

  it('Respuestas rápidas: el botón abre el diálogo de la empresa activa y al cambiar de empresa se cierra con aviso (FR-018)', () => {
    estadoFiltro.empresaActivaId = 'e-1'
    const { rerender } = abrir()
    fireEvent.click(screen.getByRole('button', { name: 'Respuestas rápidas' }))
    expect(screen.getByText('Respuestas rápidas · San Javucho')).toBeInTheDocument()
    expect(mocks.useRespuestasRapidas).toHaveBeenLastCalledWith('e-1')

    estadoFiltro.empresaActivaId = 'e-2'
    rerender(<MemoryRouter initialEntries={['/consultas']}><ConsultaList /></MemoryRouter>)
    expect(screen.queryByText('Respuestas rápidas · San Javucho')).not.toBeInTheDocument()
    expect(screen.getByText(/Cambió la empresa activa: se cerró «Respuestas rápidas»/)).toBeInTheDocument()
  })
})

// MSF-176 · B1 · P-6: consultas de origen pedido.
describe('ConsultaList · pedidos de la tienda (B1, P-6)', () => {
  const ID_PEDIDO = 'c1000000-0000-0000-0000-0000000000b1'
  const pedido = (extra: Partial<Consulta> = {}) => consulta({
    id: ID_PEDIDO, origen: 'pedido', nombre: 'Bruno Gómez', contacto: 'bruno@example.com', mensaje: null, items_cantidad: 3,
    cliente_id: null, cliente_numero: null, cliente_nombre: null, ...extra,
  })
  const ITEMS = [
    { orden: 1, producto_id: 'p-1', descripcion: 'Joystick Pro', sku: 'JOY-1', cantidad: 2, precio_referencia: 2500 },
    { orden: 2, producto_id: null, descripcion: 'Cable USB', sku: null, cantidad: 1, precio_referencia: null },
  ]

  beforeEach(() => {
    vi.clearAllMocks()
    mocks.imagenes.clear()
    mocks.useNivelSeccion.mockReturnValue({ nivel: 'edicion', isLoading: false })
    mocks.useConsultasNuevas.mockReturnValue({ total: 1 })
    mocks.useResponsablesConsultas.mockReturnValue({ responsables: [], isLoading: false, isError: false })
    mocks.useRespuestasRapidas.mockReturnValue({ respuestas: [], isLoading: false, isError: false, refetch: vi.fn() })
    mocks.useItemsConsulta.mockReturnValue({ fase: 'lista', items: ITEMS, reintentar: vi.fn() })
    mocks.useBandejaConsultas.mockReturnValue(bandeja([pedido(), pedido({ id: 'c1000000-0000-0000-0000-0000000000b2', items_cantidad: 1 })]))
    mocks.useConsulta.mockImplementation((id: string | null) => detalle(id === ID_PEDIDO ? pedido() : null))
    estadoFiltro.empresaActivaId = null
    estadoFiltro.cargando = false
    estadoFiltro.hayError = false
    mocks.useFiltroPorEmpresaActiva.mockImplementation(() => {
      const [sobrescritura, setSobrescritura] = useState<{ base: string | null; valor: string | null } | null>(null)
      const valor = sobrescritura && sobrescritura.base === estadoFiltro.empresaActivaId ? sobrescritura.valor : estadoFiltro.empresaActivaId
      return { empresas, valor, cambiar: (id: string | null) => setSobrescritura({ base: estadoFiltro.empresaActivaId, valor: id }), empresaActivaId: estadoFiltro.empresaActivaId, cargando: estadoFiltro.cargando, hayError: estadoFiltro.hayError }
    })
  })

  afterEach(() => vi.useRealTimers())

  it('la bandeja muestra el origen «Pedido» y «Pedido de n productos» (singular «1 producto») en la columna Producto', () => {
    abrir()
    const filas = screen.getAllByRole('row').slice(1)
    expect(within(filas[0]).getByText('Pedido')).toBeInTheDocument()
    expect(within(filas[0]).getByText('Pedido de 3 productos')).toBeInTheDocument()
    expect(within(filas[1]).getByText('Pedido de 1 producto')).toBeInTheDocument()
  })

  it('el detalle de un pedido lista los ítems (bloque «Pedido»), la «Nota de la persona» y no muestra «Producto de interés»', () => {
    abrir(`/consultas?consulta=${ID_PEDIDO}`)
    expect(screen.getByText('Consulta de Bruno Gómez')).toBeInTheDocument()
    expect(screen.getByTestId('bloque-pedido')).toBeInTheDocument()
    expect(screen.getByText('Joystick Pro')).toBeInTheDocument()
    expect(screen.getByText('Sin nota')).toBeInTheDocument()
    expect(screen.getByText('Nota de la persona')).toBeInTheDocument()
    expect(screen.queryByText('Producto de interés')).not.toBeInTheDocument()
    expect(mocks.useItemsConsulta).toHaveBeenCalledWith(ID_PEDIDO)
  })

  it('cambiar la empresa activa con un pedido abierto cierra el diálogo y recarga la lista entera (Principio VIII)', () => {
    vi.useFakeTimers()
    const { rerender } = render(<MemoryRouter initialEntries={[`/consultas?consulta=${ID_PEDIDO}`]}><ConsultaList /></MemoryRouter>)
    expect(screen.getByText('Consulta de Bruno Gómez')).toBeInTheDocument()
    expect(screen.getByTestId('bloque-pedido')).toBeInTheDocument()

    estadoFiltro.empresaActivaId = 'e-2'
    rerender(<MemoryRouter initialEntries={[`/consultas?consulta=${ID_PEDIDO}`]}><ConsultaList /></MemoryRouter>)
    expect(screen.queryByText('Consulta de Bruno Gómez')).not.toBeInTheDocument()
    expect(screen.queryByTestId('bloque-pedido')).not.toBeInTheDocument()
    expect(ultimosFiltros()).toMatchObject({ empresaId: 'e-2', pagina: 1 })
  })
})

// Reportes de error de la tienda (CA-201, CA-202, CA-204, CA-205, CA-108): una consulta con origen «error» entra a la bandeja actual.
describe('ConsultaList · reportes de error de la tienda', () => {
  const ID_REPORTE = 'c1000000-0000-0000-0000-0000000000e1'
  const MENSAJE_HOSTIL = '<script>alert(1)</script> javascript:alert(2)'
  const reporte = (extra: Partial<Consulta> = {}) => consulta({
    id: ID_REPORTE, origen: 'error', nombre: null, contacto: null, mensaje: 'El precio de la ficha no coincide con el del carrito',
    producto_id: 'p-1', producto_nombre: 'Joystick Pro', ...extra,
  })

  beforeEach(() => {
    vi.clearAllMocks()
    mocks.imagenes.clear()
    mocks.useNivelSeccion.mockReturnValue({ nivel: 'edicion', isLoading: false })
    mocks.useConsultasNuevas.mockReturnValue({ total: 1 })
    mocks.useResponsablesConsultas.mockReturnValue({ responsables: [], isLoading: false, isError: false })
    mocks.useRespuestasRapidas.mockReturnValue({ respuestas: [], isLoading: false, isError: false, refetch: vi.fn() })
    mocks.useItemsConsulta.mockReturnValue({ fase: 'lista', items: [], reintentar: vi.fn() })
    mocks.useOpcionesEstado.mockReturnValue({
      opciones: [{ clave: 'nueva', nombre: 'Nueva', activo: true }, { clave: 'resuelta', nombre: 'Resuelta', activo: true }],
      isLoading: false, isError: false,
    })
    mocks.useBandejaConsultas.mockReturnValue(bandeja([reporte()]))
    mocks.useConsulta.mockImplementation((id: string | null) => detalle(id === ID_REPORTE ? reporte() : null))
    estadoFiltro.empresaActivaId = null
    estadoFiltro.cargando = false
    estadoFiltro.hayError = false
    mocks.useFiltroPorEmpresaActiva.mockImplementation(() => {
      const [sobrescritura, setSobrescritura] = useState<{ base: string | null; valor: string | null } | null>(null)
      const valor = sobrescritura && sobrescritura.base === estadoFiltro.empresaActivaId ? sobrescritura.valor : estadoFiltro.empresaActivaId
      return { empresas, valor, cambiar: (id: string | null) => setSobrescritura({ base: estadoFiltro.empresaActivaId, valor: id }), empresaActivaId: estadoFiltro.empresaActivaId, cargando: estadoFiltro.cargando, hayError: estadoFiltro.hayError }
    })
  })

  afterEach(() => vi.useRealTimers())

  it('la bandeja rotula el origen «Error reportado», muestra «Sin contacto» y el producto, sin nombre ni contacto (CA-201, CA-202)', () => {
    abrir()
    const fila = screen.getAllByRole('row')[1]
    expect(within(fila).getByText('Error reportado')).toBeInTheDocument()
    expect(within(fila).getByText('Sin contacto')).toBeInTheDocument()
    expect(within(fila).getByText('Joystick Pro')).toBeInTheDocument()
    expect(within(fila).getByText('Nueva')).toBeInTheDocument()
  })

  it('el diálogo muestra «Sin contacto» y NO ofrece «Responder por …»; estado, responsable y nota siguen disponibles (CA-202)', () => {
    abrir(`/consultas?consulta=${ID_REPORTE}`)
    const dialogo = screen.getByRole('dialog')
    expect(within(dialogo).getByText('Sin contacto')).toBeInTheDocument()
    expect(within(dialogo).queryByRole('button', { name: /Responder por/ })).not.toBeInTheDocument()
    expect(within(dialogo).getByRole('combobox', { name: 'Estado' })).toBeEnabled()
    expect(within(dialogo).getByRole('button', { name: 'Guardar' })).toBeInTheDocument()
  })

  it('un reporte que sí dejó contacto ofrece «Responder por» (CA-202)', () => {
    mocks.useConsulta.mockImplementation((id: string | null) => detalle(id === ID_REPORTE ? reporte({ contacto: 'ana@example.com' }) : null))
    abrir(`/consultas?consulta=${ID_REPORTE}`)
    expect(within(screen.getByRole('dialog')).getByRole('button', { name: /Responder por/ })).toBeInTheDocument()
  })

  it('la descripción se pinta siempre como texto, nunca como HTML ni como enlace (CA-108)', () => {
    mocks.useConsulta.mockImplementation((id: string | null) => detalle(id === ID_REPORTE ? reporte({ mensaje: MENSAJE_HOSTIL }) : null))
    abrir(`/consultas?consulta=${ID_REPORTE}`)
    const dialogo = screen.getByRole('dialog')
    expect(within(dialogo).getByText(MENSAJE_HOSTIL)).toBeInTheDocument()
    expect(dialogo.querySelector('script')).toBeNull()
    expect(dialogo.querySelector('a[href^="javascript:"]')).toBeNull()
  })

  it('con solo lectura el reporte se ve pero no se puede cambiar nada (CA-205)', () => {
    mocks.useNivelSeccion.mockReturnValue({ nivel: 'lectura', isLoading: false })
    abrir(`/consultas?consulta=${ID_REPORTE}`)
    const dialogo = screen.getByRole('dialog')
    expect(within(dialogo).getByText(/Solo lectura: tu rol puede ver las consultas pero no cambiarlas/)).toBeInTheDocument()
    expect(within(dialogo).queryByRole('button', { name: 'Guardar' })).not.toBeInTheDocument()
    expect(within(dialogo).queryByRole('button', { name: /Responder por/ })).not.toBeInTheDocument()
  })

  it('cambiar la empresa activa con un reporte abierto cierra el diálogo y recarga la lista desde la página 1 (CA-204)', () => {
    vi.useFakeTimers()
    const { rerender } = render(<MemoryRouter initialEntries={[`/consultas?consulta=${ID_REPORTE}`]}><ConsultaList /></MemoryRouter>)
    expect(screen.getByRole('dialog')).toBeInTheDocument()

    estadoFiltro.empresaActivaId = 'e-2'
    rerender(<MemoryRouter initialEntries={[`/consultas?consulta=${ID_REPORTE}`]}><ConsultaList /></MemoryRouter>)
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(ultimosFiltros()).toMatchObject({ empresaId: 'e-2', pagina: 1 })
  })
})
