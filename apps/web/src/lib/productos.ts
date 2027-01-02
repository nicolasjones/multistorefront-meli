import type { SupabaseClient } from '@supabase/supabase-js'
// Alta de producto (F-CAT-02, FR-001/FR-004). El esquema y los límites viven en
// las migraciones 20261017120100_catalogo_productos_y_costos.sql y
// 20261017120200_catalogo_crear_producto.sql; acá se espejan solo para validar
// en el formulario antes de viajar (la autoridad es la base).

import { esCodigoDeConflicto } from './mensajeErrorBase'

export type Moneda = 'USD' | 'ARS'

export const MONEDAS: ReadonlyArray<{ valor: Moneda; etiqueta: string }> = [
  { valor: 'USD', etiqueta: 'USD · dólares' },
  { valor: 'ARS', etiqueta: 'ARS · pesos' },
]

// F-CAT-17: disponibilidad del producto. «stock» y «sin_stock» se derivan de las existencias en la
// base (private.disponibilidad_producto); «a_pedido» y «stock_entrante» son elección manual.
export type Disponibilidad = 'stock' | 'sin_stock' | 'a_pedido' | 'stock_entrante'
export type DisponibilidadManual = 'a_pedido' | 'stock_entrante'

export const DISPONIBILIDADES: ReadonlyArray<{
  valor: Disponibilidad
  etiqueta: string
  ayuda: string
  variante: 'exito' | 'error' | 'info' | 'primario'
  manual: boolean
}> = [
  { valor: 'stock', etiqueta: 'Stock', ayuda: 'Se vende mientras haya unidades en Local o Depósito.', variante: 'exito', manual: false },
  { valor: 'sin_stock', etiqueta: 'Sin stock', ayuda: 'Sin unidades; las tiendas lo muestran agotado.', variante: 'error', manual: false },
  // La ayuda no afirma que «A pedido» no descuenta stock: esa regla es de Stock/Ventas (spec, Decisión 2).
  { valor: 'a_pedido', etiqueta: 'A pedido', ayuda: 'Se consigue bajo pedido.', variante: 'info', manual: true },
  { valor: 'stock_entrante', etiqueta: 'Stock entrante en breve', ayuda: 'Llega pronto; se puede avisar al cliente.', variante: 'primario', manual: true },
]

export function infoDisponibilidad(valor: string | null | undefined) {
  return DISPONIBILIDADES.find((d) => d.valor === valor) ?? null
}

export type FormularioProducto = {
  nombre: string
  descripcion: string
  sku: string
  // Valores libres separados por coma (las sugerencias son F-CAT-09, fuera de alcance).
  compatible_con: string
  moneda: Moneda
  precio_lista: string
  costo: string
  // F-PRV-03: proveedor (id; '' = sin proveedor) y código con el que el proveedor lo conoce.
  proveedor_id: string
  codigo_proveedor: string
  // MSF-529: EAN-13 opcional (13 dígitos, único por organización).
  codigo_barras: string
  // MSF-1106: código con el que el producto se conoce en la web (opcional, hasta 60 caracteres). Se guarda con `guardar_codigo_web`.
  codigo_web: string
  // F-CAT-17: '' = sin elección manual (se deriva de las existencias).
  disponibilidad_manual: '' | DisponibilidadManual
  // MSF-1088: «Descuento máximo» en % (texto; '' = sin máximo, '0' = no admite descuento).
  descuento_maximo: string
  // MSF-1089: «Margen mínimo» del producto en % sobre el costo (texto; '' = rige el de la empresa, '0' = no vender bajo el costo).
  margen_minimo: string
}

export type CampoProducto = keyof FormularioProducto
export type ErroresProducto = Partial<Record<CampoProducto, string>>

export const FORMULARIO_PRODUCTO_VACIO: FormularioProducto = {
  nombre: '', descripcion: '', sku: '', compatible_con: '', moneda: 'USD', precio_lista: '', costo: '',
  proveedor_id: '', codigo_proveedor: '', codigo_barras: '', codigo_web: '', disponibilidad_manual: '', descuento_maximo: '', margen_minimo: '',
}

export const LARGO_MAXIMO: Readonly<Partial<Record<CampoProducto, number>>> = {
  nombre: 200, descripcion: 4000, sku: 80, codigo_proveedor: 80, codigo_web: 60,
}

