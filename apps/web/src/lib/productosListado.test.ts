import { describe, expect, it, vi } from 'vitest'
import { MAXIMO_IDS_POR_PETICION } from './repartoIds'
import { CONSULTA_INICIAL, codigoBarrasBuscado, consultarCostos, consultarProductos, estaBajoMinimo, filtroBusquedaProductos, gananciaListado, formatearCosto, hayFiltrosActivos, margenListado, LARGO_MAXIMO_BUSQUEDA } from './productosListado'

function clienteFalso(respuesta: { data: unknown; error: unknown; count: number | null }) {
  const llamadas: Array<[string, ...unknown[]]> = []
  const cadena: Record<string, unknown> = {}
  for (const metodo of ['select', 'eq', 'or', 'contains', 'order', 'range']) {
    cadena[metodo] = vi.fn((...args: unknown[]) => { llamadas.push([metodo, ...args]); return cadena })
  }
  cadena.returns = vi.fn(() => Promise.resolve(respuesta))
  const from = vi.fn((vista: string) => { llamadas.push(['from', vista]); return cadena })
  return { cliente: { from } as never, llamadas }
}

describe('filtroBusquedaProductos', () => {
  it('busca por nombre o SKU', () => {
    expect(filtroBusquedaProductos('joy')).toBe('nombre_norm.ilike.%joy%,sku.ilike.%joy%')
  })
  it('escapa los comodines % y _ para buscarlos como texto', () => {
    expect(filtroBusquedaProductos('100%_x')).toBe('nombre_norm.ilike.%100\\%\\_x%,sku.ilike.%100\\%\\_x%')
  })
  it('quita los caracteres que alterarían el filtro', () => {
    expect(filtroBusquedaProductos('a,b(c)"d\\e')).toBe('nombre_norm.ilike.%a b c  d e%,sku.ilike.%a b c  d e%')
  })
  it('quita el comodín * de PostgREST', () => {
    expect(filtroBusquedaProductos('a*b')).toBe('nombre_norm.ilike.%a b%,sku.ilike.%a b%')
  })
  it('acota el largo y devuelve null si queda vacío', () => {
    expect(filtroBusquedaProductos('x'.repeat(500))).toBe(`nombre_norm.ilike.%${'x'.repeat(LARGO_MAXIMO_BUSQUEDA)}%,sku.ilike.%${'x'.repeat(LARGO_MAXIMO_BUSQUEDA)}%`)
    expect(filtroBusquedaProductos('   ')).toBeNull()
    expect(filtroBusquedaProductos('(,)')).toBeNull()
  })
})

describe('consultarProductos', () => {
  const respuesta = { data: [{ id: 'p-1', nombre: 'Joystick', sku: null, activo: true, imagen_ruta: null, empresa_ids: [] }], error: null, count: 60 }

  it('pide la primera página ordenada por nombre con desempate por id, sin filtros', async () => {
    const { cliente, llamadas } = clienteFalso(respuesta)
    const resultado = await consultarProductos(cliente, CONSULTA_INICIAL)
    expect(resultado).toEqual({ filas: respuesta.data, total: 60 })
    expect(llamadas[0]).toEqual(['from', 'v_productos_listado'])
    expect(llamadas).toContainEqual(['select', 'id, nombre, sku, activo, imagen_ruta, empresa_ids, categoria_id, categoria_ruta, disponibilidad, codigo_barras, compatible_con', { count: 'exact' }])
    expect(llamadas).toContainEqual(['order', 'nombre', { ascending: true, nullsFirst: false }])
    expect(llamadas).toContainEqual(['order', 'id', { ascending: true }])
    expect(llamadas).toContainEqual(['range', 0, 24])
    expect(llamadas.some(([m]) => m === 'eq' || m === 'or' || m === 'contains')).toBe(false)
  })

  it('aplica inactivos, búsqueda, orden descendente por estado y la página pedida', async () => {
    const { cliente, llamadas } = clienteFalso(respuesta)
    await consultarProductos(cliente, { texto: 'cab', estado: 'inactivos', columnaOrden: 'activo', direccion: 'desc', pagina: 3, empresaId: null, categoriaId: null, disponibilidad: null, compatibles: [], stockBajo: false, bajoMinimo: false, conMargen: false })
    expect(llamadas).toContainEqual(['eq', 'activo', false])
    expect(llamadas).toContainEqual(['or', 'nombre_norm.ilike.%cab%,sku.ilike.%cab%'])
    expect(llamadas).toContainEqual(['order', 'activo', { ascending: false, nullsFirst: true }])
    expect(llamadas).toContainEqual(['range', 50, 74])
  })

  it('filtra por tienda en el servidor con empresa_ids contiene la empresa', async () => {
    const { cliente, llamadas } = clienteFalso(respuesta)
    await consultarProductos(cliente, { ...CONSULTA_INICIAL, empresaId: 'emp-1' })
    expect(llamadas).toContainEqual(['contains', 'empresa_ids', ['emp-1']])
  })

  it('filtra por categoría en el servidor (una raíz incluye sus subcategorías)', async () => {
    const { cliente, llamadas } = clienteFalso(respuesta)
    await consultarProductos(cliente, { ...CONSULTA_INICIAL, categoriaId: 'cat-1' })
    expect(llamadas).toContainEqual(['contains', 'categoria_ids', ['cat-1']])
  })

  it('propaga el error del servidor', async () => {
    const { cliente } = clienteFalso({ data: null, error: new Error('boom'), count: null })
    await expect(consultarProductos(cliente, CONSULTA_INICIAL)).rejects.toThrow('boom')
  })
})

