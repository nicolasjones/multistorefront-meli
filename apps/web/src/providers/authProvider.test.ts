import { beforeEach, describe, expect, it, vi } from 'vitest'

const rpc = vi.hoisted(() => vi.fn())
const signInWithPassword = vi.hoisted(() => vi.fn())
const signOut = vi.hoisted(() => vi.fn())
const getSession = vi.hoisted(() => vi.fn())
const maybeSingle = vi.hoisted(() => vi.fn())
const maybeSingleSuperadmin = vi.hoisted(() => vi.fn())
const setMantenerSesion = vi.hoisted(() => vi.fn())
const getMantenerSesion = vi.hoisted(() => vi.fn(() => false))

vi.mock('../lib/supabase', () => ({
  getMantenerSesion,
  setMantenerSesion,
  setIngresoEnCurso: vi.fn(),
  supabaseClient: {
    rpc,
    auth: { signInWithPassword, signOut, getSession },
    from: (tabla: string) => ({
      select: () => ({ eq: () => ({ maybeSingle: tabla === 'superadmins' ? maybeSingleSuperadmin : maybeSingle }) }),
    }),
  },
}))

import {
  authProvider,
  mensajeIngresoBloqueado,
  mensajeIngresoGenerico,
  mensajeIngresoTecnico,
} from './authProvider'
import { CLAVE_MANTENER_SESION, CLAVE_ULTIMA_ACTIVIDAD, INACTIVIDAD_MAXIMA_MS } from '../lib/vencimientoSesion'

const sesion = { user: { id: 'u1' } }

function rpcs(overrides: Record<string, unknown> = {}) {
  rpc.mockImplementation(async (nombre: string) => ({
    data: nombre in overrides ? overrides[nombre] : null,
    error: null,
  }))
}

