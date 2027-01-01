import { randomUUID } from 'node:crypto'
import { expect, test, type Page } from '@playwright/test'
import { altaUsuario, borrar, borrarUsuario, limpiarOrganizacion, rest, serviceKey, url } from './soporte/fixtures'

// Cierre de MSF-219 (T019, SC-001…003): ingreso de dos productos con costo →
// stock sube → historial → anular → stock vuelve y el ingreso queda anulado.
// Requiere el stack local (`pnpm dev:supabase`) y la web servida; siembra con la
// API admin desde Node (la service-role key nunca llega al navegador). Sin
// SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY el archivo se omite.

const password = 'Correcta-12345!'

async function ingresar(page: Page, correo: string) {
  await page.goto('/login')
  await page.getByLabel('Correo').fill(correo)
  await page.getByLabel('Contraseña').fill(password)
  await page.getByRole('button', { name: 'Ingresar' }).click()
  await expect(page).not.toHaveURL(/\/login/)
}

async function elegirAutocomplete(page: Page, etiqueta: string, opcion: string) {
  await page.locator('form').getByRole('combobox', { name: etiqueta, exact: true }).click()
  await page.getByRole('option', { name: opcion }).click()
}

// «Compra a nombre de» es un botón en forma de chip que abre la lista con buscador.
const botonCompra = (page: Page) => page.getByRole('button', { name: /^Compra a nombre de:/ })

async function elegirCompra(page: Page, opcion: string) {
  await botonCompra(page).click()
  await page.getByRole('option', { name: opcion, exact: true }).click()
}

