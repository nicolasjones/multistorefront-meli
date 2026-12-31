import { supabaseClient } from './supabaseTienda'

// MSF-1092: «Reportar un error» de la tienda. La tienda sale solo del host (la RPC no recibe empresa ni organización) y la
// bandera `tienda_reportar_error` la impone el servidor; acá `leerCapacidadReportarError` solo decide si se dibuja la acción.
// Las reglas de `validarReporte` espejan `publico.reportar_error_por_dominio`; el servidor vuelve a validar siempre.

export const MIN_DESCRIPCION = 10
export const MAX_DESCRIPCION = 1000
export const MAX_NOMBRE_REPORTE = 100
export const MAX_CONTACTO_REPORTE = 200

export type PaginaReporte = 'ficha' | 'carrito'
export type CampoReporte = 'descripcion' | 'nombre' | 'contacto'
export type DatosReporte = { descripcion: string; nombre: string; contacto: string }
export type ErroresReporte = Partial<Record<CampoReporte, string>>

export type ResultadoReporte =
  | { estado: 'ok' }
  | { estado: 'invalido'; campos: CampoReporte[] }
  | { estado: 'limite'; esperaSegundos: number }
  | { estado: 'sin_acceso' }
  | { estado: 'error' }

type Cruda = Record<string, unknown>
const comoObjeto = (valor: unknown): Cruda | null => (valor !== null && typeof valor === 'object' && !Array.isArray(valor) ? (valor as Cruda) : null)

// Marcas de control, de dirección y de ancho cero, y enlaces evidentes: la misma idea que `private.texto_opinion_no_permitido`
// (el servidor aplica además su lista de dominios). Se corta antes de enviar lo que ya se sabe inválido.
// eslint-disable-next-line no-control-regex
const NO_PERMITIDO = new RegExp('[\\u0000-\\u001f\\u007f-\\u009f\\u00a0\\u1680\\u2000-\\u200f\\u2028-\\u202f\\u205f-\\u2069\\ufeff]|(https?|ftp)\\s*:|www\\s*\\.', 'i')
const CORREO = /^[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,}$/
const TELEFONO = /^\+?[0-9 ()-]+$/

export function esContactoReporteValido(contacto: string): boolean {
  if (CORREO.test(contacto)) return true
  if (!TELEFONO.test(contacto)) return false
  const digitos = contacto.replace(/[^0-9]/g, '').length
  return digitos >= 7 && digitos <= 15
}

export const MENSAJES_REPORTE: Record<CampoReporte, string> = {
  descripcion: `Contanos qué falla, con entre ${MIN_DESCRIPCION} y ${MAX_DESCRIPCION} caracteres y sin enlaces.`,
  nombre: `El nombre admite hasta ${MAX_NOMBRE_REPORTE} caracteres y no puede llevar enlaces.`,
  contacto: 'Ingresá un correo válido o un teléfono de entre 7 y 15 dígitos.',
}

// Los textos se recortan antes de validar y de enviar. Nombre y contacto son opcionales.
export function validarReporte(datos: DatosReporte): ErroresReporte {
  const descripcion = sinSaltos(datos.descripcion)
  const nombre = datos.nombre.trim()
  const contacto = datos.contacto.trim()
  const errores: ErroresReporte = {}
  if (descripcion.length < MIN_DESCRIPCION || descripcion.length > MAX_DESCRIPCION || NO_PERMITIDO.test(descripcion)) errores.descripcion = MENSAJES_REPORTE.descripcion
  if (nombre !== '' && (nombre.length > MAX_NOMBRE_REPORTE || NO_PERMITIDO.test(nombre))) errores.nombre = MENSAJES_REPORTE.nombre
  if (contacto !== '' && (contacto.length > MAX_CONTACTO_REPORTE || !esContactoReporteValido(contacto))) errores.contacto = MENSAJES_REPORTE.contacto
  return errores
}

// El campo de la descripción admite varias líneas, pero el servidor rechaza los caracteres de control (incluido el salto de línea): los
// saltos se vuelven un espacio antes de validar y de enviar, así quien escribe con Enter no recibe un error que no entiende.
export const sinSaltos = (texto: string): string => texto.replace(/\s*[\r\n]+\s*/g, ' ').trim()

// --- Capacidad: ¿se dibuja la acción? Una sola llamada por host y carga de página. ---
const porHost = new Map<string, Promise<boolean>>()

// `false` = host desconocido, tienda pausada o bandera apagada. Lanza si la llamada falla (no se guarda: el próximo uso reintenta).
export function leerCapacidadReportarError(host: string): Promise<boolean> {
  const guardada = porHost.get(host)
  if (guardada) return guardada
  const pedido = (async () => {
    const { data, error } = await supabaseClient.schema('publico').rpc('capacidades_reportar_error_por_dominio', { host })
    if (error) throw new Error(error.message)
    const respuesta = comoObjeto(data)
    return respuesta?.estado === 'ok' && respuesta.reportar_error === true
  })()
  porHost.set(host, pedido)
  pedido.catch(() => { if (porHost.get(host) === pedido) porHost.delete(host) })
  return pedido
}

// Solo para los tests: olvida lo leído.
export function reiniciarCapacidadReportarError(): void {
  porHost.clear()
}

const CAMPOS: readonly CampoReporte[] = ['descripcion', 'nombre', 'contacto']

export async function enviarReporteError(
  host: string,
  datos: DatosReporte,
  pagina: PaginaReporte,
  productoId: string | null,
): Promise<ResultadoReporte> {
  const { data, error } = await supabaseClient.schema('publico').rpc('reportar_error_por_dominio', {
    host,
    descripcion: sinSaltos(datos.descripcion),
    pagina,
    producto_id: productoId,
    nombre: datos.nombre.trim() || null,
    contacto: datos.contacto.trim() || null,
  })
  if (error) {
    console.error('tiendaReportarError: falló el envío', error.message)
    return { estado: 'error' }
  }
  const respuesta = comoObjeto(data)
  switch (respuesta?.estado) {
    case 'ok':
      return { estado: 'ok' }
    case 'sin_acceso':
      return { estado: 'sin_acceso' }
    case 'invalido': {
      const campos = (Array.isArray(respuesta.campos) ? respuesta.campos : []).filter((c): c is CampoReporte => CAMPOS.includes(c as CampoReporte))
      return { estado: 'invalido', campos }
    }
    case 'limite': {
      const espera = respuesta.espera_segundos
      return { estado: 'limite', esperaSegundos: typeof espera === 'number' && espera > 0 ? espera : 60 }
    }
    default:
      return { estado: 'error' }
  }
}
