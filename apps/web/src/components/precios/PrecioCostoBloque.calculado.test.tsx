import { fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
const mocks = vi.hoisted(() => ({ nivel: vi.fn() }))
vi.mock('../../hooks/useNivelSeccion', () => ({ useNivelSeccion: () => ({ nivel: mocks.nivel(), isLoading: false, error: false }) }))

import { MemoryRouter } from 'react-router'
import type { CalculoFormulario, VistaPrevia } from '../../lib/precioCalculado'
import { PrecioCostoBloque } from './PrecioCostoBloque'

const CALCULADO: CalculoFormulario = { modo: 'calculado', descuento_compra_pct: '', gastos_adicionales: '', margen_pct: '45' }
const VISTA: VistaPrevia = { calculable: true, motivo: null, precio: 19.3, precio_pesos: 29142.25, moneda: 'USD', costo: 13.31, dolar: 1510, descuento: 0, gastos: 0, margen: 45, margen_origen: 'producto' }

const montar = (valor: CalculoFormulario, vista: VistaPrevia | null = VISTA, extra: { error?: string | null } = {}) => {
  const onCambiar = vi.fn()
  render(
    <MemoryRouter>
      <PrecioCostoBloque
        moneda="USD" precioLista="19.3" costo="13.31" onMoneda={vi.fn()} onPrecio={vi.fn()} onCosto={vi.fn()}
        conCosto costoEditable soloLectura={false} cotizacion={{ valor: 1510, fecha: '2026-09-25T15:00:00Z' }} cargandoCotizacion={false} errorCotizacion={false}
        calculo={{ valor, errores: {}, vista, cargando: false, error: extra.error ?? null, onCambiar }}
      />
    </MemoryRouter>,
  )
  return { onCambiar }
}

describe('PrecioCostoBloque con precio calculado', () => {
  it('calculado: muestra el precio de venta que devolvió el servidor, con su detalle, y los campos de descuento, gastos y margen', () => {
    mocks.nivel.mockReturnValue('lectura')
    montar(CALCULADO)
    expect(screen.getByLabelText('Precio de venta (sin IVA)')).toHaveValue('$ 29.142,25')
    expect(screen.getByText(/costo \$ 13,31 · dólar \$ 1\.510 · margen 45 %/)).toBeInTheDocument()
    expect(screen.getByLabelText('Descuento de compra (%)')).toBeInTheDocument()
    expect(screen.getByLabelText('Gastos adicionales ($)')).toBeInTheDocument()
    expect(screen.getByLabelText('Margen de rentabilidad (%)')).toHaveValue('45')
    expect(screen.getByLabelText('Costo original')).toBeInTheDocument()
    expect(screen.queryByLabelText('Precio de lista (sin IVA)')).not.toBeInTheDocument()
    expect(screen.getByLabelText('Prefiero poner el precio yo')).not.toBeChecked()
  })

  it('a mano: vuelve el campo de precio y no hay parámetros', () => {
    mocks.nivel.mockReturnValue('lectura')
    montar({ ...CALCULADO, modo: 'mano' })
    expect(screen.getByLabelText(/Precio de lista \(sin IVA\)/)).toHaveValue('19.3')
    expect(screen.queryByLabelText('Margen de rentabilidad (%)')).not.toBeInTheDocument()
    expect(screen.getByLabelText('Prefiero poner el precio yo')).toBeChecked()
    expect(screen.getByLabelText('Costo')).toBeInTheDocument()
  })

  it('marcar «Prefiero poner el precio yo» pide pasar a mano y desmarcarla pide calcular', () => {
    mocks.nivel.mockReturnValue('lectura')
    const { onCambiar } = montar(CALCULADO)
    fireEvent.click(screen.getByLabelText('Prefiero poner el precio yo'))
    expect(onCambiar).toHaveBeenCalledWith({ modo: 'mano' })
  })

  it('sin margen en ningún lado muestra el motivo del servidor y no un precio', () => {
    mocks.nivel.mockReturnValue('lectura')
    montar({ ...CALCULADO, margen_pct: '' }, { calculable: false, motivo: 'Cargá un margen en el producto o en su categoría' })
    expect(screen.getByLabelText('Precio de venta (sin IVA)')).toHaveValue('—')
    expect(screen.getByText('Cargá un margen en el producto o en su categoría')).toBeInTheDocument()
  })

  it('escribir un margen avisa el cambio', () => {
    mocks.nivel.mockReturnValue('lectura')
    const { onCambiar } = montar(CALCULADO)
    fireEvent.change(screen.getByLabelText('Margen de rentabilidad (%)'), { target: { value: '50' } })
    expect(onCambiar).toHaveBeenCalledWith({ margen_pct: '50' })
  })
})