describe('filtro «Stock bajo»', () => {
  const respuesta = { data: [], error: null, count: 0 }

  it('pide estado_stock = stock_bajo en el servidor solo cuando está activo', async () => {
    const activo = clienteFalso(respuesta)
    await consultarProductos(activo.cliente, { ...CONSULTA_INICIAL, stockBajo: true })
    expect(activo.llamadas).toContainEqual(['eq', 'estado_stock', 'stock_bajo'])
    const apagado = clienteFalso(respuesta)
    await consultarProductos(apagado.cliente, { ...CONSULTA_INICIAL, stockBajo: false })
    expect(apagado.llamadas.some(([m, columna]) => m === 'eq' && columna === 'estado_stock')).toBe(false)
  })

  it('cuenta como filtro activo', () => {
    expect(hayFiltrosActivos({ ...CONSULTA_INICIAL, stockBajo: true })).toBe(true)
    expect(hayFiltrosActivos({ ...CONSULTA_INICIAL, stockBajo: false })).toBe(false)
  })
})

describe('hayFiltrosActivos', () => {
  it('detecta texto o estado distinto de Todos', () => {
    expect(hayFiltrosActivos(CONSULTA_INICIAL)).toBe(false)
    expect(hayFiltrosActivos({ ...CONSULTA_INICIAL, texto: 'a' })).toBe(true)
    expect(hayFiltrosActivos({ ...CONSULTA_INICIAL, estado: 'inactivos' })).toBe(true)
    expect(hayFiltrosActivos({ ...CONSULTA_INICIAL, empresaId: 'emp-1' })).toBe(true)
    expect(hayFiltrosActivos({ ...CONSULTA_INICIAL, categoriaId: 'cat-1' })).toBe(true)
  })
})

describe('filtro de disponibilidad (F-CAT-17)', () => {
  it('se resuelve en el servidor con eq sobre la columna de la vista', async () => {
    const { cliente, llamadas } = clienteFalso({ data: [], error: null, count: 0 })
    await consultarProductos(cliente, { ...CONSULTA_INICIAL, disponibilidad: 'a_pedido' })
    expect(llamadas).toContainEqual(['eq', 'disponibilidad', 'a_pedido'])
  })
  it('sin filtro no agrega ninguna condición de disponibilidad', async () => {
    const { cliente, llamadas } = clienteFalso({ data: [], error: null, count: 0 })
    await consultarProductos(cliente, CONSULTA_INICIAL)
    expect(llamadas.some(([m, columna]) => m === 'eq' && columna === 'disponibilidad')).toBe(false)
  })
  it('cuenta como filtro activo', () => {
    expect(hayFiltrosActivos({ ...CONSULTA_INICIAL, disponibilidad: 'sin_stock' })).toBe(true)
    expect(hayFiltrosActivos(CONSULTA_INICIAL)).toBe(false)
  })
})

