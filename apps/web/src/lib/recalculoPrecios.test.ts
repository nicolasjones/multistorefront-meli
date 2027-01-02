import { describe, expect, it } from 'vitest'
import { etiquetaModo, invalidaLaVista, mensajeErrorSimulacion, leerPorcentajeCosto, parametrosSimulacion, versionesSimulacion, claveDeTanda, tandasDeAplicacion, TAMANO_TANDA, type VistaSimulacion } from './recalculoPrecios'

describe('recalculoPrecios', () => {
  it('lee el porcentaje del cambio de costo (0 vale: es el recálculo)', () => {
    expect(leerPorcentajeCosto('10')).toBe(10)
    expect(leerPorcentajeCosto('-5,5')).toBe(-5.5)
    expect(leerPorcentajeCosto('0')).toBe(0)
    expect(leerPorcentajeCosto(' 3.25 ')).toBe(3.25)
  })

  it('rechaza lo que el servidor rechaza', () => {
    for (const texto of ['', 'abc', '-100', '-150', '1,234', '1e3', '10 %', '1000000']) expect(leerPorcentajeCosto(texto)).toBeNull()
  })

  it('arma un solo alcance: todos, un proveedor o una categoría', () => {
    expect(parametrosSimulacion('todos', 5)).toEqual({ porcentaje: 5 })
    expect(parametrosSimulacion('proveedor:abc', 5)).toEqual({ porcentaje: 5, proveedor: 'abc' })
    expect(parametrosSimulacion('categoria:def', 0)).toEqual({ porcentaje: 0, categoria: 'def' })
  })

  it('las versiones llevan solo los productos que cambian, con updated_at y huella', () => {
    const vista = {
      afectados: 1, sin_cambio: 0, con_error: 0, no_calculables: 1,
      filas: [
        { producto_id: 'a', cambia: true, actualizado: 't1', huella: 'h1' },
        { producto_id: 'b', cambia: false, actualizado: 't2', huella: 'h2', no_calculable: 'x' },
        { producto_id: null, cambia: false, actualizado: null, huella: '' },
      ],
    } as unknown as VistaSimulacion
    expect(versionesSimulacion(vista)).toEqual({ a: { u: 't1', h: 'h1' } })
  })

  it('rotula el modo de cada producto', () => {
    expect(etiquetaModo('mano')).toBe('A mano')
    expect(etiquetaModo('calculado')).toBe('Calculado')
  })

  it('solo invalida la vista previa ante un conflicto, un dato inválido, el tope o un permiso; un corte de red la conserva', () => {
    for (const code of ['PT412', '22023', '54000', '42501', '55000']) expect(invalidaLaVista({ code })).toBe(true)
    for (const e of [{ message: 'Failed to fetch' }, { code: '57014' }, { code: '08006' }, null, undefined]) expect(invalidaLaVista(e)).toBe(false)
  })

  it('explica el corte por tiempo sin decir que se aplicó', () => {
    expect(mensajeErrorSimulacion({ code: '57014' })).toMatch(/no se cambió nada/)
  })

  it('divide lo que cambia en tandas de hasta 200 productos y deja afuera lo que no cambia', () => {
    const filas = Array.from({ length: 1201 }, (_, i) => ({ producto_id: `p${i}`, cambia: i !== 0, huella: 'h', actualizado: 't' })) as unknown as VistaSimulacion['filas']
    const tandas = tandasDeAplicacion({ filas })
    expect(tandas.map((t) => t.length)).toEqual(Array(6).fill(TAMANO_TANDA))
    expect(TAMANO_TANDA).toBe(200)
    expect(tandas[0][0].producto_id).toBe('p1')
  })

  it('la clave de cada tanda es estable, distinta de las otras y con forma de uuid', () => {
    const base = crypto.randomUUID()
    expect(claveDeTanda(base, 2)).toBe(claveDeTanda(base, 2))
    expect(new Set([0, 1, 2, 10].map((i) => claveDeTanda(base, i))).size).toBe(4)
    expect(claveDeTanda(base, 10)).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/)
  })
})
