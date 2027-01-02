import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { violacionesAxe } from '../../../test/axe'

const mocks = vi.hoisted(() => ({ rpc: vi.fn() }))
vi.mock('../../../lib/supabase', () => ({ supabaseClient: { rpc: mocks.rpc } }))

import { DescuentosMontoTab } from './DescuentosMontoTab'

const SAN_JAVUCHO = { id: 'e-sj', nombre: 'San Javucho' }
const MUNDO_JC = { id: 'e-mjc', nombre: 'Mundo JC' }

type Config = { activo: boolean; actualizado_en: string | null; tramos: { desde: number; descuento_pct: number }[] }
const config = (extra: Partial<Config> = {}): Config => ({ activo: false, actualizado_en: null, tramos: [], ...extra })
const conTramos = (activo = true): Config => ({
  activo, actualizado_en: 'v1', tramos: [{ desde: 100000, descuento_pct: 3 }, { desde: 250000, descuento_pct: 5 }],
})

// Cada llamada a la RPC responde según su nombre; `respuestas` se sobrescribe por prueba.
let respuestas: { obtener: (p: Record<string, unknown>) => Promise<unknown>; guardar: (p: Record<string, unknown>) => Promise<unknown> }

const ok = (data: Config) => Promise.resolve({ data, error: null })
const fallo = (code: string) => Promise.resolve({ data: null, error: { code } })

const llamadasGuardar = () => mocks.rpc.mock.calls.filter(([nombre]) => nombre === 'guardar_descuento_total').map(([, args]) => args as Record<string, unknown>)
const llamadasObtener = () => mocks.rpc.mock.calls.filter(([nombre]) => nombre === 'obtener_descuento_total').map(([, args]) => args as Record<string, unknown>)

const abrir = (puedeEditar = true, empresa = SAN_JAVUCHO) =>
  render(<DescuentosMontoTab key={empresa.id} empresa={empresa} empresas={[SAN_JAVUCHO, MUNDO_JC]} puedeEditar={puedeEditar} />)

const escribir = (etiqueta: string, valor: string) => {
  const campo = screen.getByLabelText(etiqueta)
  fireEvent.change(campo, { target: { value: valor } })
  return campo
}

