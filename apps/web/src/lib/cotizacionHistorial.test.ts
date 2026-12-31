import { describe, expect, it, vi } from 'vitest'
import { TAMANO_PAGINA_HISTORIAL_COTIZACIONES, etiquetaTipoCarga, formatearFechaHoraCarga, listarCotizacionesRpc, textoPreciosCarga, textoPreciosCargaTipo, tonoVariacion, type CargaCotizacion } from './cotizacionHistorial'

describe('tonoVariacion', () => {
  it('sube, baja o igual según el valor redondeado a un decimal', () => {
    expect(tonoVariacion(1.2)).toBe('sube')
    expect(tonoVariacion(-0.6)).toBe('baja')
    expect(tonoVariacion(0.04)).toBe('igual')
    expect(tonoVariacion(-0.04)).toBe('igual')
  })

  it('sin dato o no finito es neutro', () => {
    expect(tonoVariacion(null)).toBe('igual')
    expect(tonoVariacion(Number.NaN)).toBe('igual')
    expect(tonoVariacion(Number.POSITIVE_INFINITY)).toBe('igual')
  })
})

describe('textoPreciosCarga', () => {
  it('con recálculo cuenta los precios en singular o plural', () => {
    expect(textoPreciosCarga({ recalculoAplicado: true, preciosRecalculados: 38 })).toBe('38 precios')
    expect(textoPreciosCarga({ recalculoAplicado: true, preciosRecalculados: 1 })).toBe('1 precio')
  })

  it('sin recálculo muestra el umbral usado y asume 1 % si no se guardó', () => {
    expect(textoPreciosCarga({ recalculoAplicado: false, preciosRecalculados: 0, umbralPct: 2 })).toMatch(/Sin cambios \(< 2/)
    expect(textoPreciosCarga({ recalculoAplicado: false, preciosRecalculados: 0, umbralPct: null })).toMatch(/Sin cambios \(< 1/)
  })
})

describe('formatearFechaHoraCarga', () => {
  it('muestra día de la semana, fecha y hora de Buenos Aires', () => {
    expect(formatearFechaHoraCarga('2026-09-25T12:12:00Z')).toBe('vie 25/09 · 09:12')
  })

  it('una fecha inválida se muestra como guion', () => {
    expect(formatearFechaHoraCarga('x')).toBe('—')
  })
})

describe('listarCotizacionesRpc', () => {
  const pagina = { filas: [{ id: 'c1', cargada_en: 't', valor: '1200.5', variacion_pct: null, cargada_por_nombre: null, recalculo_aplicado: true, precios_recalculados: '3' }], siguiente_cursor: 'cur' }

  it('convierte números, deja nulos y no manda empresa si no hay', async () => {
    const rpc = vi.fn().mockResolvedValue({ data: pagina, error: null })
    const resultado = await listarCotizacionesRpc({ rpc } as never, null)
    expect(rpc).toHaveBeenCalledWith('listar_cotizaciones', { p_limite: TAMANO_PAGINA_HISTORIAL_COTIZACIONES, p_cursor: null })
    expect(resultado.siguienteCursor).toBe('cur')
    expect(resultado.filas[0]).toEqual({ id: 'c1', cargadaEn: 't', valor: 1200.5, variacionPct: null, cargadaPorNombre: null, recalculoAplicado: true, preciosRecalculados: 3, umbralPct: null, tipo: 'General', tipoDolarId: null, proveedorId: null, proveedorNombre: null, productosAlcanzados: 0 })
  })

  it('con empresa agrega el alcance y convierte el umbral guardado', async () => {
    const rpc = vi.fn().mockResolvedValue({ data: { ...pagina, filas: [{ ...pagina.filas[0], variacion_pct: '2.5', umbral_pct: '2' }] }, error: null })
    const { filas } = await listarCotizacionesRpc({ rpc } as never, 'cur0', 5, 'e1')
    expect(rpc).toHaveBeenCalledWith('listar_cotizaciones', { p_limite: 5, p_cursor: 'cur0', p_empresa: 'e1' })
    expect(filas[0]).toMatchObject({ variacionPct: 2.5, umbralPct: 2 })
  })

  it('propaga el error de la base', async () => {
    const rpc = vi.fn().mockResolvedValue({ data: null, error: { code: '42501' } })
    await expect(listarCotizacionesRpc({ rpc } as never, null)).rejects.toMatchObject({ code: '42501' })
  })

  it('con filtro manda el tipo y la búsqueda y mapea la serie de cada carga', async () => {
    const fila = { ...pagina.filas[0], tipo: 'Propio', tipo_dolar_id: null, proveedor_id: 'p1', proveedor_nombre: 'Tecno Modelo', productos_alcanzados: '12' }
    const rpc = vi.fn().mockResolvedValue({ data: { filas: [fila], siguiente_cursor: null }, error: null })
    const { filas } = await listarCotizacionesRpc({ rpc } as never, null, 20, 'e1', { tipo: 'todos', buscar: 'tecno' })
    expect(rpc).toHaveBeenCalledWith('listar_cotizaciones', { p_limite: 20, p_cursor: null, p_empresa: 'e1', p_tipo: 'todos', p_buscar: 'tecno' })
    expect(filas[0]).toMatchObject({ tipo: 'Propio', proveedorId: 'p1', proveedorNombre: 'Tecno Modelo', productosAlcanzados: 12 })
  })
})

describe('columnas de tipo del historial', () => {
  const base: CargaCotizacion = {
    id: 'c', cargadaEn: 't', valor: 1, variacionPct: null, cargadaPorNombre: null, recalculoAplicado: false, preciosRecalculados: 0, umbralPct: null,
    tipo: 'General', tipoDolarId: null, proveedorId: null, proveedorNombre: null, productosAlcanzados: 0,
  }

  it('«Propio» lleva el nombre del proveedor y un tipo su propio nombre', () => {
    expect(etiquetaTipoCarga({ tipo: 'Propio', proveedorNombre: 'Tecno Modelo' })).toBe('Propio · Tecno Modelo')
    expect(etiquetaTipoCarga({ tipo: 'Blue', proveedorNombre: null })).toBe('Blue')
    expect(etiquetaTipoCarga({ tipo: 'General', proveedorNombre: null })).toBe('General')
  })

  it('«Precios»: el General cuenta precios; un tipo o un valor propio, los costos que alcanza', () => {
    expect(textoPreciosCargaTipo({ ...base, recalculoAplicado: true, preciosRecalculados: 89 })).toBe('89 precios')
    expect(textoPreciosCargaTipo({ ...base, tipo: 'Blue', tipoDolarId: 't1', productosAlcanzados: 38 })).toBe('38 costos')
    expect(textoPreciosCargaTipo({ ...base, tipo: 'Propio', proveedorId: 'p1', productosAlcanzados: 1 })).toBe('1 costo')
  })
})
