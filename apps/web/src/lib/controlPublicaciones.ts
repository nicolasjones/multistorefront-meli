import { hoyEnOrganizacion } from './periodosRanking'
import { supabaseClient } from './supabase'

// Control de publicaciones de Mercado Libre (MSF-1127, F-MLP-08). Registro manual: «Suma stock» es solo una marca y nada de esto
// toca el stock. La autoridad es la base (RPC `security definer` con nivel `mercado_libre`); aquí van tipos, textos y llamadas.

export const SECCION_MERCADO_LIBRE = 'mercado_libre'
export const TAMANO_TANDA_CONTROL = 50

export const ACCIONES_CONTROL = ['Subida', 'Vinculada'] as const
export const ESTADOS_CONTROL = ['Revisar', 'Analizar', 'Publicar', 'Sumar'] as const
export type AccionControl = (typeof ACCIONES_CONTROL)[number]
export type EstadoControl = (typeof ESTADOS_CONTROL)[number]

export const CANTIDAD_MAXIMA = 100000
export const REFERENCIA_MAXIMA = 300
export const CUENTA_MAXIMA = 60

export type PeriodoControl = 'hoy' | '7dias' | 'todo'
export const PERIODOS_CONTROL: ReadonlyArray<{ valor: PeriodoControl; etiqueta: string }> = [
  { valor: 'todo', etiqueta: 'Todo' },
  { valor: 'hoy', etiqueta: 'Hoy' },
  { valor: '7dias', etiqueta: 'Últimos 7 días' },
]

export type FiltrosControl = {
  empresaId: string | null
  personaId: string | null
  cuentaId: string | null
  estado: EstadoControl | null
  periodo: PeriodoControl | null
  desde: string | null
  hasta: string | null
  texto: string
}

export const FILTROS_CONTROL_VACIOS: FiltrosControl = {
  empresaId: null, personaId: null, cuentaId: null, estado: null, periodo: 'todo', desde: null, hasta: null, texto: '',
}

export type PublicacionControl = {
  id: string
  empresaId: string
  empresaNombre: string
  fecha: string
  productoId: string
  productoNombre: string
  productoSku: string | null
  // «Código web» del producto (MSF-1106). Nulo si no tiene o si la base todavía no lo devuelve.
  productoCodigoWeb: string | null
  cuentaId: string
  cuentaNombre: string
  accion: AccionControl
  cantidad: number
  sumaStock: boolean
  estado: EstadoControl
  referencia: string | null
  cargadoPor: string
  cargadoPorNombre: string
  creadoEn: string
  actualizadoEn: string
}

export type PublicacionRpc = {
  id: string; empresa_id: string; empresa_nombre: string; fecha: string; producto_id: string; producto_nombre: string
  producto_sku: string | null; cuenta_id: string; cuenta_nombre: string; accion: AccionControl; cantidad: number
  suma_stock: boolean; estado: EstadoControl; referencia: string | null; cargado_por: string; cargado_por_nombre: string
  created_at: string; updated_at: string
  // Última columna, sumada por una migración posterior: el panel se publica antes que ella.
  producto_codigo_web?: string | null
}

export const aPublicacion = (f: PublicacionRpc): PublicacionControl => ({
  id: f.id, empresaId: f.empresa_id, empresaNombre: f.empresa_nombre, fecha: f.fecha, productoId: f.producto_id,
  productoNombre: f.producto_nombre, productoSku: f.producto_sku, productoCodigoWeb: f.producto_codigo_web ?? null, cuentaId: f.cuenta_id, cuentaNombre: f.cuenta_nombre,
  accion: f.accion, cantidad: Number(f.cantidad), sumaStock: f.suma_stock, estado: f.estado, referencia: f.referencia,
  cargadoPor: f.cargado_por, cargadoPorNombre: f.cargado_por_nombre, creadoEn: f.created_at, actualizadoEn: f.updated_at,
})

// Orden del Registro: fecha, momento de carga e id (descendentes): lo recién cargado queda arriba.
export type CursorControl = { fecha: string; creado: string; id: string }

