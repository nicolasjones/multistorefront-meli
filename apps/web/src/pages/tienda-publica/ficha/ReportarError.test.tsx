import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({ capacidad: vi.fn(), enviar: vi.fn() }))

vi.mock('../../../lib/tiendaReportarError', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../lib/tiendaReportarError')>()),
  leerCapacidadReportarError: mocks.capacidad,
  enviarReporteError: mocks.enviar,
}))

import { ReportarError, TEXTO_CONFIRMACION_REPORTE, TEXTO_ERROR_REPORTE } from './ReportarError'

const PRODUCTOS = [{ id: 'p1', nombre: 'Alfa' }, { id: 'p2', nombre: 'Beta' }]
const abrir = async () => fireEvent.click(await screen.findByRole('button', { name: 'Reportar un error' }))
const escribir = (descripcion = 'La foto no carga en la ficha') =>
  fireEvent.change(screen.getByLabelText(/^Qué falla/), { target: { value: descripcion } })
const enviar = () => fireEvent.click(screen.getByRole('button', { name: 'Enviar reporte' }))

describe('ReportarError', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.capacidad.mockResolvedValue(true)
    mocks.enviar.mockResolvedValue({ estado: 'ok' })
  })

  it('bandera apagada: no dibuja nada', async () => {
    mocks.capacidad.mockResolvedValue(false)
    const { container } = render(<ReportarError host="h" pagina="ficha" productos={[PRODUCTOS[0]]} />)
    await waitFor(() => expect(mocks.capacidad).toHaveBeenCalledWith('h'))
    expect(container).toBeEmptyDOMElement()
  })

  it('la lectura de la capacidad falla: no dibuja nada', async () => {
    mocks.capacidad.mockRejectedValue(new Error('caído'))
    const { container } = render(<ReportarError host="h" pagina="ficha" productos={[PRODUCTOS[0]]} />)
    await waitFor(() => expect(mocks.capacidad).toHaveBeenCalled())
    expect(container).toBeEmptyDOMElement()
  })

  it('descripción vacía: error por campo asociado y no envía', async () => {
    render(<ReportarError host="h" pagina="ficha" productos={[PRODUCTOS[0]]} />)
    await abrir()
    enviar()
    const campo = screen.getByLabelText(/^Qué falla/)
    expect(campo).toHaveAttribute('aria-invalid', 'true')
    expect(document.getElementById(campo.getAttribute('aria-describedby') ?? '')).toHaveTextContent(/entre 10 y 1000/)
    expect(mocks.enviar).not.toHaveBeenCalled()
  })

  it('desde la ficha envía el producto, la página y el texto; muestra la confirmación', async () => {
    render(<ReportarError host="h" pagina="ficha" productos={[PRODUCTOS[0]]} />)
    await abrir()
    escribir()
    fireEvent.change(screen.getByLabelText(/^Nombre/), { target: { value: 'Ana' } })
    enviar()
    expect(await screen.findByText(TEXTO_CONFIRMACION_REPORTE)).toBeInTheDocument()
    expect(mocks.enviar).toHaveBeenCalledWith('h', { descripcion: 'La foto no carga en la ficha', nombre: 'Ana', contacto: '' }, 'ficha', 'p1')
  })

  it('desde el carrito: sin elegir va sin producto; eligiendo una línea viaja esa', async () => {
    render(<ReportarError host="h" pagina="carrito" productos={PRODUCTOS} />)
    await abrir()
    escribir()
    enviar()
    await screen.findByText(TEXTO_CONFIRMACION_REPORTE)
    expect(mocks.enviar).toHaveBeenLastCalledWith('h', expect.anything(), 'carrito', null)
    fireEvent.click(screen.getByRole('button', { name: 'Cerrar' }))
    await waitFor(() => expect(screen.queryByText(TEXTO_CONFIRMACION_REPORTE)).not.toBeInTheDocument())
    await abrir()
    fireEvent.mouseDown(screen.getByLabelText('¿Sobre qué producto?'))
    fireEvent.click(await screen.findByRole('option', { name: 'Beta' }))
    escribir('El precio de Beta no cuadra')
    enviar()
    await screen.findByText(TEXTO_CONFIRMACION_REPORTE)
    expect(mocks.enviar).toHaveBeenLastCalledWith('h', expect.anything(), 'carrito', 'p2')
  })

  it('error del envío: aviso con «Reintentar» que vuelve a enviar y conserva lo escrito', async () => {
    mocks.enviar.mockResolvedValueOnce({ estado: 'error' })
    render(<ReportarError host="h" pagina="ficha" productos={[PRODUCTOS[0]]} />)
    await abrir()
    escribir()
    enviar()
    expect(await screen.findByText(TEXTO_ERROR_REPORTE)).toBeInTheDocument()
    expect(screen.getByLabelText(/^Qué falla/)).toHaveValue('La foto no carga en la ficha')
    fireEvent.click(screen.getByRole('button', { name: 'Reintentar' }))
    expect(await screen.findByText(TEXTO_CONFIRMACION_REPORTE)).toBeInTheDocument()
    expect(mocks.enviar).toHaveBeenCalledTimes(2)
  })

  it('límite: avisa los minutos de espera', async () => {
    mocks.enviar.mockResolvedValue({ estado: 'limite', esperaSegundos: 125 })
    render(<ReportarError host="h" pagina="ficha" productos={[PRODUCTOS[0]]} />)
    await abrir()
    escribir()
    enviar()
    expect(await screen.findByText(/Probá de nuevo en 3 minutos/)).toBeInTheDocument()
  })

  it('campo inválido según el servidor: lo marca', async () => {
    mocks.enviar.mockResolvedValue({ estado: 'invalido', campos: ['contacto'] })
    render(<ReportarError host="h" pagina="ficha" productos={[PRODUCTOS[0]]} />)
    await abrir()
    escribir()
    enviar()
    await waitFor(() => expect(screen.getByLabelText(/^Correo o teléfono/)).toHaveAttribute('aria-invalid', 'true'))
  })

  it('un <script> o un javascript: se envía tal cual como texto: ni se interpreta ni se limpia en el cliente (el servidor y la bandeja lo tratan como texto)', async () => {
    render(<ReportarError host="h" pagina="ficha" productos={[PRODUCTOS[0]]} />)
    await abrir()
    escribir('<script>alert(1)</script> javascript:alert(1) falla')
    enviar()
    await screen.findByText(TEXTO_CONFIRMACION_REPORTE)
    expect(mocks.enviar).toHaveBeenCalledWith('h', expect.objectContaining({ descripcion: '<script>alert(1)</script> javascript:alert(1) falla' }), 'ficha', 'p1')
    expect(document.querySelector('script')).toBeNull()
  })
})
