import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { avisarCambioEmpresaActiva } from '../../lib/cambioEmpresaActiva'

const mocks = vi.hoisted(() => ({ rpc: vi.fn() }))
vi.mock('../../lib/supabase', () => ({
  supabaseClient: {
    rpc: mocks.rpc,
    schema: () => ({ from: () => ({ select: () => ({ order: async () => ({ data: [{ id: 'pv1', razon_social: 'Proveedor Blue' }], error: null }) }) }) }),
  },
}))
vi.mock('../../hooks/useCategorias', () => ({ useCategorias: () => ({ categorias: [], isLoading: false, isError: false, refetch: vi.fn() }) }))

import { SimulacionPrecios } from './SimulacionPrecios'

const fila = (extra: Record<string, unknown>) => ({
  producto_id: 'p1', sku: 'S1', nombre: 'Joystick', moneda: 'USD', proveedor_id: 'pv1', proveedor_nombre: 'Proveedor Blue', modo: 'calculado',
  costo_antes: 10, costo_despues: 11, lista_antes: 15, lista_despues: 16.5, huella: 'h1', actualizado: '2027-01-01T00:00:00Z', no_calculable: null, cambia: true,
  ...extra,
})
const VISTA = {
  afectados: 2, sin_cambio: 0, no_calculables: 1,
  filas: [
    fila({}),
    fila({ producto_id: 'p2', nombre: 'Cable a mano', modo: 'mano', lista_antes: 99, lista_despues: 99, huella: null }),
    fila({ producto_id: 'p3', nombre: 'Sin margen', no_calculable: 'Cargá un margen en el producto o en su categoría', cambia: false, lista_despues: 15 }),
  ],
}

const llamadas = (nombre: string) => mocks.rpc.mock.calls.filter(([n]) => n === nombre)

async function simular(pct = '10') {
  fireEvent.change(screen.getByLabelText('Cambio del costo (%)'), { target: { value: pct } })
  fireEvent.click(screen.getByRole('button', { name: 'Simular' }))
}

