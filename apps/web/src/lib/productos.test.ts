import { describe, expect, it, vi } from 'vitest'
import {
  DISPONIBILIDADES,
  FORMULARIO_PRODUCTO_VACIO,
  aFormulario,
  aParametrosActualizar,
  aParametrosCrear,
  hayCambios,
  infoDisponibilidad,
  esCodigoBarrasRepetido,
  mensajeDeError,
  MENSAJE_MARGEN_MINIMO,
  parsearDescuentoMaximo,
  parsearMargenMinimo,
  parsearImporte,
  separarCompatibles,
  validarProducto,
  esConflicto,
  MENSAJE_CONFLICTO,
} from './productos'

const valido = { ...FORMULARIO_PRODUCTO_VACIO, nombre: 'Joystick Pro', precio_lista: '49,90' }

describe('validarProducto con costo ya cargado', () => {
  const base = { ...FORMULARIO_PRODUCTO_VACIO, nombre: 'Joystick', precio_lista: '100' }
  it('rechaza vaciar el costo: la base lo leería como «sin cambio»', () => {
    expect(validarProducto({ ...base, costo: '' }, { conCosto: true, costoInicial: '45.5' }).costo).toMatch(/ingresá 0/)
  })
  it('acepta 0, un costo nuevo y un producto que nunca tuvo costo', () => {
    expect(validarProducto({ ...base, costo: '0' }, { conCosto: true, costoInicial: '45.5' }).costo).toBeUndefined()
    expect(validarProducto({ ...base, costo: '' }, { conCosto: true, costoInicial: '' }).costo).toBeUndefined()
    expect(validarProducto({ ...base, costo: '' }, { conCosto: false, costoInicial: '45.5' }).costo).toBeUndefined()
  })
})

describe('validarProducto', () => {
  it('exige nombre y precio de lista', () => {
    const errores = validarProducto(FORMULARIO_PRODUCTO_VACIO, { conCosto: false })
    expect(Object.keys(errores).sort()).toEqual(['nombre', 'precio_lista'])
  })

  it('un nombre solo con espacios es inválido', () => {
    expect(validarProducto({ ...valido, nombre: '   ' }, { conCosto: false }).nombre).toBeDefined()
  })

  it.each(['0', '-5', 'abc', '10,123', '1.000,50', '1234567890123'])('rechaza el precio %s', (precio) => {
    expect(validarProducto({ ...valido, precio_lista: precio }, { conCosto: false }).precio_lista).toBeDefined()
  })

  it('acepta hasta 12 enteros y rechaza 13 (numeric(14,2))', () => {
    expect(parsearImporte('999999999999,99')).toBe(999999999999.99)
    expect(parsearImporte('1000000000000')).toBeNull()
  })

  it('acepta coma o punto decimal', () => {
    expect(parsearImporte('49,90')).toBe(49.9)
    expect(parsearImporte('49.9')).toBe(49.9)
  })

  it('valida el costo solo si el usuario puede cargarlo', () => {
    const conCostoMalo = { ...valido, costo: 'xx' }
    expect(validarProducto(conCostoMalo, { conCosto: true }).costo).toBeDefined()
    expect(validarProducto(conCostoMalo, { conCosto: false }).costo).toBeUndefined()
  })
})

describe('aParametrosCrear', () => {
  it('arma los parámetros de la RPC sin stock', () => {
    const parametros = aParametrosCrear(
      { ...valido, nombre: '  Joystick Pro ', compatible_con: 'PS5, Xbox, PS5, ', costo: '1500,50' },
      { conCosto: true },
    )
    expect(parametros).toEqual({
      p_nombre: 'Joystick Pro',
      p_descripcion: null,
      p_sku: null,
      p_compatible_con: ['PS5', 'Xbox'],
      p_moneda: 'USD',
      p_precio_lista: 49.9,
      p_costo: 1500.5,
      p_proveedor_id: null,
      p_codigo_proveedor: null,
      p_codigo_barras: null,
      p_disponibilidad_manual: null,
      p_descuento_maximo: null,
      p_margen_minimo: null,
      p_confirmo_bajo_minimo: false,
    })
    expect(Object.keys(parametros).some((clave) => clave.includes('stock'))).toBe(false)
  })

  it('sin permiso de costo, el costo nunca viaja', () => {
    expect(aParametrosCrear({ ...valido, costo: '99' }, { conCosto: false }).p_costo).toBeNull()
  })
})

