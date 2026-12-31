import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({
  useEmpresasAccesibles: vi.fn(),
  useNivelSeccion: vi.fn(),
  useRegistrarIngreso: vi.fn(),
  useOpcionesCompra: vi.fn(),
}))

vi.mock('../../lib/supabase', () => ({
  supabaseClient: {
    schema: () => ({
      from: () => {
        const cadena = { select: () => cadena, eq: () => cadena, order: () => cadena, or: () => cadena, limit: () => cadena, returns: () => Promise.resolve({ data: [], error: null }) }
        return cadena
      },
    }),
  },
}))
vi.mock('../../hooks/useEmpresasAccesibles', () => ({ useEmpresasAccesibles: mocks.useEmpresasAccesibles }))
vi.mock('../../hooks/useNivelSeccion', () => ({ useNivelSeccion: mocks.useNivelSeccion }))
vi.mock('../../hooks/useRegistrarIngreso', () => ({ useRegistrarIngreso: mocks.useRegistrarIngreso }))
vi.mock('../../hooks/useOpcionesCompra', () => ({ useOpcionesCompra: mocks.useOpcionesCompra }))

import { IngresoMercaderiaForm } from './IngresoMercaderiaForm'

const UNO = '11111111-1111-1111-1111-111111111111'
const DOS = '22222222-2222-2222-2222-222222222222'
const EMPRESAS = [
  { id: UNO, nombre: 'Tienda Uno', esActiva: true, rolId: 'administrador' },
  { id: DOS, nombre: 'Tienda Dos', esActiva: false, rolId: 'administrador' },
]
const OPCIONES = [
  { id: UNO, tipo: 'empresa', nombre: 'Tienda Uno' },
  { id: DOS, tipo: 'empresa', nombre: 'Tienda Dos' },
  { id: '66666666-6666-6666-6666-666666666666', tipo: 'mercado_libre', nombre: 'Mercado Libre' },
]

const accesibles = (empresaActivaId: string | null) => ({
  empresas: EMPRESAS, empresaActivaId, isLoading: false, isError: false, refetch: vi.fn(),
})

describe('IngresoMercaderiaForm · empresa activa', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.spyOn(console, 'error').mockImplementation(() => undefined)
    mocks.useEmpresasAccesibles.mockReturnValue(accesibles(UNO))
    mocks.useNivelSeccion.mockReturnValue({ nivel: 'edicion', isLoading: false })
    mocks.useRegistrarIngreso.mockReturnValue({ registrar: vi.fn(), enviando: false })
    mocks.useOpcionesCompra.mockReturnValue({ opciones: OPCIONES, cargando: false, hayError: false, truncado: false, buscar: vi.fn(), crear: vi.fn(), recargar: vi.fn() })
  })

  it('sigue a la empresa activa mientras la persona no elija otra cosa, y queda vacío con «Todas mis empresas»', async () => {
    const { rerender } = render(<IngresoMercaderiaForm onRegistrado={vi.fn()} />)
    expect(await screen.findByLabelText('Compra a nombre de')).toHaveValue('Tienda Uno')

    mocks.useEmpresasAccesibles.mockReturnValue({ ...accesibles(DOS) })
    rerender(<IngresoMercaderiaForm onRegistrado={vi.fn()} />)
    await waitFor(() => expect(screen.getByLabelText('Compra a nombre de')).toHaveValue('Tienda Dos'))

    mocks.useEmpresasAccesibles.mockReturnValue({ ...accesibles(null) })
    rerender(<IngresoMercaderiaForm onRegistrado={vi.fn()} />)
    await waitFor(() => expect(screen.getByLabelText('Compra a nombre de')).toHaveValue(''))
  })

  it('lo elegido a mano no se pisa al cambiar la empresa activa', async () => {
    const { rerender } = render(<IngresoMercaderiaForm onRegistrado={vi.fn()} />)
    const campo = await screen.findByLabelText('Compra a nombre de')
    fireEvent.mouseDown(campo)
    fireEvent.click(await screen.findByRole('option', { name: 'Mercado Libre' }))
    expect(screen.getByLabelText('Compra a nombre de')).toHaveValue('Mercado Libre')

    mocks.useEmpresasAccesibles.mockReturnValue({ ...accesibles(DOS) })
    rerender(<IngresoMercaderiaForm onRegistrado={vi.fn()} />)
    await act(async () => { await new Promise((resolver) => setTimeout(resolver, 0)) })
    expect(screen.getByLabelText('Compra a nombre de')).toHaveValue('Mercado Libre')
  })

  it('una empresa elegida a mano que deja de ser accesible vuelve a seguir a la empresa activa', async () => {
    const { rerender } = render(<IngresoMercaderiaForm onRegistrado={vi.fn()} />)
    const campo = await screen.findByLabelText('Compra a nombre de')
    fireEvent.mouseDown(campo)
    fireEvent.click(await screen.findByRole('option', { name: 'Tienda Dos' }))
    expect(screen.getByLabelText('Compra a nombre de')).toHaveValue('Tienda Dos')

    mocks.useEmpresasAccesibles.mockReturnValue({ ...accesibles(UNO), empresas: [EMPRESAS[0]] })
    rerender(<IngresoMercaderiaForm onRegistrado={vi.fn()} />)
    await waitFor(() => expect(screen.getByLabelText('Compra a nombre de')).toHaveValue('Tienda Uno'))
  })
})
