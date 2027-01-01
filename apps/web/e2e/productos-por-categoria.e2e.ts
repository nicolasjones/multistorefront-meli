import { randomUUID } from 'node:crypto'
import { expect, test, type Page } from '@playwright/test'
import { CONTRASENA_E2E, altaUsuario, borrar, borrarUsuario, cabeceras, rest, serviceKey, url } from './soporte/fixtures'

// Productos · vista «Por categoría» (F-CAT-19 y F-CAT-20). El Administrador abre Productos (se ve el listado de siempre), cambia a
// «Por categoría», elige una categoría con 22 unidades y 5 tomadas y ve 22 / 5 / 17; ordena por «Stock» (disponible) y con «Stock bajo» (incluye sin stock) acota.
// Requiere el stack local y la web servida; siembra con la API admin desde Node (la service-role key nunca llega al navegador).
// Sin SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY se omite: ver docs/e2e-app.md.

async function actualizar(ruta: string, cuerpo: unknown, esquema: string) {
  const r = await fetch(`${url}/rest/v1/${ruta}`, { method: 'PATCH', headers: cabeceras({ 'content-profile': esquema }), body: JSON.stringify(cuerpo) })
  if (!r.ok) throw new Error(`REST PATCH ${ruta}: ${r.status} ${await r.text()}`)
}

async function ingresar(page: Page, correo: string) {
  await page.goto('/login')
  await page.getByLabel('Correo').fill(correo)
  await page.getByLabel('Contraseña').fill(CONTRASENA_E2E)
  await page.getByRole('button', { name: 'Ingresar' }).click()
  await expect(page).not.toHaveURL(/\/login/)
}

test.describe('Productos · vista por categoría', () => {
  test.skip(!url || !serviceKey, 'Requiere el stack local de Supabase (SUPABASE_URL y SUPABASE_SERVICE_ROLE_KEY).')
  test.setTimeout(180_000)

  test('el listado abre igual que siempre y «Por categoría» muestra stock real, tomado y disponible', async ({ page }) => {
    const sufijo = randomUUID().slice(0, 8)
    const correo = `por-cat-${sufijo}@example.com`
    const categoria = `Joysticks ${sufijo}`
    let orgId: string | undefined
    let userId: string | undefined
    try {
      const [org] = await rest<{ id: string }>('organizaciones', { nombre: `E2E por categoría ${sufijo}` })
      orgId = org.id
      const [empresa] = await rest<{ id: string }>('empresas', { organizacion_id: org.id, nombre: `Tienda ${sufijo}`, activa: true }, 'dominio')
      userId = await altaUsuario(correo)
      await rest('usuarios_organizacion', { user_id: userId, organizacion_id: org.id, rol_id: 'administrador' })
      const [cat] = await rest<{ id: string }>('categorias', { organizacion_id: org.id, nombre: categoria }, 'dominio')
      const productos = await rest<{ id: string; sku: string }>('productos', [
        { organizacion_id: org.id, nombre: `Control ${sufijo}`, sku: `PC-A-${sufijo}`, precio_lista: 10, categoria_id: cat.id },
        { organizacion_id: org.id, nombre: `Cable ${sufijo}`, sku: `PC-B-${sufijo}`, precio_lista: 10, categoria_id: cat.id },
        { organizacion_id: org.id, nombre: `Sin existencias ${sufijo}`, sku: `PC-C-${sufijo}`, precio_lista: 10, categoria_id: cat.id },
      ], 'dominio')
      await rest('producto_empresa', productos.map((p) => ({ producto_id: p.id, empresa_id: empresa.id, organizacion_id: org.id })), 'dominio')
      // La existencia nace en 0 por el disparador de productos.
      await actualizar(`existencias?producto_id=eq.${productos[0].id}`, { cantidad: 22, reservado: 5, minimo: 0 }, 'dominio')
      await actualizar(`existencias?producto_id=eq.${productos[1].id}`, { cantidad: 2, reservado: 0, minimo: 5 }, 'dominio')

      await ingresar(page, correo)
      await page.goto('/productos')
      await expect(page.getByRole('button', { name: 'Listado' })).toHaveAttribute('aria-pressed', 'true')
      await expect(page.getByText(`Control ${sufijo}`)).toBeVisible()

      await page.getByRole('button', { name: 'Por categoría' }).click()
      await expect(page.getByText('Stock real, unidades tomadas por pedidos que esperan mercadería y lo que queda para ofrecer.')).toBeVisible()
      // Solo hay chips de categorías con productos; ninguno de los sembrados queda sin categoría.
      await expect(page.getByRole('button', { name: 'Sin categoría' })).toHaveCount(0)
      await page.getByRole('group', { name: 'Categoría' }).getByRole('button', { name: categoria }).click()
      const fila = page.getByRole('row', { name: new RegExp(`Control ${sufijo}`) })
      await expect(fila.getByRole('cell', { name: '22', exact: true })).toBeVisible()
      await expect(fila.getByRole('cell', { name: '5', exact: true })).toBeVisible()
      await expect(fila.getByRole('cell', { name: /^17\s*Hay$/ })).toBeVisible()
      await expect(fila.getByText(categoria)).toBeVisible()
      await expect(page.getByText('Disponible = stock real menos lo tomado.')).toBeVisible()

      // «Stock»: disponible de menor a mayor (sin existencias 0, cable 2, control 17).
      await page.getByRole('group', { name: 'Ordenar por' }).getByRole('button', { name: 'Stock', exact: true }).click()
      await expect(page.getByRole('row').nth(1)).toContainText(`Sin existencias ${sufijo}`)
      await expect(page.getByRole('row').nth(2)).toContainText(`Cable ${sufijo}`)
      await expect(page.getByRole('row').nth(3)).toContainText(`Control ${sufijo}`)

      await page.getByRole('button', { name: 'Stock bajo · 2' }).click()
      await expect(page.getByText(`Cable ${sufijo}`)).toBeVisible()
      await expect(page.getByText(`Sin existencias ${sufijo}`)).toBeVisible()
      await expect(page.getByText(`Control ${sufijo}`)).toHaveCount(0)

      // El acceso se mantiene al cambiar de categoría.
      await page.getByRole('button', { name: 'Todas las categorías' }).click()
      await expect(page.getByRole('button', { name: 'Stock bajo · 2' })).toHaveAttribute('aria-pressed', 'true')
      await expect(page.getByText(`Control ${sufijo}`)).toHaveCount(0)
    } finally {
      if (orgId) {
        await borrar(`producto_empresa?organizacion_id=eq.${orgId}`, 'dominio')
        await borrar(`productos?organizacion_id=eq.${orgId}`, 'dominio')
        await borrar(`categorias?organizacion_id=eq.${orgId}`, 'dominio')
        await borrar(`empresas?organizacion_id=eq.${orgId}`, 'dominio')
        await borrar(`usuarios_organizacion?organizacion_id=eq.${orgId}`)
        await borrar(`organizaciones?id=eq.${orgId}`)
      }
      if (userId) await borrarUsuario(userId)
    }
  })
})
