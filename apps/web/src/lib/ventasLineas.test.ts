import { MENSAJE_CONFLICTO_COMPROBANTE, MENSAJE_DATO_INVALIDO_COMPROBANTE, esComprobanteInexistente, esConflictoDeEdicion, mensajeDeErrorComprobante } from './ventas'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({ rpc: vi.fn() }))

vi.mock('./supabase', () => ({ supabaseClient: { rpc: mocks.rpc } }))

import {
  aEntradas,
  aLineas,
  conCambio,
  conProductoAgregado,
  disponibleDeLinea,
  disponibleParaVenta,
  guardarLineasComprobante,
  hayFaltante,
  lineaEnPromocion,
  mensajeFaltante,
  parsearCantidadLinea,
  parsearPrecioLinea,
  ahorroSobrePrecioNormal,
  fraseAhorroCompra,
  fraseTotalCompra,
  marcaListaLinea,
  marcaTotalLinea,
  rotuloDescuentoPorCantidad,
  rotuloEscalaLinea,
  sinLinea,
  textoAyudaCliente,
  type EntradaLinea,
  type LineaComprobante,
} from './ventasLineas'

const linea = (cambios: Partial<LineaComprobante> = {}): LineaComprobante => ({
  id: 'l-1',
  orden: 1,
  producto_id: 'p-1',
  descripcion: 'Joystick',
  codigo: 'JOY-1',
  cantidad: 10,
  precio_unitario: 800,
  escala: 'x10',
  precio_manual: false,
  alicuota_porcentaje: 21,
  deposito_id: 'd-1',
  deposito: 'Principal',
  a_pedido: false,
  stock: 10,
  reservado: 3,
  subtotal_sin_iva: 8000,
  iva: 1680,
  ...cambios,
})

const entrada = (cambios: Partial<EntradaLinea> = {}): EntradaLinea => ({
  producto_id: 'p-1',
  cantidad: 1,
  deposito_id: 'd-1',
  precio_manual: null,
  ...cambios,
})

describe('ventasLineas · disponible y faltante (FR-017, FR-018)', () => {
  it('el disponible es existencias del depósito menos lo reservado, nunca negativo', () => {
    expect(disponibleDeLinea(linea())).toBe(7)
    expect(disponibleDeLinea(linea({ stock: 2, reservado: 5 }))).toBe(0)
  })

  it('hay faltante solo si la cantidad supera el disponible', () => {
    expect(hayFaltante(linea({ cantidad: 7 }))).toBe(false)
    expect(hayFaltante(linea({ cantidad: 8 }))).toBe(true)
  })

  it('un producto «A pedido» no tiene faltante: no descuenta stock', () => {
    expect(hayFaltante(linea({ a_pedido: true, cantidad: 99 }))).toBe(false)
  })

  it('el mensaje de faltante nombra el disponible, el depósito y la cantidad pedida', () => {
    expect(mensajeFaltante(linea({ cantidad: 9 }))).toContain('Hay 7 disponibles en Principal')
    expect(mensajeFaltante(linea({ cantidad: 9 }))).toContain('la línea pide 9')
  })

  it('rotula la escala aplicada o el precio manual', () => {
    expect(rotuloEscalaLinea(linea())).toBe('escala x10')
    expect(rotuloEscalaLinea(linea({ precio_manual: true }))).toBe('precio manual')
  })

  it('muestra el descuento del cliente aplicado a la escala (F-VTA-32)', () => {
    expect(rotuloEscalaLinea(linea({ descuento_pct: 5 }))).toBe('escala x10 · 5 % de descuento')
    expect(rotuloEscalaLinea(linea({ descuento_pct: 0 }))).toBe('escala x10')
    expect(rotuloEscalaLinea(linea({ descuento_pct: 5, precio_manual: true }))).toBe('precio manual')
  })
})

