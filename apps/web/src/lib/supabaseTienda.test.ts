import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

// Sin sesión guardada el módulo habla con PostgREST por `fetch`; con sesión o enlace de Auth carga el cliente real.
const real = vi.hoisted(() => ({ rpc: vi.fn(), getSession: vi.fn(), schemaRpc: vi.fn(), onAuthStateChange: vi.fn() }))
vi.mock('./supabase', () => ({
  supabaseClient: {
    rpc: real.rpc,
    schema: () => ({ rpc: real.schemaRpc }),
    auth: { getSession: real.getSession, onAuthStateChange: real.onAuthStateChange },
  },
}))

const respuesta = (cuerpo: unknown, estado = 200) => new Response(cuerpo === null ? null : JSON.stringify(cuerpo), { status: estado })

async function cargar() {
  vi.resetModules()
  return import('./supabaseTienda')
}

beforeEach(() => {
  window.localStorage.clear()
  window.sessionStorage.clear()
  window.history.replaceState(null, '', '/')
  vi.clearAllMocks()
})
afterEach(() => vi.unstubAllGlobals())

describe('supabaseTienda · visitante sin sesión', () => {
  it('rpc con esquema va por fetch (POST, Content-Profile, clave pública) y no carga supabase-js', async () => {
    const fetchMock = vi.fn().mockResolvedValue(respuesta([{ id: 1 }]))
    vi.stubGlobal('fetch', fetchMock)
    const { supabaseClient } = await cargar()
    const r = await supabaseClient.schema('publico').rpc('catalogo_por_dominio', { host: 'x' })
    expect(r).toMatchObject({ data: [{ id: 1 }], error: null })
    const [url, init] = fetchMock.mock.calls[0]
    expect(url).toMatch(/\/rest\/v1\/rpc\/catalogo_por_dominio$/)
    expect(init.method).toBe('POST')
    expect(init.headers['Content-Profile']).toBe('publico')
    expect(init.headers.apikey).toBe(init.headers.Authorization.replace('Bearer ', ''))
    expect(JSON.parse(init.body)).toEqual({ host: 'x' })
    expect(real.schemaRpc).not.toHaveBeenCalled()
  })

  it('un error de PostgREST llega como { data: null, error } con message, code, details y hint', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(respuesta({ message: 'boom', code: 'P0001', details: 'd', hint: 'h' }, 400)))
    const { supabaseClient } = await cargar()
    const r = await supabaseClient.rpc('x', {})
    expect(r).toMatchObject({ data: null, error: { message: 'boom', code: 'P0001', details: 'd', hint: 'h' }, status: 400 })
  })

  it('una caída de red no lanza: devuelve el error como supabase-js', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('Failed to fetch')))
    const { supabaseClient } = await cargar()
    expect(await supabaseClient.rpc('x')).toMatchObject({ data: null, error: { message: 'Failed to fetch' } })
  })

  it('una respuesta vacía (204) es data null', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(null, { status: 204 })))
    const { supabaseClient } = await cargar()
    expect(await supabaseClient.rpc('x')).toMatchObject({ data: null, error: null })
  })

  it('getSession responde sin sesión sin cargar el cliente', async () => {
    const { supabaseClient } = await cargar()
    expect(await supabaseClient.auth.getSession()).toEqual({ data: { session: null }, error: null })
    expect(real.getSession).not.toHaveBeenCalled()
  })

  it('una cadena que no es rpc simple (from, single) usa el cliente real', async () => {
    const fetchMock = vi.fn()
    vi.stubGlobal('fetch', fetchMock)
    const unica = vi.fn().mockResolvedValue({ data: { id: 1 }, error: null })
    real.rpc.mockReturnValue({ single: unica })
    const { supabaseClient } = await cargar()
    expect(await supabaseClient.rpc('x', { a: 1 }).single()).toEqual({ data: { id: 1 }, error: null })
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('firma imágenes anónimas con la misma forma que createSignedUrls', async () => {
    const fetchMock = vi.fn().mockResolvedValue(respuesta([{ error: null, path: 'a/b.jpg', signedURL: '/object/sign/productos-imagenes/a/b.jpg?token=t' }, { error: 'no', path: 'c', signedURL: null }]))
    vi.stubGlobal('fetch', fetchMock)
    const { supabaseSinSesion } = await cargar()
    const { data, error } = await supabaseSinSesion.storage.from('productos-imagenes').createSignedUrls(['a/b.jpg', 'c'], 3600)
    expect(error).toBeNull()
    expect(data?.[0].signedUrl).toMatch(/\/storage\/v1\/object\/sign\/productos-imagenes\/a\/b\.jpg\?token=t$/)
    expect(data?.[1].signedUrl).toBeNull()
    expect(fetchMock.mock.calls[0][0]).toMatch(/\/storage\/v1\/object\/sign\/productos-imagenes$/)
    expect(JSON.parse(fetchMock.mock.calls[0][1].body)).toEqual({ expiresIn: 3600, paths: ['a/b.jpg', 'c'] })
  })

  it('urlPublicaDeStorage arma la URL pública de un archivo', async () => {
    const { urlPublicaDeStorage } = await cargar()
    expect(urlPublicaDeStorage('tienda-identidad', 'e1/logo 1.png')).toMatch(/\/storage\/v1\/object\/public\/tienda-identidad\/e1\/logo%201\.png$/)
  })
})

describe('supabaseTienda · con sesión o enlace de Auth', () => {
  it('con un token guardado la rpc usa el cliente real (lleva la sesión)', async () => {
    window.localStorage.setItem('sb-abc-auth-token', '{}')
    const fetchMock = vi.fn()
    vi.stubGlobal('fetch', fetchMock)
    real.schemaRpc.mockResolvedValue({ data: 'ok', error: null })
    const { supabaseClient } = await cargar()
    expect(await supabaseClient.schema('publico').rpc('mis_compras', {})).toEqual({ data: 'ok', error: null })
    expect(real.schemaRpc).toHaveBeenCalledWith('mis_compras', {})
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('con un enlace de Auth en la URL getSession lo resuelve el cliente real', async () => {
    window.history.replaceState(null, '', '/#access_token=t&type=recovery')
    real.getSession.mockResolvedValue({ data: { session: { x: 1 } }, error: null })
    const { supabaseClient } = await cargar()
    expect(await supabaseClient.auth.getSession()).toEqual({ data: { session: { x: 1 } }, error: null })
  })

  it('precargarClienteSiHaceFalta solo carga el cliente si hay sesión o enlace', async () => {
    const m = await cargar()
    m.precargarClienteSiHaceFalta()
    await Promise.resolve()
    expect(real.onAuthStateChange).not.toHaveBeenCalled()
    window.sessionStorage.setItem('sb-abc-auth-token', '{}')
    const sin = vi.fn()
    m.suscribirCambiosDeAuth(sin)
    real.onAuthStateChange.mockReturnValue({ data: { subscription: { unsubscribe: vi.fn() } } })
    m.precargarClienteSiHaceFalta()
    await vi.waitFor(() => expect(real.onAuthStateChange).toHaveBeenCalledTimes(1))
  })

  it('suscribirCambiosDeAuth da de baja aunque el cliente no se haya cargado', async () => {
    const m = await cargar()
    const baja = m.suscribirCambiosDeAuth(vi.fn())
    baja()
    await m.cargarClienteSupabase()
    expect(real.onAuthStateChange).not.toHaveBeenCalled()
  })
})
