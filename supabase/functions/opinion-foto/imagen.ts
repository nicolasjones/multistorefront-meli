// Validación y saneado de la foto de una opinión (F-OPI-22). Sin Deno ni Supabase: se prueba con `node --test` (imagen.test.ts).
// Solo se aceptan JPEG, PNG y WebP reconocidos por la FIRMA de bytes (nunca por la extensión ni el Content-Type que declara el
// cliente) y con estructura completa; un SVG, un GIF o un RIFF que no es WebP se rechazan. El servidor fija el nombre y el Content-Type;
// el cliente no decide ninguno. Se quitan los metadatos que pueden traer la ubicación o texto libre:
//  - JPEG: lista de permitidos (ver `clasificarSegmento`): se conservan los segmentos estructurales, APP0 JFIF mínimo y APP14 Adobe, más
//    un APP1 mínimo con la Orientation; se descartan los demás APPn (también APP2/ICC) y los comentarios. Todo lo posterior al primer
//    EOI se descarta siempre.
//  - PNG: se quitan eXIf, tEXt, iTXt, zTXt y tIME; los datos pegados tras IEND se rechazan.
//  - WebP: se quitan EXIF y XMP; los datos pegados al final se rechazan.

export const TOPE_BYTES = 5 * 1024 * 1024

export type TipoImagen = 'jpg' | 'png' | 'webp'
export const CONTENT_TYPE: Record<TipoImagen, string> = { jpg: 'image/jpeg', png: 'image/png', webp: 'image/webp' }
export const EXTENSIONES: TipoImagen[] = ['jpg', 'png', 'webp']

const PNG_FIRMA = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]

function empieza(bytes: Uint8Array, firma: number[], desde = 0): boolean {
  return bytes.length >= desde + firma.length && firma.every((b, i) => bytes[desde + i] === b)
}

const ascii = (bytes: Uint8Array, desde: number, largo: number) => String.fromCharCode(...bytes.subarray(desde, desde + largo))

export function detectarTipo(bytes: Uint8Array): TipoImagen | null {
  if (empieza(bytes, [0xff, 0xd8, 0xff])) return 'jpg'
  if (empieza(bytes, PNG_FIRMA)) return 'png'
  if (bytes.length >= 12 && ascii(bytes, 0, 4) === 'RIFF' && ascii(bytes, 8, 4) === 'WEBP') return 'webp'
  return null
}

function juntar(partes: Uint8Array[]): Uint8Array {
  const salida = new Uint8Array(partes.reduce((n, p) => n + p.length, 0))
  let pos = 0
  for (const p of partes) { salida.set(p, pos); pos += p.length }
  return salida
}

// Orientación EXIF (1-8) leída del APP1 original, o null. Solo se lee ese tag: del resto del EXIF no se conserva nada.
function orientacionExif(datos: Uint8Array): number | null {
  // datos = contenido del segmento sin marcador ni largo: «Exif\0\0» + cabecera TIFF.
  if (datos.length < 14 || ascii(datos, 0, 4) !== 'Exif' || datos[4] !== 0 || datos[5] !== 0) return null
  const tiff = datos.subarray(6)
  const little = tiff[0] === 0x49 && tiff[1] === 0x49
  if (!little && !(tiff[0] === 0x4d && tiff[1] === 0x4d)) return null
  const v = new DataView(tiff.buffer, tiff.byteOffset, tiff.byteLength)
  if (v.getUint16(2, little) !== 0x002a) return null
  const ifd = v.getUint32(4, little)
  if (ifd < 8 || ifd + 2 > tiff.length) return null
  const entradas = v.getUint16(ifd, little)
  for (let i = 0; i < entradas; i++) {
    const e = ifd + 2 + i * 12
    if (e + 12 > tiff.length) return null
    if (v.getUint16(e, little) !== 0x0112) continue
    if (v.getUint16(e + 2, little) !== 3 || v.getUint32(e + 4, little) !== 1) return null
    const o = v.getUint16(e + 8, little)
    return o >= 1 && o <= 8 ? o : null
  }
  return null
}

// APP1 Exif mínimo (big-endian) con SOLO el tag Orientation: sin GPS, fecha, modelo ni miniatura.
function app1Orientacion(orientacion: number): Uint8Array {
  const datos = new Uint8Array([
    0x45, 0x78, 0x69, 0x66, 0x00, 0x00, // «Exif\0\0»
    0x4d, 0x4d, 0x00, 0x2a, 0x00, 0x00, 0x00, 0x08, // cabecera TIFF, IFD0 en el offset 8
    0x00, 0x01, // una entrada
    0x01, 0x12, 0x00, 0x03, 0x00, 0x00, 0x00, 0x01, 0x00, orientacion, 0x00, 0x00, // Orientation, SHORT, 1 valor
    0x00, 0x00, 0x00, 0x00, // sin IFD siguiente
  ])
  const largo = datos.length + 2
  return juntar([new Uint8Array([0xff, 0xe1, largo >> 8, largo & 0xff]), datos])
}