describe('ventasLineas · entradas y edición', () => {
  it('manda el precio manual solo cuando la línea es manual', () => {
    expect(aEntradas([linea(), linea({ precio_manual: true, precio_unitario: 950 })])).toEqual([
      { producto_id: 'p-1', cantidad: 10, deposito_id: 'd-1', precio_manual: null },
      { producto_id: 'p-1', cantidad: 10, deposito_id: 'd-1', precio_manual: 950 },
    ])
  })

  it('agregar el mismo producto desde el mismo depósito suma una unidad; otro depósito crea línea', () => {
    const lista = conProductoAgregado([entrada({ cantidad: 2 })], 'p-1', 'd-1')
    expect(lista).toHaveLength(1)
    expect(lista[0].cantidad).toBe(3)
    expect(conProductoAgregado(lista, 'p-1', 'd-2')).toHaveLength(2)
  })

  it('no fusiona con una línea de precio manual', () => {
    const lista = conProductoAgregado([entrada({ cantidad: 2, precio_manual: 950 })], 'p-1', 'd-1')
    expect(lista).toHaveLength(2)
  })

  it('cambia, quita y limita la cantidad a un entero positivo', () => {
    const lista = [entrada({ cantidad: 1 }), entrada({ producto_id: 'p-2' })]
    expect(conCambio(lista, 0, { cantidad: 5 })[0].cantidad).toBe(5)
    expect(sinLinea(lista, 1)).toHaveLength(1)
    expect(parsearCantidadLinea('0')).toBeNull()
    expect(parsearCantidadLinea('2,5')).toBeNull()
    expect(parsearCantidadLinea('12')).toBe(12)
  })

  it('el precio vacío quita el manual; un valor inválido no se acepta', () => {
    expect(parsearPrecioLinea('')).toBeNull()
    expect(parsearPrecioLinea('1234,56')).toBe(1234.56)
    expect(parsearPrecioLinea('-1')).toBeUndefined()
    expect(parsearPrecioLinea('1,234')).toBeUndefined()
  })

  it('normaliza los números que llegan de la base', () => {
    const [normalizada] = aLineas([
      { id: 'l-1', cantidad: '3', precio_unitario: '800.50', stock: '10', reservado: '2', subtotal_sin_iva: '2401.5', iva: '504.32' },
    ])
    expect(normalizada.cantidad).toBe(3)
    expect(normalizada.precio_unitario).toBe(800.5)
    expect(normalizada.stock).toBe(10)
    expect(normalizada.reservado).toBe(2)
    expect(normalizada.subtotal_sin_iva).toBe(2401.5)
    expect(normalizada.iva).toBe(504.32)
    expect(aLineas(null)).toEqual([])
  })
})

describe('ventasLineas · descuento por cantidad (F-PRE-27)', () => {
  it('muestra el concepto y el % con los que se vendió la línea', () => {
    const l = linea({ escala: 'x1', escala_concepto: 'Caja', escala_unidades: 10, escala_descuento_pct: 10 })
    expect(rotuloDescuentoPorCantidad(l)).toBe('Caja \u221210 %')
    expect(rotuloEscalaLinea(l)).toBe('Caja \u221210 %')
    expect(rotuloEscalaLinea({ ...l, escala_descuento_pct: 7.5 })).toBe('Caja \u22127,5 %')
  })

  it('sin escala aplicada sigue el rótulo de siempre y un precio manual o una promoción mandan', () => {
    expect(rotuloDescuentoPorCantidad(linea({ escala_concepto: null }))).toBeNull()
    expect(rotuloEscalaLinea(linea({ escala: 'x1', escala_concepto: null }))).toBe('escala x1')
    expect(rotuloEscalaLinea(linea({ escala_concepto: 'Caja', escala_descuento_pct: 10, precio_manual: true }))).toBe('precio manual')
    expect(rotuloEscalaLinea(linea({ escala_concepto: 'Caja', escala_descuento_pct: 10, precio_referencia: 2000, precio_unitario: 900 }))).toBe('promoción')
  })
})

