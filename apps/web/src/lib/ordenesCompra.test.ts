import { describe, expect, it } from 'vitest'
import {
  MAXIMO_ITEMS, formularioOrdenVacio, lineasParaRpc, mensajeDeErrorOrden, sumarSugeridos, unidadesDeLineas,
  validarMotivoAnulacion, validarOrden,
} from './ordenesCompra'

const EMPRESA = '11111111-1111-1111-1111-111111111111'
const PROVEEDOR = '22222222-2222-2222-2222-222222222222'
const PRODUCTO = '33333333-3333-3333-3333-333333333333'
const PRODUCTO_2 = '44444444-4444-4444-4444-444444444444'
const HOY = '2026-11-09'

const valido = () => ({
  ...formularioOrdenVacio(HOY),
  empresa_id: EMPRESA,
  proveedor_id: PROVEEDOR,
  lineas: [{ producto_id: PRODUCTO, cantidad: '10' }],
})

describe('validarOrden', () => {
  it('acepta una orden completa', () => {
    expect(validarOrden(valido(), HOY)).toEqual({})
  })

  it('exige empresa y al menos un producto, pero no el proveedor', () => {
    const errores = validarOrden({ ...formularioOrdenVacio(HOY), lineas: [] }, HOY)
    expect(errores.empresa_id).toBeDefined()
    expect(errores.proveedor_id).toBeUndefined()
    expect(errores.lineas).toBe('Agregá al menos un producto a la orden.')
  })

  it('acepta una orden sin proveedor ni «pedido por»', () => {
    expect(validarOrden({ ...valido(), proveedor_id: '', pedido_por: '' }, HOY)).toEqual({})
  })

  it('rechaza un proveedor que no es un identificador válido', () => {
    expect(validarOrden({ ...valido(), proveedor_id: 'cualquiera' }, HOY).proveedor_id).toBeDefined()
  })

  it('admite hasta 200 productos y rechaza 201', () => {
    const lineas = (n: number) => Array.from({ length: n }, (_, i) => ({
      producto_id: `00000000-0000-0000-0000-${String(i + 1).padStart(12, '0')}`,
      cantidad: '1',
    }))
    expect(validarOrden({ ...valido(), lineas: lineas(MAXIMO_ITEMS) }, HOY).lineas).toBeUndefined()
    expect(validarOrden({ ...valido(), lineas: lineas(MAXIMO_ITEMS + 1) }, HOY).lineas).toContain('200')
  })

  it('rechaza una fecha futura', () => {
    const errores = validarOrden({ ...valido(), fecha: '2026-11-10' }, HOY)
    expect(errores.fecha).toBe('La fecha no puede ser futura.')
  })

  it('rechaza cantidades que no son enteros positivos', () => {
    const errores = validarOrden({ ...valido(), lineas: [{ producto_id: PRODUCTO, cantidad: '0' }] }, HOY)
    expect(errores.porLinea?.[0].cantidad).toBeDefined()
  })

  it('no deja repetir el mismo producto', () => {
    const errores = validarOrden({
      ...valido(),
      lineas: [{ producto_id: PRODUCTO, cantidad: '1' }, { producto_id: PRODUCTO, cantidad: '2' }],
    }, HOY)
    expect(errores.porLinea?.[1].producto_id).toBe('No repitas el mismo producto.')
  })

  it('acepta dos productos distintos', () => {
    const errores = validarOrden({
      ...valido(),
      lineas: [{ producto_id: PRODUCTO, cantidad: '1' }, { producto_id: PRODUCTO_2, cantidad: '2' }],
    }, HOY)
    expect(errores.porLinea).toBeUndefined()
  })

  it('rechaza observaciones más largas de lo permitido', () => {
    const errores = validarOrden({ ...valido(), observaciones: 'a'.repeat(1001) }, HOY)
    expect(errores.observaciones).toContain('1000')
  })
})

describe('lineasParaRpc', () => {
  it('manda el producto y la cantidad como número', () => {
    expect(lineasParaRpc([{ producto_id: PRODUCTO, cantidad: '10' }])).toEqual([
      { producto_id: PRODUCTO, cantidad: 10 },
    ])
  })
})

describe('sumarSugeridos', () => {
  const sugerido = (id: string, cantidad: number) => ({
    producto_id: id, nombre: `Producto ${id}`, sku: `SKU-${id}`, disponible: 0, cantidad_sugerida: cantidad,
  })

  it('agrega los sugeridos con su cantidad sin duplicar los ya cargados', () => {
    const resultado = sumarSugeridos(
      [{ producto_id: PRODUCTO, cantidad: '7' }],
      [sugerido(PRODUCTO, 10), sugerido(PRODUCTO_2, 4)],
    )
    expect(resultado.agregados).toBe(1)
    expect(resultado.omitidosPorTope).toBe(0)
    expect(resultado.lineas).toEqual([
      { producto_id: PRODUCTO, cantidad: '7' },
      { producto_id: PRODUCTO_2, cantidad: '4', nombre: `Producto ${PRODUCTO_2}`, sku: `SKU-${PRODUCTO_2}`, disponible: 0 },
    ])
  })

  it('no pasa del tope de la orden e informa cuántos quedaron afuera', () => {
    const cargadas = Array.from({ length: MAXIMO_ITEMS - 1 }, (_, i) => ({
      producto_id: `00000000-0000-0000-0000-${String(i + 1).padStart(12, '0')}`, cantidad: '1',
    }))
    const resultado = sumarSugeridos(cargadas, [sugerido(PRODUCTO, 1), sugerido(PRODUCTO_2, 1)])
    expect(resultado.lineas).toHaveLength(MAXIMO_ITEMS)
    expect(resultado.agregados).toBe(1)
    expect(resultado.omitidosPorTope).toBe(1)
  })
})

