import { randomUUID } from 'node:crypto'
import type { Page } from '@playwright/test'
import escribirXlsx from 'write-excel-file/node'
import { expect, test } from './fixture'
import { altaUsuario, borrar, borrarUsuario, CONTRASENA_E2E, limpiarOrganizacion, rest, serviceKey, url } from './soporte/fixtures'

// F-STK-22 (MSF-1105): ingreso de mercadería por Excel. El administrador sube un .xlsx con dos SKU válidos y uno inexistente:
// se cargan dos líneas y se avisa la fila no reconocida (CA-STK-22-1); el stock NO sube hasta «Registrar ingreso»
// (CA-STK-22-4). Requiere el stack local (`pnpm dev:supabase`) y la web servida; siembra con la API admin desde Node (la
// service-role key nunca llega al navegador) solo en tablas con permiso de `service_role`. Sin SUPABASE_URL /
// SUPABASE_SERVICE_ROLE_KEY el archivo se omite: ver docs/e2e-app.md.
const password = CONTRASENA_E2E

async function ingresar(page: Page, correo: string) {
  await page.goto('/login')
  await page.getByLabel('Correo').fill(correo)
  await page.getByLabel('Contraseña').fill(password)
  await page.getByRole('button', { name: 'Ingresar' }).click()
  await expect(page).not.toHaveURL(/\/login/)
}

async function planilla(filas: (string | number)[][]) {
  const datos = filas.map((fila) => fila.map((valor) => (typeof valor === 'number' ? { type: Number, value: valor } : { type: String, value: valor })))
  return escribirXlsx(datos).toBuffer()
}