describe('ventasLineas · precio promocional (F-2, FR-015/FR-016)', () => {
  it('una línea con precio_referencia numérico está en promoción y su rótulo es «promoción», sin escala ni descuento', () => {
    const enPromocion = linea({ precio_unitario: 900, precio_referencia: 1000, escala: 'x1', descuento_pct: 0 })
    expect(lineaEnPromocion(enPromocion)).toBe(true)
    expect(rotuloEscalaLinea(enPromocion)).toBe('promoción')
    // Aunque llegara un descuento, la promoción no lo muestra (no se aplicó).
    expect(rotuloEscalaLinea({ ...enPromocion, descuento_pct: 5 })).toBe('promoción')
  })

  it('sin referencia (null o ausente) no hay promoción y el rótulo no cambia', () => {
    expect(lineaEnPromocion(linea({ precio_referencia: null }))).toBe(false)
    expect(lineaEnPromocion(linea())).toBe(false)
    expect(rotuloEscalaLinea(linea({ precio_referencia: null }))).toBe('escala x10')
    expect(rotuloEscalaLinea(linea({ precio_referencia: null, descuento_pct: 5 }))).toBe('escala x10 · 5 % de descuento')
  })

  it('el precio manual y las líneas sin_stock nunca se muestran en promoción', () => {
    expect(lineaEnPromocion(linea({ precio_manual: true, precio_referencia: 1000 }))).toBe(false)
    expect(rotuloEscalaLinea(linea({ precio_manual: true, precio_referencia: 1000 }))).toBe('precio manual')
    expect(lineaEnPromocion(linea({ sin_stock: true, precio_referencia: 1000 }))).toBe(false)
  })

  it('mapea precio_referencia a número (o null) y descarta promocion_id si llegara', () => {
    const [con, sin, ausente] = aLineas([
      { id: 'a', precio_unitario: '900', precio_referencia: '1000.00', promocion_id: 'prom-1' },
      { id: 'b', precio_unitario: '900', precio_referencia: null },
      { id: 'c', precio_unitario: '900' },
    ])
    expect(con.precio_referencia).toBe(1000)
    expect(sin.precio_referencia).toBeNull()
    expect(ausente.precio_referencia).toBeNull()
    expect(con).not.toHaveProperty('promocion_id')
  })

  it('al reenviar las líneas no se manda la referencia ni la promoción (el servidor las ignora y recalcula)', () => {
    const [enviada] = aEntradas([linea({ precio_unitario: 900, precio_referencia: 1000 })])
    expect(enviada).toEqual({ producto_id: 'p-1', cantidad: 10, deposito_id: 'd-1', precio_manual: null })
  })
})

describe('ventasLineas · base', () => {
  beforeEach(() => {
    mocks.rpc.mockReset()
  })

  it('guarda las líneas con el token de bloqueo optimista', async () => {
    mocks.rpc.mockResolvedValue({ error: null })
    await guardarLineasComprobante('k-1', [entrada()], '2026-10-24T10:00:00Z')
    expect(mocks.rpc).toHaveBeenCalledWith('guardar_lineas_comprobante', {
      p_id: 'k-1',
      p_lineas: [entrada()],
      p_actualizado_en: '2026-10-24T10:00:00Z',
    })
  })

  it('propaga el error de la base', async () => {
    const error = { code: '40001', message: 'conflicto' }
    mocks.rpc.mockResolvedValue({ error })
    await expect(guardarLineasComprobante('k-1', [], '2026-10-24T10:00:00Z')).rejects.toBe(error)
  })

  it('devuelve el disponible y null cuando la base no encuentra el producto o el depósito', async () => {
    mocks.rpc.mockResolvedValueOnce({ data: 7, error: null })
    await expect(disponibleParaVenta('p-1', 'd-1')).resolves.toBe(7)
    mocks.rpc.mockResolvedValueOnce({ data: null, error: null })
    await expect(disponibleParaVenta('p-1', 'd-2')).resolves.toBeNull()
    expect(mocks.rpc).toHaveBeenCalledWith('disponible_para_venta', { p_producto_id: 'p-1', p_deposito_id: 'd-1' })
  })
})

