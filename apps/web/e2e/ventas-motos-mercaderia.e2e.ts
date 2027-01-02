import { randomUUID } from 'node:crypto'
import type { Page } from '@playwright/test'
import { expect, test } from './fixture'
import { rotulo } from './visible'
import { altaUsuario, borrar, borrarUsuario, leer, rest, serviceKey, UPSERT_FUSIONAR, url } from './soporte/fixtures'

// Envíos en moto por devolución (MSF-1122, F-VTA-48): el Administrador registra una Devolución desde Ventas → Transportes →
// Motos, la ve en la tabla con su etiqueta de motivo, el cliente escrito y la mercadería «A retirar», y comprueba que el
// motivo Cambio pide productos. Otro caso registra un Cambio, comprueba que el stock baja y cierra la mercadería («Volvió», «En buen estado», «Fallado») y el resumen por mensajero. Requiere el stack local (`pnpm dev:supabase`) y la web servida; siembra con la API
// admin desde Node (la service-role key nunca llega al navegador) y el envío se carga por la pantalla (RPC
// `registrar_envio_moto`). Sin SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY el archivo se omite: ver docs/e2e-app.md.

const password = 'Correcta-12345!'

async function ingresar(page: Page, correo: string) {
  await page.goto('/login')
  await page.getByLabel('Correo').fill(correo)
  await page.getByLabel('Contraseña').fill(password)
  await page.getByRole('button', { name: 'Ingresar' }).click()
  await expect(page).not.toHaveURL(/\/login/)
}

