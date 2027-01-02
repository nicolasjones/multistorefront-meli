import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({ sugerir: vi.fn() }))

vi.mock('../../lib/ventasMostrador', async (original) => ({
  ...(await original<typeof import('../../lib/ventasMostrador')>()),
  buscarProductosMostrador: mocks.sugerir,
}))

import { BuscadorMostrador } from './BuscadorMostrador'

const ROTULO = 'Escaneá el código de barras o buscá por nombre o código web'
const sugerencia = (id: string, nombre: string) => ({
  producto_id: id, nombre, sku: 'S', codigo_web: 'W-1', codigo_barras: '7790001000011', precio_con_iva: 1210, disponible: 12, estado_stock: 'disponible',
})

function montar(props: Partial<React.ComponentProps<typeof BuscadorMostrador>> = {}) {
  const onEscanear = vi.fn()
  const onAgregar = vi.fn()
  const vista = render(<BuscadorMostrador empresaId="e-1" onEscanear={onEscanear} onAgregar={onAgregar} {...props} />)
  const campo = screen.getByLabelText(ROTULO) as HTMLInputElement
  return { ...vista, campo, onEscanear, onAgregar }
}
const escribir = (campo: HTMLElement, texto: string) => fireEvent.change(campo, { target: { value: texto } })