describe('authProvider.login (F-ACC-01)', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    getMantenerSesion.mockReturnValue(false)
    window.localStorage.clear()
    rpcs()
    signOut.mockResolvedValue({ error: null })
    signInWithPassword.mockResolvedValue({ data: { session: sesion }, error: null })
    maybeSingle.mockResolvedValue({ data: { estado: 'activo' } })
    maybeSingleSuperadmin.mockResolvedValue({ data: null, error: null })
  })

  it('ingresa con credenciales válidas, normaliza el correo y limpia los intentos', async () => {
    const resultado = await authProvider.login({ email: ' Persona@Example.com ', password: 'x', remember: true })

    expect(resultado).toEqual({ success: true, redirectTo: '/' })
    expect(signInWithPassword).toHaveBeenCalledWith({ email: 'persona@example.com', password: 'x' })
    expect(rpc).toHaveBeenCalledWith('limpiar_intentos_acceso')
    expect(setMantenerSesion).toHaveBeenCalledWith(true)
  })

  it('vuelve al destino interno de `to` y descarta destinos externos', async () => {
    const ok = await authProvider.login({ email: 'a@example.com', password: 'x', to: '/clientes?consulta=1' })
    expect(ok).toEqual({ success: true, redirectTo: '/clientes?consulta=1' })
    const ext = await authProvider.login({ email: 'a@example.com', password: 'x', to: '//evil.com' })
    expect(ext).toEqual({ success: true, redirectTo: '/' })
  })

  it('un superadmin sin fila en usuarios_organizacion ingresa (sin membresía no es rechazo)', async () => {
    maybeSingle.mockResolvedValue({ data: null, error: null })
    maybeSingleSuperadmin.mockResolvedValue({ data: { user_id: 'u1' }, error: null })

    const resultado = await authProvider.login({ email: 'super@example.com', password: 'x' })

    expect(resultado).toEqual({ success: true, redirectTo: '/' })
    expect(signOut).not.toHaveBeenCalled()
  })

  it('un removido o una cuenta de cliente (sin membresía y sin ser superadmin) no ingresa y se revoca su sesión', async () => {
    maybeSingle.mockResolvedValue({ data: null, error: null })

    const resultado = await authProvider.login({ email: 'cliente@example.com', password: 'x' })

    expect(resultado.success).toBe(false)
    expect(resultado.error?.message).toBe(mensajeIngresoGenerico)
    expect(signOut).toHaveBeenCalledWith(undefined)
    expect(rpc).not.toHaveBeenCalledWith('limpiar_intentos_acceso')
  })

  it('falla cerrado si no se puede consultar si es superadmin', async () => {
    maybeSingle.mockResolvedValue({ data: null, error: null })
    maybeSingleSuperadmin.mockResolvedValue({ data: null, error: { message: 'red' } })

    const resultado = await authProvider.login({ email: 'x@example.com', password: 'x' })

    expect(resultado.success).toBe(false)
    expect(signOut).toHaveBeenCalledWith({ scope: 'local' })
  })

  it('muestra el mismo mensaje genérico para cualquier fallo de credenciales y registra el intento', async () => {
    signInWithPassword.mockResolvedValue({ data: { session: null }, error: { message: 'Invalid login credentials', code: 'invalid_credentials', status: 400 } })

    const resultado = await authProvider.login({ email: 'no-existe@example.com', password: 'mal' })

    expect(resultado.success).toBe(false)
    expect(resultado.error?.message).toBe(mensajeIngresoGenerico)
    expect(rpc).toHaveBeenCalledWith('registrar_fallo_acceso', { p_correo: 'no-existe@example.com' })
  })

  it('avisa del bloqueo cuando el fallo alcanza el límite', async () => {
    rpcs({ registrar_fallo_acceso: '2026-10-12T10:15:00Z' })
    signInWithPassword.mockResolvedValue({ data: { session: null }, error: { message: 'Invalid', code: 'invalid_credentials', status: 400 } })

    const resultado = await authProvider.login({ email: 'a@example.com', password: 'mal' })

    expect(resultado.error?.message).toBe(mensajeIngresoBloqueado)
  })

  it('no contacta a Auth mientras el correo está bloqueado, aun con credenciales correctas', async () => {
    rpcs({ bloqueo_acceso_cliente: '2026-10-12T10:15:00Z' })

    const resultado = await authProvider.login({ email: 'a@example.com', password: 'bien' })

    expect(resultado.error?.message).toBe(mensajeIngresoBloqueado)
    expect(signInWithPassword).not.toHaveBeenCalled()
  })

  it('rechaza al suspendido con el mensaje genérico y cierra la sesión creada', async () => {
    maybeSingle.mockResolvedValue({ data: { estado: 'suspendido' } })

    const resultado = await authProvider.login({ email: 'a@example.com', password: 'bien' })

    expect(resultado.success).toBe(false)
    expect(resultado.error?.message).toBe(mensajeIngresoGenerico)
    expect(signOut).toHaveBeenCalled()
    expect(rpc).not.toHaveBeenCalledWith('limpiar_intentos_acceso')
  })

  it('si signOut falla al rechazar al suspendido, reintenta descartando la sesión local', async () => {
    maybeSingle.mockResolvedValue({ data: { estado: 'suspendido' } })
    signOut.mockResolvedValueOnce({ error: { message: 'network error' } })

    await authProvider.login({ email: 'a@example.com', password: 'bien' })

    expect(signOut).toHaveBeenNthCalledWith(2, { scope: 'local' })
  })

  it('el rechazo del suspendido restaura la marca previa de «Mantener la sesión»', async () => {
    window.localStorage.setItem('sesion:mantener', 'true')
    maybeSingle.mockResolvedValue({ data: { estado: 'suspendido' } })

    await authProvider.login({ email: 'a@example.com', password: 'bien', remember: false })

    expect(window.localStorage.getItem('sesion:mantener')).toBe('true')
  })

  it('un error de Auth distinto de invalid_credentials conserva el mensaje genérico', async () => {
    signInWithPassword.mockResolvedValue({
      data: { session: null },
      error: { message: 'otro', code: 'validation_failed', status: 400 },
    })

    const resultado = await authProvider.login({ email: 'a@example.com', password: 'x' })

    expect(resultado.error?.message).toBe(mensajeIngresoGenerico)
  })

  it('falla cerrado si la consulta de membresía da error: cierra la sesión y rechaza', async () => {
    maybeSingle.mockResolvedValue({ data: null, error: { message: 'network error' } })

    const resultado = await authProvider.login({ email: 'a@example.com', password: 'bien' })

    expect(resultado.success).toBe(false)
    expect(resultado.error?.message).toBe(mensajeIngresoGenerico)
    expect(signOut).toHaveBeenCalledWith({ scope: 'local' })
    expect(rpc).not.toHaveBeenCalledWith('limpiar_intentos_acceso')
  })

  it('sin «Mantener la sesión iniciada» pide sesión de pestaña', async () => {
    await authProvider.login({ email: 'a@example.com', password: 'bien' })

    expect(setMantenerSesion).toHaveBeenCalledWith(false)
  })

  // MSF-478 / MSF-473: el rechazo del hook llega con el mensaje genérico de credenciales
  // inválidas. Si GoTrue usara otro código, el cliente no consulta ningún bloqueo del
  // servidor (sería un oráculo de enumeración): conserva el mensaje genérico.
  it('si el Auth Hook rechaza con un código distinto de invalid_credentials no consulta el bloqueo del servidor ni cuenta un fallo', async () => {
    signInWithPassword.mockResolvedValue({
      data: { session: null },
      error: { message: 'Invalid login credentials', code: 'hook_rejected', status: 400 },
    })

    const resultado = await authProvider.login({ email: 'a@example.com', password: 'bien' })

    expect(resultado.error?.message).toBe(mensajeIngresoGenerico)
    expect(rpc).not.toHaveBeenCalledWith('bloqueo_acceso_hasta', expect.anything())
    expect(rpc.mock.calls.filter(([n]) => n === 'bloqueo_acceso_cliente')).toHaveLength(1)
    expect(rpc).not.toHaveBeenCalledWith('registrar_fallo_acceso', expect.anything())
  })

  it('el cliente nunca consulta bloqueo_acceso_hasta (cerrada a anon desde MSF-478)', async () => {
    signInWithPassword.mockResolvedValue({
      data: { session: null },
      error: { message: 'Invalid login credentials', code: 'invalid_credentials', status: 400 },
    })

    await authProvider.login({ email: 'a@example.com', password: 'mal' })

    expect(rpc).not.toHaveBeenCalledWith('bloqueo_acceso_hasta', expect.anything())
  })

  it('si el Auth Hook rechaza y GoTrue responde invalid_credentials igual se muestra «bloqueado»', async () => {
    // registrar_fallo_acceso devuelve el bloqueo vigente sin contar otro fallo.
    rpc.mockImplementation(async (nombre: string) => ({
      data: nombre === 'registrar_fallo_acceso' ? '2026-10-12T10:15:00Z' : null,
      error: null,
    }))
    signInWithPassword.mockResolvedValue({
      data: { session: null },
      error: { message: 'Invalid login credentials', code: 'invalid_credentials', status: 400 },
    })

    const resultado = await authProvider.login({ email: 'a@example.com', password: 'mal' })

    expect(resultado.error?.message).toBe(mensajeIngresoBloqueado)
  })

  it('falla cerrado si la consulta de bloqueo da error: rechaza sin contactar a Auth', async () => {
    rpc.mockImplementation(async (nombre: string) =>
      nombre === 'bloqueo_acceso_cliente'
        ? { data: null, error: { message: 'function not found' } }
        : { data: null, error: null },
    )

    const resultado = await authProvider.login({ email: 'a@example.com', password: 'bien' })

    expect(resultado.success).toBe(false)
    expect(resultado.error?.message).toBe(mensajeIngresoTecnico)
    expect(signInWithPassword).not.toHaveBeenCalled()
  })

  it('si signInWithPassword lanza una excepción restaura la marca previa', async () => {
    signInWithPassword.mockRejectedValue(new Error('boom'))

    await expect(
      authProvider.login({ email: 'a@example.com', password: 'x', remember: true }),
    ).rejects.toThrow('boom')

    expect(setMantenerSesion).toHaveBeenNthCalledWith(1, true)
    expect(setMantenerSesion).toHaveBeenLastCalledWith(false)
  })

  it('rechaza con el mensaje genérico si no se puede registrar el fallo', async () => {
    signInWithPassword.mockResolvedValue({ data: { session: null }, error: { message: 'Invalid', code: 'invalid_credentials', status: 400 } })
    rpc.mockImplementation(async (nombre: string) =>
      nombre === 'registrar_fallo_acceso'
        ? { data: null, error: { message: 'rpc error' } }
        : { data: null, error: null },
    )

    const resultado = await authProvider.login({ email: 'a@example.com', password: 'mal' })

    expect(resultado.success).toBe(false)
    expect(resultado.error?.message).toBe(mensajeIngresoGenerico)
  })

  it('no deja persistida la preferencia de mantener sesión si el ingreso falla', async () => {
    signInWithPassword.mockResolvedValue({ data: { session: null }, error: { message: 'Invalid', code: 'invalid_credentials', status: 400 } })

    await authProvider.login({ email: 'a@example.com', password: 'mal', remember: true })

    expect(setMantenerSesion).toHaveBeenNthCalledWith(1, true)
    expect(setMantenerSesion).toHaveBeenLastCalledWith(false)
  })

  it('al fallar restaura la preferencia previa en vez de forzar false', async () => {
    getMantenerSesion.mockReturnValue(true)
    signInWithPassword.mockResolvedValue({ data: { session: null }, error: { message: 'Invalid', code: 'invalid_credentials', status: 400 } })

    await authProvider.login({ email: 'a@example.com', password: 'mal' })

    expect(setMantenerSesion).toHaveBeenLastCalledWith(true)
  })

  it.each([
    ['red caída', { message: 'fetch failed', name: 'AuthRetryableFetchError', status: 0 }, mensajeIngresoTecnico],
    ['400 de otra causa (correo sin confirmar)', { message: 'Email not confirmed', code: 'email_not_confirmed', status: 400 }, mensajeIngresoGenerico],
    ['400 sin código', { message: 'Bad request', status: 400 }, mensajeIngresoGenerico],
    ['rate limit', { message: 'Too many requests', code: 'over_request_rate_limit', status: 429 }, mensajeIngresoTecnico],
    ['error 5xx de Auth', { message: 'Unavailable', status: 503 }, mensajeIngresoTecnico],
  ])('no cuenta como fallo de credenciales: %s', async (_nombre, error, mensaje) => {
    signInWithPassword.mockResolvedValue({ data: { session: null }, error })

    const resultado = await authProvider.login({ email: 'a@example.com', password: 'bien' })

    expect(resultado.success).toBe(false)
    expect(resultado.error?.message).toBe(mensaje)
    expect(rpc).not.toHaveBeenCalledWith('registrar_fallo_acceso', expect.anything())
  })
})

