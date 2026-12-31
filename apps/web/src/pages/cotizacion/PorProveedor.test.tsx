import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({
  rpc: vi.fn(),
  nivel: vi.fn(),
  filtro: vi.fn(),
  configuracion: vi.fn(),
}))
vi.mock('../../lib/supabase', () => ({ supabaseClient: { rpc: mocks.rpc } }))
vi.mock('../../hooks/useOrganizacionDeTrabajo', () => ({ useOrganizacionDeTrabajo: () => ({ organizacionId: 'org-1', isLoading: false }) }))
vi.mock('../../hooks/useNivelSeccion', () => ({ useNivelSeccion: mocks.nivel }))
vi.mock('../../hooks/useFiltroPorEmpresaActiva', () => ({ useFiltroPorEmpresaActiva: () => mocks.filtro() }))
vi.mock('../../hooks/useConfiguracionCotizacion', () => ({ useConfiguracionCotizacion: () => mocks.configuracion() }))
vi.mock('../../components/pagina/ContextoOrganizacionActiva', () => ({ ContextoOrganizacionActiva: () => <span>Organización: Uno</span> }))

import { PorProveedor } from './PorProveedor'

const EMPRESAS = [{ id: 'e-1', nombre: 'San Javucho' }, { id: 'e-2', nombre: 'Mundo JC' }]
const filtroCon = (valor: string | null) => ({ empresas: EMPRESAS, valor, cambiar: vi.fn(), empresaActivaId: valor, cargando: false, hayError: false })
const CONFIG_SISTEMA = { configuracion: { alcance: 'sistema' }, cargando: false, hayError: false, recargar: vi.fn() }
const CONFIG_EMPRESA = { configuracion: { alcance: 'empresa' }, cargando: false, hayError: false, recargar: vi.fn() }

const TIPOS = [
  { id: 't-blue', nombre: 'Blue', valor: 1510, activo: true, proveedores_usan: 1, tiene_historial: true },
  { id: 't-oficial', nombre: 'Oficial', valor: 1450, activo: true, proveedores_usan: 0, tiene_historial: false },
  { id: 't-viejo', nombre: 'Viejo', valor: 1300, activo: false, proveedores_usan: 0, tiene_historial: true },
]
const PROVEEDORES = [
  { proveedor_id: 'p-1', nombre: 'Importadora Demo SA', moneda_costo: 'USD', dolar_modo: 'tipo', tipo_dolar_id: 't-blue', tipo_dolar_nombre: 'Blue', valor: 1510, productos: 38 },
  { proveedor_id: 'p-2', nombre: 'Distribuidora Ejemplo', moneda_costo: 'USD', dolar_modo: 'general', tipo_dolar_id: null, tipo_dolar_nombre: null, valor: null, productos: 21 },
  { proveedor_id: 'p-3', nombre: 'Mayorista Prueba', moneda_costo: 'ARS', dolar_modo: null, tipo_dolar_id: null, tipo_dolar_nombre: null, valor: null, productos: 54 },
]
const ESTADO = { vigente: { valor: 1465, cargada_en: '2026-12-29T12:00:00Z', cargada_por: 'Ana' }, productos_usd: 38, pendiente: null }

function responder(extra: Record<string, (args?: Record<string, unknown>) => { data?: unknown; error?: unknown }> = {}) {
  mocks.rpc.mockImplementation(async (nombre: string, args?: Record<string, unknown>) => {
    if (extra[nombre]) return extra[nombre](args)
    if (nombre === 'listar_tipos_dolar') return { data: TIPOS, error: null }
    if (nombre === 'listar_proveedores_dolar') return { data: PROVEEDORES, error: null }
    if (nombre === 'estado_cotizacion') return { data: ESTADO, error: null }
    return { data: null, error: null }
  })
}

const montar = ({ nivel = 'edicion', config = CONFIG_SISTEMA, valorFiltro = 'e-1' as string | null } = {}) => {
  mocks.nivel.mockReturnValue({ nivel, isLoading: false })
  mocks.configuracion.mockReturnValue(config)
  mocks.filtro.mockReturnValue(filtroCon(valorFiltro))
  return render(<PorProveedor />)
}
const llamadas = (nombre: string) => mocks.rpc.mock.calls.filter(([n]) => n === nombre)