describe('BuscadorMostrador (F-VTA-40)', () => {
  beforeEach(() => vi.clearAllMocks())

  it('espera un momento antes de buscar y solo busca desde 2 caracteres', async () => {
    mocks.sugerir.mockResolvedValue([])
    const { campo } = montar()
    escribir(campo, 'j')
    await act(async () => { await new Promise((r) => setTimeout(r, 400)) })
    expect(mocks.sugerir).not.toHaveBeenCalled()
    escribir(campo, 'jo')
    escribir(campo, 'joy')
    expect(mocks.sugerir).not.toHaveBeenCalled()
    await waitFor(() => expect(mocks.sugerir).toHaveBeenCalledTimes(1))
    expect(mocks.sugerir).toHaveBeenCalledWith('e-1', 'joy')
  })

  it('ignora la respuesta de una búsqueda vieja cuando ya se escribió otra cosa', async () => {
    let primera: (lista: unknown[]) => void = () => undefined
    mocks.sugerir
      .mockImplementationOnce(() => new Promise((resolver) => { primera = resolver }))
      .mockResolvedValueOnce([sugerencia('p-2', 'Joystick nuevo')])
    const { campo } = montar()
    escribir(campo, 'joy')
    await waitFor(() => expect(mocks.sugerir).toHaveBeenCalledTimes(1))
    escribir(campo, 'joys')
    expect(await screen.findByText('Joystick nuevo')).toBeTruthy()
    await act(async () => { primera([sugerencia('p-1', 'Joystick viejo')]) })
    expect(screen.queryByText('Joystick viejo')).toBeNull()
    expect(screen.getByText('Joystick nuevo')).toBeTruthy()
  })

  it('las flechas recorren la lista y Enter agrega la resaltada', async () => {
    mocks.sugerir.mockResolvedValue([sugerencia('p-1', 'Joystick uno'), sugerencia('p-2', 'Joystick dos')])
    const { campo, onAgregar } = montar()
    escribir(campo, 'joy')
    await screen.findByText('Joystick dos')
    fireEvent.keyDown(campo, { key: 'ArrowDown' })
    fireEvent.keyDown(campo, { key: 'ArrowDown' })
    fireEvent.keyDown(campo, { key: 'Enter' })
    await waitFor(() => expect(onAgregar).toHaveBeenCalledWith(expect.objectContaining({ producto_id: 'p-2' })))
  })

  it('Esc cierra las sugerencias sin borrar lo escrito', async () => {
    mocks.sugerir.mockResolvedValue([sugerencia('p-1', 'Joystick uno')])
    const { campo } = montar()
    escribir(campo, 'joy')
    await screen.findByRole('listbox')
    fireEvent.keyDown(campo, { key: 'Escape' })
    await waitFor(() => expect(screen.queryByRole('listbox')).toBeNull())
    expect(campo.value).toBe('joy')
  })

  it('13 dígitos + Enter va por el escaneo exacto sin consultar la lista', async () => {
    const { campo, onEscanear, onAgregar } = montar()
    escribir(campo, '7790001000011')
    fireEvent.keyDown(campo, { key: 'Enter' })
    fireEvent.submit(campo.closest('form') as HTMLFormElement)
    await waitFor(() => expect(onEscanear).toHaveBeenCalledWith('7790001000011'))
    expect(mocks.sugerir).not.toHaveBeenCalled()
    expect(onAgregar).not.toHaveBeenCalled()
    expect(campo.value).toBe('')
  })

  it('«Agregar» con el texto recién escrito busca ahora y agrega la primera', async () => {
    mocks.sugerir.mockResolvedValue([sugerencia('p-1', 'Joystick uno')])
    const { campo, onAgregar } = montar()
    escribir(campo, 'joy')
    fireEvent.click(screen.getByRole('button', { name: 'Agregar' }))
    await waitFor(() => expect(onAgregar).toHaveBeenCalledWith(expect.objectContaining({ producto_id: 'p-1' })))
  })

  it('un fallo de la búsqueda se avisa y no agrega nada', async () => {
    mocks.sugerir.mockRejectedValue(new Error('caído'))
    vi.spyOn(console, 'error').mockImplementation(() => undefined)
    const { campo, onAgregar } = montar()
    escribir(campo, 'joy')
    expect(await screen.findByText('No pudimos buscar productos. Probá de nuevo.')).toBeTruthy()
    expect(onAgregar).not.toHaveBeenCalled()
  })

  it('cada sugerencia muestra código web, código de barras, marca de stock y precio con IVA', async () => {
    mocks.sugerir.mockResolvedValue([sugerencia('p-1', 'Joystick uno')])
    const { campo } = montar()
    escribir(campo, 'joy')
    await screen.findByText('Joystick uno')
    expect(screen.getByText(/Código web W-1 · 7790001000011/)).toBeTruthy()
    expect(screen.getByText('12 disponibles')).toBeTruthy()
    expect(screen.getByText(/1\.210/)).toBeTruthy()
  })

  it('anuncia a los lectores de pantalla cuántas sugerencias hay y cuando no hay coincidencias', async () => {
    mocks.sugerir.mockResolvedValueOnce([sugerencia('p-1', 'Joystick uno'), sugerencia('p-2', 'Joystick dos')]).mockResolvedValueOnce([])
    const { campo } = montar()
    escribir(campo, 'joy')
    await waitFor(() => expect(screen.getAllByRole('status').some((r) => r.textContent === '2 productos sugeridos')).toBe(true))
    escribir(campo, 'xyz')
    await waitFor(() => expect(screen.getAllByRole('status').some((r) => r.textContent === 'No encontramos productos para «xyz»')).toBe(true))
  })

  it('tocar la tercera sugerencia agrega la tercera', async () => {
    mocks.sugerir.mockResolvedValue([sugerencia('p-1', 'Uno'), sugerencia('p-2', 'Dos'), sugerencia('p-3', 'Tres')])
    const { campo, onAgregar } = montar()
    escribir(campo, 'joy')
    fireEvent.click(await screen.findByText('Tres'))
    await waitFor(() => expect(onAgregar).toHaveBeenCalledWith(expect.objectContaining({ producto_id: 'p-3' })))
  })

  it('Enter sin opción resaltada no se consume: el envío del formulario agrega la primera', async () => {
    mocks.sugerir.mockResolvedValue([sugerencia('p-1', 'Joystick uno')])
    const { campo, onAgregar } = montar()
    escribir(campo, 'joy')
    await screen.findByText('Joystick uno')
    // fireEvent devuelve false si alguien llamó a preventDefault: con false el navegador no enviaría el formulario.
    expect(fireEvent.keyDown(campo, { key: 'Enter' })).toBe(true)
    fireEvent.submit(campo.closest('form') as HTMLFormElement)
    await waitFor(() => expect(onAgregar).toHaveBeenCalledWith(expect.objectContaining({ producto_id: 'p-1' })))
  })

  it('con 13 dígitos el Enter tampoco se consume (el lector envía el formulario)', () => {
    const { campo } = montar()
    escribir(campo, '7790001000011')
    expect(fireEvent.keyDown(campo, { key: 'Enter' })).toBe(true)
  })

  it('Enter apretado antes del retardo busca ahora y agrega la primera sin que el temporizador pendiente lo pise', async () => {
    mocks.sugerir.mockImplementation(() => new Promise((resolver) => { setTimeout(() => resolver([sugerencia('p-1', 'Joystick uno')]), 400) }))
    const { campo, onAgregar } = montar()
    escribir(campo, 'joy')
    fireEvent.submit(campo.closest('form') as HTMLFormElement)
    await waitFor(() => expect(onAgregar).toHaveBeenCalledWith(expect.objectContaining({ producto_id: 'p-1' })), { timeout: 2000 })
    expect(mocks.sugerir).toHaveBeenCalledTimes(1)
  })

  it('al seguir escribiendo no quedan elegibles las sugerencias del texto anterior', async () => {
    mocks.sugerir.mockResolvedValueOnce([sugerencia('p-1', 'Joystick viejo')]).mockImplementationOnce(() => new Promise(() => undefined))
    const { campo } = montar()
    escribir(campo, 'joy')
    await screen.findByText('Joystick viejo')
    escribir(campo, 'joys')
    await waitFor(() => expect(screen.queryByText('Joystick viejo')).toBeNull())
  })

  it('si se sigue escribiendo mientras Enter espera la búsqueda, no se agrega el producto del texto viejo', async () => {
    let responder: (lista: unknown[]) => void = () => undefined
    mocks.sugerir.mockImplementationOnce(() => new Promise((resolver) => { responder = resolver })).mockResolvedValue([])
    const { campo, onAgregar } = montar()
    escribir(campo, 'joy')
    fireEvent.submit(campo.closest('form') as HTMLFormElement)
    await waitFor(() => expect(mocks.sugerir).toHaveBeenCalledTimes(1))
    escribir(campo, 'joys')
    await act(async () => { responder([sugerencia('p-1', 'Joystick viejo')]) })
    expect(onAgregar).not.toHaveBeenCalled()
    expect(campo.value).toBe('joys')
  })
})
