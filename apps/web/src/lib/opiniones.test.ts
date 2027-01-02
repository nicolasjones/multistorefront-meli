import { beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({
  rpc: vi.fn(), maybeSingle: vi.fn(), listarArchivos: vi.fn(), firmarUrls: vi.fn(), getSession: vi.fn(),
}))
vi.mock('./supabase', () => {
  const cadena: Record<string, unknown> = {}
  for (const metodo of ['from', 'select', 'eq']) cadena[metodo] = () => cadena
  cadena.maybeSingle = mocks.maybeSingle
  return {
    supabaseClient: {
      ...cadena,
      rpc: mocks.rpc,
      auth: { getSession: mocks.getSession },
      storage: { from: () => ({ list: mocks.listarArchivos, createSignedUrls: mocks.firmarUrls }) },
    },
  }
})

import {
  barrerFotosOpinion, eliminarOpinion, firmarFotosOpinion, textoCompras,
  CONTADORES_VACIOS, esConflictoOpinion, esSinPermisoOpiniones, leerBanderaOpiniones, listarOpiniones, mensajeDeErrorOpiniones,
  largoMotivo, moderarOpinion, MENSAJE_CONFLICTO_OPINION, normalizarMotivo, textoPuntuacion,
} from './opiniones'

const COMPRAS = {
  unidades: 6, compras: 2, omitidas: 0,
  filas: [{ fecha: '2027-02-01', cantidad: 3, comprobante_id: 'k2', comprobante_numero: 'F-0002', canal: null }, { fecha: '2027-01-10', cantidad: 5, comprobante_id: 'k1', comprobante_numero: 'F-0001', canal: 'mostrador' }],
}

