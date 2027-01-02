import { randomUUID } from 'node:crypto'
import type { Page } from '@playwright/test'
import { expect, test } from './fixture'
import { clic, escribir, paso, prepararPaginaVisible } from './visible'
import { altaUsuario, borrar, borrarUsuario, rest, serviceKey, url } from './soporte/fixtures'

// Protección de margen (MSF-1087 · F-PRE-32): el listado de productos suma la columna «Ganancia sobre el costo» con la marca «Bajo el
// mínimo» y el filtro «Bajo el mínimo», que se resuelve en el servidor. Cifras: costo 100 y mínimo de la empresa 30 ⇒ el límite es 130;
// el producto a 120 queda bajo el mínimo y el de 200 no. Requiere el stack local (`pnpm dev:supabase`) y la web servida; siembra con la
// API admin desde Node (la service-role key nunca llega al navegador). Sin SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY el archivo se omite.

const password = 'Correcta-12345!'

async function ingresar(page: Page, correo: string) {
  await page.goto('/login')
  await escribir(page, page.getByLabel('Correo'), correo)
  await escribir(page, page.getByLabel('Contraseña'), password)
  await clic(page, page.getByRole('button', { name: 'Ingresar' }))
  await expect(page).not.toHaveURL(/\/login/)
}

type Sembrado = { orgId: string; idUsuario: string; correo: string; bajo: string; sobre: string }

async function sembrar(sufijo: string): Promise<Sembrado> {
  const [org] = await rest<{ id: string }>('organizaciones', { nombre: `E2E reportes de margen ${sufijo}` })
  const correo = `admin-margen-reportes-${sufijo}@example.com`
  const idUsuario = await altaUsuario(correo)
  await rest('usuarios_organizacion', [{ user_id: idUsuario, organizacion_id: org.id, rol_id: 'administrador' }])
  const [empresa] = await rest<{ id: string }>('empresas', [{ organizacion_id: org.id, nombre: `Tienda ${sufijo}` }], 'dominio')
  await rest('precios_empresa', { empresa_id: empresa.id, organizacion_id: org.id, margen_minimo: 30 }, 'dominio')
  const bajo = `Cable bajo ${sufijo}`
  const sobre = `Cable sobre ${sufijo}`
  const productos = await rest<{ id: string }>(
    'productos',
    [
      { organizacion_id: org.id, nombre: bajo, sku: `E2E-MR-B-${sufijo}`, moneda: 'ARS', precio_lista: 120 },
      { organizacion_id: org.id, nombre: sobre, sku: `E2E-MR-S-${sufijo}`, moneda: 'ARS', precio_lista: 200 },
    ],
    'dominio',
  )
  await rest('producto_empresa', productos.map((p) => ({ producto_id: p.id, empresa_id: empresa.id, organizacion_id: org.id })), 'dominio')
  await rest('producto_costos', productos.map((p) => ({ producto_id: p.id, organizacion_id: org.id, costo: 100 })), 'dominio')
  return { orgId: org.id, idUsuario, correo, bajo, sobre }
}

async function limpiar(datos: Sembrado) {
  await borrar(`usuarios_organizacion?organizacion_id=eq.${datos.orgId}`)
  await borrar(`organizaciones?id=eq.${datos.orgId}`)
  await borrarUsuario(datos.idUsuario)
}

test.describe('Reportes del margen mínimo', () => {
  test.skip(!url || !serviceKey, 'Requiere el stack local de Supabase (SUPABASE_URL y SUPABASE_SERVICE_ROLE_KEY).')

  test('el filtro «Bajo el mínimo» deja solo el producto bajo el mínimo y la columna muestra su ganancia', async ({ page }) => {
    test.setTimeout(180_000)
    const sufijo = randomUUID().slice(0, 8)
    let datos: Sembrado | undefined
    try {
      datos = await sembrar(sufijo)
      await prepararPaginaVisible(page)
      await ingresar(page, datos.correo)
      await paso(page, 'Abro el listado: están los dos productos y la columna «Ganancia sobre el costo»', async () => {
        await page.goto('/productos')
        await expect(page.getByText(datos!.bajo)).toBeVisible()
        await expect(page.getByText(datos!.sobre)).toBeVisible()
        await expect(page.getByRole('columnheader', { name: 'Ganancia sobre el costo' })).toBeVisible()
      })
      await paso(page, 'Activo «Bajo el mínimo»: queda solo el producto de 120', async () => {
        await clic(page, page.getByRole('button', { name: 'Bajo el mínimo' }))
        await expect(page.getByText(datos!.sobre)).toBeHidden()
        await expect(page.getByText(datos!.bajo)).toBeVisible()
        await expect(page.getByText('20,00 %')).toBeVisible()
      })
      await paso(page, 'Llego desde la alerta de Inicio (?bajo_minimo=1) y el filtro ya está activo', async () => {
        await page.goto('/productos?bajo_minimo=1')
        await expect(page.getByRole('button', { name: 'Bajo el mínimo' })).toHaveAttribute('aria-pressed', 'true')
        await expect(page.getByText(datos!.bajo)).toBeVisible()
        await expect(page.getByText(datos!.sobre)).toBeHidden()
      })
    } finally {
      if (datos) await limpiar(datos)
    }
  })
})
