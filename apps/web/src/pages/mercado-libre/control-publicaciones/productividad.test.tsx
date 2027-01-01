import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router'
import { beforeEach, describe, expect, it, vi } from 'vitest'

// Pestaña Productividad (F-MLP-10): los hooks de la pantalla corren REALES; solo se simulan la RPC, las empresas accesibles y el permiso.
const mocks = vi.hoisted(() => ({ rpc: vi.fn(), useEmpresasAccesibles: vi.fn(), useNivelSeccion: vi.fn() }))
vi.mock('../../../lib/supabase', () => ({ supabaseClient: { rpc: mocks.rpc } }))
vi.mock('../../../hooks/useEmpresasAccesibles', () => ({ useEmpresasAccesibles: mocks.useEmpresasAccesibles }))
vi.mock('../../../hooks/useNivelSeccion', () => ({ useNivelSeccion: mocks.useNivelSeccion }))
vi.mock('../../../hooks/useImagenesProductos', () => ({ useImagenesProductos: () => new Map() }))
vi.mock('../../../hooks/useBuscadorCatalogo', () => ({
  useBuscadorCatalogo: () => ({ opciones: [], truncado: false, error: false, cargando: false, buscar: vi.fn() }),
}))
vi.mock('../../../components/pagina/ContextoOrganizacionActiva', () => ({ ContextoOrganizacionActiva: () => <span>Organización: Uno</span> }))

import { ControlPublicaciones } from './index'

const EMPRESAS = [
  { id: 'e1', nombre: 'Tienda Uno', esActiva: true },
  { id: 'e2', nombre: 'Tienda Dos', esActiva: false },
]

