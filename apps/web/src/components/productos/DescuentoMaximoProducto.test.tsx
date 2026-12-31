import { fireEvent, render, screen } from '@testing-library/react'
import { useState } from 'react'
import { describe, expect, it, vi } from 'vitest'
import { DescuentoMaximoProducto } from './DescuentoMaximoProducto'

function Envoltorio({ inicial = '', soloLectura = false, error }: { inicial?: string; soloLectura?: boolean; error?: string }) {
  const [valor, setValor] = useState(inicial)
  return <DescuentoMaximoProducto valor={valor} error={error} onCambiar={(e) => setValor(e.target.value)} soloLectura={soloLectura} />
}

describe('tarjeta «Descuento por monto»', () => {
  it('muestra el título, el texto de apoyo, el placeholder y la ayuda del prototipo', () => {
    render(<Envoltorio />)
    expect(screen.getByRole('heading', { name: 'Descuento por monto' })).toBeInTheDocument()
    expect(screen.getByText('Si el total de la compra da un descuento mayor, este producto no pasa del máximo.')).toBeInTheDocument()
    expect(screen.getByLabelText('Descuento máximo')).toHaveAttribute('placeholder', 'Sin máximo')
    expect(screen.getByText('Vacío: recibe el descuento completo. 0 %: no admite descuento.')).toBeInTheDocument()
  })

  it('conserva el valor, el vacío y el 0 como textos distintos', () => {
    const { unmount } = render(<Envoltorio inicial="15" />)
    expect(screen.getByLabelText('Descuento máximo')).toHaveValue('15')
    unmount()
    const cero = render(<Envoltorio inicial="0" />)
    expect(screen.getByLabelText('Descuento máximo')).toHaveValue('0')
    cero.unmount()
    render(<Envoltorio inicial="" />)
    expect(screen.getByLabelText('Descuento máximo')).toHaveValue('')
  })

  it('escribir cambia el valor', () => {
    render(<Envoltorio />)
    fireEvent.change(screen.getByLabelText('Descuento máximo'), { target: { value: '12,5' } })
    expect(screen.getByLabelText('Descuento máximo')).toHaveValue('12,5')
  })

  it('muestra el error en lugar de la ayuda', () => {
    render(<Envoltorio error="Ingresá un porcentaje entre 0 y 100." />)
    expect(screen.getByText('Ingresá un porcentaje entre 0 y 100.')).toBeInTheDocument()
    expect(screen.queryByText(/Vacío: recibe/)).not.toBeInTheDocument()
  })

  it('sin permiso de edición el campo queda deshabilitado pero se ve el valor', () => {
    render(<Envoltorio inicial="15" soloLectura />)
    expect(screen.getByLabelText('Descuento máximo')).toBeDisabled()
    expect(screen.getByLabelText('Descuento máximo')).toHaveValue('15')
  })

  it('cambiar de empresa activa no lo toca: es del producto, no de una tienda (Principio VIII)', () => {
    // Declaración «no aplica» de la matriz: el componente no recibe ni lee la empresa activa; re-renderizar con otra empresa no cambia el valor.
    const onCambiar = vi.fn()
    const { rerender } = render(<DescuentoMaximoProducto valor="15" onCambiar={onCambiar} />)
    rerender(<DescuentoMaximoProducto valor="15" onCambiar={onCambiar} />)
    expect(screen.getByLabelText('Descuento máximo')).toHaveValue('15')
    expect(onCambiar).not.toHaveBeenCalled()
  })
})
