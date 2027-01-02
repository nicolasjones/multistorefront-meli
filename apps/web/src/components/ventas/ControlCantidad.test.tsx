import { fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { ControlCantidad } from './ControlCantidad'

const montar = (cantidad = 2, onCambiar = vi.fn()) => {
  render(<ControlCantidad cantidad={cantidad} producto="Joystick" onCambiar={onCambiar} />)
  return onCambiar
}

describe('ControlCantidad', () => {
  it('«+» y «−» mandan un cambio relativo, aunque se toquen dos veces seguidas', () => {
    const onCambiar = montar()
    fireEvent.click(screen.getByRole('button', { name: 'Sumar uno a Joystick' }))
    fireEvent.click(screen.getByRole('button', { name: 'Sumar uno a Joystick' }))
    fireEvent.click(screen.getByRole('button', { name: 'Restar uno a Joystick' }))
    expect(onCambiar.mock.calls).toEqual([[{ delta: 1 }], [{ delta: 1 }], [{ delta: -1 }]])
  })

  it('Enter y blur seguidos guardan una sola vez', () => {
    const onCambiar = montar()
    const campo = screen.getByRole('textbox', { name: 'Cantidad' })
    fireEvent.change(campo, { target: { value: '5' } })
    fireEvent.keyDown(campo, { key: 'Enter' })
    fireEvent.blur(campo)
    expect(onCambiar).toHaveBeenCalledTimes(1)
    expect(onCambiar).toHaveBeenCalledWith({ cantidad: 5 })
  })

  it('con cantidad 1 «−» está deshabilitado y en el máximo «+» también', () => {
    montar(1)
    expect((screen.getByRole('button', { name: 'Restar uno a Joystick' }) as HTMLButtonElement).disabled).toBe(true)
  })

  it('en 9.999.999 «+» está deshabilitado', () => {
    montar(9_999_999)
    const mas = screen.getByRole('button', { name: 'Sumar uno a Joystick' }) as HTMLButtonElement
    expect(mas.disabled).toBe(true)
  })
})
