import { afterEach, describe, expect, it, vi } from 'vitest'

vi.mock('./supabaseTienda', () => ({ supabaseClient: {} }))

import {
  contrasteBlancoSobre, esColorValido, evaluarContraste, familiasACargar, formatearContraste, normalizarColor,
  IDENTIDAD_BASE, TIPOGRAFIAS, identidadDesdeFila, rutaArchivo, svgEsSeguro, tiposAceptados, urlFuentes, validarImagen, prepararImagenTienda,
} from './tiendaIdentidad'

const archivo = (nombre: string, tipo: string, bytes: number | string) =>
  new File([typeof bytes === 'number' ? new Uint8Array(bytes) : bytes], nombre, { type: tipo })

describe('contraste del texto blanco sobre el primario (FR-023)', () => {
  it('el negro y el blanco dan los extremos 21:1 y 1:1', () => {
    expect(contrasteBlancoSobre('#000000')).toBeCloseTo(21, 1)
    expect(contrasteBlancoSobre('#FFFFFF')).toBeCloseTo(1, 1)
  })

  it('caso límite AA: #767676 cumple (4,5:1) y #777777 no', () => {
    expect(evaluarContraste('#767676')?.cumpleAA).toBe(true)
    expect(evaluarContraste('#777777')?.cumpleAA).toBe(false)
  })

  it('el texto con AA sigue la redacción del prototipo y sin AA advierte sin bloquear', () => {
    const bueno = evaluarContraste('#A3111D')
    expect(bueno?.texto).toMatch(/^Contraste de texto blanco sobre el primario: \d,\d:1 \(AA\)\.$/)
    const malo = evaluarContraste('#FFEB3B')
    expect(malo?.cumpleAA).toBe(false)
    expect(malo?.texto).toContain('No cumple AA')
    expect(malo?.texto).toContain('Podés guardar igual')
  })

  it('redondea hacia abajo para no mostrar 4,5 cuando no llega', () => {
    expect(formatearContraste(4.46)).toBe('4,4')
    expect(formatearContraste(7.49)).toBe('7,4')
  })

  it('un color inválido no tiene contraste', () => {
    expect(contrasteBlancoSobre('rojo')).toBeNull()
    expect(evaluarContraste('#FFF')).toBeNull()
  })
})

describe('colores (FR-022)', () => {
  it('acepta solo #RRGGBB y normaliza a mayúsculas', () => {
    expect(esColorValido('#a3111d')).toBe(true)
    expect(esColorValido(' #A3111D ')).toBe(true)
    expect(esColorValido('#FFF')).toBe(false)
    expect(esColorValido('A3111D')).toBe(false)
    expect(esColorValido('#GGGGGG')).toBe(false)
    expect(normalizarColor(' #a3111d ')).toBe('#A3111D')
  })
})

describe('SVG seguro (FR-021, SC-005)', () => {
  it('acepta un SVG limpio', () => {
    expect(svgEsSeguro('<svg xmlns="http://www.w3.org/2000/svg"><path d="M0 0h10v10z"/></svg>')).toBe(true)
  })

  it.each([
    ['<script>', '<svg><script>alert(1)</script></svg>'],
    ['<SCRIPT con espacio', '<svg>< SCRIPT src="x.js"></svg>'],
    ['onload', '<svg onload="alert(1)"></svg>'],
    ['onclick en un hijo', '<svg><rect width="1" height="1" onclick = "x()"/></svg>'],
    ['href javascript:', '<svg><a href="javascript:alert(1)"><text>x</text></a></svg>'],
    ['<svg/onload=…> (separador /)', '<svg/onload=alert(1)>'],
    ['onload tras comilla sin espacio', '<svg a="1"onload="alert(1)">'],
    ['foreignObject', '<svg><foreignObject><div>x</div></foreignObject></svg>'],
    ['href data:', '<svg><a href="data:text/html,<script>1</script>"><text>x</text></a></svg>'],
    ['entidad numérica (ofuscación)', '<svg><a href="jav&#x61;script:alert(1)"><text>x</text></a></svg>'],
    ['DOCTYPE/ENTITY', '<!DOCTYPE svg [<!ENTITY x "y">]><svg/>'],
    ['referencia externa', '<svg><image href="https://evil.example/x.png"/></svg>'],
    ['animate/set', '<svg><a><set attributeName="href" to="x"/></a></svg>'],
    ['> dentro de un atributo', '<svg a=">" onload="alert(1)">'],
    ['tab dentro del esquema', '<svg><a href="jav\tascript:alert(1)"><text>x</text></a></svg>'],
    ['salto de línea dentro del esquema', '<svg><a href="java\nscript:alert(1)"><text>x</text></a></svg>'],
    ['<style> con @import', '<svg><style>@import "https://evil.example/x.css";</style></svg>'],
    ['<style> con url externa', '<svg><style>rect{fill:url(https://evil.example/x)}</style></svg>'],
  ])('rechaza %s', (_caso, contenido) => {
    expect(svgEsSeguro(contenido)).toBe(false)
  })
})

