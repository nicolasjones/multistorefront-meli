import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

// Sin sesión guardada el módulo habla con PostgREST por `fetch`; con sesión o enlace de Auth carga el cliente real.
const real = vi.hoisted(() => ({ rpc: vi.fn(), getSession: vi.fn(), schemaRpc: vi.fn(), onAuthStateChange: vi.fn(), sinSesionFrom: vi.fn(), sinSesionRpc: vi.fn() }))
vi.mock('./supabase', () => ({
  supabaseClient: {
    rpc: real.rpc,
    schema: () => ({ rpc: real.schemaRpc }),
    auth: { getSession: real.getSession, onAuthStateChange: real.onAuthStateChange },
  },
  supabaseSinSesion: { from: real.sinSesionFrom, rpc: real.sinSesionRpc },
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
    expect(await supabaseClient.rpc('x')).toMatchObject({ data: null, error: { message: 'TypeError: Failed to fetch' } })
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

describe('supabaseTienda · forma de los errores (igual que postgrest-js)', () => {
  it.each([['PT404', 404], ['PT409', 409], ['PT412', 412]])('el %s del servidor llega con su code, message, details y hint tal cual', async (code, estado) => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(respuesta({ code, message: `m-${code}`, details: null, hint: null }, estado)))
    const { supabaseClient } = await cargar()
    const r = await supabaseClient.schema('publico').rpc('x', {})
    expect(r).toMatchObject({ data: null, error: { code, message: `m-${code}`, details: null, hint: null }, status: estado })
  })

  it('un cuerpo que no es JSON en un error es { message: <texto> }', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('Bad Gateway', { status: 502 })))
    const { supabaseClient } = await cargar()
    const r = (await supabaseClient.rpc('x') as unknown) as { error: Record<string, unknown> }
    expect(r.error).toEqual({ message: 'Bad Gateway' })
  })

  it('una respuesta 200 que no es JSON (text/plain) da message = texto con status 200, no SyntaxError', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('<html>', { status: 200, headers: { 'Content-Type': 'text/plain' } })))
    const { supabaseClient } = await cargar()
    const r = (await supabaseClient.rpc('x') as unknown) as { data: unknown; status: number; error: { message: string } }
    expect(r.data).toBeNull()
    expect(r.status).toBe(200)
    expect(r.error.message).toBe('<html>')
  })

  it('un 500 con cuerpo vacío da message vacío (no statusText)', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('', { status: 500, statusText: 'Internal Server Error' })))
    const { supabaseClient } = await cargar()
    const r = (await supabaseClient.rpc('x') as unknown) as { status: number; error: { message: string } }
    expect(r.status).toBe(500)
    expect(r.error.message).toBe('')
  })

  it('una caída de red informa «TypeError: Failed to fetch»', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('Failed to fetch')))
    const { supabaseClient } = await cargar()
    expect(await supabaseClient.rpc('x')).toMatchObject({ error: { message: 'TypeError: Failed to fetch', hint: '', code: '' } })
  })
})

