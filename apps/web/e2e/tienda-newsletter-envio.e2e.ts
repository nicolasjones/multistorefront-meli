import { randomUUID } from 'node:crypto'
import { expect, test } from './fixture'
import { CONTRASENA_E2E, altaUsuario, borrarUsuario, cabeceras, fijarBanderaPlataforma, leer, limpiarOrganizacion, rest, serviceKey, url } from './soporte/fixtures'

// Newsletter, lado del PANEL sin SMTP (MSF-978, spec newsletter-de-la-tienda, T034 parcial): el administrador de una tienda propia
// de la corrida activa el interruptor, redacta un borrador, mira la vista previa (el HTML que recibirán los suscriptores, con el
// enlace de baja), envía a los suscriptores confirmados, repite el pedido con la misma clave (idempotente), prueba que un envío
// cerrado no se edita ni se reenvía con otra clave, y cancela lo que aún no salió. Todo entra por las RPC de negocio con la sesión de
// la persona (RLS y roles de verdad); la service-role solo SIEMBRA lo que el alta real también hace (organización, tienda, usuarios
// de Auth, suscriptores ya confirmados) y fija la bandera `newsletter`, que se devuelve a su valor previo al terminar.
//
// QUEDA FUERA (necesita infraestructura que el CI no tiene): que el flow `correo-masivo` de Kestra tome la campaña y la entregue por
// el SMTP real, la entregabilidad y la prueba al correo del autor. Eso se verifica con `scripts/verificar-newsletter-smtp.mjs`
// contra un buzón de pruebas (docs/newsletter.md, «Verificación contra SMTP real»). Requiere el stack local; sin
// SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY se omite. Corre en el job `e2e-tienda` (filtro `e2e/tienda-`).

async function sesionDe(correo: string): Promise<string> {
  const r = await fetch(`${url}/auth/v1/token?grant_type=password`, { method: 'POST', headers: cabeceras(), body: JSON.stringify({ email: correo, password: CONTRASENA_E2E }) })
  if (!r.ok) throw new Error(`sesión de ${correo}: ${r.status} ${await r.text()}`)
  return ((await r.json()) as { access_token: string }).access_token
}

type Respuesta<T> = { ok: boolean; estado: number; cuerpo: T & { code?: string; hint?: string; message?: string } }

// RPC de `public` con la sesión de la persona; devuelve también los errores (código de Postgres en `cuerpo.code`).
async function rpc<T = unknown>(token: string, funcion: string, argumentos: unknown): Promise<Respuesta<T>> {
  const r = await fetch(`${url}/rest/v1/rpc/${funcion}`, {
    method: 'POST',
    headers: cabeceras({ authorization: `Bearer ${token}`, 'content-profile': 'public', 'accept-profile': 'public' }),
    body: JSON.stringify(argumentos),
  })
  return { ok: r.ok, estado: r.status, cuerpo: (await r.json().catch(() => ({}))) as Respuesta<T>['cuerpo'] }
}