describe('separarCompatibles / hayCambios', () => {
  it('recorta y elimina vacíos y repetidos', () => {
    expect(separarCompatibles(' a, ,b,a ')).toEqual(['a', 'b'])
  })

  it('detecta datos cargados sin guardar', () => {
    expect(hayCambios(FORMULARIO_PRODUCTO_VACIO, FORMULARIO_PRODUCTO_VACIO)).toBe(false)
    expect(hayCambios({ ...FORMULARIO_PRODUCTO_VACIO, nombre: 'x' }, FORMULARIO_PRODUCTO_VACIO)).toBe(true)
  })
})

describe('mensajeDeError', () => {
  it('mapea permisos y datos inválidos a castellano y no filtra el texto crudo', () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    expect(mensajeDeError({ code: '42501', message: 'policy x' }, 'Base')).toMatch(/permiso/)
    expect(mensajeDeError({ code: '22023', message: 'col y' }, 'Base')).toMatch(/no es válido/)
    expect(mensajeDeError({ code: '22003', message: 'numeric field overflow' }, 'Base')).toMatch(/demasiado grande/)
    expect(mensajeDeError({ code: '23505', message: 'duplicate key productos_org_sku_uidx' }, 'Base')).toBe('Ese SKU ya existe')
    expect(mensajeDeError({ code: '23505', message: 'duplicate key otra_uidx' }, 'Base')).toBe('Base')
    expect(mensajeDeError({ code: '99999', message: 'raw' }, 'Base')).toBe('Base')
  })

  it('distingue los dos PT409 y el rechazo de costo y proveedor a la vez por `details`, sin filtrar el texto crudo', () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    expect(mensajeDeError({ code: 'PT409', message: 'crudo', details: 'rentabilidad' }, 'Base'))
      .toBe('Ese proveedor tiene otro costo: cambiar el proveedor principal modifica el costo del producto y necesitás edición en Rentabilidad.')
    expect(mensajeDeError({ code: 'PT409', message: 'crudo', details: 'proveedor_inactivo' }, 'Base')).toBe('Base')
    expect(mensajeDeError({ code: '22023', message: 'crudo', details: 'costo_y_proveedor' }, 'Base'))
      .toBe('No se puede cambiar el proveedor principal y el costo a la vez si el proveedor ya tiene otro costo: guardá primero el proveedor y después el costo.')
    expect(mensajeDeError({ code: '22023', message: 'crudo', details: 'otra' }, 'Base')).toMatch(/no es válido/)
  })
})

describe('costo vaciado en la edición', () => {
  it('con permiso de costo, un costo vacío viaja como borrado explícito', () => {
    const p = aParametrosActualizar({ ...valido, costo: '  ' }, { conCosto: true, id: 'p', actualizadoEn: 't' })
    expect(p.p_costo).toBeNull()
    expect(p.p_borrar_costo).toBe(true)
  })

  it('con un costo cargado o sin permiso de costo nunca borra', () => {
    expect(aParametrosActualizar({ ...valido, costo: '10' }, { conCosto: true, id: 'p', actualizadoEn: 't' }).p_borrar_costo).toBe(false)
    expect(aParametrosActualizar({ ...valido, costo: '' }, { conCosto: false, id: 'p', actualizadoEn: 't' }).p_borrar_costo).toBe(false)
  })
})

