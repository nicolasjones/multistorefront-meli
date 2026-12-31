import { test } from '@playwright/test'
import { capturar, ingresar, irA } from './lib'

// Inicio (tablero) en modo claro y modo oscuro a 320, 768 y 1440 px (MSF-849). El modo se fija con la clave de
// localStorage de ModoOscuroInicio (`msf-inicio-modo-oscuro`), la misma que escribe el interruptor «Modo oscuro».
const CLAVE_MODO = 'msf-inicio-modo-oscuro'
const ANCHOS = [320, 768, 1440]

for (const modo of ['claro', 'oscuro'] as const) {
  for (const ancho of ANCHOS) {
    test(`inicio: modo ${modo} a ${ancho}px`, async ({ page }) => {
      await page.setViewportSize({ width: ancho, height: 2000 })
      await ingresar(page, 'admin')
      await page.evaluate(([k, v]) => window.localStorage.setItem(k, v), [CLAVE_MODO, modo === 'oscuro' ? '1' : '0'])
      await irA(page, '/')
      await page.getByText('Modo oscuro', { exact: true }).first().waitFor()
      await page.waitForTimeout(2500)
      await capturar(page, 'inicio-y-alertas', `01-tablero-modo-${modo}-${ancho}`)
    })
  }
}

// Bloques del tablero y diálogo «Cargar dólar del día» de la guía de Inicio (`docs/producto/img/inicio/`): se rehacen con el
// dataset demo para que los precios, el dólar y las fechas coincidan con el resto del manual.
test('inicio: bloques del tablero y diálogo de dólar', async ({ page }) => {
  test.setTimeout(150_000)
  await page.setViewportSize({ width: 1440, height: 2400 })
  await ingresar(page, 'admin')
  await page.evaluate(([k, v]) => window.localStorage.setItem(k, v), [CLAVE_MODO, '0'])
  await irA(page, '/')
  await page.getByText('Modo oscuro', { exact: true }).first().waitFor()
  await page.waitForLoadState('networkidle'); await page.waitForTimeout(3000)
  const tarjeta = (titulo: string) => page.locator('.MuiCard-root').filter({ has: page.getByRole('heading', { name: titulo, exact: true }) }).first()
  const bloques: Array<[string, string]> = [
    ['Qué hacer hoy', '01-que-hacer-hoy'], ['Ventas del período', '02-ventas-del-periodo'], ['Stock hoy', '03-stock-hoy'],
    ['Ventas y stock en el tiempo', '04-ventas-y-stock-en-el-tiempo'], ['Resumen por tienda', '05-resumen-por-tienda'],
    ['Salidas por depósito', '06-salidas-por-deposito'], ['Actividad reciente', '07-actividad-reciente'],
    ['Movimientos por producto', '08-movimientos-por-producto'],
  ]
  for (const [titulo, nombre] of bloques) {
    const t = tarjeta(titulo)
    await t.scrollIntoViewIfNeeded()
    // Los datos de las personas (actividad reciente) se difuminan: el manual no muestra nombres reales.
    if (nombre === '07-actividad-reciente') await t.locator('li').evaluateAll((els) => els.forEach((e) => { (e as HTMLElement).style.filter = 'blur(5px)' }))
    await capturar(t, 'inicio', nombre)
  }
  // Diálogo del dólar: pide una empresa elegida en la barra superior.
  await page.getByRole('button', { name: /^Empresa activa:/ }).first().click()
  await page.getByRole('menuitem').filter({ hasNotText: /Todas mis empresas/ }).first().click()
  await page.waitForLoadState('networkidle'); await page.waitForTimeout(1500)
  await page.getByRole('button', { name: /Cargar ahora|Corregir cotización/ }).first().click()
  const dialogo = page.getByRole('dialog', { name: 'Cargar dólar del día' })
  await dialogo.getByLabel(/Dólar del día/).fill('1650')
  await page.waitForTimeout(2500)
  await capturar(dialogo, 'inicio', '09-dialogo-cargar-dolar-con-impacto')
})