const empiezaCon = (datos: Uint8Array, texto: string) => datos.length >= texto.length && ascii(datos, 0, texto.length) === texto

const ESTRUCTURALES = new Set([
  0xc0, 0xc1, 0xc2, 0xc3, 0xc5, 0xc6, 0xc7, 0xc9, 0xca, 0xcb, 0xcd, 0xce, 0xcf, // SOFn
  0xc4, 0xcc, 0xdb, 0xdd, 0xdc, 0xda, // DHT, DAC, DQT, DRI, DNL, SOS
])

// Lista de permitidos ESTRICTA. Estructurales (SOFn, DHT, DAC, DQT, DRI, DNL, SOS): se conservan, con el largo fijo validado donde
// corresponde (DRI y DNL = 4, SOS = 6 + 2·Ns, SOF = 8 + 3·Nf); sus cuerpos y los datos de entropía no se inspeccionan. De los de
// aplicación solo sobreviven APP0 JFIF de 16 bytes de segmento sin miniatura y APP14 Adobe de largo exacto; el resto de los APPn
// (incluido APP2/ICC: su cuerpo es opaco y sin tope), los COM y los JPGn (F0-FD) se descartan por su largo. Cualquier otro marcador
// (reservados 02-BF, hierárquicos, JPG extendido) rechaza el archivo.
function clasificarSegmento(marcador: number, datos: Uint8Array): 'conservar' | 'descartar' | 'rechazar' {
  if (ESTRUCTURALES.has(marcador)) return largoEstructuralValido(marcador, datos) ? 'conservar' : 'rechazar'
  if (marcador === 0xe0) return empiezaCon(datos, 'JFIF\0') && datos.length === 14 && datos[12] === 0 && datos[13] === 0 ? 'conservar' : 'descartar'
  if (marcador === 0xee) return empiezaCon(datos, 'Adobe') && datos.length === 12 ? 'conservar' : 'descartar'
  if ((marcador >= 0xe0 && marcador <= 0xef) || marcador === 0xfe || (marcador >= 0xf0 && marcador <= 0xfd)) return 'descartar'
  return 'rechazar'
}

// `datos` no incluye el campo de largo de 2 bytes: DRI/DNL = 2, SOS = 4 + 2·Ns (Ns 1..4), SOF = 6 + 3·Nf.
function largoEstructuralValido(marcador: number, datos: Uint8Array): boolean {
  if (marcador === 0xdd || marcador === 0xdc) return datos.length === 2
  if (marcador === 0xda) return datos.length >= 1 && datos[0] >= 1 && datos[0] <= 4 && datos.length === 4 + 2 * datos[0]
  if (marcador >= 0xc0 && marcador <= 0xcf && marcador !== 0xc4 && marcador !== 0xcc) return datos.length >= 6 && datos.length === 6 + 3 * datos[5]
  return true
}

// JPEG: SOI, segmentos con largo (lista de permitidos) y datos de entropía hasta el PRIMER EOI real (FFD9 fuera de datos con relleno
// FF00, de los marcadores de reinicio FFD0-FFD7 y del interior de los segmentos entre scans). Todo lo posterior al EOI se descarta
// siempre (segunda imagen MPF, trailers Samsung SEF, Motion Photo con video pegado). De los metadatos solo sobrevive la Orientation,
// reescrita en un APP1 mínimo. Se rechaza: marcadores desconocidos o reservados, EOI antes de cualquier scan, SOI dentro del archivo, largos fuera de rango y marcadores sin largo.
function sanearJpeg(bytes: Uint8Array): Uint8Array | null {
  if (bytes.length < 4) return null
  const partes: Uint8Array[] = [bytes.subarray(0, 2)]
  let orientacion: number | null = null
  let lugarExif = -1 // posición en `partes` donde va el APP1 mínimo (donde estaba el primer Exif de la cabecera)
  let hayScan = false
  let enEntropia = false
  let desde = 0 // inicio del trozo de entropía pendiente de copiar
  let pos = 2
  while (pos < bytes.length) {
    if (enEntropia) {
      let i = pos
      while (i < bytes.length && bytes[i] !== 0xff) i++
      if (i + 1 >= bytes.length) return null
      const m = bytes[i + 1]
      if (m === 0xff) { pos = i + 1; continue }
      if (m === 0x00 || (m >= 0xd0 && m <= 0xd7)) { pos = i + 2; continue }
      partes.push(bytes.subarray(desde, i))
      enEntropia = false
      pos = i // un marcador real: lo procesa el tramo siguiente
    }
    if (bytes[pos] !== 0xff) return null
    while (bytes[pos + 1] === 0xff) pos++ // relleno
    const marcador = bytes[pos + 1]
    if (marcador === undefined || marcador === 0x00 || marcador === 0xd8 || marcador === 0x01 || (marcador >= 0xd0 && marcador <= 0xd7)) return null
    if (marcador === 0xd9) {
      if (!hayScan) return null // EOI antes de cualquier scan: no hay imagen
      partes.push(new Uint8Array([0xff, 0xd9]))
      if (orientacion !== null) partes.splice(lugarExif, 0, app1Orientacion(orientacion))
      return juntar(partes)
    }
    if (pos + 4 > bytes.length) return null
    const largo = (bytes[pos + 2] << 8) | bytes[pos + 3]
    if (largo < 2 || pos + 2 + largo > bytes.length) return null
    const fin = pos + 2 + largo
    const datos = bytes.subarray(pos + 4, fin)
    if (marcador === 0xe1 && !hayScan && orientacion === null) {
      const o = orientacionExif(datos)
      if (o !== null) { orientacion = o; lugarExif = partes.length }
    }
    const destino = clasificarSegmento(marcador, datos)
    if (destino === 'rechazar') return null
    if (destino === 'conservar') partes.push(bytes.subarray(pos, fin))
    pos = fin
    if (marcador === 0xda) { hayScan = true; enEntropia = true; desde = pos }
  }
  return null
}