test.describe('Ingreso de mercadería por proveedor (MSF-219, SC-001…003)', () => {
  test.skip(!url || !serviceKey, 'Requiere el stack local de Supabase (SUPABASE_URL y SUPABASE_SERVICE_ROLE_KEY).')

  test('registra dos productos con costo, los lista y anula el ingreso', async ({ browser }) => {
    test.setTimeout(90_000) // dos productos con costo, ingreso, historial y anulación con verificación de stock
    const sufijo = randomUUID().slice(0, 8)
    const correo = `admin-ingresos-${sufijo}@example.com`
    const empresa = `Tienda E2E ${sufijo}`
    const proveedor = `Proveedor E2E ${sufijo}`
    const producto1 = `Producto ingreso A ${sufijo}`
    const producto2 = `Producto ingreso B ${sufijo}`

    let orgId: string | undefined
    let idUsuario: string | undefined
    try {
      const [org] = await rest<{ id: string }>('organizaciones', { nombre: `E2E ingresos ${sufijo}` })
      orgId = org.id
      idUsuario = await altaUsuario(correo)
      await rest('usuarios_organizacion', [{ user_id: idUsuario, organizacion_id: org.id, rol_id: 'administrador' }])
      await rest('empresas', { organizacion_id: org.id, nombre: empresa, activa: true }, 'dominio')
      await rest('proveedores', {
        organizacion_id: org.id, razon_social: proveedor, cuit: '20123456786', activo: true,
      }, 'dominio')
      await rest('productos', [
        { organizacion_id: org.id, nombre: producto1, sku: `E2E-A-${sufijo}`, precio_lista: 50 },
        { organizacion_id: org.id, nombre: producto2, sku: `E2E-B-${sufijo}`, precio_lista: 40 },
      ], 'dominio')

      const contexto = await browser.newContext()
      const page = await contexto.newPage()
      await ingresar(page, correo)
      await page.goto('/stock/ingresos')

      await elegirCompra(page, empresa)
      await elegirAutocomplete(page, 'Proveedor', proveedor)
      await elegirAutocomplete(page, 'Producto 1', producto1)
      await page.getByLabel('Cantidad').first().fill('5')
      await page.getByLabel('Costo unit. USD').first().fill('10.50')
      await page.getByRole('button', { name: 'Agregar producto' }).click()
      await elegirAutocomplete(page, 'Producto 2', producto2)
      await page.getByLabel('Cantidad').nth(1).fill('3')
      await page.getByLabel('Costo unit. USD').nth(1).fill('4')
      await page.getByLabel('Actualizar el costo del producto con este ingreso').check()
      await page.getByRole('button', { name: 'Registrar ingreso' }).click()

      await expect(page.getByText(/Ingreso registrado · 8 unidades/)).toBeVisible()
      await expect(page.getByText(producto1).first()).toBeVisible()

      // El stock de ambos productos sube.
      await page.goto('/stock')
      await expect(page.getByRole('row', { name: new RegExp(producto1) }).getByRole('cell').nth(1)).toHaveText('5')
      await expect(page.getByRole('row', { name: new RegExp(producto2) }).getByRole('cell').nth(1)).toHaveText('3')

      // El historial muestra el ingreso y permite anularlo.
      await page.goto('/stock/ingresos')
      await expect(page.getByText(producto1).first()).toBeVisible()
      await page.getByRole('button', { name: 'Anular' }).first().click()
      const dialogo = page.getByRole('dialog', { name: 'Anular ingreso' })
      await dialogo.getByLabel('Motivo de la anulación').fill('Carga equivocada')
      await dialogo.getByRole('button', { name: 'Anular ingreso' }).click()
      await expect(page.getByText('Ingreso anulado')).toBeVisible()
      await expect(page.getByText('Anulado').first()).toBeVisible()

      // El stock vuelve a 0 y los movimientos conservan entrada y salida.
      await page.goto('/stock')
      await expect(page.getByRole('row', { name: new RegExp(producto1) }).getByRole('cell').nth(1)).toHaveText('0')
      await expect(page.getByRole('row', { name: new RegExp(producto2) }).getByRole('cell').nth(1)).toHaveText('0')

      await contexto.close()
    } finally {
      // Limpieza: la baja de la organización no cascadea a los ingresos de mercadería (RESTRICT hacia productos), por eso
      // `limpiarOrganizacion` los borra antes.
      if (orgId) {
        await borrar(`usuarios_organizacion?organizacion_id=eq.${orgId}`)
        await limpiarOrganizacion(orgId)
      }
      if (idUsuario) await borrarUsuario(idUsuario)
    }
  })

  test('registra a nombre de «Mercado Libre» y de un nombre nuevo y filtra el historial por «Ver compras de»', async ({ browser }) => {
    test.setTimeout(90_000)
    const sufijo = randomUUID().slice(0, 8)
    const correo = `admin-a-nombre-${sufijo}@example.com`
    const empresa = `Tienda E2E ${sufijo}`
    const proveedor = `Proveedor E2E ${sufijo}`
    const producto = `Producto a nombre ${sufijo}`
    const nombreNuevo = `Socio ${sufijo}`

    let orgId: string | undefined
    let idUsuario: string | undefined
    try {
      const [org] = await rest<{ id: string }>('organizaciones', { nombre: `E2E a nombre de ${sufijo}` })
      orgId = org.id
      idUsuario = await altaUsuario(correo)
      await rest('usuarios_organizacion', [{ user_id: idUsuario, organizacion_id: org.id, rol_id: 'administrador' }])
      await rest('empresas', { organizacion_id: org.id, nombre: empresa, activa: true }, 'dominio')
      await rest('depositos', { organizacion_id: org.id, nombre: 'Local mostrador' }, 'dominio')
      await rest('proveedores', { organizacion_id: org.id, razon_social: proveedor, cuit: '20123456786', activo: true }, 'dominio')
      await rest('productos', [{ organizacion_id: org.id, nombre: producto, sku: `E2E-N-${sufijo}`, precio_lista: 50 }], 'dominio')

      const contexto = await browser.newContext()
      const page = await contexto.newPage()
      await ingresar(page, correo)
      await page.goto('/stock/ingresos')

      // Ingreso a nombre de «Mercado Libre» (CA-STK-20-1).
      await elegirCompra(page, 'Mercado Libre')
      await elegirAutocomplete(page, 'Proveedor', proveedor)
      await elegirAutocomplete(page, 'Producto 1', producto)
      await page.getByLabel('Cantidad').first().fill('2')
      await page.getByRole('button', { name: 'Registrar ingreso' }).click()
      await expect(page.getByText(/Ingreso registrado · 2 unidades/)).toBeVisible()

      // Ingreso a nombre de un nombre agregado desde la misma lista, en otro depósito.
      await botonCompra(page).click()
      await page.getByPlaceholder('Buscar o escribir uno nuevo').fill(nombreNuevo)
      await page.getByRole('button', { name: `+ Agregar «${nombreNuevo}»` }).click()
      await expect(botonCompra(page)).toContainText(nombreNuevo)
      await page.getByRole('button', { name: 'Local mostrador', exact: true }).click()
      await elegirAutocomplete(page, 'Producto 1', producto)
      await page.getByLabel('Cantidad').first().fill('3')
      await page.getByRole('button', { name: 'Registrar ingreso' }).click()
      await expect(page.getByText('Ingreso registrado · 3 unidades en Local mostrador')).toBeVisible()

      // El historial muestra «A nombre de» y el depósito real de cada ingreso.
      await expect(page.getByRole('columnheader', { name: 'A nombre de' })).toBeVisible()
      await expect(page.getByRole('row', { name: new RegExp(nombreNuevo) }).getByRole('cell', { name: 'Local mostrador' })).toBeVisible()
      await expect(page.getByRole('row', { name: /Mercado Libre/ }).getByRole('cell', { name: 'Depósito principal' })).toBeVisible()

      // El nombre recién agregado ya está en «Ver compras de», sin recargar, y filtra (CA-STK-20-4).
      const filtro = page.getByRole('button', { name: /^Ver compras de:/ })
      await expect(filtro).toHaveText('Todas las compras')
      await filtro.click()
      await page.getByRole('option', { name: nombreNuevo }).click()
      await expect(page.getByRole('cell', { name: 'Mercado Libre' })).toHaveCount(0)
      await filtro.click()
      await page.getByPlaceholder('Buscar', { exact: true }).fill('mercado')
      await page.getByRole('option', { name: 'Mercado Libre' }).click()
      await expect(page.getByRole('cell', { name: 'Mercado Libre' }).first()).toBeVisible()
      await expect(page.getByRole('cell', { name: nombreNuevo })).toHaveCount(0)

      await contexto.close()
    } finally {
      if (orgId) {
        await borrar(`usuarios_organizacion?organizacion_id=eq.${orgId}`)
        await limpiarOrganizacion(orgId)
      }
      if (idUsuario) await borrarUsuario(idUsuario)
    }
  })
})
