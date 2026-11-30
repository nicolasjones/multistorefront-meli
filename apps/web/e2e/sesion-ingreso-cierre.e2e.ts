import { randomUUID } from 'node:crypto'
import { expect, test } from './fixture'
import { clic, rotulo } from './visible'
import { altaUsuario, borrar, borrarUsuario, CONTRASENA_E2E, rest, serviceKey, url } from './soporte/fixtures'

// Ingreso con sesión y cierre de sesión (MSF-119 T020, parte con sesión; MSF-665): una clave incorrecta no entra; con la clave
// correcta la persona llega al panel, la sesión sobrevive a recargar y a abrir otra ruta; «Cerrar sesión» la termina, y desde
// entonces una ruta protegida lleva al ingreso. La parte pública (sin sesión) está en `acceso-publico.e2e.ts`. Requiere el stack
// local y la web servida; siembra con la API admin desde Node. Sin SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY se omite.

test.describe('Sesión · ingreso y cierre (MSF-119 T020)', () => {
  test.skip(!url || !serviceKey, 'Requiere el stack local de Supabase (SUPABASE_URL y SUPABASE_SERVICE_ROLE_KEY).')
  test.setTimeout(180_000)

  test('[MSF-119:T020] una clave incorrecta no entra; la correcta sí, persiste al recargar y «Cerrar sesión» la termina', async ({ page }) => {
    const sufijo = randomUUID().slice(0, 8)
    const correo = `sesion-${sufijo}@example.com`
    let orgId: string | undefined
    let userId: string | undefined
    try {
      const [org] = await rest<{ id: string }>('organizaciones', { nombre: `E2E sesión ${sufijo}` })
      orgId = org.id
      await rest('empresas', { organizacion_id: org.id, nombre: `Empresa sesión ${sufijo}` }, 'dominio')
      userId = await altaUsuario(correo)
      await rest('usuarios_organizacion', { user_id: userId, organizacion_id: org.id, rol_id: 'administrador' })

      await rotulo(page, 'Una clave incorrecta no entra')
      await page.goto('/login')
      await page.getByLabel('Correo').fill(correo)
      await page.getByLabel('Contraseña').fill(`${CONTRASENA_E2E}-mal`)
      const rechazo = page.waitForResponse((r) => r.url().includes('/auth/v1/token') && r.request().method() === 'POST')
      await clic(page, page.getByRole('button', { name: 'Ingresar' }))
      expect((await rechazo).ok()).toBe(false)
      await expect(page).toHaveURL(/\/login/)
      await expect(page.getByRole('button', { name: /^Cuenta de / })).toHaveCount(0)

      await rotulo(page, 'La clave correcta entra al panel')
      await page.getByLabel('Contraseña').fill(CONTRASENA_E2E)
      await clic(page, page.getByRole('button', { name: 'Ingresar' }))
      await expect(page).not.toHaveURL(/\/login/)
      const cuenta = page.getByRole('button', { name: /^Cuenta de / })
      await expect(cuenta).toBeVisible()

      await rotulo(page, 'La sesión sobrevive a recargar y a abrir otra ruta')
      await page.reload()
      await expect(page.getByRole('button', { name: /^Cuenta de / })).toBeVisible()
      await page.goto('/productos')
      await expect(page).toHaveURL(/\/productos/)
      await expect(page.getByRole('button', { name: /^Cuenta de / })).toBeVisible()

      await rotulo(page, 'Cierra la sesión')
      await clic(page, page.getByRole('button', { name: /^Cuenta de / }))
      await clic(page, page.getByRole('menuitem', { name: 'Cerrar sesión' }))
      await expect(page).toHaveURL(/\/login/)
      await expect(page.getByRole('button', { name: /^Cuenta de / })).toHaveCount(0)

      await rotulo(page, 'Una ruta protegida lleva de nuevo al ingreso')
      await page.goto('/productos')
      await expect(page).toHaveURL(/\/login/)
    } finally {
      if (orgId) {
        await borrar(`empresas?organizacion_id=eq.${orgId}`, 'dominio')
        await borrar(`usuarios_organizacion?organizacion_id=eq.${orgId}`)
        await borrar(`organizaciones?id=eq.${orgId}`)
      }
      if (userId) await borrarUsuario(userId)
    }
  })
})
