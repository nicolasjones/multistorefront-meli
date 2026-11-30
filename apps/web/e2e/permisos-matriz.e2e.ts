import { randomUUID } from 'node:crypto'
import type { Page } from '@playwright/test'
import { expect, test } from './fixture'
import { clic, rotulo } from './visible'
import { altaUsuario, borrar, borrarUsuario, CONTRASENA_E2E, rest, serviceKey, url } from './soporte/fixtures'

// Matriz de permisos (F-ROL-02, MSF-125 T043b; MSF-665): el Administrador cambia el nivel de una sección para un rol, guarda y el
// cambio se refleja en la matriz al recargar y en el acceso real de una persona con ese rol (SC-004). El Operador no accede a la matriz ni puede editarla y la columna del Administrador no se edita. La sección que se
// toca es Empresas para el rol Operador: por defecto el Operador no puede editarla y ve «No tenés acceso a esta sección»; con
// Edición entra a la lista. Requiere el stack local y la web servida; siembra con la API admin desde Node. Sin SUPABASE_URL /
// SUPABASE_SERVICE_ROLE_KEY se omite: ver docs/e2e-app.md.

async function ingresar(page: Page, correo: string) {
  await page.goto('/login')
  await page.getByLabel('Correo').fill(correo)
  await page.getByLabel('Contraseña').fill(CONTRASENA_E2E)
  await page.getByRole('button', { name: 'Ingresar' }).click()
  await expect(page).not.toHaveURL(/\/login/)
}

const celda = (page: Page, rol: string, nivel?: string) =>
  page.getByRole('button', { name: new RegExp(`^Empresas, ${rol}: ${nivel ?? '.+'}`) })

test.describe('Matriz de permisos · editar y guardar (F-ROL-02)', () => {
  test.skip(!url || !serviceKey, 'Requiere el stack local de Supabase (SUPABASE_URL y SUPABASE_SERVICE_ROLE_KEY).')
  test.setTimeout(300_000)

  test('[MSF-125:T043b] el Administrador sube Empresas del Operador a Edición y se refleja en su acceso', async ({ browser }) => {
    const sufijo = randomUUID().slice(0, 8)
    const correoAdmin = `admin-mtz-${sufijo}@example.com`
    const correoOperador = `operador-mtz-${sufijo}@example.com`
    let orgId: string | undefined
    const ids: string[] = []
    const contextos = []
    try {
      const [org] = await rest<{ id: string }>('organizaciones', { nombre: `E2E matriz ${sufijo}` })
      orgId = org.id
      await rest('empresas', { organizacion_id: org.id, nombre: `Empresa matriz ${sufijo}`, activa: true }, 'dominio')
      for (const [correo, rol] of [[correoAdmin, 'administrador'], [correoOperador, 'operador']] as const) {
        const id = await altaUsuario(correo)
        ids.push(id)
        await rest('usuarios_organizacion', { user_id: id, organizacion_id: org.id, rol_id: rol })
      }

      const ctxOperador = await browser.newContext()
      contextos.push(ctxOperador)
      const operador = await ctxOperador.newPage()
      await rotulo(operador, 'El Operador, por defecto, no accede a Empresas')
      await ingresar(operador, correoOperador)
      await operador.goto('/empresas')
      await expect(operador.getByText('No tenés acceso a esta sección')).toBeVisible()

      await rotulo(operador, 'El Operador no puede editar la matriz: la sección Roles y permisos le está vedada')
      await operador.goto('/roles')
      // Primero el mensaje real de acceso denegado (se espera a que la guarda resuelva); recién después la ausencia de la matriz.
      await expect(operador.getByText('No tenés acceso a esta sección')).toBeVisible()
      await expect(operador.getByRole('table', { name: 'Matriz de permisos por sección' })).toHaveCount(0)
      await expect(operador.getByRole('button', { name: 'Guardar cambios' })).toHaveCount(0)
      await expect(operador.getByRole('button', { name: /^Empresas, Operador:/ })).toHaveCount(0)

      const ctxAdmin = await browser.newContext()
      contextos.push(ctxAdmin)
      const admin = await ctxAdmin.newPage()
      await rotulo(admin, 'El Administrador abre la matriz')
      await ingresar(admin, correoAdmin)
      await admin.goto('/roles')
      await expect(admin.getByRole('table', { name: 'Matriz de permisos por sección' })).toBeVisible()
      await expect(celda(admin, 'Administrador')).toBeDisabled()
      await expect(celda(admin, 'Administrador')).toHaveAttribute('aria-label', /\(no editable\)/)

      await rotulo(admin, 'Rota la celda hasta Edición (subir nivel: no pide confirmar)')
      for (let i = 0; i < 3; i++) {
        if (((await celda(admin, 'Operador').getAttribute('aria-label')) ?? '').includes(': Edición')) break
        await clic(admin, celda(admin, 'Operador'))
      }
      await expect(celda(admin, 'Operador', 'Edición')).toBeVisible()
      await expect(admin.getByRole('status').filter({ hasText: /cambio(s)? pendiente/ })).toBeVisible()
      await clic(admin, admin.getByRole('button', { name: 'Guardar cambios' }))
      await expect(admin.getByRole('alert').filter({ hasText: 'Cambios guardados.' })).toBeVisible()

      await rotulo(admin, 'Recarga: el nivel persiste')
      await admin.reload()
      await expect(celda(admin, 'Operador', 'Edición')).toBeVisible()
      await expect(admin.getByRole('status').filter({ hasText: 'Sin cambios pendientes.' })).toBeVisible()

      await rotulo(operador, 'El Operador, al recargar, entra a Empresas')
      await operador.goto('/empresas')
      await expect(operador.getByText('No tenés acceso a esta sección')).toHaveCount(0)
      await expect(operador.getByRole('heading', { name: 'Empresas', exact: true }).first()).toBeVisible()
    } finally {
      for (const contexto of contextos) await contexto.close()
      if (orgId) {
        await borrar(`empresas?organizacion_id=eq.${orgId}`, 'dominio')
        await borrar(`usuarios_organizacion?organizacion_id=eq.${orgId}`)
        await borrar(`organizaciones?id=eq.${orgId}`)
      }
      for (const id of ids) await borrarUsuario(id)
    }
  })
})
