import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({
  empresas: vi.fn(),
  buscar: vi.fn(),
  sugerir: vi.fn(),
  agregar: vi.fn(),
  consumidor: vi.fn(),
  formas: vi.fn(),
  puede: vi.fn(),
  confirmar: vi.fn(),
  cobro: vi.fn(),
  repreciar: vi.fn(),
  cantidad: vi.fn(),
  stock: vi.fn(),
  quitar: vi.fn(),
  releer: vi.fn(),
  bandera: vi.fn(),
  releerBandera: vi.fn(),
}))

vi.mock('../../hooks/useEmpresasAccesibles', () => ({ useEmpresasAccesibles: mocks.empresas }))
vi.mock('../../hooks/useBanderaPromociones', () => ({ useBanderaPromociones: () => ({ valor: mocks.bandera(), releer: mocks.releerBandera }) }))
vi.mock('../../hooks/useListarCuentasCobro', () => ({ useListarCuentasCobro: () => ({ cuentas: [] }) }))
vi.mock('../../components/pagina/ContextoOrganizacionActiva', () => ({ ContextoOrganizacionActiva: () => null }))
vi.mock('../../lib/ventas/formasPago', () => ({ listarFormasPago: mocks.formas }))
vi.mock('../../lib/ventasConfirmacion', async (original) => ({
  ...(await original<typeof import('../../lib/ventasConfirmacion')>()),
  confirmarComprobante: mocks.confirmar,
}))
vi.mock('../../lib/ventas/cobros', async (original) => ({
  ...(await original<typeof import('../../lib/ventas/cobros')>()),
  puedeRegistrarCobro: mocks.puede,
  registrarCobro: mocks.cobro,
}))
vi.mock('../../lib/ventasMostrador', async (original) => ({
  ...(await original<typeof import('../../lib/ventasMostrador')>()),
  buscarProductoPorCodigoBarras: mocks.buscar,
  buscarProductosMostrador: mocks.sugerir,
  agregarProductoAVenta: mocks.agregar,
  obtenerConsumidorFinal: mocks.consumidor,
  repreciarVenta: mocks.repreciar,
  cambiarCantidadLinea: mocks.cantidad,
  quitarLinea: mocks.quitar,
  releerVenta: mocks.releer,
  stockDeVentaMostrador: mocks.stock,
}))

import { VentaMostrador } from './mostrador'

const CODIGO = '7790001000011'
const ROTULO = 'Escaneá el código de barras o buscá por nombre o código web'
const venta = (empresaId = 'e-1') => ({
  id: 'c-1', numero: '00000001', empresa_id: empresaId, empresa: 'Tienda Uno', total_con_iva: 1210, total_sin_iva: 1000, iva: 210, updated_at: 't',
  lineas: [{ id: 'l-1', producto_id: 'p-1', deposito_id: 'd-1', alicuota_porcentaje: 21, descripcion: 'Joystick', codigo: 'JOY', cantidad: 2, precio_unitario: 500, escala: 'x1', precio_manual: false, subtotal_sin_iva: 1000, iva: 210 }],
})
const empresasDe = (activa: string | null) => ({
  empresas: [{ id: 'e-1', nombre: 'Tienda Uno' }, { id: 'e-2', nombre: 'Tienda Dos' }],
  empresaActivaId: activa, isLoading: false, isError: false, refetch: vi.fn(),
})

async function escanear(codigo: string) {
  const campo = screen.getByLabelText('Escaneá el código de barras o buscá por nombre o código web')
  fireEvent.change(campo, { target: { value: codigo } })
  fireEvent.submit(campo.closest('form') as HTMLFormElement)
}

