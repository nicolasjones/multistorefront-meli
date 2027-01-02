import { randomUUID } from 'node:crypto'
import { abrirContextoGrabado, cerrarContextoGrabado, expect, test } from './fixture'
import { ingresar, serviceKey, url } from './importaciones-soporte'
import { altaUsuario, borrar, borrarUsuario, limpiarOrganizacion, rest, sql } from './soporte/fixtures'

// F-PRV-12 (MSF-1104): aviso «Llegó tu pedido». Una persona administra la orden y pone en «Pedido por» a otra; quien recibe
// registra el ingreso desde esa orden (el mensaje dice a quién se le avisó) y quien pidió ve «Llegó tu pedido» en su campanita,
// que la lleva al detalle de la orden (CA-PRV-12-1). Requiere el stack local (`pnpm dev:supabase`) y la web servida; siembra con la
// API admin desde Node (la service-role key nunca llega al navegador). Sin SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY el archivo se
// omite: ver docs/e2e-app.md.
test.describe('Aviso «Llegó tu pedido» (MSF-1104)', () => {
  test.skip(!url || !serviceKey, 'Requiere el stack local de Supabase (SUPABASE_URL y SUPABASE_SERVICE_ROLE_KEY).')
  test.use({ actionTimeout: 30_000, navigationTimeout: 60_000 })

  test('[MSF-1104:T024] otra persona recibe la orden y quien pidió ve el aviso en la campanita', async ({ browser }, testInfo) => {
    test.setTimeout(240_000)
    const sufijo = randomUUID().slice(0, 8)
    const correos = { recibe: `recibe-${sufijo}@example.com`, pidio: `pidio-${sufijo}@example.com` }
    const nombrePidio = `Emilse ${sufijo}`
    const empresa = `Tienda pedido ${sufijo}`
    const proveedor = `Proveedor pedido ${sufijo}`
    const producto = `Producto pedido ${sufijo}`
    const sku = `PED-${sufijo}`
    const usuarios: string[] = []
    let orgId: string | undefined
    const sesionRecibe = await abrirContextoGrabado(browser, testInfo)
    const sesionPidio = await abrirContextoGrabado(browser, testInfo, 'pidio', { video: 'off' })
    try {
      ;[{ id: orgId }] = await rest<{ id: string }>('organizaciones', [{ nombre: `E2E llegó tu pedido ${sufijo}` }])
      for (const correo of Object.values(correos)) {
        const id = await altaUsuario(correo)
        usuarios.push(id)
        await rest('usuarios_organizacion', { user_id: id, organizacion_id: orgId, rol_id: 'administrador' })
      }
      await sql('insert into public.perfiles_usuario (user_id, nombre, apellido) values ($1, $2, $3)', [usuarios[1], 'Emilse', sufijo])
      await rest('empresas', { organizacion_id: orgId, nombre: empresa, activa: true }, 'dominio')
      await rest('proveedores', { organizacion_id: orgId, razon_social: proveedor, cuit: '20123456786', activo: true }, 'dominio')
      await rest('productos', { organizacion_id: orgId, nombre: producto, sku, precio_lista: 50 }, 'dominio')

      const recibe = sesionRecibe.page
      await ingresar(recibe, correos.recibe)

      // 1. Quien recibe crea la orden a nombre de Emilse.
      await recibe.goto('/stock/ordenes-compra')
      await recibe.getByRole('button', { name: 'Nueva orden de compra' }).click()
      const alta = recibe.getByRole('dialog', { name: 'Nueva orden de compra' })
      await alta.getByLabel('Empresa de la compra').click()
      await recibe.getByRole('option', { name: empresa }).click()
      await alta.getByLabel('Pedido por').click()
      await recibe.getByRole('option', { name: new RegExp(`^${nombrePidio}`) }).click()
      const buscador = alta.getByLabel('Agregar producto')
      await buscador.fill(sku)
      await buscador.press('Enter')
      await alta.getByLabel(`Cantidad a pedir de ${producto}`).fill('3')
      await alta.getByRole('button', { name: 'Crear orden' }).click()
      await expect(recibe.getByText(/Orden creada · pedida por/)).toBeVisible()

      // 2. Registra el ingreso desde la orden: el mensaje dice a quién se le avisó (RF-PRV-11-4).
      await recibe.goto('/stock/ingresos')
      await recibe.getByRole('combobox', { name: 'Traer de una orden de compra' }).click()
      await recibe.getByRole('option', { name: /^Orden 1/ }).click()
      await expect(recibe.getByText('Cargamos los productos de la orden 1. Revisá las cantidades que llegaron.')).toBeVisible()
      await recibe.locator('form').getByRole('combobox', { name: 'Proveedor', exact: true }).click()
      await recibe.getByRole('option', { name: proveedor }).click()
      await recibe.getByRole('button', { name: 'Registrar ingreso' }).click()
      await expect(recibe.getByText(new RegExp(`Orden 1 recibida · le avisamos a ${nombrePidio} que llegó su pedido`))).toBeVisible()

      // 3. Quien pidió ve «Llegó tu pedido» en su campanita, sin precios, y el toque lleva a la orden.
      const pidio = sesionPidio.page
      await ingresar(pidio, correos.pidio)
      await pidio.getByRole('button', { name: /^Notificaciones/ }).click()
      await expect(pidio.getByRole('dialog', { name: 'Notificaciones' })).toBeVisible()
      await expect(pidio.getByText(new RegExp(`Orden: 1 · Proveedor: ${proveedor} · Recibida el: `))).toBeVisible()
      await pidio.getByRole('button', { name: /Llegó tu pedido/ }).click()
      await expect(pidio).toHaveURL(/\/stock\/ordenes-compra\?orden=/)
      await expect(pidio.getByRole('dialog').getByText(proveedor)).toBeVisible()

      // 4. Quien recibió no se avisa a sí mismo: su campanita no tiene el aviso.
      await recibe.getByRole('button', { name: /^Notificaciones/ }).click()
      await expect(recibe.getByRole('dialog', { name: 'Notificaciones' })).toBeVisible()
      await expect(recibe.getByRole('button', { name: /Llegó tu pedido/ })).toHaveCount(0)
    } finally {
      await cerrarContextoGrabado(sesionRecibe.contexto, sesionRecibe.page, testInfo)
      await cerrarContextoGrabado(sesionPidio.contexto, sesionPidio.page, testInfo)
      if (orgId) {
        await sql('delete from public.avisos_pendientes where organizacion_id = $1', [orgId]).catch((e) => console.warn(`limpieza E2E: avisos_pendientes → ${(e as Error).message}`))
        await borrar(`usuarios_organizacion?organizacion_id=eq.${orgId}`)
        await limpiarOrganizacion(orgId)
      }
      for (const id of usuarios) await borrarUsuario(id)
    }
  })
})