export const AVISO_FALTAN_DATOS = 'Faltan datos obligatorios'
export const MENSAJE_SKU_REPETIDO = 'Ese SKU ya existe'
export const MENSAJE_CODIGO_BARRAS_REPETIDO = 'Ese código de barras ya existe'
export const AYUDA_SKU = 'Se genera solo si lo dejás vacío'

export const MENSAJE_DESCUENTO_MAXIMO = 'Ingresá un porcentaje entre 0 y 100.'
// Acepta «15», «15,5» o «15.25»: de 0 a 100 con hasta 2 decimales.
const PORCENTAJE_VALIDO = /^\d{1,3}([.,]\d{1,2})?$/

// Vacío = sin máximo (nulo); «0» es 0 (no admite descuento). `undefined` = texto inválido.
export function parsearDescuentoMaximo(texto: string): number | null | undefined {
  const limpio = texto.trim()
  if (limpio === '') return null
  if (!PORCENTAJE_VALIDO.test(limpio)) return undefined
  const valor = Number(limpio.replace(',', '.'))
  return valor >= 0 && valor <= 100 ? valor : undefined
}

export const MENSAJE_MARGEN_MINIMO = 'Ingresá un porcentaje de 0 o más.'
// Acepta «30», «30,5» o «30.25»: 0 o más, hasta 4 enteros y 2 decimales (la columna es numeric(6,2)).
const MARGEN_MINIMO_VALIDO = /^\d{1,4}([.,]\d{1,2})?$/

// Vacío = rige el mínimo de la empresa (nulo); «0» es un mínimo real (no vender bajo el costo). `undefined` = texto inválido.
export function parsearMargenMinimo(texto: string): number | null | undefined {
  const limpio = texto.trim()
  if (limpio === '') return null
  if (!MARGEN_MINIMO_VALIDO.test(limpio)) return undefined
  return Number(limpio.replace(',', '.'))
}

const CODIGO_BARRAS_VALIDO = /^\d{13}$/
const MAX_COMPATIBLES = 50
const MAX_LARGO_COMPATIBLE = 100

// Acepta «1234,50» o «1234.50»; rechaza miles, letras, más de 2 decimales y más de
// 12 enteros (la columna es numeric(14,2): más desborda en la base o pierde precisión).
const IMPORTE_VALIDO = /^\d{1,12}([.,]\d{1,2})?$/

export function parsearImporte(texto: string): number | null {
  const limpio = texto.trim()
  return IMPORTE_VALIDO.test(limpio) ? Number(limpio.replace(',', '.')) : null
}

export function separarCompatibles(texto: string): string[] {
  const vistos = new Set<string>()
  for (const valor of texto.split(',')) {
    const limpio = valor.trim()
    if (limpio !== '') {
      vistos.add(limpio)
    }
  }
  return [...vistos]
}

// Con `costoInicial` (la ficha de un producto que ya tiene costo) un costo vaciado se rechaza: la RPC `actualizar_producto`
// lee un costo vacío como «sin cambio», así que el costo viejo seguiría en la base aunque la pantalla dijera «Producto guardado».
export const MENSAJE_COSTO_VACIADO = 'El costo no se puede borrar: ingresá 0 si el producto no tiene costo.'