describe('VentaMostrador (F-VTA-31, CA-VTA-31-1)', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.empresas.mockReturnValue(empresasDe('e-1'))
    mocks.consumidor.mockResolvedValue('cf-1')
    mocks.formas.mockResolvedValue([{ id: 'f-1', nombre: 'Efectivo', activo: true, exige_cuenta_cobro: false }])
    mocks.puede.mockResolvedValue(true)
    mocks.stock.mockResolvedValue([])
    mocks.bandera.mockReturnValue(false)
    mocks.releerBandera.mockResolvedValue(false)
  })

  it('un código inexistente muestra «Producto no encontrado» y no crea la venta', async () => {
    mocks.buscar.mockResolvedValue(null)
    render(<VentaMostrador />)
    await escanear('7790000000000')
    expect(await screen.findByText('Producto no encontrado')).toBeTruthy()
    expect(mocks.agregar).not.toHaveBeenCalled()
  })

  const preparar = () => {
    mocks.buscar.mockResolvedValue({ producto_id: 'p-1', nombre: 'Joystick', sku: 'JOY', codigo_barras: CODIGO })
    mocks.agregar.mockResolvedValue(venta())
  }
  const AVISO = /promociones de precio se (activaron|desactivaron)/

  it('avisa cuando la bandera de promociones cambió con la venta abierta y se puede cerrar', async () => {
    preparar()
    const { rerender } = render(<VentaMostrador />)
    await escanear(CODIGO)
    await screen.findByText('Joystick')
    await waitFor(() => expect(mocks.releerBandera).toHaveBeenCalled())
    expect(screen.queryByText(AVISO)).toBeNull()
    mocks.bandera.mockReturnValue(true)
    rerender(<VentaMostrador />)
    expect(await screen.findByText(/promociones de precio se activaron/)).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: /close|cerrar/i }))
    await waitFor(() => expect(screen.queryByText(AVISO)).toBeNull())
  })

  it('no avisa si la bandera ya estaba activa al abrir la venta', async () => {
    mocks.bandera.mockReturnValue(true)
    mocks.releerBandera.mockResolvedValue(true)
    preparar()
    render(<VentaMostrador />)
    await escanear(CODIGO)
    await screen.findByText('Joystick')
    expect(screen.queryByText(AVISO)).toBeNull()
  })

  it('si la bandera cambió con la pantalla abierta y sin venta, abrir una venta no avisa (la base sale de una lectura nueva)', async () => {
    // El hook se montó con false; mientras no había venta pasó a true. Al abrir la venta la lectura nueva ya dice true.
    mocks.bandera.mockReturnValue(true)
    mocks.releerBandera.mockResolvedValue(true)
    preparar()
    render(<VentaMostrador />)
    await escanear(CODIGO)
    await screen.findByText('Joystick')
    await waitFor(() => expect(mocks.releerBandera).toHaveBeenCalledTimes(1))
    expect(screen.queryByText(AVISO)).toBeNull()
  })

  it('sin base (la lectura al abrir falló) no inventa un aviso', async () => {
    mocks.bandera.mockReturnValue(true)
    mocks.releerBandera.mockResolvedValue(null)
    preparar()
    render(<VentaMostrador />)
    await escanear(CODIGO)
    await screen.findByText('Joystick')
    await waitFor(() => expect(mocks.releerBandera).toHaveBeenCalled())
    expect(screen.queryByText(AVISO)).toBeNull()
  })

  it('si la lectura al abrir falla, reintenta hasta tener base y después avisa del cambio', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    try {
      mocks.releerBandera.mockResolvedValueOnce(null).mockResolvedValue(false)
      preparar()
      const { rerender } = render(<VentaMostrador />)
      await escanear(CODIGO)
      await screen.findByText('Joystick')
      await waitFor(() => expect(mocks.releerBandera).toHaveBeenCalledTimes(1))
      await act(async () => {
        await vi.advanceTimersByTimeAsync(6_000)
      })
      await waitFor(() => expect(mocks.releerBandera).toHaveBeenCalledTimes(2))
      mocks.bandera.mockReturnValue(true)
      rerender(<VentaMostrador />)
      expect(await screen.findByText(/promociones de precio se activaron/)).toBeTruthy()
    } finally {
      vi.useRealTimers()
    }
  })

  it('el reintento de la lectura base tiene tope', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    try {
      mocks.releerBandera.mockResolvedValue(null)
      preparar()
      render(<VentaMostrador />)
      await escanear(CODIGO)
      await screen.findByText('Joystick')
      await act(async () => {
        await vi.advanceTimersByTimeAsync(120_000)
      })
      expect(mocks.releerBandera).toHaveBeenCalledTimes(4)
    } finally {
      vi.useRealTimers()
    }
  })

  it('al desmontar tras una lectura fallida se cancela el reintento pendiente', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    try {
      mocks.releerBandera.mockResolvedValue(null)
      preparar()
      const { unmount } = render(<VentaMostrador />)
      await escanear(CODIGO)
      await screen.findByText('Joystick')
      await waitFor(() => expect(mocks.releerBandera).toHaveBeenCalledTimes(1))
      unmount()
      await act(async () => {
        await vi.advanceTimersByTimeAsync(120_000)
      })
      expect(mocks.releerBandera).toHaveBeenCalledTimes(1)
    } finally {
      vi.useRealTimers()
    }
  })

  it('la base se reinicia con una venta nueva: tras cobrar, el cambio anterior no vuelve a avisar', async () => {
    preparar()
    mocks.confirmar.mockResolvedValue(undefined)
    mocks.cobro.mockResolvedValue({})
    const { rerender } = render(<VentaMostrador />)
    await escanear(CODIGO)
    await screen.findByText('Joystick')
    await waitFor(() => expect(mocks.releerBandera).toHaveBeenCalledTimes(1))
    mocks.bandera.mockReturnValue(true)
    rerender(<VentaMostrador />)
    expect(await screen.findByText(AVISO)).toBeTruthy()
    const boton = await screen.findByRole('button', { name: 'Cobrar' })
    await waitFor(() => expect((boton as HTMLButtonElement).disabled).toBe(false))
    fireEvent.click(boton)
    expect(await screen.findByText(/Venta cobrada/)).toBeTruthy()
    expect(screen.queryByText(AVISO)).toBeNull()
    // Venta nueva con la bandera ya en true: la base es la lectura nueva (true), sin aviso.
    mocks.releerBandera.mockResolvedValue(true)
    mocks.agregar.mockResolvedValue({ ...venta(), id: 'c-2' })
    await escanear(CODIGO)
    await screen.findByText('Joystick')
    await waitFor(() => expect(mocks.releerBandera).toHaveBeenCalledTimes(2))
    expect(screen.queryByText(AVISO)).toBeNull()
  })

  const sugerencia = (id: string, nombre: string, extra: Record<string, unknown> = {}) => ({
    producto_id: id, nombre, sku: 'JOY', codigo_web: 'MJC-0142', codigo_barras: CODIGO, precio_con_iva: 1210, disponible: 12, estado_stock: 'disponible', ...extra,
  })
  const escribir = (texto: string) => {
    const campo = screen.getByLabelText(ROTULO)
    fireEvent.change(campo, { target: { value: texto } })
    return campo
  }

  it('un texto de menos de 13 dígitos es una búsqueda, no un error de código', async () => {
    mocks.sugerir.mockResolvedValue([sugerencia('p-1', 'Joystick inalámbrico')])
    render(<VentaMostrador />)
    escribir('123')
    expect(await screen.findByText('Joystick inalámbrico')).toBeTruthy()
    expect(screen.queryByText(/13 dígitos/)).toBeNull()
    expect(mocks.sugerir).toHaveBeenCalledWith('e-1', '123')
    expect(mocks.buscar).not.toHaveBeenCalled()
  })

  it('Enter con «joy» agrega la primera sugerencia sin pasar por el escaneo y conserva el foco', async () => {
    mocks.sugerir.mockResolvedValue([sugerencia('p-1', 'Joystick uno'), sugerencia('p-2', 'Joystick dos')])
    mocks.agregar.mockResolvedValue(venta())
    render(<VentaMostrador />)
    const campo = escribir('joy')
    await screen.findByText('Joystick uno')
    fireEvent.submit(campo.closest('form') as HTMLFormElement)
    await waitFor(() => expect(mocks.agregar).toHaveBeenCalledWith(null, 'e-1', 'cf-1', 'p-1'))
    expect(mocks.buscar).not.toHaveBeenCalled()
    expect((campo as HTMLInputElement).value).toBe('')
    await waitFor(() => expect(document.activeElement).toBe(campo))
  })

  it('tocar la segunda sugerencia agrega esa', async () => {
    mocks.sugerir.mockResolvedValue([sugerencia('p-1', 'Joystick uno'), sugerencia('p-2', 'Joystick dos')])
    mocks.agregar.mockResolvedValue(venta())
    render(<VentaMostrador />)
    escribir('joy')
    fireEvent.click(await screen.findByText('Joystick dos'))
    await waitFor(() => expect(mocks.agregar).toHaveBeenCalledWith(null, 'e-1', 'cf-1', 'p-2'))
  })

  it('sin coincidencias muestra «No encontramos productos para «xyz»»', async () => {
    mocks.sugerir.mockResolvedValue([])
    render(<VentaMostrador />)
    escribir('xyz')
    expect((await screen.findAllByText('No encontramos productos para «xyz»')).length).toBeGreaterThan(0)
    expect(mocks.agregar).not.toHaveBeenCalled()
  })

  it('un producto elegido y un código leído al mismo tiempo se procesan en orden (cola única)', async () => {
    mocks.sugerir.mockResolvedValue([sugerencia('p-1', 'Joystick uno')])
    mocks.buscar.mockResolvedValue({ producto_id: 'p-2', nombre: 'Cable', sku: 'CAB', codigo_barras: CODIGO })
    let liberar: (valor: unknown) => void = () => undefined
    mocks.agregar
      .mockImplementationOnce(() => new Promise((resolver) => { liberar = resolver }))
      .mockResolvedValueOnce(venta())
    render(<VentaMostrador />)
    const campo = escribir('joy')
    fireEvent.click(await screen.findByText('Joystick uno'))
    await waitFor(() => expect(mocks.agregar).toHaveBeenCalledTimes(1))
    fireEvent.change(campo, { target: { value: CODIGO } })
    fireEvent.submit(campo.closest('form') as HTMLFormElement)
    await act(async () => { await Promise.resolve() })
    expect(mocks.agregar).toHaveBeenCalledTimes(1)
    await act(async () => { liberar(venta()) })
    await waitFor(() => expect(mocks.agregar).toHaveBeenCalledTimes(2))
    expect(mocks.agregar.mock.calls[1][3]).toBe('p-2')
  })

  it('cambiar de tienda con sugerencias abiertas las cierra y descarta la respuesta de la tienda anterior', async () => {
    let responder: (lista: unknown[]) => void = () => undefined
    mocks.sugerir.mockImplementationOnce(() => new Promise((resolver) => { responder = resolver }))
    const { rerender } = render(<VentaMostrador />)
    const campo = escribir('joy')
    await waitFor(() => expect(mocks.sugerir).toHaveBeenCalledWith('e-1', 'joy'))
    mocks.empresas.mockReturnValue(empresasDe('e-2'))
    rerender(<VentaMostrador />)
    await act(async () => { responder([sugerencia('p-1', 'Joystick de la tienda uno')]) })
    expect(screen.queryByText('Joystick de la tienda uno')).toBeNull()
    expect((campo as HTMLInputElement).value).toBe('')
  })

  it('el campo y el encabezado dicen lo que pide la pantalla aprobada', () => {
    render(<VentaMostrador />)
    expect(screen.getByLabelText(ROTULO)).toHaveAttribute('placeholder', 'Probá «joy», «MJC-0142» o escaneá')
    expect(screen.getByText('Escaneá los productos y cobrá en el momento. Por defecto la venta es a Consumidor final.')).toBeTruthy()
  })

  it('las sugerencias son un listbox navegable por teclado y se cierran con Esc', async () => {
    mocks.sugerir.mockResolvedValue([sugerencia('p-1', 'Joystick uno', { estado_stock: 'stock_bajo', disponible: 2 })])
    render(<VentaMostrador />)
    const campo = escribir('joy')
    const lista = await screen.findByRole('listbox')
    expect(campo).toHaveAttribute('role', 'combobox')
    expect(lista).toHaveAccessibleName(ROTULO)
    expect(screen.getByRole('option', { name: /Joystick uno/ })).toBeTruthy()
    expect(screen.getByText('Stock bajo · 2')).toBeTruthy()
    fireEvent.keyDown(campo, { key: 'Escape' })
    await waitFor(() => expect(screen.queryByRole('listbox')).toBeNull())
  })

  it('escanear agrega la línea con Consumidor final y muestra el total', async () => {
    mocks.buscar.mockResolvedValue({ producto_id: 'p-1', nombre: 'Joystick', sku: 'JOY', codigo_barras: CODIGO })
    mocks.agregar.mockResolvedValue(venta())
    render(<VentaMostrador />)
    await escanear(CODIGO)
    expect(await screen.findByText('Joystick')).toBeTruthy()
    expect(mocks.agregar).toHaveBeenCalledWith(null, 'e-1', 'cf-1', 'p-1')
    expect(screen.getByText(/Total:/).textContent).toMatch(/1\.210/)
  })

  it('la tabla muestra «Precio» y «Subtotal» con IVA y un solo «Total» (el de la base)', async () => {
    mocks.buscar.mockResolvedValue({ producto_id: 'p-1', nombre: 'Joystick', sku: 'JOY', codigo_barras: CODIGO })
    mocks.agregar.mockResolvedValue(venta())
    render(<VentaMostrador />)
    await escanear(CODIGO)
    const totales = await screen.findByRole('group', { name: 'Totales de la venta' })
    expect(totales.textContent).toBe('Total: $ 1.210')
    expect(screen.getByRole('columnheader', { name: 'Precio' })).toBeTruthy()
    expect(screen.queryByText('Precio s/IVA')).toBeNull()
    expect(screen.getByText('$ 605')).toBeTruthy()
    expect(screen.getAllByText('$ 1.210')).toHaveLength(1)
    expect(screen.queryByText(/Subtotal sin IVA|IVA:/)).toBeNull()
  })

  describe('cantidad y quitar (F-VTA-42)', () => {
    const cargada = async (lineas = venta().lineas) => {
      mocks.buscar.mockResolvedValue({ producto_id: 'p-1', nombre: 'Joystick', sku: 'JOY', codigo_barras: CODIGO })
      mocks.agregar.mockResolvedValue({ ...venta(), lineas })
      const vista = render(<VentaMostrador />)
      await escanear(CODIGO)
      await screen.findByText('Joystick')
      return vista
    }
    const CLAVE = { producto_id: 'p-1', deposito_id: 'd-1' }
    const conCantidad = (cantidad: number) => ({ ...venta(), lineas: [{ ...venta().lineas[0], cantidad }] })

    it('«+» suma uno y «−» resta uno sobre la base', async () => {
      await cargada()
      mocks.cantidad.mockResolvedValue(conCantidad(3))
      fireEvent.click(screen.getByRole('button', { name: 'Sumar uno a Joystick' }))
      await waitFor(() => expect(mocks.cantidad).toHaveBeenCalledWith(expect.objectContaining({ id: 'c-1' }), CLAVE, 3))
      mocks.cantidad.mockResolvedValue(conCantidad(2))
      fireEvent.click(await screen.findByRole('button', { name: 'Restar uno a Joystick' }))
      await waitFor(() => expect(mocks.cantidad).toHaveBeenLastCalledWith(expect.anything(), CLAVE, 2))
    })

    it('dos toques seguidos en «+» suman dos, no uno', async () => {
      await cargada()
      let liberar: (valor: unknown) => void = () => undefined
      mocks.cantidad.mockImplementationOnce(() => new Promise((resolver) => { liberar = resolver }))
      const mas = screen.getByRole('button', { name: 'Sumar uno a Joystick' })
      fireEvent.click(mas)
      fireEvent.click(mas)
      mocks.cantidad.mockResolvedValue(conCantidad(4))
      await act(async () => { liberar(conCantidad(3)) })
      await waitFor(() => expect(mocks.cantidad).toHaveBeenLastCalledWith(expect.objectContaining({ lineas: [expect.objectContaining({ cantidad: 3 })] }), CLAVE, 4))
    })

    it('escribir 5 y tocar «+» deja 6', async () => {
      await cargada()
      mocks.cantidad.mockImplementationOnce(() => Promise.resolve(conCantidad(5)))
      mocks.cantidad.mockResolvedValue(conCantidad(6))
      const campo = screen.getByRole('textbox', { name: 'Cantidad' })
      fireEvent.change(campo, { target: { value: '5' } })
      fireEvent.blur(campo)
      fireEvent.click(screen.getByRole('button', { name: 'Sumar uno a Joystick' }))
      await waitFor(() => expect(mocks.cantidad).toHaveBeenLastCalledWith(expect.anything(), CLAVE, 6))
    })

    it('«Cobrar» queda deshabilitado mientras hay un cambio sin terminar', async () => {
      await cargada()
      let liberar: (valor: unknown) => void = () => undefined
      mocks.cantidad.mockImplementationOnce(() => new Promise((resolver) => { liberar = resolver }))
      fireEvent.click(screen.getByRole('button', { name: 'Sumar uno a Joystick' }))
      await waitFor(() => expect((screen.getByRole('button', { name: 'Cobrar' }) as HTMLButtonElement).disabled).toBe(true))
      await act(async () => { liberar(conCantidad(3)) })
      await waitFor(() => expect((screen.getByRole('button', { name: 'Cobrar' }) as HTMLButtonElement).disabled).toBe(false))
    })

    it('si falla el cambio y la relectura, se avisa y el aviso sigue visible', async () => {
      await cargada()
      mocks.cantidad.mockRejectedValue({ code: '40001' })
      mocks.releer.mockRejectedValue(new Error('sin red'))
      vi.spyOn(console, 'error').mockImplementation(() => undefined)
      fireEvent.click(screen.getByRole('button', { name: 'Sumar uno a Joystick' }))
      expect(await screen.findByText('No pudimos actualizar la pantalla. Recargá la venta antes de cobrar.')).toBeTruthy()
    })

    it('guardar no remonta el campo de otra línea (conserva lo que se está escribiendo)', async () => {
      const otra = { ...venta().lineas[0], id: 'l-2', producto_id: 'p-2', descripcion: 'Teclado' }
      await cargada([venta().lineas[0], otra])
      const campos = () => screen.getAllByRole('textbox', { name: 'Cantidad' }) as HTMLInputElement[]
      fireEvent.change(campos()[1], { target: { value: '9' } })
      mocks.cantidad.mockResolvedValue({ ...venta(), lineas: [{ ...venta().lineas[0], id: 'nuevo-1', cantidad: 3 }, { ...otra, id: 'nuevo-2' }] })
      fireEvent.click(screen.getAllByRole('button', { name: /Sumar uno a/ })[0])
      await waitFor(() => expect(campos()[0].value).toBe('3'))
      expect(campos()[1].value).toBe('9')
    })

    it('«−» con cantidad 1 no hace nada', async () => {
      await cargada(conCantidad(1).lineas)
      const menos = screen.getByRole('button', { name: 'Restar uno a Joystick' })
      expect((menos as HTMLButtonElement).disabled).toBe(true)
      fireEvent.click(menos)
      expect(mocks.cantidad).not.toHaveBeenCalled()
    })

    it('escribir 7 y salir del campo guarda 7 y muestra lo que devuelve la base', async () => {
      await cargada()
      mocks.cantidad.mockResolvedValue(conCantidad(7))
      const campo = screen.getByRole('textbox', { name: 'Cantidad' })
      fireEvent.change(campo, { target: { value: '7' } })
      fireEvent.blur(campo)
      await waitFor(() => expect(mocks.cantidad).toHaveBeenCalledWith(expect.anything(), CLAVE, 7))
      await waitFor(() => expect((screen.getByRole('textbox', { name: 'Cantidad' }) as HTMLInputElement).value).toBe('7'))
    })

    it('Enter en el campo también guarda', async () => {
      await cargada()
      mocks.cantidad.mockResolvedValue(conCantidad(5))
      const campo = screen.getByRole('textbox', { name: 'Cantidad' })
      fireEvent.change(campo, { target: { value: '5' } })
      fireEvent.keyDown(campo, { key: 'Enter' })
      await waitFor(() => expect(mocks.cantidad).toHaveBeenCalledWith(expect.anything(), CLAVE, 5))
    })

    it.each(['0', '', '-1', '1,5', '1.5', 'abc', '10000000'])('la cantidad «%s» no se guarda y vuelve a la última válida', async (texto) => {
      await cargada()
      const campo = screen.getByRole('textbox', { name: 'Cantidad' }) as HTMLInputElement
      fireEvent.change(campo, { target: { value: texto } })
      fireEvent.blur(campo)
      await waitFor(() => expect((screen.getByRole('textbox', { name: 'Cantidad' }) as HTMLInputElement).value).toBe('2'))
      expect(mocks.cantidad).not.toHaveBeenCalled()
      expect(screen.getByText('Ingresá una cantidad entera de 1 a 9.999.999.')).toBeTruthy()
    })

    it('la misma cantidad no llama a la base', async () => {
      await cargada()
      const campo = screen.getByRole('textbox', { name: 'Cantidad' })
      fireEvent.change(campo, { target: { value: '2' } })
      fireEvent.blur(campo)
      expect(mocks.cantidad).not.toHaveBeenCalled()
    })

    it('«Quitar» saca la línea; quitar la última vuelve al estado vacío y el próximo producto reutiliza el borrador', async () => {
      await cargada()
      const vacia = { ...venta(), lineas: [] as ReturnType<typeof venta>['lineas'] }
      mocks.quitar.mockResolvedValue(vacia)
      fireEvent.click(screen.getByRole('button', { name: 'Quitar Joystick' }))
      await waitFor(() => expect(mocks.quitar).toHaveBeenCalledWith(expect.objectContaining({ id: 'c-1' }), CLAVE))
      expect(await screen.findByText('Todavía no hay productos')).toBeTruthy()
      mocks.agregar.mockResolvedValue(venta())
      await escanear(CODIGO)
      await waitFor(() => expect(mocks.agregar).toHaveBeenLastCalledWith(vacia, 'e-1', 'cf-1', 'p-1'))
      expect(await screen.findByText('Joystick')).toBeTruthy()
    })

    it('un conflicto de versión avisa y relee la venta sin perderla', async () => {
      await cargada()
      mocks.cantidad.mockRejectedValue({ code: 'PT412', message: 'otra persona' })
      mocks.releer.mockResolvedValue(conCantidad(4))
      vi.spyOn(console, 'error').mockImplementation(() => undefined)
      fireEvent.click(screen.getByRole('button', { name: 'Sumar uno a Joystick' }))
      expect(await screen.findByText(/Otra persona modificó este comprobante/)).toBeTruthy()
      await waitFor(() => expect((screen.getByRole('textbox', { name: 'Cantidad' }) as HTMLInputElement).value).toBe('4'))
      expect(mocks.releer).toHaveBeenCalledWith('c-1')
    })

    it('un precios_cambiaron avisa los precios y relee la venta', async () => {
      await cargada()
      mocks.cantidad.mockRejectedValue({ code: 'PT412', hint: 'precios_cambiaron' })
      mocks.releer.mockResolvedValue(conCantidad(2))
      fireEvent.click(screen.getByRole('button', { name: 'Sumar uno a Joystick' }))
      await waitFor(() => expect(screen.getByTestId('aviso-precios')).toHaveTextContent('Los precios cambiaron: revisá el total.'))
      expect(mocks.releer).toHaveBeenCalled()
    })

    it('un cambio de cantidad y un escaneo seguidos se aplican en orden', async () => {
      await cargada()
      let liberar: (valor: unknown) => void = () => undefined
      mocks.cantidad.mockImplementationOnce(() => new Promise((resolver) => { liberar = resolver }))
      mocks.agregar.mockClear()
      fireEvent.click(screen.getByRole('button', { name: 'Sumar uno a Joystick' }))
      await waitFor(() => expect(mocks.cantidad).toHaveBeenCalled())
      await escanear(CODIGO)
      expect(mocks.agregar).not.toHaveBeenCalled()
      mocks.agregar.mockResolvedValue(conCantidad(4))
      await act(async () => { liberar(conCantidad(3)) })
      await waitFor(() => expect(mocks.agregar).toHaveBeenCalledWith(expect.objectContaining({ lineas: [expect.objectContaining({ cantidad: 3 })] }), 'e-1', 'cf-1', 'p-1'))
    })

    it('al cambiar de tienda una corrección en vuelo de la tienda anterior no se muestra', async () => {
      const { rerender } = await cargada()
      let liberar: (valor: unknown) => void = () => undefined
      mocks.cantidad.mockImplementationOnce(() => new Promise((resolver) => { liberar = resolver }))
      fireEvent.click(screen.getByRole('button', { name: 'Sumar uno a Joystick' }))
      await waitFor(() => expect(mocks.cantidad).toHaveBeenCalled())
      mocks.empresas.mockReturnValue(empresasDe('e-2'))
      rerender(<VentaMostrador />)
      await act(async () => { liberar(conCantidad(3)) })
      expect(screen.queryByText('Joystick')).toBeNull()
      expect(screen.getByText(/se descartó la venta en curso/)).toBeTruthy()
      // El resultado de la otra tienda no se aplicó a la pantalla: al volver se ve la venta como estaba (cantidad 2, no 3).
      mocks.empresas.mockReturnValue(empresasDe('e-1'))
      rerender(<VentaMostrador />)
      expect((await screen.findByRole('textbox', { name: 'Cantidad' }) as HTMLInputElement).value).toBe('2')
    })
  })

  it('un código que llega mientras se resuelve el anterior no se pierde', async () => {
    mocks.agregar.mockResolvedValue(venta())
    const control: { liberar?: () => void } = {}
    mocks.buscar
      .mockImplementationOnce(() => new Promise((resolve) => {
        control.liberar = () => resolve({ producto_id: 'p-1', nombre: 'Joystick', sku: 'JOY', codigo_barras: CODIGO })
      }))
      .mockResolvedValue({ producto_id: 'p-1', nombre: 'Joystick', sku: 'JOY', codigo_barras: CODIGO })
    render(<VentaMostrador />)
    await escanear(CODIGO)
    // El lector manda el siguiente código mientras el primero todavía está en vuelo.
    await escanear(CODIGO)
    control.liberar?.()
    await waitFor(() => expect(mocks.agregar).toHaveBeenCalledTimes(2))
  })

  it('si la tienda cambia mientras se resuelve el escaneo, avisa que se descartó la venta', async () => {
    mocks.agregar.mockResolvedValue(venta('e-1'))
    const control: { liberar?: () => void } = {}
    mocks.buscar.mockImplementationOnce(() => new Promise((resolve) => {
      control.liberar = () => resolve({ producto_id: 'p-1', nombre: 'Joystick', sku: 'JOY', codigo_barras: CODIGO })
    }))
    const { rerender } = render(<VentaMostrador />)
    await escanear(CODIGO)
    mocks.empresas.mockReturnValue(empresasDe('e-2'))
    rerender(<VentaMostrador />)
    control.liberar?.()
    await waitFor(() => expect(mocks.agregar).toHaveBeenCalled())
    expect(await screen.findByText(/se descartó la venta en curso/)).toBeTruthy()
  })

  it('si no se pueden cargar las formas de pago, avisa del error y no dice que la tienda no tiene', async () => {
    // El error esperado se silencia en la consola (convención del repo): el log pendiente hace
    // que vitest cierre el worker con `EnvironmentTeardownError` y el shard termine en rojo
    // aunque todos los tests pasen.
    vi.spyOn(console, 'error').mockImplementation(() => undefined)
    mocks.formas.mockRejectedValue(new Error('red'))
    mocks.buscar.mockResolvedValue({ producto_id: 'p-1', nombre: 'Joystick', sku: 'JOY', codigo_barras: CODIGO })
    mocks.agregar.mockResolvedValue(venta())
    render(<VentaMostrador />)
    await escanear(CODIGO)
    expect(await screen.findByText(/No pudimos cargar las formas de pago/)).toBeTruthy()
    expect(screen.queryByText('Esta tienda no tiene formas de pago activas.')).toBeNull()
  })

  it('«Cobrar» confirma la factura y registra el cobro por el total', async () => {
    mocks.buscar.mockResolvedValue({ producto_id: 'p-1', nombre: 'Joystick', sku: 'JOY', codigo_barras: CODIGO })
    mocks.agregar.mockResolvedValue(venta())
    mocks.confirmar.mockResolvedValue(undefined)
    mocks.cobro.mockResolvedValue({})
    render(<VentaMostrador />)
    await escanear(CODIGO)
    const boton = await screen.findByRole('button', { name: 'Cobrar' })
    await waitFor(() => expect((boton as HTMLButtonElement).disabled).toBe(false))
    fireEvent.click(boton)
    expect(await screen.findByText(/Venta cobrada/)).toBeTruthy()
    expect(mocks.confirmar).toHaveBeenCalledWith('c-1')
    expect(mocks.cobro).toHaveBeenCalledWith('c-1', { forma_pago_id: 'f-1', cuenta_cobro_id: '', importe: '1210' })
  })

  it('si el cobro falla tras confirmar, el reintento no vuelve a confirmar', async () => {
    mocks.buscar.mockResolvedValue({ producto_id: 'p-1', nombre: 'Joystick', sku: 'JOY', codigo_barras: CODIGO })
    mocks.agregar.mockResolvedValue(venta())
    mocks.confirmar.mockResolvedValue(undefined)
    mocks.cobro.mockRejectedValueOnce({ code: 'XX000' }).mockResolvedValueOnce({})
    render(<VentaMostrador />)
    await escanear(CODIGO)
    const boton = await screen.findByRole('button', { name: 'Cobrar' })
    await waitFor(() => expect((boton as HTMLButtonElement).disabled).toBe(false))
    fireEvent.click(boton)
    expect(await screen.findByText(/no pudimos registrar el cobro/)).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Cobrar' }))
    expect(await screen.findByText(/Venta cobrada/)).toBeTruthy()
    expect(mocks.confirmar).toHaveBeenCalledTimes(1)
  })

  it('al cambiar de empresa se descarta la venta en curso con aviso', async () => {
    mocks.buscar.mockResolvedValue({ producto_id: 'p-1', nombre: 'Joystick', sku: 'JOY', codigo_barras: CODIGO })
    mocks.agregar.mockResolvedValue(venta('e-1'))
    const { rerender } = render(<VentaMostrador />)
    await escanear(CODIGO)
    await screen.findByText('Joystick')
    mocks.empresas.mockReturnValue(empresasDe('e-2'))
    rerender(<VentaMostrador />)
    expect(await screen.findByText(/se descartó la venta en curso/)).toBeTruthy()
    expect(screen.queryByText('Joystick')).toBeNull()
  })

  it('sin una tienda concreta («Todas») pide elegir una', () => {
    mocks.empresas.mockReturnValue(empresasDe(null))
    render(<VentaMostrador />)
    expect(screen.getByText('Elegí una tienda')).toBeTruthy()
    // FR-014: «Todas mis empresas» no habilita el mostrador (ni lector ni venta).
    expect(screen.queryByLabelText('Escaneá el código de barras o buscá por nombre o código web')).toBeNull()
    expect(screen.queryByRole('button', { name: 'Cobrar' })).toBeNull()
  })

  // --- Precio promocional (F-2, FR-016/FR-017/FR-018) ---
  const lineaDe = (id: string, productoId: string, descripcion: string, precio: number, referencia: number | null, cantidad = 1) => ({
    id, producto_id: productoId, deposito_id: 'd-1', descripcion, codigo: id, cantidad, precio_unitario: precio, precio_referencia: referencia,
    escala: 'x1', precio_manual: false, subtotal_sin_iva: precio * cantidad, iva: 0,
  })
  const ventaCon = (lineas: ReturnType<typeof lineaDe>[], total = 0) => ({
    ...venta(), lineas, total_sin_iva: total, iva: 0, total_con_iva: total,
  })
  const producto = (id: string) => ({ producto_id: id, nombre: id, sku: id, codigo_barras: CODIGO })

  it('una línea en promoción muestra el cobrado, el anterior tachado y «Promoción»; el total es la suma de las líneas', async () => {
    mocks.buscar.mockResolvedValue(producto('p-1'))
    mocks.agregar.mockResolvedValue(ventaCon([lineaDe('l-1', 'p-1', 'Joystick', 900, 1000)], 900))
    render(<VentaMostrador />)
    await escanear(CODIGO)
    const fila = (await screen.findByText('Joystick')).closest('tr') as HTMLElement
    expect(fila.querySelector('s')?.textContent).toBe('$ 1.000')
    expect(fila.textContent).toContain('Promoción')
    expect(fila.textContent).toContain('Precio anterior')
    expect(fila.textContent).toContain('Precio promocional')
    expect(fila.textContent).toContain('promoción')
    expect(screen.getByText(/Total:/).textContent).toMatch(/900/)
  })

  it('sin promoción (o con la bandera apagada) la fila no muestra tachado ni leyenda', async () => {
    mocks.buscar.mockResolvedValue(producto('p-1'))
    mocks.agregar.mockResolvedValue(ventaCon([lineaDe('l-1', 'p-1', 'Joystick', 1000, null)], 1000))
    render(<VentaMostrador />)
    await escanear(CODIGO)
    const fila = (await screen.findByText('Joystick')).closest('tr') as HTMLElement
    expect(fila.querySelector('s')).toBeNull()
    expect(fila.textContent).not.toContain('Promoción')
    expect(fila.textContent).not.toContain('Precio anterior')
    expect(fila.textContent).toContain('escala x1')
    expect(screen.queryByText(/Los precios cambiaron/)).toBeNull()
  })

  it('F-PRE-23: una línea con descuento por total muestra «Por monto −5 %» con el helper compartido (lo decide el servidor)', async () => {
    mocks.buscar.mockResolvedValue(producto('p-1'))
    mocks.agregar.mockResolvedValue({
      ...ventaCon([{ ...lineaDe('l-1', 'p-1', 'Joystick', 950, null), total_descuento_pct: 5 } as ReturnType<typeof lineaDe>], 950),
      total_referencia_con_iva: 260000, total_tramo_desde: 250000, total_tramo_pct: 5,
    })
    render(<VentaMostrador />)
    await escanear(CODIGO)
    const fila = (await screen.findByText('Joystick')).closest('tr') as HTMLElement
    expect(fila.textContent).toContain('Por monto \u22125 %')
    expect(fila.textContent).not.toContain('tope del producto')
  })

  it('F-PRE-23: al cambiar de empresa con una venta con descuento por total se descarta con aviso y no se guarda ni cobra nada de la tienda anterior', async () => {
    mocks.buscar.mockResolvedValue(producto('p-1'))
    mocks.agregar.mockResolvedValue({
      ...ventaCon([{ ...lineaDe('l-1', 'p-1', 'Joystick', 950, null), total_descuento_pct: 5 } as ReturnType<typeof lineaDe>], 950),
      empresa_id: 'e-1', total_referencia_con_iva: 260000, total_tramo_desde: 250000, total_tramo_pct: 5,
    })
    const { rerender } = render(<VentaMostrador />)
    await escanear(CODIGO)
    await screen.findByText('Joystick')
    mocks.empresas.mockReturnValue(empresasDe('e-2'))
    rerender(<VentaMostrador />)
    expect(await screen.findByText(/se descartó la venta en curso/)).toBeTruthy()
    expect(screen.queryByText('Joystick')).toBeNull()
    expect(screen.queryByText(/Por monto/)).toBeNull()
    expect(mocks.confirmar).not.toHaveBeenCalled()
    expect(mocks.cobro).not.toHaveBeenCalled()
  })

  it('si una promoción vence entre dos escaneos avisa que los precios cambiaron, sin bloquear el escaneo', async () => {
    mocks.buscar.mockResolvedValueOnce(producto('p-1')).mockResolvedValueOnce(producto('p-2')).mockResolvedValueOnce(producto('p-2'))
    mocks.agregar
      .mockResolvedValueOnce(ventaCon([lineaDe('l-1', 'p-1', 'Joystick', 900, 1000)], 900))
      .mockResolvedValueOnce(ventaCon([lineaDe('l-2', 'p-1', 'Joystick', 1000, null), lineaDe('l-3', 'p-2', 'Cable', 200, null)], 1200))
      .mockResolvedValueOnce(ventaCon([lineaDe('l-4', 'p-1', 'Joystick', 1000, null), lineaDe('l-5', 'p-2', 'Cable', 200, null, 2)], 1400))
    render(<VentaMostrador />)
    await escanear(CODIGO)
    await screen.findByText('Joystick')
    expect(screen.queryByText(/Los precios cambiaron/)).toBeNull()
    await escanear(CODIGO)
    const aviso = await screen.findByText(/Los precios cambiaron: revisá el total/)
    expect(aviso.closest('[role="status"]')).not.toBeNull()
    // Informativo: el lector sigue habilitado y se puede escanear otra vez.
    expect((screen.getByLabelText('Escaneá el código de barras o buscá por nombre o código web') as HTMLInputElement).disabled).toBe(false)
    await escanear(CODIGO)
    await waitFor(() => expect(mocks.agregar).toHaveBeenCalledTimes(3))
  })

  it('un escaneo sin cambios de precio no muestra el aviso', async () => {
    mocks.buscar.mockResolvedValue(producto('p-2'))
    mocks.agregar
      .mockResolvedValueOnce(ventaCon([lineaDe('l-1', 'p-1', 'Joystick', 900, 1000)], 900))
      .mockResolvedValueOnce(ventaCon([lineaDe('l-2', 'p-1', 'Joystick', 900, 1000), lineaDe('l-3', 'p-2', 'Cable', 200, null)], 1100))
    render(<VentaMostrador />)
    await escanear(CODIGO)
    await screen.findByText('Joystick')
    await escanear(CODIGO)
    await screen.findByText('Cable')
    expect(screen.queryByText(/Los precios cambiaron/)).toBeNull()
  })

  it('«precios_cambiaron» al cobrar: re-guarda las líneas, avisa, no cobra solo y el cobro posterior usa el total nuevo', async () => {
    mocks.buscar.mockResolvedValue(producto('p-1'))
    mocks.agregar.mockResolvedValue(ventaCon([lineaDe('l-1', 'p-1', 'Joystick', 900, 1000)], 900))
    mocks.repreciar.mockResolvedValue(ventaCon([lineaDe('l-9', 'p-1', 'Joystick', 1000, null)], 1000))
    mocks.confirmar
      .mockRejectedValueOnce({ code: '40001', hint: 'precios_cambiaron', message: 'precios cambiaron' })
      .mockResolvedValueOnce(undefined)
    mocks.cobro.mockResolvedValue({})
    render(<VentaMostrador />)
    await escanear(CODIGO)
    const boton = await screen.findByRole('button', { name: 'Cobrar' })
    await waitFor(() => expect((boton as HTMLButtonElement).disabled).toBe(false))
    fireEvent.click(boton)
    expect(await screen.findByText(/Los precios cambiaron: revisá el total y cobrá de nuevo/)).toBeTruthy()
    expect(mocks.repreciar).toHaveBeenCalledTimes(1)
    expect(mocks.cobro).not.toHaveBeenCalled()
    expect(mocks.confirmar).toHaveBeenCalledTimes(1)
    expect(screen.queryByRole('alert')).toBeNull()
    // Las líneas nuevas ya no están en promoción y el total es el recargado.
    expect(screen.getByText(/Total:/).textContent).toMatch(/1\.000/)
    fireEvent.click(screen.getByRole('button', { name: 'Cobrar' }))
    expect(await screen.findByText(/Venta cobrada/)).toBeTruthy()
    expect(mocks.confirmar).toHaveBeenCalledTimes(2)
    expect(mocks.cobro).toHaveBeenCalledWith('c-1', expect.objectContaining({ importe: '1000' }))
  })

  it('si cambió la lista de precios el aviso del cobro lo dice y no cobra solo', async () => {
    mocks.buscar.mockResolvedValue(producto('p-1'))
    mocks.agregar.mockResolvedValue(ventaCon([lineaDe('l-1', 'p-1', 'Joystick', 800, null)], 800))
    mocks.repreciar.mockResolvedValue(ventaCon([lineaDe('l-9', 'p-1', 'Joystick', 750, null)], 750))
    mocks.confirmar.mockRejectedValueOnce({ code: '40001', hint: 'precios_cambiaron', details: 'lista_precios', message: 'precios cambiaron' })
    render(<VentaMostrador />)
    await escanear(CODIGO)
    const boton = await screen.findByRole('button', { name: 'Cobrar' })
    await waitFor(() => expect((boton as HTMLButtonElement).disabled).toBe(false))
    fireEvent.click(boton)
    expect(await screen.findByText(/El precio de la lista cambió: revisá el total y cobrá de nuevo/)).toBeTruthy()
    expect(mocks.cobro).not.toHaveBeenCalled()
    expect(screen.queryByText(/Los precios cambiaron/)).toBeNull()
  })

  it('una línea que fijó una lista muestra «Lista: nombre ±n %»; con promoción ganadora aclara que rige la promoción; sin lista no aparece', async () => {
    mocks.buscar.mockResolvedValue(producto('p-1'))
    const conLista = { lista_nombre: 'Revendedores', lista_ajuste_pct: -20 }
    mocks.agregar.mockResolvedValue(ventaCon([
      { ...lineaDe('l-1', 'p-1', 'Joystick', 800, null), ...conLista },
      { ...lineaDe('l-2', 'p-2', 'Teclado', 500, 800), ...conLista },
      lineaDe('l-3', 'p-3', 'Cable', 300, null),
    ], 1600))
    render(<VentaMostrador />)
    await escanear(CODIGO)
    const filaJoystick = (await screen.findByText('Joystick')).closest('tr') as HTMLElement
    expect(filaJoystick.textContent).toContain('Lista: Revendedores \u221220 %')
    expect(filaJoystick.textContent).not.toContain('rige la promoción')
    const filaTeclado = (await screen.findByText('Teclado')).closest('tr') as HTMLElement
    expect(filaTeclado.textContent).toContain('Lista: Revendedores \u221220 % (rige la promoción)')
    const filaCable = (await screen.findByText('Cable')).closest('tr') as HTMLElement
    expect(filaCable.textContent).not.toContain('Lista:')
  })

  it('si la lista lleva una línea a cero muestra el mensaje de la base con el nombre del producto', async () => {
    mocks.buscar.mockResolvedValue(producto('p-1'))
    mocks.agregar.mockRejectedValueOnce({
      code: '22023',
      message: 'El producto «Tornillo» (línea 1) queda sin precio con la lista de precios del cliente (el descuento lo lleva a cero)',
    })
    render(<VentaMostrador />)
    await escanear(CODIGO)
    expect(await screen.findByText(/El producto «Tornillo» \(línea 1\) queda sin precio con la lista de precios del cliente/)).toBeTruthy()
  })

  it('un 40001 sin hint (conflicto de edición) NO se trata como precios cambiados', async () => {
    mocks.buscar.mockResolvedValue(producto('p-1'))
    mocks.agregar.mockResolvedValue(ventaCon([lineaDe('l-1', 'p-1', 'Joystick', 900, 1000)], 900))
    mocks.confirmar.mockRejectedValueOnce({ code: '40001', message: 'conflicto' })
    render(<VentaMostrador />)
    await escanear(CODIGO)
    const boton = await screen.findByRole('button', { name: 'Cobrar' })
    await waitFor(() => expect((boton as HTMLButtonElement).disabled).toBe(false))
    fireEvent.click(boton)
    await waitFor(() => expect(screen.getByRole('alert')).toBeTruthy())
    expect(mocks.repreciar).not.toHaveBeenCalled()
    expect(screen.queryByText(/cobrá de nuevo/)).toBeNull()
  })

  it('si repreciarVenta falla muestra «No pudimos actualizar los precios», no el engañoso de agregar producto', async () => {
    mocks.buscar.mockResolvedValue(producto('p-1'))
    mocks.agregar.mockResolvedValue(ventaCon([lineaDe('l-1', 'p-1', 'Joystick', 900, 1000)], 900))
    mocks.confirmar.mockRejectedValueOnce({ code: '40001', hint: 'precios_cambiaron' })
    mocks.repreciar.mockRejectedValue({ code: 'XX000', message: 'boom' })
    render(<VentaMostrador />)
    await escanear(CODIGO)
    const boton = await screen.findByRole('button', { name: 'Cobrar' })
    await waitFor(() => expect((boton as HTMLButtonElement).disabled).toBe(false))
    fireEvent.click(boton)
    expect(await screen.findByRole('alert')).toHaveTextContent('No pudimos actualizar los precios. Probá de nuevo.')
    expect(screen.queryByText(/No pudimos agregar el producto/)).toBeNull()
    expect(screen.queryByText(/cobrá de nuevo/)).toBeNull()
    expect(mocks.cobro).not.toHaveBeenCalled()
  })

  it('el aviso va en una región viva que ya existe antes de aparecer y no roba el foco', async () => {
    mocks.buscar.mockResolvedValueOnce(producto('p-1')).mockResolvedValueOnce(producto('p-2'))
    mocks.agregar
      .mockResolvedValueOnce(ventaCon([lineaDe('l-1', 'p-1', 'Joystick', 900, 1000)], 900))
      .mockResolvedValueOnce(ventaCon([lineaDe('l-2', 'p-1', 'Joystick', 1000, null), lineaDe('l-3', 'p-2', 'Cable', 200, null)], 1200))
    render(<VentaMostrador />)
    const region = screen.getByTestId('aviso-precios')
    expect(region).toHaveAttribute('role', 'status')
    expect(region).toHaveAttribute('aria-live', 'polite')
    expect(region).toBeEmptyDOMElement()
    await escanear(CODIGO)
    await screen.findByText('Joystick')
    const campo = screen.getByLabelText('Escaneá el código de barras o buscá por nombre o código web')
    campo.focus()
    await escanear(CODIGO)
    await waitFor(() => expect(region).toHaveTextContent('Los precios cambiaron: revisá el total.'))
    expect(screen.getByTestId('aviso-precios')).toBe(region)
    expect(document.activeElement).toBe(campo)
  })

  describe('stock a la vista y cobro frenado (F-VTA-41)', () => {
    const fila = (disponible: number, estado_stock: string, extra: object = {}) =>
      ({ linea_id: 'l-1', producto_id: 'p-1', deposito_id: 'd-1', disponible, estado_stock, ...extra })
    const cargar = async () => {
      mocks.buscar.mockResolvedValue({ producto_id: 'p-1', nombre: 'Joystick', sku: 'JOY', codigo_barras: CODIGO })
      mocks.agregar.mockResolvedValue(venta())
      const vista = render(<VentaMostrador />)
      await escanear(CODIGO)
      await screen.findByText('Joystick')
      return vista
    }
    const cobrar = () => screen.getByRole('button', { name: 'Cobrar' }) as HTMLButtonElement
    const AVISO = 'Hay productos sin stock suficiente en esta tienda. Quitalos o bajá la cantidad para cobrar.'

    it('la tabla suma la columna «Stock» con las marcas por línea (con stock: «12 disponibles» y Cobrar habilitado)', async () => {
      mocks.stock.mockResolvedValue([fila(12, 'disponible')])
      await cargar()
      expect(screen.getByRole('columnheader', { name: 'Stock' })).toBeTruthy()
      expect(await screen.findByText('12 disponibles')).toBeTruthy()
      expect(screen.queryByText(AVISO)).toBeNull()
      await waitFor(() => expect(cobrar().disabled).toBe(false))
      expect(mocks.stock).toHaveBeenCalledWith('c-1')
    })

    it('«Sin stock»: se carga, aparece el aviso y Cobrar queda deshabilitado con la razón accesible', async () => {
      mocks.stock.mockResolvedValue([fila(0, 'sin_stock')])
      await cargar()
      expect(await screen.findByText('Sin stock')).toBeTruthy()
      const aviso = await screen.findByRole('alert', { name: '' })
      expect(aviso.textContent).toBe(AVISO)
      expect(cobrar().disabled).toBe(true)
      expect(cobrar().getAttribute('aria-describedby')).toBe(aviso.id)
    })

    it('pedir más de lo que hay marca «Hay N» y frena el cobro', async () => {
      mocks.stock.mockResolvedValue([fila(1, 'disponible')])
      await cargar()
      expect(await screen.findByText('Hay 1')).toBeTruthy()
      expect(screen.getByText(AVISO)).toBeTruthy()
      expect(cobrar().disabled).toBe(true)
    })

    it('el stock bajo se marca pero no frena el cobro', async () => {
      mocks.stock.mockResolvedValue([fila(3, 'stock_bajo')])
      await cargar()
      expect(await screen.findByText('Stock bajo · 3')).toBeTruthy()
      expect(screen.queryByText(AVISO)).toBeNull()
      await waitFor(() => expect(cobrar().disabled).toBe(false))
    })

    it('un producto «a pedido» se marca «A pedido», no genera el aviso y no frena el cobro', async () => {
      mocks.stock.mockResolvedValue([fila(0, 'a_pedido')])
      await cargar()
      expect(await screen.findByText('A pedido')).toBeTruthy()
      expect(screen.queryByText(AVISO)).toBeNull()
      await waitFor(() => expect(cobrar().disabled).toBe(false))
    })

    it('bajar la cantidad hasta el disponible quita el aviso y habilita Cobrar', async () => {
      mocks.stock.mockResolvedValue([fila(1, 'disponible')])
      await cargar()
      await screen.findByText(AVISO)
      mocks.stock.mockResolvedValue([fila(1, 'disponible')])
      mocks.cantidad.mockResolvedValue({ ...venta(), updated_at: 't2', lineas: [{ ...venta().lineas[0], cantidad: 1 }] })
      fireEvent.click(screen.getByRole('button', { name: 'Restar uno a Joystick' }))
      await waitFor(() => expect(screen.queryByText(AVISO)).toBeNull())
      expect(screen.getByText('1 disponibles')).toBeTruthy()
      await waitFor(() => expect(cobrar().disabled).toBe(false))
    })

    it('quitar la línea sin stock quita el aviso', async () => {
      mocks.stock.mockResolvedValue([fila(0, 'sin_stock')])
      await cargar()
      await screen.findByText(AVISO)
      mocks.quitar.mockResolvedValue({ ...venta(), lineas: [] })
      fireEvent.click(screen.getByRole('button', { name: 'Quitar Joystick' }))
      await waitFor(() => expect(screen.queryByText(AVISO)).toBeNull())
    })

    it('si falla la lectura del stock avisa con «Reintentar» y no bloquea Cobrar', async () => {
      mocks.stock.mockRejectedValue({ code: '42501' })
      vi.spyOn(console, 'error').mockImplementation(() => undefined)
      await cargar()
      expect(await screen.findByText(/No pudimos leer el stock de esta venta/)).toBeTruthy()
      expect(screen.queryByText(AVISO)).toBeNull()
      await waitFor(() => expect(cobrar().disabled).toBe(false))
      mocks.stock.mockResolvedValue([fila(12, 'disponible')])
      fireEvent.click(screen.getByRole('button', { name: 'Reintentar' }))
      expect(await screen.findByText('12 disponibles')).toBeTruthy()
      expect(screen.queryByText(/No pudimos leer el stock/)).toBeNull()
    })

    it('si entre ver y cobrar baja el stock, el servidor rechaza: se muestra su motivo, se actualizan las marcas y no se cobra', async () => {
      mocks.stock.mockResolvedValue([fila(5, 'disponible')])
      await cargar()
      await screen.findByText('5 disponibles')
      mocks.confirmar.mockRejectedValue({ code: 'P0001', hint: 'stock', message: 'No hay stock suficiente de Joystick (hay 1)' })
      vi.spyOn(console, 'error').mockImplementation(() => undefined)
      mocks.stock.mockResolvedValue([fila(1, 'disponible')])
      fireEvent.click(cobrar())
      expect(await screen.findByText(/No hay stock suficiente de Joystick \(hay 1\)/)).toBeTruthy()
      expect(mocks.cobro).not.toHaveBeenCalled()
      expect(await screen.findByText('Hay 1')).toBeTruthy()
      expect(screen.getByText(AVISO)).toBeTruthy()
    })

    it('una cantidad fuera de rango que rechaza la base conserva la anterior y muestra el mensaje', async () => {
      await cargar()
      mocks.cantidad.mockRejectedValue({ code: '22023', hint: 'cantidad', message: 'x' })
      mocks.releer.mockResolvedValue(venta())
      vi.spyOn(console, 'error').mockImplementation(() => undefined)
      fireEvent.click(screen.getByRole('button', { name: 'Sumar uno a Joystick' }))
      expect(await screen.findByText('Ingresá una cantidad entera de 1 a 9.999.999.')).toBeTruthy()
      expect((screen.getByRole('textbox', { name: 'Cantidad' }) as HTMLInputElement).value).toBe('2')
    })

    it('la línea 201 se rechaza con un mensaje claro y la venta sigue como estaba', async () => {
      await cargar()
      mocks.buscar.mockResolvedValue({ producto_id: 'p-2', nombre: 'Otro', sku: 'OTR', codigo_barras: '7790000000002' })
      mocks.agregar.mockRejectedValue({ code: '22023', hint: 'lineas', message: 'Un comprobante admite hasta 200 líneas' })
      vi.spyOn(console, 'error').mockImplementation(() => undefined)
      await escanear('7790000000002')
      expect(await screen.findByText('Una venta admite hasta 200 líneas. Quitá alguna para agregar otro producto.')).toBeTruthy()
      expect((screen.getByRole('textbox', { name: 'Cantidad' }) as HTMLInputElement).value).toBe('2')
    })

    it('tras un guardado las marcas anteriores siguen visibles mientras llega la lectura nueva (sin parpadeo) y Cobrar espera', async () => {
      mocks.stock.mockResolvedValue([fila(12, 'disponible')])
      await cargar()
      await screen.findByText('12 disponibles')
      let liberar: (valor: unknown) => void = () => undefined
      mocks.stock.mockImplementationOnce(() => new Promise((resolver) => { liberar = resolver }))
      mocks.cantidad.mockResolvedValue({ ...venta(), updated_at: 't2', lineas: [{ ...venta().lineas[0], cantidad: 3 }] })
      fireEvent.click(screen.getByRole('button', { name: 'Sumar uno a Joystick' }))
      await waitFor(() => expect(mocks.stock).toHaveBeenCalledTimes(2))
      expect(screen.getByText('12 disponibles')).toBeTruthy()
      expect(cobrar().disabled).toBe(true)
      await act(async () => { liberar([fila(12, 'disponible')]) })
      await waitFor(() => expect(cobrar().disabled).toBe(false))
    })

    it('al cambiar de tienda el stock de la tienda anterior no se muestra ni se usa', async () => {
      mocks.stock.mockResolvedValue([fila(0, 'sin_stock')])
      const { rerender } = await cargar()
      await screen.findByText(AVISO)
      mocks.empresas.mockReturnValue(empresasDe('e-2'))
      rerender(<VentaMostrador />)
      expect(screen.queryByText(AVISO)).toBeNull()
      expect(screen.queryByText('Sin stock')).toBeNull()
      mocks.empresas.mockReturnValue(empresasDe('e-1'))
      mocks.stock.mockResolvedValue([fila(12, 'disponible')])
      rerender(<VentaMostrador />)
      expect(await screen.findByText('12 disponibles')).toBeTruthy()
      expect(screen.queryByText(AVISO)).toBeNull()
    })
  })
})
