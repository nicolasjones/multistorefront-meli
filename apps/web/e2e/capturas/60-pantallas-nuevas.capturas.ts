import { expect, test, type Page } from '@playwright/test'
import { capturar, ingresar, irA, quitarResaltados, resaltar } from './lib'

// Pantallas nuevas de las épicas MSF-1127 (Control de publicaciones de Mercado Libre), MSF-1106 (Productos y Stock
// «Por categoría», «Compra a nombre de», «Código web», accesos a Inactivo) y MSF-1070 (Cotización «Por proveedor»).
// Solo lectura: se abren pestañas y diálogos y se cierran sin confirmar.

test.use({ actionTimeout: 10_000 })
test.beforeEach(async ({ page }) => { await page.setViewportSize({ width: 1440, height: 900 }) })

async function panel(page: Page) {
  await ingresar(page, 'admin')
  await page.waitForLoadState('networkidle')
  const sel = page.getByRole('button', { name: /^Empresa activa:/ }).first()
  if (await sel.count() && !/Todas mis empresas/.test((await sel.getAttribute('aria-label')) ?? '')) {
    await sel.click()
    await page.getByRole('menuitem', { name: /Todas mis empresas/ }).click()
    await page.waitForLoadState('networkidle'); await page.waitForTimeout(800)
  }
}
const quieta = async (page: Page, ms = 900) => { await page.waitForLoadState('networkidle'); await page.waitForTimeout(ms) }

// ───────────────────────── mercado-libre-control-de-publicaciones (MSF-1127) ─────────────────────────
const G_ML = 'mercado-libre-control-de-publicaciones'
test('control de publicaciones: registro, diálogo, historial y productividad', async ({ page }) => {
  await panel(page)
  await irA(page, '/mercado-libre/control-publicaciones')
  await quieta(page)
  await capturar(page, G_ML, '01-registro')
  await resaltar(page, page.getByRole('button', { name: '+ Registrar publicación' }).first(), 1)
  await capturar(page, G_ML, '02-boton-registrar'); await quitarResaltados(page)
  await page.getByRole('button', { name: '+ Registrar publicación' }).first().click()
  const d = page.getByRole('dialog', { name: 'Registrar publicación' })
  await expect(d).toBeVisible()
  await page.waitForTimeout(600)
  await capturar(d, G_ML, '03-dialogo-registrar')
  await d.getByRole('button', { name: 'Cancelar' }).click()
  await page.getByRole('tab', { name: 'Historial' }).click(); await quieta(page)
  await capturar(page, G_ML, '04-historial')
  await page.getByRole('tab', { name: 'Productividad' }).click(); await quieta(page)
  await capturar(page, G_ML, '05-productividad')
})

// ───────────────────────── catalogo-productos: «Por categoría» y «Código web» (MSF-1106) ─────────────────────────
const G_PROD = 'catalogo-productos'
test('productos: vista Por categoría con Código web e Inactivos', async ({ page }) => {
  await panel(page)
  await irA(page, '/productos')
  await quieta(page)
  await resaltar(page, page.getByRole('button', { name: 'Por categoría' }), 1)
  await capturar(page, G_PROD, '16-selector-vista'); await quitarResaltados(page)
  await page.getByRole('button', { name: 'Por categoría' }).click(); await quieta(page, 1500)
  await capturar(page, G_PROD, '17-por-categoria')
  const inactivos = page.getByRole('button', { name: /^Inactivos/ })
  await inactivos.first().click(); await quieta(page)
  await resaltar(page, inactivos.first(), 2)
  await capturar(page, G_PROD, '18-filtro-inactivos-y-stock-bajo'); await quitarResaltados(page)
  await inactivos.first().click(); await quieta(page)   // se quita el filtro antes de pasar a Stock bajo
  await page.getByRole('button', { name: /^Stock bajo/ }).first().click(); await quieta(page)
  await capturar(page, G_PROD, '19-por-categoria-stock-bajo')
})

// ───────────────────────── stock: «Por categorías» (MSF-1106) ─────────────────────────
test('stock: vista Por categorías', async ({ page }) => {
  await panel(page)
  await irA(page, '/stock')
  await quieta(page)
  await capturar(page, 'stock', '01-listado')
  await resaltar(page, page.getByRole('button', { name: 'Por categorías' }), 1)
  await capturar(page, 'stock', '02-selector-vista'); await quitarResaltados(page)
  await page.getByRole('button', { name: 'Por categorías' }).click(); await quieta(page, 1500)
  await capturar(page, 'stock', '03-por-categorias')
})

// ───────────────────────── ingreso-de-mercaderia: «Compra a nombre de» (MSF-1106) ─────────────────────────
test('ingreso de mercadería: Compra a nombre de', async ({ page }) => {
  await panel(page)
  await irA(page, '/stock/ingresos')
  await quieta(page)
  const campo = page.getByRole('combobox', { name: /^Compra a nombre de/ }).first()
  await expect(campo).toBeVisible()
  await campo.click()
  await page.waitForTimeout(500)
  await capturar(page, 'ingreso-de-mercaderia', '10-compra-a-nombre-de')
  await page.keyboard.press('Escape')
})

// ───────────────────────── precios-dolar: «Por proveedor» (MSF-1070 fases 1 y 2) ─────────────────────────
const G_USD = 'precios-dolar'
test('cotización: Por proveedor, tipos de dólar y historial por tipo', async ({ page }) => {
  await panel(page)
  await irA(page, '/cotizacion')
  await quieta(page)
  await resaltar(page, page.getByRole('button', { name: 'Por proveedor' }), 1)
  await capturar(page, G_USD, '06-selector-vista'); await quitarResaltados(page)
  await page.getByRole('button', { name: 'Por proveedor' }).click(); await quieta(page, 1500)
  await capturar(page, G_USD, '07-por-proveedor')
  await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight)); await page.waitForTimeout(400)
  await capturar(page, G_USD, '08-por-proveedor-abajo')
  await page.evaluate(() => window.scrollTo(0, 0))
  await page.getByRole('button', { name: '+ Nuevo tipo de dólar' }).click()
  await page.waitForTimeout(800)
  await capturar(page, G_USD, '09-nuevo-tipo-de-dolar')   // el alta es en línea en la tarjeta «Tipos de dólar»
  await page.getByRole('button', { name: 'Cancelar' }).first().click()
  await page.getByRole('button', { name: 'Cambiar' }).first().click()
  const cambiar = page.getByRole('dialog')
  await expect(cambiar).toBeVisible(); await page.waitForTimeout(800)
  await capturar(cambiar, G_USD, '10-cambiar-dolar-del-proveedor')
  await cambiar.getByRole('button', { name: 'Cancelar' }).click()
})
