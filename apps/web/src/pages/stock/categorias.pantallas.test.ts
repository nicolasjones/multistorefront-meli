import { readFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

const aqui = path.dirname(fileURLToPath(import.meta.url))
const fuente = (archivo: string) => readFileSync(path.join(aqui, archivo), 'utf8')

// F-STK-19 (RF-STK-19-8): las cuatro pantallas de Stock comparten un único componente de árbol.
describe('Stock por categorías · componente único', () => {
  it.each(['list.tsx', 'movimientos.tsx', 'mas-vendidos.tsx', 'toma-inventario.tsx'])('%s usa ArbolCategoriasStock', (archivo) => {
    expect(fuente(archivo)).toContain("from '../../components/stock/ArbolCategoriasStock'")
  })

  it('«Reservado» se explica con los dos textos que pide la spec', () => {
    const texto = readFileSync(path.join(aqui, '../../lib/stockCategorias.ts'), 'utf8')
    expect(texto).toContain('unidades vendidas «a pedido» que esperan mercadería')
    expect(texto).toContain('Los pedidos y presupuestos de la web no reservan stock')
  })
})
