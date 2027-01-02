// Opiniones de productos, moderación en el panel (MSF-467, fase 2; fotos, datos de compra y eliminar, MSF-1095). El esquema, las
// reglas y las RPC viven en las migraciones 20270341000000_opiniones_producto.sql, 20270341000200_opiniones_moderacion_rpc.sql y
// 20270710000000_opiniones_eliminar_y_compras.sql; acá solo se espeja lo
// necesario para la pantalla (la autoridad es la base: solo el Administrador lista y modera).
import { supabaseClient } from './supabase'
import { esEstadoOpinion, type EstadoOpinion } from './estadoOpinion'
import { esCodigoDeConflicto } from './mensajeErrorBase'

export type FiltroEstadoOpinion = EstadoOpinion | 'todas'

export const MAX_MOTIVO_RECHAZO = 200
export const TAMANO_TANDA_OPINIONES = 20

// El servidor rechaza saltos de línea y mide el motivo ya recortado en caracteres de Postgres (puntos de código, no UTF-16).
// El cliente lo deja listo antes de enviar: cualquier racha de espacios o saltos pasa a un solo espacio y se recorta.
export function normalizarMotivo(texto: string): string {
  return texto.replace(/\s+/g, ' ').trim()
}

export function largoMotivo(texto: string): number {
  return [...normalizarMotivo(texto)].length
}

export type CanalCompra = 'mostrador' | 'tienda_online' | 'telefono_whatsapp'
export const ETIQUETA_CANAL_COMPRA: Readonly<Record<CanalCompra, string>> = {
  mostrador: 'Mostrador',
  tienda_online: 'Tienda online',
  telefono_whatsapp: 'WhatsApp',
}

// Foto confirmada de la opinión: el servidor devuelve solo su identificador opaco y el orden, nunca la ruta del archivo.
export type FotoOpinionPanel = { foto_id: string; orden: number }

export type CompraOpinion = {
  fecha: string
  cantidad: number
  comprobante_id: string
  comprobante_numero: string
  canal: CanalCompra | null
}

// Compras del producto por el cliente (facturas no anuladas de cualquier tienda; las notas de crédito restan).
// `filas` trae hasta las 20 compras más recientes; `omitidas` dice cuántas quedaron fuera (los totales son exactos).
export type ComprasOpinion = { unidades: number; compras: number; omitidas: number; filas: CompraOpinion[] }

export type OpinionPanel = {
  id: string
  empresa_id: string
  empresa_nombre: string
  cliente_id: string
  cliente_nombre: string
  cliente_correo: string
  cliente_numero: number | null
  producto_id: string
  producto_nombre: string
  puntuacion: number
  comentario: string
  estado: EstadoOpinion
  motivo_rechazo: string | null
  creada_en: string
  // Bloqueo optimista: se devuelve tal cual a `moderar_opinion` y a `eliminar_opinion`.
  actualizada_en: string
  fotos: FotoOpinionPanel[]
  compras: ComprasOpinion
}

export type ContadoresOpiniones = { pendientes: number; aceptadas: number; rechazadas: number }
export type CursorOpiniones = { creada: string; id: string }

export type TandaOpiniones = {
  contadores: ContadoresOpiniones
  filas: OpinionPanel[]
  siguiente: CursorOpiniones | null
}

export const CONTADORES_VACIOS: ContadoresOpiniones = { pendientes: 0, aceptadas: 0, rechazadas: 0 }

const textoDe = (valor: unknown): string | null => (typeof valor === 'string' ? valor : null)
const comoContador = (valor: unknown): number => (typeof valor === 'number' && Number.isFinite(valor) ? valor : 0)

const esEntero = (valor: unknown): valor is number => typeof valor === 'number' && Number.isInteger(valor)
const esCanal = (valor: unknown): valor is CanalCompra => typeof valor === 'string' && Object.hasOwn(ETIQUETA_CANAL_COMPRA, valor)

function comoFoto(valor: unknown): FotoOpinionPanel | null {
  const f = valor !== null && typeof valor === 'object' && !Array.isArray(valor) ? (valor as Record<string, unknown>) : null
  const fotoId = f ? textoDe(f.foto_id) : null
  if (!f || !fotoId || !esEntero(f.orden) || f.orden < 1 || f.orden > 3) return null
  return { foto_id: fotoId, orden: f.orden }
}