describe('búsqueda por código de barras (F-CAT-14)', () => {
  it('solo un texto de exactamente 13 dígitos es un código de barras', () => {
    expect(codigoBarrasBuscado('7790001000015')).toBe('7790001000015')
    expect(codigoBarrasBuscado(' 7790001000015 ')).toBe('7790001000015')
    for (const otro of ['779000100001', '77900010000150', '77900010000AB', 'joystick', '']) expect(codigoBarrasBuscado(otro)).toBeNull()
  })
  it('13 dígitos consulta por coincidencia exacta de código de barras o de SKU, sin buscar por nombre', async () => {
    const { cliente, llamadas } = clienteFalso({ data: [], error: null, count: 0 })
    await consultarProductos(cliente, { ...CONSULTA_INICIAL, texto: '7790001000015' })
    expect(llamadas).toContainEqual(['or', 'codigo_barras.eq.7790001000015,sku.ilike.7790001000015'])
    expect(llamadas.some(([, f]) => typeof f === 'string' && f.includes('nombre_norm'))).toBe(false)
  })
  it('ignora tildes y mayúsculas: «CÁMARA» se busca como «camara»', () => {
    expect(filtroBusquedaProductos('CÁMARA')).toBe('nombre_norm.ilike.%camara%,sku.ilike.%camara%')
  })
  it('otro texto sigue por nombre/SKU sin condición de código de barras', async () => {
    const { cliente, llamadas } = clienteFalso({ data: [], error: null, count: 0 })
    await consultarProductos(cliente, { ...CONSULTA_INICIAL, texto: 'joy' })
    expect(llamadas).toContainEqual(['or', 'nombre_norm.ilike.%joy%,sku.ilike.%joy%'])
    expect(llamadas.some(([m, columna]) => m === 'eq' && columna === 'codigo_barras')).toBe(false)
  })
})

describe('costo en el listado (F-CAT-16, FR-002)', () => {
  it('consultarCostos pide producto_costos del esquema dominio por los ids de la página', async () => {
    const returns = vi.fn().mockResolvedValue({ data: [{ producto_id: 'p-1', costo: '12.50' }], error: null })
    const inFn = vi.fn(() => ({ returns }))
    const from = vi.fn(() => ({ select: () => ({ in: inFn }) }))
    const schema = vi.fn(() => ({ from }))
    const costos = await consultarCostos({ schema } as never, ['p-1', 'p-2'])
    expect(schema).toHaveBeenCalledWith('dominio')
    expect(from).toHaveBeenCalledWith('producto_costos')
    expect(inFn).toHaveBeenCalledWith('producto_id', ['p-1', 'p-2'])
    expect(costos.get('p-1')).toBe('12.50')
    expect(costos.has('p-2')).toBe(false)
  })

  it('sin ids no consulta', async () => {
    const schema = vi.fn()
    expect((await consultarCostos({ schema } as never, [])).size).toBe(0)
    expect(schema).not.toHaveBeenCalled()
  })

  it('propaga el error de la consulta', async () => {
    const schema = () => ({ from: () => ({ select: () => ({ in: () => ({ returns: () => Promise.resolve({ data: null, error: { message: 'x' } }) }) }) }) })
    await expect(consultarCostos({ schema } as never, ['p-1'])).rejects.toEqual({ message: 'x' })
  })

  // MSF-716: los ids viajan en el `in.(…)` de la URL GET; con muchos hay que repartirlos.
  const ids = (n: number) => Array.from({ length: n }, (_, i) => `00000000-0000-4000-8000-${String(i).padStart(12, '0')}`)
  const largoUrlFiltro = (valores: string[]) =>
    new URLSearchParams({ producto_id: `in.(${valores.join(',')})` }).toString().length

  for (const cantidad of [500, 1000]) {
    it(`con ${cantidad} ids reparte en lotes con URL bajo el límite y devuelve todos los costos`, async () => {
      const llamadas: string[][] = []
      const schema = () => ({
        from: () => ({
          select: () => ({
            in: (_col: string, valores: string[]) => {
              llamadas.push(valores)
              return { returns: () => Promise.resolve({ data: valores.map((id) => ({ producto_id: id, costo: '1.00' })), error: null }) }
            },
          }),
        }),
      })
      const costos = await consultarCostos({ schema } as never, ids(cantidad))
      expect(costos.size).toBe(cantidad)
      expect(llamadas).toHaveLength(Math.ceil(cantidad / MAXIMO_IDS_POR_PETICION))
      for (const lote of llamadas) {
        expect(lote.length).toBeLessThanOrEqual(MAXIMO_IDS_POR_PETICION)
        expect(largoUrlFiltro(lote)).toBeLessThanOrEqual(8000)
      }
    })
  }

  it('formatearCosto da dos decimales y «—» sin costo; 0 es un costo válido', () => {
    expect(formatearCosto('12.5')).toBe('12,50')
    expect(formatearCosto(0)).toBe('0,00')
    expect(formatearCosto(null)).toBe('—')
    expect(formatearCosto(undefined)).toBe('—')
    expect(formatearCosto('abc')).toBe('—')
  })
})