// Desde–hasta manda sobre el período rápido (RF-MLP-11): si hay fechas, el período no se envía.
export const parametrosFiltro = (f: FiltrosControl) => {
  const conFechas = f.desde !== null || f.hasta !== null
  return {
    p_empresa: f.empresaId,
    p_persona: f.personaId,
    p_cuenta: f.cuentaId,
    p_estado: f.estado,
    p_periodo: conFechas ? null : f.periodo,
    p_desde: f.desde,
    p_hasta: f.hasta,
    p_texto: f.texto.trim() === '' ? null : f.texto.trim(),
  }
}

export async function listarPublicacionesControl(f: FiltrosControl, cursor: CursorControl | null): Promise<PublicacionControl[]> {
  const { data, error } = await supabaseClient.rpc('listar_publicaciones_control', {
    ...parametrosFiltro(f), p_cursor_fecha: cursor?.fecha ?? null, p_cursor_creado: cursor?.creado ?? null, p_cursor_id: cursor?.id ?? null, p_limite: TAMANO_TANDA_CONTROL,
  })
  if (error) throw error
  return ((data ?? []) as PublicacionRpc[]).map(aPublicacion)
}

export async function contarPublicacionesControl(f: FiltrosControl): Promise<number> {
  const { data, error } = await supabaseClient.rpc('contar_publicaciones_control', parametrosFiltro(f))
  if (error) throw error
  return Number(data ?? 0)
}

// --- Historial (F-MLP-09) --------------------------------------------------------------------------------------------------

export type FiltrosHistorial = Omit<FiltrosControl, 'estado' | 'texto'>

export type EventoHistorial = {
  id: string
  empresaId: string
  empresaNombre: string
  creadoEn: string
  personaId: string
  personaNombre: string
  queHizo: string
  publicacionId: string
  productoId: string
  productoNombre: string
  productoSku: string | null
  cuentaNombre: string
  referencia: string | null
}

type EventoRpc = {
  id: string; empresa_id: string; empresa_nombre: string; created_at: string; persona_id: string; persona_nombre: string
  que_hizo: string; publicacion_id: string; producto_id: string; producto_nombre: string; producto_sku: string | null
  cuenta_nombre: string; referencia: string | null
}

// Orden del Historial: momento del evento e id (descendentes). El cursor viaja entero.
export type CursorHistorial = { creado: string; id: string }

const parametrosHistorial = (f: FiltrosHistorial) => {
  const { p_empresa, p_persona, p_cuenta, p_periodo, p_desde, p_hasta } = parametrosFiltro({ ...f, estado: null, texto: '' })
  return { p_empresa, p_persona, p_cuenta, p_periodo, p_desde, p_hasta }
}

export async function listarHistorialControl(f: FiltrosHistorial, cursor: CursorHistorial | null): Promise<EventoHistorial[]> {
  const { data, error } = await supabaseClient.rpc('listar_historial_control', {
    ...parametrosHistorial(f), p_cursor_creado: cursor?.creado ?? null, p_cursor_id: cursor?.id ?? null, p_limite: TAMANO_TANDA_CONTROL,
  })
  if (error) throw error
  return ((data ?? []) as EventoRpc[]).map((e) => ({
    id: e.id, empresaId: e.empresa_id, empresaNombre: e.empresa_nombre, creadoEn: e.created_at, personaId: e.persona_id,
    personaNombre: e.persona_nombre, queHizo: e.que_hizo, publicacionId: e.publicacion_id, productoId: e.producto_id,
    productoNombre: e.producto_nombre, productoSku: e.producto_sku, cuentaNombre: e.cuenta_nombre, referencia: e.referencia,
  }))
}

export async function contarHistorialControl(f: FiltrosHistorial): Promise<number> {
  const { data, error } = await supabaseClient.rpc('contar_historial_control', parametrosHistorial(f))
  if (error) throw error
  return Number(data ?? 0)
}

const formatoMomento = new Intl.DateTimeFormat('es-AR', {
  day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false, timeZone: 'America/Argentina/Buenos_Aires',
})

// «29/12 11:02» en la hora de Buenos Aires (la que usa el servidor para los períodos).
export const textoMomentoControl = (iso: string): string => formatoMomento.format(new Date(iso)).replace(', ', ' ')