describe('ventasLineas · marca de la lista de precios', () => {
  it('arma «Lista: nombre ±n %» con el porcentaje congelado', () => {
    expect(marcaListaLinea(linea({ lista_nombre: 'Revendedores', lista_ajuste_pct: -20 }))).toBe('Lista: Revendedores \u221220 %')
    expect(marcaListaLinea(linea({ lista_nombre: 'Recargo', lista_ajuste_pct: 12.5 }))).toBe('Lista: Recargo +12,5 %')
    expect(marcaListaLinea(linea({ lista_nombre: 'Cero', lista_ajuste_pct: 0 }))).toBe('Lista: Cero 0 %')
  })

  it('cuando gana la promoción la marca aclara que rige la promoción', () => {
    expect(marcaListaLinea(linea({ lista_nombre: 'Revendedores', lista_ajuste_pct: -20, precio_referencia: 800 }))).toBe(
      'Lista: Revendedores \u221220 % (rige la promoción)',
    )
  })

  it('sin lista, con precio manual o en una línea sin stock no hay marca', () => {
    expect(marcaListaLinea(linea())).toBeNull()
    expect(marcaListaLinea(linea({ lista_nombre: null, lista_ajuste_pct: -20 }))).toBeNull()
    expect(marcaListaLinea(linea({ lista_nombre: 'Revendedores', lista_ajuste_pct: null }))).toBeNull()
    expect(marcaListaLinea(linea({ lista_nombre: 'Revendedores', lista_ajuste_pct: -20, precio_manual: true }))).toBeNull()
    expect(marcaListaLinea(linea({ lista_nombre: 'Revendedores', lista_ajuste_pct: -20, sin_stock: true }))).toBeNull()
  })

  it('aLineas convierte el porcentaje a número, conserva el nombre y descarta el identificador de la lista', () => {
    const [convertida] = aLineas([{ ...linea(), lista_ajuste_pct: '-20.00', lista_nombre: 'Revendedores', lista_precio_id: 'lista-secreta' }])
    expect(convertida.lista_ajuste_pct).toBe(-20)
    expect(convertida.lista_nombre).toBe('Revendedores')
    expect(JSON.stringify(convertida)).not.toContain('lista-secreta')
  })

  it('aLineas deja nulos la lista y su porcentaje cuando no llegan', () => {
    const [convertida] = aLineas([linea()])
    expect(convertida.lista_ajuste_pct).toBeNull()
    expect(convertida.lista_nombre).toBeNull()
  })
})

describe('ventasLineas · línea que la lista lleva a cero', () => {
  it('el comprobante muestra el mensaje de la base con el nombre del producto', () => {
    const spy = vi.spyOn(console, 'error').mockImplementation(() => undefined)
    const mensaje = 'El producto «Tornillo» (línea 2) queda sin precio con la lista de precios del cliente (el descuento lo lleva a cero)'
    expect(mensajeDeErrorComprobante({ code: '22023', message: mensaje }, 'No pudimos guardar las líneas del comprobante.')).toBe(mensaje)
    spy.mockRestore()
  })

  it('un 22023 sin campo muestra un texto fijo y no el mensaje crudo del servidor', () => {
    const spy = vi.spyOn(console, 'error').mockImplementation(() => undefined)
    const texto = mensajeDeErrorComprobante({ code: '22023', message: 'violates constraint "x_fk" on table "comprobantes"' }, 'No pudimos guardar.')
    expect(texto).toBe(MENSAJE_DATO_INVALIDO_COMPROBANTE)
    expect(texto).not.toContain('constraint')
    spy.mockRestore()
  })

  it('solo registra el código del error, no el objeto completo del servidor', () => {
    const spy = vi.spyOn(console, 'error').mockImplementation(() => undefined)
    mensajeDeErrorComprobante({ code: '22023', message: 'detalle interno', details: 'fila 3', hint: 'secreto' }, 'No pudimos guardar.')
    expect(spy).toHaveBeenCalledWith('No pudimos guardar.', '22023')
    expect(JSON.stringify(spy.mock.calls)).not.toContain('detalle interno')
    spy.mockRestore()
  })
})

