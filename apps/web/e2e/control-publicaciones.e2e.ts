import { randomUUID } from 'node:crypto'
import type { Page } from '@playwright/test'
import { expect, test } from './fixture'
import { rotulo } from './visible'
import { altaUsuario, borrar, borrarUsuario, rest, serviceKey, url } from './soporte/fixtures'

// Recorrido de Control de publicaciones (Canales → Control de publicaciones): el Administrador registra una publicación de Mercado
// Libre, la edita, ve los dos movimientos en el Historial y su fila en la Productividad. Requiere el stack local (`pnpm dev:supabase`)
// y la web servida; siembra con la API admin desde Node (la service-role key nunca llega al navegador). La publicación NO se siembra
// por REST: se carga por la pantalla, que escribe con la RPC `guardar_publicacion_control`. Sin SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY
// el archivo se omite: ver docs/e2e-app.md.

const password = 'Correcta-12345!'

async function ingresar(page: Page, correo: string) {
  await page.goto('/login')
  await page.getByLabel('Correo').fill(correo)
  await page.getByLabel('Contraseña').fill(password)
  await page.getByRole('button', { name: 'Ingresar' }).click()
  await expect(page).not.toHaveURL(/\/login/)
}

test.describe('Control de publicaciones de Mercado Libre', () => {
  test.skip(!url || !serviceKey, 'Requiere el stack local de Supabase (SUPABASE_URL y SUPABASE_SERVICE_ROLE_KEY).')

  test('registrar una publicación, editarla, ver el historial y la productividad', async ({ page }) => {
    test.setTimeout(150_000)
    const sufijo = randomUUID().slice(0, 8)
    const correo = `admin-control-${sufijo}@example.com`
    const tienda = `Tienda Control ${sufijo}`
    const producto = `Zapato control ${sufijo}`

    let orgId: string | undefined
    const ids: string[] = []
    try {
      const [org] = await rest<{ id: string }>('organizaciones', { nombre: `E2E control publicaciones ${sufijo}` })
      orgId = org.id
      await rest('empresas', [{ organizacion_id: org.id, nombre: tienda }], 'dominio')
      await rest('productos', [{ organizacion_id: org.id, nombre: producto, sku: `E2E-CP-${sufijo}`, precio_lista: 10 }], 'dominio')
      const idAdmin = await altaUsuario(correo)
      ids.push(idAdmin)
      await rest('usuarios_organizacion', [{ user_id: idAdmin, organizacion_id: org.id, rol_id: 'administrador' }])

      await rotulo(page, 'Ingresa como Administrador')
      await ingresar(page, correo)
      await rotulo(page, 'Abre Control de publicaciones')
      await page.goto('/mercado-libre/control-publicaciones')
      await expect(page.getByRole('heading', { name: 'Control de publicaciones' })).toBeVisible()
      await expect(page.getByText('Todavía no registraste ninguna publicación')).toBeVisible()

      await rotulo(page, 'Registra una publicación')
      await page.getByRole('button', { name: '+ Registrar publicación' }).click()
      const alta = page.getByRole('dialog', { name: 'Registrar publicación' })
      await alta.getByRole('combobox', { name: /Producto/ }).fill(producto)
      await page.getByRole('option', { name: new RegExp(producto) }).click()
      await alta.getByLabel(/^Cuenta/).fill('M1')
      await alta.getByRole('button', { name: 'Guardar' }).click()
      await expect(alta).toBeHidden()
      await expect(page.getByText('Publicación registrada.')).toBeVisible()
      const registro = page.getByRole('table', { name: 'Publicaciones registradas' })
      await expect(registro.getByText(producto)).toBeVisible()

      await rotulo(page, 'La edita: cambia la cantidad')
      await page.getByRole('button', { name: new RegExp(`^Editar la publicación de ${producto}`) }).click()
      const edicion = page.getByRole('dialog', { name: 'Editar publicación' })
      await edicion.getByLabel('Cantidad').fill('4')
      await edicion.getByRole('button', { name: 'Guardar' }).click()
      await expect(edicion).toBeHidden()
      await expect(page.getByText('Publicación actualizada.')).toBeVisible()

      await rotulo(page, 'El Historial muestra el alta y la edición')
      await page.getByRole('tab', { name: 'Historial' }).click()
      const historial = page.getByRole('table', { name: 'Historial de cambios' })
      await expect(historial.getByText('Registró la publicación')).toBeVisible()
      await expect(historial.getByText('Editó la publicación')).toBeVisible()

      await rotulo(page, 'La Productividad suma la publicación a quien la cargó')
      await page.getByRole('tab', { name: 'Productividad' }).click()
      const productividad = page.getByRole('table', { name: 'Productividad por persona' })
      await expect(productividad.getByRole('row')).toHaveCount(2)
      await expect(productividad.getByRole('progressbar')).toHaveAttribute('aria-valuenow', '100')
    } finally {
      // Limpieza: el Supabase local no acumula organizaciones ni usuarios sembrados (las publicaciones caen con la empresa).
      if (orgId) {
        await borrar(`usuarios_organizacion?organizacion_id=eq.${orgId}`)
        await borrar(`empresas?organizacion_id=eq.${orgId}`, 'dominio')
        await borrar(`productos?organizacion_id=eq.${orgId}`, 'dominio')
        await borrar(`organizaciones?id=eq.${orgId}`)
      }
      for (const id of ids) await borrarUsuario(id)
    }
  })
})
