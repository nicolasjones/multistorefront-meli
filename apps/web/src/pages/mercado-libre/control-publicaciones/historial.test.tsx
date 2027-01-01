import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router'
import { beforeEach, describe, expect, it, vi } from 'vitest'

// Pestaña Historial (F-MLP-09): los hooks de la pantalla corren REALES; solo se simulan la RPC, las empresas accesibles y el permiso.
const mocks = vi.hoisted(() => ({ rpc: vi.fn(), useEmpresasAccesibles: vi.fn(), useNivelSeccion: vi.fn() }))
vi.mock('../../../lib/supabase', () => ({ supabaseClient: { rpc: mocks.rpc } }))
vi.mock('../../../hooks/useEmpresasAccesibles', () => ({ useEmpresasAccesibles: mocks.useEmpresasAccesibles }))
vi.mock('../../../hooks/useNivelSeccion', () => ({ useNivelSeccion: mocks.useNivelSeccion }))
vi.mock('../../../hooks/useImagenesProductos', () => ({ useImagenesProductos: () => new Map() }))
vi.mock('../../../hooks/useBuscadorCatalogo', () => ({
  useBuscadorCatalogo: () => ({ opciones: [{ id: 'p1', nombre: 'Zapato', sku: 'P-1' }], truncado: false, error: false, cargando: false, buscar: vi.fn() }),
}))
vi.mock('../../../components/pagina/ContextoOrganizacionActiva', () => ({ ContextoOrganizacionActiva: () => <span>Organización: Uno</span> }))

import { ControlPublicaciones } from './index'

const EMPRESAS = [
  { id: 'e1', nombre: 'Tienda Uno', esActiva: true },
  { id: 'e2', nombre: 'Tienda Dos', esActiva: false },
]

const evento = (id: string, empresaId: string, empresaNombre: string, queHizo: string, producto: string) => ({
  id, empresa_id: empresaId, empresa_nombre: empresaNombre, created_at: '2026-12-29T14:02:00Z', persona_id: 'u1', persona_nombre: 'Ana Admin',
  que_hizo: queHizo, publicacion_id: `pub-${id}`, producto_id: `p-${id}`, producto_nombre: producto, producto_sku: `SKU-${id}`,
  cuenta_nombre: 'M1', referencia: 'MLA123',
})
const HISTORIAL: Record<string, unknown[]> = {
  e1: [evento('h1', 'e1', 'Tienda Uno', 'Registró la publicación', 'Zapato rojo'), evento('h2', 'e1', 'Tienda Uno', 'Cambió el estado a «Publicar»', 'Aro dorado')],
  e2: [evento('h3', 'e2', 'Tienda Dos', 'Importó la publicación', 'Collar plata')],
  todas: [evento('h1', 'e1', 'Tienda Uno', 'Registró la publicación', 'Zapato rojo'), evento('h3', 'e2', 'Tienda Dos', 'Importó la publicación', 'Collar plata')],
}

const activar = (empresaActivaId: string) => {
  mocks.useEmpresasAccesibles.mockReturnValue({
    empresas: EMPRESAS.map((e) => ({ ...e, esActiva: e.id === empresaActivaId })), empresaActivaId, isLoading: false, isError: false,
  })
}
const vista = () => (
  <MemoryRouter>
    <ControlPublicaciones />
  </MemoryRouter>
)
const llamadasA = (nombre: string) => mocks.rpc.mock.calls.filter(([n]) => n === nombre).map(([, a]) => a as Record<string, unknown>)
const abrirHistorial = async () => {
  render(vista())
  await screen.findByRole('tab', { name: 'Historial' })
  fireEvent.click(screen.getByRole('tab', { name: 'Historial' }))
}