describe('proveedor del producto (F-PRV-03)', () => {
  it('la edición pide cambiar el proveedor explícitamente', () => {
    const p = aParametrosActualizar(valido, { conCosto: false, id: 'p1', actualizadoEn: 't' })
    expect(p.p_cambiar_proveedor).toBe(true)
  })

  it('«código sin proveedor» no se muestra como proveedor no disponible', () => {
    expect(mensajeDeError({ code: '22023', message: 'El código del proveedor requiere elegir un proveedor' }, 'x'))
      .toMatch(/no es válido/)
  })

  it('sin proveedor viaja nulo y descarta el código', () => {
    const p = aParametrosCrear({ ...valido, codigo_proveedor: 'X-1' }, { conCosto: false })
    expect(p.p_proveedor_id).toBeNull()
    expect(p.p_codigo_proveedor).toBeNull()
  })

  it('con proveedor viaja el id y el código recortado', () => {
    const p = aParametrosCrear({ ...valido, proveedor_id: 'prv-1', codigo_proveedor: '  X-1 ' }, { conCosto: false })
    expect(p.p_proveedor_id).toBe('prv-1')
    expect(p.p_codigo_proveedor).toBe('X-1')
  })

  it('rechaza un código sin proveedor y uno de más de 80 caracteres', () => {
    expect(validarProducto({ ...valido, codigo_proveedor: 'X-1' }, { conCosto: false }).codigo_proveedor)
      .toBe('Elegí un proveedor para cargar su código.')
    expect(validarProducto({ ...valido, proveedor_id: 'prv-1', codigo_proveedor: 'x'.repeat(81) }, { conCosto: false }).codigo_proveedor)
      .toBe('Máximo 80 caracteres.')
    expect(validarProducto({ ...valido, proveedor_id: 'prv-1', codigo_proveedor: 'x'.repeat(80) }, { conCosto: false }))
      .toEqual({})
  })

  it('aFormulario carga el proveedor y el código del producto', () => {
    const f = aFormulario({
      id: 'p', organizacion_id: 'o', nombre: 'N', descripcion: null, sku: null, compatible_con: [], moneda: 'USD',
      precio_lista: 1, activo: true, updated_at: 't', proveedor_id: 'prv-1', codigo_proveedor: 'C', codigo_barras: '7790001000015', disponibilidad_manual: null,
    }, null)
    expect(f.proveedor_id).toBe('prv-1')
    expect(f.codigo_proveedor).toBe('C')
    expect(f.codigo_barras).toBe('7790001000015')
  })

  it('código de barras: vacío es válido y viaja nulo; con 13 dígitos viaja recortado', () => {
    expect(validarProducto({ ...valido, codigo_barras: '' }, { conCosto: false })).toEqual({})
    expect(aParametrosCrear({ ...valido, codigo_barras: ' ' }, { conCosto: false }).p_codigo_barras).toBeNull()
    expect(aParametrosCrear({ ...valido, codigo_barras: ' 7790001000015 ' }, { conCosto: false }).p_codigo_barras).toBe('7790001000015')
  })

  it('código de barras: rechaza lo que no sean 13 dígitos', () => {
    for (const malo of ['123', '77900010000150', '77900010000AB', '779-0001-00015']) {
      expect(validarProducto({ ...valido, codigo_barras: malo }, { conCosto: false }).codigo_barras).toBe('Ingresá 13 dígitos, sin espacios ni guiones.')
    }
  })

  it('actualizar reenvía siempre el código de barras (p_cambiar_codigo_barras)', () => {
    const p = aParametrosActualizar({ ...valido, codigo_barras: '7790001000015' }, { conCosto: false, id: 'p', actualizadoEn: 't' })
    expect(p).toMatchObject({ p_cambiar_codigo_barras: true, p_codigo_barras: '7790001000015' })
  })

  it('código de barras repetido: mensaje claro; otro 23505 no se confunde', () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined)
    const repetido = { code: '23505', message: 'duplicate key value violates unique constraint "productos_org_codigo_barras_uidx"' }
    expect(esCodigoBarrasRepetido(repetido)).toBe(true)
    expect(esCodigoBarrasRepetido({ code: '23505', message: 'productos_org_sku_uidx' })).toBe(false)
    expect(mensajeDeError(repetido, 'x')).toBe('Ese código de barras ya existe')
  })

  it('mapea el rechazo de proveedor a un mensaje claro sin filtrar el detalle', () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined)
    expect(mensajeDeError({ code: '22023', message: 'El proveedor no existe o está desactivado' }, 'x'))
      .toBe('Ese proveedor no está disponible. Elegí otro activo o dejá el campo vacío.')
  })
})

