// Ficha de cliente (F-CLI-01, FR-001/FR-016). El esquema y los límites de
// largo viven en la migración 20261016130000_clientes_ficha_y_numeracion.sql;
// acá se espejan solo para validar en el formulario antes de viajar.

import { normalizarCuit, validarCuit } from './cuit'
import type { EstadoCuentaWebFormulario } from './cuentasCliente'
import { supabaseClient } from './supabase'

export type Cliente = {
  id: string
  numero: number
  nombre: string
  documento: string | null
  correo: string | null
  telefono: string | null
  celular: string | null
  direccion: string | null
  codigo_postal: string | null
  localidad: string | null
  provincia: string | null
  expreso_preferido: string | null
  // Condición frente al IVA (texto libre ≤ 60 que imprime la factura interna). Opcional: filas leídas sin la columna.
  condicion_iva?: string | null
  archivado_en: string | null
  tipo: TipoCliente
  es_consumidor_final: boolean
  // Acepta el correo masivo (F-CLI-11): solo a quienes lo aceptan se les escribe.
  acepta_correo_masivo: boolean
  // Acepta los avisos por WhatsApp (MSF-952): sin este consentimiento la base no encola ningún WhatsApp.
  acepta_whatsapp: boolean
  // F-VTA-32: descuento porcentual (0..100) que Ventas aplica sobre la escala; null = sin descuento.
  descuento?: number | null
  // F-CLI-21: lista de precios del cliente (a lo sumo una); null = sin lista. Solo la escribe la RPC `asignar_lista_precios_cliente`.
  lista_precio_id?: string | null
  created_at: string
}

// Tipos fijos (F-CLI-03, FR-008): no se crean ni se borran.
export type TipoCliente = 'minorista' | 'mayorista'

// Empresa (tienda) en la que está habilitado un cliente. Es lo que devuelve
// `public.buscar_clientes` en la columna `empresas` (F-CLI-05). El cliente es
// único en la organización; esta lista dice en qué tiendas puede comprar.
export type EmpresaDeCliente = { id: string; nombre: string }

// Condiciones habituales del selector de la ficha; «Otra» permite escribir cualquier texto (hasta 60 caracteres).
export const CONDICIONES_IVA = ['Responsable Inscripto', 'Monotributista', 'Exento', 'Consumidor Final', 'No Responsable'] as const
export const CONDICION_IVA_OTRA = 'Otra'

export const CAMPOS_FICHA = [
  'nombre', 'documento', 'correo', 'telefono', 'celular', 'direccion', 'codigo_postal', 'localidad', 'provincia',
  'expreso_preferido', 'condicion_iva',
] as const
export type CampoFicha = (typeof CAMPOS_FICHA)[number]
// `empresas` no es una columna de `clientes`: viaja aparte (tabla
// `public.clientes_empresas`, vía public.guardar_empresas_de_cliente). Por eso
// `aValores` lo devuelve separado del resto y quien persiste lo saca antes de
// escribir `clientes`. Ver docs/clientes.md § «Relación con empresas».
export type FormularioCliente = Record<CampoFicha, string> & {
  tipo: TipoCliente
  empresas: string[]
  // F-VTA-32: porcentaje como texto; vacío = sin descuento. Solo lo envía un Administrador (`descuento`
  // no entra en `aValores`: la pantalla lo suma si corresponde).
  descuento: string
  // F-CLI-21: id de la lista de precios del cliente; vacío = sin lista. No es una columna editable de `clientes`: la pantalla
  // la asigna con `asignar_lista_precios_cliente` solo si el Administrador la cambió.
  listaPrecioId: string
  // Campo «Cuenta web» del formulario (F-CLI-05, FR-015): crea o suspende la
  // cuenta en cada tienda tildada al guardar. No es una columna de `clientes`.
  cuentaWeb: EstadoCuentaWebFormulario
  invitarCuentaWeb: boolean
  // Interruptor «Incluir en el correo masivo» (F-CLI-11): columna `clientes.acepta_correo_masivo`.
  aceptaCorreoMasivo: boolean
}
export type ErroresCliente = Partial<Record<CampoFicha | 'descuento', string>>
// Lo que el formulario devuelve aparte de los datos del cliente para que la
// pantalla cree la cuenta web en las tiendas elegidas.
export type OpcionesCuentaWeb = { estado: EstadoCuentaWebFormulario; invitar: boolean }

export const FORMULARIO_CLIENTE_VACIO: FormularioCliente = {
  nombre: '', documento: '', correo: '', telefono: '', celular: '', direccion: '', codigo_postal: '', localidad: '', provincia: '',
  expreso_preferido: '', condicion_iva: '',
  tipo: 'minorista',
  empresas: [],
  descuento: '',
  listaPrecioId: '',
  cuentaWeb: 'sin_cuenta',
  invitarCuentaWeb: true,
  // El alta nace con el interruptor encendido, como el prototipo (F-CLI-11, FR-002).
  aceptaCorreoMasivo: true,
}

