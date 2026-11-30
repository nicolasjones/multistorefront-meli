import { randomUUID } from 'node:crypto'
import type { Page } from '@playwright/test'
import { expect, test } from './fixture'
import { clic, escribir, rotulo } from './visible'
import { altaUsuario, borrar, borrarUsuario, CONTRASENA_E2E, leer, rest, serviceKey, url } from './soporte/fixtures'

// Empresas (F-EMP, MSF-138 T011/T017/T021/T025; MSF-665): el Administrador ve las empresas de la organización con su estado, edita
// una (el nombre vacío se rechaza, el cambio persiste), la pausa y la reactiva (el listado y la base lo reflejan) y cambia de empresa
// activa. Dos empresas: se pausa la que NO es la activa para no dejar al Administrador sin empresa. Requiere el stack local y la web
// servida; siembra con la API admin desde Node. Sin SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY se omite: ver docs/e2e-app.md.

async function ingresar(page: Page, correo: string) {
  await page.goto('/login')
  await page.getByLabel('Correo').fill(correo)
  await page.getByLabel('Contraseña').fill(CONTRASENA_E2E)
  await page.getByRole('button', { name: 'Ingresar' }).click()
  await expect(page).not.toHaveURL(/\/login/)
}

test.describe('Empresas · listar, editar, pausar y cambiar (F-EMP)', () => {
  test.skip(!url || !serviceKey, 'Requiere el stack local de Supabase (SUPABASE_URL y SUPABASE_SERVICE_ROLE_KEY).')
  test.setTimeout(300_000)

  test('[MSF-138:T011] el Administrador lista, edita, pausa, reactiva y cambia de empresa', async ({ page }) => {
    const sufijo = randomUUID().slice(0, 8)
    const correo = `admin-emp-${sufijo}@example.com`
    const nombreA = `Alfa ${sufijo}`
    const nombreB = `Beta ${sufijo}`
    const nombreBNuevo = `Beta renombrada ${sufijo}`
    let orgId: string | undefined
    let userId: string | undefined
    try {
      const [org] = await rest<{ id: string }>('organizaciones', { nombre: `E2E empresas ${sufijo}` })
      orgId = org.id
      const [, empresaB] = await rest<{ id: string }>(
        'empresas',
        [
          { organizacion_id: org.id, nombre: nombreA, activa: true },
          { organizacion_id: org.id, nombre: nombreB, activa: true },
        ],
        'dominio',
      )
      userId = await altaUsuario(correo)
      await rest('usuarios_organizacion', { user_id: userId, organizacion_id: org.id, rol_id: 'administrador' })

      await rotulo(page, 'Ingresa como Administrador y abre Empresas')
      await ingresar(page, correo)
      await page.goto('/empresas')
      await expect(page.getByRole('heading', { name: 'Empresas', exact: true }).first()).toBeVisible()
      const filaA = page.getByRole('row', { name: new RegExp(nombreA) })
      const filaB = page.getByRole('row', { name: new RegExp(nombreB) })
      await expect(filaA).toContainText('Activa')
      await expect(filaB).toContainText('Activa')

      await rotulo(page, 'Abre la edición de Beta: un nombre vacío no se guarda')
      await clic(page, page.getByRole('link', { name: `Editar ${nombreB}` }))
      await expect(page).toHaveURL(new RegExp(`/empresas/edit/${empresaB.id}`))
      const campoNombre = page.getByLabel('Nombre comercial')
      await expect(campoNombre).toHaveValue(nombreB)
      await escribir(page, campoNombre, '')
      await clic(page, page.getByRole('button', { name: 'Guardar cambios' }))
      await expect(page).toHaveURL(new RegExp(`/empresas/edit/${empresaB.id}`))
      await expect(campoNombre).toHaveAttribute('aria-invalid', 'true')

      await rotulo(page, 'Cambia el nombre y persiste al recargar')
      await escribir(page, campoNombre, nombreBNuevo)
      await clic(page, page.getByRole('button', { name: 'Guardar cambios' }))
      await expect(page.getByText('Cambios guardados.')).toBeVisible()
      await page.reload()
      await expect(page.getByLabel('Nombre comercial')).toHaveValue(nombreBNuevo)

      await rotulo(page, 'Pausa la tienda de Beta')
      await clic(page, page.getByRole('button', { name: 'Pausar tienda' }))
      await expect(page.getByRole('status').filter({ hasText: 'Pausada' })).toBeVisible()
      await expect(page.getByRole('button', { name: 'Reactivar tienda' })).toBeVisible()
      await expect.poll(async () => (await leer<{ activa: boolean }>(`empresas?id=eq.${empresaB.id}&select=activa`, 'dominio'))[0]?.activa).toBe(false)
      await page.reload()
      await expect(page.getByRole('status').filter({ hasText: 'Pausada' })).toBeVisible()

      await rotulo(page, 'El listado la muestra pausada; Alfa sigue activa')
      await page.goto('/empresas')
      await expect(page.getByRole('row', { name: new RegExp(nombreBNuevo) })).toContainText('Pausada')
      await expect(page.getByRole('row', { name: new RegExp(nombreA) })).toContainText('Activa')

      await rotulo(page, 'La reactiva desde su edición')
      await clic(page, page.getByRole('link', { name: `Editar ${nombreBNuevo}` }))
      await clic(page, page.getByRole('button', { name: 'Reactivar tienda' }))
      await expect(page.getByRole('status').filter({ hasText: 'Activa' })).toBeVisible()
      await expect.poll(async () => (await leer<{ activa: boolean }>(`empresas?id=eq.${empresaB.id}&select=activa`, 'dominio'))[0]?.activa).toBe(true)

      await rotulo(page, 'Cambia de empresa activa')
      const selector = page.getByRole('button', { name: /^Empresa activa:/ })
      const antes = (await selector.getAttribute('aria-label')) ?? ''
      const destino = antes.includes(nombreA) ? nombreBNuevo : nombreA
      await clic(page, selector)
      await clic(page, page.getByRole('menuitem', { name: new RegExp(destino) }))
      await expect(page.getByRole('button', { name: new RegExp(`^Empresa activa: ${destino}`) })).toBeVisible()
    } finally {
      if (orgId) {
        if (userId) await borrar(`usuario_empresa_activa?user_id=eq.${userId}`)
        await borrar(`empresas?organizacion_id=eq.${orgId}`, 'dominio')
        await borrar(`usuarios_organizacion?organizacion_id=eq.${orgId}`)
        await borrar(`organizaciones?id=eq.${orgId}`)
      }
      if (userId) await borrarUsuario(userId)
    }
  })
})