describe('validación de archivos (FR-021, FR-025, FR-026)', () => {
  it('logo: acepta PNG y SVG limpio; rechaza JPG, y avisa el formato', async () => {
    expect(await validarImagen('logo', archivo('logo.png', 'image/png', 100))).toBeNull()
    expect(await validarImagen('logo', archivo('logo.svg', 'image/svg+xml', '<svg></svg>'))).toBeNull()
    expect(await validarImagen('logo', archivo('logo.jpg', 'image/jpeg', 100))).toMatch(/no es un formato admitido.*PNG o SVG/)
  })

  it('logo: el tope es 1 MB y el mensaje lo dice', async () => {
    expect(await validarImagen('logo', archivo('justo.png', 'image/png', 1024 * 1024))).toBeNull()
    expect(await validarImagen('logo', archivo('grande.png', 'image/png', 1024 * 1024 + 1))).toBe('«grande.png» supera el máximo de 1 MB.')
  })

  it('logo SVG con script o eventos se rechaza con un mensaje claro', async () => {
    const mensaje = await validarImagen('logo', archivo('malo.svg', 'image/svg+xml', '<svg onload="x()"></svg>'))
    expect(mensaje).toContain('contiene código')
  })

  it('banners: PNG, JPG y WebP hasta 3 MB; SVG no se admite', async () => {
    for (const clave of ['banner', 'bannerMovil'] as const) {
      expect(await validarImagen(clave, archivo('b.webp', 'image/webp', 2 * 1024 * 1024))).toBeNull()
      expect(await validarImagen(clave, archivo('b.jpg', 'image/jpeg', 100))).toBeNull()
      expect(await validarImagen(clave, archivo('b.svg', 'image/svg+xml', '<svg></svg>'))).toMatch(/no es un formato admitido.*PNG, JPG o WebP/)
      expect(await validarImagen(clave, archivo('b.png', 'image/png', 3 * 1024 * 1024 + 1))).toBe('«b.png» supera el máximo de 3 MB.')
    }
  })

  it('los tipos aceptados del input coinciden con las reglas', () => {
    expect(tiposAceptados('logo')).toBe('image/png,image/svg+xml')
    expect(tiposAceptados('banner')).toBe('image/png,image/jpeg,image/webp')
  })

  it('la ruta queda en la carpeta <organización>/<empresa>/ con extensión según el tipo', () => {
    const ruta = rutaArchivo('org-1', 'emp-1', 'bannerMovil', archivo('x.jpg', 'image/jpeg', 10))
    expect(ruta).toMatch(/^org-1\/emp-1\/banner-movil-[0-9a-f-]{36}\.jpg$/)
    expect(rutaArchivo('org-1', 'emp-1', 'logo', archivo('x.svg', 'image/svg+xml', 10))).toMatch(/^org-1\/emp-1\/logo-[0-9a-f-]{36}\.svg$/)
  })
})

describe('color de la barra superior y pie', () => {
  it('el chequeo AA nombra el color evaluado y usa el mismo criterio', () => {
    expect(evaluarContraste('#222222', 'la barra superior y pie')?.texto).toMatch(/^Contraste de texto blanco sobre la barra superior y pie: \d+,\d:1 \(AA\)\.$/)
    expect(evaluarContraste('#FFEB3B', 'la barra superior y pie')?.cumpleAA).toBe(false)
  })

  it('un borrador o versión anterior sin color_barra toma el color por defecto', () => {
    const fila = {
      color_primario: '#A3111D', color_primario_oscuro: '#7A0A12', color_acento: '#A3111D', color_fondo: '#FFFFFF',
      tipografia_titulos: 'Sora' as const, tipografia_texto: 'Sora' as const, logo_ruta: null, banner_ruta: null, banner_movil_ruta: null,
    }
    expect(identidadDesdeFila(fila).colorBarra).toBe(IDENTIDAD_BASE.colorBarra)
    expect(identidadDesdeFila({ ...fila, color_barra: '#0A0A0A' }).colorBarra).toBe('#0A0A0A')
  })
})

describe('estilo del encabezado y mayúsculas de los títulos', () => {
  const fila = {
    color_primario: '#A3111D', color_primario_oscuro: '#7A0A12', color_acento: '#A3111D', color_fondo: '#FFFFFF',
    tipografia_titulos: 'Sora' as const, tipografia_texto: 'Sora' as const, logo_ruta: null, banner_ruta: null, banner_movil_ruta: null,
  }
  it('los valores por defecto son el diseño actual: encabezado oscuro y mayúsculas', () => {
    expect(IDENTIDAD_BASE.estiloHeroe).toBe('oscuro')
    expect(IDENTIDAD_BASE.titulosMayusculas).toBe(true)
  })
  it('un borrador o versión anterior sin las claves toma los valores por defecto', () => {
    expect(identidadDesdeFila(fila)).toMatchObject({ estiloHeroe: 'oscuro', titulosMayusculas: true })
  })
  it('lee los valores guardados, incluido «sin mayúsculas»', () => {
    expect(identidadDesdeFila({ ...fila, estilo_heroe: 'claro', titulos_mayusculas: false })).toMatchObject({ estiloHeroe: 'claro', titulosMayusculas: false })
  })
  it('un estilo desconocido (dato corrupto) vale el estilo por defecto', () => {
    expect(identidadDesdeFila({ ...fila, estilo_heroe: 'verde' as never }).estiloHeroe).toBe('oscuro')
  })
})

