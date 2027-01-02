import { randomUUID } from 'node:crypto'
import type { Page } from '@playwright/test'
import { expect, test } from './fixture'
import { altaUsuario, borrar, borrarUsuario, CONTRASENA_E2E, rest, serviceKey, url } from './soporte/fixtures'

// F-PRV-10 (MSF-1102): orden de compra rápida. El administrador arma una orden SIN proveedor con un producto que no
// es de ningún proveedor y no está en alerta (CA-PRV-10-1 y -2), la ve en el listado con su número y «Sin definir», y
// después le define el proveedor desde el detalle (CA-PRV-10-4). Requiere el stack local (`pnpm dev:supabase`) y la
// web servida; siembra con la API admin desde Node (la service-role key nunca llega al navegador). Sin SUPABASE_URL /
// SUPABASE_SERVICE_ROLE_KEY el archivo se omite: ver docs/e2e-app.md.
const password = CONTRASENA_E2E

async function ingresar(page: Page, correo: string) {
  await page.goto('/login')
  await page.getByLabel('Correo').fill(correo)
  await page.getByLabel('Contraseña').fill(password)
  await page.getByRole('button', { name: 'Ingresar' }).click()
  await expect(page).not.toHaveURL(/\/login/)
}

test.describe('Orden de compra rápida (MSF-1102)', () => {
  test.skip(!url || !serviceKey, 'Requiere el stack local de Supabase (SUPABASE_URL y SUPABASE_SERVICE_ROLE_KEY).')

  test('[MSF-1102:T008] crea una orden sin proveedor con un producto libre y después define el proveedor', async ({ page }) => {
    // En modo visible (slowMo 350 ms) el recorrido completo pasa del minuto por omisión.
    test.setTimeout(180_000)
    const sufijo = randomUUID().slice(0, 8)
    const correo = `admin-rapida-${sufijo}@example.com`
    const empresa = `Tienda rápida ${sufijo}`
    const proveedor = `Proveedor rápida ${sufijo}`
    const producto = `Producto libre ${sufijo}`
    const sku = `RAP-${sufijo}`

    let orgId: string | undefined
    let idUsuario: string | undefined
    try {
      const [org] = await rest<{ id: string }>('organizaciones', { nombre: `E2E orden rápida ${sufijo}` })
      orgId = org.id
      idUsuario = await altaUsuario(correo)
      await rest('usuarios_organizacion', [{ user_id: idUsuario, organizacion_id: org.id, rol_id: 'administrador' }])
      await rest('empresas', { organizacion_id: org.id, nombre: empresa, activa: true }, 'dominio')
      await rest('proveedores', {
        organizacion_id: org.id, razon_social: proveedor, cuit: '20123456786', activo: true,
      }, 'dominio')
      // Un producto sin proveedor: con el flujo anterior no se podía pedir.
      await rest('productos', {
        organizacion_id: org.id, nombre: producto, sku, precio_lista: 50,
      }, 'dominio')

      await ingresar(page, correo)
      await page.goto('/stock/ordenes-compra')
      await expect(page.getByRole('heading', { name: 'Órdenes de compra' })).toBeVisible()

      // Alta rápida: sin proveedor, el producto se busca por SKU y Enter lo agrega.
      await page.getByRole('button', { name: 'Nueva orden de compra' }).click()
      const alta = page.getByRole('dialog', { name: 'Nueva orden de compra' })
      await alta.getByLabel('Empresa de la compra').click()
      await page.getByRole('option', { name: empresa }).click()
      await expect(alta.getByLabel('Proveedor (opcional)')).toHaveText('Sin definir')
      const buscador = alta.getByLabel('Agregar producto')
      await buscador.fill(sku)
      await buscador.press('Enter')
      await expect(alta.getByText(producto)).toBeVisible()
      await alta.getByLabel(`Cantidad a pedir de ${producto}`).fill('4')
      await expect(alta.getByText('4 unidades a pedir')).toBeVisible()
      await alta.getByRole('button', { name: 'Crear orden' }).click()
      await expect(page.getByText(/Orden creada · pedida por/)).toBeVisible()

      // La orden aparece con su número y «Sin definir».
      const tabla = page.getByRole('table', { name: 'Órdenes de compra a proveedores' })
      await expect(tabla.getByText('Sin definir')).toBeVisible()
      await expect(tabla.getByText('Emitida')).toBeVisible()

      // Completar después: se define el proveedor desde el detalle.
      await tabla.getByRole('button', { name: 'Ver' }).first().click()
      const detalle = page.getByRole('dialog')
      await expect(detalle.getByText(producto)).toBeVisible()
      await expect(detalle.getByText('Sin definir')).toBeVisible()
      await detalle.getByLabel('Definir proveedor').click()
      await page.getByRole('option', { name: proveedor }).click()
      await detalle.getByRole('button', { name: 'Guardar proveedor' }).click()
      await expect(page.getByText('Proveedor definido')).toBeVisible()
      await expect(detalle.getByText(proveedor)).toBeVisible()
      // Con proveedor ya no se ofrece definirlo de nuevo.
      await expect(detalle.getByRole('button', { name: 'Guardar proveedor' })).toHaveCount(0)
    } finally {
      if (orgId) {
        await borrar(`usuarios_organizacion?organizacion_id=eq.${orgId}`)
        await borrar(`organizaciones?id=eq.${orgId}`)
      }
      if (idUsuario) await borrarUsuario(idUsuario)
    }
  })
})
