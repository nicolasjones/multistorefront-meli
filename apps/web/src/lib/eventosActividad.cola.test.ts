import { beforeEach, describe, expect, it, vi } from 'vitest'
import { emitirEventoActividad, esperarDestinoActividad, registrarDestinoActividad, type EventoActividad } from './eventosActividad'

const evento = (n: number): EventoActividad => ({ tipo: 'empresa.pausada', actorId: null, empresaId: `e${n}`, cambios: [], fecha: '2026-11-29' })

beforeEach(() => registrarDestinoActividad(null))

describe('eventos de actividad antes de que llegue el destino', () => {
  it('sin esperar destino, un evento sin destino se descarta como siempre', async () => {
    const destino = vi.fn()
    await emitirEventoActividad(evento(1))
    registrarDestinoActividad(destino)
    expect(destino).not.toHaveBeenCalled()
  })

  it('esperando el destino diferido, los eventos se encolan y salen al registrarlo, en orden', async () => {
    const destino = vi.fn()
    esperarDestinoActividad()
    await emitirEventoActividad(evento(1))
    await emitirEventoActividad(evento(2))
    expect(destino).not.toHaveBeenCalled()
    registrarDestinoActividad(destino)
    await vi.waitFor(() => expect(destino).toHaveBeenCalledTimes(2))
    expect(destino.mock.calls.map(([e]) => e.empresaId)).toEqual(['e1', 'e2'])
  })

  it('la cola tiene un tope (50) para no crecer sin límite si el destino nunca llega', async () => {
    const destino = vi.fn()
    esperarDestinoActividad()
    for (let i = 0; i < 60; i += 1) await emitirEventoActividad(evento(i))
    registrarDestinoActividad(destino)
    await vi.waitFor(() => expect(destino).toHaveBeenCalledTimes(50))
  })
})
