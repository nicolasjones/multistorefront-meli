// Órdenes de compra a proveedor (F-PRV-09, MSF-454; orden rápida F-PRV-10, MSF-1102). Los límites y las
// reglas viven en las migraciones 20270334000000, 20270334000001 y 20270713000000; acá se espejan solo
// para validar antes de viajar (la autoridad es la base).
import { fechaDeHoy } from './stock'

export const MAXIMO_ITEMS = 200
// Tope de filas que devuelve `productos_en_reposicion_de_proveedor`: si llega completo puede haber más.
export const TOPE_SUGERIDOS = 200
export const MAXIMO_CANTIDAD = 1_000_000
export const LARGO_MAXIMO_OBSERVACIONES = 1000
export const LARGO_MINIMO_MOTIVO_ANULACION = 3
export const LARGO_MAXIMO_MOTIVO_ANULACION = 500
export type EstadoOrdenCompra = 'emitida' | 'recibida' | 'anulada'

export const ESTADOS_ORDEN: ReadonlyArray<{ valor: EstadoOrdenCompra; etiqueta: string; variante: 'info' | 'exito' | 'error' }> = [
  { valor: 'emitida', etiqueta: 'Emitida', variante: 'info' },
  { valor: 'recibida', etiqueta: 'Recibida', variante: 'exito' },
  { valor: 'anulada', etiqueta: 'Anulada', variante: 'error' },
]

export type LineaOrden = {
  producto_id: string
  cantidad: string
  // Datos para mostrar la línea (no viajan a la base).
  nombre?: string
  sku?: string | null
  disponible?: number | null
}

export type FormularioOrden = {
  empresa_id: string
  // Vacío = «Sin definir»: el proveedor es opcional.
  proveedor_id: string
  fecha: string
  // Vacío = sin «Pedido por» (p. ej. la lista de personas todavía no cargó).
  pedido_por: string
  observaciones: string
  lineas: LineaOrden[]
}

export type ErroresLineaOrden = Partial<Record<keyof LineaOrden, string>>

