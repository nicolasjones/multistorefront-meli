import { describe, expect, it, vi } from 'vitest'
import { fechaDeHoy, mensajeDeErrorCierreCaja } from './cierreCaja'

describe('fechaDeHoy (día de caja en la zona de la organización)', () => {
  it('a las 22:00 ART del día D sigue siendo D, aunque en UTC ya sea D+1', () => {
    expect(fechaDeHoy(new Date('2027-01-06T01:00:00Z'))).toBe('2027-01-05')
  })

  it('pasada la medianoche ART es el día siguiente', () => {
    expect(fechaDeHoy(new Date('2027-01-06T03:00:00Z'))).toBe('2027-01-06')
  })
})

describe('mensajeDeErrorCierreCaja (convención PT404 / PT409)', () => {
  it('acepta el código viejo y el nuevo de «no existe»', () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined)
    for (const code of ['P0002', 'PT404']) {
      expect(mensajeDeErrorCierreCaja({ code }, 'x')).toBe('Ese cierre no existe o no pertenece a tu organización.')
    }
  })

  it('traduce la caja cerrada (55000 / PT409) sin mostrar el mensaje del servidor', () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined)
    for (const code of ['55000', 'PT409']) {
      expect(mensajeDeErrorCierreCaja({ code, message: 'texto interno' }, 'x')).toMatch(/caja de ese día está cerrada/)
    }
  })
})