describe('margenListado', () => {
  it('muestra el margen que calculó la base, con el dólar efectivo del producto', () => {
    expect(margenListado({ moneda: 'ARS', precioLista: 200, precioArs: 200, margen: 0.25 })).toBe(0.25)
    expect(margenListado({ moneda: 'USD', precioLista: 10, precioArs: 15100, margen: 0.6 })).toBe(0.6)
  })

  it('sin precio o sin margen de la base no inventa uno', () => {
    expect(margenListado(undefined)).toBeNull()
    expect(margenListado({ moneda: 'USD', precioLista: 100, precioArs: null, margen: null })).toBeNull()
    expect(margenListado({ moneda: 'ARS', precioLista: 0, precioArs: 0, margen: null })).toBeNull()
  })
})

describe('filtro «Bajo el mínimo» (margen mínimo)', () => {
  const respuesta = { data: [], error: null, count: 0 }
  const EMPRESA = 'e1000000-0000-0000-0000-000000000001'

  it('no pide columnas de margen ni filtra si la persona no las pidió', async () => {
    const { cliente, llamadas } = clienteFalso(respuesta)
    await consultarProductos(cliente, CONSULTA_INICIAL)
    const seleccion = llamadas.find(([m]) => m === 'select')?.[1] as string
    expect(seleccion).not.toContain('empresas_bajo_minimo')
    expect(llamadas.some(([m]) => m === 'or')).toBe(false)
  })

  it('pide las columnas de margen solo con conMargen', async () => {
    const { cliente, llamadas } = clienteFalso(respuesta)
    await consultarProductos(cliente, { ...CONSULTA_INICIAL, conMargen: true })
    const seleccion = llamadas.find(([m]) => m === 'select')?.[1] as string
    expect(seleccion).toContain('empresas_bajo_minimo')
    expect(seleccion).toContain('ganancia_empresas')
  })

  it('con una empresa filtra en el servidor por esa empresa', async () => {
    const { cliente, llamadas } = clienteFalso(respuesta)
    await consultarProductos(cliente, { ...CONSULTA_INICIAL, bajoMinimo: true, empresaId: EMPRESA })
    expect(llamadas).toContainEqual(['or', `margen_visible.eq.false,empresas_bajo_minimo.ov.{${EMPRESA}}`])
  })

  it('sin empresa filtra por cualquiera de las accesibles', async () => {
    const { cliente, llamadas } = clienteFalso(respuesta)
    await consultarProductos(cliente, { ...CONSULTA_INICIAL, bajoMinimo: true })
    expect(llamadas).toContainEqual(['or', 'margen_visible.eq.false,empresas_bajo_minimo.not.eq.{}'])
  })

  it('cuenta como filtro activo', () => {
    expect(hayFiltrosActivos({ ...CONSULTA_INICIAL, bajoMinimo: true })).toBe(true)
  })

  it('la ganancia es la de la empresa elegida o, sin empresa, la peor', () => {
    const fila = { ganancia_empresas: { 'e-1': 29.99, 'e-2': 30, 'e-3': -5 } }
    expect(gananciaListado(fila, 'e-2')).toBe(30)
    expect(gananciaListado(fila, null)).toBe(-5)
    expect(gananciaListado(fila, 'e-9')).toBeNull()
    expect(gananciaListado({}, null)).toBeNull()
  })

  it('la marca es por la empresa elegida o por alguna', () => {
    const fila = { empresas_bajo_minimo: ['e-2'] }
    expect(estaBajoMinimo(fila, 'e-2')).toBe(true)
    expect(estaBajoMinimo(fila, 'e-1')).toBe(false)
    expect(estaBajoMinimo(fila, null)).toBe(true)
    expect(estaBajoMinimo({}, null)).toBe(false)
  })
})
