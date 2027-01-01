import { act, renderHook, waitFor } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { useTandas } from './useTandas'
import type { TandaStock } from '../lib/stockCategorias'

function diferida<T>() {
  let resolver: (valor: T) => void = () => undefined
  const promesa = new Promise<T>((r) => { resolver = r })
  return { promesa, resolver }
}

describe('useTandas', () => {
  it('una respuesta de la clave anterior que llega después no pisa a la nueva', async () => {
    const vieja = diferida<TandaStock<string>>()
    const nueva = diferida<TandaStock<string>>()
    const cargar = vi.fn().mockReturnValueOnce(vieja.promesa).mockReturnValueOnce(nueva.promesa)
    const { result, rerender } = renderHook(({ clave }) => useTandas<string>(cargar, clave, 25), { initialProps: { clave: 'tienda-1' } })
    rerender({ clave: 'tienda-2' })
    await act(async () => nueva.resolver({ filas: ['nueva'], total: 1 }))
    await act(async () => vieja.resolver({ filas: ['vieja'], total: 9 }))
    expect(result.current.filas).toEqual(['nueva'])
    expect(result.current.total).toBe(1)
  })

  it('al cambiar la versión vuelve a pedir todo lo cargado sin vaciarlo', async () => {
    const recarga = diferida<TandaStock<string>>()
    const cargar = vi.fn()
      .mockResolvedValueOnce({ filas: ['a'], total: 2 })
      .mockResolvedValueOnce({ filas: ['b'], total: 2 })
      .mockReturnValueOnce(recarga.promesa)
    const { result, rerender } = renderHook(({ version }) => useTandas<string>(cargar, 'c', 1, true, version), { initialProps: { version: 0 } })
    await waitFor(() => expect(result.current.filas).toEqual(['a']))
    await act(async () => result.current.cargarMas())
    rerender({ version: 1 })
    expect(result.current.filas).toEqual(['a', 'b'])
    expect(cargar).toHaveBeenLastCalledWith(0, 2)
    await act(async () => recarga.resolver({ filas: ['a2', 'b2'], total: 2 }))
    expect(result.current.filas).toEqual(['a2', 'b2'])
  })
})