const CHUNKS_PNG_FUERA = new Set(['eXIf', 'tEXt', 'iTXt', 'zTXt', 'tIME'])

function sanearPng(bytes: Uint8Array): Uint8Array | null {
  const vista = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  const partes: Uint8Array[] = [bytes.subarray(0, 8)]
  let pos = 8
  let primero = true
  while (pos + 12 <= bytes.length) {
    const largo = vista.getUint32(pos)
    const fin = pos + 12 + largo
    if (fin > bytes.length) return null
    const tipo = ascii(bytes, pos + 4, 4)
    if (primero && tipo !== 'IHDR') return null
    primero = false
    if (!CHUNKS_PNG_FUERA.has(tipo)) partes.push(bytes.subarray(pos, fin))
    pos = fin
    if (tipo === 'IEND') return pos === bytes.length ? juntar(partes) : null
  }
  return null
}

function sanearWebp(bytes: Uint8Array): Uint8Array | null {
  const vista = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  if (vista.getUint32(4, true) + 8 !== bytes.length) return null
  const partes: Uint8Array[] = []
  let pos = 12
  let hayImagen = false
  while (pos + 8 <= bytes.length) {
    const tipo = ascii(bytes, pos, 4)
    const largo = vista.getUint32(pos + 4, true)
    const fin = pos + 8 + largo + (largo % 2)
    if (fin > bytes.length) return null
    if (tipo === 'VP8 ' || tipo === 'VP8L' || tipo === 'ANMF') hayImagen = true
    if (tipo === 'EXIF' || tipo === 'XMP ') { pos = fin; continue }
    const trozo = bytes.slice(pos, fin)
    if (tipo === 'VP8X' && largo >= 10) trozo[8] &= ~(0x08 | 0x04) // sin banderas de EXIF ni XMP
    partes.push(trozo)
    pos = fin
  }
  if (pos !== bytes.length || !hayImagen) return null
  const cuerpo = juntar(partes)
  const salida = new Uint8Array(12 + cuerpo.length)
  salida.set(bytes.subarray(0, 12), 0)
  new DataView(salida.buffer).setUint32(4, 4 + cuerpo.length, true)
  salida.set(cuerpo, 12)
  return salida
}

export type ImagenValida = { tipo: TipoImagen; bytes: Uint8Array; contentType: string }

/** Valida la firma y la estructura y devuelve la imagen sin metadatos, o null si no es un JPEG/PNG/WebP íntegro. */
export function validarYSanear(bytes: Uint8Array): ImagenValida | null {
  if (bytes.length === 0 || bytes.length > TOPE_BYTES) return null
  const tipo = detectarTipo(bytes)
  if (!tipo) return null
  let limpia: Uint8Array | null = null
  try {
    limpia = tipo === 'jpg' ? sanearJpeg(bytes) : tipo === 'png' ? sanearPng(bytes) : sanearWebp(bytes)
  } catch {
    return null
  }
  return limpia ? { tipo, bytes: limpia, contentType: CONTENT_TYPE[tipo] } : null
}

/** Lee el cuerpo con tope y corta el flujo apenas lo supera. null = excede el tope (o no hay cuerpo). */
export async function leerConTope(cuerpo: ReadableStream<Uint8Array> | null, tope = TOPE_BYTES): Promise<Uint8Array | null> {
  if (!cuerpo) return null
  const lector = cuerpo.getReader()
  const partes: Uint8Array[] = []
  let total = 0
  try {
    for (;;) {
      const { done, value } = await lector.read()
      if (done) break
      total += value.length
      if (total > tope) { await lector.cancel().catch(() => {}); return null }
      partes.push(value)
    }
  } finally {
    lector.releaseLock?.()
  }
  return juntar(partes)
}
