import { afterEach, describe, expect, it, vi } from 'vitest'

import { ATAJOS_PERIODO, periodoInicial, rangoDeAtajo, validarRango } from './masVendidos'

afterEach(() => {
  vi.useRealTimers()
})

describe('período del reporte (FR-404: los atajos y el rango del ranking de clientes)', () => {
  it('ofrece los cuatro atajos: Este mes, Mes anterior, Últimos 90 días y Año en curso', () => {
    expect(ATAJOS_PERIODO.map((atajo) => atajo.etiqueta))
      .toEqual(['Este mes', 'Mes anterior', 'Últimos 90 días', 'Año en curso'])
  })

  it('el período por defecto es el mes en curso, en la zona de la organización', () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-10-15T15:00:00Z'))
    expect(periodoInicial()).toEqual({ desde: '2026-10-01', hasta: '2026-10-15' })
  })

  it('los atajos resuelven el mismo rango que el ranking de clientes', () => {
    const ahora = new Date('2026-10-15T15:00:00Z')
    expect(rangoDeAtajo('mes-anterior', ahora)).toEqual({ desde: '2026-09-01', hasta: '2026-09-30' })
    expect(rangoDeAtajo('ultimos-90-dias', ahora)).toEqual({ desde: '2026-07-18', hasta: '2026-10-15' })
    expect(rangoDeAtajo('anio-en-curso', ahora)).toEqual({ desde: '2026-01-01', hasta: '2026-10-15' })
  })

  it('el rango se valida con el mismo máximo de 5 años', () => {
    expect(validarRango({ desde: '2021-10-15', hasta: '2026-10-15' })).toEqual({})
    expect(validarRango({ desde: '2021-10-15', hasta: '2026-10-16' }).hasta).toBe('El rango máximo es de 5 años.')
  })
})