test.describe('Envíos en moto · motivo y mercadería', () => {
  test.skip(!url || !serviceKey, 'Requiere el stack local de Supabase (SUPABASE_URL y SUPABASE_SERVICE_ROLE_KEY).')

  test('registrar una Devolución y verla en la tabla; el Cambio pide productos', async ({ page }) => {
    test.setTimeout(120_000)
    const sufijo = randomUUID().slice(0, 8)
    const correo = `admin-motos-${sufijo}@example.com`
    const tienda = `Tienda Motos ${sufijo}`
    const cliente = `Cliente Ficticio ${sufijo}`
    const mensajero = `Moto ${sufijo}`

    let orgId: string | undefined
    const ids: string[] = []
    try {
      const [org] = await rest<{ id: string }>('organizaciones', { nombre: `E2E motos ${sufijo}` })
      orgId = org.id
      await rest('empresas', [{ organizacion_id: org.id, nombre: tienda }], 'dominio')
      const idAdmin = await altaUsuario(correo)
      ids.push(idAdmin)
      await rest('usuarios_organizacion', [{ user_id: idAdmin, organizacion_id: org.id, rol_id: 'administrador' }])

      await rotulo(page, 'Ingresa como Administrador')
      await ingresar(page, correo)
      await rotulo(page, 'Abre la pestaña Motos de Transportes')
      await page.goto('/ventas/transportes?pestana=motos')
      await expect(page.getByRole('button', { name: 'Registrar envío' }).first()).toBeVisible()

      await rotulo(page, 'Elige el motivo Devolución (el Cambio ofrece «Productos que lleva»)')
      await page.getByRole('button', { name: 'Registrar envío' }).first().click()
      const alta = page.getByRole('dialog', { name: 'Registrar envío en moto' })
      await alta.getByRole('button', { name: 'Cambio' }).click()
      await expect(alta.getByRole('heading', { name: 'Productos que lleva' })).toBeVisible()
      await alta.getByRole('button', { name: 'Devolución' }).click()
      await alta.getByLabel(/Cliente/).fill(cliente)
      await alta.getByLabel(/Mensajero/).fill(mensajero)
      await alta.getByRole('button', { name: 'Registrar envío' }).click()
      await expect(alta).toBeHidden()
      await expect(page.getByText('Envío registrado')).toBeVisible()

      await rotulo(page, 'La Devolución aparece con su etiqueta, el cliente y la mercadería «A retirar»')
      const tabla = page.getByRole('table', { name: 'Envíos en moto' })
      const fila = tabla.getByRole('row').filter({ hasText: cliente })
      await expect(fila.getByText('Devolución')).toBeVisible()
      await expect(fila.getByText(mensajero)).toBeVisible()
      await expect(fila.getByText('A retirar')).toBeVisible()

      await rotulo(page, 'La mercadería se abre con sus botones de cierre')
      await fila.getByRole('button', { name: /^Ver la mercadería/ }).click()
      const mercaderia = page.getByRole('dialog', { name: 'Mercadería del envío' })
      await expect(mercaderia.getByText(`${mensajero} · ${cliente} · Devolución`)).toBeVisible()
      await expect(mercaderia.getByText('Este envío no lleva productos.')).toBeVisible()
      await mercaderia.getByRole('button', { name: 'Listo' }).click()
      await expect(mercaderia).toBeHidden()
    } finally {
      // Limpieza: borrar la organización arrastra sus envíos y su tienda; el Supabase local no acumula datos sembrados.
      if (orgId) {
        await borrar(`usuarios_organizacion?organizacion_id=eq.${orgId}`)
        await borrar(`organizaciones?id=eq.${orgId}`)
      }
      for (const id of ids) await borrarUsuario(id)
    }
  })

  test('registrar un Cambio descuenta del stock; «Volvió» y lo traído en buen estado lo devuelven', async ({ page }) => {
    test.setTimeout(150_000)
    const sufijo = randomUUID().slice(0, 8)
    const correo = `admin-cambio-${sufijo}@example.com`
    const tienda = `Tienda Cambio ${sufijo}`
    const cliente = `Cliente Ficticio ${sufijo}`
    const nombreProducto = `Joystick E2E ${sufijo}`

    let orgId: string | undefined
    const ids: string[] = []
    try {
      const [org] = await rest<{ id: string }>('organizaciones', { nombre: `E2E cambio ${sufijo}` })
      orgId = org.id
      const [empresa] = await rest<{ id: string }>('empresas', [{ organizacion_id: org.id, nombre: tienda }], 'dominio')
      const idAdmin = await altaUsuario(correo)
      ids.push(idAdmin)
      await rest('usuarios_organizacion', [{ user_id: idAdmin, organizacion_id: org.id, rol_id: 'administrador' }])
      await rest('usuario_empresa_activa', [{ user_id: idAdmin, empresa_id: empresa.id }])

      const [producto] = await rest<{ id: string }>(
        'productos', [{ organizacion_id: org.id, nombre: nombreProducto, sku: `E2E-CAM-${sufijo}`, moneda: 'ARS', precio_lista: 100 }], 'dominio')
      await rest('producto_empresa', [{ producto_id: producto.id, empresa_id: empresa.id, organizacion_id: org.id }], 'dominio')
      const [deposito] = await leer<{ id: string }>(`depositos?organizacion_id=eq.${org.id}&por_defecto=eq.true&select=id`, 'dominio')
      await rest('existencias?on_conflict=producto_id', [{ producto_id: producto.id, organizacion_id: org.id, cantidad: 5, minimo: 0 }], 'dominio', UPSERT_FUSIONAR)
      await rest('existencias_deposito?on_conflict=producto_id,deposito_id',
        [{ producto_id: producto.id, deposito_id: deposito.id, organizacion_id: org.id, cantidad: 5 }], 'dominio', UPSERT_FUSIONAR)

      await rotulo(page, 'Ingresa como Administrador')
      await ingresar(page, correo)
      await page.goto('/ventas/transportes?pestana=motos')
      await page.getByRole('button', { name: 'Registrar envío' }).first().click()
      const alta = page.getByRole('dialog', { name: 'Registrar envío en moto' })

      await rotulo(page, 'Elige el motivo Cambio y el producto que lleva el mensajero')
      await alta.getByRole('button', { name: 'Cambio' }).click()
      await alta.getByLabel(/Cliente/).fill(cliente)
      await alta.getByLabel(/Mensajero/).fill(`Moto ${sufijo}`)
      await alta.getByRole('combobox').first().fill(nombreProducto)
      await page.getByRole('option', { name: new RegExp(nombreProducto) }).click()
      await alta.getByLabel(`Cantidad de ${nombreProducto}`).fill('2')
      await alta.getByRole('button', { name: 'Registrar envío' }).click()
      await expect(alta).toBeHidden()
      await expect(page.getByText('Envío registrado · descontado del stock')).toBeVisible()

      await rotulo(page, 'El stock bajó 2 unidades')
      await expect.poll(async () => (await leer<{ cantidad: number }>(`existencias?producto_id=eq.${producto.id}&select=cantidad`, 'dominio'))[0]?.cantidad).toBe(3)

      await rotulo(page, 'El resumen por mensajero cuenta las 2 unidades en la calle')
      const resumen = page.getByRole('table', { name: 'Mercadería por mensajero' })
      await expect(resumen.getByRole('row', { name: new RegExp(`Moto ${sufijo}.*2.*0`) })).toBeVisible()
      await expect(page.getByText('2 unidades en la calle')).toBeVisible()

      await rotulo(page, 'Cierra el producto como «Volvió»: el stock vuelve')
      await page.getByRole('button', { name: /^Ver la mercadería de .*: 2 en la calle$/ }).click()
      const mercaderia = page.getByRole('dialog', { name: 'Mercadería del envío' })
      await mercaderia.getByRole('button', { name: 'Volvió' }).click()
      await expect(mercaderia.getByText('Volvió: sumado al stock')).toBeVisible()
      await rotulo(page, 'Al cerrar el producto el resumen se recalcula')
      await expect(page.getByText('0 unidades en la calle')).toBeVisible()
      await expect.poll(async () => (await leer<{ cantidad: number }>(`existencias?producto_id=eq.${producto.id}&select=cantidad`, 'dominio'))[0]?.cantidad).toBe(5)

      await rotulo(page, 'Anota lo que trajo el cliente y lo suma al stock «En buen estado»')
      await mercaderia.getByRole('button', { name: '+ Trajo un producto del cliente' }).click()
      await mercaderia.getByRole('combobox').first().fill(nombreProducto)
      await page.getByRole('option', { name: new RegExp(nombreProducto) }).click()
      await mercaderia.getByRole('button', { name: 'En buen estado' }).click()
      await expect(mercaderia.getByText('Sumado al stock')).toBeVisible()
      await expect.poll(async () => (await leer<{ cantidad: number }>(`existencias?producto_id=eq.${producto.id}&select=cantidad`, 'dominio'))[0]?.cantidad).toBe(6)

      await rotulo(page, 'Lo traído «Fallado» se aparta y no suma stock')
      await mercaderia.getByRole('button', { name: '+ Trajo un producto del cliente' }).click()
      await mercaderia.getByRole('combobox').first().fill(nombreProducto)
      await page.getByRole('option', { name: new RegExp(nombreProducto) }).click()
      await mercaderia.getByRole('button', { name: 'Fallado' }).click()
      await expect(mercaderia.getByText('Apartado: no se vende')).toBeVisible()
      await expect.poll(async () => (await leer<{ cantidad: number }>(`existencias?producto_id=eq.${producto.id}&select=cantidad`, 'dominio'))[0]?.cantidad).toBe(6)
    } finally {
      if (orgId) {
        // El libro de stock es inmutable: se limpia solo con el borrado en cascada de la organización.
        await borrar(`usuario_empresa_activa?user_id=in.(${ids.join(',')})`)
        await borrar(`usuarios_organizacion?organizacion_id=eq.${orgId}`)
        await borrar(`organizaciones?id=eq.${orgId}`)
      }
      for (const id of ids) await borrarUsuario(id)
    }
  })
})
