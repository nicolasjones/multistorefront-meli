import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { DialogoConceptosEscala } from './DialogoConceptosEscala'
import type { ConceptoEscala } from '../../lib/conceptosEscala'

const caja: ConceptoEscala = { id: 'c-1', nombre: 'Caja', unidades: 10, descuentoPct: 10, enUso: 0 }
const pack: ConceptoEscala = { id: 'c-2', nombre: 'Pack', unidades: 5, descuentoPct: 2.5, enUso: 3 }

function montar(sobrescribir: Partial<Parameters<typeof DialogoConceptosEscala>[0]> = {}) {
  const props = {
    open: true,
    onCerrar: vi.fn(),
    conceptos: [pack, caja],
    soloLectura: false,
    cargando: false,
    hayError: false,
    escribiendo: false,
    onReintentar: vi.fn(),
    onGuardar: vi.fn().mockResolvedValue({ ok: true }),
    onEliminar: vi.fn().mockResolvedValue({ ok: true }),
    ...sobrescribir,
  }
  const resultado = render(<DialogoConceptosEscala {...props} />)
  return { props, ...resultado }
}

describe('DialogoConceptosEscala (F-PRE-26)', () => {
  beforeEach(() => vi.clearAllMocks())

  it('lista los conceptos con nombre, unidades y % general', () => {
    montar()
    expect(screen.getByRole('dialog', { name: 'Conceptos de escala' })).toBeInTheDocument()
    expect(screen.getByLabelText('Nombre de Caja')).toHaveValue('Caja')
    expect(screen.getByLabelText('Unidades de Caja')).toHaveValue('10')
    expect(screen.getByLabelText('Porcentaje general de Pack')).toHaveValue('2,5')
  })

  it('un concepto en uso tiene «Eliminar» deshabilitado con su motivo, y uno sin uso no', () => {
    montar()
    expect(screen.getByRole('button', { name: 'Eliminar Pack' })).toBeDisabled()
    expect(screen.getByText(/Lo usan 3 productos: no se puede eliminar\./)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Eliminar Caja' })).toBeEnabled()
  })

  it('un concepto en uso no deja cambiar unidades ni %, solo el nombre', () => {
    montar()
    expect(screen.getByLabelText('Unidades de Pack')).toBeDisabled()
    expect(screen.getByLabelText('Porcentaje general de Pack')).toBeDisabled()
    expect(screen.getByLabelText('Nombre de Pack')).toBeEnabled()
  })

  it('agrega un concepto válido y limpia la fila de alta', async () => {
    const { props } = montar()
    fireEvent.change(screen.getByLabelText('Nombre del concepto nuevo'), { target: { value: '  Bulto ' } })
    fireEvent.change(screen.getByLabelText('Unidades del concepto nuevo'), { target: { value: '50' } })
    fireEvent.change(screen.getByLabelText('Porcentaje general del concepto nuevo'), { target: { value: '20,5' } })
    fireEvent.click(screen.getByRole('button', { name: 'Agregar' }))
    expect(props.onGuardar).toHaveBeenCalledWith(null, { nombre: 'Bulto', unidades: 50, descuentoPct: 20.5 })
    await waitFor(() => expect(screen.getByLabelText('Nombre del concepto nuevo')).toHaveValue(''))
  })

  it.each([
    ['nombre repetido sin distinguir mayúsculas', ' caja ', '12', '5', 'Ya existe un concepto con ese nombre.'],
    ['una sola unidad', 'Uno', '1', '5', 'Las unidades tienen que ser 2 o más.'],
    ['100 %', 'Cien', '5', '100', 'El descuento tiene que ser de 0 a menos de 100 %.'],
    ['nombre vacío', '  ', '5', '5', 'Escribí un nombre para el concepto.'],
  ])('rechaza %s sin llamar al servidor', async (_caso, nombre, unidades, pct, mensaje) => {
    const { props } = montar()
    fireEvent.change(screen.getByLabelText('Nombre del concepto nuevo'), { target: { value: nombre } })
    fireEvent.change(screen.getByLabelText('Unidades del concepto nuevo'), { target: { value: unidades } })
    fireEvent.change(screen.getByLabelText('Porcentaje general del concepto nuevo'), { target: { value: pct } })
    fireEvent.click(screen.getByRole('button', { name: 'Agregar' }))
    expect(await screen.findByRole('alert')).toHaveTextContent(mensaje)
    expect(props.onGuardar).not.toHaveBeenCalled()
  })

  it('muestra el error del servidor y conserva lo escrito', async () => {
    const { props } = montar({ onGuardar: vi.fn().mockResolvedValue({ ok: false, mensaje: 'Ya existe un concepto con ese nombre.' }) })
    fireEvent.change(screen.getByLabelText('Nombre del concepto nuevo'), { target: { value: 'Nuevo' } })
    fireEvent.change(screen.getByLabelText('Unidades del concepto nuevo'), { target: { value: '12' } })
    fireEvent.change(screen.getByLabelText('Porcentaje general del concepto nuevo'), { target: { value: '5' } })
    fireEvent.click(screen.getByRole('button', { name: 'Agregar' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Ya existe un concepto con ese nombre.')
    expect(props.onGuardar).toHaveBeenCalledTimes(1)
    expect(screen.getByLabelText('Nombre del concepto nuevo')).toHaveValue('Nuevo')
  })

  it('edita un concepto sin uso: «Aplicar» aparece solo con cambios y guarda con su id', async () => {
    const { props } = montar()
    expect(screen.queryByRole('button', { name: 'Aplicar cambios de Caja' })).not.toBeInTheDocument()
    const pctCaja = screen.getByLabelText('Porcentaje general de Caja')
    fireEvent.change(pctCaja, { target: { value: '15' } })
    fireEvent.click(screen.getByRole('button', { name: 'Aplicar cambios de Caja' }))
    expect(props.onGuardar).toHaveBeenCalledWith('c-1', { nombre: 'Caja', unidades: 10, descuentoPct: 15 })
  })

  it('elimina un concepto sin uso', async () => {
    const { props } = montar()
    fireEvent.click(screen.getByRole('button', { name: 'Eliminar Caja' }))
    expect(props.onEliminar).toHaveBeenCalledWith('c-1')
  })

  it('solo lectura: ve todo y no tiene botones ni campos de alta (CA-DQ-5)', () => {
    montar({ soloLectura: true })
    expect(screen.getByLabelText('Nombre de Caja')).toBeDisabled()
    expect(screen.queryByRole('button', { name: /Eliminar|Aplicar|Agregar/ })).not.toBeInTheDocument()
    expect(screen.queryByLabelText('Nombre del concepto nuevo')).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Listo' })).toBeInTheDocument()
  })

  it('con error de lectura ofrece reintentar', async () => {
    const { props } = montar({ hayError: true, conceptos: [] })
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Reintentar' }))
    expect(props.onReintentar).toHaveBeenCalled()
  })

  it('«Listo» cierra el diálogo', async () => {
    const { props } = montar()
    fireEvent.click(screen.getByRole('button', { name: 'Listo' }))
    expect(props.onCerrar).toHaveBeenCalled()
  })

  it('cambiar la empresa activa no cierra el diálogo ni pierde lo escrito: no depende de la empresa', async () => {
    const { rerender, props } = montar()
    fireEvent.change(screen.getByLabelText('Nombre del concepto nuevo'), { target: { value: 'Pendiente' } })
    // La barra superior cambia la empresa: el diálogo no recibe la empresa y el padre vuelve a renderizarlo igual.
    rerender(<DialogoConceptosEscala {...props} />)
    expect(screen.getByRole('dialog', { name: 'Conceptos de escala' })).toBeInTheDocument()
    expect(screen.getByLabelText('Nombre del concepto nuevo')).toHaveValue('Pendiente')
    expect(props.onCerrar).not.toHaveBeenCalled()
  })
})