function comoCompra(valor: unknown): CompraOpinion | null {
  const c = valor !== null && typeof valor === 'object' && !Array.isArray(valor) ? (valor as Record<string, unknown>) : null
  if (!c) return null
  const fecha = textoDe(c.fecha)
  const comprobanteId = textoDe(c.comprobante_id)
  const numero = textoDe(c.comprobante_numero)
  const canal = c.canal ?? null
  if (!fecha || !comprobanteId || !numero || !esEntero(c.cantidad) || c.cantidad < 1) return null
  if (canal !== null && !esCanal(canal)) return null
  return { fecha, cantidad: c.cantidad, comprobante_id: comprobanteId, comprobante_numero: numero, canal }
}

function comoCompras(valor: unknown): ComprasOpinion | null {
  const c = valor !== null && typeof valor === 'object' && !Array.isArray(valor) ? (valor as Record<string, unknown>) : null
  if (!c || !Array.isArray(c.filas) || !esEntero(c.unidades) || c.unidades < 0 || !esEntero(c.compras) || c.compras < 0) return null
  const filas = c.filas.map(comoCompra)
  if (filas.some((f) => f === null)) return null
  const omitidas = c.omitidas ?? 0
  if (!esEntero(omitidas) || omitidas < 0) return null
  return { unidades: c.unidades, compras: c.compras, omitidas, filas: filas as CompraOpinion[] }
}

// T029 (H-2): la respuesta de la RPC es dato NO confiable para la interfaz (mismo criterio que el cliente de la tienda,
// `tiendaOpiniones.ts`): una fila sin id, sin una puntuación entera de 1 a 5, con un estado desconocido, sin la fecha que
// exige el bloqueo optimista o con algún campo que no tiene la forma del contrato se descarta (no se muestra ni se ofrece
// moderar). Los textos se copian tal cual: el comentario y el motivo nunca se interpretan como HTML.
function comoFilaOpinion(valor: unknown): OpinionPanel | null {
  const fila = valor !== null && typeof valor === 'object' && !Array.isArray(valor) ? (valor as Record<string, unknown>) : null
  if (!fila) return null
  const id = textoDe(fila.id)
  const empresaId = textoDe(fila.empresa_id)
  const clienteId = textoDe(fila.cliente_id)
  const productoId = textoDe(fila.producto_id)
  const creadaEn = textoDe(fila.creada_en)
  const actualizadaEn = textoDe(fila.actualizada_en)
  const empresaNombre = textoDe(fila.empresa_nombre)
  const clienteNombre = textoDe(fila.cliente_nombre)
  const clienteCorreo = fila.cliente_correo ?? ''
  const clienteNumero = fila.cliente_numero ?? null
  const productoNombre = textoDe(fila.producto_nombre)
  const comentario = textoDe(fila.comentario)
  const motivoRechazo = fila.motivo_rechazo ?? null
  const puntuacion = typeof fila.puntuacion === 'number' && Number.isInteger(fila.puntuacion) && fila.puntuacion >= 1 && fila.puntuacion <= 5
    ? fila.puntuacion
    : null
  const estado = esEstadoOpinion(fila.estado) ? fila.estado : null
  if (!id || !empresaId || !clienteId || !productoId || !creadaEn || !actualizadaEn) return null
  if (empresaNombre === null || clienteNombre === null || productoNombre === null || comentario === null) return null
  if (motivoRechazo !== null && typeof motivoRechazo !== 'string') return null
  if (puntuacion === null || estado === null) return null
  // Fotos y compras son parte del contrato: una fila cuyas fotos o compras no tienen la forma esperada se descarta entera.
  if (typeof clienteCorreo !== 'string' || (clienteNumero !== null && !esEntero(clienteNumero))) return null
  if (!Array.isArray(fila.fotos)) return null
  const fotos = fila.fotos.map(comoFoto)
  if (fotos.some((f) => f === null)) return null
  const compras = comoCompras(fila.compras)
  if (compras === null) return null
  return {
    id,
    empresa_id: empresaId,
    empresa_nombre: empresaNombre,
    cliente_id: clienteId,
    cliente_nombre: clienteNombre,
    cliente_correo: clienteCorreo,
    cliente_numero: clienteNumero,
    producto_id: productoId,
    producto_nombre: productoNombre,
    puntuacion,
    comentario,
    estado,
    motivo_rechazo: motivoRechazo,
    creada_en: creadaEn,
    actualizada_en: actualizadaEn,
    fotos: fotos as FotoOpinionPanel[],
    compras,
  }
}

