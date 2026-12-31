// Validación y saneado de la foto de una opinión (F-OPI-22). Sin Deno ni Supabase: se prueba con `node --test` (imagen.test.ts).
// Solo se aceptan JPEG, PNG y WebP reconocidos por la FIRMA de bytes (nunca por la extensión ni el Content-Type que declara el
// cliente) y con estructura completa: un SVG, un GIF o un archivo con datos pegados al final (polyglot) se rechazan. Se quitan los
// metadatos que pueden traer la ubicación o texto libre: APP1 (EXIF/XMP), APP13 y comentarios en JPEG; eXIf, tEXt, iTXt, zTXt y tIME
// en PNG; EXIF y XMP en WebP. El servidor fija el nombre y el Content-Type; el cliente no decide ninguno.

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

// JPEG: SOI, segmentos con largo hasta SOS, y el resto (datos entropía) tal cual hasta un EOI que debe ser el último byte.
function sanearJpeg(bytes: Uint8Array): Uint8Array | null {
  if (bytes.length < 4 || bytes[bytes.length - 2] !== 0xff || bytes[bytes.length - 1] !== 0xd9) return null
  const partes: Uint8Array[] = [bytes.subarray(0, 2)]
  let pos = 2
  while (pos < bytes.length) {
    if (bytes[pos] !== 0xff) return null
    while (bytes[pos + 1] === 0xff) pos++ // relleno
    const marcador = bytes[pos + 1]
    if (marcador === undefined || marcador === 0x00 || marcador === 0xd8) return null
    if (marcador === 0xd9) return null // EOI antes del SOS: no hay imagen
    if (pos + 4 > bytes.length) return null
    const largo = (bytes[pos + 2] << 8) | bytes[pos + 3]
    if (largo < 2 || pos + 2 + largo > bytes.length) return null
    const fin = pos + 2 + largo
    const quitar = marcador === 0xe1 || marcador === 0xed || marcador === 0xfe
    if (!quitar) partes.push(bytes.subarray(pos, fin))
    pos = fin
    if (marcador === 0xda) { partes.push(bytes.subarray(pos)); return juntar(partes) }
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