test.describe('Ingreso por Excel (MSF-1105)', () => {
  test.skip(!url || !serviceKey, 'Requiere el stack local de Supabase (SUPABASE_URL y SUPABASE_SERVICE_ROLE_KEY).')

  test('[MSF-1105:T032] sube un Excel con una fila inválida, revisa las líneas y registra', async ({ page }) => {
    // En modo visible (slowMo 350 ms) el recorrido completo pasa del minuto por omisión.
    test.setTimeout(180_000)
    const sufijo = randomUUID().slice(0, 8)
    const correo = `admin-ingreso-excel-${sufijo}@example.com`
    const empresa = `Tienda ingreso excel ${sufijo}`
    const proveedor = `Proveedor ingreso excel ${sufijo}`
    const productoUno = `Producto excel uno ${sufijo}`
    const productoDos = `Producto excel dos ${sufijo}`
    const skuUno = `XLS1-${sufijo}`
    const skuDos = `XLS2-${sufijo}`

    let orgId: string | undefined
    let idUsuario: string | undefined
    try {
      const [org] = await rest<{ id: string }>('organizaciones', { nombre: `E2E ingreso excel ${sufijo}` })
      orgId = org.id
      idUsuario = await altaUsuario(correo)
      await rest('usuarios_organizacion', [{ user_id: idUsuario, organizacion_id: org.id, rol_id: 'administrador' }])
      await rest('empresas', { organizacion_id: org.id, nombre: empresa, activa: true }, 'dominio')
      await rest('proveedores', {
        organizacion_id: org.id, razon_social: proveedor, cuit: '20123456786', activo: true,
      }, 'dominio')
      await rest('productos', [
        { organizacion_id: org.id, nombre: productoUno, sku: skuUno, precio_lista: 50 },
        { organizacion_id: org.id, nombre: productoDos, sku: skuDos, precio_lista: 40 },
      ], 'dominio')

      await ingresar(page, correo)
      await page.goto('/stock/ingresos')

      // 1. Se sube el Excel: dos SKU válidos y uno que no existe (CA-STK-22-1).
      const archivo = await planilla([['sku', 'cantidad'], [skuUno, 30], [skuDos, 15], ['9999x', 5]])
      await page.locator('input[type="file"][accept*=".xlsx"]').setInputFiles({
        name: 'ingreso.xlsx', mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', buffer: archivo,
      })
      await expect(page.getByText('Cargamos 2 productos del Excel. 1 fila no se reconoció: SKU 9999x.')).toBeVisible()
      await expect(page.getByLabel('Producto 1')).toHaveValue(new RegExp(productoUno))
      await expect(page.getByLabel('Producto 2')).toHaveValue(new RegExp(productoDos))
      await expect(page.getByLabel('Cantidad').first()).toHaveValue('30')

      // 2. Todavía no se registró nada: el stock no se movió (CA-STK-22-4).
      await page.goto('/stock')
      await expect(page.getByRole('row', { name: new RegExp(productoUno) }).getByRole('cell').nth(1)).toHaveText('0')
      await page.goto('/stock/ingresos')

      // 3. Se vuelve a subir, se elige el proveedor y se registra: recién ahí sube el stock.
      await page.locator('input[type="file"][accept*=".xlsx"]').setInputFiles({
        name: 'ingreso.xlsx', mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', buffer: archivo,
      })
      await expect(page.getByText(/Cargamos 2 productos del Excel/)).toBeVisible()
      await page.locator('form').getByRole('combobox', { name: 'Proveedor', exact: true }).click()
      await page.getByRole('option', { name: proveedor }).click()
      await page.getByRole('button', { name: 'Registrar ingreso' }).click()
      await expect(page.getByText(/Ingreso registrado · 45 unidades/)).toBeVisible()

      await page.goto('/stock')
      await expect(page.getByRole('row', { name: new RegExp(productoUno) }).getByRole('cell').nth(1)).toHaveText('30')
      await expect(page.getByRole('row', { name: new RegExp(productoDos) }).getByRole('cell').nth(1)).toHaveText('15')
    } finally {
      if (orgId) {
        await borrar(`usuarios_organizacion?organizacion_id=eq.${orgId}`)
        await limpiarOrganizacion(orgId)
      }
      if (idUsuario) await borrarUsuario(idUsuario)
    }
  })

  test('[MSF-1105:T032] un archivo que no es .xlsx o sin encabezados se rechaza y el formulario queda intacto', async ({ page }) => {
    test.setTimeout(120_000)
    const sufijo = randomUUID().slice(0, 8)
    const correo = `admin-ingreso-excel-rechazo-${sufijo}@example.com`
    let orgId: string | undefined
    let idUsuario: string | undefined
    try {
      const [org] = await rest<{ id: string }>('organizaciones', { nombre: `E2E ingreso excel rechazo ${sufijo}` })
      orgId = org.id
      idUsuario = await altaUsuario(correo)
      await rest('usuarios_organizacion', [{ user_id: idUsuario, organizacion_id: org.id, rol_id: 'administrador' }])
      await rest('empresas', { organizacion_id: org.id, nombre: `Tienda rechazo ${sufijo}`, activa: true }, 'dominio')

      await ingresar(page, correo)
      await page.goto('/stock/ingresos')
      const entrada = page.locator('input[type="file"][accept*=".xlsx"]')

      await entrada.setInputFiles({ name: 'ingreso.csv', mimeType: 'text/csv', buffer: Buffer.from('sku,cantidad\nA,1\n', 'utf8') })
      await expect(page.getByText('El archivo debe ser una planilla Excel (.xlsx).')).toBeVisible()

      await entrada.setInputFiles({
        name: 'ingreso.xlsx', mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        buffer: await planilla([['codigo', 'unidades'], ['A', 1]]),
      })
      await expect(page.getByText(/encabezados «sku» y «cantidad»/)).toBeVisible()
      await expect(page.getByLabel('Producto 1')).toHaveValue('')
    } finally {
      if (orgId) {
        await borrar(`usuarios_organizacion?organizacion_id=eq.${orgId}`)
        await limpiarOrganizacion(orgId)
      }
      if (idUsuario) await borrarUsuario(idUsuario)
    }
  })
})
