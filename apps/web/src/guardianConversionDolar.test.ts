import { readdirSync, readFileSync, statSync } from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'

// Guardián del dólar efectivo (R1, FR-007): la conversión USD → pesos la hace el servidor con el dólar efectivo del producto (el de su
// proveedor o el General). Ningún archivo del panel puede multiplicar un importe por una cotización por su cuenta; la única excepción es
// `lib/precios.ts`, que espeja la multiplicación para la vista previa del formulario con el dólar que ENTREGA el servidor.
const raiz = path.resolve(__dirname)
const PERMITIDOS = new Set(['lib/precios.ts'])

const IMPORTE = '(?:importe|precio\\w*|costo\\w*|monto\\w*|neto\\w*|lista|usd)'
const DOLAR = '(?:cotizacion\\w*|dolar\\w*|tasa\\w*|valorDolar|valorGeneral|general)'
const MULTIPLICA = new RegExp(`\\b${IMPORTE}\\s*\\*\\s*${DOLAR}\\b|\\b${DOLAR}\\s*\\*\\s*${IMPORTE}\\b|Math\\.round\\(\\s*${DOLAR}\\s*\\*`, 'i')

function archivos(directorio: string): string[] {
  return readdirSync(directorio).flatMap((nombre) => {
    const ruta = path.join(directorio, nombre)
    if (statSync(ruta).isDirectory()) return archivos(ruta)
    return /\.(ts|tsx)$/.test(nombre) && !/\.(test|spec)\.(ts|tsx)$/.test(nombre) && !nombre.endsWith('.d.ts') ? [ruta] : []
  })
}

const sinComentarios = (texto: string) => texto.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/.*$/gm, '$1')

describe('conversión USD → pesos del panel', () => {
  it('ningún archivo multiplica un importe por una cotización fuera de lib/precios.ts', () => {
    const infractores = archivos(raiz)
      .map((ruta) => path.relative(raiz, ruta).split(path.sep).join('/'))
      .filter((relativa) => !PERMITIDOS.has(relativa))
      .filter((relativa) => MULTIPLICA.test(sinComentarios(readFileSync(path.join(raiz, relativa), 'utf8'))))
    expect(infractores).toEqual([])
  })

  it('el patrón detecta una conversión por cuenta propia y no confunde otras multiplicaciones', () => {
    expect(MULTIPLICA.test('const pesos = precioLista * cotizacion')).toBe(true)
    expect(MULTIPLICA.test('const pesos = costoNumero * cotizacion')).toBe(true)
    expect(MULTIPLICA.test('return valorDolar * importe')).toBe(true)
    expect(MULTIPLICA.test('const total = cantidad * precioUnitario')).toBe(false)
    expect(MULTIPLICA.test('const alto = filas * altoFila')).toBe(false)
  })

  it('lib/precios.ts sigue siendo la única excepción y todavía convierte (el guardián mira el archivo correcto)', () => {
    expect([...PERMITIDOS]).toEqual(['lib/precios.ts'])
    expect(readFileSync(path.join(raiz, 'lib/precios.ts'), 'utf8')).toMatch(/cotizacion \* 10_000/)
  })
})
