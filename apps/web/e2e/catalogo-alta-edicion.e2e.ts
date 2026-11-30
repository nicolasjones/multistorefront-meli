import { randomUUID } from 'node:crypto'
import type { Page } from '@playwright/test'
import { expect, test } from './fixture'
import { clic, escribir, rotulo } from './visible'
import { altaUsuario, borrar, borrarUsuario, CONTRASENA_E2E, leer, rest, serviceKey, url } from './soporte/fixtures'

// Catálogo: crear, editar y desactivar/reactivar un producto (F-CAT-02/03/06, MSF-665; SC-001 y SC-006 del catálogo). El Administrador
// da de alta un producto por el formulario (queda activo), lo edita (nombre y precio persisten), lo desactiva con confirmación (la
// base queda en activo = false y la ficha lo marca «Inactivo») y lo reactiva. Las fotos quedan en las pruebas unitarias del
// formulario. Requiere el stack local y la web servida; siembra con la API admin desde Node. Sin SUPABASE_URL /
// SUPABASE_SERVICE_ROLE_KEY se omite: ver docs/e2e-app.md.

async function ingresar(page: Page, correo: string) {
  await page.goto('/login')
  await page.getByLabel('Correo').fill(correo)
  await page.getByLabel('Contraseña').fill(CONTRASENA_E2E)
  await page.getByRole('button', { name: 'Ingresar' }).click()
  await expect(page).not.toHaveURL(/\/login/)
}

type Fila = { id: string; nombre: string; activo: boolean; precio_lista: number | string }
const producto = (orgId: string, sku: string) =>
  leer<Fila>(`productos?organizacion_id=eq.${orgId}&sku=eq.${encodeURIComponent(sku)}&select=id,nombre,activo,precio_lista`, 'dominio')

test.describe('Catálogo · crear, editar y desactivar (F-CAT)', () => {
  test.skip(!url || !serviceKey, 'Requiere el stack local de Supabase (SUPABASE_URL y SUPABASE_SERVICE_ROLE_KEY).')
  test.setTimeout(300_000)

  test('[MSF-665:T-catalogo] el Administrador crea, edita, desactiva y reactiva un producto', async ({ page }) => {
    const sufijo = randomUUID().slice(0, 8)
    const correo = `admin-cat-${sufijo}@example.com`
    const nombre = `Joystick ${sufijo}`
    const nombreNuevo = `Joystick pro ${sufijo}`
    const sku = `E2E-C-${sufijo}`
    let orgId: string | undefined
    let userId: string | undefined
    try {
      const [org] = await rest<{ id: string }>('organizaciones', { nombre: `E2E catálogo ${sufijo}` })
      orgId = org.id
      await rest('empresas', { organizacion_id: org.id, nombre: `Empresa catálogo ${sufijo}`, activa: true }, 'dominio')
      userId = await altaUsuario(correo)
      await rest('usuarios_organizacion', { user_id: userId, organizacion_id: org.id, rol_id: 'administrador' })

      await rotulo(page, 'Ingresa y crea el producto')
      await ingresar(page, correo)
      await page.goto('/productos/create')
      await expect(page.getByRole('region', { name: 'Precio y costo' })).toBeVisible()
      await page.getByRole('textbox', { name: 'Nombre', exact: true }).fill(nombre)
      await page.getByLabel(/^SKU/).fill(sku)
      await page.getByLabel('Precio de lista (sin IVA)').fill('1500')
      await clic(page, page.getByRole('button', { name: 'Crear producto' }))
      await expect(page.getByText(`${nombre} quedó activo en el catálogo.`)).toBeVisible()
      const [creado] = await producto(org.id, sku)
      expect(creado.nombre).toBe(nombre)
      expect(creado.activo).toBe(true)
      expect(Number(creado.precio_lista)).toBe(1500)

      await rotulo(page, 'Lo edita: nuevo nombre y precio')
      await page.goto(`/productos/${creado.id}/edit`)
      await expect(page.getByRole('textbox', { name: 'Nombre', exact: true })).toHaveValue(nombre)
      await escribir(page, page.getByRole('textbox', { name: 'Nombre', exact: true }), nombreNuevo)
      await page.getByLabel('Precio de lista (sin IVA)').fill('1800')
      await clic(page, page.getByRole('button', { name: 'Guardar cambios' }))
      await expect(page.getByText('Producto guardado')).toBeVisible()
      await expect.poll(async () => (await producto(org.id, sku))[0]?.nombre).toBe(nombreNuevo)
      expect(Number((await producto(org.id, sku))[0].precio_lista)).toBe(1800)

      await rotulo(page, 'Lo desactiva con confirmación')
      await page.goto(`/productos/${creado.id}/edit`)
      await expect(page.getByText('Activo', { exact: true })).toBeVisible()
      await clic(page, page.getByRole('button', { name: `Desactivar ${nombreNuevo}` }))
      const dialogo = page.getByRole('dialog', { name: '¿Desactivar el producto?' })
      await clic(page, dialogo.getByRole('button', { name: 'Desactivar', exact: true }))
      await expect(page.getByText('Inactivo', { exact: true })).toBeVisible()
      await expect.poll(async () => (await producto(org.id, sku))[0]?.activo).toBe(false)

      await rotulo(page, 'Lo reactiva')
      await clic(page, page.getByRole('button', { name: `Activar ${nombreNuevo}` }))
      await expect(page.getByText('Activo', { exact: true })).toBeVisible()
      await expect.poll(async () => (await producto(org.id, sku))[0]?.activo).toBe(true)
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
