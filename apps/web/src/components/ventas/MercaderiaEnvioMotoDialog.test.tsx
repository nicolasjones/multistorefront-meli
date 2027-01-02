import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { violacionesAxe } from '../../test/axe'

vi.setConfig({ testTimeout: 20000 })

const mocks = vi.hoisted(() => ({ rpc: vi.fn() }))
vi.mock('./BuscadorMostrador', () => ({
  BuscadorMostrador: ({ onAgregar }: { onAgregar: (p: { producto_id: string; nombre: string }) => void }) => (
    <button type="button" onClick={() => onAgregar({ producto_id: 'p-9', nombre: 'Teclado' })}>Elegir Teclado</button>
  ),
}))
vi.mock('../../lib/supabase', () => ({ supabaseClient: { rpc: mocks.rpc } }))

import type { EnvioMoto } from '../../lib/ventas/enviosMoto'
import { MercaderiaEnvioMotoDialog } from './MercaderiaEnvioMotoDialog'

const envio = {
  id: 'm-1', motivo: 'venta', comprobante_id: 'f-1', comprobante_numero: '0003-00001247', empresa_id: 'e-1', empresa: 'San Javucho',
  fecha: '2026-10-07', cliente: 'Kiosco La Esquina', mensajero: 'Moto 1', guia: null, costo_envio: 0, abono: 0, enviado: false,
  rendido: false, rendido_en: null, actualizado_en: '2026-10-07T10:00:00+00:00', puede_editar: true, puede_rendir: true,
  bloqueado_motivo: null, mercaderia: 'Cerrado',
} as EnvioMoto

const item = (extra: Record<string, unknown>) => ({
  id: 'i-1', sentido: 'lleva', producto_id: 'p-1', producto: 'Joystick', sku: 'JOY-1', cantidad: 2, resultado: null, cerrado_en: null, ...extra,
})