// Explicación visible del tipo (FR-008, FR-010). Desde F-PRE-27 los descuentos por cantidad rigen para todos los clientes.
export const TIPOS_CLIENTE: ReadonlyArray<{ valor: TipoCliente; etiqueta: string; explicacion: string }> = [
  { valor: 'minorista', etiqueta: 'Minorista', explicacion: 'Compra al precio de lista, con los descuentos por cantidad del producto.' },
  { valor: 'mayorista', etiqueta: 'Mayorista', explicacion: 'Además ve la tabla de tramos por cantidad en la tienda.' },
]

export const AVISO_CAMBIO_TIPO =
  'Al cambiar el tipo, cambia lo que ve en la tienda; el precio de las ventas sigue su cantidad. Lo ya vendido no cambia.'

export const LARGO_MAXIMO: Readonly<Record<CampoFicha, number>> = {
  nombre: 200, documento: 40, correo: 200, telefono: 60, celular: 60, direccion: 200, codigo_postal: 20, localidad: 120, provincia: 120,
  expreso_preferido: 120, condicion_iva: 60,
}

export const MENSAJE_DOCUMENTO_REPETIDO = 'Ya existe un cliente con ese DNI/CUIT'

const CORREO_VALIDO = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

export function aFormulario(
  cliente: Cliente,
  empresas: string[] = [],
  cuentaWeb: EstadoCuentaWebFormulario = 'sin_cuenta',
): FormularioCliente {
  const texto = Object.fromEntries(CAMPOS_FICHA.map((campo) => [campo, cliente[campo] ?? '']))
  const descuento = cliente.descuento == null ? '' : String(cliente.descuento)
  return {
    ...texto, tipo: cliente.tipo, empresas, descuento, listaPrecioId: cliente.lista_precio_id ?? '', cuentaWeb, invitarCuentaWeb: true, aceptaCorreoMasivo: cliente.acepta_correo_masivo,
  } as FormularioCliente
}

// Los opcionales vacíos viajan como null (la base también los normaliza).
// `empresas` viaja aparte: no es columna de `clientes` (F-CLI-05).
export function aValores(
  formulario: FormularioCliente,
): Record<CampoFicha, string | null> & { tipo: TipoCliente; empresas: string[]; acepta_correo_masivo: boolean } {
  const texto = Object.fromEntries(
    CAMPOS_FICHA.map((campo) => {
      const valor = formulario[campo].trim()
      return [campo, campo === 'nombre' ? valor : valor === '' ? null : valor]
    }),
  ) as Record<CampoFicha, string | null>
  return { ...texto, tipo: formulario.tipo, empresas: formulario.empresas, acepta_correo_masivo: formulario.aceptaCorreoMasivo }
}

export const MENSAJE_DESCUENTO = 'Ingresá un porcentaje entre 0 y 100, con hasta 2 decimales.'

// Vacío = sin descuento (null). Inválido (fuera de 0..100, más de 2 decimales, no numérico): `undefined`.
export function parsearDescuento(texto: string): number | null | undefined {
  const limpio = texto.trim().replace(',', '.')
  if (limpio === '') return null
  if (!/^\d{1,3}(\.\d{1,2})?$/.test(limpio)) return undefined
  const valor = Number(limpio)
  return valor >= 0 && valor <= 100 ? valor : undefined
}

export function opcionesCuentaWeb(formulario: FormularioCliente): OpcionesCuentaWeb {
  return {
    estado: formulario.cuentaWeb,
    invitar: formulario.cuentaWeb === 'activa' && formulario.invitarCuentaWeb,
  }
}

export const MENSAJE_DOCUMENTO = 'Ingresá un DNI de 7 u 8 dígitos o un CUIT válido (11 dígitos, con o sin guiones).'

// DNI (7 u 8 dígitos, con o sin puntos) o CUIT/CUIL con dígito verificador. Vacío es válido: el documento es opcional.
export function esDocumentoValido(texto: string): boolean {
  const limpio = normalizarCuit(texto)
  if (/^\d{7,8}$/.test(limpio)) return true
  return validarCuit(texto).valido
}

// `documentoInicial`: el de la ficha al abrirla. Un documento viejo que no cumple el formato no bloquea guardar otros
// cambios; solo se valida si la persona lo toca.
export function validarCliente(formulario: FormularioCliente, { documentoInicial = '' }: { documentoInicial?: string } = {}): ErroresCliente {
  const errores: ErroresCliente = {}
  if (formulario.nombre.trim() === '') {
    errores.nombre = 'Ingresá el nombre o la razón social.'
  }
  if (parsearDescuento(formulario.descuento) === undefined) {
    errores.descuento = MENSAJE_DESCUENTO
  }
  const correo = formulario.correo.trim()
  if (correo !== '' && !CORREO_VALIDO.test(correo)) {
    errores.correo = 'Ingresá un correo con formato válido.'
  }
  const documento = formulario.documento.trim()
  if (documento !== '' && documento !== documentoInicial.trim() && !esDocumentoValido(documento)) {
    errores.documento = MENSAJE_DOCUMENTO
  }
  for (const campo of CAMPOS_FICHA) {
    if (!errores[campo] && formulario[campo].trim().length > LARGO_MAXIMO[campo]) {
      errores[campo] = `Máximo ${LARGO_MAXIMO[campo]} caracteres.`
    }
  }
  return errores
}

