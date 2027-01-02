import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { violacionesAxe } from '../../../test/axe'

// Pestaña «Motos» de Transportes (F-VTA-24 y F-VTA-25, MSF-145): listado, registro/edición,
// rendición por fila y en lote, tarjeta «Motos sin rendir» y cambio de empresa activa.
// La pantalla no usa `Date`: las fechas llegan de la base como AAAA-MM-DD y solo se reformatean.
vi.setConfig({ testTimeout: 20000 })

const mocks = vi.hoisted(() => ({
  rpc: vi.fn(),
  listarTransportes: vi.fn(),
  usePuedeEscribir: vi.fn(),
  useEmpresasAccesibles: vi.fn(),
  useNivelSeccion: vi.fn(),
}))

vi.mock('../../../lib/supabase', () => ({ supabaseClient: { rpc: mocks.rpc } }))
vi.mock('../../../lib/ventas/transportes', async (importar) => ({
  ...(await importar<typeof import('../../../lib/ventas/transportes')>()),
  listarTransportes: mocks.listarTransportes,
}))
vi.mock('../../../hooks/useEmpresasAccesibles', () => ({ useEmpresasAccesibles: mocks.useEmpresasAccesibles }))
vi.mock('../../../hooks/usePuedeEscribir', () => ({ usePuedeEscribir: mocks.usePuedeEscribir }))
vi.mock('../../../hooks/useNivelSeccion', () => ({ useNivelSeccion: mocks.useNivelSeccion }))
vi.mock('../../../hooks/useOrganizacionActiva', () => ({ useOrganizacionActiva: () => ({ organizacionActiva: null, isLoading: false }) }))
vi.mock('../../../components/pagina/ContextoOrganizacionActiva', () => ({ ContextoOrganizacionActiva: () => null }))
vi.mock('../../../components/ventas/TransporteDialog', () => ({ TransporteDialog: () => null }))
// El buscador real se prueba aparte: acá un botón agrega un producto al Cambio.
vi.mock('../../../components/ventas/BuscadorMostrador', () => ({
  BuscadorMostrador: ({ onAgregar }: { onAgregar: (p: { producto_id: string; nombre: string }) => void }) => (
    <button type="button" onClick={() => onAgregar({ producto_id: 'p-1', nombre: 'Joystick' })}>Elegir Joystick</button>
  ),
}))

import type { EnvioMoto } from '../../../lib/ventas/enviosMoto'
import { TransporteList } from './list'

const envio = (extra: Partial<EnvioMoto> = {}): EnvioMoto => ({
  id: 'm-1',
  motivo: 'venta',
  comprobante_id: 'f-1',
  comprobante_numero: '0003-00001247',
  empresa_id: 'e-1',
  empresa: 'San Javucho',
  fecha: '2026-10-07',
  cliente: 'Kiosco La Esquina',
  mensajero: 'Moto 1',
  guia: 'M-2201',
  costo_envio: 3500,
  abono: 92800,
  enviado: true,
  rendido: false,
  rendido_en: null,
  actualizado_en: '2026-10-07T10:00:00+00:00',
  puede_editar: true,
  puede_rendir: true,
  bloqueado_motivo: null,
  mercaderia: 'Cerrado',
  ...extra,
})

type ItemDoble = { id: string; sentido: 'lleva' | 'trae'; producto_id: string; producto: string; sku: string | null; cantidad: number; resultado: string | null; cerrado_en: string | null }
type FilaMensajero = { mensajero: string; en_calle: number; no_aparecieron: number }
type Estado = { envios: EnvioMoto[]; total?: number; resumen: { monto: number; entregas: number }; puedeRegistrar?: boolean; items?: ItemDoble[]; mensajeros?: FilaMensajero[] }

// Doble de las RPC de la pantalla: cada prueba puede reescribir el `estado` que necesita.
const rpcMotos = (estado: Estado) => vi.fn(async (nombre: string, args?: Record<string, unknown>) => {
  switch (nombre) {
    case 'listar_envios_moto':
      return {
        data: estado.envios.map((e) => ({ ...e, costo_envio: String(e.costo_envio), abono: String(e.abono), filas: estado.total ?? estado.envios.length })),
        error: null,
      }
    case 'resumen_motos_sin_rendir':
      return { data: [{ monto: String(estado.resumen.monto), entregas: String(estado.resumen.entregas) }], error: null }
    case 'rendir_envios_moto': {
      const ids = (args?.p_ids ?? []) as string[]
      const elegidos = estado.envios.filter((e) => ids.includes(e.id))
      const total_abono = elegidos.reduce((s, e) => s + e.abono, 0)
      const total_costo = elegidos.reduce((s, e) => s + e.costo_envio, 0)
      return { data: { cantidad: elegidos.length, mensajero: elegidos[0]?.mensajero ?? null, total_abono, total_costo, neto: total_abono - total_costo, total_cobrado: Math.min(total_abono, 50000) }, error: null }
    }
    case 'comprobantes_para_envio_moto':
      return { data: [{ id: 'f-9', numero: '0003-00001300', empresa_id: 'e-1', empresa: 'San Javucho', fecha: '2026-10-08', cliente: 'Cliente Nuevo' }], error: null }
    case 'listar_items_envio_moto':
      return { data: estado.items ?? [], error: null }
    case 'resumen_mercaderia_motos':
      return { data: estado.mensajeros ?? [], error: null }
    case 'puedo_registrar_envios_moto':
      return { data: estado.puedeRegistrar ?? true, error: null }
    case 'registrar_envio_moto':
      return { data: { id: 'm-nuevo' }, error: null }
    case 'actualizar_envio_moto':
      return { data: { id: 'm-1' }, error: null }
    default:
      return { data: [], error: null }
  }
})

const empresas = (activa: 'e-1' | 'e-2' = 'e-1') => ({
  empresas: [
    { id: 'e-1', nombre: 'San Javucho', esActiva: activa === 'e-1' },
    { id: 'e-2', nombre: 'Mundo JC', esActiva: activa === 'e-2' },
  ],
  empresaActivaId: activa,
  isLoading: false,
  isError: false,
  refetch: vi.fn(),
})

const pantalla = (url = '/ventas/transportes?pestana=motos') => (
  <MemoryRouter initialEntries={[url]}><TransporteList /></MemoryRouter>
)

const llamadas = (nombre: string) => mocks.rpc.mock.calls.filter(([n]) => n === nombre)

const ESTADO_BASE: Estado = {
  envios: [
    envio(),
    envio({ id: 'm-2', comprobante_id: 'f-2', comprobante_numero: '0003-00001241', cliente: 'Cellmax SRL', mensajero: 'Moto 2', guia: null, abono: 0, enviado: false }),
    envio({ id: 'm-3', comprobante_id: 'f-3', comprobante_numero: '0003-00001236', cliente: null, fecha: '2026-10-06', abono: 28400, costo_envio: 3000, rendido: true, rendido_en: '2026-10-07T12:00:00+00:00' }),
  ],
  resumen: { monto: 92800, entregas: 1 },
}