describe('MercaderiaEnvioMotoDialog', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.spyOn(console, 'error').mockImplementation(() => undefined)
  })

  it('muestra el subtítulo, cada producto con su cantidad y la etiqueta de su resultado', async () => {
    mocks.rpc.mockResolvedValue({
      data: [
        item({}),
        item({ id: 'i-2', producto: 'Cable HDMI', cantidad: 3, resultado: 'entregado', cerrado_en: '2026-10-08T10:00:00+00:00' }),
        item({ id: 'i-3', producto: 'Funda', cantidad: 1, resultado: 'no_aparecio', cerrado_en: '2026-10-08T10:00:00+00:00' }),
        item({ id: 'i-4', sentido: 'trae', producto: 'Control', cantidad: 1, resultado: 'buen_estado', cerrado_en: '2026-10-08T10:00:00+00:00' }),
        item({ id: 'i-5', sentido: 'trae', producto: 'Batería', cantidad: 1 }),
      ],
      error: null,
    })
    render(<MercaderiaEnvioMotoDialog open envio={envio} onCerrar={vi.fn()} />)
    expect(screen.getByText('Moto 1 · Kiosco La Esquina · Venta')).toBeInTheDocument()
    expect(await screen.findByText(/Joystick/)).toBeInTheDocument()
    expect(screen.getByText('Sin cerrar')).toBeInTheDocument()
    expect(screen.getByText('Entregado')).toBeInTheDocument()
    expect(screen.getByText('No apareció')).toBeInTheDocument()
    expect(screen.getByText('Trajo del cliente: Control')).toBeInTheDocument()
    expect(screen.getByText('Vuelve al stock')).toBeInTheDocument()
    expect(screen.getByText('Trajo del cliente: Batería')).toBeInTheDocument()
    expect(screen.getByText('Sin revisar')).toBeInTheDocument()
    expect(mocks.rpc).toHaveBeenCalledWith('listar_items_envio_moto', { p_envio_id: 'm-1' })
  })

  it('un envío sin renglones lo dice y «Listo» cierra', async () => {
    mocks.rpc.mockResolvedValue({ data: [], error: null })
    const onCerrar = vi.fn()
    render(<MercaderiaEnvioMotoDialog open envio={{ ...envio, motivo: 'devolucion', cliente: 'Marta Gómez' }} onCerrar={onCerrar} />)
    expect(await screen.findByText('Este envío no lleva productos.')).toBeInTheDocument()
    expect(screen.getByText('Moto 1 · Marta Gómez · Devolución')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Listo' }))
    expect(onCerrar).toHaveBeenCalled()
  })

  it('si falla la carga ofrece «Reintentar» y vuelve a pedir, sin mostrar el detalle del error', async () => {
    mocks.rpc.mockResolvedValueOnce({ data: null, error: { code: 'XX000', message: 'detalle interno' } })
    mocks.rpc.mockResolvedValueOnce({ data: [item({})], error: null })
    render(<MercaderiaEnvioMotoDialog open envio={envio} onCerrar={vi.fn()} />)
    expect(await screen.findByText('No pudimos cargar la mercadería del envío.')).toBeInTheDocument()
    expect(screen.queryByText(/detalle interno/)).not.toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Reintentar' }))
    expect(await screen.findByText(/Joystick/)).toBeInTheDocument()
    expect(mocks.rpc).toHaveBeenCalledTimes(2)
  })

  it('es de solo lectura: sin botones de cierre y sin violaciones de accesibilidad', async () => {
    mocks.rpc.mockResolvedValue({ data: [item({})], error: null })
    const { container } = render(<MercaderiaEnvioMotoDialog open envio={envio} onCerrar={vi.fn()} />)
    await screen.findByText(/Joystick/)
    for (const boton of ['Entregado', 'Volvió', 'No apareció']) expect(screen.queryByRole('button', { name: boton })).not.toBeInTheDocument()
    await waitFor(async () => expect(await violacionesAxe(container)).toEqual([]))
  })

  describe('cierre por producto', () => {
    const rpcCierre = (lista: unknown[], cierre: unknown = { data: [{ item_id: 'i-1', resultado: 'volvio', movio_stock: true }], error: null }) =>
      mocks.rpc.mockImplementation(async (nombre: string) => {
        if (nombre === 'listar_items_envio_moto') return { data: lista, error: null }
        return cierre
      })

    it.each([
      ['Entregado', 'entregado', 'cambio', 'Entregado al cliente'],
      ['Volvió', 'volvio', 'cambio', 'Volvió: sumado al stock'],
      ['Volvió', 'volvio', 'venta', 'Volvió: hacé la nota de crédito para sumarlo al stock'],
      ['No apareció', 'no_aparecio', 'cambio', 'Queda pendiente a nombre de Moto 1'],
    ])('«%s» cierra con %s en un %s y avisa «%s»', async (boton, resultado, motivo, aviso) => {
      rpcCierre([item({})])
      const onCambio = vi.fn()
      render(<MercaderiaEnvioMotoDialog open envio={{ ...envio, motivo } as EnvioMoto} onCerrar={vi.fn()} puedeCerrar onCambio={onCambio} />)
      fireEvent.click(await screen.findByRole('button', { name: boton }))
      expect(await screen.findByText(aviso)).toBeInTheDocument()
      expect(mocks.rpc).toHaveBeenCalledWith('cerrar_item_envio_moto', { p_item_id: 'i-1', p_resultado: resultado })
      expect(onCambio).toHaveBeenCalled()
    })

    it('un producto cerrado muestra su etiqueta y ya no ofrece botones', async () => {
      rpcCierre([item({ resultado: 'entregado', cerrado_en: '2026-10-08T10:00:00+00:00' })])
      render(<MercaderiaEnvioMotoDialog open envio={envio} onCerrar={vi.fn()} puedeCerrar />)
      expect(await screen.findByText('Entregado')).toBeInTheDocument()
      expect(screen.queryByRole('button', { name: 'Volvió' })).not.toBeInTheDocument()
    })

    it('lo que trajo el cliente se cierra como «En buen estado» (suma al stock) o «Fallado» (se aparta)', async () => {
      rpcCierre([item({ id: 'i-4', sentido: 'trae', producto: 'Control' }), item({ id: 'i-5', sentido: 'trae', producto: 'Batería' })])
      render(<MercaderiaEnvioMotoDialog open envio={envio} onCerrar={vi.fn()} puedeCerrar puedeStock />)
      const [buenEstado] = await screen.findAllByRole('button', { name: 'En buen estado' })
      fireEvent.click(buenEstado)
      expect(await screen.findByText('Sumado al stock')).toBeInTheDocument()
      expect(mocks.rpc).toHaveBeenCalledWith('cerrar_item_envio_moto', { p_item_id: 'i-4', p_resultado: 'buen_estado' })
      fireEvent.click(screen.getAllByRole('button', { name: 'Fallado' })[0])
      expect(await screen.findByText('Apartado: no se vende')).toBeInTheDocument()
    })

    it('sin permiso de Stock «En buen estado» queda deshabilitado con su explicación y «Fallado» sigue disponible', async () => {
      rpcCierre([item({ sentido: 'trae', producto: 'Control' })])
      render(<MercaderiaEnvioMotoDialog open envio={envio} onCerrar={vi.fn()} puedeCerrar puedeStock={false} />)
      const boton = await screen.findByRole('button', { name: 'En buen estado' })
      expect(boton).toBeDisabled()
      expect(screen.getByText(/permiso de edición en Stock/)).toBeInTheDocument()
      expect(screen.getByRole('button', { name: 'Fallado' })).toBeEnabled()
    })

    it('«+ Trajo un producto del cliente» suma un renglón con el buscador', async () => {
      rpcCierre([item({})], { data: { id: 'i-9' }, error: null })
      render(<MercaderiaEnvioMotoDialog open envio={envio} onCerrar={vi.fn()} puedeCerrar />)
      fireEvent.click(await screen.findByRole('button', { name: '+ Trajo un producto del cliente' }))
      fireEvent.click(screen.getByRole('button', { name: 'Elegir Teclado' }))
      await waitFor(() => expect(mocks.rpc).toHaveBeenCalledWith('agregar_item_trae_envio_moto', { p_envio_id: 'm-1', p_producto_id: 'p-9' }))
    })

    it('un producto ya cerrado por otra persona (55000) avisa y recarga sin mostrar el error crudo', async () => {
      rpcCierre([item({})], { data: null, error: { code: '55000', message: 'detalle interno' } })
      render(<MercaderiaEnvioMotoDialog open envio={envio} onCerrar={vi.fn()} puedeCerrar />)
      fireEvent.click(await screen.findByRole('button', { name: 'Entregado' }))
      expect(await screen.findByRole('alert')).toHaveTextContent('ya estaba cerrado con otro resultado')
      expect(screen.queryByText(/detalle interno/)).not.toBeInTheDocument()
    })

    it('sin permiso de cierre no hay botones ni «+ Trajo un producto»', async () => {
      rpcCierre([item({})])
      render(<MercaderiaEnvioMotoDialog open envio={envio} onCerrar={vi.fn()} />)
      await screen.findByText(/Joystick/)
      expect(screen.queryByRole('button', { name: '+ Trajo un producto del cliente' })).not.toBeInTheDocument()
    })
  })
})
