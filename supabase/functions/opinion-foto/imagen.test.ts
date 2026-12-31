// Pruebas de `imagen.ts`: firma de bytes, rechazo de SVG/GIF/polyglot, tope de lectura y quitado de EXIF/ubicación.
// Corre con `node --test` (`pnpm test:edge:opinion-foto`).
import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { crc32 } from 'node:zlib'
import { TOPE_BYTES, detectarTipo, leerConTope, validarYSanear } from './imagen.ts'
import { jpegConGps, jpegConOrientacionYGps, jpegConSegundaImagen, pngConGps, webpConGps, contiene } from './fixtures.ts'

const texto = (s: string) => new TextEncoder().encode(s)

describe('detectarTipo', () => {
  it('reconoce JPEG, PNG y WebP por su firma', () => {
    assert.equal(detectarTipo(jpegConGps()), 'jpg')
    assert.equal(detectarTipo(pngConGps()), 'png')
    assert.equal(detectarTipo(webpConGps()), 'webp')
  })
  it('no acepta SVG, GIF ni texto, aunque lo declaren como imagen', () => {
    assert.equal(detectarTipo(texto('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>')), null)
    assert.equal(detectarTipo(texto('GIF89a\x01\x00\x01\x00')), null)
    assert.equal(detectarTipo(texto('hola')), null)
    assert.equal(detectarTipo(new Uint8Array()), null)
  })
})