test.describe('Newsletter · panel: redactar, enviar y cancelar (sin SMTP)', () => {
  test.skip(!url || !serviceKey, 'Requiere el stack local de Supabase (SUPABASE_URL y SUPABASE_SERVICE_ROLE_KEY).')
  test.describe.configure({ mode: 'serial' })
  test.setTimeout(120_000)

  let banderaPrevia: boolean | null = null
  let sufijo = ''
  let org = ''
  let empresa = ''
  let adminId = ''
  let token = ''
  let correo = ''
  const mensaje = () => `Novedades de la semana ${sufijo}`

  async function sembrarConfirmado(nombre: string) {
    await rest(
      'newsletter_suscriptores',
      [{ organizacion_id: org, empresa_id: empresa, correo: `${nombre}-${sufijo}@example.com`, version_consentimiento: 'newsletter-v1', estado: 'confirmado', confirmado_en: new Date().toISOString() }],
      'dominio',
      'return=minimal',
    )
  }

  test.beforeAll(async () => {
    banderaPrevia = await fijarBanderaPlataforma('newsletter', true)
    test.skip(banderaPrevia === null, 'La base no tiene la bandera `newsletter`.')
    sufijo = randomUUID().slice(0, 8)
    const [organizacion] = await rest<{ id: string }>('organizaciones', { nombre: `E2E newsletter ${sufijo}` })
    org = organizacion.id
    const [emp] = await rest<{ id: string }>('empresas', { organizacion_id: org, nombre: `Tienda newsletter ${sufijo}`, activa: true }, 'dominio')
    empresa = emp.id
    await rest('tiendas', { organizacion_id: org, empresa_id: empresa, dominio: `nl-${sufijo}.localhost` }, 'dominio')
    correo = `admin-nl-${sufijo}@example.com`
    adminId = await altaUsuario(correo)
    await rest('usuarios_organizacion', { user_id: adminId, organizacion_id: org, rol_id: 'administrador' })
    await rest('usuario_empresa_activa', { user_id: adminId, empresa_id: empresa })
    token = await sesionDe(correo)
  })

  test.afterAll(async () => {
    const pasos: Array<() => Promise<unknown>> = [
      async () => (adminId ? borrarUsuario(adminId) : undefined),
      async () => (org ? limpiarOrganizacion(org) : undefined),
      async () => (banderaPrevia !== null ? fijarBanderaPlataforma('newsletter', banderaPrevia) : undefined),
    ]
    // Cada paso corre aunque falle el anterior: la bandera global tiene que volver a su valor previo.
    for (const paso of pasos) await paso().catch((e) => console.warn('Limpieza del E2E de newsletter:', e))
  })

  test('sin el interruptor de la tienda no se envía; con él, la vista previa muestra el HTML real y el enlace de baja', async () => {
    // Borrador (necesita la bandera, no el interruptor) y envío sin el interruptor ni suscriptores: rechazado con una pista clara.
    const guardado = await rpc<{ id: string; version: number }>(token, 'guardar_newsletter', {
      p_id: null, p_version: null, p_empresa: empresa, p_nombre: `Semanal ${sufijo}`, p_asunto: `Asunto ${sufijo}`, p_mensaje: mensaje(), p_destacados: false, p_promociones: false,
    })
    expect(guardado.ok, JSON.stringify(guardado.cuerpo)).toBe(true)
    const sinInterruptor = await rpc(token, 'enviar_newsletter', { p_id: guardado.cuerpo.id, p_version: guardado.cuerpo.version, p_clave: randomUUID() })
    expect(sinInterruptor.ok).toBe(false)
    expect(sinInterruptor.cuerpo.code).toBe('22023')
    expect(sinInterruptor.cuerpo.hint).toBe('tienda_apagada')

    const activa = await rpc<{ activo: boolean }>(token, 'guardar_newsletter_configuracion', { p_empresa: empresa, p_activo: true })
    expect(activa.ok, JSON.stringify(activa.cuerpo)).toBe(true)
    expect(activa.cuerpo.activo).toBe(true)

    const previa = await rpc<{ html: string; confirmados: number }>(token, 'vista_previa_newsletter', { p_empresa: empresa, p_mensaje: mensaje(), p_destacados: false, p_promociones: false })
    expect(previa.ok, JSON.stringify(previa.cuerpo)).toBe(true)
    expect(previa.cuerpo.confirmados).toBe(0)
    expect(previa.cuerpo.html).toContain(mensaje())
    expect(previa.cuerpo.html).toContain(`https://nl-${sufijo}.localhost/newsletter/baja/ejemplo`)

    // Con la tienda activa pero sin confirmados, el envío tampoco sale (nada se escribe).
    const sinConfirmados = await rpc(token, 'enviar_newsletter', { p_id: guardado.cuerpo.id, p_version: guardado.cuerpo.version, p_clave: randomUUID() })
    expect(sinConfirmados.cuerpo.code).toBe('22023')
    expect(sinConfirmados.cuerpo.hint).toBe('sin_destinatarios')
  })

  test('el envío congela la foto de confirmados, es idempotente con la misma clave y cierra el borrador', async () => {
    await sembrarConfirmado('uno')
    await sembrarConfirmado('dos')
    // Un pendiente no recibe nada.
    await rest(
      'newsletter_suscriptores',
      [{ organizacion_id: org, empresa_id: empresa, correo: `pendiente-${sufijo}@example.com`, version_consentimiento: 'newsletter-v1' }],
      'dominio',
      'return=minimal',
    )
    const [borrador] = await leer<{ id: string; version: number }>(`newsletters?select=id,version&empresa_id=eq.${empresa}`, 'dominio')
    const clave = randomUUID()
    const envio = await rpc<{ campana_id: string; destinatarios: number }>(token, 'enviar_newsletter', { p_id: borrador.id, p_version: borrador.version, p_clave: clave })
    expect(envio.ok, JSON.stringify(envio.cuerpo)).toBe(true)
    expect(envio.cuerpo.destinatarios).toBe(2)

    // La campaña queda con los 2 confirmados `pendiente` de entrega (el flow `correo-masivo` los toma después).
    const destinatarios = await leer<{ correo: string; estado: string }>(`campana_correo_destinatarios?select=correo,estado&campana_id=eq.${envio.cuerpo.campana_id}`, 'dominio')
    expect(destinatarios.map((d) => d.estado)).toEqual(['pendiente', 'pendiente'])
    expect(destinatarios.some((d) => d.correo.startsWith('pendiente-'))).toBe(false)

    // Mismo pedido repetido: devuelve la misma campaña sin duplicar destinatarios.
    const repetido = await rpc<{ campana_id: string; destinatarios: number }>(token, 'enviar_newsletter', { p_id: borrador.id, p_version: borrador.version, p_clave: clave })
    expect(repetido.ok).toBe(true)
    expect(repetido.cuerpo.campana_id).toBe(envio.cuerpo.campana_id)
    expect(repetido.cuerpo.destinatarios).toBe(2)

    // Otra clave sobre un envío cerrado, o editarlo, es un error de estado: PostgREST lo informa como PT409 (la función lanza 55000).
    const otraClave = await rpc(token, 'enviar_newsletter', { p_id: borrador.id, p_version: borrador.version, p_clave: randomUUID() })
    expect(otraClave.cuerpo.code).toBe('PT409')
    const edicion = await rpc(token, 'guardar_newsletter', {
      p_id: borrador.id, p_version: borrador.version + 1, p_empresa: empresa, p_nombre: `Semanal ${sufijo}`, p_asunto: 'Otro asunto', p_mensaje: 'Otro', p_destacados: false, p_promociones: false,
    })
    expect(edicion.cuerpo.code).toBe('PT409')
  })

  test('cancelar omite lo pendiente (motivo «Cancelado») y repetirlo no hace nada', async () => {
    const [enviado] = await leer<{ id: string; campana_id: string }>(`newsletters?select=id,campana_id&empresa_id=eq.${empresa}&enviada_en=not.is.null`, 'dominio')
    const cancelado = await rpc<{ cancelados: number }>(token, 'cancelar_envio_newsletter', { p_id: enviado.id })
    expect(cancelado.ok, JSON.stringify(cancelado.cuerpo)).toBe(true)
    expect(cancelado.cuerpo.cancelados).toBe(2)
    const filas = await leer<{ estado: string; error: string | null }>(`campana_correo_destinatarios?select=estado,error&campana_id=eq.${enviado.campana_id}`, 'dominio')
    expect(filas.every((f) => f.estado === 'omitido' && f.error === 'Cancelado')).toBe(true)
    const otraVez = await rpc<{ cancelados: number }>(token, 'cancelar_envio_newsletter', { p_id: enviado.id })
    expect(otraVez.cuerpo.cancelados).toBe(0)
  })
})
