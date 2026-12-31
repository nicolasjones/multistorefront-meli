import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({ rpc: vi.fn(), useEscalasProducto: vi.fn(), useConceptosEscala: vi.fn(), recargar: vi.fn(), recargarConceptos: vi.fn() }))
vi.mock('../../lib/supabase', () => ({ supabaseClient: { rpc: mocks.rpc } }))
vi.mock('../../hooks/useEscalasProducto', () => ({ useEscalasProducto: mocks.useEscalasProducto }))
vi.mock('../../hooks/useConceptosEscala', () => ({ useConceptosEscala: mocks.useConceptosEscala }))

import { EscalasCantidad } from './EscalasCantidad'

const CONCEPTOS = [
  { id: 'c-pack', nombre: 'Pack', unidades: 5, descuentoPct: 5, enUso: 1 },
  { id: 'c-caja', nombre: 'Caja', unidades: 10, descuentoPct: 10, enUso: 0 },
  { id: 'c-bulto', nombre: 'Bulto', unidades: 50, descuentoPct: 20, enUso: 0 },
]
const PACK = { conceptoId: 'c-pack', concepto: 'Pack', unidadesGeneral: 5, descuentoGeneral: 5, unidades: '', descuento: '' }
const CAJA_PROPIA = { conceptoId: 'c-caja', concepto: 'Caja', unidadesGeneral: 10, descuentoGeneral: 10, unidades: '12', descuento: '15' }

const cargar = (escalas: unknown[], extra: Record<string, unknown> = {}) =>
  mocks.useEscalasProducto.mockReturnValue({ datos: { version: 'v1', escalas }, cargando: false, hayError: false, recargar: mocks.recargar, ...extra })

const dibujar = (props: Partial<React.ComponentProps<typeof EscalasCantidad>> = {}) =>
  render(<EscalasCantidad productoId="p-1" moneda="ARS" precioLista="1000" costo={null} cotizacion={null} soloLectura={false} {...props} />)

