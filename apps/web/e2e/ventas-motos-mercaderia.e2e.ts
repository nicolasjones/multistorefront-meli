import { randomUUID } from 'node:crypto'
import type { Page } from '@playwright/test'
import { expect, test } from './fixture'
import { rotulo } from './visible'
import { altaUsuario, borrar, borrarUsuario, rest, serviceKey, url } from './soporte/fixtures'

// Envíos en moto por devolución (MSF-1122, F-VTA-48): el Administrador registra una Devolución desde Ventas → Transportes →
// Motos, la ve en la tabla con su etiqueta de motivo, el cliente escrito y la mercadería «A retirar», y comprueba que el
// motivo Cambio todavía no se puede elegir. Requiere el stack local (`pnpm dev:supabase`) y la web servida; siembra con la API
// admin desde Node (la service-role key nunca llega al navegador) y el envío se carga por la pantalla (RPC
// `registrar_envio_moto`). Sin SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY el archivo se omite: ver docs/e2e-app.md.

const password = 'Correcta-12345!'

async function ingresar(page: Page, correo: string) {
  await page.goto('/login')
  await page.getByLabel('Correo').fill(correo)
  await page.getByLabel('Contraseña').fill(password)
  await page.getByRole('button', { name: 'Ingresar' }).click()
  await expect(page).not.toHaveURL(/\/login/)
}

test.describe('Envíos en moto · motivo y mercadería', () => {
  test.skip(!url || !serviceKey, 'Requiere el stack local de Supabase (SUPABASE_URL y SUPABASE_SERVICE_ROLE_KEY).')

  test('registrar una Devolución y verla en la tabla; el Cambio no se puede elegir todavía', async ({ page }) => {
    test.setTimeout(120_000)
    const sufijo = randomUUID().slice(0, 8)
    const correo = `admin-motos-${sufijo}@example.com`
    const tienda = `Tienda Motos ${sufijo}`
    const cliente = `Cliente Ficticio ${sufijo}`
    const mensajero = `Moto ${sufijo}`

    let orgId: string | undefined
    const ids: string[] = []
    try {
      const [org] = await rest<{ id: string }>('organizaciones', { nombre: `E2E motos ${sufijo}` })
      orgId = org.id
      await rest('empresas', [{ organizacion_id: org.id, nombre: tienda }], 'dominio')
      const idAdmin = await altaUsuario(correo)
      ids.push(idAdmin)
      await rest('usuarios_organizacion', [{ user_id: idAdmin, organizacion_id: org.id, rol_id: 'administrador' }])

      await rotulo(page, 'Ingresa como Administrador')
      await ingresar(page, correo)
      await rotulo(page, 'Abre la pestaña Motos de Transportes')
      await page.goto('/ventas/transportes?pestana=motos')
      await expect(page.getByRole('button', { name: 'Registrar envío' }).first()).toBeVisible()

      await rotulo(page, 'Elige el motivo Devolución: el Cambio todavía no está disponible')
      await page.getByRole('button', { name: 'Registrar envío' }).first().click()
      const alta = page.getByRole('dialog', { name: 'Registrar envío en moto' })
      await expect(alta.getByRole('button', { name: 'Cambio' })).toBeDisabled()
      await alta.getByRole('button', { name: 'Devolución' }).click()
      await alta.getByLabel(/Cliente/).fill(cliente)
      await alta.getByLabel(/Mensajero/).fill(mensajero)
      await alta.getByRole('button', { name: 'Registrar envío' }).click()
      await expect(alta).toBeHidden()
      await expect(page.getByText('Envío registrado')).toBeVisible()

      await rotulo(page, 'La Devolución aparece con su etiqueta, el cliente y la mercadería «A retirar»')
      const tabla = page.getByRole('table', { name: 'Envíos en moto' })
      const fila = tabla.getByRole('row').filter({ hasText: cliente })
      await expect(fila.getByText('Devolución')).toBeVisible()
      await expect(fila.getByText(mensajero)).toBeVisible()
      await expect(fila.getByText('A retirar')).toBeVisible()

      await rotulo(page, 'La mercadería se abre de solo lectura')
      await fila.getByRole('button', { name: /^Ver la mercadería/ }).click()
      const mercaderia = page.getByRole('dialog', { name: 'Mercadería del envío' })
      await expect(mercaderia.getByText(`${mensajero} · ${cliente} · Devolución`)).toBeVisible()
      await expect(mercaderia.getByText('Este envío no lleva productos.')).toBeVisible()
      await mercaderia.getByRole('button', { name: 'Listo' }).click()
      await expect(mercaderia).toBeHidden()
    } finally {
      // Limpieza: borrar la organización arrastra sus envíos y su tienda; el Supabase local no acumula datos sembrados.
      if (orgId) {
        await borrar(`usuarios_organizacion?organizacion_id=eq.${orgId}`)
        await borrar(`organizaciones?id=eq.${orgId}`)
      }
      for (const id of ids) await borrarUsuario(id)
    }
  })
})
