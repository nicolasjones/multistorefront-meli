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
