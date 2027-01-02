import { randomUUID } from 'node:crypto'
import { expect, test } from './fixture'
import { altaUsuario, borrar, borrarUsuario, fijarBanderaPlataforma, leer, rest, serviceKey, url } from './soporte/fixtures'

// MSF-1074 (F-PRE-21, SC-004): el administrador importa la lista del proveedor, revisa antes de aplicar, aplica y ve el cambio en el historial.
// Un producto calculado (precio a partir del costo y el margen) y uno a mano: el costo de los dos cambia y solo el calculado cambia de precio (R3).
// Requiere el stack local (`pnpm dev:supabase`) y la web servida; siembra con la API admin desde Node (la service-role key nunca llega al
// navegador). Sin SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY el archivo se omite: ver docs/e2e-app.md.

const password = 'Correcta-12345!'

test.describe('Importar la lista del proveedor e historial (MSF-1074)', () => {
  test.skip(!url || !serviceKey, 'Requiere el stack local de Supabase (SUPABASE_URL y SUPABASE_SERVICE_ROLE_KEY).')

  test('importa, revisa, aplica y deja el cambio en el historial con origen Excel', async ({ page }) => {
    const sufijo = randomUUID().slice(0, 8)
    const correo = `admin-importacion-${sufijo}@example.com`
    let orgId: string | undefined
    let idUsuario: string | undefined
    let banderaPrevia: boolean | null = null
    try {
      banderaPrevia = await fijarBanderaPlataforma('precios_masivos', true)
      const [org] = await rest<{ id: string }>('organizaciones', { nombre: `E2E importación ${sufijo}` })
      orgId = org.id
      idUsuario = await altaUsuario(correo)
      await rest('usuarios_organizacion', [{ user_id: idUsuario, organizacion_id: org.id, rol_id: 'administrador' }])
      await rest('empresas', { organizacion_id: org.id, nombre: `Tienda importación ${sufijo}`, activa: true }, 'dominio')
      const [proveedor] = await rest<{ id: string }>('proveedores', { organizacion_id: org.id, razon_social: `Proveedor ${sufijo}`, cuit: '20123456786' }, 'dominio')
      const [calculado] = await rest<{ id: string }>('productos', {
        organizacion_id: org.id, nombre: `Calculado ${sufijo}`, sku: `CAL-${sufijo}`, moneda: 'ARS', precio_lista: 150, proveedor_id: proveedor.id, codigo_proveedor: `PV-C-${sufijo}`,
      }, 'dominio')
      const [mano] = await rest<{ id: string }>('productos', {
        organizacion_id: org.id, nombre: `A mano ${sufijo}`, sku: `MAN-${sufijo}`, moneda: 'ARS', precio_lista: 300, proveedor_id: proveedor.id, codigo_proveedor: `PV-M-${sufijo}`,
      }, 'dominio')
      await rest('producto_costos', [
        { producto_id: calculado.id, organizacion_id: org.id, costo: 100 },
        { producto_id: mano.id, organizacion_id: org.id, costo: 100 },
      ], 'dominio')
      // 100 × 1,50 = 150: el precio ya es el que da el cálculo, no hay nada «desactualizado».
      await rest('producto_precio_calculo', { producto_id: calculado.id, organizacion_id: org.id, modo: 'calculado', margen_pct: 50 }, 'dominio')

      await page.goto('/login')
      await page.getByLabel('Correo').fill(correo)
      await page.getByLabel('Contraseña').fill(password)
      await page.getByRole('button', { name: 'Ingresar' }).click()
      await expect(page).not.toHaveURL(/\/login/)

      await page.goto('/productos')
      await page.getByRole('button', { name: 'Precios calculados' }).click()
      await page.getByRole('button', { name: 'Importar lista' }).click()
      await expect(page.getByRole('heading', { name: 'Importar lista del proveedor' })).toBeVisible()

      // Un archivo con dos filas correctas y una que no existe: se informa y las demás se pueden cargar.
      const csv = `codigo_proveedor_o_sku,costo,moneda\nPV-C-${sufijo},120,ARS\nPV-M-${sufijo},120,\nNO-EXISTE-${sufijo},9,\n`
      await page.locator('input[type="file"]').setInputFiles({ name: 'lista.csv', mimeType: 'text/csv', buffer: Buffer.from(csv, 'utf8') })
      const lectura = page.getByRole('table', { name: 'Resultado de la lectura' })
      await expect(lectura.getByText('Producto no encontrado')).toBeVisible()
      await expect(page.getByText('1 falla')).toBeVisible()
      // Nada cambió todavía.
      const [antes] = await leer<{ costo: number }>(`producto_costos?producto_id=eq.${calculado.id}&select=costo`, 'dominio')
      expect(Number(antes.costo)).toBe(100)

      await page.getByRole('button', { name: 'Continuar con las correctas' }).click()
      const revision = page.getByRole('table', { name: 'Revisar antes de aplicar' })
      await expect(revision.getByText(`Calculado ${sufijo}`)).toBeVisible()
      await expect(revision.getByText(`A mano ${sufijo}`)).toBeVisible()
      await page.getByRole('button', { name: 'Aplicar 2 precios' }).click()
      await page.getByRole('dialog').getByRole('button', { name: 'Aplicar' }).click()
      await expect(page.getByText('Listo: se importaron 2 costos.')).toBeVisible()

      const [costoCalculado] = await leer<{ costo: number }>(`producto_costos?producto_id=eq.${calculado.id}&select=costo`, 'dominio')
      const [precioCalculado] = await leer<{ precio_lista: number }>(`productos?id=eq.${calculado.id}&select=precio_lista`, 'dominio')
      const [costoMano] = await leer<{ costo: number }>(`producto_costos?producto_id=eq.${mano.id}&select=costo`, 'dominio')
      const [precioMano] = await leer<{ precio_lista: number }>(`productos?id=eq.${mano.id}&select=precio_lista`, 'dominio')
      expect(Number(costoCalculado.costo)).toBe(120)
      expect(Number(precioCalculado.precio_lista)).toBe(180)
      expect(Number(costoMano.costo)).toBe(120)
      expect(Number(precioMano.precio_lista)).toBe(300)

      // Historial: figuran con origen Excel.
      await page.getByRole('button', { name: 'Historial' }).click()
      const historial = page.getByRole('table', { name: 'Historial de costos y precios' })
      await expect(historial.getByText('Costo: 100,00 ARS → 120,00 ARS').first()).toBeVisible()
      await expect(historial.getByText('Excel').first()).toBeVisible()
    } finally {
      if (banderaPrevia !== null) await fijarBanderaPlataforma('precios_masivos', banderaPrevia).catch((e: unknown) => console.warn('limpieza E2E: bandera', e))
      if (orgId) await borrar(`organizaciones?id=eq.${orgId}`)
      if (idUsuario) await borrarUsuario(idUsuario)
    }
  })
})
