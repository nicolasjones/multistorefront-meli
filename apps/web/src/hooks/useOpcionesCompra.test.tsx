import { act, renderHook, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({ rpc: vi.fn() }))
vi.mock('../lib/supabase', () => ({ supabaseClient: { rpc: mocks.rpc } }))

import { notificarEmpresaActivaCambiada } from '../lib/empresaActivaRevision'
import { useOpcionesCompra } from './useOpcionesCompra'

const OPCIONES = [
  { id: 'e-1', tipo: 'empresa', nombre: 'Tienda Uno' },
  { id: 'n-1', tipo: 'mercado_libre', nombre: 'Mercado Libre' },
]

describe('useOpcionesCompra', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.spyOn(console, 'error').mockImplementation(() => undefined)
  })

  it('pide las opciones sin texto y las expone', async () => {
    mocks.rpc.mockResolvedValue({ data: OPCIONES, error: null })
    const { result } = renderHook(() => useOpcionesCompra())
    await waitFor(() => expect(result.current.opciones).toHaveLength(2))
    expect(mocks.rpc).toHaveBeenCalledWith('listar_opciones_compra', { p_buscar: null })
  })

  it('busca en el servidor con el texto escrito', async () => {
    mocks.rpc.mockResolvedValue({ data: OPCIONES, error: null })
    const { result } = renderHook(() => useOpcionesCompra())
    await waitFor(() => expect(result.current.opciones).toHaveLength(2))
    act(() => result.current.buscar('mercado'))
    await waitFor(() => expect(mocks.rpc).toHaveBeenLastCalledWith('listar_opciones_compra', { p_buscar: 'mercado' }))
  })

  it('vuelve a pedir la lista cuando cambia la empresa activa', async () => {
    mocks.rpc.mockResolvedValue({ data: OPCIONES, error: null })
    renderHook(() => useOpcionesCompra())
    await waitFor(() => expect(mocks.rpc).toHaveBeenCalledTimes(1))
    act(() => notificarEmpresaActivaCambiada())
    await waitFor(() => expect(mocks.rpc).toHaveBeenCalledTimes(2))
  })

  it('avisa el error sin romper y deja la lista vacía', async () => {
    mocks.rpc.mockResolvedValue({ data: null, error: { message: 'boom' } })
    const { result } = renderHook(() => useOpcionesCompra())
    await waitFor(() => expect(result.current.hayError).toBe(true))
    expect(result.current.opciones).toEqual([])
  })

  it('crea un nombre con crear_nombre_compra y devuelve la opción', async () => {
    mocks.rpc.mockResolvedValue({ data: OPCIONES, error: null })
    const { result } = renderHook(() => useOpcionesCompra())
    await waitFor(() => expect(result.current.opciones).toHaveLength(2))
    mocks.rpc.mockResolvedValueOnce({ data: { id: 'n-9', nombre: 'Mi Socio', tipo: 'agregado' }, error: null })
    let creada
    await act(async () => { creada = await result.current.crear('Mi Socio') })
    expect(mocks.rpc).toHaveBeenLastCalledWith('crear_nombre_compra', { p_nombre: 'Mi Socio' })
    expect(creada).toEqual({ id: 'n-9', nombre: 'Mi Socio', tipo: 'agregado' })
  })

  it('un nombre agregado en una instancia recarga las demás', async () => {
    mocks.rpc.mockResolvedValue({ data: OPCIONES, error: null })
    const formulario = renderHook(() => useOpcionesCompra())
    const filtro = renderHook(() => useOpcionesCompra())
    await waitFor(() => expect(filtro.result.current.opciones).toHaveLength(2))
    const nueva = { id: 'n-9', nombre: 'Mi Socio', tipo: 'agregado' }
    mocks.rpc.mockImplementation((funcion: string) => Promise.resolve({ data: funcion === 'crear_nombre_compra' ? nueva : [...OPCIONES, nueva], error: null }))
    await act(async () => { await formulario.result.current.crear('Mi Socio') })
    await waitFor(() => expect(filtro.result.current.opciones).toHaveLength(3))
  })
})