export type PersonaControl = { id: string; nombre: string }
export type CuentaControl = { id: string; empresaId: string; nombre: string }

// --- Productividad (F-MLP-10) -----------------------------------------------------------------------------------------------

// Mismos filtros que el Registro salvo Estado y búsqueda.
export type FiltrosProductividad = FiltrosHistorial

export type ProductividadPersona = {
  personaId: string
  personaNombre: string
  cargadas: number
  subidas: number
  vinculadas: number
  pendientes: number
  unidades: number
  // Parte de las cargadas de esta persona sobre el total filtrado (0 a 1): la suma de las personas mostradas es 1.
  comparacion: number
}

export async function productividadControl(f: FiltrosProductividad): Promise<ProductividadPersona[]> {
  const { data, error } = await supabaseClient.rpc('productividad_control', parametrosHistorial(f))
  if (error) throw error
  return ((data ?? []) as Array<{
    persona_id: string; persona_nombre: string; cargadas: number; subidas: number; vinculadas: number; pendientes: number; unidades: number; comparacion: number
  }>).map((r) => ({
    personaId: r.persona_id, personaNombre: r.persona_nombre, cargadas: Number(r.cargadas), subidas: Number(r.subidas), vinculadas: Number(r.vinculadas),
    pendientes: Number(r.pendientes), unidades: Number(r.unidades), comparacion: Number(r.comparacion),
  }))
}

// Opciones del filtro Persona: en el Registro, quienes cargaron publicaciones; en el Historial, quienes actuaron (editaron, cambiaron el estado, importaron).
export async function listarPersonasControl(empresaId: string | null, deHistorial = false): Promise<PersonaControl[]> {
  const { data, error } = await supabaseClient.rpc(deHistorial ? 'personas_historial_control' : 'personas_control_publicaciones', { p_empresa: empresaId })
  if (error) throw error
  return ((data ?? []) as Array<{ user_id: string; nombre: string }>).map((p) => ({ id: p.user_id, nombre: p.nombre }))
}

export async function sugerirCuentasControl(empresaId: string | null, texto = ''): Promise<CuentaControl[]> {
  const { data, error } = await supabaseClient.rpc('sugerir_cuentas_control', { p_empresa: empresaId, p_texto: texto || null, p_limite: 50 })
  if (error) throw error
  return ((data ?? []) as Array<{ id: string; empresa_id: string; nombre: string }>).map((c) => ({ id: c.id, empresaId: c.empresa_id, nombre: c.nombre }))
}

export type EntradaPublicacion = {
  id: string | null
  empresaId: string
  productoId: string
  cuentaNombre: string
  accion: AccionControl
  cantidad: number
  sumaStock: boolean
  estado: EstadoControl
  referencia: string
  actualizadoEn: string | null
}

export async function guardarPublicacionControl(e: EntradaPublicacion): Promise<{ id: string; actualizadoEn: string; huboCambios: boolean }> {
  const { data, error } = await supabaseClient.rpc('guardar_publicacion_control', {
    p_empresa: e.empresaId,
    p_producto: e.productoId,
    p_cuenta_nombre: e.cuentaNombre.trim(),
    p_accion: e.accion,
    p_cantidad: e.cantidad,
    p_suma_stock: e.sumaStock,
    p_estado: e.estado,
    p_referencia: e.referencia.trim() === '' ? null : e.referencia.trim(),
    p_id: e.id,
    p_actualizado: e.actualizadoEn,
  })
  if (error) throw error
  const r = (data ?? {}) as { id: string; updated_at: string; hubo_cambios: boolean }
  return { id: r.id, actualizadoEn: r.updated_at, huboCambios: r.hubo_cambios }
}

// --- Formulario ------------------------------------------------------------------------------------------------------------

export type FormularioPublicacion = {
  empresaIds: string[]
  productoId: string
  cantidadTexto: string
  referencia: string
  accion: AccionControl
  cuenta: string
  sumaStock: boolean
  estado: EstadoControl
}

export type ErroresPublicacion = Partial<Record<'empresa' | 'producto' | 'cantidad' | 'referencia' | 'cuenta', string>>