describe('cliente de datos de opiniones', () => {
  beforeEach(() => {
    mocks.rpc.mockReset()
    mocks.maybeSingle.mockReset()
    mocks.listarArchivos.mockReset()
    mocks.firmarUrls.mockReset()
    mocks.getSession.mockReset()
    vi.spyOn(console, 'error').mockImplementation(() => undefined)
  })

  it('lista con el cursor y la tienda como parámetros de la RPC', async () => {
    mocks.rpc.mockResolvedValue({ data: { contadores: { pendientes: 2, aceptadas: 1, rechazadas: 0 }, filas: [], siguiente: null }, error: null })
    const tanda = await listarOpiniones({ estado: 'pendiente', empresaId: 'e-1', desde: { creada: '2027-03-10T10:00:00Z', id: 'o-1' }, limite: 5 })
    expect(mocks.rpc).toHaveBeenCalledWith('listar_opiniones', {
      p_estado: 'pendiente', p_empresa_id: 'e-1', p_desde_creada: '2027-03-10T10:00:00Z', p_desde_id: 'o-1', p_limite: 5,
    })
    expect(tanda.contadores.pendientes).toBe(2)
  })

  it('una respuesta vacía no rompe: contadores en cero y sin filas', async () => {
    mocks.rpc.mockResolvedValue({ data: null, error: null })
    const tanda = await listarOpiniones({ estado: 'todas', empresaId: null })
    expect(tanda).toEqual({ contadores: CONTADORES_VACIOS, filas: [], siguiente: null })
  })

  it('T029 (H-2): una fila con la forma del contrato se muestra tal cual', async () => {
    mocks.rpc.mockResolvedValue({
      data: {
        contadores: { pendientes: 1, aceptadas: 0, rechazadas: 0 },
        filas: [{
          id: '11111111-1111-1111-1111-111111111111', empresa_id: 'e1', empresa_nombre: 'Tienda A',
          cliente_id: 'c1', cliente_nombre: 'Valeria Sánchez', cliente_correo: 'v@example.com', cliente_numero: 910,
          producto_id: 'p1', producto_nombre: 'Alfa',
          puntuacion: 5, comentario: 'Excelente <script>alert(1)</script>', estado: 'pendiente', motivo_rechazo: null,
          creada_en: '2027-03-10T10:00:00Z', actualizada_en: '2027-03-10T10:00:00Z',
          fotos: [{ foto_id: 'f1', orden: 1 }], compras: COMPRAS,
        }],
        siguiente: null,
      },
      error: null,
    })
    const tanda = await listarOpiniones({ estado: 'pendiente', empresaId: null })
    expect(tanda.filas).toHaveLength(1)
    // El texto viene tal cual (la pantalla lo pinta como texto, nunca como HTML).
    expect(tanda.filas[0].comentario).toBe('Excelente <script>alert(1)</script>')
    expect(tanda.filas[0].cliente_nombre).toBe('Valeria Sánchez')
    expect(tanda.filas[0].cliente_correo).toBe('v@example.com')
    expect(tanda.filas[0].cliente_numero).toBe(910)
    expect(tanda.filas[0].fotos).toEqual([{ foto_id: 'f1', orden: 1 }])
    expect(tanda.filas[0].compras.unidades).toBe(6)
    expect(tanda.filas[0].compras.filas[0].canal).toBeNull()
  })

  it('descarta la fila cuyas fotos o compras no tienen la forma del contrato', async () => {
    const base = {
      id: 'o1', empresa_id: 'e1', empresa_nombre: 'Tienda A', cliente_id: 'c1', cliente_nombre: 'Valeria', cliente_correo: 'v@example.com',
      cliente_numero: 910, producto_id: 'p1', producto_nombre: 'Alfa', puntuacion: 4, comentario: 'Bien', estado: 'pendiente',
      motivo_rechazo: null, creada_en: '2027-03-10T10:00:00Z', actualizada_en: '2027-03-10T10:00:00Z', fotos: [], compras: COMPRAS,
    }
    const filaCon = (cambios: Record<string, unknown>, id: string) => ({ ...base, id, ...cambios })
    mocks.rpc.mockResolvedValue({
      data: {
        contadores: { pendientes: 1, aceptadas: 0, rechazadas: 0 },
        filas: [
          base,
          filaCon({ fotos: undefined }, 'sin-fotos'),
          filaCon({ fotos: 'x' }, 'fotos-texto'),
          filaCon({ fotos: [{ foto_id: 'f1', orden: 4 }] }, 'orden-4'),
          filaCon({ fotos: [{ foto_id: '', orden: 1 }] }, 'foto-sin-id'),
          filaCon({ compras: undefined }, 'sin-compras'),
          filaCon({ compras: { ...COMPRAS, unidades: -1 } }, 'unidades-negativas'),
          filaCon({ compras: { ...COMPRAS, filas: [{ ...COMPRAS.filas[0], canal: 'ml' }] } }, 'canal-desconocido'),
          filaCon({ compras: { ...COMPRAS, filas: [{ ...COMPRAS.filas[0], canal: 'constructor' }] } }, 'canal-prototipo'),
          filaCon({ compras: { ...COMPRAS, omitidas: -1 } }, 'omitidas-negativas'),
          filaCon({ compras: { ...COMPRAS, filas: [{ ...COMPRAS.filas[0], cantidad: 0 }] } }, 'cantidad-cero'),
          filaCon({ compras: { ...COMPRAS, filas: [{ ...COMPRAS.filas[0], comprobante_id: '' }] } }, 'sin-comprobante'),
          filaCon({ cliente_correo: 7 }, 'correo-numero'),
          filaCon({ cliente_numero: 'uno' }, 'numero-texto'),
        ],
        siguiente: null,
      },
      error: null,
    })
    const tanda = await listarOpiniones({ estado: 'todas', empresaId: null })
    expect(tanda.filas.map((f) => f.id)).toEqual(['o1'])
  })

  it('un cliente sin N.º de cliente (nulo) sigue siendo válido', async () => {
    mocks.rpc.mockResolvedValue({
      data: {
        contadores: {}, siguiente: null,
        filas: [{
          id: 'o1', empresa_id: 'e1', empresa_nombre: 'A', cliente_id: 'c1', cliente_nombre: 'V', cliente_correo: '', cliente_numero: null,
          producto_id: 'p1', producto_nombre: 'Alfa', puntuacion: 4, comentario: 'Bien', estado: 'pendiente', motivo_rechazo: null,
          creada_en: '2027-03-10T10:00:00Z', actualizada_en: '2027-03-10T10:00:00Z', fotos: [], compras: { unidades: 0, compras: 0, omitidas: 0, filas: [] },
        }],
      },
      error: null,
    })
    const tanda = await listarOpiniones({ estado: 'todas', empresaId: null })
    expect(tanda.filas).toHaveLength(1)
    expect(tanda.filas[0].cliente_numero).toBeNull()
  })

  it('elimina con la fecha vista (bloqueo optimista) y distingue la opinión inexistente', async () => {
    mocks.rpc.mockResolvedValueOnce({ data: { estado: 'ok' }, error: null })
    await expect(eliminarOpinion({ id: 'o1', actualizadaEn: '2027-03-10T10:00:00Z' })).resolves.toEqual({ estado: 'ok' })
    expect(mocks.rpc).toHaveBeenCalledWith('eliminar_opinion', { p_id: 'o1', p_actualizada_en_esperada: '2027-03-10T10:00:00Z' })
    mocks.rpc.mockResolvedValueOnce({ data: { estado: 'no_encontrada' }, error: null })
    await expect(eliminarOpinion({ id: 'o1', actualizadaEn: 'x' })).resolves.toEqual({ estado: 'no_encontrada' })
    mocks.rpc.mockResolvedValueOnce({ data: null, error: { code: 'PT412' } })
    await expect(eliminarOpinion({ id: 'o1', actualizadaEn: 'x' })).rejects.toMatchObject({ code: 'PT412' })
  })

  it('el barrido usa el JWT del Administrador y nunca lanza', async () => {
    const fetchFalso = vi.fn().mockResolvedValue({ ok: true })
    vi.stubGlobal('fetch', fetchFalso)
    mocks.getSession.mockResolvedValue({ data: { session: { access_token: 'jwt-admin' } } })
    await expect(barrerFotosOpinion()).resolves.toBe(true)
    const [url, opciones] = fetchFalso.mock.calls[0]
    expect(String(url)).toContain('/functions/v1/opinion-foto?accion=barrer')
    expect(opciones.method).toBe('POST')
    expect(opciones.headers.Authorization).toBe('Bearer jwt-admin')
    fetchFalso.mockRejectedValueOnce(new Error('sin red'))
    await expect(barrerFotosOpinion()).resolves.toBe(false)
    mocks.getSession.mockResolvedValue({ data: { session: null } })
    await expect(barrerFotosOpinion()).resolves.toBe(false)
    vi.unstubAllGlobals()
  })

  it('firma las fotos emparejando cada foto_id con el archivo de la carpeta de la opinión', async () => {
    mocks.listarArchivos.mockResolvedValue({ data: [{ name: 'f1.jpg' }, { name: 'f2.png' }, { name: 'ajena.webp' }], error: null })
    mocks.firmarUrls.mockResolvedValue({ data: [{ path: 'org/emp/op/f1.jpg', signedUrl: 'https://f/1' }, { path: 'org/emp/op/f2.png', signedUrl: 'https://f/2' }], error: null })
    const urls = await firmarFotosOpinion({ organizacionId: 'org', empresaId: 'emp', opinionId: 'op', fotoIds: ['f1', 'f2', 'f3'] })
    expect(mocks.listarArchivos).toHaveBeenCalledWith('org/emp/op')
    expect(mocks.firmarUrls).toHaveBeenCalledWith(['org/emp/op/f1.jpg', 'org/emp/op/f2.png'], 60)
    expect(urls).toEqual({ f1: 'https://f/1', f2: 'https://f/2' })
  })

  it('firmar fotos sin fotos no consulta nada y un fallo de almacenamiento no lanza', async () => {
    await expect(firmarFotosOpinion({ organizacionId: 'org', empresaId: 'emp', opinionId: 'op', fotoIds: [] })).resolves.toEqual({})
    expect(mocks.listarArchivos).not.toHaveBeenCalled()
    mocks.listarArchivos.mockResolvedValue({ data: null, error: { message: 'no' } })
    await expect(firmarFotosOpinion({ organizacionId: 'org', empresaId: 'emp', opinionId: 'op', fotoIds: ['f1'] })).resolves.toEqual({})
    mocks.listarArchivos.mockRejectedValue(new Error('caído'))
    await expect(firmarFotosOpinion({ organizacionId: 'org', empresaId: 'emp', opinionId: 'op', fotoIds: ['f1'] })).resolves.toEqual({})
  })

  it('redacta el total de compras en singular y plural', () => {
    expect(textoCompras({ unidades: 6, compras: 2, omitidas: 0, filas: [] })).toBe('6 unidades en 2 compras')
    expect(textoCompras({ unidades: 1, compras: 1, omitidas: 0, filas: [] })).toBe('1 unidad en 1 compra')
  })

  it('T029 (H-2): una fila fuera del contrato se descarta (no rompe la pantalla ni se ofrece moderar)', async () => {
    const base = {
      id: '11111111-1111-1111-1111-111111111111', empresa_id: 'e1', empresa_nombre: 'Tienda A',
      cliente_id: 'c1', cliente_nombre: 'Valeria', cliente_correo: 'v@example.com', cliente_numero: 910,
      producto_id: 'p1', producto_nombre: 'Alfa',
      puntuacion: 4, comentario: 'Un comentario normal', estado: 'pendiente', motivo_rechazo: null,
      creada_en: '2027-03-10T10:00:00Z', actualizada_en: '2027-03-10T10:00:00Z',
      fotos: [], compras: { unidades: 0, compras: 0, omitidas: 0, filas: [] },
    }
    mocks.rpc.mockResolvedValue({
      data: {
        contadores: { pendientes: 1, aceptadas: 0, rechazadas: 0 },
        filas: [
          base,
          { ...base, comentario: { no: 'es texto' } },
          { ...base, empresa_nombre: { no: 'es texto' } },
          { ...base, cliente_nombre: { no: 'es texto' } },
          { ...base, producto_nombre: { no: 'es texto' } },
          { ...base, estado: 'publicada' },
          { ...base, puntuacion: 9 },
          { ...base, id: '' },
          { ...base, actualizada_en: '' },
        ],
        siguiente: null,
      },
      error: null,
    })
    const tanda = await listarOpiniones({ estado: 'todas', empresaId: null })
    expect(tanda.filas).toHaveLength(1)
    expect(tanda.filas[0].comentario).toBe('Un comentario normal')
  })

  it('T029 (H-2): contadores que no son números valen cero y un cursor incompleto no se usa', async () => {
    mocks.rpc.mockResolvedValue({
      data: { contadores: { pendientes: 'muchas', aceptadas: 2 }, filas: [], siguiente: { creada: 'x' } },
      error: null,
    })
    const tanda = await listarOpiniones({ estado: 'todas', empresaId: null })
    expect(tanda.contadores).toEqual({ pendientes: 0, aceptadas: 2, rechazadas: 0 })
    expect(tanda.siguiente).toBeNull()
  })

  it('un error de la RPC se propaga', async () => {
    mocks.rpc.mockResolvedValue({ data: null, error: { code: '42501' } })
    await expect(listarOpiniones({ estado: 'todas', empresaId: null })).rejects.toMatchObject({ code: '42501' })
  })

  it('modera con la fecha vista (bloqueo optimista) y el motivo', async () => {
    mocks.rpc.mockResolvedValue({ data: { estado: 'ok' }, error: null })
    await expect(moderarOpinion({ id: 'o-1', decision: 'rechazar', motivo: 'Spam', actualizadaEn: '2027-03-10T10:00:00Z' })).resolves.toEqual({ estado: 'ok' })
    expect(mocks.rpc).toHaveBeenCalledWith('moderar_opinion', {
      p_id: 'o-1', p_decision: 'rechazar', p_motivo: 'Spam', p_actualizada_en_esperada: '2027-03-10T10:00:00Z',
    })
  })

  it('distingue la opinión inexistente', async () => {
    mocks.rpc.mockResolvedValue({ data: { estado: 'no_encontrada' }, error: null })
    await expect(moderarOpinion({ id: 'o-1', decision: 'aceptar', actualizadaEn: 'x' })).resolves.toEqual({ estado: 'no_encontrada' })
  })

  it('la bandera falla cerrada: error o ausencia cuentan como apagada', async () => {
    mocks.maybeSingle.mockResolvedValueOnce({ data: { activa: true }, error: null })
    expect(await leerBanderaOpiniones()).toBe(true)
    mocks.maybeSingle.mockResolvedValueOnce({ data: { activa: false }, error: null })
    expect(await leerBanderaOpiniones()).toBe(false)
    mocks.maybeSingle.mockResolvedValueOnce({ data: null, error: { code: 'x' } })
    expect(await leerBanderaOpiniones()).toBe(false)
    mocks.maybeSingle.mockResolvedValueOnce({ data: null, error: null })
    expect(await leerBanderaOpiniones()).toBe(false)
    // Un rechazo real de la consulta (red caída) tampoco rompe: cuenta como apagada.
    mocks.maybeSingle.mockRejectedValueOnce(new Error('red caída'))
    expect(await leerBanderaOpiniones()).toBe(false)
  })

  it('normaliza el motivo: saltos de línea y rachas de espacios pasan a un espacio y se recorta', () => {
    expect(normalizarMotivo('  Primera línea\n\nsegunda\t línea  ')).toBe('Primera línea segunda línea')
    expect(normalizarMotivo('\n \n')).toBe('')
  })

  it('cuenta el motivo en caracteres (puntos de código), como el servidor, y no en UTF-16', () => {
    expect(largoMotivo('😀'.repeat(150))).toBe(150)
    expect(largoMotivo('  hola\nmundo  ')).toBe(10)
  })

  it('traduce los errores de la base a mensajes claros', () => {
    expect(esConflictoOpinion({ code: '40001' })).toBe(true)
    expect(esSinPermisoOpiniones({ code: '42501' })).toBe(true)
    expect(mensajeDeErrorOpiniones({ code: '40001' }, 'x')).toBe(MENSAJE_CONFLICTO_OPINION)
    expect(mensajeDeErrorOpiniones({ code: '55000' }, 'x')).toMatch(/desactivadas/)
    expect(mensajeDeErrorOpiniones({ code: '22023', message: 'El motivo admite hasta 200 caracteres' }, 'x')).toMatch(/hasta 200 caracteres/)
    // Un motivo con caracteres no permitidos no se presenta como un problema de largo.
    const noPermitidos = mensajeDeErrorOpiniones({ code: '22023', message: 'El motivo tiene caracteres no permitidos (saltos de línea, enlaces o marcas ocultas)' }, 'x')
    expect(noPermitidos).toMatch(/caracteres no permitidos/)
    expect(noPermitidos).not.toMatch(/200/)
    expect(mensajeDeErrorOpiniones({}, 'por defecto')).toBe('por defecto')
    expect(textoPuntuacion(4)).toBe('4 sobre 5')
  })
})
