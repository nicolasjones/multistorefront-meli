import { randomUUID } from 'node:crypto'
import type { Page } from '@playwright/test'
import { expect, test } from './fixture'
import { clic, escribir, paso, prepararPaginaVisible } from './visible'
import { altaUsuario, borrar, borrarUsuario, rest, serviceKey, url } from './soporte/fixtures'

// Protección de margen (MSF-1087 · F-PRE-31): el administrador fija el «Margen mínimo» de la empresa (30) en «Precios y moneda» y
// el de un producto en su ficha; al guardar un precio que deja el producto bajo el mínimo el panel avisa («Queda bajo el margen
// mínimo»), «Guardar igual» guarda y, recargada la ficha, el precio quedó. Cifras: costo 100 y mínimo 30 ⇒ el límite es 130; 120 queda
// bajo el mínimo. Requiere el stack local (`pnpm dev:supabase`) y la web servida; siembra con la API admin desde Node (la service-role
// key nunca llega al navegador). Sin SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY el archivo se omite.

const password = 'Correcta-12345!'

async function ingresar(page: Page, correo: string) {
  await page.goto('/login')
  await escribir(page, page.getByLabel('Correo'), correo)
  await escribir(page, page.getByLabel('Contraseña'), password)
  await clic(page, page.getByRole('button', { name: 'Ingresar' }))
  await expect(page).not.toHaveURL(/\/login/)
}

type Sembrado = { orgId: string; idUsuario: string; correo: string; idProducto: string; idEmpresa: string }

async function sembrar(sufijo: string): Promise<Sembrado> {
  const [org] = await rest<{ id: string }>('organizaciones', { nombre: `E2E margen mínimo ${sufijo}` })
  const correo = `admin-margen-minimo-${sufijo}@example.com`
  const idUsuario = await altaUsuario(correo)
  await rest('usuarios_organizacion', [{ user_id: idUsuario, organizacion_id: org.id, rol_id: 'administrador' }])
  const [empresa] = await rest<{ id: string }>('empresas', [{ organizacion_id: org.id, nombre: `Tienda ${sufijo}` }], 'dominio')
  const [producto] = await rest<{ id: string }>(
    'productos',
    [{ organizacion_id: org.id, nombre: `Cable ${sufijo}`, sku: `E2E-MM-${sufijo}`, moneda: 'ARS', precio_lista: 200 }],
    'dominio',
  )
  await rest('producto_empresa', [{ producto_id: producto.id, empresa_id: empresa.id, organizacion_id: org.id }], 'dominio')
  await rest('producto_costos', { producto_id: producto.id, organizacion_id: org.id, costo: 100 }, 'dominio')
  return { orgId: org.id, idUsuario, correo, idProducto: producto.id, idEmpresa: empresa.id }
}

async function limpiar(datos: Sembrado) {
  await borrar(`usuarios_organizacion?organizacion_id=eq.${datos.orgId}`)
  await borrar(`organizaciones?id=eq.${datos.orgId}`)
  await borrarUsuario(datos.idUsuario)
}

test.describe('Margen mínimo', () => {
  test.skip(!url || !serviceKey, 'Requiere el stack local de Supabase (SUPABASE_URL y SUPABASE_SERVICE_ROLE_KEY).')

  test('fijar el mínimo de la empresa y del producto; guardar un precio bajo el mínimo avisa y «Guardar igual» guarda', async ({ page }) => {
    test.setTimeout(180_000)
    const sufijo = randomUUID().slice(0, 8)
    let datos: Sembrado | undefined
    try {
      datos = await sembrar(sufijo)
      await prepararPaginaVisible(page)
      await ingresar(page, datos.correo)
      const minimoEmpresa = () => page.getByLabel('Margen mínimo')
      await paso(page, 'En «Precios y moneda» de la empresa escribo 30 en «Margen mínimo» y guardo', async () => {
        await page.goto(`/empresas/edit/${datos!.idEmpresa}/precios`)
        await expect(minimoEmpresa()).toHaveAttribute('placeholder', 'Sin mínimo')
        await escribir(page, minimoEmpresa(), '30')
        await clic(page, page.getByRole('button', { name: 'Guardar' }))
        await expect(page.getByText('Precios de la empresa guardados')).toBeVisible()
      })
      await paso(page, 'Recargo y el mínimo de la empresa sigue en 30', async () => {
        await expect.poll(async () => {
          await page.goto(`/empresas/edit/${datos!.idEmpresa}/precios`)
          return minimoEmpresa().inputValue()
        }).toBe('30')
      })
      const minimoProducto = () => page.getByLabel('Margen mínimo')
      await paso(page, 'En la ficha del producto el «Margen mínimo» está vacío (rige el de la empresa)', async () => {
        await page.goto(`/productos/${datos!.idProducto}/edit`)
        await expect(minimoProducto()).toHaveAttribute('placeholder', 'Rige el de la empresa')
        await expect(minimoProducto()).toHaveValue('')
      })
      await paso(page, 'Bajo el precio a 120 (el límite es 130): aparece «Queda bajo el margen mínimo»', async () => {
        await escribir(page, page.getByLabel(/^Precio de lista/), '120')
        await clic(page, page.getByRole('button', { name: 'Guardar cambios' }))
        await expect(page.getByRole('dialog', { name: 'Queda bajo el margen mínimo' })).toBeVisible()
      })
      await paso(page, '«Guardar igual» guarda y, recargada la ficha, el precio quedó en 120', async () => {
        await clic(page, page.getByRole('button', { name: 'Guardar igual' }))
        await expect(page.getByText('Producto guardado')).toBeVisible()
        await expect.poll(async () => {
          await page.goto(`/productos/${datos!.idProducto}/edit`)
          return page.getByLabel(/^Precio de lista/).inputValue()
        }).toBe('120')
      })
      await paso(page, 'Con 140 (sobre el límite) guarda directo, sin aviso', async () => {
        await escribir(page, page.getByLabel(/^Precio de lista/), '140')
        await clic(page, page.getByRole('button', { name: 'Guardar cambios' }))
        await expect(page.getByText('Producto guardado')).toBeVisible()
        await expect(page.getByRole('dialog', { name: 'Queda bajo el margen mínimo' })).toHaveCount(0)
      })
      await paso(page, 'Pisar por producto: 50 en «Margen mínimo» avisa (140 < 150) y «Volver» no guarda', async () => {
        await page.goto(`/productos/${datos!.idProducto}/edit`)
        await escribir(page, minimoProducto(), '50')
        await clic(page, page.getByRole('button', { name: 'Guardar cambios' }))
        await expect(page.getByRole('dialog', { name: 'Queda bajo el margen mínimo' })).toBeVisible()
        await clic(page, page.getByRole('button', { name: 'Volver' }))
        await expect(page.getByRole('dialog')).toHaveCount(0)
        await expect.poll(async () => {
          await page.goto(`/productos/${datos!.idProducto}/edit`)
          return minimoProducto().inputValue()
        }).toBe('')
      })
    } finally {
      if (datos) await limpiar(datos)
    }
  })
})