export function validarProducto(formulario: FormularioProducto, { conCosto, costoInicial = '' }: { conCosto: boolean; costoInicial?: string }): ErroresProducto {
  const errores: ErroresProducto = {}
  if (formulario.nombre.trim() === '') {
    errores.nombre = 'Ingresá el nombre del producto.'
  }
  const precio = parsearImporte(formulario.precio_lista)
  if (formulario.precio_lista.trim() === '') {
    errores.precio_lista = 'Ingresá el precio de lista.'
  } else if (precio === null || precio <= 0) {
    errores.precio_lista = 'Ingresá un precio mayor a cero, con hasta 12 enteros y 2 decimales.'
  }
  if (conCosto && formulario.costo.trim() !== '' && parsearImporte(formulario.costo) === null) {
    errores.costo = 'Ingresá un costo de cero o más, con hasta 12 enteros y 2 decimales.'
  } else if (conCosto && formulario.costo.trim() === '' && costoInicial.trim() !== '') {
    errores.costo = MENSAJE_COSTO_VACIADO
  }
  for (const campo of ['nombre', 'descripcion', 'sku', 'codigo_proveedor'] as const) {
    const maximo = LARGO_MAXIMO[campo] ?? 0
    if (!errores[campo] && formulario[campo].trim().length > maximo) {
      errores[campo] = `Máximo ${maximo} caracteres.`
    }
  }
  if (!errores.codigo_proveedor && formulario.proveedor_id === '' && formulario.codigo_proveedor.trim() !== '') {
    errores.codigo_proveedor = 'Elegí un proveedor para cargar su código.'
  }
  if (formulario.codigo_barras.trim() !== '' && !CODIGO_BARRAS_VALIDO.test(formulario.codigo_barras.trim())) {
    errores.codigo_barras = 'Ingresá 13 dígitos, sin espacios ni guiones.'
  }
  if (parsearDescuentoMaximo(formulario.descuento_maximo) === undefined) {
    errores.descuento_maximo = MENSAJE_DESCUENTO_MAXIMO
  }
  if (parsearMargenMinimo(formulario.margen_minimo) === undefined) {
    errores.margen_minimo = MENSAJE_MARGEN_MINIMO
  }
  const compatibles = separarCompatibles(formulario.compatible_con)
  if (compatibles.length > MAX_COMPATIBLES || compatibles.some((valor) => valor.length > MAX_LARGO_COMPATIBLE)) {
    errores.compatible_con = `Hasta ${MAX_COMPATIBLES} valores de ${MAX_LARGO_COMPATIBLE} caracteres.`
  }
  return errores
}

// Parámetros de public.crear_producto. Sin stock (FR-002); el costo solo viaja
// si el usuario puede cargarlo (la base lo rechaza igual si no).
export type ParametrosCrearProducto = {
  p_nombre: string
  p_descripcion: string | null
  p_sku: string | null
  p_compatible_con: string[]
  p_moneda: Moneda
  p_precio_lista: number
  p_costo: number | null
  // F-PRV-03: opcionales; sin proveedor no hay código (la base lo exige igual).
  p_proveedor_id: string | null
  p_codigo_proveedor: string | null
  // MSF-529: vacío viaja nulo.
  p_codigo_barras: string | null
  // F-CAT-17: nulo = sin elección manual.
  p_disponibilidad_manual: DisponibilidadManual | null
  // MSF-1088: nulo = sin máximo; 0 = no admite descuento.
  p_descuento_maximo: number | null
  // MSF-1089: nulo = rige el mínimo de la empresa; 0 = no vender bajo el costo.
  p_margen_minimo: number | null
  // MSF-1089: la persona vio el aviso «Queda bajo el margen mínimo» y eligió «Guardar igual». Es solo un dato del
  // evento de Actividad: el servidor nunca rechaza ni decide por este valor.
  p_confirmo_bajo_minimo: boolean
  // MSF-1074: parámetros del precio calculado (modo, descuento, gastos y margen); solo viaja con `rentabilidad` en edición.
  p_calculo?: Record<string, unknown>
}

export function aParametrosCrear(
  formulario: FormularioProducto,
  { conCosto, confirmoBajoMinimo = false, calculo = null }: { conCosto: boolean; confirmoBajoMinimo?: boolean; calculo?: Record<string, unknown> | null },
): ParametrosCrearProducto {
  const costo = conCosto ? parsearImporte(formulario.costo) : null
  return {
    p_nombre: formulario.nombre.trim(),
    p_descripcion: formulario.descripcion.trim() === '' ? null : formulario.descripcion.trim(),
    p_sku: formulario.sku.trim() === '' ? null : formulario.sku.trim(),
    p_compatible_con: separarCompatibles(formulario.compatible_con),
    p_moneda: formulario.moneda,
    p_precio_lista: parsearImporte(formulario.precio_lista) ?? 0,
    p_costo: costo,
    p_proveedor_id: formulario.proveedor_id === '' ? null : formulario.proveedor_id,
    p_codigo_proveedor: formulario.proveedor_id === '' || formulario.codigo_proveedor.trim() === '' ? null : formulario.codigo_proveedor.trim(),
    p_codigo_barras: formulario.codigo_barras.trim() === '' ? null : formulario.codigo_barras.trim(),
    p_disponibilidad_manual: formulario.disponibilidad_manual === '' ? null : formulario.disponibilidad_manual,
    p_descuento_maximo: parsearDescuentoMaximo(formulario.descuento_maximo) ?? null,
    p_margen_minimo: parsearMargenMinimo(formulario.margen_minimo) ?? null,
    p_confirmo_bajo_minimo: confirmoBajoMinimo,
    ...(calculo ? { p_calculo: calculo } : {}),
  }
}

