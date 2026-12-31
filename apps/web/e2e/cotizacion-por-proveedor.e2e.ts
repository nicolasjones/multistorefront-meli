import { randomUUID } from 'node:crypto'
import { expect, test, type Page } from '@playwright/test'
import { altaUsuario, borrar, borrarUsuario, rest, serviceKey, url } from './soporte/fixtures'

// Cotización «Por proveedor» (MSF-1070, fases 1 y 2): el Administrador crea un tipo de dólar, se lo asigna a un proveedor con la
// vista previa de costos y ventas, y después cambia el valor del tipo guardándolo con la revisión del impacto. Requiere el stack
// local y la web servida; siembra con la API admin desde Node (la service-role key nunca llega al navegador). Sin SUPABASE_URL /
// SUPABASE_SERVICE_ROLE_KEY el archivo se omite: ver docs/e2e-app.md.

const password = 'Correcta-12345!'

async function ingresar(page: Page, correo: string) {
  await page.goto('/login')
  await page.getByLabel('Correo').fill(correo)
  await page.getByLabel('Contraseña').fill(password)
  await page.getByRole('button', { name: 'Ingresar' }).click()
  await expect(page).not.toHaveURL(/\/login/)
}

test.describe('Cotización por proveedor (MSF-1070)', () => {
  test.skip(!url || !serviceKey, 'Requiere el stack local de Supabase (SUPABASE_URL y SUPABASE_SERVICE_ROLE_KEY).')

  test('crear un tipo de dólar, asignarlo a un proveedor y cambiar su valor', async ({ page }) => {
    test.setTimeout(120_000)
    const sufijo = randomUUID().slice(0, 8)
    const correo = `admin-dolar-prov-${sufijo}@example.com`
    const proveedor = `Proveedor dólar ${sufijo}`
    const producto = `Producto USD ${sufijo}`
    const tipo = `Mayorista ${sufijo}`
    let orgId: string | undefined
    let idUsuario: string | undefined
    try {
      const [org] = await rest<{ id: string }>('organizaciones', { nombre: `E2E dólar por proveedor ${sufijo}` })
      orgId = org.id
      idUsuario = await altaUsuario(correo)
      await rest('usuarios_organizacion', [{ user_id: idUsuario, organizacion_id: org.id, rol_id: 'administrador' }])
      await rest('empresas', { organizacion_id: org.id, nombre: `Tienda ${sufijo}`, activa: true }, 'dominio')
      await rest('cotizacion_inicial', { organizacion_id: org.id, valor: 1000 }, 'dominio')
      const [prov] = await rest<{ id: string }>('proveedores', { organizacion_id: org.id, razon_social: proveedor, cuit: '20123456786', activo: true }, 'dominio')
      await rest('productos', { organizacion_id: org.id, nombre: producto, sku: `E2E-DP-${sufijo}`, moneda: 'USD', precio_lista: 20, proveedor_id: prov.id }, 'dominio')

      await ingresar(page, correo)
      await page.goto('/cotizacion')
      await page.getByRole('button', { name: 'Por proveedor' }).click()
      await expect(page.getByRole('heading', { name: 'Cotización por proveedor' })).toBeVisible()
      const fila = page.getByRole('row', { name: new RegExp(proveedor) })
      await expect(fila).toContainText('General')

      // Alta del tipo de dólar (en línea en la tarjeta «Tipos de dólar»).
      await page.getByRole('button', { name: '+ Nuevo tipo de dólar' }).click()
      await page.getByLabel('Nombre', { exact: true }).fill(tipo)
      await page.getByLabel('Cotización', { exact: true }).fill('1200')
      await page.getByRole('button', { name: 'Crear' }).click()
      await expect(page.getByLabel(`Cotización de ${tipo}`)).toBeVisible()

      // El proveedor pasa a usar el tipo: la vista previa muestra su producto en dólares antes de aplicar.
      await fila.getByRole('button', { name: 'Cambiar' }).click()
      const dialogo = page.getByRole('dialog', { name: `Moneda y dólar de ${proveedor}` })
      await dialogo.getByRole('button', { name: new RegExp(`^${tipo}`) }).click()
      await expect(dialogo.getByRole('cell', { name: producto })).toBeVisible()
      await dialogo.getByRole('button', { name: 'Aplicar' }).click()
      // 1.000 → 1.200 varía 20 %, más que el 15 % de fábrica: el servidor pide confirmar y no cierra el cuadro hasta entonces.
      await expect(dialogo.getByRole('alert').filter({ hasText: /varía 20 %/ })).toBeVisible()
      await dialogo.getByRole('button', { name: 'Confirmar y aplicar' }).click()
      await expect(dialogo).toBeHidden()
      await expect(page.getByText('Moneda y dólar del proveedor actualizados')).toBeVisible()
      await expect(fila).toContainText(tipo)

      // Persiste al recargar.
      await page.reload()
      await page.getByRole('button', { name: 'Por proveedor' }).click()
      await expect(page.getByRole('row', { name: new RegExp(proveedor) })).toContainText(tipo)

      // Cambiar el valor del tipo: aviso de cambios sin guardar, revisión del impacto y guardado.
      await page.getByLabel(`Cotización de ${tipo}`).fill('1250')
      await expect(page.getByText(/1 cambio\(s\) sin guardar/)).toBeVisible()
      await page.getByRole('button', { name: 'Guardar cotizaciones' }).click()
      const revision = page.getByRole('dialog', { name: 'Guardar cotizaciones' })
      await expect(revision).toBeVisible()
      await revision.getByRole('button', { name: /^Guardar/ }).click()
      await expect(revision).toBeHidden()
      await page.reload()
      await page.getByRole('button', { name: 'Por proveedor' }).click()
      await expect(page.getByLabel(`Cotización de ${tipo}`)).toHaveValue(/1\.?250/)
    } finally {
      if (orgId) {
        await borrar(`usuarios_organizacion?organizacion_id=eq.${orgId}`)
        // `dominio` no admite DELETE de la service-role (403): el resto cae en cascada con la organización.
        await borrar(`organizaciones?id=eq.${orgId}`)
      }
      if (idUsuario) await borrarUsuario(idUsuario)
    }
  })
})