describe('supabaseTienda · qué cadenas van por fetch y cuáles por el cliente real', () => {
  const hayFetch = () => {
    const f = vi.fn().mockResolvedValue(respuesta('ok'))
    vi.stubGlobal('fetch', f)
    return f
  }

  it('rpc con tres argumentos (opciones head/get/count) usa el cliente real', async () => {
    const f = hayFetch()
    real.rpc.mockResolvedValue({ data: 1, error: null })
    const { supabaseClient } = await cargar()
    await supabaseClient.rpc('x', {}, { get: true })
    expect(f).not.toHaveBeenCalled()
    expect(real.rpc).toHaveBeenCalledWith('x', {}, { get: true })
  })

  it('dos schema() seguidos o un paso que no es schema() antes de rpc usan el cliente real', async () => {
    const f = hayFetch()
    real.schemaRpc.mockResolvedValue({ data: 1, error: null })
    const { supabaseClient } = await cargar()
    // un paso que no es `schema` antes de `rpc`: `auth.rpc` no existe en el real, pero el atajo no debe responder igual
    await Promise.resolve((supabaseClient as unknown as { schema: (s: string) => { schema: (s: string) => { rpc: (n: string) => unknown } } }).schema('a').schema('b').rpc('x')).catch(() => undefined)
    expect(f).not.toHaveBeenCalled()
  })

  it('un paso que no es schema() antes de rpc (auth.rpc) no se contesta por fetch', async () => {
    const f = hayFetch()
    const { supabaseClient } = await cargar()
    // el cliente real simulado no tiene `auth.rpc`: lanza al reproducir; lo que importa es que no hubo fetch anónimo
    await Promise.resolve((supabaseClient as unknown as { auth: { rpc: (n: string) => unknown } }).auth.rpc('x')).catch(() => undefined)
    expect(f).not.toHaveBeenCalled()
  })

  it('un nombre de RPC que no es un identificador simple va por el cliente real y nunca a la URL', async () => {
    const f = hayFetch()
    real.rpc.mockResolvedValue({ data: 1, error: null })
    const { supabaseClient } = await cargar()
    await supabaseClient.rpc('../auth/v1/admin', {})
    expect(f).not.toHaveBeenCalled()
  })

  it('el nombre de la RPC y el bucket se codifican en la URL', async () => {
    const f = hayFetch()
    const { rpcAnonima, firmarImagenesAnonimo } = await cargar()
    await rpcAnonima('a b/c', {})
    expect(f.mock.calls[0][0]).toMatch(/\/rpc\/a%20b%2Fc$/)
    f.mockResolvedValue(respuesta([]))
    await firmarImagenesAnonimo('b/c d', [], 60)
    expect(f.mock.calls[1][0]).toMatch(/\/sign\/b%2Fc%20d$/)
  })
})

describe('supabaseTienda · sesión que vive solo en memoria', () => {
  it('con el almacenamiento bloqueado, una vez cargado el cliente real getSession y las RPC van por él (no por fetch anónimo)', async () => {
    const f = vi.fn()
    vi.stubGlobal('fetch', f)
    real.getSession.mockResolvedValue({ data: { session: { access_token: 't' } }, error: null })
    real.schemaRpc.mockResolvedValue({ data: 'con-token', error: null })
    const m = await cargar()
    // antes del ingreso: anónimo, sin cliente real
    expect(await m.supabaseClient.auth.getSession()).toEqual({ data: { session: null }, error: null })
    // el ingreso carga el cliente real (supabase-js dejó la sesión solo en memoria: no hay clave guardada)
    real.onAuthStateChange.mockReturnValue({ data: { subscription: { unsubscribe: vi.fn() } } })
    await m.cargarClienteSupabase()
    expect(window.localStorage.length + window.sessionStorage.length).toBe(0)
    expect(await m.supabaseClient.auth.getSession()).toEqual({ data: { session: { access_token: 't' } }, error: null })
    expect(await m.supabaseClient.schema('publico').rpc('mis_compras', {})).toEqual({ data: 'con-token', error: null })
    expect(f).not.toHaveBeenCalled()
  })
})

describe('supabaseTienda · supabaseSinSesion', () => {
  it('lo que no es storage.createSignedUrls (from, rpc, storage.upload) usa el cliente real sin sesión en vez de lanzar', async () => {
    real.sinSesionFrom.mockResolvedValue({ data: 'fila', error: null })
    const { supabaseSinSesion } = await cargar()
    expect(await supabaseSinSesion.from('t')).toEqual({ data: 'fila', error: null })
    expect(real.sinSesionFrom).toHaveBeenCalledWith('t')
  })
})

describe('supabaseTienda · otra pestaña inicia sesión', () => {
  it('el evento storage de la clave de Auth carga el cliente real y avisa a los suscritos', async () => {
    const m = await cargar()
    const aviso = vi.fn()
    real.onAuthStateChange.mockImplementation((cb: (e: string) => void) => { cb('SIGNED_IN'); return { data: { subscription: { unsubscribe: vi.fn() } } } })
    m.suscribirCambiosDeAuth(aviso)
    m.precargarClienteSiHaceFalta()
    window.dispatchEvent(new StorageEvent('storage', { key: 'otra-clave' }))
    await Promise.resolve()
    expect(aviso).not.toHaveBeenCalled()
    window.dispatchEvent(new StorageEvent('storage', { key: 'sb-abc-auth-token' }))
    await vi.waitFor(() => expect(aviso).toHaveBeenCalledWith('SIGNED_IN'))
  })
})