type ErrorBase = { code?: string }

export async function listarOpiniones(params: {
  estado: FiltroEstadoOpinion
  empresaId: string | null
  desde?: CursorOpiniones | null
  limite?: number
}): Promise<TandaOpiniones> {
  const { data, error } = await supabaseClient.rpc('listar_opiniones', {
    p_estado: params.estado,
    p_empresa_id: params.empresaId,
    p_desde_creada: params.desde?.creada ?? null,
    p_desde_id: params.desde?.id ?? null,
    p_limite: params.limite ?? TAMANO_TANDA_OPINIONES,
  })
  if (error) throw error
  const d = (data ?? {}) as Record<string, unknown>
  const contadores = (d.contadores ?? {}) as Record<string, unknown>
  const siguienteCrudo = (d.siguiente ?? null) as Record<string, unknown> | null
  const creada = siguienteCrudo ? (textoDe(siguienteCrudo.creada) ?? '') : ''
  const idSiguiente = siguienteCrudo ? (textoDe(siguienteCrudo.id) ?? '') : ''
  return {
    contadores: {
      pendientes: comoContador(contadores.pendientes),
      aceptadas: comoContador(contadores.aceptadas),
      rechazadas: comoContador(contadores.rechazadas),
    },
    filas: (Array.isArray(d.filas) ? d.filas : []).flatMap((fila) => {
      const valida = comoFilaOpinion(fila)
      return valida ? [valida] : []
    }),
    siguiente: creada && idSiguiente ? { creada, id: idSiguiente } : null,
  }
}

export type ResultadoModeracion = { estado: 'ok' | 'no_encontrada' }

export async function moderarOpinion(params: {
  id: string
  decision: 'aceptar' | 'rechazar'
  motivo?: string | null
  actualizadaEn: string
}): Promise<ResultadoModeracion> {
  const { data, error } = await supabaseClient.rpc('moderar_opinion', {
    p_id: params.id,
    p_decision: params.decision,
    p_motivo: params.motivo ?? null,
    p_actualizada_en_esperada: params.actualizadaEn,
  })
  if (error) throw error
  return { estado: (data as { estado?: string } | null)?.estado === 'no_encontrada' ? 'no_encontrada' : 'ok' }
}

export async function eliminarOpinion(params: { id: string; actualizadaEn: string }): Promise<ResultadoModeracion> {
  const { data, error } = await supabaseClient.rpc('eliminar_opinion', {
    p_id: params.id,
    p_actualizada_en_esperada: params.actualizadaEn,
  })
  if (error) throw error
  return { estado: (data as { estado?: string } | null)?.estado === 'no_encontrada' ? 'no_encontrada' : 'ok' }
}

// `eliminar_opinion` borra la fila y sus fotos pero no devuelve rutas: los archivos los borra el barrido de la Edge Function
// `opinion-foto`, que el Administrador dispara acá (limitado a su organización y solo sobre archivos sin fila vigente). Nunca
// rechaza: si falla, el archivo huérfano queda para el próximo barrido y la eliminación ya se hizo.
export async function barrerFotosOpinion(): Promise<boolean> {
  try {
    const { data } = await supabaseClient.auth.getSession()
    const jwt = data?.session?.access_token
    if (!jwt) return false
    const base = import.meta.env.VITE_SUPABASE_URL || 'http://localhost:54321'
    const respuesta = await fetch(`${base}/functions/v1/opinion-foto?accion=barrer`, {
      method: 'POST',
      headers: { apikey: import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY || 'missing-anon-key', Authorization: `Bearer ${jwt}` },
    })
    return respuesta.ok
  } catch {
    return false
  }
}

const BUCKET_FOTOS_OPINION = 'opiniones-fotos'