describe('disponibilidad del producto (F-CAT-17)', () => {
  it('cuatro estados: Stock y Sin stock se calculan; A pedido y Stock entrante se eligen', () => {
    expect(DISPONIBILIDADES.map((d) => [d.etiqueta, d.manual])).toEqual([
      ['Stock', false], ['Sin stock', false], ['A pedido', true], ['Stock entrante en breve', true],
    ])
  })
  it('la ayuda de «A pedido» no afirma que no descuenta stock (spec, Decisión 2)', () => {
    expect(infoDisponibilidad('a_pedido')?.ayuda).toBe('Se consigue bajo pedido.')
    expect(infoDisponibilidad('inexistente')).toBeNull()
  })
  it('la elección viaja en el alta y vacía viaja nula', () => {
    expect(aParametrosCrear({ ...valido, disponibilidad_manual: 'stock_entrante' }, { conCosto: false }).p_disponibilidad_manual).toBe('stock_entrante')
    expect(aParametrosCrear(valido, { conCosto: false }).p_disponibilidad_manual).toBeNull()
  })
  it('al actualizar siempre pide cambiarla (nulo = quitar la elección)', () => {
    const p = aParametrosActualizar(valido, { conCosto: false, id: 'p-1', actualizadoEn: 't' })
    expect(p).toMatchObject({ p_cambiar_disponibilidad: true, p_disponibilidad_manual: null })
  })
  it('aFormulario carga la elección guardada y tocarla cuenta como cambio', () => {
    const producto = { id: 'p', organizacion_id: 'o', nombre: 'J', descripcion: null, sku: null, compatible_con: [], moneda: 'USD' as const, precio_lista: 1, activo: true, updated_at: 't', proveedor_id: null, codigo_proveedor: null, codigo_barras: null, disponibilidad_manual: 'a_pedido' as const }
    const inicial = aFormulario(producto, null)
    expect(inicial.disponibilidad_manual).toBe('a_pedido')
    expect(hayCambios({ ...inicial, disponibilidad_manual: '' }, inicial)).toBe(true)
  })
})

describe('productos · códigos de «no existe» y conflicto de edición (código viejo y nuevo)', () => {
  it.each(['40001', 'PT412'])('reconoce %s como conflicto de edición', (code) => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    expect(esConflicto({ code })).toBe(true)
    expect(mensajeDeError({ code }, 'Base')).toBe(MENSAJE_CONFLICTO)
  })
  it.each(['P0002', 'PT404'])('traduce %s a «el producto ya no existe»', (code) => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    expect(mensajeDeError({ code }, 'Base')).toBe('El producto ya no existe o no pertenece a tu organización.')
  })
  it('no toma otros códigos por conflicto', () => {
    expect(esConflicto({ code: '23505' })).toBe(false)
    expect(esConflicto(null)).toBe(false)
  })
})

describe('descuento máximo del producto (F-PRE-30)', () => {
  const base = { ...FORMULARIO_PRODUCTO_VACIO, nombre: 'Joystick', precio_lista: '100' }
  const errorDe = (texto: string) => validarProducto({ ...base, descuento_maximo: texto }, { conCosto: false }).descuento_maximo

  it('acepta vacío, 0, 100, decimales con punto o coma', () => {
    for (const texto of ['', '0', '15', '100', '15,5', '15.25', ' 7 ']) expect(errorDe(texto)).toBeUndefined()
  })

  it('rechaza negativos, más de 100, texto y más de 2 decimales con el mensaje indicado', () => {
    for (const texto of ['-1', '101', '100,01', 'abc', '10.123', '1e2', '1,2,3']) expect(errorDe(texto)).toBe('Ingresá un porcentaje entre 0 y 100.')
  })

  it('distingue vacío (sin máximo) de 0 (no admite descuento) al mapear', () => {
    expect(parsearDescuentoMaximo('')).toBeNull()
    expect(parsearDescuentoMaximo('0')).toBe(0)
    expect(parsearDescuentoMaximo('15,5')).toBe(15.5)
    expect(parsearDescuentoMaximo('x')).toBeUndefined()
    expect(aParametrosCrear({ ...base, descuento_maximo: '' }, { conCosto: false }).p_descuento_maximo).toBeNull()
    expect(aParametrosCrear({ ...base, descuento_maximo: '0' }, { conCosto: false }).p_descuento_maximo).toBe(0)
    expect(aParametrosCrear({ ...base, descuento_maximo: '15' }, { conCosto: false }).p_descuento_maximo).toBe(15)
  })

  it('al editar siempre pide cambiar el máximo (vaciar lo quita)', () => {
    const p = aParametrosActualizar({ ...base, descuento_maximo: '' }, { conCosto: false, id: 'p', actualizadoEn: 't' })
    expect(p).toMatchObject({ p_cambiar_descuento_maximo: true, p_descuento_maximo: null })
  })

  it('al abrir la ficha muestra 15, 0 y vacío sin confundirlos', () => {
    const producto = { id: 'p', organizacion_id: 'o', nombre: 'J', descripcion: null, sku: null, compatible_con: [], moneda: 'USD' as const, precio_lista: 1, activo: true, updated_at: 't', proveedor_id: null, codigo_proveedor: null, codigo_barras: null, disponibilidad_manual: null }
    expect(aFormulario({ ...producto, descuento_maximo: '15.00' }, null).descuento_maximo).toBe('15')
    expect(aFormulario({ ...producto, descuento_maximo: 0 }, null).descuento_maximo).toBe('0')
    expect(aFormulario({ ...producto, descuento_maximo: null }, null).descuento_maximo).toBe('')
  })

  it('un 22023 del servidor sobre el máximo muestra el mensaje del campo', () => {
    expect(mensajeDeError({ code: '22023', message: 'El descuento máximo debe estar entre 0 y 100, con hasta 2 decimales' }, 'x')).toBe('Ingresá un porcentaje entre 0 y 100.')
  })
})

