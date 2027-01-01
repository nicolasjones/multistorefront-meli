import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({
  listar: vi.fn(),
  guardar: vi.fn(),
  contar: vi.fn(),
  aplicar: vi.fn(),
  organizacion: { organizacionId: 'org-1', isLoading: false },
}))
vi.mock('../../lib/supabase', () => ({ supabaseClient: {} }))
vi.mock('../../hooks/useOrganizacionDeTrabajo', () => ({ useOrganizacionDeTrabajo: () => mocks.organizacion }))
vi.mock('../../lib/conceptosEscala', async (original) => ({
  ...(await original<typeof import('../../lib/conceptosEscala')>()),
  listarConceptosEscalaRpc: mocks.listar,
  guardarConceptoEscalaRpc: mocks.guardar,
  contarImpactoConceptoRpc: mocks.contar,
  aplicarCambioConceptoRpc: mocks.aplicar,
}))

import { ConceptosEscala } from './ConceptosEscala'

const caja = { id: 'c-1', nombre: 'Caja', unidades: 10, descuentoPct: 10, enUso: 0 }

describe('ConceptosEscala (acceso «Conceptos…» de la ficha)', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.listar.mockResolvedValue([caja])
    mocks.guardar.mockResolvedValue('c-2')
  })

  it('no lee el catálogo hasta abrir el diálogo', async () => {
    render(<ConceptosEscala soloLectura={false} />)
    expect(mocks.listar).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole('button', { name: 'Conceptos…' }))
    expect(await screen.findByLabelText('Nombre de Caja')).toBeInTheDocument()
    expect(mocks.listar).toHaveBeenCalledTimes(1)
  })

  it('agrega un concepto y relee la lista', async () => {
    render(<ConceptosEscala soloLectura={false} />)
    fireEvent.click(screen.getByRole('button', { name: 'Conceptos…' }))
    await screen.findByLabelText('Nombre de Caja')
    fireEvent.change(screen.getByLabelText('Nombre del concepto nuevo'), { target: { value: 'Pack' } })
    fireEvent.change(screen.getByLabelText('Unidades del concepto nuevo'), { target: { value: '5' } })
    fireEvent.change(screen.getByLabelText('Porcentaje general del concepto nuevo'), { target: { value: '3' } })
    fireEvent.click(screen.getByRole('button', { name: 'Agregar' }))
    await waitFor(() => expect(mocks.guardar).toHaveBeenCalledWith({}, null, { nombre: 'Pack', unidades: 5, descuentoPct: 3 }))
    await waitFor(() => expect(mocks.listar).toHaveBeenCalledTimes(2))
  })

  it.each([
    ['ya no existe', { code: 'PT404', message: 'El concepto no existe' }],
    ['pasó a estar en uso', { code: '22023', hint: 'concepto_en_uso', message: 'Este concepto lo usan 1 producto(s).' }],
  ])('si al guardar el concepto %s, relee el catálogo', async (_caso, error) => {
    mocks.guardar.mockRejectedValue(error)
    vi.spyOn(console, 'error').mockImplementation(() => {})
    render(<ConceptosEscala soloLectura={false} />)
    fireEvent.click(screen.getByRole('button', { name: 'Conceptos…' }))
    await screen.findByLabelText('Nombre de Caja')
    fireEvent.change(screen.getByLabelText('Unidades de Caja'), { target: { value: '12' } })
    fireEvent.click(screen.getByRole('button', { name: 'Listo' }))
    expect(await screen.findByRole('alert')).toHaveTextContent(error.message)
    // Apertura, relectura previa al guardado y relectura por el rechazo.
    expect(mocks.listar).toHaveBeenCalledTimes(3)
  })

  it('un conflicto al aplicar el aviso (40001) relee el catálogo y muestra el mensaje', async () => {
    mocks.listar.mockResolvedValue([{ ...caja, enUso: 3 }])
    mocks.contar.mockResolvedValue({ usan: 3, propios: 0, actualizadoEn: 't1' })
    mocks.aplicar.mockRejectedValue({ code: '40001', message: 'detalle interno' })
    vi.spyOn(console, 'error').mockImplementation(() => {})
    render(<ConceptosEscala soloLectura={false} />)
    fireEvent.click(screen.getByRole('button', { name: 'Conceptos…' }))
    await screen.findByLabelText('Nombre de Caja')
    fireEvent.change(screen.getByLabelText('Unidades de Caja'), { target: { value: '12' } })
    fireEvent.click(screen.getByRole('button', { name: 'Listo' }))
    const aviso = await screen.findByRole('dialog', { name: /Caja cambia/ })
    await waitFor(() => expect(within(aviso).getByRole('button', { name: 'Aplicar' })).toBeEnabled())
    fireEvent.click(within(aviso).getByRole('button', { name: 'Aplicar' }))
    expect(await within(aviso).findByRole('alert')).toHaveTextContent('tocá «Listo» otra vez')
    await waitFor(() => expect(mocks.listar).toHaveBeenCalledTimes(3))

    // Se cierra el aviso con lo escrito y el reintento sale con la versión releída.
    mocks.contar.mockResolvedValue({ usan: 3, propios: 0, actualizadoEn: 't2' })
    mocks.aplicar.mockResolvedValue(undefined)
    fireEvent.click(within(aviso).getByRole('button', { name: 'Cancelar' }))
    await waitFor(() => expect(screen.queryByRole('dialog', { name: /Caja cambia/ })).not.toBeInTheDocument())
    expect(screen.getByLabelText('Unidades de Caja')).toHaveValue('12')
    fireEvent.click(screen.getByRole('button', { name: 'Listo' }))
    const nuevoAviso = await screen.findByRole('dialog', { name: /Caja cambia/ })
    await waitFor(() => expect(within(nuevoAviso).getByRole('button', { name: 'Aplicar' })).toBeEnabled())
    fireEvent.click(within(nuevoAviso).getByRole('button', { name: 'Aplicar' }))
    await waitFor(() => expect(mocks.aplicar).toHaveBeenLastCalledWith({}, 'c-1', { nombre: 'Caja', unidades: 12, descuentoPct: 10 }, 't2', 'dejar', []))
  })

  it('muestra el mensaje del servidor si el guardado falla', async () => {
    mocks.guardar.mockRejectedValue({ code: '22023', message: 'Ya existe un concepto con ese nombre.' })
    vi.spyOn(console, 'error').mockImplementation(() => {})
    render(<ConceptosEscala soloLectura={false} />)
    fireEvent.click(screen.getByRole('button', { name: 'Conceptos…' }))
    await screen.findByLabelText('Nombre de Caja')
    fireEvent.change(screen.getByLabelText('Nombre del concepto nuevo'), { target: { value: 'Pack' } })
    fireEvent.change(screen.getByLabelText('Unidades del concepto nuevo'), { target: { value: '5' } })
    fireEvent.change(screen.getByLabelText('Porcentaje general del concepto nuevo'), { target: { value: '3' } })
    fireEvent.click(screen.getByRole('button', { name: 'Agregar' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Ya existe un concepto con ese nombre.')
  })

  it('con error de lectura ofrece reintentar y recarga', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    mocks.listar.mockRejectedValueOnce(new Error('falló')).mockResolvedValueOnce([caja])
    render(<ConceptosEscala soloLectura={false} />)
    fireEvent.click(screen.getByRole('button', { name: 'Conceptos…' }))
    fireEvent.click(await screen.findByRole('button', { name: 'Reintentar' }))
    expect(await screen.findByLabelText('Nombre de Caja')).toBeInTheDocument()
  })

  it('cambiar la empresa activa con el diálogo abierto no lo cierra, no recarga y no pierde lo escrito', async () => {
    const { rerender } = render(<ConceptosEscala soloLectura={false} />)
    fireEvent.click(screen.getByRole('button', { name: 'Conceptos…' }))
    await screen.findByLabelText('Nombre de Caja')
    fireEvent.change(screen.getByLabelText('Nombre del concepto nuevo'), { target: { value: 'Pendiente' } })
    // La empresa activa cambia en la barra superior: la organización es la misma y el catálogo no depende de la empresa.
    mocks.organizacion = { organizacionId: 'org-1', isLoading: false }
    rerender(<ConceptosEscala soloLectura={false} />)
    expect(screen.getByRole('dialog', { name: 'Conceptos de escala' })).toBeInTheDocument()
    expect(screen.getByLabelText('Nombre del concepto nuevo')).toHaveValue('Pendiente')
    expect(mocks.listar).toHaveBeenCalledTimes(1)
  })

  it('solo lectura: el diálogo muestra los conceptos sin botones de edición', async () => {
    render(<ConceptosEscala soloLectura />)
    fireEvent.click(screen.getByRole('button', { name: 'Conceptos…' }))
    await screen.findByLabelText('Nombre de Caja')
    expect(screen.queryByRole('button', { name: /Agregar|Eliminar|Aplicar/ })).not.toBeInTheDocument()
  })
})
