import { randomUUID } from 'node:crypto'
import type { Page } from '@playwright/test'
import { expect, test } from './fixture'
import { CONTRASENA_E2E, altaUsuario, borrarUsuario, limpiarOrganizacion, rest, serviceKey, url } from './soporte/fixtures'

// Descuento por total de la compra, tramos por tienda (F-PRE-22, MSF-1079): el administrador entra en «Configuración de ventas →
// Descuentos por monto», carga dos tramos, recarga y los ve, enciende y apaga el interruptor y comprueba que la otra tienda sigue
// vacía. F-PRE-22 no toca precios: no usa la bandera `descuento_total`. Todo entra por la pantalla; la service-role solo SIEMBRA
// lo que el alta real también hace (organización, empresas y usuario de Auth).

async function ingresar(page: Page, correo: string) {
  await page.goto('/login')
  await page.getByLabel('Correo').fill(correo)
  await page.getByLabel('Contraseña').fill(CONTRASENA_E2E)
  await page.getByRole('button', { name: 'Ingresar' }).click()
  await expect(page).not.toHaveURL(/\/login/)
}

test.describe('Descuento por total · tramos por tienda en Configuración de ventas', () => {
  test.skip(!url || !serviceKey, 'Requiere el stack local de Supabase (SUPABASE_URL y SUPABASE_SERVICE_ROLE_KEY).')
  test.setTimeout(120_000)

  test('carga dos tramos, recarga y los ve; enciende y apaga el interruptor; la otra tienda está vacía', async ({ page }) => {
    const sufijo = randomUUID().slice(0, 8)
    const correo = `admin-tramos-${sufijo}@example.com`
    const tiendaA = `Tienda A ${sufijo}`
    const tiendaB = `Tienda B ${sufijo}`
    let orgId: string | undefined
    let idUsuario: string | undefined
    try {
      const [org] = await rest<{ id: string }>('organizaciones', { nombre: `E2E tramos ${sufijo}` })
      orgId = org.id
      idUsuario = await altaUsuario(correo)
      await rest('usuarios_organizacion', { user_id: idUsuario, organizacion_id: org.id, rol_id: 'administrador' })
      const [a] = await rest<{ id: string }>('empresas', { organizacion_id: org.id, nombre: tiendaA, activa: true }, 'dominio')
      await rest('empresas', { organizacion_id: org.id, nombre: tiendaB, activa: true }, 'dominio')
      await rest('usuario_empresa_activa', { user_id: idUsuario, empresa_id: a.id })

      await ingresar(page, correo)
      await page.goto('/ventas/configuracion')
      await page.getByRole('tab', { name: 'Descuentos por monto' }).click()
      await expect(page.getByRole('heading', { name: 'Descuento por total de la compra' })).toBeVisible()
      await expect(page.getByText('Todavía no hay tramos: no se aplica ningún descuento.')).toBeVisible()
      await expect(page.getByText('Apagado')).toBeVisible()

      // Dos tramos: cada uno se guarda al salir de su fila.
      await page.getByRole('button', { name: '+ Agregar tramo' }).click()
      await page.getByLabel('Compra desde, tramo 1').fill('100000')
      await page.getByLabel('Descuento, tramo 1').fill('3')
      await page.getByLabel('Descuento, tramo 1').blur()
      await page.getByRole('button', { name: '+ Agregar tramo' }).click()
      await page.getByLabel('Compra desde, tramo 2').fill('250000')
      await page.getByLabel('Descuento, tramo 2').fill('5')
      await page.getByLabel('Descuento, tramo 2').blur()

      // Un tramo inválido avisa y no se guarda.
      await page.getByRole('button', { name: '+ Agregar tramo' }).click()
      await page.getByLabel('Compra desde, tramo 3').fill('500000')
      await page.getByLabel('Descuento, tramo 3').fill('100')
      await page.getByLabel('Descuento, tramo 3').blur()
      await expect(page.getByText('El descuento tiene que ser mayor que 0 y menor que 100.')).toBeVisible()
      await page.getByRole('button', { name: 'Quitar tramo 3' }).click()

      // Recargar: los tramos siguen ahí, ordenados.
      await page.reload()
      await page.getByRole('tab', { name: 'Descuentos por monto' }).click()
      await expect(page.getByLabel('Compra desde, tramo 1')).toHaveValue('100000')
      await expect(page.getByLabel('Descuento, tramo 1')).toHaveValue('3')
      await expect(page.getByLabel('Compra desde, tramo 2')).toHaveValue('250000')
      await expect(page.getByLabel('Descuento, tramo 2')).toHaveValue('5')
      await expect(page.getByLabel('Compra desde, tramo 3')).toHaveCount(0)

      // Encender y apagar conserva los tramos.
      const interruptor = page.getByLabel('Descuento por total de la compra', { exact: true })
      await interruptor.check()
      await expect(page.getByText('Activado')).toBeVisible()
      await page.reload()
      await page.getByRole('tab', { name: 'Descuentos por monto' }).click()
      await expect(page.getByText('Activado')).toBeVisible()
      await page.getByLabel('Descuento por total de la compra', { exact: true }).uncheck()
      await expect(page.getByText('Apagado')).toBeVisible()
      await expect(page.getByLabel('Compra desde, tramo 2')).toHaveValue('250000')

      // Quitar guarda al instante.
      await page.getByRole('button', { name: 'Quitar tramo 1' }).click()
      await page.reload()
      await page.getByRole('tab', { name: 'Descuentos por monto' }).click()
      await expect(page.getByLabel('Compra desde, tramo 1')).toHaveValue('250000')
      await expect(page.getByLabel('Compra desde, tramo 2')).toHaveCount(0)

      // La otra tienda no ve los tramos de esta.
      await page.getByRole('button', { name: tiendaB }).click()
      await expect(page.getByText('Todavía no hay tramos: no se aplica ningún descuento.')).toBeVisible()
      await expect(page.getByText('Apagado')).toBeVisible()
    } finally {
      if (idUsuario) await borrarUsuario(idUsuario)
      if (orgId) await limpiarOrganizacion(orgId)
    }
  })
})
