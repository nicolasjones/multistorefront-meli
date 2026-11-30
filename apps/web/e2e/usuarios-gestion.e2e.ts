import { randomUUID } from 'node:crypto'
import type { Page } from '@playwright/test'
import { expect, test } from './fixture'
import { clic, rotulo } from './visible'
import { altaUsuario, borrar, borrarUsuario, claveAnonima, CONTRASENA_E2E, crearPerfilComoTitular, rest, serviceKey, TOPE_FETCH_MS, url } from './soporte/fixtures'

// Usuarios: editar el rol, suspender y reactivar (F-ROL, MSF-125 T036; cierra ese «Pendiente» de la tabla de cobertura de
// docs/e2e-app.md). El Administrador de una organización propia de la corrida gestiona a una persona con rol Consulta: la edita a
// Operador, la suspende (el diálogo avisa que se conserva su historia) y la reactiva. Además, el servidor rechaza quitarse el último
// administrador: la fila propia no ofrece acciones. Requiere el stack local y la web servida; siembra con la API admin desde Node
// (la service-role key nunca llega al navegador). Sin SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY se omite: ver docs/e2e-app.md.

async function ingresar(page: Page, correo: string) {
  await page.goto('/login')
  await page.getByLabel('Correo').fill(correo)
  await page.getByLabel('Contraseña').fill(CONTRASENA_E2E)
  await page.getByRole('button', { name: 'Ingresar' }).click()
  await expect(page).not.toHaveURL(/\/login/)
}

test.describe('Usuarios · editar, suspender y reactivar (F-ROL)', () => {
  test.skip(!url || !serviceKey, 'Requiere el stack local de Supabase (SUPABASE_URL y SUPABASE_SERVICE_ROLE_KEY).')
  test.setTimeout(300_000)

  test('[MSF-125:T036] el Administrador edita el rol, suspende y reactiva a una persona', async ({ page }) => {
    const sufijo = randomUUID().slice(0, 8)
    const correoAdmin = `admin-usr-${sufijo}@example.com`
    const correoPersona = `persona-usr-${sufijo}@example.com`
    const nombre = `Persona ${sufijo}`
    let orgId: string | undefined
    const ids: string[] = []
    try {
      const [org] = await rest<{ id: string }>('organizaciones', { nombre: `E2E usuarios ${sufijo}` })
      orgId = org.id
      const idAdmin = await altaUsuario(correoAdmin)
      ids.push(idAdmin)
      const idPersona = await altaUsuario(correoPersona)
      ids.push(idPersona)
      await crearPerfilComoTitular(correoPersona, { user_id: idPersona, nombre, apellido: 'Gestionada' })
      await rest('usuarios_organizacion', [
        { user_id: idAdmin, organizacion_id: org.id, rol_id: 'administrador' },
        { user_id: idPersona, organizacion_id: org.id, rol_id: 'consulta' },
      ])

      await rotulo(page, 'Ingresa como Administrador y abre Usuarios')
      await ingresar(page, correoAdmin)
      await page.goto('/usuarios')
      await expect(page.getByRole('heading', { name: 'Usuarios', exact: true }).first()).toBeVisible()
      const fila = page.getByRole('row', { name: new RegExp(`${nombre} Gestionada`) })
      await expect(fila).toContainText('Consulta')
      await expect(fila).toContainText('Activo')

      await rotulo(page, 'Edita el rol: de Consulta a Operador')
      await clic(page, fila.getByRole('button', { name: 'Editar' }))
      const edicion = page.getByRole('dialog', { name: 'Editar usuario' })
      await clic(page, edicion.getByLabel('Rol', { exact: true }))
      await clic(page, page.getByRole('option', { name: 'Operador', exact: true }))
      await clic(page, edicion.getByRole('button', { name: 'Guardar' }))
      await expect(edicion).toBeHidden()
      await expect(page.getByRole('alert').filter({ hasText: 'Usuario guardado' })).toBeVisible()
      await expect(fila).toContainText('Operador')

      await rotulo(page, 'Suspende a la persona')
      await clic(page, fila.getByRole('button', { name: 'Suspender' }))
      const suspension = page.getByRole('dialog', { name: 'Suspender usuario' })
      await expect(suspension).toContainText('Sus cambios anteriores se conservan en Actividad.')
      await clic(page, suspension.getByRole('button', { name: 'Suspender' }))
      await expect(suspension).toBeHidden()
      await expect(page.getByRole('alert').filter({ hasText: 'Usuario suspendido' })).toBeVisible()
      await expect(fila).toContainText('Suspendido')
      await expect(fila.getByRole('button', { name: 'Reactivar' })).toBeVisible()

      await rotulo(page, 'La suspensión persiste al recargar y se reactiva')
      await page.reload()
      await expect(fila).toContainText('Suspendido')
      await clic(page, fila.getByRole('button', { name: 'Reactivar' }))
      await expect(page.getByRole('alert').filter({ hasText: 'Usuario reactivado' })).toBeVisible()
      await expect(fila).toContainText('Activo')
      await expect(fila.getByRole('button', { name: 'Suspender' })).toBeVisible()

      // La fila propia (el único administrador) no ofrece editar, suspender ni remover: la base lo rechazaría (22023).
      await rotulo(page, 'La fila propia no ofrece acciones')
      const propia = page.getByRole('row').filter({ hasText: 'Administrador' }).filter({ hasNotText: nombre })
      await expect(propia).toHaveCount(1)
      await expect(propia.getByRole('button', { name: 'Editar' })).toHaveCount(0)
      await expect(propia.getByRole('button', { name: 'Suspender' })).toHaveCount(0)
      await expect(propia.getByRole('button', { name: 'Remover' })).toHaveCount(0)

      // El servidor también lo rechaza si alguien lo intenta por fuera de la pantalla: el único administrador no puede removerse
      // a sí mismo (RPC `remover_miembro` con su propia sesión; la organización conserva su administrador).
      const sesion = await fetch(`${url}/auth/v1/token?grant_type=password`, {
        signal: AbortSignal.timeout(TOPE_FETCH_MS),
        method: 'POST',
        signal: AbortSignal.timeout(TOPE_FETCH_MS),
        headers: { apikey: claveAnonima(), 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: correoAdmin, password: CONTRASENA_E2E }),
      })
      expect(sesion.ok).toBe(true)
      const { access_token: token } = (await sesion.json()) as { access_token: string }
      const rechazo = await fetch(`${url}/rest/v1/rpc/remover_miembro`, {
        signal: AbortSignal.timeout(TOPE_FETCH_MS),
        method: 'POST',
        signal: AbortSignal.timeout(TOPE_FETCH_MS),
        headers: { apikey: claveAnonima(), Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ p_target_user_id: idAdmin }),
      })
      expect(rechazo.ok).toBe(false)
      expect(['22023', '23514']).toContain(((await rechazo.json()) as { code: string }).code)
      await page.reload()
      await expect(page.getByRole('row').filter({ hasText: 'Administrador' }).filter({ hasNotText: nombre })).toHaveCount(1)
    } finally {
      if (orgId) {
        await borrar(`usuarios_organizacion?organizacion_id=eq.${orgId}`)
        await borrar(`organizaciones?id=eq.${orgId}`)
      }
      for (const id of ids) await borrarUsuario(id)
    }
  })
})