describe('PorProveedor', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.spyOn(console, 'error').mockImplementation(() => undefined)
    responder()
  })
  afterEach(() => cleanup())

  it('muestra «General» primero, los tipos con sus proveedores y la tabla de proveedores', async () => {
    montar()
    expect(await screen.findByRole('heading', { level: 1, name: 'Cotización por proveedor' })).toBeInTheDocument()
    const lista = await screen.findByRole('list', { name: 'Tipos de dólar' })
    const items = within(lista).getAllByRole('listitem')
    expect(items[0]).toHaveTextContent('General')
    expect(items[0]).toHaveTextContent('$ 1.465')
    expect(items[0]).toHaveTextContent('1 proveedor(es) lo usan')
    expect(items[1]).toHaveTextContent('Blue')
    expect(items[1]).toHaveTextContent('1 proveedor(es) lo usan')
    expect(items[3]).toHaveTextContent('Desactivado · 0 proveedor(es) lo usan')
    expect(screen.getByRole('button', { name: 'Reactivar Viejo' })).toBeInTheDocument()
    const tabla = await screen.findByRole('table', { name: 'Proveedores y su dólar' })
    for (const columna of ['Proveedor', 'Moneda de costo', 'Usa', 'Cotización', 'Productos']) {
      expect(within(tabla).getByRole('columnheader', { name: columna })).toBeInTheDocument()
    }
    expect(within(tabla).getByText('Importadora Demo SA')).toBeInTheDocument()
    expect(within(tabla).getByText('No aplica')).toBeInTheDocument()
    expect(within(tabla).getAllByRole('button', { name: /^Cambiar moneda y dólar de/ })).toHaveLength(3)
  })

  it('con solo lectura no ofrece botones de escritura pero sí los datos', async () => {
    montar({ nivel: 'lectura' })
    expect(await screen.findByText('Importadora Demo SA')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: '+ Nuevo tipo de dólar' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /^Desactivar|^Eliminar|^Reactivar|^Cambiar/ })).not.toBeInTheDocument()
  })

  it('crea un tipo: valida antes de llamar y Cancelar cierra sin crear', async () => {
    montar()
    fireEvent.click(await screen.findByRole('button', { name: '+ Nuevo tipo de dólar' }))
    fireEvent.click(screen.getByRole('button', { name: 'Crear' }))
    expect(screen.getByText('Escribí un nombre para el tipo de dólar.')).toBeInTheDocument()
    fireEvent.change(screen.getByLabelText('Nombre'), { target: { value: 'General' } })
    fireEvent.change(screen.getByLabelText('Cotización'), { target: { value: '1500' } })
    fireEvent.click(screen.getByRole('button', { name: 'Crear' }))
    expect(screen.getByText(/«General» y «Propio»/)).toBeInTheDocument()
    expect(llamadas('guardar_tipo_dolar')).toHaveLength(0)
    fireEvent.click(screen.getByRole('button', { name: 'Cancelar' }))
    expect(screen.queryByLabelText('Nombre')).not.toBeInTheDocument()
    expect(llamadas('guardar_tipo_dolar')).toHaveLength(0)
  })

  it('crea un tipo válido con la RPC y recarga la lista', async () => {
    montar()
    fireEvent.click(await screen.findByRole('button', { name: '+ Nuevo tipo de dólar' }))
    fireEvent.change(screen.getByLabelText('Nombre'), { target: { value: 'Dólar Coldplay' } })
    fireEvent.change(screen.getByLabelText('Cotización'), { target: { value: '1.495,5' } })
    fireEvent.click(screen.getByRole('button', { name: 'Crear' }))
    await waitFor(() => expect(llamadas('guardar_tipo_dolar')).toHaveLength(1))
    expect(llamadas('guardar_tipo_dolar')[0][1]).toEqual({ p_id: null, p_nombre: 'Dólar Coldplay', p_valor: 1495.5 })
    await waitFor(() => expect(screen.queryByLabelText('Nombre')).not.toBeInTheDocument())
    expect(llamadas('listar_tipos_dolar').length).toBeGreaterThanOrEqual(2)
  })

  it('muestra tal cual el error en castellano del servidor al crear', async () => {
    responder({ guardar_tipo_dolar: () => ({ error: { code: '22023', message: 'Ya existe un tipo de dólar con ese nombre en tu organización.' } }) })
    montar()
    fireEvent.click(await screen.findByRole('button', { name: '+ Nuevo tipo de dólar' }))
    fireEvent.change(screen.getByLabelText('Nombre'), { target: { value: 'Nuevo' } })
    fireEvent.change(screen.getByLabelText('Cotización'), { target: { value: '1500' } })
    fireEvent.click(screen.getByRole('button', { name: 'Crear' }))
    expect(await screen.findByText('Ya existe un tipo de dólar con ese nombre en tu organización.')).toBeInTheDocument()
  })

  it('desactivar y eliminar un tipo con proveedores avisa y no llama a la base', async () => {
    montar()
    fireEvent.click(await screen.findByRole('button', { name: 'Desactivar Blue' }))
    expect(screen.getByText('No se puede desactivar «Blue»: 1 proveedor(es) lo usan. Primero cambiales el dólar.')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Eliminar Blue' }))
    expect(screen.getByText('No se puede eliminar «Blue»: 1 proveedor(es) lo usan.')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Eliminar Viejo' }))
    expect(screen.getByText('«Viejo» tiene historial: se puede desactivar, no eliminar.')).toBeInTheDocument()
    expect(llamadas('cambiar_estado_tipo_dolar')).toHaveLength(0)
    expect(llamadas('eliminar_tipo_dolar')).toHaveLength(0)
  })

  it('desactiva un tipo libre, reactiva uno desactivado y elimina uno sin historial', async () => {
    montar()
    fireEvent.click(await screen.findByRole('button', { name: 'Desactivar Oficial' }))
    await waitFor(() => expect(llamadas('cambiar_estado_tipo_dolar')[0]?.[1]).toEqual({ p_id: 't-oficial', p_activo: false }))
    fireEvent.click(await screen.findByRole('button', { name: 'Reactivar Viejo' }))
    await waitFor(() => expect(llamadas('cambiar_estado_tipo_dolar')[1]?.[1]).toEqual({ p_id: 't-viejo', p_activo: true }))
    fireEvent.click(await screen.findByRole('button', { name: 'Eliminar Oficial' }))
    await waitFor(() => expect(llamadas('eliminar_tipo_dolar')[0]?.[1]).toEqual({ p_id: 't-oficial' }))
  })

  it('el diálogo abre con el rótulo «Todavía no se aplica a los precios», sin vista previa, y solo ofrece tipos activos', async () => {
    montar()
    fireEvent.click(await screen.findByRole('button', { name: 'Cambiar moneda y dólar de Importadora Demo SA' }))
    const dialogo = await screen.findByRole('dialog', { name: 'Moneda y dólar de Importadora Demo SA' })
    expect(within(dialogo).getByText('Todavía no se aplica a los precios')).toBeInTheDocument()
    expect(within(dialogo).getByRole('button', { name: 'Blue · $ 1.510' })).toHaveAttribute('aria-pressed', 'true')
    expect(within(dialogo).getByRole('button', { name: 'Oficial · $ 1.450' })).toBeInTheDocument()
    expect(within(dialogo).queryByText(/Viejo/)).not.toBeInTheDocument()
    expect(within(dialogo).queryByText(/Vista previa/)).not.toBeInTheDocument()
    fireEvent.click(within(dialogo).getByRole('button', { name: 'Cancelar' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    expect(llamadas('asignar_dolar_proveedor')).toHaveLength(0)
  })

  it('en pesos lee el aviso y no elige dólar; cambiar de moneda avisa que los costos no se convierten', async () => {
    montar()
    fireEvent.click(await screen.findByRole('button', { name: 'Cambiar moneda y dólar de Mayorista Prueba' }))
    const dialogo = await screen.findByRole('dialog')
    expect(within(dialogo).getByText(/En pesos no se usa ningún dólar/)).toBeInTheDocument()
    expect(within(dialogo).queryByText('Dólar que usa')).not.toBeInTheDocument()
    expect(within(dialogo).queryByText(/no se convierten solos/)).not.toBeInTheDocument()
    fireEvent.click(within(dialogo).getByRole('button', { name: 'Dólares' }))
    expect(within(dialogo).getByText('Al cambiar la moneda, los costos ya cargados no se convierten solos: hay que cargar los nuevos.')).toBeInTheDocument()
    expect(within(dialogo).getByText('Dólar que usa')).toBeInTheDocument()
  })

  it('«Propio» sin valor positivo no guarda y avisa', async () => {
    montar()
    fireEvent.click(await screen.findByRole('button', { name: 'Cambiar moneda y dólar de Distribuidora Ejemplo' }))
    const dialogo = await screen.findByRole('dialog')
    fireEvent.click(within(dialogo).getByRole('button', { name: 'Propio' }))
    fireEvent.click(within(dialogo).getByRole('button', { name: 'Aplicar' }))
    expect(within(dialogo).getByText('Cargá un valor propio mayor que cero.')).toBeInTheDocument()
    fireEvent.change(within(dialogo).getByLabelText('Valor propio (pesos por dólar)'), { target: { value: '0' } })
    fireEvent.click(within(dialogo).getByRole('button', { name: 'Aplicar' }))
    expect(within(dialogo).getByText('Cargá un valor propio mayor que cero.')).toBeInTheDocument()
    expect(llamadas('asignar_dolar_proveedor')).toHaveLength(0)
  })

  it('aplica un tipo y recarga proveedores', async () => {
    montar()
    fireEvent.click(await screen.findByRole('button', { name: 'Cambiar moneda y dólar de Distribuidora Ejemplo' }))
    const dialogo = await screen.findByRole('dialog')
    fireEvent.click(within(dialogo).getByRole('button', { name: 'Oficial · $ 1.450' }))
    fireEvent.click(within(dialogo).getByRole('button', { name: 'Aplicar' }))
    await waitFor(() => expect(llamadas('asignar_dolar_proveedor')).toHaveLength(1))
    expect(llamadas('asignar_dolar_proveedor')[0][1]).toEqual({
      p_proveedor: 'p-2', p_moneda: 'USD', p_modo: 'tipo', p_tipo_dolar: 't-oficial', p_valor_propio: null, p_confirmar: false,
    })
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    expect(await screen.findByText('Moneda y dólar del proveedor actualizados')).toBeInTheDocument()
    expect(llamadas('listar_proveedores_dolar').length).toBeGreaterThanOrEqual(2)
  })

  it('cuando el servidor exige confirmar muestra su alerta y reintenta con p_confirmar', async () => {
    let intento = 0
    responder({
      asignar_dolar_proveedor: (args) => {
        intento += 1
        return args?.p_confirmar
          ? { data: null, error: null }
          : { error: { code: '22023', message: 'El dólar de este proveedor sube 22 %: confirmá para aplicarlo.', hint: 'variacion_inusual' } }
      },
    })
    montar()
    fireEvent.click(await screen.findByRole('button', { name: 'Cambiar moneda y dólar de Distribuidora Ejemplo' }))
    const dialogo = await screen.findByRole('dialog')
    fireEvent.click(within(dialogo).getByRole('button', { name: 'Blue · $ 1.510' }))
    fireEvent.click(within(dialogo).getByRole('button', { name: 'Aplicar' }))
    expect(await within(dialogo).findByText('El dólar de este proveedor sube 22 %: confirmá para aplicarlo.')).toBeInTheDocument()
    fireEvent.click(within(dialogo).getByRole('button', { name: 'Confirmar y aplicar' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    expect(intento).toBe(2)
    expect(llamadas('asignar_dolar_proveedor')[1][1]).toMatchObject({ p_confirmar: true, p_tipo_dolar: 't-blue' })
  })

  it('sin la sección Proveedores el listado no es un error: avisa que falta el permiso', async () => {
    responder({ listar_proveedores_dolar: () => ({ data: null, error: { code: '42501', message: 'permission denied' } }) })
    montar()
    expect(await screen.findByText('No tenés acceso a los proveedores')).toBeInTheDocument()
    expect(screen.queryByText('No pudimos leer los proveedores.')).not.toBeInTheDocument()
  })

  it('un error común del servidor se muestra tal cual y no cierra el diálogo', async () => {
    responder({ asignar_dolar_proveedor: () => ({ error: { code: '22023', message: 'El valor propio debe ser mayor que cero.' } }) })
    montar()
    fireEvent.click(await screen.findByRole('button', { name: 'Cambiar moneda y dólar de Distribuidora Ejemplo' }))
    const dialogo = await screen.findByRole('dialog')
    fireEvent.click(within(dialogo).getByRole('button', { name: 'Oficial · $ 1.450' }))
    fireEvent.click(within(dialogo).getByRole('button', { name: 'Aplicar' }))
    expect(await within(dialogo).findByText('El valor propio debe ser mayor que cero.')).toBeInTheDocument()
    expect(within(dialogo).getByRole('button', { name: 'Aplicar' })).toBeInTheDocument()
  })

  describe('empresa activa', () => {
    it('con alcance por empresa pide los proveedores de la empresa activa y, al cambiarla, recarga y cierra el diálogo con aviso', async () => {
      const vista = montar({ config: CONFIG_EMPRESA, valorFiltro: 'e-1' })
      await screen.findByText('Importadora Demo SA')
      expect(llamadas('listar_proveedores_dolar')[0][1]).toEqual({ p_empresa: 'e-1' })
      expect(llamadas('estado_cotizacion')[0][1]).toEqual({ p_empresa: 'e-1' })
      fireEvent.click(screen.getByRole('button', { name: 'Cambiar moneda y dólar de Importadora Demo SA' }))
      await screen.findByRole('dialog')
      const antesProveedores = llamadas('listar_proveedores_dolar').length
      const antesTipos = llamadas('listar_tipos_dolar').length

      mocks.filtro.mockReturnValue(filtroCon('e-2'))
      vista.rerender(<PorProveedor />)

      await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
      expect(screen.getByText('Cambiaste de empresa: el diálogo se cerró sin guardar.')).toBeInTheDocument()
      await waitFor(() => expect(llamadas('listar_proveedores_dolar').at(-1)?.[1]).toEqual({ p_empresa: 'e-2' }))
      expect(llamadas('listar_proveedores_dolar').length).toBeGreaterThan(antesProveedores)
      expect(llamadas('listar_tipos_dolar').length).toBeGreaterThan(antesTipos)
      expect(llamadas('estado_cotizacion').at(-1)?.[1]).toEqual({ p_empresa: 'e-2' })
      expect(llamadas('asignar_dolar_proveedor')).toHaveLength(0)
    })

    it('quien usa el General muestra el General de la empresa activa, no «—»', async () => {
      montar({ config: CONFIG_EMPRESA, valorFiltro: 'e-1' })
      const fila = (await screen.findByText('Distribuidora Ejemplo')).closest('tr') as HTMLElement
      expect(within(fila).getByText('$ 1.465')).toBeInTheDocument()
    })

    it('en «Todas mis empresas» el General varía por empresa', async () => {
      responder({ listar_proveedores_dolar: () => ({ data: [{ ...PROVEEDORES[1], valor: null }], error: null }) })
      montar({ config: CONFIG_EMPRESA, valorFiltro: null })
      expect(await screen.findByText('Varía por empresa')).toBeInTheDocument()
      expect(llamadas('listar_proveedores_dolar')[0][1]).toBeUndefined()
      expect(screen.getByRole('button', { name: 'Todas las tiendas' })).toBeInTheDocument()
    })

    it('con alcance del sistema la empresa activa no filtra ni se muestra el filtro', async () => {
      montar({ config: CONFIG_SISTEMA, valorFiltro: 'e-1' })
      await screen.findByText('Importadora Demo SA')
      expect(llamadas('listar_proveedores_dolar')[0][1]).toBeUndefined()
      expect(screen.queryByRole('button', { name: 'Todas las tiendas' })).not.toBeInTheDocument()
    })
  })
})
