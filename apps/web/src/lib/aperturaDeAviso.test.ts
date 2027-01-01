import { afterEach, describe, expect, it } from 'vitest'
import { anularAperturaDeAviso, consumirAperturaDeAviso, registrarAperturaDeAviso } from './aperturaDeAviso'

describe('aperturaDeAviso', () => {
  afterEach(() => anularAperturaDeAviso())

  it('sin registro no hay apertura', () => {
    expect(consumirAperturaDeAviso('e-b')).toBe(false)
  })

  it('vale una sola vez y solo para la empresa a la que se abrió', () => {
    registrarAperturaDeAviso('e-b', 1_000)
    expect(consumirAperturaDeAviso('e-b', 2_000)).toBe(true)
    expect(consumirAperturaDeAviso('e-b', 2_100)).toBe(false)
  })

  it('un cambio a otra empresa no la consume y no la usa', () => {
    registrarAperturaDeAviso('e-b', 1_000)
    expect(consumirAperturaDeAviso('e-c', 2_000)).toBe(false)
    expect(consumirAperturaDeAviso('e-b', 3_000)).toBe(true)
  })

  it('vence a los diez segundos', () => {
    registrarAperturaDeAviso('e-b', 1_000)
    expect(consumirAperturaDeAviso('e-b', 12_000)).toBe(false)
  })

  it('anularla la borra', () => {
    registrarAperturaDeAviso('e-b', 1_000)
    anularAperturaDeAviso()
    expect(consumirAperturaDeAviso('e-b', 2_000)).toBe(false)
  })
})