describe('Transportes · pestaña Motos', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.spyOn(console, 'error').mockImplementation(() => undefined)
    mocks.usePuedeEscribir.mockReturnValue({ puedeEscribir: true, isLoading: false })
    mocks.useNivelSeccion.mockReturnValue({ nivel: 'edicion', isLoading: false, error: false })
    mocks.useEmpresasAccesibles.mockReturnValue(empresas())
    mocks.rpc.mockImplementation(rpcMotos(ESTADO_BASE))
    mocks.listarTransportes.mockResolvedValue({ transportes: [], total: 0, totalOrganizacion: 0 })
  })

  it('sin parámetro abre Contrarreembolsos y suma «Motos» entre las pestañas (sin quitar ninguna)', async () => {
    render(pantalla('/ventas/transportes'))
    const pestanas = screen.getAllByRole('tab')
    expect(pestanas.map((p) => p.textContent)).toEqual(['Contrarreembolsos', 'Motos', 'Terminales de retiro'])
    expect(pestanas[0]).toHaveAttribute('aria-selected', 'true')
    expect(llamadas('listar_envios_moto')).toHaveLength(0)
    await screen.findByText('Todavía no hay contrarreembolsos.')
  })

  it('un parámetro desconocido cae en la pestaña por defecto', async () => {
    render(pantalla('/ventas/transportes?pestana=inventada'))
    expect(screen.getByRole('tab', { name: 'Contrarreembolsos' })).toHaveAttribute('aria-selected', 'true')
    await screen.findByText('Todavía no hay contrarreembolsos.')
  })

  it('?pestana=motos abre la pestaña con su ayuda y al elegirla desde el control también', async () => {
    render(pantalla('/ventas/transportes'))
    fireEvent.click(screen.getByRole('tab', { name: 'Motos' }))
    expect(screen.getByRole('tab', { name: 'Motos' })).toHaveAttribute('aria-selected', 'true')
    expect(screen.getByText('Mensajería propia: se rinde el efectivo cobrado y el costo del envío.')).toBeInTheDocument()
    expect(await screen.findByRole('table', { name: 'Envíos en moto' })).toBeInTheDocument()
  })

  it('un envío de las 23:30 de Argentina (ya es el día siguiente en UTC) se ve con el día local', async () => {
    mocks.rpc.mockImplementation(rpcMotos({ envios: [envio({ fecha: '2026-11-18T02:30:00+00:00' })], resumen: { monto: 0, entregas: 0 } }))
    render(pantalla('/ventas/transportes?pestana=motos'))
    const tabla = await screen.findByRole('table', { name: 'Envíos en moto' })
    expect(within(tabla).getByText('17/11')).toBeInTheDocument()
    expect(within(tabla).queryByText('18/11')).not.toBeInTheDocument()
  })

  it('lista las columnas y formatos del prototipo (dd/mm, importes, «—», etiquetas y enlace al comprobante)', async () => {
    render(pantalla())
    const tabla = await screen.findByRole('table', { name: 'Envíos en moto' })
    for (const nombre of ['Fecha', 'Comprobante y cliente', 'Mensajero', 'Mercadería', 'Costo', 'Abona', 'Enviado', 'Rendido']) {
      expect(within(tabla).getByRole('columnheader', { name: new RegExp(nombre) })).toBeInTheDocument()
    }
    const fila = within(tabla).getByText('Kiosco La Esquina').closest('tr') as HTMLElement
    expect(within(fila).getByText('07/10')).toBeInTheDocument()
    expect(within(fila).getByText('San Javucho')).toBeInTheDocument()
    expect(within(fila).getByRole('link', { name: '0003-00001247' })).toHaveAttribute('href', '/ventas/comprobantes/f-1')
    expect(within(fila).getByText('Moto 1')).toBeInTheDocument()
    expect(within(fila).getByText('Guía M-2201')).toBeInTheDocument()
    expect(within(fila).getByText('$ 3.500')).toBeInTheDocument()
    expect(within(fila).getByText('$ 92.800')).toBeInTheDocument()
    expect(within(fila).getByText('Enviado')).toBeInTheDocument()
    // Sin abono ni guía: «—»; sin enviar: «Por enviar»; sin cliente legible: «—».
    const porEnviar = within(tabla).getByText('Cellmax SRL').closest('tr') as HTMLElement
    expect(within(porEnviar).getAllByText('—').length).toBe(1)
    expect(within(porEnviar).getByText('Guía —')).toBeInTheDocument()
    expect(within(porEnviar).getByText('Por enviar')).toBeInTheDocument()
    const sinCliente = within(tabla).getByRole('link', { name: '0003-00001236' }).closest('tr') as HTMLElement
    expect(within(sinCliente).getAllByText('—').length).toBeGreaterThan(0)
    // Sin ids técnicos a la vista ni la tabla de contrarreembolsos.
    expect(screen.queryByText('m-1')).not.toBeInTheDocument()
    expect(screen.queryByRole('table', { name: 'Contrarreembolsos' })).not.toBeInTheDocument()
    expect(await screen.findByText('3 envíos en moto')).toBeInTheDocument()
  })

  it('la tarjeta «Motos sin rendir» muestra el monto y las entregas, y pide la tienda activa', async () => {
    render(pantalla())
    const tarjeta = await screen.findByRole('region', { name: 'Motos sin rendir' })
    await waitFor(() => expect(within(tarjeta).getByText('$ 92.800')).toBeInTheDocument())
    expect(within(tarjeta).getByText('1 entrega')).toBeInTheDocument()
    expect(llamadas('resumen_motos_sin_rendir').at(-1)?.[1]).toEqual({ p_empresa_id: 'e-1' })
  })

  it('si falla el resumen la tarjeta dice «Sin datos» en vez de inventar un total', async () => {
    const base = rpcMotos(ESTADO_BASE)
    mocks.rpc.mockImplementation(async (nombre: string, args?: Record<string, unknown>) =>
      nombre === 'resumen_motos_sin_rendir' ? { data: null, error: { code: 'XX000', message: 'caída' } } : base(nombre, args))
    render(pantalla())
    const tarjeta = await screen.findByRole('region', { name: 'Motos sin rendir' })
    await waitFor(() => expect(within(tarjeta).getByText('Sin datos')).toBeInTheDocument())
  })

  describe('permisos de la pantalla', () => {
    it('con edición ve «Registrar envío» y «Editar» (según permiso de la fila)', async () => {
      mocks.rpc.mockImplementation(rpcMotos({ ...ESTADO_BASE, envios: [envio(), envio({ id: 'm-2', comprobante_numero: '0003-00001241', cliente: 'Cellmax SRL', puede_editar: false })] }))
      render(pantalla())
      await screen.findByText('Kiosco La Esquina')
      expect(await screen.findByRole('button', { name: 'Registrar envío' })).toBeInTheDocument()
      expect(screen.getByRole('button', { name: 'Editar 0003-00001247' })).toBeInTheDocument()
      expect(screen.queryByRole('button', { name: 'Editar 0003-00001241' })).not.toBeInTheDocument()
    })

    it('con ventas en edición pero sin poder registrar (Mostrador): no ve «Registrar envío»', async () => {
      mocks.rpc.mockImplementation(rpcMotos({ ...ESTADO_BASE, puedeRegistrar: false }))
      render(pantalla())
      await screen.findByText('Kiosco La Esquina')
      await waitFor(() => expect(llamadas('puedo_registrar_envios_moto')).toHaveLength(1))
      expect(screen.queryByRole('button', { name: 'Registrar envío' })).not.toBeInTheDocument()
    })

    it('si el servidor no responde a la consulta de permiso, no muestra «Registrar envío»', async () => {
      const errorado = vi.spyOn(console, 'error').mockImplementation(() => {})
      const base = rpcMotos(ESTADO_BASE)
      mocks.rpc.mockImplementation(async (nombre: string, args?: Record<string, unknown>) =>
        nombre === 'puedo_registrar_envios_moto' ? { data: null, error: { code: 'XX000', message: 'caída' } } : base(nombre, args))
      render(pantalla())
      await screen.findByText('Kiosco La Esquina')
      await waitFor(() => expect(llamadas('puedo_registrar_envios_moto')).toHaveLength(1))
      expect(screen.queryByRole('button', { name: 'Registrar envío' })).not.toBeInTheDocument()
      errorado.mockRestore()
    })

    it('solo lectura: ve la lista sin «Registrar envío», «Editar», casillas ni «Rendir seleccionados»', async () => {
      mocks.useNivelSeccion.mockReturnValue({ nivel: 'lectura', isLoading: false, error: false })
      mocks.rpc.mockImplementation(rpcMotos({
        ...ESTADO_BASE,
        envios: ESTADO_BASE.envios.map((e) => ({ ...e, puede_editar: false, puede_rendir: false })),
      }))
      render(pantalla())
      await screen.findByText('Kiosco La Esquina')
      expect(screen.queryByRole('button', { name: 'Registrar envío' })).not.toBeInTheDocument()
      expect(screen.queryByRole('button', { name: /Editar/ })).not.toBeInTheDocument()
      expect(screen.queryByRole('checkbox')).not.toBeInTheDocument()
      expect(screen.queryByRole('button', { name: /Rendir seleccionados/ })).not.toBeInTheDocument()
      // Y las llaves existen pero no se pueden accionar.
      for (const llave of screen.getAllByRole('switch')) expect(llave).toBeDisabled()
    })
  })

  describe('estados', () => {
    it('mientras carga muestra el estado de carga', async () => {
      let resolver: (valor: unknown) => void = () => undefined
      const base = rpcMotos(ESTADO_BASE)
      mocks.rpc.mockImplementation((nombre: string, args?: Record<string, unknown>) =>
        nombre === 'listar_envios_moto' ? new Promise((resuelve) => { resolver = resuelve }) : base(nombre, args))
      render(pantalla())
      expect(await screen.findByLabelText('Cargando contenido')).toBeInTheDocument()
      resolver({ data: [], error: null })
      await waitFor(() => expect(screen.queryByLabelText('Cargando contenido')).not.toBeInTheDocument())
    })

    it('sin envíos: vacío con la invitación a registrar el primero', async () => {
      mocks.rpc.mockImplementation(rpcMotos({ envios: [], resumen: { monto: 0, entregas: 0 } }))
      render(pantalla())
      expect(await screen.findByText('Todavía no hay envíos en moto.')).toBeInTheDocument()
      expect(screen.getAllByRole('button', { name: 'Registrar envío' }).length).toBeGreaterThan(0)
      expect(within(screen.getByRole('region', { name: 'Motos sin rendir' })).getByText('0 entregas')).toBeInTheDocument()
    })

    it('si falla la carga muestra el error y «Reintentar» vuelve a pedir', async () => {
      const base = rpcMotos(ESTADO_BASE)
      mocks.rpc.mockImplementation(async (nombre: string, args?: Record<string, unknown>) =>
        nombre === 'listar_envios_moto' && llamadas('listar_envios_moto').length === 1
          ? { data: null, error: { code: 'XX000', message: 'caída' } }
          : base(nombre, args))
      render(pantalla())
      expect(await screen.findByText('No pudimos cargar los envíos en moto.')).toBeInTheDocument()
      fireEvent.click(screen.getByRole('button', { name: 'Reintentar' }))
      expect(await screen.findByText('Kiosco La Esquina')).toBeInTheDocument()
    })

    it('«Cargar más» pide la tanda 2 y la suma a la ya mostrada', async () => {
      const base = rpcMotos({ ...ESTADO_BASE, total: 2 })
      mocks.rpc.mockImplementation(async (nombre: string, args?: Record<string, unknown>) => {
        if (nombre !== 'listar_envios_moto') return base(nombre, args)
        const f = args?.p_pagina === 2 ? envio({ id: 'm-26', comprobante_numero: '0003-00002000', cliente: 'Cliente 26' }) : envio()
        return { data: [{ ...f, filas: 2 }], error: null }
      })
      render(pantalla())
      await screen.findByText('Kiosco La Esquina')
      expect(screen.queryByRole('button', { name: /next page|siguiente/i })).not.toBeInTheDocument()
      fireEvent.click(screen.getByRole('button', { name: 'Cargar más' }))
      expect(await screen.findByText('Cliente 26')).toBeInTheDocument()
      expect(screen.getByText('Kiosco La Esquina')).toBeInTheDocument()
      expect(llamadas('listar_envios_moto').at(-1)?.[1]).toMatchObject({ p_pagina: 2, p_tamano: 25 })
    })

    it('el filtro Tienda pide esa tienda al servidor (listado y tarjeta) y vuelve a la tanda 1', async () => {
      render(pantalla())
      await screen.findByText('Kiosco La Esquina')
      // Por defecto sigue a la empresa activa de la barra superior.
      expect(llamadas('listar_envios_moto').at(-1)?.[1]).toEqual({ p_empresa_id: 'e-1', p_pagina: 1, p_tamano: 25 })
      fireEvent.click(screen.getByRole('button', { name: 'Todas las tiendas' }))
      await waitFor(() => expect(llamadas('listar_envios_moto').at(-1)?.[1]).toEqual({ p_empresa_id: null, p_pagina: 1, p_tamano: 25 }))
      await waitFor(() => expect(llamadas('resumen_motos_sin_rendir').at(-1)?.[1]).toEqual({ p_empresa_id: null }))
      expect(screen.getByText('Por defecto se ven todas; si elegís una empresa en la barra superior, se filtra por esa tienda.')).toBeInTheDocument()
    })

    it('con una tienda elegida y sin envíos avisa que esa tienda no tiene', async () => {
      render(pantalla())
      await screen.findByText('Kiosco La Esquina')
      mocks.rpc.mockImplementation(rpcMotos({ envios: [], resumen: { monto: 0, entregas: 0 } }))
      fireEvent.click(screen.getByRole('button', { name: 'Mundo JC' }))
      expect(await screen.findByText('Esa tienda no tiene envíos en moto.')).toBeInTheDocument()
    })
  })

  describe('Cambio con descuento de stock', () => {
    it('registra un Cambio con sus productos y avisa «Envío registrado · descontado del stock»', async () => {
      render(pantalla())
      await screen.findByText('Kiosco La Esquina')
      fireEvent.click(screen.getByRole('button', { name: 'Registrar envío' }))
      const dialogo = await screen.findByRole('dialog', { name: 'Registrar envío en moto' })
      fireEvent.click(within(dialogo).getByRole('button', { name: 'Cambio' }))
      fireEvent.click(within(dialogo).getByRole('button', { name: 'Elegir Joystick' }))
      fireEvent.change(within(dialogo).getByLabelText(/Mensajero/), { target: { value: 'Moto 3' } })
      fireEvent.change(within(dialogo).getByLabelText(/Cliente/), { target: { value: 'Marta Gómez' } })
      fireEvent.click(within(dialogo).getByRole('button', { name: 'Registrar envío' }))
      expect(await screen.findByText('Envío registrado · descontado del stock')).toBeInTheDocument()
      expect(llamadas('registrar_envio_moto')[0][1]).toMatchObject({
        p_motivo: 'cambio', p_items: [{ producto_id: 'p-1', cantidad: 1 }],
      })
    })
  })

  describe('registro y edición (F-VTA-24)', () => {
    it('«Registrar envío» abre el diálogo, registra con mensajero, avisa y recarga', async () => {
      render(pantalla())
      await screen.findByText('Kiosco La Esquina')
      fireEvent.click(screen.getByRole('button', { name: 'Registrar envío' }))
      const dialogo = await screen.findByRole('dialog', { name: 'Registrar envío en moto' })
      fireEvent.keyDown(within(dialogo).getByRole('combobox', { name: /Comprobante/ }), { key: 'ArrowDown' })
      fireEvent.click(await screen.findByRole('option', { name: '0003-00001300 · Cliente Nuevo' }))
      fireEvent.change(within(dialogo).getByLabelText(/Mensajero/), { target: { value: '  Moto 3  ' } })
      fireEvent.change(within(dialogo).getByLabelText('Costo de envío', { exact: false }), { target: { value: '3500' } })
      fireEvent.change(within(dialogo).getByLabelText('Abona al recibir', { exact: false }), { target: { value: '1200,50' } })
      const antes = llamadas('listar_envios_moto').length
      fireEvent.click(within(dialogo).getByRole('button', { name: 'Registrar envío' }))
      expect(await screen.findByText('Envío registrado')).toBeInTheDocument()
      expect(llamadas('registrar_envio_moto')[0][1]).toEqual({
        p_motivo: 'venta', p_comprobante_id: 'f-9', p_mensajero: 'Moto 3', p_guia: null, p_costo_envio: 3500, p_abono: 1200.5, p_enviado: false,
      })
      await waitFor(() => expect(llamadas('listar_envios_moto').length).toBeGreaterThan(antes))
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    })

    it('«Editar» abre el mismo diálogo con los valores actuales y guarda con la versión leída', async () => {
      render(pantalla())
      await screen.findByText('Kiosco La Esquina')
      fireEvent.click(screen.getByRole('button', { name: 'Editar 0003-00001247' }))
      const dialogo = await screen.findByRole('dialog', { name: 'Editar envío en moto' })
      expect(within(dialogo).getByLabelText(/Mensajero/)).toHaveValue('Moto 1')
      expect(within(dialogo).getByLabelText('Guía')).toHaveValue('M-2201')
      expect(within(dialogo).getByLabelText('Costo de envío', { exact: false })).toHaveValue('3500')
      fireEvent.change(within(dialogo).getByLabelText(/Mensajero/), { target: { value: 'Moto 9' } })
      fireEvent.click(within(dialogo).getByRole('button', { name: 'Guardar cambios' }))
      expect(await screen.findByText('Envío actualizado')).toBeInTheDocument()
      expect(llamadas('actualizar_envio_moto')[0][1]).toMatchObject({
        p_id: 'm-1', p_mensajero: 'Moto 9', p_actualizado_en: '2026-10-07T10:00:00+00:00',
      })
    })

    it('un envío rendido no se puede editar (solo lectura)', async () => {
      render(pantalla())
      await screen.findByText('Kiosco La Esquina')
      expect(screen.getByRole('button', { name: 'Editar 0003-00001236' })).toBeDisabled()
    })
  })

  describe('rendición (F-VTA-25)', () => {
    it('la llave «Rendido» rinde la fila, avisa «Entrega rendida» y recalcula la tarjeta', async () => {
      const estado = { ...ESTADO_BASE }
      const base = rpcMotos(estado)
      let rendido = false
      mocks.rpc.mockImplementation(async (nombre: string, args?: Record<string, unknown>) => {
        if (nombre === 'rendir_envios_moto') rendido = true
        if (nombre === 'resumen_motos_sin_rendir' && rendido) return { data: [{ monto: 0, entregas: 0 }], error: null }
        return base(nombre, args)
      })
      render(pantalla())
      const tarjeta = await screen.findByRole('region', { name: 'Motos sin rendir' })
      await waitFor(() => expect(within(tarjeta).getByText('1 entrega')).toBeInTheDocument())
      fireEvent.click(screen.getByRole('switch', { name: 'Rendido · 0003-00001247' }))
      expect(await screen.findByText('Entrega rendida')).toBeInTheDocument()
      // El aviso dice lo que quedó cobrado en el libro (se topa en el saldo de la factura).
      expect(screen.getByText(/cobro registrado/)).toBeInTheDocument()
      expect(llamadas('rendir_envios_moto')[0][1]).toEqual({ p_ids: ['m-1'] })
      await waitFor(() => expect(within(tarjeta).getByText('0 entregas')).toBeInTheDocument())
      expect(screen.queryByText('Rendición revertida')).not.toBeInTheDocument()
    })

    it('la llave se deshabilita sin enviar, ya rendida o sin ser Administrador, y una rendida no se apaga', async () => {
      mocks.rpc.mockImplementation(rpcMotos({
        ...ESTADO_BASE,
        envios: [...ESTADO_BASE.envios, envio({ id: 'm-4', comprobante_numero: '0003-00001999', cliente: 'Otra Tienda', puede_rendir: false })],
      }))
      render(pantalla())
      await screen.findByText('Kiosco La Esquina')
      expect(screen.getByRole('switch', { name: 'Rendido · 0003-00001247' })).toBeEnabled()
      expect(screen.getByRole('switch', { name: 'Rendido · 0003-00001241' })).toBeDisabled()
      const rendida = screen.getByRole('switch', { name: 'Rendido · 0003-00001236' })
      expect(rendida).toBeChecked()
      expect(rendida).toBeDisabled()
      expect(screen.getByRole('switch', { name: 'Rendido · 0003-00001999' })).toBeDisabled()
      fireEvent.click(rendida)
      expect(llamadas('rendir_envios_moto').map(([, a]) => a)).toEqual([])
    })

    it('si la base rechaza la rendición de la fila lo dice con un mensaje claro', async () => {
      const base = rpcMotos(ESTADO_BASE)
      mocks.rpc.mockImplementation(async (nombre: string, args?: Record<string, unknown>) =>
        nombre === 'rendir_envios_moto' ? { data: null, error: { code: '42501', message: 'Tu rol no puede rendir envíos en moto en esta tienda' } } : base(nombre, args))
      render(pantalla())
      await screen.findByText('Kiosco La Esquina')
      fireEvent.click(screen.getByRole('switch', { name: 'Rendido · 0003-00001247' }))
      expect(await screen.findByText(/Solo el Administrador puede rendir/)).toBeInTheDocument()
    })

    it('un 42501 que no es de rol (superadmin sin membresía) muestra el mensaje de la base, no el del Administrador', async () => {
      const base = rpcMotos(ESTADO_BASE)
      mocks.rpc.mockImplementation(async (nombre: string, args?: Record<string, unknown>) =>
        nombre === 'rendir_envios_moto'
          ? { data: null, error: { code: '42501', message: 'Para rendir y registrar el cobro tenés que ser miembro de la organización con acceso a la tienda de la factura' } }
          : base(nombre, args))
      render(pantalla())
      await screen.findByText('Kiosco La Esquina')
      fireEvent.click(screen.getByRole('switch', { name: 'Rendido · 0003-00001247' }))
      expect(await screen.findByText(/tenés que ser miembro de la organización/)).toBeInTheDocument()
      expect(screen.queryByText(/Solo el Administrador puede rendir/)).not.toBeInTheDocument()
    })

    it('una factura anulada después de cargar el envío lo muestra bloqueado, con el motivo, sin editar ni rendir', async () => {
      const motivo = 'La factura 0003-00001247 fue anulada: el envío no se puede editar ni rendir.'
      mocks.rpc.mockImplementation(rpcMotos({
        ...ESTADO_BASE,
        envios: [envio({ puede_editar: false, puede_rendir: false, bloqueado_motivo: motivo })],
      }))
      render(pantalla())
      expect(await screen.findByText(motivo)).toBeInTheDocument()
      expect(screen.getByText('Factura anulada')).toBeInTheDocument()
      expect(screen.getByRole('switch', { name: 'Rendido · 0003-00001247' })).toBeDisabled()
      expect(screen.queryByRole('button', { name: 'Editar 0003-00001247' })).not.toBeInTheDocument()
    })

    it('un envío sobre una factura en borrador con abono se muestra sin poder rendirse y con el motivo, pero editable', async () => {
      mocks.rpc.mockImplementation(rpcMotos({
        ...ESTADO_BASE,
        envios: [envio({ puede_rendir: false, bloqueado_motivo: 'Confirmá la factura antes de rendir' })],
      }))
      render(pantalla())
      expect(await screen.findByText('Confirmá la factura antes de rendir')).toBeInTheDocument()
      expect(screen.getByText('Factura en borrador')).toBeInTheDocument()
      expect(screen.queryByText('Factura anulada')).not.toBeInTheDocument()
      expect(screen.getByRole('switch', { name: 'Rendido · 0003-00001247' })).toBeDisabled()
      expect(screen.getByRole('button', { name: 'Editar 0003-00001247' })).toBeEnabled()
    })

    it('si la base rechaza rendir por una factura anulada (55000) muestra su mensaje', async () => {
      const base = rpcMotos(ESTADO_BASE)
      mocks.rpc.mockImplementation(async (nombre: string, args?: Record<string, unknown>) =>
        nombre === 'rendir_envios_moto'
          ? { data: null, error: { code: '55000', message: 'La factura 0003-00001247 fue anulada: su envío en moto no se puede rendir, no se rindió ninguno' } }
          : base(nombre, args))
      render(pantalla())
      await screen.findByText('Kiosco La Esquina')
      fireEvent.click(screen.getByRole('switch', { name: 'Rendido · 0003-00001247' }))
      expect(await screen.findByText(/fue anulada: su envío en moto no se puede rendir/)).toBeInTheDocument()
    })

    it('las casillas solo se ofrecen en filas enviadas y sin rendir; «seleccionar todo» elige solo esas', async () => {
      render(pantalla())
      await screen.findByText('Kiosco La Esquina')
      expect(screen.getByRole('checkbox', { name: 'Seleccionar 0003-00001241 de Moto 2' })).toBeDisabled()
      expect(screen.getByRole('checkbox', { name: 'Seleccionar 0003-00001236 de Moto 1' })).toBeDisabled()
      expect(screen.getByRole('button', { name: 'Rendir seleccionados' })).toBeDisabled()
      fireEvent.click(screen.getByRole('checkbox', { name: 'Seleccionar todos' }))
      expect(screen.getByRole('checkbox', { name: 'Seleccionar 0003-00001247 de Moto 1' })).toBeChecked()
      expect(screen.getByRole('checkbox', { name: 'Seleccionar 0003-00001241 de Moto 2' })).not.toBeChecked()
      expect(screen.getByRole('button', { name: 'Rendir seleccionados (1)' })).toBeEnabled()
    })

    const ESTADO_LOTE: Estado = {
      envios: [
        envio({ id: 'a', comprobante_numero: '0003-00000001', cliente: 'Cliente A', mensajero: 'Moto 1', abono: 1000.1, costo_envio: 300.2 }),
        envio({ id: 'b', comprobante_numero: '0003-00000002', cliente: 'Cliente B', mensajero: ' moto 1 ', abono: 2000.2, costo_envio: 400.1 }),
        envio({ id: 'c', comprobante_numero: '0003-00000003', cliente: 'Cliente C', mensajero: 'Moto 2', abono: 500, costo_envio: 100 }),
      ],
      resumen: { monto: 3500.3, entregas: 3 },
    }

    it('rinde en lote: el diálogo muestra cantidad, efectivo, costo, total y neto; confirma todo junto', async () => {
      mocks.rpc.mockImplementation(rpcMotos(ESTADO_LOTE))
      render(pantalla())
      await screen.findByText('Cliente A')
      fireEvent.click(screen.getByRole('checkbox', { name: 'Seleccionar 0003-00000001 de Moto 1' }))
      fireEvent.click(screen.getByRole('checkbox', { name: 'Seleccionar 0003-00000002 de moto 1' }))
      fireEvent.click(screen.getByRole('button', { name: 'Rendir seleccionados (2)' }))
      const dialogo = await screen.findByRole('dialog', { name: 'Rendir entregas' })
      const valor = (etiqueta: string) => within(dialogo).getByText(etiqueta).nextElementSibling?.textContent
      expect(valor('Entregas')).toBe('2')
      expect(valor('Efectivo cobrado')).toBe('$ 3.000,30')
      expect(valor('Costo de envíos')).toBe('$ 700,30')
      // El total a rendir es el efectivo cobrado: el costo no se resta; el neto es informativo.
      expect(valor('Total a rendir')).toBe('$ 3.000,30')
      expect(valor('Neto')).toBe('$ 2.300')
      expect(within(dialogo).getByText('Moto 1')).toBeInTheDocument()
      fireEvent.click(within(dialogo).getByRole('button', { name: 'Confirmar rendición' }))
      expect(await screen.findByText('Entrega rendida')).toBeInTheDocument()
      expect(llamadas('rendir_envios_moto')[0][1]).toEqual({ p_ids: ['a', 'b'] })
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    })

    it('bloquea la confirmación si la selección mezcla mensajeros', async () => {
      mocks.rpc.mockImplementation(rpcMotos(ESTADO_LOTE))
      render(pantalla())
      await screen.findByText('Cliente A')
      fireEvent.click(screen.getByRole('checkbox', { name: 'Seleccionar todos' }))
      fireEvent.click(screen.getByRole('button', { name: 'Rendir seleccionados (3)' }))
      const dialogo = await screen.findByRole('dialog', { name: 'Rendir entregas' })
      expect(within(dialogo).getByText(/mezcla mensajeros \(Moto 1, Moto 2\)/)).toBeInTheDocument()
      expect(within(dialogo).getByRole('button', { name: 'Confirmar rendición' })).toBeDisabled()
      expect(llamadas('rendir_envios_moto')).toHaveLength(0)
    })

    it('si el lote falla la base aborta todo y el diálogo muestra el motivo sin cerrarse', async () => {
      const base = rpcMotos(ESTADO_LOTE)
      mocks.rpc.mockImplementation(async (nombre: string, args?: Record<string, unknown>) =>
        nombre === 'rendir_envios_moto' ? { data: null, error: { code: '22023', message: 'Un envío no está enviado.' } } : base(nombre, args))
      render(pantalla())
      await screen.findByText('Cliente A')
      fireEvent.click(screen.getByRole('checkbox', { name: 'Seleccionar 0003-00000001 de Moto 1' }))
      fireEvent.click(screen.getByRole('button', { name: 'Rendir seleccionados (1)' }))
      fireEvent.click(await screen.findByRole('button', { name: 'Confirmar rendición' }))
      expect(await screen.findByText('Un envío no está enviado.')).toBeInTheDocument()
      expect(screen.getByRole('dialog', { name: 'Rendir entregas' })).toBeInTheDocument()
    })
  })

  describe('motivo y mercadería', () => {
    const devolucion = envio({
      id: 'm-7', motivo: 'devolucion', comprobante_id: null, comprobante_numero: null, cliente: 'Marta Gómez',
      mensajero: 'Moto 4', guia: null, abono: 0, mercaderia: 'A retirar', enviado: false,
    })
    const conDevolucion: Estado = {
      envios: [devolucion, envio({ mercaderia: 'Cerrado' })],
      resumen: { monto: 0, entregas: 0 },
      items: [
        { id: 'i-1', sentido: 'lleva', producto_id: 'p-1', producto: 'Joystick', sku: 'JOY-1', cantidad: 2, resultado: null, cerrado_en: null },
        { id: 'i-2', sentido: 'trae', producto_id: 'p-2', producto: 'Cable HDMI', sku: null, cantidad: 1, resultado: 'fallado', cerrado_en: '2026-10-08T10:00:00+00:00' },
      ],
    }

    it('un envío sin comprobante muestra la etiqueta de su motivo, el cliente escrito y su mercadería, sin enlace', async () => {
      mocks.rpc.mockImplementation(rpcMotos(conDevolucion))
      render(pantalla())
      const tabla = await screen.findByRole('table', { name: 'Envíos en moto' })
      const fila = within(tabla).getByText('Marta Gómez').closest('tr') as HTMLElement
      expect(within(fila).getByText('Devolución')).toBeInTheDocument()
      expect(within(fila).queryByRole('link')).not.toBeInTheDocument()
      expect(within(fila).getByText('Moto 4')).toBeInTheDocument()
      expect(within(fila).getByText('A retirar')).toBeInTheDocument()
      expect(within(fila).getByRole('button', { name: 'Editar Devolución de Marta Gómez' })).toBeInTheDocument()
      // La Venta conserva su factura y la etiqueta «Cerrado».
      const venta = within(tabla).getByText('Kiosco La Esquina').closest('tr') as HTMLElement
      expect(within(venta).getByRole('link', { name: '0003-00001247' })).toBeInTheDocument()
      expect(within(venta).getByText('Cerrado')).toBeInTheDocument()
    })

    it('sin permiso de edición la etiqueta de mercadería abre el diálogo de solo lectura con lo que lleva y lo que trajo', async () => {
      mocks.useNivelSeccion.mockReturnValue({ nivel: 'lectura', isLoading: false, error: false })
      mocks.rpc.mockImplementation(rpcMotos(conDevolucion))
      render(pantalla())
      fireEvent.click(await screen.findByRole('button', { name: 'Ver la mercadería de Devolución de Marta Gómez: A retirar' }))
      const dialogo = await screen.findByRole('dialog', { name: 'Mercadería del envío' })
      expect(within(dialogo).getByText('Moto 4 · Marta Gómez · Devolución')).toBeInTheDocument()
      expect(await within(dialogo).findByText(/Joystick/)).toBeInTheDocument()
      expect(within(dialogo).getByText('× 2')).toBeInTheDocument()
      expect(within(dialogo).getByText('Trajo del cliente: Cable HDMI')).toBeInTheDocument()
      expect(within(dialogo).getByText('Apartado como fallado')).toBeInTheDocument()
      // Solo lectura: ninguna acción de cierre, solo «Listo».
      for (const boton of ['Entregado', 'Volvió', 'No apareció', 'En buen estado', 'Fallado']) {
        expect(within(dialogo).queryByRole('button', { name: boton })).not.toBeInTheDocument()
      }
      expect(llamadas('listar_items_envio_moto')[0][1]).toEqual({ p_envio_id: 'm-7' })
      fireEvent.click(within(dialogo).getByRole('button', { name: 'Listo' }))
      await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    })

    it('con permiso de edición el diálogo trae los botones de cierre y cerrar recarga la lista', async () => {
      mocks.rpc.mockImplementation(async (nombre: string, args?: Record<string, unknown>) => {
        if (nombre === 'cerrar_item_envio_moto') return { data: [{ item_id: args?.p_item_id, resultado: args?.p_resultado, movio_stock: true }], error: null }
        return rpcMotos({ ...conDevolucion, items: [{ id: 'i-1', sentido: 'lleva', producto_id: 'p-1', producto: 'Joystick', sku: null, cantidad: 2, resultado: null, cerrado_en: null }] })(nombre, args)
      })
      render(pantalla())
      fireEvent.click(await screen.findByRole('button', { name: 'Ver la mercadería de Devolución de Marta Gómez: A retirar' }))
      const dialogo = await screen.findByRole('dialog', { name: 'Mercadería del envío' })
      const listasAntes = llamadas('listar_envios_moto').length
      fireEvent.click(await within(dialogo).findByRole('button', { name: 'Volvió' }))
      await waitFor(() => expect(llamadas('cerrar_item_envio_moto')).toHaveLength(1))
      expect(llamadas('cerrar_item_envio_moto')[0][1]).toEqual({ p_item_id: 'i-1', p_resultado: 'volvio' })
      await waitFor(() => expect(llamadas('listar_envios_moto').length).toBeGreaterThan(listasAntes))
    })

    it('una persona con Ventas en edición pero sin rol de operador (el servidor lo niega) no ve los botones de cierre', async () => {
      mocks.rpc.mockImplementation(rpcMotos({ ...conDevolucion, puedeRegistrar: false, items: [{ id: 'i-1', sentido: 'lleva', producto_id: 'p-1', producto: 'Joystick', sku: null, cantidad: 2, resultado: null, cerrado_en: null }] }))
      render(pantalla())
      fireEvent.click(await screen.findByRole('button', { name: 'Ver la mercadería de Devolución de Marta Gómez: A retirar' }))
      const dialogo = await screen.findByRole('dialog', { name: 'Mercadería del envío' })
      expect(await within(dialogo).findByText(/Joystick/)).toBeInTheDocument()
      expect(within(dialogo).queryByRole('button', { name: 'Volvió' })).not.toBeInTheDocument()
      expect(within(dialogo).queryByRole('button', { name: '+ Trajo un producto del cliente' })).not.toBeInTheDocument()
    })

    it('con «Todas mis empresas» el permiso de cierre se pregunta con la tienda del envío, no con el filtro', async () => {
      const base = rpcMotos({ ...conDevolucion, items: [{ id: 'i-1', sentido: 'lleva', producto_id: 'p-1', producto: 'Joystick', sku: null, cantidad: 2, resultado: null, cerrado_en: null }] })
      // Puede registrar en alguna tienda (filtro sin tienda) pero no en la del envío.
      mocks.rpc.mockImplementation(async (nombre: string, args?: Record<string, unknown>) =>
        nombre === 'puedo_registrar_envios_moto' ? { data: args?.p_empresa_id == null, error: null } : base(nombre, args))
      render(pantalla())
      fireEvent.click(await screen.findByRole('button', { name: 'Ver la mercadería de Devolución de Marta Gómez: A retirar' }))
      const dialogo = await screen.findByRole('dialog', { name: 'Mercadería del envío' })
      expect(await within(dialogo).findByText(/Joystick/)).toBeInTheDocument()
      await waitFor(() => expect(llamadas('puedo_registrar_envios_moto').some(([, a]) => (a as { p_empresa_id: unknown }).p_empresa_id === 'e-1')).toBe(true))
      expect(within(dialogo).queryByRole('button', { name: 'Volvió' })).not.toBeInTheDocument()
    })

    it('al cambiar la empresa activa con los botones de cierre a la vista cierra el diálogo con aviso', async () => {
      mocks.rpc.mockImplementation(rpcMotos({ ...conDevolucion, items: [{ id: 'i-1', sentido: 'lleva', producto_id: 'p-1', producto: 'Joystick', sku: null, cantidad: 2, resultado: null, cerrado_en: null }] }))
      const { rerender } = render(pantalla())
      fireEvent.click(await screen.findByRole('button', { name: 'Ver la mercadería de Devolución de Marta Gómez: A retirar' }))
      const dialogo = await screen.findByRole('dialog', { name: 'Mercadería del envío' })
      expect(await within(dialogo).findByRole('button', { name: 'Volvió' })).toBeInTheDocument()
      mocks.useEmpresasAccesibles.mockReturnValue(empresas('e-2'))
      rerender(pantalla())
      await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
      expect(await screen.findByText(/Cambió la empresa activa/)).toBeInTheDocument()
      expect(screen.queryByRole('button', { name: 'Volvió' })).not.toBeInTheDocument()
      expect(llamadas('cerrar_item_envio_moto')).toHaveLength(0)
    })

    it('al cambiar la empresa activa cierra el diálogo de mercadería con aviso y no muestra renglones de la anterior', async () => {
      mocks.rpc.mockImplementation(rpcMotos(conDevolucion))
      const { rerender } = render(pantalla())
      fireEvent.click(await screen.findByRole('button', { name: 'Ver la mercadería de Devolución de Marta Gómez: A retirar' }))
      expect(await screen.findByRole('dialog', { name: 'Mercadería del envío' })).toBeInTheDocument()
      mocks.useEmpresasAccesibles.mockReturnValue(empresas('e-2'))
      rerender(pantalla())
      await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
      expect(await screen.findByText(/Cambió la empresa activa/)).toBeInTheDocument()
      expect(screen.queryByText(/Joystick/)).not.toBeInTheDocument()
    })
  })

  describe('resumen de mercadería por mensajero (F-VTA-51)', () => {
    const MENSAJEROS: FilaMensajero[] = [
      { mensajero: 'Ana', en_calle: 1, no_aparecieron: 2 },
      { mensajero: 'Juan', en_calle: 3, no_aparecieron: 0 },
    ]

    it('muestra la tabla Mensajero · Unidades en la calle · No aparecieron y el total en la barra', async () => {
      mocks.rpc.mockImplementation(rpcMotos({ ...ESTADO_BASE, mensajeros: MENSAJEROS }))
      render(pantalla())
      const tabla = await screen.findByRole('table', { name: 'Mercadería por mensajero' })
      expect(within(tabla).getAllByRole('columnheader').map((c) => c.textContent)).toEqual(['Mensajero', 'Unidades en la calle', 'No aparecieron'])
      const juan = within(tabla).getByText('Juan').closest('tr') as HTMLElement
      expect(within(juan).getAllByRole('cell').map((c) => c.textContent)).toEqual(['Juan', '3', '0'])
      const ana = within(tabla).getByText('Ana').closest('tr') as HTMLElement
      expect(within(ana).getAllByRole('cell').map((c) => c.textContent)).toEqual(['Ana', '1', '2'])
      expect(await screen.findByText('4 unidades en la calle')).toBeInTheDocument()
    })

    it('con una sola unidad dice «1 unidad en la calle»; sin mercadería, lo dice y no arma la tabla', async () => {
      mocks.rpc.mockImplementation(rpcMotos({ ...ESTADO_BASE, mensajeros: [{ mensajero: 'Ana', en_calle: 1, no_aparecieron: 0 }] }))
      const { unmount } = render(pantalla())
      expect(await screen.findByText('1 unidad en la calle')).toBeInTheDocument()
      unmount()
      mocks.rpc.mockImplementation(rpcMotos({ ...ESTADO_BASE, mensajeros: [] }))
      render(pantalla())
      expect(await screen.findByText('Ningún mensajero tiene mercadería en la calle ni sin aparecer.')).toBeInTheDocument()
      expect(screen.queryByRole('table', { name: 'Mercadería por mensajero' })).not.toBeInTheDocument()
      expect(await screen.findByText('0 unidades en la calle')).toBeInTheDocument()
    })

    it('pide el resumen de la tienda activa y lo vuelve a pedir al cambiar de empresa', async () => {
      const base = rpcMotos({ ...ESTADO_BASE, mensajeros: MENSAJEROS })
      mocks.rpc.mockImplementation(async (nombre: string, args?: Record<string, unknown>) => {
        if (nombre === 'resumen_mercaderia_motos' && args?.p_empresa_id === 'e-2') {
          return { data: [{ mensajero: 'Luis', en_calle: 5, no_aparecieron: 0 }], error: null }
        }
        return base(nombre, args)
      })
      const { rerender } = render(pantalla())
      await screen.findByRole('table', { name: 'Mercadería por mensajero' })
      expect(llamadas('resumen_mercaderia_motos').at(-1)?.[1]).toEqual({ p_empresa_id: 'e-1' })
      mocks.useEmpresasAccesibles.mockReturnValue(empresas('e-2'))
      rerender(pantalla())
      expect(await screen.findByText('Luis')).toBeInTheDocument()
      expect(screen.queryByText('Juan')).not.toBeInTheDocument()
      expect(await screen.findByText('5 unidades en la calle')).toBeInTheDocument()
      expect(llamadas('resumen_mercaderia_motos').at(-1)?.[1]).toEqual({ p_empresa_id: 'e-2' })
    })

    it('al cambiar de tienda no muestra las filas de la anterior mientras llegan las nuevas', async () => {
      const base = rpcMotos({ ...ESTADO_BASE, mensajeros: MENSAJEROS })
      let liberar: () => void = () => undefined
      const espera = new Promise<void>((resolver) => { liberar = resolver })
      mocks.rpc.mockImplementation(async (nombre: string, args?: Record<string, unknown>) => {
        if (nombre === 'resumen_mercaderia_motos' && args?.p_empresa_id === 'e-2') {
          await espera
          return { data: [{ mensajero: 'Luis', en_calle: 5, no_aparecieron: 0 }], error: null }
        }
        return base(nombre, args)
      })
      const { rerender } = render(pantalla())
      await screen.findByRole('table', { name: 'Mercadería por mensajero' })
      mocks.useEmpresasAccesibles.mockReturnValue(empresas('e-2'))
      rerender(pantalla())
      await waitFor(() => expect(llamadas('resumen_mercaderia_motos').at(-1)?.[1]).toEqual({ p_empresa_id: 'e-2' }))
      expect(screen.queryByText('Juan')).not.toBeInTheDocument()
      expect(screen.queryByText(/unidades? en la calle/)).not.toBeInTheDocument()
      liberar()
      expect(await screen.findByText('Luis')).toBeInTheDocument()
    })

    it('al cerrar un producto se recalcula el resumen', async () => {
      let cerrado = false
      mocks.rpc.mockImplementation(async (nombre: string, args?: Record<string, unknown>) => {
        if (nombre === 'cerrar_item_envio_moto') { cerrado = true; return { data: [{ item_id: args?.p_item_id, resultado: args?.p_resultado, movio_stock: true }], error: null } }
        const devolucion = envio({
          id: 'm-7', motivo: 'devolucion', comprobante_id: null, comprobante_numero: null, cliente: 'Marta Gómez',
          mensajero: 'Moto 4', guia: null, abono: 0, mercaderia: 'A retirar', enviado: false,
        })
        return rpcMotos({
          ...ESTADO_BASE,
          envios: [devolucion],
          mensajeros: [{ mensajero: 'Juan', en_calle: cerrado ? 0 : 2, no_aparecieron: 0 }],
          items: [{ id: 'i-1', sentido: 'lleva', producto_id: 'p-1', producto: 'Joystick', sku: null, cantidad: 2, resultado: null, cerrado_en: null }],
        })(nombre, args)
      })
      render(pantalla())
      expect(await screen.findByText('2 unidades en la calle')).toBeInTheDocument()
      fireEvent.click(await screen.findByRole('button', { name: 'Ver la mercadería de Devolución de Marta Gómez: A retirar' }))
      const dialogo = await screen.findByRole('dialog', { name: 'Mercadería del envío' })
      fireEvent.click(await within(dialogo).findByRole('button', { name: 'Volvió' }))
      expect(await screen.findByText('0 unidades en la calle')).toBeInTheDocument()
    })

    it('si falla el resumen ofrece reintentar y no inventa un total', async () => {
      const base = rpcMotos({ ...ESTADO_BASE, mensajeros: MENSAJEROS })
      let falla = true
      mocks.rpc.mockImplementation(async (nombre: string, args?: Record<string, unknown>) =>
        nombre === 'resumen_mercaderia_motos' && falla ? { data: null, error: { code: 'XX000', message: 'caída' } } : base(nombre, args))
      render(pantalla())
      expect(await screen.findByText('No pudimos calcular la mercadería por mensajero.')).toBeInTheDocument()
      expect(screen.queryByText(/unidades? en la calle/)).not.toBeInTheDocument()
      falla = false
      fireEvent.click(screen.getByRole('button', { name: 'Reintentar' }))
      // Mientras reintenta no queda el error anterior: dice que está calculando.
      expect(screen.queryByText('No pudimos calcular la mercadería por mensajero.')).not.toBeInTheDocument()
      expect(screen.getByText('Calculando la mercadería por mensajero…')).toBeInTheDocument()
      expect(await screen.findByRole('table', { name: 'Mercadería por mensajero' })).toBeInTheDocument()
    })
  })

  describe('cambio de empresa activa (Principio VIII, FR-007 y FR-025)', () => {
    it('recarga todo, vuelve a la tanda 1, cierra el diálogo con aviso y no deja filas ajenas', async () => {
      const base = rpcMotos(ESTADO_BASE)
      mocks.rpc.mockImplementation(async (nombre: string, args?: Record<string, unknown>) => {
        if (nombre === 'listar_envios_moto' && args?.p_empresa_id === 'e-2') {
          return { data: [{ ...envio({ id: 'x-1', comprobante_numero: '0009-00000001', cliente: 'Cliente Mundo', empresa_id: 'e-2', empresa: 'Mundo JC' }), filas: 1 }], error: null }
        }
        return base(nombre, args)
      })
      const { rerender } = render(pantalla())
      await screen.findByText('Kiosco La Esquina')
      fireEvent.click(screen.getByRole('checkbox', { name: 'Seleccionar 0003-00001247 de Moto 1' }))
      fireEvent.click(screen.getByRole('button', { name: 'Rendir seleccionados (1)' }))
      expect(await screen.findByRole('dialog', { name: 'Rendir entregas' })).toBeInTheDocument()

      mocks.useEmpresasAccesibles.mockReturnValue(empresas('e-2'))
      rerender(pantalla())

      await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
      expect(await screen.findByText(/Cambió la empresa activa/)).toBeInTheDocument()
      expect(await screen.findByText('Cliente Mundo')).toBeInTheDocument()
      expect(screen.queryByText('Kiosco La Esquina')).not.toBeInTheDocument()
      expect(llamadas('listar_envios_moto').at(-1)?.[1]).toEqual({ p_empresa_id: 'e-2', p_pagina: 1, p_tamano: 25 })
      await waitFor(() => expect(llamadas('resumen_motos_sin_rendir').at(-1)?.[1]).toEqual({ p_empresa_id: 'e-2' }))
      // La selección se descartó: nada queda marcado ni listo para rendir.
      expect(screen.getByRole('button', { name: 'Rendir seleccionados' })).toBeDisabled()
    })

    it('cierra también el diálogo de registro con aviso', async () => {
      const { rerender } = render(pantalla())
      await screen.findByText('Kiosco La Esquina')
      fireEvent.click(screen.getByRole('button', { name: 'Registrar envío' }))
      expect(await screen.findByRole('dialog', { name: 'Registrar envío en moto' })).toBeInTheDocument()
      mocks.useEmpresasAccesibles.mockReturnValue(empresas('e-2'))
      rerender(pantalla())
      await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
      expect(await screen.findByText(/Cambió la empresa activa/)).toBeInTheDocument()
    })

    it('mientras llega la respuesta de la tienda nueva no muestra las filas de la anterior', async () => {
      const base = rpcMotos(ESTADO_BASE)
      let resolver: (valor: unknown) => void = () => undefined
      mocks.rpc.mockImplementation((nombre: string, args?: Record<string, unknown>) =>
        nombre === 'listar_envios_moto' && args?.p_empresa_id === 'e-2'
          ? new Promise((resuelve) => { resolver = resuelve })
          : base(nombre, args))
      const { rerender } = render(pantalla())
      await screen.findByText('Kiosco La Esquina')
      mocks.useEmpresasAccesibles.mockReturnValue(empresas('e-2'))
      rerender(pantalla())
      await waitFor(() => expect(screen.queryByText('Kiosco La Esquina')).not.toBeInTheDocument())
      expect(screen.getByLabelText('Cargando contenido')).toBeInTheDocument()
      resolver({ data: [], error: null })
    })
  })

  describe('accesibilidad', () => {
    it.each([320, 768, 1440])('no tiene violaciones de accesibilidad a %i px', async (ancho) => {
      Object.defineProperty(window, 'innerWidth', { configurable: true, writable: true, value: ancho })
      const { container } = render(pantalla())
      await screen.findByText('Kiosco La Esquina')
      expect(await violacionesAxe(container)).toEqual([])
    })

    it('el panel de la pestaña queda asociado a su pestaña y las llaves son operables con teclado', async () => {
      render(pantalla())
      await screen.findByText('Kiosco La Esquina')
      expect(screen.getByRole('tabpanel')).toHaveAttribute('aria-labelledby', 'transportes-tab-motos')
      const llave = screen.getByRole('switch', { name: 'Rendido · 0003-00001247' })
      llave.focus()
      expect(llave).toHaveFocus()
    })
  })
})
