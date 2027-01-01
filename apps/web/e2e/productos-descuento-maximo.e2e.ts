import { randomUUID } from 'node:crypto'
import type { Page } from '@playwright/test'
import { expect, test } from './fixture'
import { clic, escribir, paso, prepararPaginaVisible } from './visible'
import { altaUsuario, borrar, borrarUsuario, rest, serviceKey, url } from './soporte/fixtures'

// Protección de margen (MSF-1087 · F-PRE-30): en la ficha de un producto se guarda el «Descuento máximo» (15), se recarga y se ve,
// y al vaciarlo vuelve a «Sin máximo». Requiere el stack local (`pnpm dev:supabase`) y la web servida; siembra con la API admin
// desde Node (la service-role key nunca llega al navegador). Sin SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY el archivo se omite.

const password = 'Correcta-12345!'

async function ingresar(page: Page, correo: string) {
  await page.goto('/login')
  await escribir(page, page.getByLabel('Correo'), correo)
  await escribir(page, page.getByLabel('Contraseña'), password)
  await clic(page, page.getByRole('button', { name: 'Ingresar' }))
  await expect(page).not.toHaveURL(/\/login/)
}

type Sembrado = { orgId: string; idUsuario: string; correo: string; idProducto: string }

async function sembrar(sufijo: string): Promise<Sembrado> {
  const [org] = await rest<{ id: string }>('organizaciones', { nombre: `E2E descuento máximo ${sufijo}` })
  const correo = `admin-descuento-maximo-${sufijo}@example.com`
  const idUsuario = await altaUsuario(correo)
  await rest('usuarios_organizacion', [{ user_id: idUsuario, organizacion_id: org.id, rol_id: 'administrador' }])
  const [producto] = await rest<{ id: string }>(
    'productos',
    [{ organizacion_id: org.id, nombre: `Cable ${sufijo}`, sku: `E2E-DM-${sufijo}`, moneda: 'ARS', precio_lista: 3000 }],
    'dominio',
  )
  return { orgId: org.id, idUsuario, correo, idProducto: producto.id }
}

async function limpiar(datos: Sembrado) {
  await borrar(`usuarios_organizacion?organizacion_id=eq.${datos.orgId}`)
  await borrar(`organizaciones?id=eq.${datos.orgId}`)
  await borrarUsuario(datos.idUsuario)
}

test.describe('Descuento máximo del producto', () => {
  test.skip(!url || !serviceKey, 'Requiere el stack local de Supabase (SUPABASE_URL y SUPABASE_SERVICE_ROLE_KEY).')

  test('guardar 15, recargar y verlo; vaciarlo vuelve a «Sin máximo»', async ({ page }) => {
    test.setTimeout(180_000)
    const sufijo = randomUUID().slice(0, 8)
    let datos: Sembrado | undefined
    try {
      datos = await sembrar(sufijo)
      await prepararPaginaVisible(page)
      await ingresar(page, datos.correo)
      const campo = () => page.getByLabel('Descuento máximo')
      await paso(page, 'Abro la ficha y escribo 15 en «Descuento máximo»', async () => {
        await page.goto(`/productos/${datos!.idProducto}/edit`)
        await expect(campo()).toHaveAttribute('placeholder', 'Sin máximo')
        await escribir(page, campo(), '15')
        await clic(page, page.getByRole('button', { name: 'Guardar cambios' }))
      })
      await paso(page, 'Recargo y el campo muestra 15', async () => {
        await expect.poll(async () => {
          await page.goto(`/productos/${datos!.idProducto}/edit`)
          return campo().inputValue()
        }).toBe('15')
      })
      await paso(page, 'Lo vacío, guardo y vuelve a «Sin máximo»', async () => {
        await escribir(page, campo(), '')
        await clic(page, page.getByRole('button', { name: 'Guardar cambios' }))
        await expect.poll(async () => {
          await page.goto(`/productos/${datos!.idProducto}/edit`)
          return campo().inputValue()
        }).toBe('')
      })
    } finally {
      if (datos) await limpiar(datos)
    }
  })
})