describe('unidadesDeLineas', () => {
  it('suma las cantidades e ignora las que no son números', () => {
    expect(unidadesDeLineas([
      { producto_id: PRODUCTO, cantidad: '10' },
      { producto_id: PRODUCTO_2, cantidad: 'x' },
    ])).toBe(10)
  })
})

describe('validarMotivoAnulacion', () => {
  it('exige un motivo de 3 a 500 caracteres', () => {
    expect(validarMotivoAnulacion('ab')).toContain('al menos 3')
    expect(validarMotivoAnulacion('a'.repeat(501))).toContain('hasta 500')
    expect(validarMotivoAnulacion('Ya no hace falta')).toBeNull()
  })
})

describe('mensajeDeErrorOrden', () => {
  it('traduce el permiso de la base a un mensaje en castellano', () => {
    const mensaje = mensajeDeErrorOrden({ code: '42501', message: 'Tu rol no puede crear órdenes de compra' }, 'por defecto')
    expect(mensaje).toContain('permiso')
  })

  it('traduce el producto inexistente o inactivo', () => {
    const mensaje = mensajeDeErrorOrden({ code: '22023', message: 'Revisá los productos: alguno no existe o está inactivo' }, 'por defecto')
    expect(mensaje).toBe('Revisá los productos: alguno no existe o está inactivo.')
  })

  it('traduce «pedido por» inválido antes que el mensaje de empresa', () => {
    const mensaje = mensajeDeErrorOrden({
      code: '22023', message: 'Elegí una persona de la organización con acceso a Stock y a la empresa de la compra',
    }, 'por defecto')
    expect(mensaje).toContain('persona')
  })

  it('traduce definir el proveedor de una orden que ya lo tiene o ya no está emitida', () => {
    expect(mensajeDeErrorOrden({ code: '22023', message: 'La orden ya tiene proveedor' }, 'x')).toBe('Esa orden ya tiene proveedor.')
    expect(mensajeDeErrorOrden({ code: '22023', message: 'Solo se define el proveedor de una orden emitida' }, 'x'))
      .toBe('Solo se puede definir el proveedor de una orden emitida.')
  })

  it('traduce la orden que ya no está disponible (fuera de alcance o inexistente) a recargar la lista', () => {
    const mensaje = mensajeDeErrorOrden({ code: '22023', message: 'La orden no existe' }, 'por defecto')
    expect(mensaje).toBe('La orden ya no está disponible. Recargá la lista.')
  })

  it('traduce la fecha de recepción inválida', () => {
    const mensaje = mensajeDeErrorOrden({ code: '22023', message: 'La fecha de recepción no puede ser futura ni anterior a la de la orden' }, 'por defecto')
    expect(mensaje).toContain('fecha de recepción')
  })

  it('traduce cada mensaje 22023 de la orden con el texto exacto del servidor', () => {
    const traducir = (message: string) => mensajeDeErrorOrden({ code: '22023', message }, 'por defecto')
    expect(traducir('No repitas el mismo producto en una orden')).toBe('No repitas el mismo producto en una orden.')
    expect(traducir('Agregá al menos un producto para la orden')).toBe('Agregá al menos un producto a la orden.')
    expect(traducir('La búsqueda admite hasta 100 caracteres')).toBe('La búsqueda admite hasta 100 caracteres.')
    expect(traducir('Una orden admite hasta 200 productos')).toBe(`Una orden admite hasta ${MAXIMO_ITEMS} productos.`)
    expect(traducir('La cantidad debe ser un entero mayor a cero')).toBe('La cantidad debe ser un entero mayor a cero.')
    expect(traducir('Revisá los productos: alguno no es válido')).toBe('Revisá los productos: alguno no existe o está inactivo.')
    expect(traducir('Elegí una empresa activa a la que tengas acceso')).toBe('Elegí una empresa activa a la que tengas acceso.')
    expect(traducir('Elegí un proveedor activo de la organización')).toBe('Elegí un proveedor activo de la organización.')
    expect(traducir('La fecha de la orden no puede ser futura')).toBe('La fecha de la orden no puede ser futura.')
    expect(traducir('Las observaciones admiten hasta 1000 caracteres')).toContain('Las observaciones admiten hasta')
  })

  it('deja el mensaje por defecto cuando el error no se reconoce', () => {
    expect(mensajeDeErrorOrden({ code: '99999', message: 'algo raro' }, 'por defecto')).toBe('por defecto')
  })
})