describe('EscalasCantidad (F-PRE-27)', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.recargar.mockResolvedValue(undefined)
    mocks.rpc.mockResolvedValue({ data: 'v2', error: null })
    mocks.useConceptosEscala.mockReturnValue({ conceptos: CONCEPTOS, cargando: false, hayError: false, escribiendo: false, recargar: mocks.recargarConceptos, guardar: vi.fn(), eliminar: vi.fn() })
    cargar([PACK, CAJA_PROPIA])
  })

  it('lista concepto, desde unidades, descuento y precio c/u sobre el precio de lista, con general o propio', () => {
    dibujar()
    expect(screen.getByRole('heading', { name: 'Descuentos por cantidad' })).toBeInTheDocument()
    const filas = screen.getAllByRole('row').slice(1)
    expect(filas).toHaveLength(2)
    expect(within(filas[0]).getByText('$ 950')).toBeInTheDocument()
    expect(within(filas[0]).getAllByText('General')).toHaveLength(2)
    expect(within(filas[1]).getByText('$ 850')).toBeInTheDocument()
    expect(within(filas[1]).getByText('Propio (general: 10)')).toBeInTheDocument()
    expect(within(filas[1]).getByText('Propio (general: 10 %)')).toBeInTheDocument()
  })

  it('con «Descuento máximo» menor al de la escala, el precio c/u usa el máximo y la fila marca «Frenado por el máximo»', () => {
    dibujar({ descuentoMaximo: 8 })
    const filas = screen.getAllByRole('row').slice(1)
    expect(within(filas[0]).getByText('$ 950')).toBeInTheDocument()
    expect(within(filas[0]).queryByText(/Frenado por el máximo/)).not.toBeInTheDocument()
    expect(within(filas[1]).getByText('$ 920')).toBeInTheDocument()
    expect(within(filas[1]).getByText('Frenado por el máximo (8 %)')).toBeInTheDocument()
  })

  it('cambiar el concepto de una fila nueva no la remonta (conserva el foco) y cerrar «Conceptos…» con filas sin guardar no las descarta', () => {
    dibujar()
    fireEvent.click(screen.getByRole('button', { name: '+ Agregar escala' }))
    const antes = screen.getAllByRole('row').slice(1)[2]
    fireEvent.mouseDown(within(antes).getByRole('combobox'))
    fireEvent.click(screen.getByRole('option', { name: /Bulto/ }))
    expect(screen.getAllByRole('row').slice(1)[2]).toBe(antes)
    mocks.recargar.mockClear()
    fireEvent.click(screen.getByRole('button', { name: /Conceptos/ }))
    fireEvent.click(screen.getByRole('button', { name: /Cerrar/ }))
    expect(mocks.recargar).not.toHaveBeenCalled()
    expect(screen.getAllByRole('row').slice(1)).toHaveLength(3)
  })

  it('«+ Agregar escala» suma una fila donde el concepto se elige de la lista y solo ofrece los no usados', () => {
    dibujar()
    fireEvent.click(screen.getByRole('button', { name: '+ Agregar escala' }))
    const filas = screen.getAllByRole('row').slice(1)
    expect(filas).toHaveLength(3)
    fireEvent.mouseDown(within(filas[2]).getByRole('combobox'))
    const opciones = screen.getAllByRole('option').map((o) => o.textContent)
    expect(opciones).toContain('Bulto')
    expect(opciones).not.toContain('Pack')
    expect(opciones).not.toContain('Caja')
  })

  it('sin elegir el concepto no guarda y muestra el error del prototipo', () => {
    dibujar()
    fireEvent.click(screen.getByRole('button', { name: '+ Agregar escala' }))
    fireEvent.click(screen.getByRole('button', { name: 'Guardar escalas' }))
    expect(screen.getByText('Elegí el concepto en todas las escalas')).toBeInTheDocument()
    expect(mocks.rpc).not.toHaveBeenCalled()
  })

  it('unidades repetidas o menores a 2 no se guardan', () => {
    dibujar()
    const [unidadesPack] = screen.getAllByLabelText('Desde unidades')
    fireEvent.change(unidadesPack, { target: { value: '12' } })
    fireEvent.click(screen.getByRole('button', { name: 'Guardar escalas' }))
    expect(screen.getAllByText('Las unidades tienen que ser 2 o más y no repetirse').length).toBeGreaterThan(0)
    expect(mocks.rpc).not.toHaveBeenCalled()
    fireEvent.change(unidadesPack, { target: { value: '1' } })
    fireEvent.click(screen.getByRole('button', { name: 'Guardar escalas' }))
    expect(mocks.rpc).not.toHaveBeenCalled()
  })

  it('guarda todo junto con la versión que se vio, vacío = general, y recarga', async () => {
    dibujar()
    fireEvent.change(screen.getAllByLabelText('Descuento %')[0], { target: { value: '7,5' } })
    expect(screen.getByText('Sin guardar')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Guardar escalas' }))
    await waitFor(() =>
      expect(mocks.rpc).toHaveBeenCalledWith('guardar_escalas_producto', {
        p_producto: 'p-1',
        p_version: 'v1',
        p_escalas: [
          { concepto_id: 'c-pack', unidades: null, descuento_pct: '7.5' },
          { concepto_id: 'c-caja', unidades: '12', descuento_pct: '15' },
        ],
      }),
    )
    await waitFor(() => expect(mocks.recargar).toHaveBeenCalled())
    expect(await screen.findByText('Escalas guardadas')).toBeInTheDocument()
  })

  it('vaciar un valor propio vuelve al general; quitar una fila la elimina del envío', async () => {
    dibujar()
    fireEvent.change(screen.getAllByLabelText('Descuento %')[1], { target: { value: '' } })
    fireEvent.click(screen.getByRole('button', { name: 'Eliminar escala Pack' }))
    fireEvent.click(screen.getByRole('button', { name: 'Guardar escalas' }))
    await waitFor(() =>
      expect(mocks.rpc).toHaveBeenCalledWith('guardar_escalas_producto', {
        p_producto: 'p-1',
        p_version: 'v1',
        p_escalas: [{ concepto_id: 'c-caja', unidades: '12', descuento_pct: null }],
      }),
    )
  })

  it('si otra persona cambió las escalas (40001) recarga las vigentes y avisa sin perder el aviso', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined)
    mocks.rpc.mockResolvedValue({ data: null, error: { code: '40001', message: 'x' } })
    dibujar()
    fireEvent.change(screen.getAllByLabelText('Descuento %')[0], { target: { value: '6' } })
    fireEvent.click(screen.getByRole('button', { name: 'Guardar escalas' }))
    expect(await screen.findByText(/Las escalas cambiaron mientras las editabas/)).toBeInTheDocument()
    expect(mocks.recargar).toHaveBeenCalled()
  })

  it('un error del servidor no se traga: muestra un mensaje en castellano sin el texto crudo', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined)
    mocks.rpc.mockResolvedValue({ data: null, error: { code: 'XX000', message: 'detalle interno' } })
    dibujar()
    fireEvent.change(screen.getAllByLabelText('Descuento %')[0], { target: { value: '6' } })
    fireEvent.click(screen.getByRole('button', { name: 'Guardar escalas' }))
    expect(await screen.findByText('No pudimos guardar las escalas. Probá de nuevo.')).toBeInTheDocument()
    expect(screen.queryByText(/detalle interno/)).not.toBeInTheDocument()
  })

  it('solo lectura: ve las escalas y el precio c/u pero no puede editar, agregar, quitar ni guardar', () => {
    dibujar({ soloLectura: true })
    expect(screen.getByText('$ 950')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: '+ Agregar escala' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Guardar escalas' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /Eliminar escala/ })).not.toBeInTheDocument()
    for (const campo of screen.getAllByLabelText('Descuento %')) expect(campo).toBeDisabled()
  })

  it('la nota de costo solo aparece para quien ya ve costos y cuando el precio c/u queda debajo', () => {
    dibujar({ costo: '900' })
    expect(screen.getAllByText('Queda debajo del costo')).toHaveLength(1)
  })

  it('sin permiso de costos no hay nota ni se calcula nada con el costo', () => {
    dibujar({ costo: null })
    expect(screen.queryByText('Queda debajo del costo')).not.toBeInTheDocument()
  })

  it('sin escalas explica que se vende al precio de lista', () => {
    cargar([])
    dibujar()
    expect(screen.getByText(/se vende al precio de lista/)).toBeInTheDocument()
  })

  it('cargando y error con reintento usan los estados compartidos', () => {
    mocks.useEscalasProducto.mockReturnValue({ datos: null, cargando: true, hayError: false, recargar: mocks.recargar })
    const { unmount } = dibujar()
    expect(screen.getByRole('status')).toBeInTheDocument()
    unmount()
    mocks.useEscalasProducto.mockReturnValue({ datos: null, cargando: false, hayError: true, recargar: mocks.recargar })
    dibujar()
    fireEvent.click(screen.getByRole('button', { name: 'Reintentar' }))
    expect(mocks.recargar).toHaveBeenCalled()
  })

  it('el precio c/u acompaña a un cambio de precio de lista sin tocar la base (cambia al editar la ficha)', () => {
    const { rerender } = dibujar()
    expect(screen.getByText('$ 950')).toBeInTheDocument()
    rerender(<EscalasCantidad productoId="p-1" moneda="ARS" precioLista="2000" costo={null} cotizacion={null} soloLectura={false} />)
    expect(screen.getByText('$ 1.900')).toBeInTheDocument()
    expect(mocks.rpc).not.toHaveBeenCalled()
  })
})