describe('margen mínimo del producto (F-PRE-31)', () => {
  const base = { ...FORMULARIO_PRODUCTO_VACIO, nombre: 'Joystick', precio_lista: '100' }
  const errorDe = (texto: string) => validarProducto({ ...base, margen_minimo: texto }, { conCosto: false }).margen_minimo

  it('acepta vacío, 0, decimales con punto o coma y valores mayores a 100', () => {
    for (const texto of ['', '0', '30', '30,5', '30.25', ' 7 ', '150', '9999,99']) expect(errorDe(texto)).toBeUndefined()
  })

  it('rechaza negativos, texto, más de 2 decimales y más de 4 enteros con el mensaje indicado', () => {
    for (const texto of ['-1', 'abc', '10.123', '1e2', '1,2,3', '10000']) expect(errorDe(texto)).toBe('Ingresá un porcentaje de 0 o más.')
    expect(MENSAJE_MARGEN_MINIMO).toBe('Ingresá un porcentaje de 0 o más.')
  })

  it('distingue vacío (rige el de la empresa) de 0 (no vender bajo el costo) al mapear', () => {
    expect(parsearMargenMinimo('')).toBeNull()
    expect(parsearMargenMinimo('0')).toBe(0)
    expect(parsearMargenMinimo('30,5')).toBe(30.5)
    expect(parsearMargenMinimo('x')).toBeUndefined()
    expect(aParametrosCrear({ ...base, margen_minimo: '' }, { conCosto: false }).p_margen_minimo).toBeNull()
    expect(aParametrosCrear({ ...base, margen_minimo: '0' }, { conCosto: false }).p_margen_minimo).toBe(0)
    expect(aParametrosCrear({ ...base, margen_minimo: '30,5' }, { conCosto: false }).p_margen_minimo).toBe(30.5)
  })

  it('al editar siempre pide cambiar el mínimo (vaciar vuelve a regir el de la empresa)', () => {
    const p = aParametrosActualizar({ ...base, margen_minimo: '' }, { conCosto: false, id: 'p', actualizadoEn: 't' })
    expect(p).toMatchObject({ p_cambiar_margen_minimo: true, p_margen_minimo: null, p_confirmo_bajo_minimo: false })
  })

  it('la confirmación del aviso viaja solo cuando la persona eligió «Guardar igual»', () => {
    expect(aParametrosCrear(base, { conCosto: false }).p_confirmo_bajo_minimo).toBe(false)
    expect(aParametrosCrear(base, { conCosto: false, confirmoBajoMinimo: true }).p_confirmo_bajo_minimo).toBe(true)
    expect(aParametrosActualizar(base, { conCosto: false, id: 'p', actualizadoEn: 't', confirmoBajoMinimo: true }).p_confirmo_bajo_minimo).toBe(true)
  })

  it('al abrir la ficha muestra 30, 0 y vacío sin confundirlos', () => {
    const producto = { id: 'p', organizacion_id: 'o', nombre: 'J', descripcion: null, sku: null, compatible_con: [], moneda: 'USD' as const, precio_lista: 1, activo: true, updated_at: 't', proveedor_id: null, codigo_proveedor: null, codigo_barras: null, disponibilidad_manual: null }
    expect(aFormulario({ ...producto, margen_minimo: '30.00' }, null).margen_minimo).toBe('30')
    expect(aFormulario({ ...producto, margen_minimo: 0 }, null).margen_minimo).toBe('0')
    expect(aFormulario({ ...producto, margen_minimo: null }, null).margen_minimo).toBe('')
  })

  it('un 22023 del servidor sobre el mínimo muestra el mensaje del campo', () => {
    expect(mensajeDeError({ code: '22023', message: 'El margen mínimo debe ser 0 o más, con hasta 2 decimales' }, 'x')).toBe('Ingresá un porcentaje de 0 o más.')
  })

  it('cambiar solo el mínimo cuenta como cambio sin guardar', () => {
    expect(hayCambios({ ...base, margen_minimo: '30' }, base)).toBe(true)
  })
})