// La base responde 23514 «El DNI/CUIT no es válido…» si el documento no cumple (disparador de clientes): el error se marca
// en el campo, no como error general.
export function esDocumentoInvalido(error: unknown): boolean {
  const e = error as { code?: string; message?: string } | null
  return e?.code === '23514' && (e.message ?? '').includes('DNI/CUIT no es válido')
}

// 23505 sobre el índice único de documento (FR-016). PostgREST informa el código
// y el nombre de la restricción en el mensaje.
export function esDocumentoRepetido(error: unknown): boolean {
  if (typeof error !== 'object' || error === null) {
    return false
  }
  const { code, message } = error as { code?: unknown; message?: unknown }
  const texto = typeof message === 'string' ? message : ''
  return texto.includes('clientes_org_documento_uq') || (code === '23505' && texto.includes('documento'))
}

// El mensaje crudo de Postgres/PostgREST puede nombrar políticas, restricciones o
// columnas: al usuario va solo el texto en castellano y el detalle queda en consola.
export function mensajeDeError(error: unknown, porDefecto: string): string {
  console.error(porDefecto, error)
  // Un guardado a medias lleva su propio texto (ya en castellano y sin detalles de la base).
  if (error instanceof ErrorGuardadoParcial) return error.message
  return porDefecto
}

// El guardado falló y la lista de precios del cliente no quedó como estaba: la persona tiene que revisarla.
export class ErrorGuardadoParcial extends Error {
  constructor(mensaje: string) {
    super(mensaje)
    this.name = 'ErrorGuardadoParcial'
  }
}

// Fusión de clientes duplicados (F-CLI-18). Las RPC son solo del Administrador (la base lo impone) y operan
// en la organización de la sesión.
export type VistaPreviaCliente = {
  cliente_id: string
  numero: number
  nombre: string
  documentos: number
  cuentas_web_activas: number
  cuentas_web_total: number
  // F-CLI-21: lista de precios de cada ficha (null = sin lista). El que se conserva mantiene la suya; la del absorbido se descarta.
  lista_precio_id?: string | null
  lista_nombre?: string | null
}

export type ResumenFusion = {
  documentos_reasignados: number
  cuentas_reasignadas: number
  campanas_reasignadas: number
  cuentas_dadas_de_baja: number
}

export async function vistaPreviaFusion(conservarId: string, descartarId: string): Promise<VistaPreviaCliente[]> {
  const { data, error } = await supabaseClient.rpc('vista_previa_fusion_clientes', {
    p_conservar_id: conservarId,
    p_descartar_id: descartarId,
  })
  if (error) throw error
  return ((data ?? []) as VistaPreviaCliente[]).map((fila) => ({
    ...fila,
    documentos: Number(fila.documentos),
    cuentas_web_activas: Number(fila.cuentas_web_activas),
    cuentas_web_total: Number(fila.cuentas_web_total),
  }))
}

export async function fusionarClientes(conservarId: string, descartarId: string, cuentaWebDe: string | null): Promise<ResumenFusion> {
  const { data, error } = await supabaseClient.rpc('fusionar_clientes', {
    p_conservar_id: conservarId,
    p_descartar_id: descartarId,
    p_cuenta_web_de: cuentaWebDe,
  })
  if (error) throw error
  return data as ResumenFusion
}

// Las validaciones de la RPC (permiso, mismo cliente, archivado, cuenta web sin resolver…) ya vienen en
// castellano y sin identificadores: se muestran tal cual. Cualquier otro error va genérico.
const CODIGOS_DE_VALIDACION = ['42501', '22023', 'P0002', 'PT404']
export function mensajeDeFusion(error: unknown): string {
  if (typeof error === 'object' && error !== null) {
    const { code, message } = error as { code?: unknown; message?: unknown }
    if (typeof code === 'string' && CODIGOS_DE_VALIDACION.includes(code) && typeof message === 'string' && message.trim() !== '') {
      return message
    }
  }
  return mensajeDeError(error, 'No pudimos fusionar los clientes. No se cambió nada; probá de nuevo.')
}

export const hayCuentaWebParaResolver = (previa: VistaPreviaCliente[]): boolean =>
  previa.length === 2 && previa.every((cliente) => cliente.cuentas_web_activas > 0)
