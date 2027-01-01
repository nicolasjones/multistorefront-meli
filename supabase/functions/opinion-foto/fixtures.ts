// Archivos de prueba armados en el momento (sin binarios en el repo), con una «ubicación» falsa para comprobar que se quita.
import { crc32 } from 'node:zlib'

const enc = new TextEncoder()
export const GPS = 'GPS-LATITUD-FALSA'

export function contiene(bytes: Uint8Array, texto: string): boolean {
  return Buffer.from(bytes).includes(Buffer.from(texto, 'latin1'))
}

export function unir(...partes: Uint8Array[]): Uint8Array {
  const s = new Uint8Array(partes.reduce((n, p) => n + p.length, 0))
  let pos = 0
  for (const p of partes) { s.set(p, pos); pos += p.length }
  return s
}

export function segmentoJpeg(marcador: number, datos: Uint8Array): Uint8Array {
  const largo = datos.length + 2
  return unir(new Uint8Array([0xff, marcador, largo >> 8, largo & 0xff]), datos)
}

export function jpegConGps(): Uint8Array {
  return unir(
    new Uint8Array([0xff, 0xd8]),
    segmentoJpeg(0xe0, enc.encode('JFIF\0\x01\x01\0\0\x01\0\x01\0\0')),
    segmentoJpeg(0xe1, enc.encode(`Exif\0\0${GPS}`)),
    segmentoJpeg(0xe1, enc.encode(`http://ns.adobe.com/xap/1.0/\0${GPS}`)),
    segmentoJpeg(0xfe, enc.encode(`comentario ${GPS}`)),
    segmentoJpeg(0xdb, new Uint8Array(65)),
    segmentoJpeg(0xda, new Uint8Array([1, 1, 0, 0, 63, 0])),
    new Uint8Array([0x12, 0x34, 0xff, 0x00, 0x56]),
    new Uint8Array([0xff, 0xd9]),
  )
}

function chunkPng(tipo: string, datos: Uint8Array): Uint8Array {
  const cuerpo = unir(enc.encode(tipo), datos)
  const largo = new Uint8Array(4)
  new DataView(largo.buffer).setUint32(0, datos.length)
  const crc = new Uint8Array(4)
  new DataView(crc.buffer).setUint32(0, crc32(cuerpo))
  return unir(largo, cuerpo, crc)
}

export function pngConGps(): Uint8Array {
  const ihdr = new Uint8Array(13)
  new DataView(ihdr.buffer).setUint32(0, 1)
  new DataView(ihdr.buffer).setUint32(4, 1)
  ihdr.set([8, 2, 0, 0, 0], 8)
  return unir(
    new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunkPng('IHDR', ihdr),
    chunkPng('eXIf', enc.encode(GPS)),
    chunkPng('tEXt', enc.encode(`Comment\0${GPS}`)),
    chunkPng('iTXt', enc.encode(`XML:com.adobe.xmp\0\0\0\0\0${GPS}`)),
    chunkPng('IDAT', new Uint8Array([0x78, 0x9c, 0x63, 0x60, 0x00, 0x00, 0x00, 0x04, 0x00, 0x01])),
    chunkPng('IEND', new Uint8Array()),
  )
}

function chunkWebp(tipo: string, datos: Uint8Array): Uint8Array {
  const cab = new Uint8Array(8)
  cab.set(enc.encode(tipo), 0)
  new DataView(cab.buffer).setUint32(4, datos.length, true)
  return unir(cab, datos, new Uint8Array(datos.length % 2))
}

export function webpConGps(): Uint8Array {
  const vp8x = new Uint8Array(10)
  vp8x[0] = 0x08 | 0x04 | 0x10 // EXIF + XMP + alfa
  const cuerpo = unir(
    enc.encode('WEBP'),
    chunkWebp('VP8X', vp8x),
    chunkWebp('VP8L', new Uint8Array([0x2f, 0, 0, 0, 0, 0, 0])),
    chunkWebp('EXIF', enc.encode(GPS)),
    chunkWebp('XMP ', enc.encode(`<x:xmpmeta>${GPS}</x:xmpmeta>`)),
  )
  const riff = new Uint8Array(8)
  riff.set(enc.encode('RIFF'), 0)
  new DataView(riff.buffer).setUint32(4, cuerpo.length, true)
  return unir(riff, cuerpo)
}