export type ErroresOrden = {
  empresa_id?: string
  proveedor_id?: string
  fecha?: string
  observaciones?: string
  lineas?: string
  porLinea?: Record<number, ErroresLineaOrden>
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const CANTIDAD = /^\d{1,7}$/

export function formularioOrdenVacio(fecha: string = fechaDeHoy()): FormularioOrden {
  return { empresa_id: '', proveedor_id: '', fecha, pedido_por: '', observaciones: '', lineas: [] }
}

export function validarOrden(formulario: FormularioOrden, hoy: string = fechaDeHoy()): ErroresOrden {
  const errores: ErroresOrden = {}
  if (!UUID.test(formulario.empresa_id)) errores.empresa_id = 'Elegí la empresa de la compra.'
  // El proveedor es opcional: solo se revisa si se eligió uno.
  if (formulario.proveedor_id !== '' && !UUID.test(formulario.proveedor_id)) errores.proveedor_id = 'Elegí un proveedor válido.'

  if (!/^\d{4}-\d{2}-\d{2}$/.test(formulario.fecha)) {
    errores.fecha = 'Elegí la fecha de la orden.'
  } else if (formulario.fecha > hoy) {
    errores.fecha = 'La fecha no puede ser futura.'
  }

  if (formulario.observaciones.trim().length > LARGO_MAXIMO_OBSERVACIONES) {
    errores.observaciones = `Las observaciones admiten hasta ${LARGO_MAXIMO_OBSERVACIONES} caracteres.`
  }

  if (formulario.lineas.length === 0) {
    errores.lineas = 'Agregá al menos un producto a la orden.'
  } else if (formulario.lineas.length > MAXIMO_ITEMS) {
    errores.lineas = `Una orden admite hasta ${MAXIMO_ITEMS} productos.`
  }

  const porLinea: Record<number, ErroresLineaOrden> = {}
  const vistos = new Set<string>()

  formulario.lineas.forEach((linea, indice) => {
    const erroresLinea: ErroresLineaOrden = {}
    if (!UUID.test(linea.producto_id)) {
      erroresLinea.producto_id = 'Elegí un producto.'
    } else if (vistos.has(linea.producto_id)) {
      erroresLinea.producto_id = 'No repitas el mismo producto.'
    } else {
      vistos.add(linea.producto_id)
    }

    const cantidad = linea.cantidad.trim()
    if (!CANTIDAD.test(cantidad) || Number(cantidad) <= 0 || Number(cantidad) > MAXIMO_CANTIDAD) {
      erroresLinea.cantidad = `Entero entre 1 y ${MAXIMO_CANTIDAD.toLocaleString('es-AR')}.`
    }

    if (Object.keys(erroresLinea).length > 0) porLinea[indice] = erroresLinea
  })

  if (Object.keys(porLinea).length > 0) errores.porLinea = porLinea
  return errores
}

// «Sumar los que están por faltar»: agrega los productos en alerta con su cantidad sugerida, sin duplicar los que ya
// están cargados y sin pasar del tope de la orden. Devuelve también cuántos entraron y cuántos quedaron afuera por el tope.
export type ProductoSugerido = {
  producto_id: string
  nombre: string
  sku: string | null
  disponible: number
  cantidad_sugerida: number
}

export function sumarSugeridos(lineas: LineaOrden[], sugeridos: ProductoSugerido[]): {
  lineas: LineaOrden[]
  agregados: number
  omitidosPorTope: number
} {
  const cargados = new Set(lineas.map((linea) => linea.producto_id))
  const nuevos = sugeridos.filter((producto) => !cargados.has(producto.producto_id))
  const lugar = Math.max(MAXIMO_ITEMS - lineas.length, 0)
  const aAgregar = nuevos.slice(0, lugar)
  return {
    lineas: [
      ...lineas,
      ...aAgregar.map((producto) => ({
        producto_id: producto.producto_id,
        cantidad: String(producto.cantidad_sugerida),
        nombre: producto.nombre,
        sku: producto.sku,
        disponible: producto.disponible,
      })),
    ],
    agregados: aAgregar.length,
    omitidosPorTope: nuevos.length - aAgregar.length,
  }
}

export function unidadesDeLineas(lineas: LineaOrden[]): number {
  return lineas.reduce((total, linea) => total + (Number(linea.cantidad) || 0), 0)
}

export type ItemParaRpc = {
  producto_id: string
  cantidad: number
}

export function lineasParaRpc(lineas: LineaOrden[]): ItemParaRpc[] {
  return lineas.map((linea) => ({
    producto_id: linea.producto_id,
    cantidad: Number(linea.cantidad.trim()),
  }))
}

export function validarMotivoAnulacion(motivo: string): string | null {
  const recortado = motivo.trim()
  if (recortado.length < LARGO_MINIMO_MOTIVO_ANULACION) {
    return `El motivo debe tener al menos ${LARGO_MINIMO_MOTIVO_ANULACION} caracteres.`
  }
  if (recortado.length > LARGO_MAXIMO_MOTIVO_ANULACION) {
    return `El motivo admite hasta ${LARGO_MAXIMO_MOTIVO_ANULACION} caracteres.`
  }
  return null
}

// El mensaje crudo de Postgres puede nombrar políticas o columnas: a la persona va
// solo el texto en castellano y el detalle queda en consola.
export function mensajeDeErrorOrden(error: unknown, porDefecto: string): string {
  console.error(porDefecto, error)
  const codigo = (error as { code?: string } | null)?.code
  const mensaje = String((error as { message?: string } | null)?.message ?? '')
  if (codigo === '42501' || mensaje.includes('Tu rol no puede')) {
    return 'No tenés permiso para cambiar órdenes de compra. Puede que tu rol haya cambiado: recargá la página.'
  }
  if (mensaje.includes('ya está cerrada')) {
    return 'Esa orden ya está cerrada: no se cambia más.'
  }
  if (codigo === '22023') {
    if (mensaje.includes('La búsqueda admite')) return 'La búsqueda admite hasta 100 caracteres.'
    if (mensaje.includes('Agregá al menos un producto')) return 'Agregá al menos un producto a la orden.'
    if (mensaje.includes('no existe') && mensaje.includes('orden')) return 'La orden ya no está disponible. Recargá la lista.'
    if (mensaje.includes('ya tiene proveedor')) return 'Esa orden ya tiene proveedor.'
    if (mensaje.includes('orden emitida')) return 'Solo se puede definir el proveedor de una orden emitida.'
    if (mensaje.includes('persona')) return 'Elegí una persona de la organización con acceso a Stock y a la empresa de la compra.'
    if (mensaje.includes('recepción')) return 'La fecha de recepción no puede ser futura ni anterior a la fecha de la orden.'
    if (mensaje.includes('empresa')) return 'Elegí una empresa activa a la que tengas acceso.'
    if (mensaje.includes('proveedor')) return 'Elegí un proveedor activo de la organización.'
    if (mensaje.includes('fecha')) return 'La fecha de la orden no puede ser futura.'
    if (mensaje.includes('observaciones')) return `Las observaciones admiten hasta ${LARGO_MAXIMO_OBSERVACIONES} caracteres.`
    if (mensaje.includes('motivo')) return `El motivo debe tener entre ${LARGO_MINIMO_MOTIVO_ANULACION} y ${LARGO_MAXIMO_MOTIVO_ANULACION} caracteres.`
    if (mensaje.includes('repitas')) return 'No repitas el mismo producto en una orden.'
    if (mensaje.includes('cantidad')) return 'La cantidad debe ser un entero mayor a cero.'
    if (mensaje.includes('admite hasta')) return `Una orden admite hasta ${MAXIMO_ITEMS} productos.`
    if (mensaje.includes('productos')) return 'Revisá los productos: alguno no existe o está inactivo.'
    return 'Algún dato no es válido. Revisá el formulario e intentá de nuevo.'
  }
  return porDefecto
}