describe('ventas · códigos de la base que PostgREST contesta como 4xx (20270507340000)', () => {
  it('el conflicto de edición se reconoce con el código viejo (40001) y con el nuevo (PT412)', () => {
    const spy = vi.spyOn(console, 'error').mockImplementation(() => undefined)
    for (const code of ['40001', 'PT412']) {
      expect(esConflictoDeEdicion({ code })).toBe(true)
      expect(mensajeDeErrorComprobante({ code }, 'x')).toBe(MENSAJE_CONFLICTO_COMPROBANTE)
    }
    expect(esConflictoDeEdicion({ code: 'PT409' })).toBe(false)
    spy.mockRestore()
  })

  it('el comprobante inexistente se reconoce con P0002 y con PT404', () => {
    const spy = vi.spyOn(console, 'error').mockImplementation(() => undefined)
    for (const code of ['P0002', 'PT404']) {
      expect(esComprobanteInexistente({ code })).toBe(true)
      expect(mensajeDeErrorComprobante({ code }, 'x')).toMatch(/no existe/)
    }
    spy.mockRestore()
  })
})

describe('ventasLineas · descuento por total de la compra (F-PRE-23)', () => {
  it('la marca de la línea dice «Por monto −N %» con lo que devolvió el servidor', () => {
    expect(marcaTotalLinea(linea({ total_descuento_pct: 5 }), 5)).toBe('Por monto −5 %')
    expect(marcaTotalLinea(linea({ total_descuento_pct: 2.5 }), 2.5)).toBe('Por monto −2,5 %')
  })

  it('avisa «(tope del producto)» cuando el máximo frenó el % del tramo', () => {
    expect(marcaTotalLinea(linea({ total_descuento_pct: 3 }), 8)).toBe('Por monto −3 % (tope del producto)')
  })

  it('no hay marca sin tramo, con precio manual, sin stock o cuando rige una promoción', () => {
    expect(marcaTotalLinea(linea(), 5)).toBeNull()
    expect(marcaTotalLinea(linea({ total_descuento_pct: null }), 5)).toBeNull()
    expect(marcaTotalLinea(linea({ total_descuento_pct: 5, precio_manual: true }), 5)).toBeNull()
    expect(marcaTotalLinea(linea({ total_descuento_pct: 5, sin_stock: true }), 5)).toBeNull()
    expect(marcaTotalLinea(linea({ total_descuento_pct: 5, precio_referencia: 1000 }), 5)).toBeNull()
  })

  const pesos = (valor: number) => `$ ${valor}`

  it('la frase dice el total y el tramo, o que la compra no llega al primer tramo', () => {
    expect(fraseTotalCompra({ total_referencia_con_iva: 260000, total_tramo_pct: 5 }, pesos)).toBe('Total de la compra con IVA: $ 260000 → tramo del 5 %.')
    expect(fraseTotalCompra({ total_referencia_con_iva: 1210, total_tramo_pct: null }, pesos)).toBe('La compra no llega al primer tramo.')
    expect(fraseTotalCompra({ total_referencia_con_iva: 0, total_tramo_pct: null }, pesos)).toBe('La compra no llega al primer tramo.')
  })

  it('un comprobante anterior (sin total guardado) no muestra la frase', () => {
    expect(fraseTotalCompra({ total_referencia_con_iva: null, total_tramo_pct: null }, pesos)).toBeNull()
    expect(fraseTotalCompra({}, pesos)).toBeNull()
  })

  it('aLineas conserva los nulos de las líneas anteriores y convierte los números nuevos', () => {
    const [anterior, nueva] = aLineas([
      { id: 'a', cantidad: 1, precio_unitario: 10, alicuota_porcentaje: 21, stock: 0, reservado: 0, subtotal_sin_iva: 10, iva: 2 },
      { id: 'b', cantidad: 1, precio_unitario: 10, alicuota_porcentaje: 21, stock: 0, reservado: 0, subtotal_sin_iva: 10, iva: 2, total_descuento_pct: '5.00', precio_lista_unitario: '12.00' },
    ])
    expect(anterior.total_descuento_pct).toBeNull()
    expect(anterior.precio_lista_unitario).toBeNull()
    expect(nueva.total_descuento_pct).toBe(5)
    expect(nueva.precio_lista_unitario).toBe(12)
  })
})

