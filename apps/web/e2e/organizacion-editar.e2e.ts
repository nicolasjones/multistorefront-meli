import { randomUUID } from 'node:crypto'
import type { Page } from '@playwright/test'
import { expect, test } from './fixture'
import { clic, escribir, rotulo } from './visible'
import { altaUsuario, borrar, borrarUsuario, CONTRASENA_E2E, rest, serviceKey, url } from './soporte/fixtures'

// Editar la organización (F-ORG-03, MSF-132 T010/T017; cierra ese «Pendiente» de la tabla de cobertura de docs/e2e-app.md): el
// Administrador cambia el nombre y la zona horaria, la validación rechaza un nombre vacío, los cambios persisten al recargar y la
// lista de empresas de la organización lleva al editor de cada una. El logo (bucket privado + optimización en el navegador) queda
// cubierto por las pruebas unitarias de la pantalla. Requiere el stack local y la web servida; siembra con la API admin desde Node.
// Sin SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY se omite: ver docs/e2e-app.md.

async function ingresar(page: Page, correo: string) {
  await page.goto('/login')
  await page.getByLabel('Correo').fill(correo)
  await page.getByLabel('Contraseña').fill(CONTRASENA_E2E)
  await page.getByRole('button', { name: 'Ingresar' }).click()
  await expect(page).not.toHaveURL(/\/login/)
}

test.describe('Mi organización · editar datos (F-ORG-03)', () => {
  test.skip(!url || !serviceKey, 'Requiere el stack local de Supabase (SUPABASE_URL y SUPABASE_SERVICE_ROLE_KEY).')
  test.setTimeout(300_000)

  test('[MSF-132:T010] el Administrador cambia nombre y zona horaria y los cambios persisten', async ({ page }) => {
    const sufijo = randomUUID().slice(0, 8)
    const correoAdmin = `admin-org-${sufijo}@example.com`
    const nombreInicial = `E2E organización ${sufijo}`
    const nombreNuevo = `Organización renombrada ${sufijo}`
    const empresa = `Empresa org ${sufijo}`
    let orgId: string | undefined
    let userId: string | undefined
    try {
      const [org] = await rest<{ id: string }>('organizaciones', { nombre: nombreInicial })
      orgId = org.id
      await rest('empresas', { organizacion_id: org.id, nombre: empresa }, 'dominio')
      userId = await altaUsuario(correoAdmin)
      await rest('usuarios_organizacion', { user_id: userId, organizacion_id: org.id, rol_id: 'administrador' })

      await rotulo(page, 'Ingresa como Administrador y abre Mi organización')
      await ingresar(page, correoAdmin)
      await page.goto('/organizacion')
      await expect(page.getByRole('heading', { name: 'Mi organización', exact: true }).first()).toBeVisible()
      const campoNombre = page.getByLabel('Nombre de la organización')
      await expect(campoNombre).toHaveValue(nombreInicial)

      await rotulo(page, 'Un nombre vacío no se guarda')
      await escribir(page, campoNombre, '')
      await clic(page, page.getByRole('button', { name: 'Guardar cambios' }))
      await expect(page.getByText('El nombre de la organización es obligatorio.')).toBeVisible()

      await rotulo(page, 'Cambia el nombre y la zona horaria')
      await escribir(page, campoNombre, nombreNuevo)
      await page.getByLabel('Zona horaria').selectOption('America/Montevideo')
      await clic(page, page.getByRole('button', { name: 'Guardar cambios' }))
      await expect(page.getByRole('alert').filter({ hasText: 'Cambios guardados.' })).toBeVisible()

      await rotulo(page, 'Recarga: los cambios persisten')
      await page.reload()
      await expect(page.getByLabel('Nombre de la organización')).toHaveValue(nombreNuevo)
      await expect(page.getByLabel('Zona horaria')).toHaveValue('America/Montevideo')

      await rotulo(page, 'La empresa de la organización lleva a su editor')
      const lista = page.getByRole('list', { name: 'Empresas de la organización' })
      await expect(lista).toContainText(empresa)
      await clic(page, lista.getByRole('link', { name: `Editar ${empresa}` }))
      await expect(page).toHaveURL(/\/empresas\/edit\//)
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