// URLs firmadas (60 s) de las fotos de una opinión para el Administrador. El servidor no devuelve rutas: se listan los archivos de la
// carpeta de la opinión (la política de `storage.objects` solo deja al Administrador de la organización) y se empareja cada `foto_id`
// con el archivo que empieza con él. Nunca lanza: una foto que no se puede firmar simplemente no se muestra.
export async function firmarFotosOpinion(params: {
  organizacionId: string
  empresaId: string
  opinionId: string
  fotoIds: string[]
}): Promise<Record<string, string>> {
  if (params.fotoIds.length === 0) return {}
  try {
    const carpeta = `${params.organizacionId}/${params.empresaId}/${params.opinionId}`
    const almacen = supabaseClient.storage.from(BUCKET_FOTOS_OPINION)
    const { data: archivos, error } = await almacen.list(carpeta)
    if (error || !Array.isArray(archivos)) return {}
    const rutaPorFoto = new Map<string, string>()
    for (const fotoId of params.fotoIds) {
      const archivo = archivos.find((a) => typeof a?.name === 'string' && a.name.startsWith(`${fotoId}.`))
      if (archivo) rutaPorFoto.set(fotoId, `${carpeta}/${archivo.name}`)
    }
    if (rutaPorFoto.size === 0) return {}
    const { data: firmadas, error: errorFirma } = await almacen.createSignedUrls([...rutaPorFoto.values()], 60)
    if (errorFirma || !Array.isArray(firmadas)) return {}
    const resultado: Record<string, string> = {}
    for (const [fotoId, ruta] of rutaPorFoto) {
      const firmada = firmadas.find((f) => f?.path === ruta)
      if (firmada?.signedUrl) resultado[fotoId] = firmada.signedUrl
    }
    return resultado
  } catch {
    return {}
  }
}

export function textoCompras(compras: ComprasOpinion): string {
  const unidades = `${compras.unidades} ${compras.unidades === 1 ? 'unidad' : 'unidades'}`
  return `${unidades} en ${compras.compras} ${compras.compras === 1 ? 'compra' : 'compras'}`
}

// Bandera `tienda_opiniones` (`public.banderas_plataforma`, lectura para usuarios autenticados). Falla cerrada: si no se
// puede leer, se trata como apagada y la pantalla solo permite rechazar.
export async function leerBanderaOpiniones(): Promise<boolean> {
  try {
    const { data, error } = await supabaseClient
      .from('banderas_plataforma')
      .select('activa')
      .eq('clave', 'tienda_opiniones')
      .maybeSingle()
    if (error) return false
    return (data as { activa?: boolean } | null)?.activa === true
  } catch {
    return false
  }
}

export const MENSAJE_CONFLICTO_OPINION = 'La opinión cambió mientras la mirabas. Recargamos la lista: revisala y volvé a decidir.'
export const MENSAJE_SIN_PERMISO_OPINIONES = 'Solo un Administrador puede moderar opiniones. Puede que tu rol haya cambiado: recargá la página.'

export function esConflictoOpinion(error: unknown): boolean {
  return esCodigoDeConflicto((error as ErrorBase)?.code)
}

export function esSinPermisoOpiniones(error: unknown): boolean {
  return (error as ErrorBase)?.code === '42501'
}

export function mensajeDeErrorOpiniones(error: unknown, porDefecto: string): string {
  const code = (error as ErrorBase)?.code
  console.error(porDefecto, code ?? 'sin código')
  if (esCodigoDeConflicto(code)) return MENSAJE_CONFLICTO_OPINION
  if (code === '42501') return MENSAJE_SIN_PERMISO_OPINIONES
  if (code === '55000') return 'Las opiniones están desactivadas en este entorno: por ahora solo se pueden rechazar.'
  if (code === '22023') {
    const mensaje = (error as { message?: string })?.message ?? ''
    return /no permitidos/i.test(mensaje)
      ? 'El motivo tiene caracteres no permitidos: sin enlaces, saltos de línea ni marcas ocultas.'
      : `El motivo no es válido: admite hasta ${MAX_MOTIVO_RECHAZO} caracteres.`
  }
  return porDefecto
}

export function textoPuntuacion(puntuacion: number): string {
  return `${puntuacion} sobre 5`
}

export const ETIQUETA_ESTADO_OPINION: Readonly<Record<EstadoOpinion, string>> = {
  pendiente: 'Pendiente',
  aceptada: 'Aceptada',
  rechazada: 'Rechazada',
}
