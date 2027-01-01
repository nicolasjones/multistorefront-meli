import { fireEvent, render, screen } from '@testing-library/react'
import { useState } from 'react'
import { describe, expect, it } from 'vitest'
import { MargenMinimoProducto } from './MargenMinimoProducto'

function Envoltorio({ inicial = '', soloLectura = false, error }: { inicial?: string; soloLectura?: boolean; error?: string }) {
  const [valor, setValor] = useState(inicial)
  return <MargenMinimoProducto valor={valor} error={error} onCambiar={(e) => setValor(e.target.value)} soloLectura={soloLectura} />
}

describe('campo «Margen mínimo» del producto', () => {
  it('muestra la etiqueta, el placeholder y una ayuda que distingue «sobre el costo» de «sobre el precio»', () => {
    render(<Envoltorio />)
    const campo = screen.getByLabelText('Margen mínimo')
    expect(campo).toHaveAttribute('placeholder', 'Rige el de la empresa')
    // Con la etiqueta arriba el placeholder se ve aunque el campo esté vacío.
    expect(screen.getByText('Margen mínimo', { selector: 'label' })).toHaveAttribute('data-shrink', 'true')
    expect(screen.getByText(/sobre el costo, no sobre el precio/)).toBeInTheDocument()
    expect(screen.getByText(/Vacío: rige el mínimo de cada empresa\. 0 %: no vender bajo el costo\./)).toBeInTheDocument()
  })

  it('conserva el valor, el vacío y el 0 como textos distintos', () => {
    const { unmount } = render(<Envoltorio inicial="30" />)
    expect(screen.getByLabelText('Margen mínimo')).toHaveValue('30')
    unmount()
    const cero = render(<Envoltorio inicial="0" />)
    expect(screen.getByLabelText('Margen mínimo')).toHaveValue('0')
    cero.unmount()
    render(<Envoltorio inicial="" />)
    expect(screen.getByLabelText('Margen mínimo')).toHaveValue('')
  })

  it('escribe con coma decimal', () => {
    render(<Envoltorio />)
    fireEvent.change(screen.getByLabelText('Margen mínimo'), { target: { value: '12,5' } })
    expect(screen.getByLabelText('Margen mínimo')).toHaveValue('12,5')
  })

  it('el error reemplaza a la ayuda', () => {
    render(<Envoltorio error="Ingresá un porcentaje de 0 o más." />)
    expect(screen.getByText('Ingresá un porcentaje de 0 o más.')).toBeInTheDocument()
    expect(screen.queryByText(/sobre el costo/)).not.toBeInTheDocument()
  })

  it('sin permiso de edición queda deshabilitado pero se ve el valor', () => {
    render(<Envoltorio inicial="30" soloLectura />)
    expect(screen.getByLabelText('Margen mínimo')).toBeDisabled()
    expect(screen.getByLabelText('Margen mínimo')).toHaveValue('30')
  })
})