describe('control de publicaciones: pestaña Historial', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.useNivelSeccion.mockReturnValue({ nivel: 'lectura', isLoading: false })
    mocks.rpc.mockImplementation(async (nombre: string, args: Record<string, unknown>) => {
      const clave = (args.p_empresa as string | null) ?? 'todas'
      if (nombre === 'listar_historial_control') return { data: HISTORIAL[clave] ?? [], error: null }
      if (nombre === 'contar_historial_control') return { data: (HISTORIAL[clave] ?? []).length, error: null }
      if (nombre === 'listar_publicaciones_control') return { data: [], error: null }
      if (nombre === 'contar_publicaciones_control') return { data: 0, error: null }
      if (nombre === 'personas_control_publicaciones') return { data: [{ user_id: 'u1', nombre: 'Ana Admin' }], error: null }
      if (nombre === 'personas_historial_control') return { data: [{ user_id: 'u1', nombre: 'Ana Admin' }, { user_id: 'u9', nombre: 'Carla Editora' }], error: null }
      if (nombre === 'sugerir_cuentas_control') return { data: [{ id: 'c1', empresa_id: 'e1', nombre: 'M1' }], error: null }
      return { data: null, error: null }
    })
  })

  it('lista Cuándo, Persona, Qué hizo y Publicación de la empresa activa, con el total, sin Estado ni búsqueda y sin pedir el Registro', async () => {
    activar('e1')
    await abrirHistorial()
    expect(await screen.findByText('Registró la publicación')).toBeInTheDocument()
    expect(screen.getByText('Cambió el estado a «Publicar»')).toBeInTheDocument()
    expect(screen.getByText('2 movimientos')).toBeInTheDocument()
    for (const nombre of ['Cuándo', 'Persona', 'Qué hizo', 'Publicación']) expect(screen.getByRole('columnheader', { name: nombre })).toBeInTheDocument()
    expect(screen.queryByRole('columnheader', { name: 'Empresa' })).not.toBeInTheDocument()
    expect(screen.queryByRole('group', { name: 'Estado' })).not.toBeInTheDocument()
    expect(screen.queryByLabelText('Buscar')).not.toBeInTheDocument()
    expect(screen.getByText('Zapato rojo')).toBeInTheDocument()
    // «Cuándo» en la hora de Buenos Aires (14:02 UTC = 11:02) y «Persona» con el nombre visible, dentro de la tabla y no solo como opción del filtro.
    const tabla = screen.getByRole('table', { name: 'Historial de cambios' })
    expect(within(tabla).getAllByText('29/12 11:02')).toHaveLength(2)
    expect(within(tabla).getAllByText('Ana Admin')).toHaveLength(2)
    expect(screen.getAllByText('M1 · MLA123')[0].closest('a')).toBeNull()
    expect(llamadasA('listar_historial_control')[0]).toMatchObject({ p_empresa: 'e1' })
    expect(llamadasA('listar_historial_control')[0]).not.toHaveProperty('p_estado')
  })

  it('con «Todas las tiendas» suma la columna Empresa y pide todas las empresas', async () => {
    activar('e1')
    await abrirHistorial()
    await screen.findByText('Registró la publicación')
    fireEvent.click(screen.getByRole('button', { name: 'Todas las tiendas' }))
    expect(await screen.findByText('Importó la publicación')).toBeInTheDocument()
    expect(screen.getByRole('columnheader', { name: 'Empresa' })).toBeInTheDocument()
    expect(llamadasA('listar_historial_control').some((a) => a.p_empresa === null)).toBe(true)
  })

  it('al cambiar la empresa activa recarga el historial (lista, total y opciones de los filtros) y descarta lo anterior', async () => {
    activar('e1')
    const { rerender } = render(vista())
    fireEvent.click(await screen.findByRole('tab', { name: 'Historial' }))
    await screen.findByText('Registró la publicación')

    activar('e2')
    rerender(vista())

    expect(await screen.findByText('Importó la publicación')).toBeInTheDocument()
    expect(screen.queryByText('Registró la publicación')).not.toBeInTheDocument()
    expect(screen.getByText('1 movimiento')).toBeInTheDocument()
    expect(llamadasA('contar_historial_control').some((a) => a.p_empresa === 'e2')).toBe(true)
    expect(llamadasA('personas_historial_control').some((a) => a.p_empresa === 'e2')).toBe(true)
    expect(llamadasA('sugerir_cuentas_control').some((a) => a.p_empresa === 'e2')).toBe(true)
  })

  it('los filtros Persona, Cuenta, Período y Desde–hasta viajan al servidor y Desde–hasta manda sobre el período', async () => {
    activar('e1')
    await abrirHistorial()
    await screen.findByText('Registró la publicación')
    fireEvent.click(await within(screen.getByRole('group', { name: 'Persona' })).findByRole('button', { name: 'Ana Admin' }))
    await waitFor(() => expect(llamadasA('listar_historial_control').some((a) => a.p_persona === 'u1')).toBe(true))
    fireEvent.click(await within(screen.getByRole('group', { name: 'Cuenta' })).findByRole('button', { name: 'M1' }))
    await waitFor(() => expect(llamadasA('listar_historial_control').some((a) => a.p_cuenta === 'c1')).toBe(true))
    fireEvent.click(screen.getByRole('button', { name: 'Hoy' }))
    await waitFor(() => expect(llamadasA('listar_historial_control').some((a) => a.p_periodo === 'hoy')).toBe(true))
    fireEvent.change(screen.getByLabelText('Desde'), { target: { value: '2026-12-01' } })
    await waitFor(() => expect(llamadasA('listar_historial_control').some((a) => a.p_desde === '2026-12-01' && a.p_periodo === null)).toBe(true))
  })

  it('«Cargar más» pide la tanda siguiente con el cursor (momento e id) y la suma a lo ya mostrado', async () => {
    activar('e1')
    const tanda = Array.from({ length: 50 }, (_, i) => evento(`x${String(i).padStart(2, '0')}`, 'e1', 'Tienda Uno', 'Editó la publicación', `Producto ${i}`))
    const base = mocks.rpc.getMockImplementation()!
    mocks.rpc.mockImplementation(async (n: string, a: Record<string, unknown>) => {
      if (n === 'listar_historial_control') return { data: a.p_cursor_id ? [evento('z1', 'e1', 'Tienda Uno', 'Vinculó la publicación', 'Producto final')] : tanda, error: null }
      if (n === 'contar_historial_control') return { data: 51, error: null }
      return base(n, a)
    })
    await abrirHistorial()
    await screen.findByText('Producto 0')
    expect(screen.getByText('51 movimientos')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: /Cargar más/ }))
    expect(await screen.findByText('Producto final')).toBeInTheDocument()
    expect(screen.getByText('Producto 0')).toBeInTheDocument()
    expect(llamadasA('listar_historial_control').at(-1)).toMatchObject({ p_cursor_id: 'x49', p_cursor_creado: '2026-12-29T14:02:00Z' })
  })

  it('si falla muestra el error con «Reintentar» y recupera la lista', async () => {
    activar('e1')
    let falla = true
    const base = mocks.rpc.getMockImplementation()!
    mocks.rpc.mockImplementation(async (n: string, a: Record<string, unknown>) =>
      n === 'listar_historial_control' && falla ? { data: null, error: { code: 'XX000' } } : base(n, a))
    await abrirHistorial()
    expect(await screen.findByText('No pudimos cargar el historial.')).toBeInTheDocument()
    falla = false
    fireEvent.click(screen.getByRole('button', { name: /Reintentar/ }))
    expect(await screen.findByText('Registró la publicación')).toBeInTheDocument()
  })

  it('sin movimientos muestra el estado vacío; con filtros lo dice distinto', async () => {
    activar('e1')
    const base = mocks.rpc.getMockImplementation()!
    mocks.rpc.mockImplementation(async (n: string, a: Record<string, unknown>) => {
      if (n === 'listar_historial_control') return { data: [], error: null }
      if (n === 'contar_historial_control') return { data: 0, error: null }
      return base(n, a)
    })
    await abrirHistorial()
    expect(await screen.findByText('Todavía no hay movimientos en el historial')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Hoy' }))
    expect(await screen.findByText('No hay movimientos con esos filtros')).toBeInTheDocument()
  })

  it('el Historial ofrece como Persona a quienes actuaron (no solo a quienes cargaron) y filtra por ellos', async () => {
    activar('e1')
    await abrirHistorial()
    await screen.findByText('Registró la publicación')
    fireEvent.click(await within(screen.getByRole('group', { name: 'Persona' })).findByRole('button', { name: 'Carla Editora' }))
    await waitFor(() => expect(llamadasA('listar_historial_control').some((a) => a.p_persona === 'u9')).toBe(true))
    expect(llamadasA('personas_historial_control').length).toBeGreaterThan(0)
  })

  it('el Historial es de solo lectura y el Registro (pestaña oculta) no consulta nada aunque cambien los filtros', async () => {
    activar('e1')
    await abrirHistorial()
    await screen.findByText('Registró la publicación')
    const tabla = screen.getByRole('table', { name: 'Historial de cambios' })
    expect(within(tabla).queryByRole('button')).not.toBeInTheDocument()
    const registroAntes = llamadasA('listar_publicaciones_control').length + llamadasA('contar_publicaciones_control').length
    fireEvent.click(screen.getByRole('button', { name: 'Hoy' }))
    fireEvent.change(screen.getByLabelText('Desde'), { target: { value: '2026-12-01' } })
    await waitFor(() => expect(llamadasA('listar_historial_control').some((a) => a.p_desde === '2026-12-01')).toBe(true))
    expect(llamadasA('listar_publicaciones_control').length + llamadasA('contar_publicaciones_control').length).toBe(registroAntes)
  })

  it('guardar desde la pestaña Historial recarga solo el Historial', async () => {
    mocks.useNivelSeccion.mockReturnValue({ nivel: 'edicion', isLoading: false })
    activar('e1')
    const base = mocks.rpc.getMockImplementation()!
    mocks.rpc.mockImplementation(async (n: string, a: Record<string, unknown>) =>
      n === 'guardar_publicacion_control' ? { data: { id: 'n1', updated_at: 't', hubo_cambios: true }, error: null } : base(n, a))
    await abrirHistorial()
    await screen.findByText('Registró la publicación')
    const registroAntes = llamadasA('listar_publicaciones_control').length
    const historialAntes = llamadasA('listar_historial_control').length
    fireEvent.click(screen.getByRole('button', { name: '+ Registrar publicación' }))
    const dialogo = await screen.findByRole('dialog', { name: 'Registrar publicación' })
    fireEvent.mouseDown(within(dialogo).getByLabelText(/Producto/))
    fireEvent.click(await screen.findByRole('option', { name: /Zapato/ }))
    expect(await within(dialogo).findByRole('button', { name: 'M1' })).toHaveAttribute('aria-pressed', 'true')
    fireEvent.click(within(dialogo).getByRole('button', { name: 'Guardar' }))
    await waitFor(() => expect(llamadasA('guardar_publicacion_control')).toHaveLength(1))
    await waitFor(() => expect(llamadasA('listar_historial_control').length).toBeGreaterThan(historialAntes))
    // El Registro está oculto: no se consulta (se recarga al volver a esa pestaña).
    expect(llamadasA('listar_publicaciones_control').length).toBe(registroAntes)
  })
})
