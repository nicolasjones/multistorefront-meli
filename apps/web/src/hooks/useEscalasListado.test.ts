import { act, renderHook, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({ listar: vi.fn(), contar: vi.fn() }))
vi.mock('../lib/supabase', () => ({ supabaseClient: {} }))
vi.mock('../lib/escalasListado', async (original) => ({
  ...(await original<typeof import('../lib/escalasListado')>()),
  listarEscalasProductosRpc: mocks.listar,
  contarEscalasProductosRpc: mocks.contar,
}))

import { useEscalasListado } from './useEscalasListado'

const fila = (n: number) => ({ productoId: `p-${n}`, sku: null, nombre: `P${n}`, ordenNombre: `p${n}`, escalas: [] })
const tanda = (desde: number, n: number) => Array.from({ length: n }, (_, i) => fila(desde + i))

describe('useEscalasListado', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.contar.mockResolvedValue({ total: 80, conPropios: 2 })
  })

  it('pedir más filas antes de que llegue el conteo no lo descarta', async () => {
    let resolverConteo: (v: { total: number; conPropios: number }) => void = () => {}
    mocks.contar.mockReturnValue(new Promise((r) => { resolverConteo = r }))
    mocks.listar.mockResolvedValueOnce(tanda(1, 50)).mockResolvedValueOnce(tanda(51, 30))
    const { result } = renderHook(() => useEscalasListado('', false))
    await waitFor(() => expect(result.current.filas).toHaveLength(50))
    await act(async () => { await result.current.cargarMas() })
    expect(result.current.filas).toHaveLength(80)
    await act(async () => { resolverConteo({ total: 80, conPropios: 2 }) })
    expect(result.current.contadores).toEqual({ total: 80, conPropios: 2 })
    expect(mocks.listar).toHaveBeenLastCalledWith({}, expect.objectContaining({ despues: { orden: 'p50', id: 'p-50' } }))
  })

  it('actualizarFila cambia esa fila sin reiniciar la lista y recuenta', async () => {
    mocks.listar.mockResolvedValue(tanda(1, 3))
    const { result } = renderHook(() => useEscalasListado('', false))
    await waitFor(() => expect(result.current.filas).toHaveLength(3))
    act(() => result.current.actualizarFila('p-2', [{ conceptoId: 'c-1', unidadesPropias: 6, descuentoPropio: null }]))
    expect(result.current.filas).toHaveLength(3)
    expect(result.current.filas[1].escalas).toHaveLength(1)
    expect(mocks.listar).toHaveBeenCalledTimes(1)
    expect(mocks.contar).toHaveBeenCalledTimes(2)
  })

  it('un error de la primera carga se informa y permite reintentar', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    mocks.listar.mockRejectedValueOnce(new Error('falla')).mockResolvedValueOnce(tanda(1, 2))
    const { result } = renderHook(() => useEscalasListado('', false))
    await waitFor(() => expect(result.current.error).toBe('primera'))
    await act(async () => { await result.current.cargarPrimera() })
    expect(result.current.filas).toHaveLength(2)
  })

  it('buscar o filtrar reinicia la lista desde el principio con esos criterios', async () => {
    mocks.listar.mockResolvedValue(tanda(1, 50))
    const { result, rerender } = renderHook(({ b, f }) => useEscalasListado(b, f), { initialProps: { b: '', f: false } })
    await waitFor(() => expect(result.current.filas).toHaveLength(50))
    await act(async () => { await result.current.cargarMas() })
    mocks.listar.mockResolvedValue(tanda(900, 2))
    rerender({ b: 'cable', f: true })
    await waitFor(() => expect(result.current.filas).toHaveLength(2))
    expect(mocks.listar).toHaveBeenLastCalledWith({}, { buscar: 'cable', soloPropios: true, despues: null })
    expect(mocks.contar).toHaveBeenLastCalledWith({}, { buscar: 'cable', soloPropios: true })
    expect(result.current.hayMas).toBe(false)
  })

  it('una tanda completa deja «hayMas» y una corta lo apaga; el error de «más» conserva lo cargado', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    mocks.listar.mockResolvedValueOnce(tanda(1, 50)).mockRejectedValueOnce(new Error('x')).mockResolvedValueOnce(tanda(51, 10))
    const { result } = renderHook(() => useEscalasListado('', false))
    await waitFor(() => expect(result.current.hayMas).toBe(true))
    await act(async () => { await result.current.cargarMas() })
    expect(result.current.error).toBe('mas')
    expect(result.current.filas).toHaveLength(50)
    await act(async () => { await result.current.cargarMas() })
    expect(result.current.filas).toHaveLength(60)
    expect(result.current.hayMas).toBe(false)
  })

  it('«última petición gana»: la respuesta tardía de la búsqueda anterior se descarta', async () => {
    let tardia: (v: unknown) => void = () => {}
    mocks.listar.mockReturnValueOnce(new Promise((r) => { tardia = r })).mockResolvedValueOnce(tanda(1, 2))
    const { result, rerender } = renderHook(({ b }) => useEscalasListado(b, false), { initialProps: { b: 'a' } })
    rerender({ b: 'ab' })
    await waitFor(() => expect(result.current.filas).toHaveLength(2))
    await act(async () => { tardia(tanda(100, 7)) })
    expect(result.current.filas).toHaveLength(2)
  })
})
