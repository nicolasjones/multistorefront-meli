import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router'
import { beforeEach, describe, expect, it, vi } from 'vitest'

// Los hooks de la pantalla corren REALES: solo se simulan la RPC de Supabase, las empresas accesibles, el nivel de permiso y el buscador
// de productos del diálogo.
const mocks = vi.hoisted(() => ({ rpc: vi.fn(), codigoWeb: vi.fn(), useEmpresasAccesibles: vi.fn(), useNivelSeccion: vi.fn() }))
vi.mock('../../../lib/supabase', () => ({
  supabaseClient: {
    rpc: mocks.rpc,
    // Solo se usa para leer el código web del producto elegido.
    schema: () => ({ from: () => ({ select: () => ({ eq: (_c: string, id: string) => ({ maybeSingle: () => mocks.codigoWeb(id) }) }) }) }),
  },
}))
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

const fila = (id: string, empresaId: string, empresaNombre: string, producto: string) => ({
  id, empresa_id: empresaId, empresa_nombre: empresaNombre, fecha: '2026-12-30', producto_id: `p-${id}`, producto_nombre: producto,
  producto_sku: `SKU-${id}`, cuenta_id: 'c1', cuenta_nombre: 'M1', accion: 'Subida', cantidad: 3, suma_stock: false, estado: 'Revisar',
  referencia: 'MLA123', cargado_por: 'u1', cargado_por_nombre: 'Ana Admin', created_at: '2026-12-30T09:00:00Z', updated_at: '2026-12-30T10:00:00Z',
})
const LISTADO: Record<string, unknown[]> = {
  e1: [fila('a', 'e1', 'Tienda Uno', 'Zapato rojo')],
  e2: [fila('b', 'e2', 'Tienda Dos', 'Aro dorado')],
  todas: [fila('a', 'e1', 'Tienda Uno', 'Zapato rojo'), fila('b', 'e2', 'Tienda Dos', 'Aro dorado')],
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

describe('control de publicaciones: pantalla', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.useNivelSeccion.mockReturnValue({ nivel: 'edicion', isLoading: false })
    mocks.codigoWeb.mockResolvedValue({ data: { codigo_web: '1042' }, error: null })
    mocks.rpc.mockImplementation(async (nombre: string, args: Record<string, unknown>) => {
      const clave = (args.p_empresa as string | null) ?? 'todas'
      if (nombre === 'listar_publicaciones_control') return { data: LISTADO[clave] ?? [], error: null }
      if (nombre === 'contar_publicaciones_control') return { data: (LISTADO[clave] ?? []).length, error: null }
      if (nombre === 'personas_control_publicaciones') return { data: [{ user_id: 'u1', nombre: 'Ana Admin' }], error: null }
      if (nombre === 'sugerir_cuentas_control') return { data: [{ id: 'c1', empresa_id: 'e1', nombre: 'M1' }], error: null }
      if (nombre === 'guardar_publicacion_control') return { data: { id: 'n1', updated_at: 't', hubo_cambios: true }, error: null }
      return { data: null, error: null }
    })
  })

  it('lista las publicaciones de la empresa activa con el total, la referencia como texto y sin columna Empresa', async () => {
    activar('e1')
    render(vista())
    expect(await screen.findByText('Zapato rojo')).toBeInTheDocument()
    expect(screen.getByText('1 publicación')).toBeInTheDocument()
    expect(screen.getByText('MLA123').closest('a')).toBeNull()
    expect(screen.queryByRole('columnheader', { name: 'Empresa' })).not.toBeInTheDocument()
    expect(screen.queryByText('Aro dorado')).not.toBeInTheDocument()
  })

  it('con «Todas las tiendas» suma la columna Empresa y pide todas las empresas', async () => {
    activar('e1')
    render(vista())
    await screen.findByText('Zapato rojo')
    fireEvent.click(screen.getByRole('button', { name: 'Todas las tiendas' }))
    expect(await screen.findByText('Aro dorado')).toBeInTheDocument()
    expect(screen.getByRole('columnheader', { name: 'Empresa' })).toBeInTheDocument()
    expect(llamadasA('listar_publicaciones_control').some((a) => a.p_empresa === null)).toBe(true)
  })

  it('sin permiso de edición no hay «Registrar» ni «Editar»', async () => {
    mocks.useNivelSeccion.mockReturnValue({ nivel: 'lectura', isLoading: false })
    activar('e1')
    render(vista())
    await screen.findByText('Zapato rojo')
    expect(screen.queryByRole('button', { name: /Registrar publicación/ })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /^Editar/ })).not.toBeInTheDocument()
  })

  it('sin lectura muestra «Sin permiso» y no consulta nada', () => {
    mocks.useNivelSeccion.mockReturnValue({ nivel: 'ninguno', isLoading: false })
    activar('e1')
    render(vista())
    expect(screen.getByText('Sin permiso')).toBeInTheDocument()
    expect(llamadasA("listar_publicaciones_control")).toHaveLength(0)
  })

  it('registra una publicación: valida primero y manda empresa, producto, cuenta y estado', async () => {
    activar('e1')
    render(vista())
    await screen.findByText('Zapato rojo')
    fireEvent.click(screen.getByRole('button', { name: '+ Registrar publicación' }))
    const dialogo = await screen.findByRole('dialog', { name: 'Registrar publicación' })
    fireEvent.click(within(dialogo).getByRole('button', { name: 'Guardar' }))
    expect(await within(dialogo).findByText('Falta el producto.')).toBeInTheDocument()
    expect(llamadasA('guardar_publicacion_control')).toHaveLength(0)

    fireEvent.mouseDown(within(dialogo).getByLabelText(/Producto/))
    fireEvent.click(await screen.findByRole('option', { name: /Zapato/ }))
    // Con una sola cuenta queda marcada; otra se escribe en «Otra cuenta».
    const cuentas = await within(dialogo).findByRole('group', { name: 'Cuenta' })
    expect(within(cuentas).getByRole('button', { name: 'M1' })).toHaveAttribute('aria-pressed', 'true')
    fireEvent.click(within(cuentas).getByRole('button', { name: 'Otra cuenta' }))
    fireEvent.change(within(dialogo).getByLabelText(/^Nombre de la cuenta/), { target: { value: 'M2' } })
    fireEvent.click(within(dialogo).getByRole('button', { name: 'Guardar' }))

    await waitFor(() => expect(llamadasA('guardar_publicacion_control')).toHaveLength(1))
    expect(llamadasA('guardar_publicacion_control')[0]).toMatchObject({
      p_empresa: 'e1', p_producto: 'p1', p_cuenta_nombre: 'M2', p_accion: 'Subida', p_cantidad: 1, p_suma_stock: false, p_estado: 'Revisar', p_id: null,
    })
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    expect(screen.getByText('Publicación registrada.')).toBeInTheDocument()
  })

  it('muestra «Esa publicación ya está registrada» si la referencia está repetida y deja el diálogo abierto', async () => {
    activar('e1')
    const base = mocks.rpc.getMockImplementation()!
    mocks.rpc.mockImplementation(async (n: string, a: Record<string, unknown>) =>
      n === 'guardar_publicacion_control' ? { data: null, error: { code: 'PT409' } } : base(n, a))
    render(vista())
    await screen.findByText('Zapato rojo')
    fireEvent.click(screen.getByRole('button', { name: /Editar la publicación de Zapato rojo/ }))
    const dialogo = await screen.findByRole('dialog', { name: 'Editar publicación' })
    fireEvent.click(within(dialogo).getByRole('button', { name: 'Guardar' }))
    expect(await within(dialogo).findByText('Esa publicación ya está registrada')).toBeInTheDocument()
    expect(screen.getByRole('dialog', { name: 'Editar publicación' })).toBeInTheDocument()
    expect(llamadasA('guardar_publicacion_control')[0]).toMatchObject({ p_id: 'a', p_actualizado: '2026-12-30T10:00:00Z' })
  })

  it('al cambiar la empresa activa con el diálogo abierto recarga todo, cierra el diálogo con aviso y no guarda nada', async () => {
    activar('e1')
    const { rerender } = render(vista())
    await screen.findByText('Zapato rojo')
    fireEvent.click(screen.getByRole('button', { name: '+ Registrar publicación' }))
    await screen.findByRole('dialog', { name: 'Registrar publicación' })

    activar('e2')
    rerender(vista())

    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    expect(screen.getByText(/Cambiaste de empresa: cerramos el diálogo sin guardar nada/)).toBeInTheDocument()
    expect(await screen.findByText('Aro dorado')).toBeInTheDocument()
    expect(screen.queryByText('Zapato rojo')).not.toBeInTheDocument()
    expect(llamadasA('guardar_publicacion_control')).toHaveLength(0)
    // Las opciones de Persona y Cuenta también se piden de nuevo para la empresa nueva.
    expect(llamadasA('personas_control_publicaciones').some((a) => a.p_empresa === 'e2')).toBe(true)
    expect(llamadasA('sugerir_cuentas_control').some((a) => a.p_empresa === 'e2')).toBe(true)
  })

  it('si otra persona editó la publicación, avisa, deja el diálogo abierto y recarga la lista', async () => {
    activar('e1')
    const base = mocks.rpc.getMockImplementation()!
    mocks.rpc.mockImplementation(async (n: string, a: Record<string, unknown>) =>
      n === 'guardar_publicacion_control' ? { data: null, error: { code: 'PT412' } } : base(n, a))
    render(vista())
    await screen.findByText('Zapato rojo')
    fireEvent.click(screen.getByRole('button', { name: /Editar la publicación de Zapato rojo/ }))
    const dialogo = await screen.findByRole('dialog', { name: 'Editar publicación' })
    const antes = llamadasA('listar_publicaciones_control').length
    fireEvent.click(within(dialogo).getByRole('button', { name: 'Guardar' }))
    expect(await within(dialogo).findByText(/Otra persona editó esta publicación/)).toBeInTheDocument()
    await waitFor(() => expect(llamadasA('listar_publicaciones_control').length).toBeGreaterThan(antes))
  })

  it('«Cargar más» pide la tanda siguiente con el cursor de la última fila y la suma a lo ya mostrado', async () => {
    activar('e1')
    const tanda = Array.from({ length: 50 }, (_, i) => ({ ...fila(`x${String(i).padStart(2, '0')}`, 'e1', 'Tienda Uno', `Producto ${i}`), fecha: '2026-12-30' }))
    const base = mocks.rpc.getMockImplementation()!
    mocks.rpc.mockImplementation(async (n: string, a: Record<string, unknown>) => {
      if (n === 'listar_publicaciones_control') {
        return { data: a.p_cursor_id ? [{ ...fila('z1', 'e1', 'Tienda Uno', 'Producto final'), fecha: '2026-12-29' }] : tanda, error: null }
      }
      if (n === 'contar_publicaciones_control') return { data: 51, error: null }
      return base(n, a)
    })
    render(vista())
    await screen.findByText('Producto 0')
    fireEvent.click(screen.getByRole('button', { name: /Cargar más/ }))
    expect(await screen.findByText('Producto final')).toBeInTheDocument()
    expect(screen.getByText('Producto 0')).toBeInTheDocument()
    expect(llamadasA('listar_publicaciones_control').some((a) => a.p_cursor_id === 'x49' && a.p_cursor_fecha === '2026-12-30' && a.p_cursor_creado === '2026-12-30T09:00:00Z')).toBe(true)
  })

  it('una edición sin cambios avisa que no había nada que guardar', async () => {
    activar('e1')
    const base = mocks.rpc.getMockImplementation()!
    mocks.rpc.mockImplementation(async (n: string, a: Record<string, unknown>) =>
      n === 'guardar_publicacion_control' ? { data: { id: 'a', updated_at: '2026-12-30T10:00:00Z', hubo_cambios: false }, error: null } : base(n, a))
    render(vista())
    await screen.findByText('Zapato rojo')
    fireEvent.click(screen.getByRole('button', { name: /Editar la publicación de Zapato rojo/ }))
    const dialogo = await screen.findByRole('dialog', { name: 'Editar publicación' })
    fireEvent.click(within(dialogo).getByRole('button', { name: 'Guardar' }))
    expect(await screen.findByText('No había cambios que guardar.')).toBeInTheDocument()
    expect(screen.queryByText('Publicación actualizada.')).not.toBeInTheDocument()
  })

  it('un error al listar ofrece reintentar', async () => {
    activar('e1')
    const base = mocks.rpc.getMockImplementation()!
    mocks.rpc.mockImplementation(async (n: string, a: Record<string, unknown>) =>
      n === 'listar_publicaciones_control' ? { data: null, error: { code: 'XX000' } } : base(n, a))
    render(vista())
    expect(await screen.findByText('No pudimos cargar las publicaciones.')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /Reintentar/ })).toBeInTheDocument()
  })

  const abrirEdicion = async () => {
    activar('e1')
    render(vista())
    await screen.findByText('Zapato rojo')
    fireEvent.click(screen.getByRole('button', { name: /Editar la publicación de Zapato rojo/ }))
    return screen.findByRole('dialog', { name: 'Editar publicación' })
  }

  it('la tabla muestra «Código web», la fecha corta y el estado y la cuenta como chips', async () => {
    const base = mocks.rpc.getMockImplementation()!
    mocks.rpc.mockImplementation(async (n: string, a: Record<string, unknown>) =>
      n === 'listar_publicaciones_control' ? { data: [{ ...fila('a', 'e1', 'Tienda Uno', 'Zapato rojo'), producto_codigo_web: '1042' }], error: null } : base(n, a))
    activar('e1')
    render(vista())
    await screen.findByText('Zapato rojo')
    expect(screen.getByRole('columnheader', { name: 'Código web' })).toBeInTheDocument()
    const tabla = screen.getByRole('table', { name: 'Publicaciones registradas' })
    expect(within(tabla).getByText('1042')).toBeInTheDocument()
    expect(within(tabla).getByText(/^30\/12(\/2026)?$/)).toBeInTheDocument()
    expect(within(tabla).getByText('Revisar').closest('.MuiChip-root')).not.toBeNull()
    expect(within(tabla).getByText('M1').closest('.MuiChip-root')).not.toBeNull()
  })

  it('el período va «Todo», «Hoy», «Últimos 7 días»; con Desde–hasta marca «Todo» y tocarlo limpia las fechas', async () => {
    activar('e1')
    render(vista())
    await screen.findByText('Zapato rojo')
    const periodo = screen.getByRole('group', { name: 'Período' })
    expect(within(periodo).getAllByRole('button').map((b) => b.textContent)).toEqual(['Todo', 'Hoy', 'Últimos 7 días'])
    fireEvent.change(screen.getByLabelText('Desde'), { target: { value: '2026-12-01' } })
    const todo = within(periodo).getByRole('button', { name: 'Todo' })
    expect(todo).toHaveAttribute('aria-pressed', 'true')
    fireEvent.click(todo)
    expect(screen.getByLabelText('Desde')).toHaveValue('')
  })

  it('«Importar Excel», «Exportar» y «Registrar» están en las tres pestañas y el filtro Persona se mantiene entre ellas', async () => {
    activar('e1')
    render(vista())
    await screen.findByText('Zapato rojo')
    fireEvent.click(await within(screen.getByRole('group', { name: 'Persona' })).findByRole('button', { name: 'Ana Admin' }))
    for (const pestana of ['Historial', 'Productividad', 'Registro']) {
      fireEvent.click(screen.getByRole('tab', { name: pestana }))
      for (const nombre of ['Importar Excel', 'Exportar', '+ Registrar publicación']) expect(screen.getByRole('button', { name: nombre })).toBeInTheDocument()
      expect(await within(screen.getByRole('group', { name: 'Persona' })).findByRole('button', { name: 'Ana Admin' })).toHaveAttribute('aria-pressed', 'true')
    }
    await waitFor(() => expect(llamadasA('productividad_control').some((a) => a.p_persona === 'u1')).toBe(true))
    expect(llamadasA('listar_historial_control').some((a) => a.p_persona === 'u1')).toBe(true)
  })

  it('el diálogo muestra el código web del producto y lo guarda en el producto solo si cambió', async () => {
    const dialogo = await abrirEdicion()
    const campo = within(dialogo).getByLabelText('Código web')
    await waitFor(() => expect(campo).toHaveValue('1042'))
    expect(within(dialogo).getByText('La fecha y quién carga se guardan solos.')).toBeInTheDocument()
    for (const grupo of ['Acción', 'Cuenta', '¿Suma stock?', 'Estado']) expect(await within(dialogo).findByRole('group', { name: grupo })).toBeInTheDocument()
    fireEvent.change(campo, { target: { value: ' 2000 ' } })
    fireEvent.click(within(dialogo).getByRole('button', { name: 'Guardar' }))
    await waitFor(() => expect(llamadasA('guardar_codigo_web')).toEqual([{ p_producto_id: 'p-a', p_codigo_web: '2000', p_esperado: '1042' }]))
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
  })

  it('sin cambios en el código web no escribe el producto', async () => {
    const dialogo = await abrirEdicion()
    await waitFor(() => expect(within(dialogo).getByLabelText('Código web')).toHaveValue('1042'))
    fireEvent.click(within(dialogo).getByRole('button', { name: 'Guardar' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    expect(llamadasA('guardar_codigo_web')).toHaveLength(0)
  })

  it('sin permiso de Productos el código web es de solo lectura', async () => {
    mocks.useNivelSeccion.mockImplementation((seccion: string) => ({ nivel: seccion === 'productos' ? 'lectura' : 'edicion', isLoading: false }))
    const dialogo = await abrirEdicion()
    const campo = within(dialogo).getByLabelText('Código web')
    await waitFor(() => expect(campo).toHaveValue('1042'))
    expect(campo).toHaveAttribute('readonly')
    expect(within(dialogo).getByText('Se cambia con permiso de Productos.')).toBeInTheDocument()
  })

  it('si el código web no se puede guardar, la publicación queda guardada y avisa', async () => {
    const base = mocks.rpc.getMockImplementation()!
    mocks.rpc.mockImplementation(async (n: string, a: Record<string, unknown>) =>
      n === 'guardar_codigo_web' ? { data: null, error: { code: '42501' } } : base(n, a))
    const dialogo = await abrirEdicion()
    const campo = within(dialogo).getByLabelText('Código web')
    await waitFor(() => expect(campo).toHaveValue('1042'))
    fireEvent.change(campo, { target: { value: '2000' } })
    fireEvent.click(within(dialogo).getByRole('button', { name: 'Guardar' }))
    expect(await screen.findByText(/no se guardó el código web «2000» de «Zapato rojo»/i)).toBeInTheDocument()
  })

  it('sin ver la fila del producto muestra el código de la publicación, de solo lectura, y no escribe al guardar', async () => {
    mocks.useNivelSeccion.mockImplementation((seccion: string) => ({ nivel: seccion === 'productos' ? 'sin_acceso' : 'edicion', isLoading: false }))
    mocks.codigoWeb.mockResolvedValue({ data: null, error: null })
    const base = mocks.rpc.getMockImplementation()!
    mocks.rpc.mockImplementation(async (n: string, a: Record<string, unknown>) =>
      n === 'listar_publicaciones_control' ? { data: [{ ...fila('a', 'e1', 'Tienda Uno', 'Zapato rojo'), producto_codigo_web: '777' }], error: null } : base(n, a))
    const dialogo = await abrirEdicion()
    const campo = within(dialogo).getByLabelText('Código web')
    await waitFor(() => expect(campo).toHaveValue('777'))
    expect(campo).toHaveAttribute('readonly')
    fireEvent.click(within(dialogo).getByRole('button', { name: 'Guardar' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    expect(llamadasA('guardar_codigo_web')).toHaveLength(0)
  })

  it('si la lectura del código web falla, guardar no escribe el producto', async () => {
    mocks.codigoWeb.mockResolvedValue({ data: null, error: { code: 'XX000' } })
    const dialogo = await abrirEdicion()
    expect(await within(dialogo).findByText('No pudimos leer el código web del producto.')).toBeInTheDocument()
    fireEvent.click(within(dialogo).getByRole('button', { name: 'Guardar' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    expect(llamadasA('guardar_codigo_web')).toHaveLength(0)
  })

  it('si otra persona cambió el código web, no lo pisa, conserva lo escrito y no dice que no había cambios', async () => {
    const base = mocks.rpc.getMockImplementation()!
    mocks.rpc.mockImplementation(async (n: string, a: Record<string, unknown>) =>
      n === 'guardar_publicacion_control' ? { data: { id: 'a', updated_at: 't', hubo_cambios: false }, error: null } : base(n, a))
    const dialogo = await abrirEdicion()
    const campo = within(dialogo).getByLabelText('Código web')
    await waitFor(() => expect(campo).toHaveValue('1042'))
    fireEvent.change(campo, { target: { value: '2000' } })
    mocks.codigoWeb.mockResolvedValue({ data: { codigo_web: '3000' }, error: null })
    fireEvent.click(within(dialogo).getByRole('button', { name: 'Guardar' }))
    expect(await screen.findByText(/No se guardó el código web «2000» de «Zapato rojo»\. Otra persona lo cambió/)).toBeInTheDocument()
    expect(llamadasA('guardar_codigo_web')).toHaveLength(0)
    expect(screen.queryByText('No había cambios que guardar.')).not.toBeInTheDocument()
  })

  it('antes de que llegue la migración guarda el código web sin el valor esperado', async () => {
    const base = mocks.rpc.getMockImplementation()!
    mocks.rpc.mockImplementation(async (n: string, a: Record<string, unknown>) =>
      n === 'guardar_codigo_web' && 'p_esperado' in a ? { data: null, error: { code: 'PGRST202' } } : base(n, a))
    const dialogo = await abrirEdicion()
    const campo = within(dialogo).getByLabelText('Código web')
    await waitFor(() => expect(campo).toHaveValue('1042'))
    fireEvent.change(campo, { target: { value: '2000' } })
    fireEvent.click(within(dialogo).getByRole('button', { name: 'Guardar' }))
    await waitFor(() => expect(llamadasA('guardar_codigo_web').at(-1)).toEqual({ p_producto_id: 'p-a', p_codigo_web: '2000' }))
    expect(screen.queryByText(/se guardó el código web/)).not.toBeInTheDocument()
  })

  it('el aviso del código web se limpia al cambiar de empresa', async () => {
    const base = mocks.rpc.getMockImplementation()!
    mocks.rpc.mockImplementation(async (n: string, a: Record<string, unknown>) =>
      n === 'guardar_codigo_web' ? { data: null, error: { code: '42501' } } : base(n, a))
    activar('e1')
    const { rerender } = render(vista())
    fireEvent.click(await screen.findByRole('button', { name: 'Editar la publicación de Zapato rojo' }))
    const dialogo = await screen.findByRole('dialog')
    const campo = within(dialogo).getByLabelText('Código web')
    await waitFor(() => expect(campo).toHaveValue('1042'))
    fireEvent.change(campo, { target: { value: '2000' } })
    fireEvent.click(within(dialogo).getByRole('button', { name: 'Guardar' }))
    expect(await screen.findByText(/se guardó el código web «2000»/)).toBeInTheDocument()
    activar('e2')
    rerender(vista())
    await waitFor(() => expect(screen.queryByText(/se guardó el código web/)).not.toBeInTheDocument())
  })
})