function exifOrientacionYGps(orientacion: number): Uint8Array {
  // «Exif\0\0» + TIFF little-endian con Orientation y un tag de GPS (0x8825) con la «ubicación» falsa a continuación.
  const e = enc.encode(`Exif\0\0II*\0\x08\0\0\0\x02\0`)
  const entradas = new Uint8Array([
    0x12, 0x01, 0x03, 0x00, 0x01, 0x00, 0x00, 0x00, orientacion, 0x00, 0x00, 0x00,
    0x25, 0x88, 0x04, 0x00, 0x01, 0x00, 0x00, 0x00, 0x26, 0x00, 0x00, 0x00,
  ])
  return unir(e, entradas, new Uint8Array(4), enc.encode(GPS))
}

/** JPEG con Orientation (en un EXIF que además trae GPS), listo para comprobar que solo sobrevive la orientación. */
export function jpegConOrientacionYGps(orientacion = 6): Uint8Array {
  return unir(
    new Uint8Array([0xff, 0xd8]),
    segmentoJpeg(0xe0, enc.encode('JFIF\0\x01\x01\0\0\x01\0\x01\0\0')),
    segmentoJpeg(0xe1, exifOrientacionYGps(orientacion)),
    segmentoJpeg(0xdb, new Uint8Array(65)),
    segmentoJpeg(0xda, new Uint8Array([1, 1, 0, 0, 63, 0])),
    new Uint8Array([0x12, 0x34, 0xff, 0x00, 0x56, 0xff, 0xd0, 0x78]),
    new Uint8Array([0xff, 0xd9]),
  )
}

/** JPEG válido con una segunda imagen (MPF) pegada tras el primer EOI, con su propio EXIF y GPS. */
export function jpegConSegundaImagen(): Uint8Array {
  return unir(
    jpegConOrientacionYGps(1),
    new Uint8Array([0xff, 0xd8]),
    segmentoJpeg(0xe1, enc.encode(`Exif\0\0${GPS}-SECUNDARIA`)),
    segmentoJpeg(0xda, new Uint8Array([1, 1, 0, 0, 63, 0])),
    new Uint8Array([0x01, 0x02]),
    new Uint8Array([0xff, 0xd9]),
  )
}

const SOI = new Uint8Array([0xff, 0xd8])
const EOI = new Uint8Array([0xff, 0xd9])
const SOS = () => segmentoJpeg(0xda, new Uint8Array([1, 1, 0, 0, 63, 0]))
export const textoJpeg = (t: string) => enc.encode(t)

/** SOI + las partes dadas + EOI (las partes ya traen sus marcadores). */
export function armarJpeg(...partes: Uint8Array[]): Uint8Array {
  return unir(SOI, ...partes, EOI)
}

/** JPEG progresivo: dos scans, con un DHT entre ellos cuyos datos contienen FF D9 (no es un EOI) y APP1/COM con GPS entre scans. */
export function jpegProgresivoConSegmentosEntreScans(): Uint8Array {
  return armarJpeg(
    segmentoJpeg(0xdb, new Uint8Array(65)),
    SOS(), new Uint8Array([0x11, 0x22, 0xff, 0x00]),
    segmentoJpeg(0xc4, new Uint8Array([0x00, 0xff, 0xd9, 0x01, 0x02])),
    segmentoJpeg(0xe1, enc.encode(`Exif\0\0${GPS}-ENTRE`)),
    segmentoJpeg(0xfe, enc.encode(`comentario ${GPS}-ENTRE`)),
    SOS(), new Uint8Array([0x33, 0x44, 0xff, 0xd3, 0x55]),
  )
}

/** JPEG con EXIF big-endian (MM) que trae Orientation y un tag de GPS. */
export function jpegConExifBigEndian(orientacion = 3): Uint8Array {
  const exif = unir(
    enc.encode('Exif\0\0MM\0*\0\0\0\x08\0\x02'),
    new Uint8Array([0x01, 0x12, 0x00, 0x03, 0x00, 0x00, 0x00, 0x01, 0x00, orientacion, 0x00, 0x00]),
    new Uint8Array([0x88, 0x25, 0x00, 0x04, 0x00, 0x00, 0x00, 0x01, 0x00, 0x00, 0x00, 0x26]),
    new Uint8Array(4), enc.encode(GPS),
  )
  return armarJpeg(segmentoJpeg(0xe1, exif), segmentoJpeg(0xdb, new Uint8Array(65)), SOS(), new Uint8Array([0x12, 0x34]))
}
