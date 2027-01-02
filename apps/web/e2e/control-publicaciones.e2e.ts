import { randomUUID } from 'node:crypto'
import type { Page } from '@playwright/test'
import { expect, test } from './fixture'
import { rotulo } from './visible'
import { altaUsuario, borrar, borrarUsuario, rest, serviceKey, url } from './soporte/fixtures'

// Recorrido de Control de publicaciones (Canales → Control de publicaciones): el Administrador registra una publicación de Mercado
// Libre, la edita, ve los dos movimientos en el Historial y su fila en la Productividad. Requiere el stack local (`pnpm dev:supabase`)
// y la web servida; siembra con la API admin desde Node (la service-role key nunca llega al navegador). La publicación NO se siembra
// por REST: se carga por la pantalla, que escribe con la RPC `guardar_publicacion_control`. Sin SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY
// el archivo se omite: ver docs/e2e-app.md.

const password = 'Correcta-12345!'

async function ingresar(page: Page, correo: string) {
  await page.goto('/login')
  await page.getByLabel('Correo').fill(correo)
  await page.getByLabel('Contraseña').fill(password)
  await page.getByRole('button', { name: 'Ingresar' }).click()
  await expect(page).not.toHaveURL(/\/login/)
}

test.describe('Control de publicaciones de Mercado Libre', () => {
  test.skip(!url || !serviceKey, 'Requiere el stack local de Supabase (SUPABASE_URL y SUPABASE_SERVICE_ROLE_KEY).')

  test('registrar una publicación, editarla, ver el historial y la productividad', async ({ page }) => {
    test.setTimeout(150_000)
    const sufijo = randomUUID().slice(0, 8)
    const correo = `admin-control-${sufijo}@example.com`
    const tienda = `Tienda Control ${sufijo}`
    const producto = `Zapato control ${sufijo}`

    let orgId: string | undefined
    const ids: string[] = []
    try {
      const [org] = await rest<{ id: string }>('organizaciones', { nombre: `E2E control publicaciones ${sufijo}` })
      orgId = org.id
      await rest('empresas', [{ organizacion_id: org.id, nombre: tienda }], 'dominio')
      await rest('productos', [{ organizacion_id: org.id, nombre: producto, sku: `E2E-CP-${sufijo}`, codigo_web: `W-${sufijo}`, precio_lista: 10 }], 'dominio')
      const idAdmin = await altaUsuario(correo)
      ids.push(idAdmin)
      await rest('usuarios_organizacion', [{ user_id: idAdmin, organizacion_id: org.id, rol_id: 'administrador' }])

      await rotulo(page, 'Ingresa como Administrador')
      await ingresar(page, correo)
      await rotulo(page, 'Abre Control de publicaciones')
      await page.goto('/mercado-libre/control-publicaciones')
      await expect(page.getByRole('heading', { name: 'Control de publicaciones' })).toBeVisible()
      await expect(page.getByText('Todavía no registraste ninguna publicación')).toBeVisible()

      await rotulo(page, 'Registra una publicación')
      await page.getByRole('button', { name: '+ Registrar publicación' }).click()
      const alta = page.getByRole('dialog', { name: 'Registrar publicación' })
      await alta.getByRole('combobox', { name: /Producto/ }).fill(producto)
      await page.getByRole('option', { name: new RegExp(producto) }).click()
      // El código web llega del producto; la tienda todavía no tiene cuentas, así que se escribe la primera.
      await expect(alta.getByLabel('Código web')).toHaveValue(`W-${sufijo}`)
      await alta.getByLabel(/^Nombre de la cuenta/).fill('M1')
      await alta.getByRole('button', { name: 'Guardar' }).click()
      await expect(alta).toBeHidden()
      await expect(page.getByText('Publicación registrada.')).toBeVisible()
      const registro = page.getByRole('table', { name: 'Publicaciones registradas' })
      await expect(registro.getByText(producto)).toBeVisible()
      await expect(registro.getByRole('columnheader', { name: 'Código web' })).toBeVisible()
      await expect(registro.getByText(`W-${sufijo}`)).toBeVisible()

      await rotulo(page, 'Busca por el código web')
      await page.getByRole('textbox', { name: 'Buscar' }).fill(`w-${sufijo}`)
      await expect(page.getByText('1 publicación')).toBeVisible()
      await expect(registro.getByText(producto)).toBeVisible()

      await rotulo(page, 'La edita: cambia la cantidad y el código web')
      await page.getByRole('button', { name: new RegExp(`^Editar la publicación de ${producto}`) }).click()
      const edicion = page.getByRole('dialog', { name: 'Editar publicación' })
      await edicion.getByLabel('Cantidad').fill('4')
      await expect(edicion.getByRole('group', { name: 'Cuenta' }).getByRole('button', { name: 'M1' })).toHaveAttribute('aria-pressed', 'true')
      await expect(edicion.getByLabel('Código web')).toHaveValue(`W-${sufijo}`)
      await edicion.getByLabel('Código web').fill(`W2-${sufijo}`)
      await edicion.getByRole('button', { name: 'Guardar' }).click()
      await expect(edicion).toBeHidden()
      await expect(page.getByText('Publicación actualizada.')).toBeVisible()
      await page.getByRole('textbox', { name: 'Buscar' }).fill('')
      await expect(registro.getByText(`W2-${sufijo}`)).toBeVisible()

      await rotulo(page, 'Filtra por persona y el filtro se mantiene entre pestañas')
      const persona = page.getByRole('group', { name: 'Persona' }).getByRole('button').nth(1)
      await persona.click()
      await expect(persona).toHaveAttribute('aria-pressed', 'true')

      await rotulo(page, 'El Historial muestra el alta y la edición')
      await page.getByRole('tab', { name: 'Historial' }).click()
      const historial = page.getByRole('table', { name: 'Historial de cambios' })
      await expect(historial.getByText('Registró la publicación')).toBeVisible()
      await expect(historial.getByText('Editó la publicación')).toBeVisible()
      await expect(persona).toHaveAttribute('aria-pressed', 'true')
      for (const nombre of ['Importar Excel', 'Exportar', '+ Registrar publicación']) await expect(page.getByRole('button', { name: nombre })).toBeVisible()

      await rotulo(page, 'Exporta desde el Historial: baja el Registro')
      const descarga = page.waitForEvent('download')
      await page.getByRole('button', { name: 'Exportar' }).click()
      expect((await descarga).suggestedFilename()).toMatch(/^control-publicaciones-.*\.xlsx$/)

      await rotulo(page, 'La Productividad suma la publicación a quien la cargó')
      await page.getByRole('tab', { name: 'Productividad' }).click()
      const productividad = page.getByRole('table', { name: 'Productividad por persona' })
      await expect(productividad.getByRole('row')).toHaveCount(2)
      await expect(productividad.getByRole('progressbar')).toHaveAttribute('aria-valuenow', '100')
    } finally {
      // Limpieza: el Supabase local no acumula organizaciones ni usuarios sembrados (las publicaciones caen con la empresa).
      if (orgId) {
        await borrar(`usuarios_organizacion?organizacion_id=eq.${orgId}`)
        // `dominio` no admite DELETE de la service-role (403): empresas y productos caen en cascada con la organización.
        await borrar(`organizaciones?id=eq.${orgId}`)
      }
      for (const id of ids) await borrarUsuario(id)
    }
  })

  test('importar un Excel pequeño y verlo en el Registro y en el Historial', async ({ page }) => {
    test.setTimeout(150_000)
    const sufijo = randomUUID().slice(0, 8)
    const correo = `admin-importa-${sufijo}@example.com`
    const tienda = `Tienda Importa ${sufijo}`
    const producto = `Zapato importado ${sufijo}`
    const sku = `E2E-IM-${sufijo}`

    let orgId: string | undefined
    const ids: string[] = []
    try {
      const [org] = await rest<{ id: string }>('organizaciones', { nombre: `E2E importa publicaciones ${sufijo}` })
      orgId = org.id
      await rest('empresas', [{ organizacion_id: org.id, nombre: tienda }], 'dominio')
      await rest('productos', [{ organizacion_id: org.id, nombre: producto, sku, precio_lista: 10 }], 'dominio')
      const idAdmin = await altaUsuario(correo)
      ids.push(idAdmin)
      await rest('usuarios_organizacion', [{ user_id: idAdmin, organizacion_id: org.id, rol_id: 'administrador' }])

      await rotulo(page, 'Ingresa como Administrador')
      await ingresar(page, correo)
      await page.goto('/mercado-libre/control-publicaciones')
      await expect(page.getByRole('heading', { name: 'Control de publicaciones' })).toBeVisible()

      await rotulo(page, 'Arma un Excel de dos filas: una válida y otra con un producto inexistente')
      const { default: escribir } = await import('write-excel-file/node')
      const hoy = new Date().toISOString().slice(0, 10)
      const filas = [
        ['Fecha', 'Producto', 'SKU', 'Acción', 'Cuenta', 'Cantidad', 'Suma stock', 'Estado', 'N.º o enlace', 'Cargó'],
        [hoy, '', sku, 'Subida', 'M1', '3', 'No', 'Revisar', `MLA${sufijo.replace(/\D/g, '1')}`, ''],
        [hoy, '', 'NO-EXISTE', 'Subida', 'M1', '1', 'No', 'Revisar', '', ''],
      ].map((f, i) => f.map((v) => (i === 0 ? { value: v, fontWeight: 'bold' as const } : { value: v === '' ? undefined : v })))
      const buffer = await escribir(filas as never, {} as never).toBuffer()

      await rotulo(page, 'Importar Excel muestra la vista previa antes de cargar')
      await page.getByRole('button', { name: 'Importar Excel' }).click()
      const dialogo = page.getByRole('dialog', { name: 'Importar Excel' })
      await dialogo.getByLabel('Archivo .xlsx a importar').setInputFiles({
        name: 'publicaciones.xlsx', mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', buffer,
      })
      await expect(dialogo.getByText(/1 fila válida · 0 ya existen · 1 con error/)).toBeVisible({ timeout: 20_000 })
      await expect(dialogo.getByRole('table', { name: 'Filas con error' }).getByText('Producto no encontrado')).toBeVisible()

      await rotulo(page, 'Confirma: se carga lo válido')
      await dialogo.getByRole('button', { name: 'Importar 1 fila' }).click()
      await expect(dialogo.getByText(/Se cargaron 1 publicación/)).toBeVisible({ timeout: 20_000 })
      await dialogo.getByRole('button', { name: 'Cerrar' }).last().click()  // hay dos: la X del título y el botón del pie

      await rotulo(page, 'La fila importada aparece en el Registro y en el Historial')
      await expect(page.getByRole('table', { name: 'Publicaciones registradas' }).getByText(producto)).toBeVisible()
      await page.getByRole('tab', { name: 'Historial' }).click()
      await expect(page.getByRole('table', { name: 'Historial de cambios' }).getByText('Importó la publicación')).toBeVisible()
    } finally {
      if (orgId) {
        await borrar(`usuarios_organizacion?organizacion_id=eq.${orgId}`)
        // `dominio` no admite DELETE de la service-role (403): empresas y productos caen en cascada con la organización.
        await borrar(`organizaciones?id=eq.${orgId}`)
      }
      for (const id of ids) await borrarUsuario(id)
    }
  })
})