describe('SimulacionPrecios', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.spyOn(console, 'error').mockImplementation(() => undefined)
    mocks.rpc.mockImplementation(async (nombre: string) => {
      if (nombre === 'previsualizar_actualizacion_precios') return { data: VISTA, error: null }
      if (nombre === 'aplicar_actualizacion_precios') return { data: { lote_id: 'l1', aplicados: 2, repetido: false }, error: null }
      return { data: null, error: null }
    })
  })

  it('no simula sin un porcentaje válido', () => {
    render(<SimulacionPrecios puedeAplicar />)
    expect(screen.getByRole('button', { name: 'Simular' })).toBeDisabled()
    fireEvent.change(screen.getByLabelText('Cambio del costo (%)'), { target: { value: '-100' } })
    expect(screen.getByRole('button', { name: 'Simular' })).toBeDisabled()
  })

  it('simula sin escribir: muestra «Revisar antes de aplicar» con costo y precio de hoy y nuevo, y el modo', async () => {
    render(<SimulacionPrecios puedeAplicar />)
    await simular()
    expect(await screen.findByRole('heading', { name: 'Revisar antes de aplicar' })).toBeInTheDocument()
    expect(mocks.rpc).toHaveBeenCalledWith('previsualizar_actualizacion_precios', { p_modo: 'simulacion', p_parametros: { alcance: 'todos', cambio_costo_pct: 10 } })
    expect(llamadas('aplicar_actualizacion_precios')).toHaveLength(0)
    expect(screen.getAllByText('A mano').length).toBeGreaterThan(0)
    expect(screen.getByRole('button', { name: 'Aplicar 2 precios' })).toBeInTheDocument()
  })

  it('una fila que no se puede calcular lo dice con su motivo y no bloquea aplicar', async () => {
    render(<SimulacionPrecios puedeAplicar />)
    await simular()
    expect(await screen.findByText(/No se puede calcular: Cargá un margen/)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Aplicar 2 precios' })).toBeEnabled()
  })

  it('con 0 % manda el recálculo de los desactualizados', async () => {
    render(<SimulacionPrecios puedeAplicar />)
    await simular('0')
    await screen.findByRole('heading', { name: 'Revisar antes de aplicar' })
    expect(mocks.rpc).toHaveBeenCalledWith('previsualizar_actualizacion_precios', { p_modo: 'simulacion', p_parametros: { alcance: 'todos', cambio_costo_pct: 0 } })
  })

  it('aplicar pide confirmación, cancelar no escribe y confirmar manda versiones y huellas con una clave', async () => {
    render(<SimulacionPrecios puedeAplicar />)
    await simular()
    fireEvent.click(await screen.findByRole('button', { name: 'Aplicar 2 precios' }))
    expect(await screen.findByRole('dialog', { name: '¿Aplicar 2 precios?' })).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Cancelar' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    expect(llamadas('aplicar_actualizacion_precios')).toHaveLength(0)

    fireEvent.click(screen.getByRole('button', { name: 'Aplicar 2 precios' }))
    fireEvent.click(await screen.findByRole('button', { name: 'Aplicar' }))
    expect(await screen.findByText('Listo: se aplicaron 2 precios.')).toBeInTheDocument()
    const [, args] = llamadas('aplicar_actualizacion_precios')[0]
    expect(args.p_modo).toBe('simulacion')
    expect(args.p_parametros.versiones.p1).toBe('2027-01-01T00:00:00Z')
    expect(args.p_parametros.huellas).toEqual({ p1: 'h1', p3: 'h1' })
    expect(args.p_clave).toMatch(/[0-9a-f-]{36}/)
  })

  it('un conflicto avisa, no aplica nada y pide simular de nuevo', async () => {
    mocks.rpc.mockImplementation(async (nombre: string) =>
      nombre === 'aplicar_actualizacion_precios' ? { data: null, error: { code: '40001', message: 'x' } } : { data: VISTA, error: null })
    render(<SimulacionPrecios puedeAplicar />)
    await simular()
    fireEvent.click(await screen.findByRole('button', { name: 'Aplicar 2 precios' }))
    fireEvent.click(await screen.findByRole('button', { name: 'Aplicar' }))
    expect(await screen.findByText(/No se aplicó nada: simulá de nuevo/)).toBeInTheDocument()
    expect(screen.queryByRole('heading', { name: 'Revisar antes de aplicar' })).not.toBeInTheDocument()
  })

  it('más de 5.000 productos: avisa el tope y no hay vista para aplicar', async () => {
    mocks.rpc.mockResolvedValueOnce({ data: null, error: { code: '54000', message: 'La simulación admite hasta 5.000 productos por vez; elegí un proveedor o una categoría' } })
    render(<SimulacionPrecios puedeAplicar />)
    await simular()
    expect(await screen.findByText(/Hay más de 5\.000 productos/)).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /Aplicar \d+ precios/ })).not.toBeInTheDocument()
  })

  it('sin permiso de edición no ofrece aplicar', async () => {
    render(<SimulacionPrecios puedeAplicar={false} />)
    await simular()
    await screen.findByRole('heading', { name: 'Revisar antes de aplicar' })
    expect(screen.queryByRole('button', { name: /Aplicar \d+ precios/ })).not.toBeInTheDocument()
  })

  it('descartar deja la pantalla sin vista y sin escribir', async () => {
    render(<SimulacionPrecios puedeAplicar />)
    await simular()
    await screen.findByRole('heading', { name: 'Revisar antes de aplicar' })
    fireEvent.click(screen.getByRole('button', { name: 'Descartar' }))
    expect(screen.queryByRole('heading', { name: 'Revisar antes de aplicar' })).not.toBeInTheDocument()
    expect(llamadas('aplicar_actualizacion_precios')).toHaveLength(0)
  })

  it('al cambiar de empresa activa cierra el diálogo, descarta la simulación con aviso y no aplica nada', async () => {
    render(<SimulacionPrecios puedeAplicar />)
    await simular()
    fireEvent.click(await screen.findByRole('button', { name: 'Aplicar 2 precios' }))
    expect(await screen.findByRole('dialog')).toBeInTheDocument()
    act(() => avisarCambioEmpresaActiva())
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    expect(screen.queryByRole('heading', { name: 'Revisar antes de aplicar' })).not.toBeInTheDocument()
    expect(screen.getByText(/Cambiaste de empresa: se descartó la simulación/)).toBeInTheDocument()
    expect(llamadas('aplicar_actualizacion_precios')).toHaveLength(0)
  })
})
