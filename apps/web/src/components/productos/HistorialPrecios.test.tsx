import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { avisarCambioEmpresaActiva } from '../../lib/cambioEmpresaActiva'

const mocks = vi.hoisted(() => ({ rpc: vi.fn() }))
vi.mock('../../lib/supabase', () => ({ supabaseClient: { rpc: mocks.rpc } }))
vi.mock('../../hooks/useProveedoresBasico', () => ({
  useProveedoresBasico: () => ({ proveedores: [{ id: 'prov1', razon_social: 'Proveedor Blue', activo: true }], cargando: false, hayError: false, recargar: vi.fn() }),
}))

import { HistorialPrecios } from './HistorialPrecios'

const cambio = (id: string, extra: Record<string, unknown> = {}) => ({
  id, creado_en: `2027-01-0${id}T12:00:00Z`, producto_id: 'p1', producto_nombre: `Producto ${id}`, sku: 'S1', moneda: 'USD', proveedor_id: 'prov1',
  proveedor_nombre: 'Proveedor Blue', campo: 'costo', valor_anterior: 10, valor_nuevo: 12.5, origen: 'excel', usuario: 'Ana Administradora', ...extra,
})
const llamadas = () => mocks.rpc.mock.calls.filter(([n]) => n === 'listar_historial_precios')

describe('HistorialPrecios · historial de costos y precios (F-PRE-21)', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.spyOn(console, 'error').mockImplementation(() => undefined)
    mocks.rpc.mockImplementation(async (_nombre: string, args: { p_cursor: unknown }) => (args.p_cursor === null
      ? { data: { total: 3, hay_mas: true, filas: [cambio('3'), cambio('2', { campo: 'precio', valor_anterior: null, origen: 'ficha', usuario: 'Usuario eliminado' })] }, error: null }
      : { data: { total: 3, hay_mas: false, filas: [cambio('1', { origen: 'simulacion' })] }, error: null }))
  })

  it('lista Fecha, Producto, Proveedor, Qué cambió, Origen y Quién del más reciente al más antiguo', async () => {
    render(<HistorialPrecios />)
    const tabla = await screen.findByRole('table', { name: 'Historial de costos y precios' })
    for (const encabezado of ['Fecha', 'Producto', 'Proveedor', 'Qué cambió', 'Origen', 'Quién']) expect(within(tabla).getByRole('columnheader', { name: encabezado })).toBeInTheDocument()
    expect(within(tabla).getByText('Costo: 10,00 USD → 12,50 USD')).toBeInTheDocument()
    expect(within(tabla).getByText('Precio: — → 12,50 USD')).toBeInTheDocument()
    expect(within(tabla).getByText('Excel')).toBeInTheDocument()
    expect(within(tabla).getByText('Usuario eliminado')).toBeInTheDocument()
    expect(screen.getByText('Mostrando 2 de 3')).toBeInTheDocument()
  })

  it('«Cargar más» suma la tanda siguiente con el cursor de la última fila y sin repetir', async () => {
    render(<HistorialPrecios />)
    fireEvent.click(await screen.findByRole('button', { name: /Cargar más/ }))
    await waitFor(() => expect(llamadas()).toHaveLength(2))
    expect(llamadas()[1][1].p_cursor).toEqual({ creado_en: '2027-01-02T12:00:00Z', id: '2' })
    expect(await screen.findByText('Producto 1')).toBeInTheDocument()
    expect(screen.getByText('Mostrando 3 de 3')).toBeInTheDocument()
  })

  it('filtrar por proveedor o buscar reinicia la lista desde el principio', async () => {
    render(<HistorialPrecios />)
    await screen.findByRole('table', { name: 'Historial de costos y precios' })
    fireEvent.mouseDown(screen.getByLabelText('Proveedor'))
    fireEvent.click(await screen.findByRole('option', { name: 'Proveedor Blue' }))
    await waitFor(() => expect(llamadas().at(-1)?.[1]).toEqual({ p_proveedor: 'prov1', p_busqueda: null, p_cursor: null }))
    fireEvent.change(screen.getByLabelText('Buscar producto'), { target: { value: 'joystick' } })
    await waitFor(() => expect(llamadas().at(-1)?.[1]).toEqual({ p_proveedor: 'prov1', p_busqueda: 'joystick', p_cursor: null }))
  })

  it('sin cambios registrados lo dice', async () => {
    mocks.rpc.mockResolvedValue({ data: { total: 0, hay_mas: false, filas: [] }, error: null })
    render(<HistorialPrecios />)
    expect(await screen.findByText('Todavía no hay cambios registrados.')).toBeInTheDocument()
  })

  it('sin permiso de Rentabilidad avisa y no muestra datos', async () => {
    mocks.rpc.mockResolvedValue({ data: null, error: { code: '42501', message: 'Tu rol no puede ver el historial' } })
    render(<HistorialPrecios />)
    expect(await screen.findByText(/Tu rol no puede ver el historial/)).toBeInTheDocument()
  })

  it('un error de lectura ofrece reintentar', async () => {
    mocks.rpc.mockResolvedValueOnce({ data: null, error: { code: '57014', message: 'timeout' } })
    render(<HistorialPrecios />)
    fireEvent.click(await screen.findByRole('button', { name: /Reintentar/ }))
    expect(await screen.findByRole('table', { name: 'Historial de costos y precios' })).toBeInTheDocument()
  })

  it('al cambiar de empresa activa vuelve a cargar desde la primera tanda', async () => {
    render(<HistorialPrecios />)
    fireEvent.click(await screen.findByRole('button', { name: /Cargar más/ }))
    await screen.findByText('Producto 1')
    act(() => avisarCambioEmpresaActiva())
    await waitFor(() => expect(llamadas().at(-1)?.[1].p_cursor).toBeNull())
    await waitFor(() => expect(screen.queryByText('Producto 1')).not.toBeInTheDocument())
  })
})
