import { randomUUID } from 'node:crypto'
import { expect, test } from '@playwright/test'
import { fijarBanderaPlataforma, leer, limpiarOrganizacion, rest, serviceKey, url } from './soporte/fixtures'

// MSF-1092 (CA-101, CA-103, CA-201): con la bandera `tienda_reportar_error` encendida un visitante reporta un error desde la ficha
// (el reporte lleva el producto) y desde el carrito (sin producto: error general) y los dos llegan a `dominio.consultas` de SU
// empresa con origen `error`; apagada, la acción no se dibuja. Siembra y lee con la API admin desde Node (la service-role key nunca
// llega al navegador). Sin SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY el archivo se omite: ver docs/e2e-app.md.

const puerto = new URL(process.env.E2E_BASE_URL ?? `http://localhost:${Number(process.env.WEB_PORT) || 4300}`).port

type Consulta = { origen: string; empresa_id: string; producto_id: string | null; pagina: string | null; nombre: string | null; contacto: string | null; mensaje: string; estado: string }

test.describe('Tienda online · reportar un error (MSF-1092)', () => {
  test.skip(!url || !serviceKey, 'Requiere el stack local de Supabase (SUPABASE_URL y SUPABASE_SERVICE_ROLE_KEY).')

  test('ficha y carrito reportan a la bandeja de su empresa; apagada, sin acción', async ({ page }) => {
    const sufijo = randomUUID().slice(0, 8)
    const previaReporte = await fijarBanderaPlataforma('tienda_reportar_error', true)
    const previaPedidos = await fijarBanderaPlataforma('tienda_pedidos', true)
    const [org] = await rest<{ id: string }>('organizaciones', { nombre: `E2E Reportar error ${sufijo}` })
    try {
      const [empresa] = await rest<{ id: string }>('empresas', { organizacion_id: org.id, nombre: `Tienda Error ${sufijo}` }, 'dominio')
      const host = `err-${sufijo}.localhost`
      await rest('tiendas', { organizacion_id: org.id, empresa_id: empresa.id, dominio: host }, 'dominio')
      const [categoria] = await rest<{ id: string }>('categorias', [{ organizacion_id: org.id, nombre: `Cat Error ${sufijo}` }], 'dominio')
      const [producto] = await rest<{ id: string }>('productos', [
        { organizacion_id: org.id, nombre: `Producto Error ${sufijo}`, sku: `E2E-ERR-${sufijo}`, precio_lista: 1000, moneda: 'ARS', categoria_id: categoria.id },
      ], 'dominio')
      await rest('producto_empresa', [{ producto_id: producto.id, empresa_id: empresa.id, organizacion_id: org.id }], 'dominio')
      const origen = `http://${host}:${puerto}`

      // Ficha: el reporte lleva el producto.
      await page.goto(`${origen}/producto/${producto.id}`)
      await page.getByRole('button', { name: 'Reportar un error' }).click()
      await page.getByLabel(/^Qué falla/).fill('La galería no muestra la foto del producto')
      await page.getByLabel(/^Nombre/).fill('Ana')
      await page.getByRole('button', { name: 'Enviar reporte' }).click()
      await expect(page.getByText('Recibimos tu reporte. Gracias por avisarnos.')).toBeVisible()

      // Carrito: error general, sin producto, sin nombre ni contacto.
      await page.goto(`${origen}/lista`)
      await page.getByRole('button', { name: 'Reportar un error' }).click()
      await page.getByLabel(/^Qué falla/).fill('El total del carrito no se actualiza')
      await page.getByRole('button', { name: 'Enviar reporte' }).click()
      await expect(page.getByText('Recibimos tu reporte. Gracias por avisarnos.')).toBeVisible()

      const consultas = await leer<Consulta>(`consultas?empresa_id=eq.${empresa.id}&origen=eq.error&select=origen,empresa_id,producto_id,pagina,nombre,contacto,mensaje,estado&order=created_at.asc`, 'dominio')
      expect(consultas).toHaveLength(2)
      expect(consultas[0]).toMatchObject({ estado: 'nueva', pagina: 'ficha', producto_id: producto.id, nombre: 'Ana', contacto: null, mensaje: 'La galería no muestra la foto del producto' })
      expect(consultas[1]).toMatchObject({ estado: 'nueva', pagina: 'carrito', producto_id: null, nombre: null, contacto: null })

      // Bandera apagada: la ficha se ve sin la acción.
      await fijarBanderaPlataforma('tienda_reportar_error', false)
      await page.goto(`${origen}/producto/${producto.id}`)
      await expect(page.getByRole('heading', { level: 1, name: `Producto Error ${sufijo}` })).toBeVisible()
      await expect(page.getByRole('button', { name: 'Reportar un error' })).toHaveCount(0)
    } finally {
      await limpiarOrganizacion(org.id)
      await fijarBanderaPlataforma('tienda_reportar_error', previaReporte ?? false)
      await fijarBanderaPlataforma('tienda_pedidos', previaPedidos ?? false)
    }
  })
})