describe('authProvider: cierre y vencimiento de sesión', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    localStorage.clear()
    getSession.mockResolvedValue({ data: { session: { user: { id: 'u1' } } }, error: null })
    signOut.mockResolvedValue({ error: null })
    maybeSingle.mockResolvedValue({ data: { estado: 'activo' }, error: null })
    maybeSingleSuperadmin.mockResolvedValue({ data: null, error: null })
  })

  it('check expulsa a un removido o a una cuenta de cliente sin membresía ni superadmin', async () => {
    getSession.mockResolvedValue({ data: { session: { user: { id: 'removido' } } }, error: null })
    maybeSingle.mockResolvedValue({ data: null, error: null })
    const resultado = await authProvider.check({})
    expect(signOut).toHaveBeenCalled()
    expect(resultado).toMatchObject({ authenticated: false, redirectTo: '/login', logout: true })
  })

  it('check deja pasar a un superadmin sin membresía', async () => {
    getSession.mockResolvedValue({ data: { session: { user: { id: 'super' } } }, error: null })
    maybeSingle.mockResolvedValue({ data: null, error: null })
    maybeSingleSuperadmin.mockResolvedValue({ data: { user_id: 'super' }, error: null })
    expect(await authProvider.check({})).toEqual({ authenticated: true })
    expect(signOut).not.toHaveBeenCalled()
  })

  it('check no expulsa si la consulta de membresía falla (caída de red)', async () => {
    getSession.mockResolvedValue({ data: { session: { user: { id: 'caida' } } }, error: null })
    maybeSingle.mockResolvedValue({ data: null, error: { message: 'red' } })
    expect(await authProvider.check({})).toEqual({ authenticated: true })
    expect(signOut).not.toHaveBeenCalled()
  })

  it('logout cierra la sesión y redirige al ingreso', async () => {
    const resultado = await authProvider.logout({})
    expect(signOut).toHaveBeenCalled()
    expect(resultado).toEqual({ success: true, redirectTo: '/login' })
  })

  it('logout descarta la sesión local si el cierre global falla', async () => {
    signOut.mockResolvedValueOnce({ error: { message: 'red' } })
    const resultado = await authProvider.logout({})
    expect(signOut).toHaveBeenLastCalledWith({ scope: 'local' })
    expect(resultado).toMatchObject({ success: false, redirectTo: '/login' })
  })

  it('check mantiene una sesión con actividad reciente', async () => {
    const resultado = await authProvider.check({})
    expect(resultado).toEqual({ authenticated: true })
  })

  it('check cierra la sesión tras 12 h de inactividad', async () => {
    localStorage.setItem(CLAVE_ULTIMA_ACTIVIDAD, String(Date.now() - INACTIVIDAD_MAXIMA_MS - 1000))
    const resultado = await authProvider.check({})
    expect(signOut).toHaveBeenCalled()
    expect(resultado).toMatchObject({ authenticated: false, redirectTo: '/login' })
  })

  it('check no cierra la sesión con «Mantener la sesión iniciada» aunque pasen más de 12 h', async () => {
    localStorage.setItem(CLAVE_MANTENER_SESION, 'true')
    localStorage.setItem(CLAVE_ULTIMA_ACTIVIDAD, String(Date.now() - INACTIVIDAD_MAXIMA_MS - 1000))
    const resultado = await authProvider.check({})
    expect(signOut).not.toHaveBeenCalled()
    expect(resultado).toEqual({ authenticated: true })
  })

  it('check sin sesión limpia el rastro de actividad', async () => {
    localStorage.setItem(CLAVE_ULTIMA_ACTIVIDAD, String(Date.now()))
    getSession.mockResolvedValue({ data: { session: null }, error: null })
    const resultado = await authProvider.check({})
    expect(localStorage.getItem(CLAVE_ULTIMA_ACTIVIDAD)).toBeNull()
    expect(resultado).toEqual({ authenticated: false, redirectTo: '/login' })
  })

  it('check con sesión pero sin marca de actividad no la cierra y arranca el reloj', async () => {
    const resultado = await authProvider.check({})
    expect(signOut).not.toHaveBeenCalled()
    expect(resultado).toEqual({ authenticated: true })
    expect(localStorage.getItem(CLAVE_ULTIMA_ACTIVIDAD)).not.toBeNull()
  })

  it('check vencido cierra solo la sesión local si el cierre global falla', async () => {
    localStorage.setItem(CLAVE_ULTIMA_ACTIVIDAD, String(Date.now() - INACTIVIDAD_MAXIMA_MS - 1000))
    signOut.mockResolvedValueOnce({ error: { message: 'red' } })
    const resultado = await authProvider.check({})
    expect(signOut).toHaveBeenLastCalledWith({ scope: 'local' })
    expect(localStorage.getItem(CLAVE_ULTIMA_ACTIVIDAD)).toBeNull()
    expect(resultado).toMatchObject({ authenticated: false, redirectTo: '/login', logout: true })
  })
})

describe('authProvider.logout (F-ACC-01, FR-005)', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    signOut.mockResolvedValue({ error: null })
  })

  it('resetea la marca de «Mantener la sesión» al cerrar sesión', async () => {
    const resultado = await authProvider.logout({})

    expect(setMantenerSesion).toHaveBeenCalledWith(false)
    expect(resultado).toEqual({ success: true, redirectTo: '/login' })
  })

  it('conserva la marca si signOut falla (la sesión sigue en localStorage)', async () => {
    signOut.mockResolvedValue({ error: { message: 'red caída' } })

    const resultado = await authProvider.logout({})

    expect(setMantenerSesion).not.toHaveBeenCalled()
    expect(resultado).toMatchObject({ success: false })
  })
})