const persona = (id: string, nombre: string, cargadas: number, subidas: number, vinculadas: number, pendientes: number, unidades: number, comparacion: number) => (
  { persona_id: id, persona_nombre: nombre, cargadas, subidas, vinculadas, pendientes, unidades, comparacion }
)
const PRODUCTIVIDAD: Record<string, unknown[]> = {
  e1: [persona('u1', 'Ana Admin', 3, 2, 1, 1, 6, 0.6), persona('u2', 'Beto Lector', 2, 1, 1, 1, 6, 0.4)],
  e2: [persona('u3', 'Dora Dos', 4, 4, 0, 0, 9, 1)],
  tercios: [persona('u1', 'Ana Admin', 1, 1, 0, 0, 1, 1 / 3), persona('u2', 'Beto Lector', 1, 1, 0, 0, 1, 1 / 3), persona('u3', 'Dora Dos', 1, 1, 0, 0, 1, 1 / 3)],
  todas: [persona('u1', 'Ana Admin', 3, 2, 1, 1, 6, 0.6), persona('u2', 'Beto Lector', 2, 1, 1, 1, 6, 0.4)],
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
const abrirProductividad = async () => {
  render(vista())
  fireEvent.click(await screen.findByRole('tab', { name: 'Productividad' }))
}

describe('control de publicaciones: pestaña Productividad', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.useNivelSeccion.mockReturnValue({ nivel: 'lectura', isLoading: false })
    mocks.rpc.mockImplementation(async (nombre: string, args: Record<string, unknown>) => {
      const clave = (args.p_empresa as string | null) ?? 'todas'
      if (nombre === 'productividad_control') return { data: PRODUCTIVIDAD[clave] ?? [], error: null }
      if (nombre === 'listar_publicaciones_control') return { data: [], error: null }
      if (nombre === 'contar_publicaciones_control') return { data: 0, error: null }
      if (nombre === 'personas_control_publicaciones') return { data: [{ user_id: 'u1', nombre: 'Ana Admin' }], error: null }
      if (nombre === 'sugerir_cuentas_control') return { data: [{ id: 'c1', empresa_id: 'e1', nombre: 'M1' }], error: null }
      return { data: null, error: null }
    })
  })

  it('muestra por persona Cargadas, Subidas, Vinculadas, Pendientes de publicar, Unidades y Comparación, sin Estado ni búsqueda', async () => {
    activar('e1')
    await abrirProductividad()
    const tabla = await screen.findByRole('table', { name: 'Productividad por persona' })
    for (const nombre of ['Persona', 'Cargadas', 'Subidas', 'Vinculadas', 'Pendientes de publicar', 'Unidades', 'Comparación']) {
      expect(within(tabla).getByRole('columnheader', { name: nombre })).toBeInTheDocument()
    }
    const filaAna = within(tabla).getByText('Ana Admin').closest('tr') as HTMLElement
    expect(within(filaAna).getAllByRole('cell').map((c) => c.textContent).slice(1, 6)).toEqual(['3', '2', '1', '1', '6'])
    expect(screen.getByText('2 personas')).toBeInTheDocument()
    expect(screen.queryByRole('group', { name: 'Estado' })).not.toBeInTheDocument()
    expect(screen.queryByLabelText('Buscar')).not.toBeInTheDocument()
    expect(llamadasA('productividad_control')[0]).toMatchObject({ p_empresa: 'e1' })
    expect(llamadasA('productividad_control')[0]).not.toHaveProperty('p_estado')
  })

  it('la barra de Comparación suma 100 % entre las personas mostradas', async () => {
    activar('e1')
    await abrirProductividad()
    const tabla = await screen.findByRole('table', { name: 'Productividad por persona' })
    const barras = within(tabla).getAllByRole('progressbar')
    expect(barras.map((b) => Number(b.getAttribute('aria-valuenow')))).toEqual([60, 40])
    expect(barras.reduce((suma, b) => suma + Number(b.getAttribute('aria-valuenow')), 0)).toBe(100)
  })

  it('Cambiar Persona, Cuenta, Período o Desde–hasta recalcula la tabla; sin datos dice «Sin publicaciones en el período»', async () => {
    activar('e1')
    await abrirProductividad()
    await screen.findByText('Ana Admin')
    fireEvent.click(await within(screen.getByRole('group', { name: 'Persona' })).findByRole('button', { name: 'Ana Admin' }))
    await waitFor(() => expect(llamadasA('productividad_control').some((a) => a.p_persona === 'u1')).toBe(true))
    fireEvent.click(await within(screen.getByRole('group', { name: 'Cuenta' })).findByRole('button', { name: 'M1' }))
    await waitFor(() => expect(llamadasA('productividad_control').some((a) => a.p_cuenta === 'c1')).toBe(true))
    fireEvent.click(screen.getByRole('button', { name: 'Hoy' }))
    await waitFor(() => expect(llamadasA('productividad_control').some((a) => a.p_periodo === 'hoy')).toBe(true))
    fireEvent.change(screen.getByLabelText('Desde'), { target: { value: '2026-12-01' } })
    await waitFor(() => expect(llamadasA('productividad_control').some((a) => a.p_desde === '2026-12-01' && a.p_periodo === null)).toBe(true))

    const base = mocks.rpc.getMockImplementation()!
    mocks.rpc.mockImplementation(async (n: string, a: Record<string, unknown>) => (n === 'productividad_control' ? { data: [], error: null } : base(n, a)))
    fireEvent.change(screen.getByLabelText('Hasta'), { target: { value: '2026-12-02' } })
    expect(await screen.findByText('Sin publicaciones en el período')).toBeInTheDocument()
  })

  it('con tres personas iguales las barras suman 100 % sin redondear cada una', async () => {
    activar('e1')
    const base = mocks.rpc.getMockImplementation()!
    mocks.rpc.mockImplementation(async (n: string, a: Record<string, unknown>) => (n === 'productividad_control' ? { data: PRODUCTIVIDAD.tercios, error: null } : base(n, a)))
    await abrirProductividad()
    const tabla = await screen.findByRole('table', { name: 'Productividad por persona' })
    const textos = within(tabla).getAllByText(/^\d+,\d %$/).map((e) => Number((e.textContent ?? '').replace(' %', '').replace(',', '.')))
    expect(textos).toHaveLength(3)
    expect(textos.reduce((s, n) => s + n, 0)).toBeCloseTo(100, 6)
  })

  it('una respuesta lenta anterior no pisa a la del filtro nuevo (última petición gana)', async () => {
    activar('e1')
    const base = mocks.rpc.getMockImplementation()!
    let soltarLenta: (v: unknown) => void = () => {}
    mocks.rpc.mockImplementation((n: string, a: Record<string, unknown>) => {
      if (n === 'productividad_control' && a.p_periodo === null && a.p_persona === null && llamadasA('productividad_control').length === 1) {
        return new Promise((resolver) => { soltarLenta = resolver })
      }
      return base(n, a)
    })
    await abrirProductividad()
    await waitFor(() => expect(llamadasA('productividad_control')).toHaveLength(1))
    fireEvent.click(screen.getByRole('button', { name: 'Hoy' }))
    expect(await screen.findByText('Ana Admin')).toBeInTheDocument()
    soltarLenta({ data: [persona('u9', 'Respuesta Vieja', 9, 9, 0, 0, 9, 1)], error: null })
    await new Promise((r) => setTimeout(r, 20))
    expect(screen.queryByText('Respuesta Vieja')).not.toBeInTheDocument()
  })

  it('mientras se está en Registro o Historial no consulta la productividad', async () => {
    activar('e1')
    render(vista())
    await screen.findByRole('tab', { name: 'Registro' })
    fireEvent.click(screen.getByRole('button', { name: 'Hoy' }))
    fireEvent.click(screen.getByRole('tab', { name: 'Historial' }))
    fireEvent.click(screen.getByRole('button', { name: 'Hoy' }))
    await waitFor(() => expect(llamadasA('listar_historial_control').length).toBeGreaterThan(0))
    expect(llamadasA('productividad_control')).toHaveLength(0)
  })

  it('con «Todas las tiendas» pide todas las empresas y no agrega una columna Empresa (es por persona)', async () => {
    activar('e1')
    await abrirProductividad()
    await screen.findByText('Ana Admin')
    fireEvent.click(screen.getByRole('button', { name: 'Todas las tiendas' }))
    await waitFor(() => expect(llamadasA('productividad_control').some((a) => a.p_empresa === null)).toBe(true))
    expect(screen.queryByRole('columnheader', { name: 'Empresa' })).not.toBeInTheDocument()
  })

  it('al cambiar la empresa activa recalcula todo (tabla, total y opciones de los filtros) y descarta lo anterior', async () => {
    activar('e1')
    const { rerender } = render(vista())
    fireEvent.click(await screen.findByRole('tab', { name: 'Productividad' }))
    await screen.findByText('Ana Admin')

    activar('e2')
    rerender(vista())

    expect(await screen.findByText('Dora Dos')).toBeInTheDocument()
    expect(within(screen.getByRole('table', { name: 'Productividad por persona' })).queryByText('Ana Admin')).not.toBeInTheDocument()
    expect(screen.getByText('1 persona')).toBeInTheDocument()
    expect(llamadasA('productividad_control').some((a) => a.p_empresa === 'e2')).toBe(true)
    expect(llamadasA('personas_control_publicaciones').some((a) => a.p_empresa === 'e2')).toBe(true)
    expect(llamadasA('sugerir_cuentas_control').some((a) => a.p_empresa === 'e2')).toBe(true)
  })

  it('si falla muestra el error con «Reintentar» y recupera la tabla', async () => {
    activar('e1')
    let falla = true
    const base = mocks.rpc.getMockImplementation()!
    mocks.rpc.mockImplementation(async (n: string, a: Record<string, unknown>) =>
      n === 'productividad_control' && falla ? { data: null, error: { code: 'XX000' } } : base(n, a))
    await abrirProductividad()
    expect(await screen.findByText('No pudimos calcular la productividad.')).toBeInTheDocument()
    falla = false
    fireEvent.click(screen.getByRole('button', { name: /Reintentar/ }))
    expect(await screen.findByText('Ana Admin')).toBeInTheDocument()
  })

  it('las pestañas ocultas no consultan nada aunque cambien los filtros', async () => {
    activar('e1')
    await abrirProductividad()
    await screen.findByText('Ana Admin')
    const ocultas = () => ['listar_publicaciones_control', 'contar_publicaciones_control', 'listar_historial_control', 'contar_historial_control']
      .reduce((suma, n) => suma + llamadasA(n).length, 0)
    const antes = ocultas()
    fireEvent.click(screen.getByRole('button', { name: 'Hoy' }))
    await waitFor(() => expect(llamadasA('productividad_control').some((a) => a.p_periodo === 'hoy')).toBe(true))
    expect(ocultas()).toBe(antes)
  })

  it('es de solo lectura: la tabla no ofrece acciones y el nombre visible no trae correos', async () => {
    activar('e1')
    await abrirProductividad()
    const tabla = await screen.findByRole('table', { name: 'Productividad por persona' })
    expect(within(tabla).queryByRole('button')).not.toBeInTheDocument()
    expect(tabla.textContent).not.toMatch(/@/)
  })
})