describe('tipografías (FR-024)', () => {
  it('carga solo las familias de la lista cerrada y omite la del sistema', () => {
    expect(familiasACargar({ tipografiaTitulos: 'Barlow Condensed', tipografiaTexto: 'Barlow' })).toEqual(['Barlow Condensed', 'Barlow'])
    expect(familiasACargar({ tipografiaTitulos: 'system-ui', tipografiaTexto: 'system-ui' })).toEqual([])
    expect(familiasACargar({ tipografiaTitulos: 'Lato', tipografiaTexto: 'Lato' })).toEqual(['Lato'])
  })

  it('arma la URL de fuentes y rechaza lo que no está en la lista', () => {
    expect(urlFuentes(['Barlow Condensed', 'Lato'])).toBe('https://fonts.googleapis.com/css2?family=Barlow+Condensed:wght@400;500;600;700&family=Lato:wght@400;500;600;700&display=swap')
    expect(urlFuentes(['x;}body{display:none'])).toBeNull()
    expect(urlFuentes([])).toBeNull()
  })

  it('carga las tipografías del prototipo (Bricolage Grotesque y DM Sans) por su nombre', () => {
    expect(TIPOGRAFIAS).toContain('Bricolage Grotesque')
    expect(TIPOGRAFIAS).toContain('DM Sans')
    expect(familiasACargar({ tipografiaTitulos: 'Bricolage Grotesque', tipografiaTexto: 'DM Sans' })).toEqual(['Bricolage Grotesque', 'DM Sans'])
    expect(urlFuentes(['Bricolage Grotesque', 'DM Sans'])).toBe('https://fonts.googleapis.com/css2?family=Bricolage+Grotesque:wght@400;500;600;700&family=DM+Sans:wght@400;500;600;700&display=swap')
  })
})

describe('prepararImagenTienda', () => {
  afterEach(() => vi.unstubAllGlobals())

  function simular(bytesSalida: number) {
    const lienzos: Array<{ ancho: number; alto: number }> = []
    class LienzoFalso {
      constructor(ancho: number, alto: number) { lienzos.push({ ancho, alto }) }
      getContext() { return { drawImage: () => undefined } }
      async convertToBlob() {
        return new Blob([new Uint8Array(bytesSalida)], { type: 'image/webp' })
      }
    }
    vi.stubGlobal('createImageBitmap', vi.fn().mockResolvedValue({ width: 5000, height: 2000, close: () => undefined }))
    vi.stubGlobal('OffscreenCanvas', LienzoFalso)
    return lienzos
  }
  const grande = (nombre: string, tipo: string, bytes: number) => {
    const f = archivo(nombre, tipo, 1)
    Object.defineProperty(f, 'size', { value: bytes })
    return f
  }

  it('el banner se optimiza a WebP de 1920 px y el tope de 3 MB se valida sobre el resultado', async () => {
    const lienzos = simular(500_000)
    const r = await prepararImagenTienda('banner', grande('b.jpg', 'image/jpeg', 8 * 1024 * 1024))
    expect(r).toEqual({ archivo: expect.objectContaining({ type: 'image/webp', name: 'b.webp' }) })
    expect(lienzos).toEqual([{ ancho: 1920, alto: 768 }])
  })

  it('el banner móvil usa 1200 px', async () => {
    const lienzos = simular(100_000)
    await prepararImagenTienda('bannerMovil', grande('m.png', 'image/png', 2_000_000))
    expect(lienzos).toEqual([{ ancho: 1200, alto: 480 }])
  })

  it('rechaza el banner que sigue pesando más de 3 MB optimizado, o de más de 15 MB de origen', async () => {
    simular(4 * 1024 * 1024)
    expect(await prepararImagenTienda('banner', grande('b.jpg', 'image/jpeg', 8 * 1024 * 1024))).toEqual({ error: expect.stringContaining('3 MB') })
    expect(await prepararImagenTienda('banner', grande('b.jpg', 'image/jpeg', 16 * 1024 * 1024))).toEqual({ error: expect.stringContaining('15 MB') })
    expect(await prepararImagenTienda('banner', archivo('b.gif', 'image/gif', 10))).toEqual({ error: expect.stringContaining('no es un formato admitido') })
  })

  it('el logo (PNG o SVG) no se optimiza: se devuelve el mismo archivo y se conserva su tope de 1 MB', async () => {
    const lienzos = simular(10)
    const png = grande('l.png', 'image/png', 900_000)
    const r = await prepararImagenTienda('logo', png)
    expect(r).toEqual({ archivo: png })
    expect((r as { archivo: File }).archivo).toBe(png)
    expect(lienzos).toEqual([])
    expect(await prepararImagenTienda('logo', grande('l.png', 'image/png', 1024 * 1024 + 1))).toEqual({ error: expect.stringContaining('1 MB') })
  })
})