describe('ventasLineas · combinar con los otros descuentos: rige el menor (F-PRE-24)', () => {
  const pesos = (valor: number) => `$ ${valor}`
  // Tres líneas con IVA del 21 %: tramo (lista 1000, cobra 920), escala (cobra 900 × 5) y promoción (cobra 850).
  const combinadas = [
    linea({ id: 'a', cantidad: 1, precio_unitario: 920, precio_lista_unitario: 1000, total_descuento_pct: 8 }),
    linea({ id: 'b', cantidad: 5, precio_unitario: 900, precio_lista_unitario: 1000, escala_concepto: 'Pack', escala_descuento_pct: 10 }),
    linea({ id: 'c', cantidad: 1, precio_unitario: 850, precio_lista_unitario: 1000, precio_referencia: 920 }),
  ]

  it('el ahorro suma (precio de lista de la tienda − precio cobrado) × cantidad de escala, tramo y promoción (CA-PRE-24-6)', () => {
    expect(ahorroSobrePrecioNormal(combinadas, false)).toBe(730)
  })

  it('la lista del cliente también suma al ahorro, medida contra el precio de lista de la tienda', () => {
    const conLista = [linea({ cantidad: 1, precio_unitario: 80000, precio_lista_unitario: 100000, lista_ajuste_pct: -20, lista_nombre: 'Lista 20' })]
    expect(ahorroSobrePrecioNormal(conLista, false)).toBe(20000)
  })

  it('con IVA multiplica cada línea por su alícuota (consumidor final) y redondea a centavos', () => {
    expect(ahorroSobrePrecioNormal(combinadas, true)).toBe(883.3)
    const mixta = [
      linea({ cantidad: 3, precio_unitario: 33.33, precio_lista_unitario: 40, alicuota_porcentaje: 10.5 }),
      linea({ cantidad: 1, precio_unitario: 90, precio_lista_unitario: 100, alicuota_porcentaje: 0 }),
    ]
    expect(ahorroSobrePrecioNormal(mixta, true)).toBe(32.11)
  })

  it('no cuenta precio manual, líneas sin stock ni líneas sin precio de lista (comprobante anterior o tienda sin tramos)', () => {
    expect(ahorroSobrePrecioNormal([linea({ precio_manual: true, precio_unitario: 1, precio_lista_unitario: 1000 })], false)).toBeNull()
    expect(ahorroSobrePrecioNormal([linea({ sin_stock: true, precio_unitario: 1, precio_lista_unitario: 1000 })], false)).toBeNull()
    expect(ahorroSobrePrecioNormal([linea({ precio_lista_unitario: null })], false)).toBeNull()
    expect(ahorroSobrePrecioNormal([linea()], false)).toBeNull()
    expect(ahorroSobrePrecioNormal([], false)).toBeNull()
    expect(ahorroSobrePrecioNormal([...combinadas, linea({ id: 'm', precio_manual: true, precio_unitario: 1, precio_lista_unitario: 1000 })], false)).toBe(730)
  })

  it('una línea con recargo no ahorra nada (aislada)', () => {
    expect(ahorroSobrePrecioNormal([linea({ cantidad: 1, precio_unitario: 1100, precio_lista_unitario: 1000 })], false)).toBe(0)
  })

  it('el ahorro es por línea: una línea con recargo no resta el ahorro de las otras', () => {
    const mixto = [
      linea({ id: 'a', cantidad: 1, precio_unitario: 9000, precio_lista_unitario: 10000 }),
      linea({ id: 'b', cantidad: 1, precio_unitario: 1300, precio_lista_unitario: 1000 }),
    ]
    expect(ahorroSobrePrecioNormal(mixto, false)).toBe(1000)
  })

  it('la frase cierra con el ahorro y «No se suman…»; el consumidor final lo ve con IVA y sin sufijo, el resto sin IVA y con « + IVA»', () => {
    expect(fraseAhorroCompra(combinadas, false, pesos)).toBe(
      'Ahorro sobre el precio normal: $ 730 + IVA, contando escalas, total de la compra, lista del cliente y promociones. No se suman: en cada línea rige el que más conviene.',
    )
    expect(fraseAhorroCompra(combinadas, true, pesos)).toBe(
      'Ahorro sobre el precio normal: $ 883.3, contando escalas, total de la compra, lista del cliente y promociones. No se suman: en cada línea rige el que más conviene.',
    )
  })

  it('sin precio de lista guardado no hay frase de ahorro', () => {
    expect(fraseAhorroCompra([linea()], false, pesos)).toBeNull()
  })

  it('el texto de ayuda del cliente es el del prototipo según el tipo', () => {
    expect(textoAyudaCliente('mayorista')).toBe('Cliente mayorista: rige el descuento que más conviene.')
    expect(textoAyudaCliente('minorista')).toBe(
      'Cada línea usa el precio que más conviene: por cantidad de unidades, por el total de la compra o en promoción.',
    )
    expect(textoAyudaCliente(undefined)).toBe(textoAyudaCliente('minorista'))
  })

  it('las marcas de lista, escala, tramo y promoción conviven sin pisarse: cada línea dice lo que rigió', () => {
    const lista = { lista_ajuste_pct: -20, lista_nombre: 'Revendedores' }
    // Rigió la lista: marca de lista, ninguna del tramo.
    expect(marcaListaLinea(linea(lista))).toBe('Lista: Revendedores −20 %')
    expect(marcaTotalLinea(linea(lista), 8)).toBeNull()
    // Rigió el tramo: marca del tramo, ninguna de la lista (el servidor la limpia).
    expect(marcaTotalLinea(linea({ total_descuento_pct: 8 }), 8)).toBe('Por monto −8 %')
    expect(marcaListaLinea(linea({ total_descuento_pct: 8 }))).toBeNull()
    // Rigió la promoción: el precio anterior y la lista aclarada; el tramo no se marca aunque el servidor lo hubiera tenido de referencia.
    const promo = linea({ ...lista, precio_referencia: 920, precio_unitario: 850 })
    expect(lineaEnPromocion(promo)).toBe(true)
    expect(marcaListaLinea(promo)).toBe('Lista: Revendedores −20 % (rige la promoción)')
    expect(marcaTotalLinea({ ...promo, total_descuento_pct: 8 }, 8)).toBeNull()
    expect(rotuloEscalaLinea(promo)).toBe('promoción')
    // Rigió la escala: su rótulo, sin marca de tramo.
    const escala = linea({ escala_concepto: 'Pack', escala_descuento_pct: 10 })
    expect(rotuloEscalaLinea(escala)).toBe('Pack −10 %')
    expect(marcaTotalLinea(escala, 8)).toBeNull()
  })
})
