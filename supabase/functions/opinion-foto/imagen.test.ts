// Pruebas de `imagen.ts`: firma de bytes, rechazo de SVG/GIF/polyglot, tope de lectura y quitado de EXIF/ubicación.
// Corre con `node --test` (`pnpm test:edge:opinion-foto`).
import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { crc32 } from 'node:zlib'
import { TOPE_BYTES, detectarTipo, leerConTope, validarYSanear } from './imagen.ts'
import { armarJpeg, jpegConExifBigEndian, jpegProgresivoConSegmentosEntreScans, segmentoJpeg, textoJpeg, unir, jpegConGps, jpegConOrientacionYGps, jpegConSegundaImagen, pngConGps, webpConGps, contiene } from './fixtures.ts'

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
  it('JPEG con datos pegados después del primer EOI: se acepta y se trunca sin los bytes posteriores', () => {
    const j = jpegConGps()
    const conCola = new Uint8Array(j.length + 20)
    conCola.set(j)
    conCola.set(texto('<svg onload="x()"/>'), j.length)
    const r = validarYSanear(conCola)!
    assert.equal(contiene(r.bytes, '<svg'), false)
    assert.equal(r.bytes.length, validarYSanear(j)!.bytes.length)
    assert.deepEqual([...r.bytes.slice(-2)], [0xff, 0xd9])
  })
  it('JPEG: APP2 (ICC o no), APP3, APP12 y COM con texto o ubicación falsa no sobreviven (lista de permitidos)', () => {
    const entrada = armarJpeg(
      segmentoJpeg(0xe0, textoJpeg('JFIF\0\x01\x01\0\0\x01\0\x01\0\0')),
      segmentoJpeg(0xe3, textoJpeg(`meta ${'GPS-APP3'}`)),
      segmentoJpeg(0xec, textoJpeg(`Ducky ${'GPS-APP12'}`)),
      segmentoJpeg(0xe0, textoJpeg('JFXX\0\x10GPS-JFXX')),
      segmentoJpeg(0xe2, textoJpeg('ICC_PROFILE\0\x01\x01perfil')),
      segmentoJpeg(0xe2, textoJpeg('MPF\0GPS-MPF')),
      segmentoJpeg(0xee, textoJpeg('Adobe\0\x64\0\0\0\0\x01')),
      segmentoJpeg(0xfe, textoJpeg('GPS-COM')),
      segmentoJpeg(0xdb, new Uint8Array(65)),
      segmentoJpeg(0xda, new Uint8Array([1, 1, 0, 0, 63, 0])), new Uint8Array([0x12, 0x34]),
    )
    const r = validarYSanear(entrada)!
    for (const x of ['GPS-APP3', 'GPS-APP12', 'GPS-JFXX', 'GPS-MPF', 'GPS-COM']) assert.equal(contiene(r.bytes, x), false, x)
    for (const x of ['JFIF', 'Adobe']) assert.ok(contiene(r.bytes, x), x)
    assert.equal(contiene(r.bytes, 'ICC_PROFILE'), false)
  })
  describe('lista de permitidos estricta', () => {
    const dqt = segmentoJpeg(0xdb, new Uint8Array(65))
    const sos = segmentoJpeg(0xda, new Uint8Array([1, 1, 0, 0, 63, 0]))
    const con = (...extra: Uint8Array[]) => armarJpeg(...extra, dqt, sos, new Uint8Array([0x12, 0x34]))
    const jfif = 'JFIF\0\x01\x01\0\0\x01\0\x01\0\0'
    it('APP0 con otro identificador o con texto/GPS no sobrevive', () => {
      const r = validarYSanear(con(segmentoJpeg(0xe0, textoJpeg('GPS-APP0-OTRO\0\x01')), segmentoJpeg(0xe0, textoJpeg(`${jfif}GPS-APP0-COLA`))))!
      assert.equal(contiene(r.bytes, 'GPS-APP0'), false)
      assert.equal(contiene(r.bytes, 'JFIF'), false)
    })
    it('APP0 JFIF con miniatura no sobrevive y uno sin miniatura sí', () => {
      const conMiniatura = 'JFIF\0\x01\x01\0\0\x01\0\x01\x01\x01GPS-THUMB'
      assert.equal(contiene(validarYSanear(con(segmentoJpeg(0xe0, textoJpeg(conMiniatura))))!.bytes, 'JFIF'), false)
      assert.equal(contiene(validarYSanear(con(segmentoJpeg(0xe0, textoJpeg(`${jfif}`))))!.bytes, 'JFIF'), true)
    })
    it('APP14 Adobe largo, con bytes extra, no sobrevive; el exacto sí', () => {
      const largo = validarYSanear(con(segmentoJpeg(0xee, textoJpeg('Adobe\0\x64\0\0\0\0\x01GPS-ADOBE'))))!
      assert.equal(contiene(largo.bytes, 'Adobe'), false)
      assert.equal(contiene(largo.bytes, 'GPS-ADOBE'), false)
      assert.equal(contiene(validarYSanear(con(segmentoJpeg(0xee, textoJpeg('Adobe\0\x64\0\0\0\0\x01'))))!.bytes, 'Adobe'), true)
    })
    it('APP2 con perfil ICC se descarta, igual que cualquier otro APP2', () => {
      const r = validarYSanear(con(segmentoJpeg(0xe2, textoJpeg('ICC_PROFILE\0\x01\x01perfil')), segmentoJpeg(0xe2, textoJpeg('FPXR\0GPS-APP2'))))!
      assert.equal(contiene(r.bytes, 'ICC_PROFILE'), false)
      assert.equal(contiene(r.bytes, 'GPS-APP2'), false)
    })
    it('APP0 JFIF de exactamente 14 bytes de datos con miniatura declarada (x o y distinto de 0) no sobrevive', () => {
      for (const [x, y] of [[1, 0], [0, 1], [2, 3]]) {
        const datos = unir(textoJpeg('JFIF\0\x01\x01\0\0\x01\0\x01'), new Uint8Array([x, y]))
        assert.equal(datos.length, 14)
        assert.equal(contiene(validarYSanear(con(segmentoJpeg(0xe0, datos)))!.bytes, 'JFIF'), false, `${x},${y}`)
      }
    })
    it('largos fijos: DRI, DNL, SOS y SOF con largo que no cuadra rechazan el archivo; bien formados pasan', () => {
      const sof = (nf: number, extra = 0) => segmentoJpeg(0xc0, unir(new Uint8Array([8, 0, 1, 0, 1, nf]), new Uint8Array(3 * nf + extra)))
      assert.ok(validarYSanear(armarJpeg(sof(1), dqt, sos, new Uint8Array([1, 2]))))
      assert.equal(validarYSanear(armarJpeg(sof(1, 1), sos, new Uint8Array([1, 2]))), null, 'SOF con bytes de más')
      assert.equal(validarYSanear(armarJpeg(sof(3).subarray(0, sof(3).length - 1), sos)), null, 'SOF truncado')
      assert.ok(validarYSanear(con(segmentoJpeg(0xdd, new Uint8Array([0, 4])))))
      assert.equal(validarYSanear(con(segmentoJpeg(0xdd, new Uint8Array([0, 4, 0])))), null, 'DRI largo')
      assert.equal(validarYSanear(con(segmentoJpeg(0xdd, new Uint8Array([0])))), null, 'DRI corto')
      assert.ok(validarYSanear(con(segmentoJpeg(0xdc, new Uint8Array([0, 8])))))
      assert.equal(validarYSanear(con(segmentoJpeg(0xdc, new Uint8Array([0, 8, 0, 0])))), null, 'DNL largo')
      assert.equal(validarYSanear(armarJpeg(dqt, segmentoJpeg(0xda, new Uint8Array([2, 1, 0, 0, 63, 0])), new Uint8Array([1]))), null, 'SOS con Ns=2 y datos de Ns=1')
      assert.equal(validarYSanear(armarJpeg(dqt, segmentoJpeg(0xda, new Uint8Array([0, 0, 63, 0])), new Uint8Array([1]))), null, 'SOS con Ns=0')
      assert.equal(validarYSanear(armarJpeg(dqt, segmentoJpeg(0xda, new Uint8Array([5, 1, 0, 2, 0, 3, 0, 4, 0, 5, 0, 0, 63, 0])), new Uint8Array([1]))), null, 'SOS con Ns=5')
      assert.ok(validarYSanear(armarJpeg(dqt, segmentoJpeg(0xda, new Uint8Array([2, 1, 0, 2, 0, 0, 63, 0])), new Uint8Array([1]))), 'SOS con Ns=2 bien formado')
    })
    it('acepta un SOFn lossless (C3) y DNL/DAC bien formados', () => {
      const sofLossless = segmentoJpeg(0xc3, new Uint8Array([8, 0, 1, 0, 1, 1, 1, 0x11, 0]))
      const r = validarYSanear(armarJpeg(sofLossless, segmentoJpeg(0xcc, new Uint8Array([0x00, 0x01])), segmentoJpeg(0xdc, new Uint8Array([0, 8])), sos, new Uint8Array([1, 2])))
      assert.ok(r)
    })
    it('TEM (01), RSTn (D0-D7) fuera de la entropía, DHP (DE) y EXP (DF) rechazan el archivo', () => {
      assert.equal(validarYSanear(con(new Uint8Array([0xff, 0x01]))), null, 'TEM')
      for (let m = 0xd0; m <= 0xd7; m++) assert.equal(validarYSanear(con(new Uint8Array([0xff, m]))), null, `RST${m - 0xd0}`)
      assert.equal(validarYSanear(con(segmentoJpeg(0xde, new Uint8Array([0, 1, 2])))), null, 'DHP')
      assert.equal(validarYSanear(con(segmentoJpeg(0xdf, new Uint8Array([0, 1, 2])))), null, 'EXP')
    })
    it('los JPGn (F0 a FD) con payload se descartan', () => {
      for (let m = 0xf0; m <= 0xfd; m++) {
        const r = validarYSanear(con(segmentoJpeg(m, textoJpeg('GPS-JPGN'))))!
        assert.equal(contiene(r.bytes, 'GPS-JPGN'), false, m.toString(16))
      }
    })
    it('un marcador reservado o desconocido rechaza el archivo, también entre scans', () => {
      assert.equal(validarYSanear(con(segmentoJpeg(0x05, textoJpeg('GPS-RESERVADO')))), null)
      assert.equal(validarYSanear(con(segmentoJpeg(0xc8, textoJpeg('x')))), null)
      assert.equal(validarYSanear(armarJpeg(dqt, sos, new Uint8Array([0x12]), segmentoJpeg(0x05, textoJpeg('xx')), sos, new Uint8Array([0x34]))), null)
    })
  })
  it('JPEG progresivo: un FFD9 dentro de un DHT no corta, se conservan los scans y se descartan APP1/COM entre scans', () => {
    const r = validarYSanear(jpegProgresivoConSegmentosEntreScans())!
    assert.equal(contiene(r.bytes, '-ENTRE'), false)
    const b = Buffer.from(r.bytes)
    assert.ok(b.includes(Buffer.from([0x00, 0xff, 0xd9, 0x01, 0x02])), 'el DHT completo sigue')
    assert.ok(b.includes(Buffer.from([0x33, 0x44, 0xff, 0xd3, 0x55, 0xff, 0xd9])), 'el segundo scan y su reinicio siguen')
    assert.equal(b.filter((x, i) => x === 0xda && b[i - 1] === 0xff).length, 2)
  })
  it('JPEG: EXIF big-endian (MM) conserva solo la orientación', () => {
    const r = validarYSanear(jpegConExifBigEndian(3))!
    assert.equal(contiene(r.bytes, 'GPS-LATITUD-FALSA'), false)
    const b = Buffer.from(r.bytes)
    const pos = b.indexOf(Buffer.from('Exif\0\0', 'latin1'))
    assert.ok(pos > 0)
    assert.deepEqual([...r.bytes.slice(pos + 6 + 18, pos + 6 + 20)], [0x00, 0x03])
  })
  it('JPEG: rechaza EOI antes de cualquier scan, SOI dentro del scan y largos fuera de rango o menores a 2', () => {
    const dqt = segmentoJpeg(0xdb, new Uint8Array(65))
    const sos = segmentoJpeg(0xda, new Uint8Array([1, 1, 0, 0, 63, 0]))
    assert.equal(validarYSanear(armarJpeg(dqt)), null, 'EOI sin scan')
    assert.equal(validarYSanear(armarJpeg(dqt, sos, new Uint8Array([0x12, 0xff, 0xd8, 0x34]))), null, 'SOI dentro del scan')
    assert.equal(validarYSanear(armarJpeg(unir(new Uint8Array([0xff, 0xdb, 0xff, 0xff]), new Uint8Array(10)), sos)), null, 'largo fuera de rango')
    assert.equal(validarYSanear(armarJpeg(new Uint8Array([0xff, 0xdb, 0x00, 0x01, 0, 0, 0, 0]), sos)), null, 'largo menor a 2')
    assert.equal(validarYSanear(armarJpeg(dqt, sos, new Uint8Array([0x12, 0xff, 0xc4, 0xff, 0xff, 0x00]))), null, 'segmento entre scans fuera de rango')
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
