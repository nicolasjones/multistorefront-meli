import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { notificacion, simularRpc as simular } from './pruebas-notificaciones'

const rpc = vi.hoisted(() => vi.fn())
const navegar = vi.hoisted(() => vi.fn())
const cambiar = vi.hoisted(() => vi.fn())
const empresaActiva = vi.hoisted(() => ({
  empresas: [] as { id: string; nombre: string; esActiva: boolean; rolId: string | null }[],
  esTodas: false,
}))
const simularRpc = (o: Parameters<typeof simular>[1] = {}) => simular(rpc, o)

vi.mock('../../lib/supabase', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../lib/supabase')>()
  return { ...actual, supabaseClient: { ...actual.supabaseClient, rpc } }
})
vi.mock('react-router', async (importOriginal) => ({ ...(await importOriginal<typeof import('react-router')>()), useNavigate: () => navegar }))
vi.mock('../../hooks/useEmpresaActiva', () => ({
  useEmpresaActiva: () => ({ empresas: empresaActiva.empresas, esTodas: empresaActiva.esTodas, cambiar }),
}))

import { anularAperturaDeAviso, consumirAperturaDeAviso } from '../../lib/aperturaDeAviso'
import { CampanitaNotificaciones } from './CampanitaNotificaciones'

const EMPRESA_A = { id: 'e-a', nombre: 'San Javucho', esActiva: true, rolId: 'administrador' }
const EMPRESA_B = { id: 'e-b', nombre: 'Mundo JC', esActiva: false, rolId: 'administrador' }

async function abrirCampana() {
  fireEvent.click(await screen.findByRole('button', { name: /Notificaciones/ }))
}