describe('validarYSanear', () => {
  it('JPEG: quita el EXIF con GPS y conserva el resto', () => {
    const entrada = jpegConGps()
    assert.ok(contiene(entrada, 'GPS-LATITUD-FALSA'))
    const r = validarYSanear(entrada)!
    assert.equal(r.tipo, 'jpg')
    assert.equal(r.contentType, 'image/jpeg')
    assert.equal(contiene(r.bytes, 'GPS-LATITUD-FALSA'), false)
    assert.equal(contiene(r.bytes, 'Exif'), false)
    assert.ok(contiene(r.bytes, 'JFIF'))
    assert.deepEqual([...r.bytes.slice(-2)], [0xff, 0xd9])
  })
  it('JPEG: conserva SOLO la orientación en un APP1 mínimo (sin GPS ni nada más)', () => {
    const entrada = jpegConOrientacionYGps(6)
    assert.ok(contiene(entrada, 'GPS-LATITUD-FALSA'))
    const r = validarYSanear(entrada)!
    assert.equal(contiene(r.bytes, 'GPS-LATITUD-FALSA'), false)
    const pos = Buffer.from(r.bytes).indexOf(Buffer.from('Exif\0\0', 'latin1'))
    assert.ok(pos > 0, 'queda un APP1 Exif')
    // Segmento mínimo: marcador, largo 34, «Exif\0\0», cabecera TIFF y UNA entrada Orientation = 6.
    assert.deepEqual([...r.bytes.slice(pos - 4, pos)], [0xff, 0xe1, 0x00, 0x22])
    assert.deepEqual([...r.bytes.slice(pos + 6, pos + 6 + 26)], [
      0x4d, 0x4d, 0x00, 0x2a, 0x00, 0x00, 0x00, 0x08, 0x00, 0x01,
      0x01, 0x12, 0x00, 0x03, 0x00, 0x00, 0x00, 0x01, 0x00, 0x06, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00])
    assert.equal(Buffer.from(r.bytes).indexOf(Buffer.from('Exif', 'latin1'), pos + 1), -1)
    assert.deepEqual([...r.bytes.slice(-2)], [0xff, 0xd9])
  })
  it('JPEG sin orientación válida: no queda ningún APP1', () => {
    assert.equal(contiene(validarYSanear(jpegConGps())!.bytes, 'Exif'), false)
    assert.equal(contiene(validarYSanear(jpegConOrientacionYGps(9))!.bytes, 'Exif'), false)
  })
  it('JPEG: trunca en el primer EOI real y descarta la segunda imagen (MPF) con su EXIF', () => {
    const entrada = jpegConSegundaImagen()
    assert.ok(contiene(entrada, '-SECUNDARIA'))
    const r = validarYSanear(entrada)!
    assert.equal(contiene(r.bytes, '-SECUNDARIA'), false)
    assert.equal(contiene(r.bytes, 'GPS-LATITUD-FALSA'), false)
    assert.deepEqual([...r.bytes.slice(-2)], [0xff, 0xd9])
    // Los FF00 y el reinicio FFD0 de los datos de entropía no cortan la imagen.
    assert.ok(Buffer.from(r.bytes).includes(Buffer.from([0x12, 0x34, 0xff, 0x00, 0x56, 0xff, 0xd0, 0x78, 0xff, 0xd9])))
  })
  it('PNG: quita eXIf y los textos y deja IHDR, datos e IEND', () => {
    const r = validarYSanear(pngConGps())!
    assert.equal(r.tipo, 'png')
    assert.equal(contiene(r.bytes, 'GPS-LATITUD-FALSA'), false)
    assert.equal(contiene(r.bytes, 'eXIf'), false)
    assert.equal(contiene(r.bytes, 'tEXt'), false)
    assert.ok(contiene(r.bytes, 'IHDR') && contiene(r.bytes, 'IDAT') && contiene(r.bytes, 'IEND'))
    // Los chunks que quedan conservan un CRC válido.
    const v = new DataView(r.bytes.buffer, r.bytes.byteOffset, r.bytes.byteLength)
    let pos = 8
    while (pos < r.bytes.length) {
      const largo = v.getUint32(pos)
      assert.equal(v.getUint32(pos + 8 + largo), crc32(r.bytes.subarray(pos + 4, pos + 8 + largo)))
      pos += 12 + largo
    }
  })
  it('WebP: quita EXIF y XMP, apaga sus banderas y corrige el tamaño RIFF', () => {
    const entrada = webpConGps()
    assert.ok(contiene(entrada, 'GPS-LATITUD-FALSA'))
    const r = validarYSanear(entrada)!
    assert.equal(r.tipo, 'webp')
    assert.equal(contiene(r.bytes, 'GPS-LATITUD-FALSA'), false)
    assert.equal(contiene(r.bytes, 'EXIF'), false)
    assert.equal(contiene(r.bytes, 'XMP '), false)
    const v = new DataView(r.bytes.buffer, r.bytes.byteOffset, r.bytes.byteLength)
    assert.equal(v.getUint32(4, true) + 8, r.bytes.length)
    assert.equal(r.bytes[20] & 0x0c, 0)
  })
  it('rechaza un JPEG con datos pegados después del final (polyglot)', () => {
    const j = jpegConGps()
    const conCola = new Uint8Array(j.length + 20)
    conCola.set(j)
    conCola.set(texto('<svg onload="x()"/>'), j.length)
    assert.equal(validarYSanear(conCola), null)
  })
  it('rechaza un PNG con datos después del IEND y un WebP con cola', () => {
    const p = pngConGps()
    const pConCola = new Uint8Array(p.length + 4); pConCola.set(p); pConCola.set(texto('<svg'), p.length)
    assert.equal(validarYSanear(pConCola), null)
    const w = webpConGps()
    const wConCola = new Uint8Array(w.length + 4); wConCola.set(w); wConCola.set(texto('<svg'), w.length)
    assert.equal(validarYSanear(wConCola), null)
  })
  it('rechaza archivos truncados o con largos inconsistentes', () => {
    assert.equal(validarYSanear(jpegConGps().slice(0, 30)), null)
    assert.equal(validarYSanear(pngConGps().slice(0, 40)), null)
    assert.equal(validarYSanear(webpConGps().slice(0, 40)), null)
    assert.equal(validarYSanear(new Uint8Array([0xff, 0xd8, 0xff])), null)
  })
  it('rechaza un SVG o un GIF con firma falsa de imagen en el nombre', () => {
    assert.equal(validarYSanear(texto('<svg xmlns="http://www.w3.org/2000/svg"/>')), null)
    assert.equal(validarYSanear(texto('GIF89a')), null)
  })
  it('rechaza más del tope', () => {
    const grande = new Uint8Array(TOPE_BYTES + 1)
    grande.set([0xff, 0xd8, 0xff])
    assert.equal(validarYSanear(grande), null)
  })
})

describe('leerConTope', () => {
  const flujo = (trozos: Uint8Array[], visto: { cancelado: boolean; leidos: number }) => {
    let i = 0
    return new ReadableStream<Uint8Array>({
      pull(c) {
        if (i >= trozos.length) return c.close()
        visto.leidos++
        c.enqueue(trozos[i++])
      },
      cancel() { visto.cancelado = true },
    })
  }
  it('junta el cuerpo cuando entra en el tope', async () => {
    const visto = { cancelado: false, leidos: 0 }
    const r = await leerConTope(flujo([new Uint8Array([1, 2]), new Uint8Array([3])], visto), 10)
    assert.deepEqual([...r!], [1, 2, 3])
  })
  it('corta el flujo apenas supera el tope, sin leer el resto', async () => {
    const visto = { cancelado: false, leidos: 0 }
    const trozos = Array.from({ length: 50 }, () => new Uint8Array(100))
    const r = await leerConTope(flujo(trozos, visto), 250)
    assert.equal(r, null)
    assert.equal(visto.cancelado, true)
    assert.ok(visto.leidos < 50)
  })
  it('sin cuerpo devuelve null', async () => {
    assert.equal(await leerConTope(null), null)
  })
})
