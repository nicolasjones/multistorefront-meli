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
    onContarImpacto: vi.fn().mockResolvedValue({ usan: 4, propios: 0, actualizadoEn: 't1' }),
    onListarImpacto: vi.fn().mockResolvedValue([]),
    onAplicarCambio: vi.fn().mockResolvedValue({ ok: true }),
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
    expect(screen.getByRole('button', { name: 'En uso: Pack' })).toBeDisabled()
    expect(screen.getByText(/Lo usan 3 productos: no se puede eliminar\./)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Eliminar: Caja' })).toBeEnabled()
  })

  it('un concepto en uso deja cambiar nombre, unidades y %: el cambio pasa por el aviso', () => {
    montar()
    expect(screen.getByLabelText('Unidades de Pack')).toBeEnabled()
    expect(screen.getByLabelText('Porcentaje general de Pack')).toBeEnabled()
    expect(screen.getByLabelText('Nombre de Pack')).toBeEnabled()
  })

  it('cambiar unidades o % de un concepto en uso abre el aviso y no guarda hasta decidir', async () => {
    const { props } = montar()
    fireEvent.change(screen.getByLabelText('Unidades de Pack'), { target: { value: '6' } })
    fireEvent.click(screen.getByRole('button', { name: 'Listo' }))
    expect(await screen.findByRole('dialog', { name: 'Pack cambia: 5 → 6 unidades' })).toBeInTheDocument()
    expect(props.onContarImpacto).toHaveBeenCalledWith('c-2', { nombre: 'Pack', unidades: 6, descuentoPct: 2.5 })
    expect(props.onGuardar).not.toHaveBeenCalled()
    expect(props.onAplicarCambio).not.toHaveBeenCalled()
  })

  it('cancelar el aviso no cambia ningún dato (CA-PRE-28-4)', async () => {
    const { props } = montar()
    fireEvent.change(screen.getByLabelText('Porcentaje general de Pack'), { target: { value: '4' } })
    fireEvent.click(screen.getByRole('button', { name: 'Listo' }))
    const aviso = await screen.findByRole('dialog', { name: /Pack cambia/ })
    fireEvent.click(within(aviso).getByRole('button', { name: 'Cancelar' }))
    await waitFor(() => expect(screen.queryByRole('dialog', { name: /Pack cambia/ })).not.toBeInTheDocument())
    expect(props.onAplicarCambio).not.toHaveBeenCalled()
    expect(props.onGuardar).not.toHaveBeenCalled()
  })

  it('aplicar en el aviso manda el concepto, los datos, la versión leída y el modo', async () => {
    const { props } = montar()
    fireEvent.change(screen.getByLabelText('Unidades de Pack'), { target: { value: '6' } })
    fireEvent.click(screen.getByRole('button', { name: 'Listo' }))
    const aviso = await screen.findByRole('dialog', { name: /Pack cambia/ })
    await waitFor(() => expect(within(aviso).getByRole('button', { name: 'Aplicar' })).toBeEnabled())
    fireEvent.click(within(aviso).getByRole('button', { name: 'Aplicar' }))
    await waitFor(() => expect(props.onAplicarCambio).toHaveBeenCalledWith('c-2', { nombre: 'Pack', unidades: 6, descuentoPct: 2.5 }, 't1', 'dejar', []))
    await waitFor(() => expect(screen.queryByRole('dialog', { name: /Pack cambia/ })).not.toBeInTheDocument())
  })

  it('cambiar solo el nombre de un concepto en uso no abre el aviso', () => {
    const { props } = montar()
    fireEvent.change(screen.getByLabelText('Nombre de Pack'), { target: { value: 'Pack chico' } })
    fireEvent.click(screen.getByRole('button', { name: 'Listo' }))
    expect(props.onGuardar).toHaveBeenCalledWith('c-2', { nombre: 'Pack chico', unidades: 5, descuentoPct: 2.5 })
    expect(props.onContarImpacto).not.toHaveBeenCalled()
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

  it('edita en vivo, sin «Aplicar» por fila: «Listo» guarda lo editado y cierra', async () => {
    const { props } = montar()
    fireEvent.change(screen.getByLabelText('Porcentaje general de Caja'), { target: { value: '15' } })
    expect(screen.queryByRole('button', { name: /Aplicar/ })).not.toBeInTheDocument()
    expect(props.onGuardar).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole('button', { name: 'Listo' }))
    await waitFor(() => expect(props.onCerrar).toHaveBeenCalled())
    expect(props.onGuardar).toHaveBeenCalledWith('c-1', { nombre: 'Caja', unidades: 10, descuentoPct: 15 })
  })

  it('«Listo» con una fila inválida avisa, no escribe nada y no cierra', () => {
    const { props } = montar()
    fireEvent.change(screen.getByLabelText('Nombre de Caja'), { target: { value: 'Caja grande' } })
    fireEvent.change(screen.getByLabelText('Unidades de Pack'), { target: { value: '1' } })
    fireEvent.click(screen.getByRole('button', { name: 'Listo' }))
    expect(screen.getByRole('alert')).toHaveTextContent('«Pack»: Las unidades tienen que ser 2 o más.')
    expect(screen.getByLabelText('Nombre de Caja')).toHaveValue('Caja grande')
    expect(props.onGuardar).not.toHaveBeenCalled()
    expect(props.onCerrar).not.toHaveBeenCalled()
  })

  it('«Listo» con un concepto nuevo sin agregar avisa y no cierra', () => {
    const { props } = montar()
    fireEvent.change(screen.getByLabelText('Nombre del concepto nuevo'), { target: { value: 'Bulto' } })
    fireEvent.click(screen.getByRole('button', { name: 'Listo' }))
    expect(screen.getByRole('alert')).toHaveTextContent('Hay un concepto nuevo sin agregar')
    expect(props.onCerrar).not.toHaveBeenCalled()
  })

  it('si el servidor rechaza un guardado al tocar «Listo», no cierra y conserva lo escrito', async () => {
    const { props } = montar({ onGuardar: vi.fn().mockResolvedValue({ ok: false, mensaje: 'Ya existe un concepto con ese nombre.' }) })
    fireEvent.change(screen.getByLabelText('Nombre de Caja'), { target: { value: 'Caja grande' } })
    fireEvent.click(screen.getByRole('button', { name: 'Listo' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('«Caja»: Ya existe un concepto con ese nombre.')
    expect(screen.getByLabelText('Nombre de Caja')).toHaveValue('Caja grande')
    expect(props.onCerrar).not.toHaveBeenCalled()
  })

  it('muestra un aviso por cada concepto en uso cambiado y cierra al resolver el último', async () => {
    const { props } = montar({ conceptos: [pack, { ...caja, enUso: 1 }] })
    fireEvent.change(screen.getByLabelText('Unidades de Pack'), { target: { value: '6' } })
    fireEvent.change(screen.getByLabelText('Unidades de Caja'), { target: { value: '12' } })
    fireEvent.click(screen.getByRole('button', { name: 'Listo' }))
    const primero = await screen.findByRole('dialog', { name: /Pack cambia/ })
    fireEvent.click(within(primero).getByRole('button', { name: 'Cancelar' }))
    const segundo = await screen.findByRole('dialog', { name: /Caja cambia/ })
    expect(props.onCerrar).not.toHaveBeenCalled()
    await waitFor(() => expect(within(segundo).getByRole('button', { name: 'Aplicar' })).toBeEnabled())
    fireEvent.click(within(segundo).getByRole('button', { name: 'Aplicar' }))
    await waitFor(() => expect(props.onCerrar).toHaveBeenCalledTimes(1))
    expect(props.onAplicarCambio).toHaveBeenCalledTimes(1)
  })

  it('cerrar con la cruz y cambios sin guardar pide confirmar el descarte', () => {
    const { props } = montar()
    fireEvent.change(screen.getByLabelText('Porcentaje general de Caja'), { target: { value: '15' } })
    fireEvent.click(screen.getByRole('button', { name: /Cerrar/ }))
    const confirmacion = screen.getByRole('dialog', { name: 'Descartar cambios' })
    expect(props.onCerrar).not.toHaveBeenCalled()
    fireEvent.click(within(confirmacion).getByRole('button', { name: 'Descartar cambios' }))
    expect(props.onCerrar).toHaveBeenCalled()
    expect(props.onGuardar).not.toHaveBeenCalled()
  })

  it('elimina un concepto sin uso', async () => {
    const { props } = montar()
    fireEvent.click(screen.getByRole('button', { name: 'Eliminar: Caja' }))
    expect(props.onEliminar).toHaveBeenCalledWith('c-1')
  })

  it('solo lectura: ve todo y no tiene botones ni campos de alta (CA-DQ-5)', () => {
    montar({ soloLectura: true })
    expect(screen.getByLabelText('Nombre de Caja')).toBeDisabled()
    expect(screen.queryByRole('button', { name: /Eliminar|En uso|Agregar/ })).not.toBeInTheDocument()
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
})