describe('CampanitaNotificaciones · el toque lleva al contenido (RF-NOT-03-4 a -6)', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    anularAperturaDeAviso()
    empresaActiva.empresas = [EMPRESA_A, EMPRESA_B]
    empresaActiva.esTodas = false
    cambiar.mockResolvedValue(true)
  })

  it('«Llegó tu pedido» muestra el detalle sin costos y lleva a la orden (CA-PRV-12-1)', async () => {
    const destino = '/stock/ordenes-compra?orden=a1b2c3d4-0000-0000-0000-000000000001'
    simularRpc({
      sinLeer: 1,
      items: [notificacion(1, {
        tipo_nombre: 'Llegó tu pedido',
        datos: { Orden: 14, Proveedor: 'Proveedor Uno', 'Recibida el': '15/12/2026' },
        destino,
      })],
    })
    render(<CampanitaNotificaciones />)
    await abrirCampana()
    expect(await screen.findByText('Orden: 14 · Proveedor: Proveedor Uno · Recibida el: 15/12/2026')).toBeInTheDocument()
    fireEvent.click(await screen.findByRole('button', { name: /Llegó tu pedido/ }))
    await waitFor(() => expect(navegar).toHaveBeenCalledWith(destino))
  })

  it('marca leída, navega al destino y cierra el desplegable (CA-NOT-03-1)', async () => {
    simularRpc({ sinLeer: 1, items: [notificacion(1, { destino: '/consultas?consulta=c1' })] })
    render(<CampanitaNotificaciones />)
    await abrirCampana()
    fireEvent.click(await screen.findByRole('button', { name: /Consulta nueva/ }))
    await waitFor(() => expect(navegar).toHaveBeenCalledWith('/consultas?consulta=c1'))
    expect(rpc).toHaveBeenCalledWith('marcar_notificaciones_leidas', { p_ids: ['n-1'] })
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Notificaciones' })).toBeNull())
  })

  it('una alerta de Inicio se lista con su cantidad y el toque lleva a su pantalla en la empresa del aviso (RF-NOT-04-2)', async () => {
    simularRpc({
      sinLeer: 1,
      items: [notificacion(1, {
        tipo_nombre: 'Faltantes sin resolver',
        datos: { Cantidad: 6, Empresa: 'Mundo JC' },
        destino: '/stock/faltantes',
        empresa_id: 'e-b',
      })],
    })
    render(<CampanitaNotificaciones />)
    await abrirCampana()
    expect(await screen.findByText(/Cantidad: 6 · Empresa: Mundo JC/)).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: /Faltantes sin resolver/ }))
    await waitFor(() => expect(cambiar).toHaveBeenCalledWith('e-b'))
    await waitFor(() => expect(navegar).toHaveBeenCalledWith('/stock/faltantes'))
    expect(rpc).toHaveBeenCalledWith('marcar_notificaciones_leidas', { p_ids: ['n-1'] })
  })

  it('un resumen de reposición lleva a Stock y una alerta de la organización no cambia la empresa activa', async () => {
    simularRpc({
      sinLeer: 2,
      items: [
        notificacion(1, { tipo_nombre: 'Productos sin stock', datos: { Cantidad: 3 }, destino: '/stock' }),
        notificacion(2, { tipo_nombre: 'Resumen de reposición de stock', datos: { Productos: 4 }, destino: '/stock' }),
      ],
    })
    render(<CampanitaNotificaciones />)
    await abrirCampana()
    fireEvent.click(await screen.findByRole('button', { name: /Resumen de reposición de stock/ }))
    await waitFor(() => expect(navegar).toHaveBeenCalledWith('/stock'))
    expect(cambiar).not.toHaveBeenCalled()
  })

  it('un aviso ya leído igual navega, sin volver a marcar', async () => {
    simularRpc({ sinLeer: 0, items: [notificacion(1, { destino: '/ventas/comprobantes/p1', leido_en: new Date().toISOString() })] })
    render(<CampanitaNotificaciones />)
    await abrirCampana()
    fireEvent.click(await screen.findByRole('button', { name: /Consulta nueva/ }))
    await waitFor(() => expect(navegar).toHaveBeenCalledWith('/ventas/comprobantes/p1'))
    expect(rpc).not.toHaveBeenCalledWith('marcar_notificaciones_leidas', expect.anything())
  })

  it('sin destino solo marca leída: no navega ni cierra (CA-NOT-03-4)', async () => {
    simularRpc({ sinLeer: 1, items: [notificacion(1, { destino: null })] })
    render(<CampanitaNotificaciones />)
    await abrirCampana()
    fireEvent.click(await screen.findByRole('button', { name: /Consulta nueva/ }))
    await waitFor(() => expect(rpc).toHaveBeenCalledWith('marcar_notificaciones_leidas', { p_ids: ['n-1'] }))
    expect(navegar).not.toHaveBeenCalled()
    expect(screen.getByRole('dialog', { name: 'Notificaciones' })).toBeInTheDocument()
  })

  it.each(['https://evil.com/x', '//evil.com', '/productos', '/consultas?otra=1'])('un destino inválido (%s) se trata como sin destino', async (destino) => {
    simularRpc({ sinLeer: 1, items: [notificacion(1, { destino })] })
    render(<CampanitaNotificaciones />)
    await abrirCampana()
    fireEvent.click(await screen.findByRole('button', { name: /Consulta nueva/ }))
    await waitFor(() => expect(rpc).toHaveBeenCalledWith('marcar_notificaciones_leidas', { p_ids: ['n-1'] }))
    expect(navegar).not.toHaveBeenCalled()
  })

  it('con empresa distinta de la activa la activa antes de navegar (CA-NOT-03-5)', async () => {
    const orden: string[] = []
    cambiar.mockImplementation(async () => { orden.push('cambiar'); return true })
    navegar.mockImplementation(() => { orden.push('navegar') })
    simularRpc({ sinLeer: 1, items: [notificacion(1, { destino: '/consultas?consulta=c1', empresa_id: 'e-b' })] })
    render(<CampanitaNotificaciones />)
    await abrirCampana()
    fireEvent.click(await screen.findByRole('button', { name: /Consulta nueva/ }))
    await waitFor(() => expect(navegar).toHaveBeenCalled())
    expect(cambiar).toHaveBeenCalledWith('e-b')
    expect(orden).toEqual(['cambiar', 'navegar'])
  })

  it('al activar otra empresa deja marcada la apertura para que Consultas no cierre el detalle', async () => {
    simularRpc({ sinLeer: 1, items: [notificacion(1, { destino: '/consultas?consulta=c1', empresa_id: 'e-b' })] })
    render(<CampanitaNotificaciones />)
    await abrirCampana()
    fireEvent.click(await screen.findByRole('button', { name: /Consulta nueva/ }))
    await waitFor(() => expect(navegar).toHaveBeenCalled())
    expect(consumirAperturaDeAviso('e-b')).toBe(true)
  })

  it('con las empresas todavía sin cargar las lee en el momento y activa la del aviso', async () => {
    empresaActiva.empresas = []
    rpc.mockImplementation(async (nombre: string) => {
      if (nombre === 'empresas_para_selector') return { data: [{ id: 'e-a', nombre: 'A', es_activa: true, rol_id: null }, { id: 'e-b', nombre: 'B', es_activa: false, rol_id: null }], error: null }
      if (nombre === 'contar_notificaciones_sin_leer') return { data: 1, error: null }
      if (nombre === 'listar_notificaciones') return { data: { total: 1, items: [notificacion(1, { destino: '/consultas?consulta=c1', empresa_id: 'e-b' })] }, error: null }
      return { data: 1, error: null }
    })
    render(<CampanitaNotificaciones />)
    await abrirCampana()
    fireEvent.click(await screen.findByRole('button', { name: /Consulta nueva/ }))
    await waitFor(() => expect(navegar).toHaveBeenCalledWith('/consultas?consulta=c1'))
    expect(cambiar).toHaveBeenCalledWith('e-b')
  })

  it('si no se puede activar la empresa no deja la marca de apertura (un cambio manual posterior cierra el detalle)', async () => {
    cambiar.mockResolvedValue(false)
    simularRpc({ sinLeer: 1, items: [notificacion(1, { destino: '/consultas?consulta=c1', empresa_id: 'e-b' })] })
    render(<CampanitaNotificaciones />)
    await abrirCampana()
    fireEvent.click(await screen.findByRole('button', { name: /Consulta nueva/ }))
    await screen.findByRole('alert')
    expect(consumirAperturaDeAviso('e-b')).toBe(false)
  })

  it('si las empresas no se pueden leer no navega y avisa', async () => {
    empresaActiva.empresas = []
    rpc.mockImplementation(async (nombre: string) => {
      if (nombre === 'empresas_para_selector') return { data: null, error: { message: 'red' } }
      if (nombre === 'contar_notificaciones_sin_leer') return { data: 1, error: null }
      if (nombre === 'listar_notificaciones') return { data: { total: 1, items: [notificacion(1, { destino: '/consultas?consulta=c1', empresa_id: 'e-b' })] }, error: null }
      return { data: 1, error: null }
    })
    render(<CampanitaNotificaciones />)
    await abrirCampana()
    fireEvent.click(await screen.findByRole('button', { name: /Consulta nueva/ }))
    expect(await screen.findByRole('alert')).toHaveTextContent('No pudimos abrir la empresa del aviso')
    expect(navegar).not.toHaveBeenCalled()
    expect(cambiar).not.toHaveBeenCalled()
  })

  it('tras navegar el foco vuelve al botón de la campana (RF-NOT-03-8)', async () => {
    simularRpc({ sinLeer: 1, items: [notificacion(1, { destino: '/consultas' })] })
    render(<CampanitaNotificaciones />)
    const boton = await screen.findByRole('button', { name: /Notificaciones/ })
    boton.focus()
    fireEvent.click(boton)
    fireEvent.click(await screen.findByRole('button', { name: /Consulta nueva/ }))
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Notificaciones' })).toBeNull())
    await waitFor(() => expect(boton).toHaveFocus())
  })

  it('con la empresa del aviso ya activa no la vuelve a activar', async () => {
    simularRpc({ sinLeer: 1, items: [notificacion(1, { destino: '/consultas', empresa_id: 'e-a' })] })
    render(<CampanitaNotificaciones />)
    await abrirCampana()
    fireEvent.click(await screen.findByRole('button', { name: /Consulta nueva/ }))
    await waitFor(() => expect(navegar).toHaveBeenCalledWith('/consultas'))
    expect(cambiar).not.toHaveBeenCalled()
  })

  it('con «Todas mis empresas» no cambia la empresa activa y navega (CA-NOT-03-6)', async () => {
    empresaActiva.empresas = [{ ...EMPRESA_A, esActiva: false }, EMPRESA_B]
    empresaActiva.esTodas = true
    simularRpc({ sinLeer: 1, items: [notificacion(1, { destino: '/consultas?consulta=c1', empresa_id: 'e-b' })] })
    render(<CampanitaNotificaciones />)
    await abrirCampana()
    fireEvent.click(await screen.findByRole('button', { name: /Consulta nueva/ }))
    await waitFor(() => expect(navegar).toHaveBeenCalledWith('/consultas?consulta=c1'))
    expect(cambiar).not.toHaveBeenCalled()
  })

  it('con una empresa a la que la persona no accede no intenta activarla', async () => {
    simularRpc({ sinLeer: 1, items: [notificacion(1, { destino: '/consultas', empresa_id: 'e-ajena' })] })
    render(<CampanitaNotificaciones />)
    await abrirCampana()
    fireEvent.click(await screen.findByRole('button', { name: /Consulta nueva/ }))
    await waitFor(() => expect(navegar).toHaveBeenCalledWith('/consultas'))
    expect(cambiar).not.toHaveBeenCalled()
  })

  it('si no se puede activar la empresa no navega y avisa, sin perder la lista', async () => {
    cambiar.mockResolvedValue(false)
    simularRpc({ sinLeer: 1, items: [notificacion(1, { destino: '/consultas?consulta=c1', empresa_id: 'e-b' })] })
    render(<CampanitaNotificaciones />)
    await abrirCampana()
    fireEvent.click(await screen.findByRole('button', { name: /Consulta nueva/ }))
    expect(await screen.findByRole('alert')).toHaveTextContent('No pudimos abrir la empresa del aviso')
    expect(navegar).not.toHaveBeenCalled()
    expect(screen.getByRole('dialog', { name: 'Notificaciones' })).toBeInTheDocument()
  })

  it('si marcar falla (red) igual navega (CA-NOT-03-9)', async () => {
    rpc.mockImplementation(async (nombre: string) => {
      if (nombre === 'marcar_notificaciones_leidas') return { data: null, error: { message: 'red' } }
      if (nombre === 'contar_notificaciones_sin_leer') return { data: 1, error: null }
      return { data: { total: 1, items: [notificacion(1, { destino: '/consultas' })] }, error: null }
    })
    render(<CampanitaNotificaciones />)
    await abrirCampana()
    fireEvent.click(await screen.findByRole('button', { name: /Consulta nueva/ }))
    await waitFor(() => expect(navegar).toHaveBeenCalledWith('/consultas'))
  })

  it('un doble toque no repite la marca ni la navegación', async () => {
    simularRpc({ sinLeer: 1, items: [notificacion(1, { destino: '/consultas', empresa_id: 'e-b' })] })
    cambiar.mockImplementation(() => new Promise((resolver) => setTimeout(() => resolver(true), 20)))
    render(<CampanitaNotificaciones />)
    await abrirCampana()
    const aviso = await screen.findByRole('button', { name: /Consulta nueva/ })
    fireEvent.click(aviso)
    fireEvent.click(aviso)
    await waitFor(() => expect(navegar).toHaveBeenCalledTimes(1))
    expect(cambiar).toHaveBeenCalledTimes(1)
    expect(rpc.mock.calls.filter(([nombre]) => nombre === 'marcar_notificaciones_leidas')).toHaveLength(1)
  })
})
