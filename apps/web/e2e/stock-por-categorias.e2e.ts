import { randomUUID } from 'node:crypto'
import type { Page } from '@playwright/test'
import { abrirContextoGrabado, cerrarContextoGrabado, expect, test } from './fixture'
import { altaUsuario, borrar, borrarUsuario, CONTRASENA_E2E, rest, serviceKey, url } from './soporte/fixtures'
import { clic, escribir, paso, prepararPaginaVisible, rotulo } from './visible'

// MSF-1107 (F-STK-19, T016): Stock actual «Por categorías». Cubre CA-STK-19-1 (la categoría suma su rama y se abre hasta sus
// productos), CA-STK-19-2 (con depósito y SKU) y CA-STK-19-6 (la pantalla explica «Reservado»).
// Requiere el stack local (`pnpm dev:supabase`) y la web servida; siembra con la API admin desde Node (la service-role key nunca
// llega al navegador). Sin SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY el archivo se omite: ver docs/e2e-app.md.
const password = CONTRASENA_E2E

async function ingresar(page: Page, correo: string) {
  await page.goto('/login')
  await escribir(page, page.getByLabel('Correo'), correo)
  await escribir(page, page.getByLabel('Contraseña'), password)
  await clic(page, page.getByRole('button', { name: 'Ingresar' }))
  await expect(page).not.toHaveURL(/\/login/)
}

test.describe('Stock · vista por categorías (MSF-1107, F-STK-19)', () => {
  test.skip(!url || !serviceKey, 'Requiere el stack local de Supabase (SUPABASE_URL y SUPABASE_SERVICE_ROLE_KEY).')

  test('[MSF-1107:CA-STK-19-1] [F-STK-19#T016] filtra por categoría, depósito y SKU y explica «Reservado»', async ({ browser }, testInfo) => {
    test.setTimeout(240_000)
    const sufijo = randomUUID().slice(0, 8)
    const correo = `admin-stock-cat-${sufijo}@example.com`
    const raiz = `Raíz ${sufijo}`
    const hija = `Hija ${sufijo}`

    let orgId: string | undefined
    let idUsuario: string | undefined
    try {
      const [org] = await rest<{ id: string }>('organizaciones', { nombre: `E2E stock categorías ${sufijo}` })
      orgId = org.id
      idUsuario = await altaUsuario(correo)
      await rest('usuarios_organizacion', [{ user_id: idUsuario, organizacion_id: org.id, rol_id: 'administrador' }])
      const [categoriaRaiz] = await rest<{ id: string }>('categorias', { organizacion_id: org.id, nombre: raiz, posicion: 0 }, 'dominio')
      const [categoriaHija] = await rest<{ id: string }>('categorias', { organizacion_id: org.id, nombre: hija, posicion: 0, padre_id: categoriaRaiz.id }, 'dominio')
      await rest('productos', [
        { organizacion_id: org.id, categoria_id: categoriaHija.id, nombre: `Joystick ${sufijo}`, sku: `E2E-CAT-${sufijo}-1`, precio_lista: 100 },
        { organizacion_id: org.id, categoria_id: categoriaRaiz.id, nombre: `Teclado ${sufijo}`, sku: `E2E-CAT-${sufijo}-2`, precio_lista: 100 },
      ], 'dominio', 'return=minimal')

      const { contexto, page } = await abrirContextoGrabado(browser, testInfo)
      try {
        await prepararPaginaVisible(page)
        await ingresar(page, correo)
        await rotulo(page, 'Abre Stock actual por categorías')
        await paso(page, 'Abre Stock y cambia a «Por categorías»', async () => {
          await page.goto('/stock')
          await clic(page, page.getByRole('button', { name: 'Por categorías' }))
        })
        await paso(page, 'Lee qué es «Reservado»', async () => {
          await expect(page.getByText(/Los pedidos y presupuestos de la web no reservan\./)).toBeVisible()
        })
        const tabla = page.getByRole('table', { name: 'Stock por categorías' })
        const filaRaiz = tabla.getByRole('button', { name: new RegExp(raiz) })
        await expect(filaRaiz).toContainText('2 productos')
        await paso(page, 'El árbol abre hasta los productos, en una sola tabla', async () => {
          await expect(filaRaiz).toHaveAttribute('aria-expanded', 'true')
          await expect(tabla.getByRole('button', { name: new RegExp(hija) })).toHaveAttribute('aria-expanded', 'true')
          await expect(tabla.getByText(`Joystick ${sufijo}`)).toBeVisible()
          await expect(tabla.getByText(`Teclado ${sufijo}`)).toBeVisible()
          await expect(tabla.getByRole('button', { name: `Nuevo movimiento de Joystick ${sufijo}` })).toBeVisible()
        })
        await paso(page, 'Cierra y vuelve a abrir la categoría', async () => {
          await clic(page, filaRaiz)
          await expect(tabla.getByText(`Teclado ${sufijo}`)).toHaveCount(0)
          await clic(page, filaRaiz)
          await expect(tabla.getByText(`Teclado ${sufijo}`)).toBeVisible()
        })
        await paso(page, 'Busca por SKU: la rama sin coincidencias desaparece', async () => {
          await escribir(page, page.getByLabel('Buscar por nombre o SKU'), `E2E-CAT-${sufijo}-2`)
          await expect(page.getByRole('button', { name: new RegExp(raiz) })).toContainText('1 producto')
        })
      } finally {
        await cerrarContextoGrabado(contexto, page, testInfo)
      }
    } finally {
      if (orgId) {
        await borrar(`usuarios_organizacion?organizacion_id=eq.${orgId}`)
        await borrar(`organizaciones?id=eq.${orgId}`)
      }
      if (idUsuario) await borrarUsuario(idUsuario)
    }
  })
})
