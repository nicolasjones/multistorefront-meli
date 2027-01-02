import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { avisarCambioEmpresaActiva } from '../../lib/cambioEmpresaActiva'

const mocks = vi.hoisted(() => ({ rpc: vi.fn() }))
vi.mock('../../lib/supabase', () => ({ supabaseClient: { rpc: mocks.rpc } }))
vi.mock('./SimularCostos', () => ({ SimularCostos: () => <label>Cambio del costo<input /></label> }))
vi.mock('./ImportarLista', () => ({ ImportarLista: () => <h2>Importar lista del proveedor</h2> }))
vi.mock('./HistorialPrecios', () => ({ HistorialPrecios: () => <h2>Historial de costos y precios</h2> }))

import { VistaPreciosCalculados } from './VistaPreciosCalculados'

const FILAS = [
  { categoria_id: 'c1', nombre: 'Joysticks', padre_id: null, margen_pct: '30.00', productos_calculados: 2 },
  { categoria_id: 'c2', nombre: 'Cableados', padre_id: 'c1', margen_pct: null, productos_calculados: 1 },
]

describe('VistaPreciosCalculados · Margen por categoría', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.spyOn(console, 'error').mockImplementation(() => undefined)
    mocks.rpc.mockImplementation(async (nombre: string) => (nombre === 'listar_margenes_categoria' ? { data: FILAS, error: null } : { data: {}, error: null }))
  })

  it('ofrece las vistas Márgenes, Simular aumento, Importar lista e Historial', async () => {
    render(<VistaPreciosCalculados puedeEditar />)
    expect(await screen.findByRole('button', { name: 'Márgenes' })).toHaveAttribute('aria-pressed', 'true')
    expect(screen.getByRole('button', { name: 'Simular aumento' })).toHaveAttribute('aria-pressed', 'false')
    fireEvent.click(screen.getByRole('button', { name: 'Importar lista' }))
    expect(await screen.findByRole('heading', { name: 'Importar lista del proveedor' })).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Historial' }))
    expect(await screen.findByRole('heading', { name: 'Historial de costos y precios' })).toBeInTheDocument()
    expect(screen.getAllByText(/Nada cambia sin revisar y aceptar/)).toHaveLength(1)
  })

  it('«Nada cambia sin revisar y aceptar» acompaña también a la vista Simular aumento', async () => {
    render(<VistaPreciosCalculados puedeEditar />)
    fireEvent.click(await screen.findByRole('button', { name: 'Simular aumento' }))
    expect(await screen.findByLabelText('Cambio del costo')).toBeInTheDocument()
    expect(screen.getAllByText(/Nada cambia sin revisar y aceptar/)).toHaveLength(1)
  })

  it('lista las categorías con su margen y aclara que ningún precio cambia', async () => {
    render(<VistaPreciosCalculados puedeEditar />)
    expect(await screen.findByLabelText('Margen de Joysticks')).toHaveValue('30')
    expect(screen.getByLabelText('Margen de Cableados')).toHaveValue('')
    expect(screen.getByText(/Nada cambia sin revisar y aceptar/)).toBeInTheDocument()
  })

  it('guarda el margen de una categoría y avisa que ningún precio cambió', async () => {
    render(<VistaPreciosCalculados puedeEditar />)
    fireEvent.change(await screen.findByLabelText('Margen de Cableados'), { target: { value: '12,5' } })
    fireEvent.click(screen.getByRole('button', { name: 'Guardar margen de Cableados' }))
    await waitFor(() => expect(mocks.rpc).toHaveBeenCalledWith('guardar_margen_categoria', { p_categoria: 'c2', p_margen: 12.5 }))
    expect(await screen.findByText(/Margen de Cableados guardado. Ningún precio cambió./)).toBeInTheDocument()
  })

  it('vaciar el campo quita el margen', async () => {
    render(<VistaPreciosCalculados puedeEditar />)
    fireEvent.change(await screen.findByLabelText('Margen de Joysticks'), { target: { value: '' } })
    fireEvent.click(screen.getByRole('button', { name: 'Guardar margen de Joysticks' }))
    await waitFor(() => expect(mocks.rpc).toHaveBeenCalledWith('guardar_margen_categoria', { p_categoria: 'c1', p_margen: null }))
  })

  it('rechaza un margen fuera de rango sin llamar al servidor', async () => {
    render(<VistaPreciosCalculados puedeEditar />)
    fireEvent.change(await screen.findByLabelText('Margen de Joysticks'), { target: { value: '1500' } })
    fireEvent.click(screen.getByRole('button', { name: 'Guardar margen de Joysticks' }))
    expect(await screen.findByText('Ingresá un margen de 0 a 1000.')).toBeInTheDocument()
    expect(mocks.rpc).not.toHaveBeenCalledWith('guardar_margen_categoria', expect.anything())
  })

  it('solo lectura: sin botones de guardar y campos deshabilitados', async () => {
    render(<VistaPreciosCalculados puedeEditar={false} />)
    expect(await screen.findByLabelText('Margen de Joysticks')).toBeDisabled()
    expect(screen.queryByRole('button', { name: /Guardar margen/ })).not.toBeInTheDocument()
  })

  it('si falla la carga ofrece reintentar', async () => {
    mocks.rpc.mockResolvedValueOnce({ data: null, error: { code: '42501', message: 'x' } })
    render(<VistaPreciosCalculados puedeEditar />)
    fireEvent.click(await screen.findByRole('button', { name: 'Reintentar' }))
    expect(await screen.findByLabelText('Margen de Joysticks')).toBeInTheDocument()
  })

  it('al cambiar de empresa activa recarga los márgenes y descarta lo que se estaba escribiendo', async () => {
    render(<VistaPreciosCalculados puedeEditar />)
    fireEvent.change(await screen.findByLabelText('Margen de Cableados'), { target: { value: '99' } })
    const antes = mocks.rpc.mock.calls.filter(([n]) => n === 'listar_margenes_categoria').length
    act(() => avisarCambioEmpresaActiva())
    await waitFor(() => expect(mocks.rpc.mock.calls.filter(([n]) => n === 'listar_margenes_categoria').length).toBe(antes + 1))
    expect(await screen.findByLabelText('Margen de Cableados')).toHaveValue('')
  })
})
