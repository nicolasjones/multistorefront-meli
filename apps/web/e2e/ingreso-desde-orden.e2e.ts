import { randomUUID } from 'node:crypto'
import type { Page } from '@playwright/test'
import { expect, test } from './fixture'
import { altaUsuario, borrar, borrarUsuario, CONTRASENA_E2E, limpiarOrganizacion, rest, serviceKey, url } from './soporte/fixtures'

// F-PRV-11 (MSF-1103): ingreso de mercadería desde una orden de compra. El administrador crea una orden SIN proveedor, la
// trae en «Nuevo ingreso» (se cargan sus productos y avisa), corrige una cantidad, elige el proveedor y registra: la orden
// queda «Recibida», el stock sube por lo ingresado y el historial enlaza el ingreso con la orden (CA-PRV-11-1, -2 y -8).
// Requiere el stack local (`pnpm dev:supabase`) y la web servida; siembra con la API admin desde Node (la service-role key
// nunca llega al navegador) solo en tablas con permiso de `service_role`. Sin SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY el
// archivo se omite: ver docs/e2e-app.md.
const password = CONTRASENA_E2E

async function ingresar(page: Page, correo: string) {
  await page.goto('/login')
  await page.getByLabel('Correo').fill(correo)
  await page.getByLabel('Contraseña').fill(password)
  await page.getByRole('button', { name: 'Ingresar' }).click()
  await expect(page).not.toHaveURL(/\/login/)
}

test.describe('Ingreso desde una orden de compra (MSF-1103)', () => {
  test.skip(!url || !serviceKey, 'Requiere el stack local de Supabase (SUPABASE_URL y SUPABASE_SERVICE_ROLE_KEY).')

  test('[MSF-1103:T017] trae una orden sin proveedor al ingreso, la recibe y el stock sube', async ({ page }) => {
    // En modo visible (slowMo 350 ms) el recorrido completo pasa del minuto por omisión.
    test.setTimeout(180_000)
    const sufijo = randomUUID().slice(0, 8)
    const correo = `admin-desde-orden-${sufijo}@example.com`
    const empresa = `Tienda desde orden ${sufijo}`
    const proveedor = `Proveedor desde orden ${sufijo}`
    const producto = `Producto desde orden ${sufijo}`
    const sku = `ORD-${sufijo}`

    let orgId: string | undefined
    let idUsuario: string | undefined
    try {
      const [org] = await rest<{ id: string }>('organizaciones', { nombre: `E2E ingreso desde orden ${sufijo}` })
      orgId = org.id
      idUsuario = await altaUsuario(correo)
      await rest('usuarios_organizacion', [{ user_id: idUsuario, organizacion_id: org.id, rol_id: 'administrador' }])
      await rest('empresas', { organizacion_id: org.id, nombre: empresa, activa: true }, 'dominio')
      await rest('proveedores', {
        organizacion_id: org.id, razon_social: proveedor, cuit: '20123456786', activo: true,
      }, 'dominio')
      await rest('productos', { organizacion_id: org.id, nombre: producto, sku, precio_lista: 50 }, 'dominio')

      await ingresar(page, correo)

      // 1. La orden se arma por la pantalla, sin proveedor.
      await page.goto('/stock/ordenes-compra')
      await page.getByRole('button', { name: 'Nueva orden de compra' }).click()
      const alta = page.getByRole('dialog', { name: 'Nueva orden de compra' })
      await alta.getByLabel('Empresa de la compra').click()
      await page.getByRole('option', { name: empresa }).click()
      const buscador = alta.getByLabel('Agregar producto')
      await buscador.fill(sku)
      await buscador.press('Enter')
      await alta.getByLabel(`Cantidad a pedir de ${producto}`).fill('6')
      await alta.getByRole('button', { name: 'Crear orden' }).click()
      await expect(page.getByText(/Orden creada · pedida por/)).toBeVisible()

      // 2. «Nuevo ingreso» la ofrece, carga sus productos y avisa (CA-PRV-11-1).
      await page.goto('/stock/ingresos')
      await page.getByRole('combobox', { name: 'Traer de una orden de compra' }).click()
      await page.getByRole('option', { name: /^Orden 1/ }).click()
      await expect(page.getByText('Cargamos los productos de la orden 1. Revisá las cantidades que llegaron.')).toBeVisible()
      await expect(page.getByLabel('Producto 1')).toHaveValue(new RegExp(producto))
      await expect(page.getByLabel('Cantidad').first()).toHaveValue('6')

      // 3. La orden no tenía proveedor: se elige el del ingreso. Llegaron 4 de las 6 pedidas (CA-PRV-11-2 y -8).
      await page.getByLabel('Cantidad').first().fill('4')
      await page.locator('form').getByRole('combobox', { name: 'Proveedor', exact: true }).click()
      await page.getByRole('option', { name: proveedor }).click()
      await page.getByRole('button', { name: 'Registrar ingreso' }).click()
      await expect(page.getByText(/Ingreso registrado · 4 unidades .* · Orden 1 recibida/)).toBeVisible()

      // 4. El historial enlaza el ingreso con la orden, que ya no se ofrece.
      await expect(page.getByRole('link', { name: 'Orden 1' })).toBeVisible()
      await page.getByRole('combobox', { name: 'Traer de una orden de compra' }).click()
      await expect(page.getByRole('option', { name: /^Orden 1/ })).toHaveCount(0)
      await page.keyboard.press('Escape')

      // 5. El stock subió por lo ingresado (4), no por lo pedido (6).
      await page.goto('/stock')
      await expect(page.getByRole('row', { name: new RegExp(producto) }).getByRole('cell').nth(1)).toHaveText('4')

      // 6. La orden quedó recibida, con el proveedor del ingreso, y enlaza con el ingreso.
      await page.goto('/stock/ordenes-compra')
      const tabla = page.getByRole('table', { name: 'Órdenes de compra a proveedores' })
      await expect(tabla.getByText('Recibida')).toBeVisible()
      await tabla.getByRole('button', { name: 'Ver' }).first().click()
      const detalle = page.getByRole('dialog')
      await expect(detalle.getByText(proveedor)).toBeVisible()
      await expect(detalle.getByRole('link', { name: /^ingreso del/ })).toBeVisible()
      await expect(detalle.getByRole('button', { name: 'Marcar como recibida' })).toHaveCount(0)
    } finally {
      if (orgId) {
        await borrar(`usuarios_organizacion?organizacion_id=eq.${orgId}`)
        await limpiarOrganizacion(orgId)
      }
      if (idUsuario) await borrarUsuario(idUsuario)
    }
  })
})
