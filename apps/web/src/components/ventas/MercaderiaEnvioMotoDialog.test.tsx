import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { violacionesAxe } from '../../test/axe'

vi.setConfig({ testTimeout: 20000 })

const mocks = vi.hoisted(() => ({ rpc: vi.fn() }))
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
})