describe('DescuentosMontoTab (F-PRE-22)', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.spyOn(console, 'error').mockImplementation(() => undefined)
    respuestas = {
      obtener: () => ok(config()),
      guardar: () => ok(config({ actualizado_en: 'v-nueva' })),
    }
    mocks.rpc.mockImplementation((nombre: string, args: Record<string, unknown>) =>
      nombre === 'obtener_descuento_total' ? respuestas.obtener(args) : respuestas.guardar(args))
  })

  it('una tienda nueva figura «Apagado», sin tramos y con el texto del prototipo', async () => {
    abrir()

    expect(await screen.findByText('Todavía no hay tramos: no se aplica ningún descuento.')).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'Descuento por total de la compra' })).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'Tramos' })).toBeInTheDocument()
    expect(screen.getByText(/Cuanto más compra el cliente, menos paga/)).toBeInTheDocument()
    expect(screen.getByText('Se cargan a mano: desde qué total de compra y qué descuento.')).toBeInTheDocument()
    expect(screen.getByText('Apagado')).toBeInTheDocument()
    expect(screen.getByLabelText('Descuento por total de la compra')).not.toBeChecked()
    expect(screen.getByRole('columnheader', { name: 'Compra desde' })).toBeInTheDocument()
    expect(screen.getByRole('columnheader', { name: 'Descuento' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: '+ Agregar tramo' })).toBeInTheDocument()
    expect(llamadasObtener()).toEqual([{ p_empresa: 'e-sj' }])
  })

  it('muestra los tramos y el interruptor de la tienda', async () => {
    respuestas.obtener = () => ok(conTramos(true))
    abrir()

    expect(await screen.findByLabelText('Compra desde, tramo 2')).toHaveValue('250000')
    expect(screen.getByLabelText('Descuento, tramo 1')).toHaveValue('3')
    expect(screen.getByText('Activado')).toBeInTheDocument()
    expect(screen.getByLabelText('Descuento por total de la compra')).toBeChecked()
    expect(screen.queryByText('Todavía no hay tramos: no se aplica ningún descuento.')).not.toBeInTheDocument()
  })

  it('agrega un tramo: la fila nueva no se guarda hasta completarse y al salir de la fila se guarda', async () => {
    abrir()
    fireEvent.click(await screen.findByRole('button', { name: '+ Agregar tramo' }))
    const desde = escribir('Compra desde, tramo 1', '100000')
    const pct = screen.getByLabelText('Descuento, tramo 1')
    // El foco pasa al otro campo de la misma fila: todavía la está completando.
    fireEvent.blur(desde, { relatedTarget: pct })
    expect(llamadasGuardar()).toHaveLength(0)

    fireEvent.change(pct, { target: { value: '3' } })
    fireEvent.blur(pct)

    await waitFor(() => expect(llamadasGuardar()).toHaveLength(1))
    expect(llamadasGuardar()[0]).toEqual({
      p_empresa: 'e-sj', p_activo: false, p_tramos: [{ desde: 100000, descuento_pct: 3 }], p_actualizado_en: null,
    })
  })

  it('una fila a medias no se guarda y avisa (D14); una fila nueva vacía no molesta', async () => {
    abrir()
    fireEvent.click(await screen.findByRole('button', { name: '+ Agregar tramo' }))
    fireEvent.click(screen.getByRole('button', { name: '+ Agregar tramo' }))
    const desde = escribir('Compra desde, tramo 1', '100000')
    fireEvent.blur(desde)

    expect(await screen.findByText('Completá «Compra desde» y «Descuento» para guardar el tramo.')).toBeInTheDocument()
    expect(llamadasGuardar()).toHaveLength(0)

    // Solo la segunda fila, vacía, no cuenta.
    fireEvent.change(screen.getByLabelText('Descuento, tramo 1'), { target: { value: '3' } })
    fireEvent.blur(screen.getByLabelText('Descuento, tramo 1'))
    await waitFor(() => expect(llamadasGuardar()).toHaveLength(1))
    expect(llamadasGuardar()[0].p_tramos).toEqual([{ desde: 100000, descuento_pct: 3 }])
  })

  it.each([
    ['100', 'El descuento tiene que ser mayor que 0 y menor que 100.'],
    ['0', 'El descuento tiene que ser mayor que 0 y menor que 100.'],
    ['5,123', 'El descuento tiene que ser mayor que 0 y menor que 100.'],
  ])('un descuento de %s no viaja y avisa', async (valor, mensaje) => {
    abrir()
    fireEvent.click(await screen.findByRole('button', { name: '+ Agregar tramo' }))
    escribir('Compra desde, tramo 1', '1000')
    escribir('Descuento, tramo 1', valor)
    fireEvent.blur(screen.getByLabelText('Descuento, tramo 1'))

    expect(await screen.findByText(mensaje)).toBeInTheDocument()
    expect(llamadasGuardar()).toHaveLength(0)
  })

  it('avisa un «Compra desde» repetido y un total más alto con menos descuento', async () => {
    respuestas.obtener = () => ok(conTramos())
    abrir()
    fireEvent.click(await screen.findByRole('button', { name: '+ Agregar tramo' }))
    escribir('Compra desde, tramo 3', '100000')
    escribir('Descuento, tramo 3', '4')
    fireEvent.blur(screen.getByLabelText('Descuento, tramo 3'))
    expect(await screen.findByText('Ya hay un tramo que empieza en ese total.')).toBeInTheDocument()

    escribir('Compra desde, tramo 3', '500000')
    escribir('Descuento, tramo 3', '2')
    fireEvent.blur(screen.getByLabelText('Descuento, tramo 3'))
    expect(await screen.findByText('Un total más alto no puede tener menos descuento.')).toBeInTheDocument()
    expect(llamadasGuardar()).toHaveLength(0)
  })

  it('edita un tramo: al salir guarda la lista completa con la versión que leyó', async () => {
    respuestas.obtener = () => ok(conTramos(false))
    abrir()
    await screen.findByLabelText('Descuento, tramo 2')
    const pct = escribir('Descuento, tramo 2', '6')
    fireEvent.blur(pct)

    await waitFor(() => expect(llamadasGuardar()).toHaveLength(1))
    expect(llamadasGuardar()[0]).toEqual({
      p_empresa: 'e-sj', p_activo: false,
      p_tramos: [{ desde: 100000, descuento_pct: 3 }, { desde: 250000, descuento_pct: 6 }], p_actualizado_en: 'v1',
    })
  })

  it('salir de un campo sin cambiar nada no guarda', async () => {
    respuestas.obtener = () => ok(conTramos())
    abrir()
    fireEvent.blur(await screen.findByLabelText('Descuento, tramo 1'))
    await Promise.resolve()
    expect(llamadasGuardar()).toHaveLength(0)
  })

  it('«Quitar» guarda al instante la lista sin ese tramo', async () => {
    respuestas.obtener = () => ok(conTramos())
    abrir()
    fireEvent.click(await screen.findByRole('button', { name: 'Quitar tramo 1' }))

    await waitFor(() => expect(llamadasGuardar()).toHaveLength(1))
    expect(llamadasGuardar()[0].p_tramos).toEqual([{ desde: 250000, descuento_pct: 5 }])
    expect(screen.queryByLabelText('Compra desde, tramo 2')).not.toBeInTheDocument()
    expect(screen.getByLabelText('Compra desde, tramo 1')).toHaveValue('250000')
  })

  it('«Quitar» con un guardado que falla deja la fila a la vista y avisa', async () => {
    respuestas.obtener = () => ok(conTramos())
    respuestas.guardar = () => fallo('42501')
    abrir()
    fireEvent.click(await screen.findByRole('button', { name: 'Quitar tramo 1' }))

    expect(await screen.findByText('No tenés permiso para cambiar el descuento por total.')).toBeInTheDocument()
    expect(screen.getByLabelText('Compra desde, tramo 1')).toHaveValue('100000')
    expect(screen.getByLabelText('Compra desde, tramo 2')).toHaveValue('250000')
    await waitFor(() => expect(screen.getByRole('button', { name: 'Quitar tramo 1' })).toBeEnabled())
    expect(screen.getByLabelText('Compra desde, tramo 1')).toBeEnabled()
  })

  it('«Quitar» manda solo lo confirmado sin esa fila: una fila ajena a medias no lo impide y las ediciones ajenas sin confirmar no se guardan', async () => {
    respuestas.obtener = () => ok(conTramos())
    abrir()
    await screen.findByLabelText('Descuento, tramo 2')
    fireEvent.change(screen.getByLabelText('Descuento, tramo 2'), { target: { value: '9' } })
    fireEvent.click(screen.getByRole('button', { name: '+ Agregar tramo' }))
    fireEvent.change(screen.getByLabelText('Compra desde, tramo 3'), { target: { value: '500000' } })
    fireEvent.click(screen.getByRole('button', { name: 'Quitar tramo 1' }))

    await waitFor(() => expect(llamadasGuardar()).toHaveLength(1))
    expect(llamadasGuardar()[0].p_tramos).toEqual([{ desde: 250000, descuento_pct: 5 }])
    expect(screen.queryByText('Completá «Compra desde» y «Descuento» para guardar el tramo.')).not.toBeInTheDocument()
    await waitFor(() => expect(screen.getAllByLabelText(/^Compra desde, tramo/)).toHaveLength(2))
    // Lo que la persona estaba escribiendo sigue ahí, sin guardar.
    expect(screen.getByLabelText('Descuento, tramo 1')).toHaveValue('9')
    expect(screen.getByLabelText('Compra desde, tramo 2')).toHaveValue('500000')
  })

  it('un guardado posterior a «Quitar» en vuelo no vuelve a mandar la fila quitada', async () => {
    respuestas.obtener = () => ok(conTramos(false))
    let terminarQuitar: (valor: unknown) => void = () => undefined
    const eco = (args: Record<string, unknown>, version: string) =>
      ok(config({ activo: args.p_activo as boolean, actualizado_en: version, tramos: args.p_tramos as Config['tramos'] }))
    respuestas.guardar = vi.fn()
      .mockImplementationOnce(() => new Promise((resolver) => { terminarQuitar = resolver }))
      .mockImplementation((args: Record<string, unknown>) => eco(args, 'v3'))
    abrir()
    await screen.findByLabelText('Descuento, tramo 2')

    fireEvent.click(screen.getByRole('button', { name: 'Quitar tramo 1' }))
    await waitFor(() => expect(llamadasGuardar()).toHaveLength(1))
    // La fila que se quita queda deshabilitada hasta que la base confirme.
    expect(screen.getByRole('button', { name: 'Quitar tramo 1' })).toBeDisabled()
    expect(screen.getByLabelText('Compra desde, tramo 1')).toBeDisabled()
    // Mientras el quitar está en vuelo, edita la otra fila y sale del campo.
    fireEvent.blur(escribir('Descuento, tramo 2', '6'))
    terminarQuitar({ data: config({ actualizado_en: 'v2', tramos: [{ desde: 250000, descuento_pct: 5 }] }), error: null })

    await waitFor(() => expect(llamadasGuardar()).toHaveLength(2))
    expect(llamadasGuardar()[1].p_tramos).toEqual([{ desde: 250000, descuento_pct: 6 }])
    expect(llamadasGuardar()[1].p_actualizado_en).toBe('v2')
    await waitFor(() => expect(screen.queryByLabelText('Compra desde, tramo 2')).not.toBeInTheDocument())
  })

  it('si «Quitar» falla con un guardado encolado detrás, la pantalla refleja lo que quedó en la base', async () => {
    respuestas.obtener = () => ok(conTramos(false))
    let fallarQuitar: (valor: unknown) => void = () => undefined
    respuestas.guardar = vi.fn()
      .mockImplementationOnce(() => new Promise((resolver) => { fallarQuitar = resolver }))
      .mockImplementation((args: Record<string, unknown>) =>
        ok(config({ activo: args.p_activo as boolean, actualizado_en: 'v3', tramos: args.p_tramos as Config['tramos'] })))
    abrir()
    await screen.findByLabelText('Descuento, tramo 2')

    fireEvent.click(screen.getByRole('button', { name: 'Quitar tramo 1' }))
    await waitFor(() => expect(llamadasGuardar()).toHaveLength(1))
    fireEvent.blur(escribir('Descuento, tramo 2', '6'))
    fallarQuitar({ data: null, error: { code: 'XX000' } })

    // El guardado de la otra fila se armó sin la quitada, así que la base ya no la tiene: la pantalla tampoco.
    await waitFor(() => expect(llamadasGuardar()).toHaveLength(2))
    expect(llamadasGuardar()[1].p_tramos).toEqual([{ desde: 250000, descuento_pct: 6 }])
    await waitFor(() => expect(screen.getAllByLabelText(/^Compra desde, tramo/)).toHaveLength(1))
    expect(screen.getByLabelText('Compra desde, tramo 1')).toHaveValue('250000')
    expect(screen.getByLabelText('Compra desde, tramo 1')).toBeEnabled()
  })

  it('«Quitar» una fila que nunca se guardó no llama a la base', async () => {
    abrir()
    fireEvent.click(await screen.findByRole('button', { name: '+ Agregar tramo' }))
    fireEvent.click(screen.getByRole('button', { name: 'Quitar tramo 1' }))

    expect(screen.queryByLabelText('Compra desde, tramo 1')).not.toBeInTheDocument()
    expect(llamadasGuardar()).toHaveLength(0)
  })

  it('el interruptor guarda al instante y apagar conserva los tramos', async () => {
    respuestas.obtener = () => ok(conTramos(true))
    abrir()
    fireEvent.click(await screen.findByLabelText('Descuento por total de la compra'))

    await waitFor(() => expect(llamadasGuardar()).toHaveLength(1))
    expect(llamadasGuardar()[0]).toEqual({
      p_empresa: 'e-sj', p_activo: false,
      p_tramos: [{ desde: 100000, descuento_pct: 3 }, { desde: 250000, descuento_pct: 5 }], p_actualizado_en: 'v1',
    })
    expect(screen.getByText('Apagado')).toBeInTheDocument()
    expect(screen.getByLabelText('Compra desde, tramo 1')).toHaveValue('100000')
  })

  it('si el guardado del interruptor falla, vuelve a su estado y avisa sin texto técnico', async () => {
    respuestas.guardar = () => fallo('42501')
    abrir()
    fireEvent.click(await screen.findByLabelText('Descuento por total de la compra'))

    expect(await screen.findByText('No tenés permiso para cambiar el descuento por total.')).toBeInTheDocument()
    expect(screen.getByText('Apagado')).toBeInTheDocument()
    expect(screen.getByLabelText('Descuento por total de la compra')).not.toBeChecked()
  })

  it('desenfoque con un guardado en vuelo: el siguiente espera y usa la versión del primero, sin conflicto falso', async () => {
    respuestas.obtener = () => ok(conTramos(false))
    let terminarPrimero: (valor: unknown) => void = () => undefined
    // La base devuelve lo que guardó, con la versión siguiente.
    const eco = (args: Record<string, unknown>, version: string) =>
      ok(config({ activo: args.p_activo as boolean, actualizado_en: version, tramos: args.p_tramos as Config['tramos'] }))
    respuestas.guardar = vi.fn()
      .mockImplementationOnce(() => new Promise((resolver) => { terminarPrimero = resolver }))
      .mockImplementationOnce((args: Record<string, unknown>) => eco(args, 'v3'))
      .mockImplementation((args: Record<string, unknown>) => eco(args, 'v4'))
    abrir()
    await screen.findByLabelText('Descuento, tramo 1')

    fireEvent.blur(escribir('Descuento, tramo 1', '4'))
    await waitFor(() => expect(llamadasGuardar()).toHaveLength(1))
    // Mientras el primero sigue en vuelo, otro desenfoque y el interruptor.
    fireEvent.blur(escribir('Descuento, tramo 2', '6'))
    fireEvent.click(screen.getByLabelText('Descuento por total de la compra'))
    await Promise.resolve()
    expect(llamadasGuardar()).toHaveLength(1)

    terminarPrimero({
      data: config({ actualizado_en: 'v2', tramos: [{ desde: 100000, descuento_pct: 4 }, { desde: 250000, descuento_pct: 5 }] }), error: null,
    })
    // El segundo guardado ya lleva el interruptor pedido entre tanto, así que el del interruptor no manda nada de más.
    await waitFor(() => expect(llamadasGuardar()).toHaveLength(2))
    await Promise.resolve()
    const [primero, segundo] = llamadasGuardar()
    expect(primero.p_actualizado_en).toBe('v1')
    expect(primero.p_activo).toBe(false)
    expect(segundo.p_actualizado_en).toBe('v2')
    expect(segundo.p_activo).toBe(true)
    expect(segundo.p_tramos).toEqual([{ desde: 100000, descuento_pct: 4 }, { desde: 250000, descuento_pct: 6 }])
    expect(llamadasGuardar()).toHaveLength(2)
    expect(screen.queryByText('Otra persona cambió los tramos. Recargamos la lista.')).not.toBeInTheDocument()
  })

  it('un conflicto real recarga la lista y avisa', async () => {
    const lecturas = [conTramos(false), { ...conTramos(false), actualizado_en: 'v9', tramos: [{ desde: 100000, descuento_pct: 7 }] }]
    respuestas.obtener = () => ok(lecturas.shift() ?? lecturas[0])
    respuestas.guardar = () => fallo('40001')
    abrir()
    await screen.findByLabelText('Descuento, tramo 2')
    fireEvent.blur(escribir('Descuento, tramo 1', '4'))

    expect(await screen.findByText('Otra persona cambió los tramos. Recargamos la lista.')).toBeInTheDocument()
    await waitFor(() => expect(screen.getByLabelText('Descuento, tramo 1')).toHaveValue('7'))
    expect(screen.queryByLabelText('Compra desde, tramo 2')).not.toBeInTheDocument()
    expect(llamadasObtener()).toHaveLength(2)
  })

  it('solo lectura: ve los valores sin interruptor, campos ni botones', async () => {
    respuestas.obtener = () => ok(conTramos(true))
    abrir(false)

    expect(await screen.findByText('$ 250.000')).toBeInTheDocument()
    expect(screen.getByText('5 %')).toBeInTheDocument()
    expect(screen.getByText('Activado')).toBeInTheDocument()
    expect(screen.queryByLabelText('Descuento por total de la compra')).not.toBeInTheDocument()
    expect(screen.queryByRole('textbox')).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: '+ Agregar tramo' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /Quitar/ })).not.toBeInTheDocument()
  })

  it('si no puede cargar muestra el error con «Reintentar»', async () => {
    respuestas.obtener = vi.fn().mockImplementationOnce(() => fallo('XX000')).mockImplementation(() => ok(config()))
    abrir()

    expect(await screen.findByText('No pudimos cargar el descuento por total.')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Reintentar' }))
    expect(await screen.findByText('Todavía no hay tramos: no se aplica ningún descuento.')).toBeInTheDocument()
  })

  it('al cambiar de empresa recarga los tramos de la otra, descarta lo escrito y el aviso, y no guarda nada de la anterior', async () => {
    respuestas.obtener = (args) => ok(args.p_empresa === 'e-sj' ? conTramos(true) : config())
    const { rerender } = abrir()
    await screen.findByLabelText('Compra desde, tramo 2')
    fireEvent.click(screen.getByRole('button', { name: '+ Agregar tramo' }))
    escribir('Compra desde, tramo 3', '500000')
    fireEvent.blur(screen.getByLabelText('Compra desde, tramo 3'))
    expect(await screen.findByText('Completá «Compra desde» y «Descuento» para guardar el tramo.')).toBeInTheDocument()

    rerender(<DescuentosMontoTab key={MUNDO_JC.id} empresa={MUNDO_JC} empresas={[SAN_JAVUCHO, MUNDO_JC]} puedeEditar />)

    expect(await screen.findByText('Todavía no hay tramos: no se aplica ningún descuento.')).toBeInTheDocument()
    expect(screen.queryByText('Completá «Compra desde» y «Descuento» para guardar el tramo.')).not.toBeInTheDocument()
    expect(screen.queryByDisplayValue('500000')).not.toBeInTheDocument()
    expect(screen.getByText('Apagado')).toBeInTheDocument()
    expect(llamadasObtener().map((args) => args.p_empresa)).toEqual(['e-sj', 'e-mjc'])
    expect(llamadasGuardar()).toHaveLength(0)
  })

  it('un guardado en vuelo de la tienda anterior no pisa la pantalla de la nueva', async () => {
    respuestas.obtener = (args) => ok(args.p_empresa === 'e-sj' ? conTramos(false) : config())
    let terminar: (valor: unknown) => void = () => undefined
    respuestas.guardar = () => new Promise((resolver) => { terminar = resolver })
    const { rerender } = abrir()
    fireEvent.click(await screen.findByLabelText('Descuento por total de la compra'))
    await waitFor(() => expect(llamadasGuardar()).toHaveLength(1))

    rerender(<DescuentosMontoTab key={MUNDO_JC.id} empresa={MUNDO_JC} empresas={[SAN_JAVUCHO, MUNDO_JC]} puedeEditar />)
    expect(await screen.findByText('Todavía no hay tramos: no se aplica ningún descuento.')).toBeInTheDocument()
    terminar({ data: conTramos(true), error: null })
    await Promise.resolve()

    expect(screen.getByText('Apagado')).toBeInTheDocument()
    expect(screen.queryByLabelText('Compra desde, tramo 1')).not.toBeInTheDocument()
  })

  it('no tiene violaciones de accesibilidad (axe) ni editando ni en solo lectura', async () => {
    respuestas.obtener = () => ok(conTramos(true))
    const editable = abrir()
    await screen.findByLabelText('Compra desde, tramo 1')
    expect(await violacionesAxe(editable.container)).toEqual([])
    editable.unmount()

    abrir(false)
    await screen.findByText('$ 250.000')
    expect(await violacionesAxe(document.body)).toEqual([])
  })
})