// Fila de dominio.productos tal como la lee la ficha (F-CAT-04).
export type Producto = {
  id: string
  organizacion_id: string
  nombre: string
  descripcion: string | null
  sku: string | null
  compatible_con: string[]
  moneda: Moneda
  precio_lista: number | string
  activo: boolean
  updated_at: string
  proveedor_id: string | null
  codigo_proveedor: string | null
  codigo_barras: string | null
  codigo_web?: string | null
  disponibilidad_manual: DisponibilidadManual | null
  descuento_maximo?: number | string | null
  margen_minimo?: number | string | null
}

export function aFormulario(producto: Producto, costo: number | string | null): FormularioProducto {
  return {
    nombre: producto.nombre,
    descripcion: producto.descripcion ?? '',
    sku: producto.sku ?? '',
    compatible_con: producto.compatible_con.join(', '),
    moneda: producto.moneda,
    precio_lista: String(producto.precio_lista),
    costo: costo === null ? '' : String(costo),
    proveedor_id: producto.proveedor_id ?? '',
    codigo_proveedor: producto.codigo_proveedor ?? '',
    codigo_barras: producto.codigo_barras ?? '',
    codigo_web: producto.codigo_web ?? '',
    disponibilidad_manual: producto.disponibilidad_manual ?? '',
    descuento_maximo: producto.descuento_maximo == null ? '' : String(Number(producto.descuento_maximo)),
    margen_minimo: producto.margen_minimo == null ? '' : String(Number(producto.margen_minimo)),
  }
}

// Parámetros de public.actualizar_producto (M4): `p_actualizado_en` es el updated_at
// leído al abrir la ficha (bloqueo optimista). Un costo vacío de quien puede editarlo viaja con `p_borrar_costo` = true
// y la base lo BORRA (nulo solo = «no se envió», sin cambio); sin permiso de costo nunca se borra.
export type ParametrosActualizarProducto = ParametrosCrearProducto & {
  p_id: string
  p_actualizado_en: string
  // La RPC conserva el proveedor salvo que se pida cambiarlo; el formulario siempre lo reenvía.
  p_cambiar_proveedor: true
  // Igual que el proveedor: el formulario siempre reenvía el código de barras (nulo = sin código).
  p_cambiar_codigo_barras: true
  // F-CAT-17: igual; el formulario reenvía la elección (nulo = quitarla).
  p_cambiar_disponibilidad: true
  // MSF-1088: igual; el formulario reenvía el máximo (nulo = quitarlo).
  p_cambiar_descuento_maximo: true
  // MSF-1089: igual; el formulario reenvía el mínimo (nulo = que rija el de la empresa).
  p_cambiar_margen_minimo: true
  // MSF-723: vaciar el costo lo borra; con false (o sin el permiso) el costo no se toca.
  p_borrar_costo: boolean
}

export function aParametrosActualizar(
  formulario: FormularioProducto,
  { conCosto, id, actualizadoEn, confirmoBajoMinimo = false, calculo = null }: { conCosto: boolean; id: string; actualizadoEn: string; confirmoBajoMinimo?: boolean; calculo?: Record<string, unknown> | null },
): ParametrosActualizarProducto {
  return { p_id: id, p_actualizado_en: actualizadoEn, p_cambiar_proveedor: true, p_cambiar_codigo_barras: true, p_cambiar_disponibilidad: true, p_cambiar_descuento_maximo: true, p_cambiar_margen_minimo: true, p_borrar_costo: conCosto && formulario.costo.trim() === '', ...aParametrosCrear(formulario, { conCosto, confirmoBajoMinimo, calculo }) }
}

// ¿Hay algo cargado que se perdería al salir? (diálogo «Descartar cambios»).
export function hayCambios(actual: FormularioProducto, inicial: FormularioProducto): boolean {
  return (Object.keys(actual) as CampoProducto[]).some((campo) => actual[campo].trim() !== inicial[campo].trim())
}

// ¿El 23505 es del índice único de SKU? Otra restricción única no debe verse como «SKU repetido».
export function esSkuRepetido(error: unknown): boolean {
  const e = error as { code?: string; message?: string } | null
  return e?.code === '23505' && (e.message ?? '').includes('productos_org_sku_uidx')
}