export const parsearCantidad = (texto: string): number | null => {
  const limpio = texto.trim()
  if (!/^\d+$/.test(limpio)) return null
  const n = Number(limpio)
  return n >= 1 && n <= CANTIDAD_MAXIMA ? n : null
}

export function validarPublicacion(f: FormularioPublicacion): ErroresPublicacion {
  const errores: ErroresPublicacion = {}
  if (f.empresaIds.length !== 1) errores.empresa = 'Elegí la tienda.'
  if (f.productoId === '') errores.producto = 'Falta el producto.'
  if (parsearCantidad(f.cantidadTexto) === null) errores.cantidad = `La cantidad es un número entero entre 1 y ${CANTIDAD_MAXIMA}.`
  if (f.referencia.trim().length > REFERENCIA_MAXIMA) errores.referencia = `Admite hasta ${REFERENCIA_MAXIMA} caracteres.`
  const cuenta = f.cuenta.trim()
  if (cuenta === '') errores.cuenta = 'Elegí o escribí la cuenta.'
  else if (cuenta.length > CUENTA_MAXIMA) errores.cuenta = `Admite hasta ${CUENTA_MAXIMA} caracteres.`
  return errores
}

// Códigos del servidor: PT409 referencia repetida, PT412 la fila cambió, PT404 ya no existe, 54000 tope por minuto, 42501 sin permiso.
const MENSAJES: Record<string, string> = {
  PT409: 'Esa publicación ya está registrada',
  PT412: 'Otra persona editó esta publicación mientras la editabas. Recargamos la lista: volvé a abrirla.',
  PT404: 'El producto, la cuenta o la publicación ya no existen. Recargá la lista.',
  '54000': 'Hiciste demasiados cambios en poco tiempo: esperá un minuto y reintentá.',
  '42501': 'Tu rol no puede registrar publicaciones.',
}

export const esConflictoControl = (error: { code?: string } | null | undefined) => error?.code === 'PT412'

export function mensajeDeErrorControl(error: { code?: string; message?: string } | null | undefined): string {
  const codigo = error?.code ?? ''
  if (codigo === '22023' && error?.message && MENSAJES_VALIDACION.has(error.message)) return error.message
  return MENSAJES[codigo] ?? 'No pudimos guardar la publicación. Intentá de nuevo.'
}

// Mensajes de validación (22023) que sí se muestran tal cual; cualquier otro texto del servidor no se expone.
const MENSAJES_VALIDACION: ReadonlySet<string> = new Set([
  'Falta el producto.',
  'La acción debe ser Subida o Vinculada',
  'La cantidad debe ser un número entero entre 1 y 100000',
  'El estado debe ser Revisar, Analizar, Publicar o Sumar',
  'El nombre de la cuenta admite hasta 60 caracteres',
  'La empresa ya tiene el máximo de 200 cuentas',
  'Elegí la cuenta',
  'La referencia no es válida: quitá lo que sigue a «?» o «#»',
])

const formatoFecha = new Intl.DateTimeFormat('es-AR', { day: '2-digit', month: '2-digit', year: 'numeric', timeZone: 'UTC' })

// «2026-12-29» → «29/12», como el prototipo; si es de otro año se agrega el año para que no se confunda.
// La fecha es un día, no un instante: sin conversión de zona. `hoy` es el día de Buenos Aires.
export function textoFechaControl(dia: string, hoy: string = hoyEnOrganizacion()): string {
  const fecha = new Date(`${dia}T00:00:00Z`)
  if (Number.isNaN(fecha.getTime())) return ''
  const completa = formatoFecha.format(fecha)
  return dia.slice(0, 4) === hoy.slice(0, 4) ? completa.slice(0, 5) : completa
}

// --- «Código web» del producto (MSF-1106) ------------------------------------------------------------------------------------

export const CODIGO_WEB_MAXIMO = 60

// null = la fila no se ve (sin permiso de Productos, la base no la devuelve); '' = el producto no tiene código.
export async function leerCodigoWeb(productoId: string): Promise<string | null> {
  const { data, error } = await supabaseClient.schema('dominio').from('productos').select('codigo_web').eq('id', productoId).maybeSingle()
  if (error) throw error
  if (data === null) return null
  return (data as { codigo_web: string | null }).codigo_web ?? ''
}
