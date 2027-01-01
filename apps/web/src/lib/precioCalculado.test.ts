import { readdirSync, readFileSync, statSync } from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { CALCULO_INICIAL, aCalculoFormulario, aParametrosCalculo, detalleCalculo, validarCalculo } from './precioCalculado'

describe('parámetros del precio calculado', () => {
  it('sin fila de cálculo el producto está a mano', () => {
    expect(aCalculoFormulario(null)).toEqual(CALCULO_INICIAL)
    expect(CALCULO_INICIAL.modo).toBe('mano')
  })

  it('lee la fila guardada y deja vacíos el descuento y los gastos en cero', () => {
    expect(aCalculoFormulario({ modo: 'calculado', descuento_compra_pct: '0.00', gastos_adicionales: '100.00', margen_pct: '45.00' })).toEqual({
      modo: 'calculado', descuento_compra_pct: '', gastos_adicionales: '100', margen_pct: '45',
    })
  })

  it('valida los rangos del descuento, los gastos y el margen', () => {
    expect(validarCalculo({ modo: 'calculado', descuento_compra_pct: '99,5', gastos_adicionales: '10.5', margen_pct: '1000' })).toEqual({})
    expect(validarCalculo({ modo: 'calculado', descuento_compra_pct: '100', gastos_adicionales: '', margen_pct: '' })).toHaveProperty('descuento_compra_pct')
    expect(validarCalculo({ modo: 'calculado', descuento_compra_pct: '', gastos_adicionales: '-1', margen_pct: '' })).toHaveProperty('gastos_adicionales')
    expect(validarCalculo({ modo: 'calculado', descuento_compra_pct: '', gastos_adicionales: '', margen_pct: '1001' })).toHaveProperty('margen_pct')
    expect(validarCalculo({ modo: 'calculado', descuento_compra_pct: 'abc', gastos_adicionales: '', margen_pct: '' })).toHaveProperty('descuento_compra_pct')
  })

  it('arma los parámetros del servidor con coma decimal y margen vacío = el de la categoría', () => {
    expect(aParametrosCalculo({ modo: 'calculado', descuento_compra_pct: '5,5', gastos_adicionales: '', margen_pct: '' }, { costo: '13,31', moneda: 'USD', proveedorId: '', categoriaId: 'c1' })).toEqual({
      modo: 'calculado', descuento_compra_pct: 5.5, gastos_adicionales: 0, margen_pct: null, costo: 13.31, moneda: 'USD', proveedor_id: null, categoria_id: 'c1',
    })
  })

  it('el detalle muestra solo lo que devolvió el servidor, o el motivo', () => {
    const formato = (n: number) => `$${n}`
    expect(detalleCalculo({ calculable: false, motivo: 'Cargá un margen en el producto o en su categoría' }, formato)).toBe('Cargá un margen en el producto o en su categoría')
    expect(detalleCalculo({ calculable: true, motivo: null, costo: 13.31, dolar: 1510, descuento: 0, gastos: 0, margen: 45, margen_origen: 'categoria', margen_heredado: true, margen_categoria_nombre: 'Padre' }, formato))
      .toBe('costo $13.31 · dólar $1510 · margen 45 % heredado de Padre')
  })
})

// SC-003: el cálculo vive solo en la base. Ningún archivo del navegador repite la fórmula (costo × dólar × (1 − descuento) + gastos) × (1 + margen).
describe('guardián: el navegador no repite la fórmula del precio calculado', () => {
  const raiz = path.resolve(__dirname, '..')
  const archivos = (dir: string): string[] =>
    readdirSync(dir).flatMap((nombre) => {
      const ruta = path.join(dir, nombre)
      if (statSync(ruta).isDirectory()) return archivos(ruta)
      return /\.(ts|tsx)$/.test(nombre) && !/\.test\./.test(nombre) ? [ruta] : []
    })
  // Las formas de aplicar un margen porcentual: (1 + m / 100), 1 + m/100, (100 + m) / 100 y m × costo o precio.
  const FORMAS = [
    /1\s*\+\s*[\w.]*margen[\w.]*\s*\/\s*100/i,
    /100\s*\+\s*[\w.]*margen/i,
    /margen[\w.]*\s*\*\s*[\w.]*(costo|precio)/i,
    /(costo|precio)[\w.]*\s*\*\s*[\w.]*margen/i,
  ]
  const FORMULA = { test: (texto: string) => FORMAS.some((forma) => forma.test(texto)) }

  it('el guardián detecta las variantes de la fórmula', () => {
    for (const muestra of ['x * (1 + margen / 100)', 'x * (1 + margen/100)', 'x * (100 + margen) / 100', 'margen * costo', 'costo * margenPct']) {
      expect(FORMULA.test(muestra), muestra).toBe(true)
    }
    expect(FORMULA.test('const margen = 5; const total = costo + 1')).toBe(false)
  })


  it('no hay multiplicaciones por (1 + margen / 100) en el código de la web', () => {
    const infractores = archivos(raiz).filter((ruta) => FORMULA.test(readFileSync(ruta, 'utf8')))
    expect(infractores.map((r) => path.relative(raiz, r))).toEqual([])
  })
})