// ¿El 23505 es del índice único de código de barras?
export function esCodigoBarrasRepetido(error: unknown): boolean {
  const e = error as { code?: string; message?: string } | null
  return e?.code === '23505' && (e.message ?? '').includes('productos_org_codigo_barras_uidx')
}

export const MENSAJE_CONFLICTO =
  'Otra persona modificó este producto mientras lo editabas. Recargá para ver sus cambios; no se guardó nada tuyo.'

export function esConflicto(error: unknown): boolean {
  return esCodigoDeConflicto((error as { code?: string } | null)?.code)
}

// El mensaje crudo de Postgres/PostgREST puede nombrar políticas, restricciones o
// columnas: al usuario va solo el texto en castellano y el detalle queda en consola.
// El costo efectivo sale del proveedor principal (migración 20270512000100): la base distingue estos dos rechazos por `details`.
export const MENSAJE_COSTO_POR_RENTABILIDAD =
  'Ese proveedor tiene otro costo: cambiar el proveedor principal modifica el costo del producto y necesitás edición en Rentabilidad.'
export const MENSAJE_COSTO_Y_PROVEEDOR =
  'No se puede cambiar el proveedor principal y el costo a la vez si el proveedor ya tiene otro costo: guardá primero el proveedor y después el costo.'

export const esRechazoPorRentabilidad = (error: unknown): boolean => {
  const e = error as { code?: string; details?: string } | null
  return e?.code === 'PT409' && e.details === 'rentabilidad'
}

export function mensajeDeError(error: unknown, porDefecto: string): string {
  console.error(porDefecto, error)
  const code = (error as { code?: string } | null)?.code
  if (esCodigoDeConflicto(code)) return MENSAJE_CONFLICTO
  if (code === 'P0002' || code === 'PT404') return 'El producto ya no existe o no pertenece a tu organización.'
  if (code === '42501') return 'No tenés permiso para esta acción. Puede que tu rol haya cambiado: recargá la página.'
  // F-CAT-03: el índice único de SKU (alta o edición, también ante carreras).
  if (esSkuRepetido(error)) return MENSAJE_SKU_REPETIDO
  if (esCodigoBarrasRepetido(error)) return MENSAJE_CODIGO_BARRAS_REPETIDO
  if (esRechazoPorRentabilidad(error)) return MENSAJE_COSTO_POR_RENTABILIDAD
  if (code === '22023' && (error as { details?: string }).details === 'costo_y_proveedor') return MENSAJE_COSTO_Y_PROVEEDOR
  if (code === '22023' && /^El proveedor no existe/.test((error as { message?: string }).message ?? '')) {
    return 'Ese proveedor no está disponible. Elegí otro activo o dejá el campo vacío.'
  }
  if (code === '22023' && /^El código de barras/.test((error as { message?: string }).message ?? '')) {
    return 'El código de barras debe tener 13 dígitos.'
  }
  if (code === '22023' && /^El descuento máximo/.test((error as { message?: string }).message ?? '')) return MENSAJE_DESCUENTO_MAXIMO
  if (code === '22023' && /^El margen mínimo/.test((error as { message?: string }).message ?? '')) return MENSAJE_MARGEN_MINIMO
  if (code === '22023') return 'Algún dato no es válido. Revisá el formulario e intentá de nuevo.'
  if (code === '22003') return 'Un importe es demasiado grande. Revisá el precio y el costo.'
  return porDefecto
}

// MSF-1106: guarda el código web con su RPC propia (crear/actualizar_producto no lo reciben). Vacío = sin código.
export async function guardarCodigoWeb(
  cliente: Pick<SupabaseClient, 'rpc'>,
  productoId: string,
  codigoWeb: string,
  // Valor que la persona estaba viendo ('' = sin código): la base responde PT412 si cambió.
  esperado?: string,
): Promise<void> {
  const parametros = { p_producto_id: productoId, p_codigo_web: codigoWeb.trim() === '' ? null : codigoWeb.trim() }
  let { error } = await cliente.rpc('guardar_codigo_web', esperado === undefined ? parametros : { ...parametros, p_esperado: esperado })
  // El panel puede publicarse antes que la migración: la función todavía no acepta `p_esperado`.
  if (error?.code === 'PGRST202' && esperado !== undefined) ({ error } = await cliente.rpc('guardar_codigo_web', parametros))
  if (error) throw error
}
