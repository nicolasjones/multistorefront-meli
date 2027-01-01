import { randomUUID } from 'node:crypto'
import { expect, test, type Page } from '@playwright/test'
import { UPSERT_FUSIONAR, altaUsuario, borrar, borrarUsuario, cabeceras, leer, rest, serviceKey, url } from './soporte/fixtures'

// Cotización por proveedor: crear un tipo de dólar → asignarlo a un proveedor → el precio y el costo del producto en USD
// salen del dólar del proveedor → mover el tipo mueve el precio → vender y comprobar la cotización guardada en la línea, que no
// cambia con el dólar (D10). Requiere el stack local (`pnpm dev:supabase`) y la web servida; siembra con la API admin desde Node
// (la service-role key nunca llega al navegador). Sin SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY el archivo se omite
// (no entra al CI público): ver docs/e2e-app.md.
//
// Cifras: General $ 1.000; tipo «Blue» $ 1.500; producto USD 10 con costo USD 4 de un proveedor.
//   sin asignar   precio $ 10.000
//   con «Blue»    precio $ 15.000 · costo $ 6.000
//   «Blue» a 1600 precio $ 16.000 · la línea vendida a 1.500 conserva $ 6.000 de costo

const password = 'Correcta-12345!'

async function tokenDe(correo: string): Promise<string> {
  const r = await fetch(`${url}/auth/v1/token?grant_type=password`, { method: 'POST', headers: cabeceras(), body: JSON.stringify({ email: correo, password }) })
  if (!r.ok) throw new Error(`sesión de ${correo}: ${r.status} ${await r.text()}`)
  return ((await r.json()) as { access_token: string }).access_token
}

async function rpc<T>(token: string, funcion: string, argumentos: unknown): Promise<T> {
  const r = await fetch(`${url}/rest/v1/rpc/${funcion}`, { method: 'POST', headers: cabeceras({ authorization: `Bearer ${token}` }), body: JSON.stringify(argumentos) })
  if (!r.ok) throw new Error(`RPC ${funcion}: ${r.status} ${await r.text()}`)
  return (await r.json()) as T
}

async function ingresar(page: Page, correo: string) {
  await page.goto('/login')
  await page.getByLabel('Correo').fill(correo)
  await page.getByLabel('Contraseña').fill(password)
  await page.getByRole('button', { name: 'Ingresar' }).click()
  await expect(page).not.toHaveURL(/\/login/)
}

async function precioEnListado(page: Page, nombre: string) {
  await page.goto('/productos')
  const fila = page.getByRole('row', { name: new RegExp(nombre) })
  await expect(fila).toBeVisible()
  return fila
}

test.describe('Dólar por proveedor', () => {
  test.skip(!url || !serviceKey, 'Requiere el stack local de Supabase (SUPABASE_URL y SUPABASE_SERVICE_ROLE_KEY).')

  test('crear un tipo, asignarlo a un proveedor, ver el precio y vender con la cotización guardada', async ({ browser }) => {
    test.setTimeout(180_000)
    const sufijo = randomUUID().slice(0, 8)
    const correo = `admin-dolar-proveedor-${sufijo}@example.com`
    const proveedor = `Proveedor Dólar ${sufijo}`
    const producto = `Producto Dólar ${sufijo}`
    const tipo = `Blue ${sufijo}`
    let orgId: string | undefined
    let idUsuario: string | undefined
    try {
      // Siembra: organización (crea el depósito principal), administrador, empresa, cliente, proveedor y un producto en USD con stock.
      const [org] = await rest<{ id: string }>('organizaciones', { nombre: `E2E dólar proveedor ${sufijo}` })
      orgId = org.id
      const [deposito] = await leer<{ id: string }>(`depositos?organizacion_id=eq.${org.id}&por_defecto=eq.true&select=id`, 'dominio')
      idUsuario = await altaUsuario(correo)
      await rest('usuarios_organizacion', [{ user_id: idUsuario, organizacion_id: org.id, rol_id: 'administrador' }])
      const [empresa] = await rest<{ id: string }>('empresas', { organizacion_id: org.id, nombre: `Tienda dólar ${sufijo}`, activa: true }, 'dominio')
      await rest('depositos_empresas', [{ deposito_id: deposito.id, empresa_id: empresa.id, organizacion_id: org.id }], 'dominio')
      await rest('cotizacion_inicial', { organizacion_id: org.id, valor: 1000 }, 'dominio')
      const [cliente] = await rest<{ id: string }>('clientes', { organizacion_id: org.id, nombre: `Cliente dólar ${sufijo}`, tipo: 'minorista', archivado_en: null })
      const [prov] = await rest<{ id: string }>('proveedores', { organizacion_id: org.id, razon_social: proveedor, cuit: '20123456786' }, 'dominio')
      const [prod] = await rest<{ id: string }>('productos', {
        organizacion_id: org.id, nombre: producto, sku: `E2E-DOL-${sufijo}`, moneda: 'USD', precio_lista: 10, proveedor_id: prov.id,
      }, 'dominio')
      await rest('producto_costos?on_conflict=producto_id', [{ producto_id: prod.id, organizacion_id: org.id, costo: 4 }], 'dominio', UPSERT_FUSIONAR)
      await rest('producto_empresa', [{ producto_id: prod.id, empresa_id: empresa.id, organizacion_id: org.id }], 'dominio', UPSERT_FUSIONAR)
      await rest('existencias?on_conflict=producto_id', [{ producto_id: prod.id, organizacion_id: org.id, cantidad: 5, reservado: 0 }], 'dominio', UPSERT_FUSIONAR)
      await rest('existencias_deposito', [{ producto_id: prod.id, deposito_id: deposito.id, organizacion_id: org.id, cantidad: 5, reservado: 0 }], 'dominio')

      const contexto = await browser.newContext()
      const page = await contexto.newPage()
      await ingresar(page, correo)

      // Antes de asignar un dólar, el producto se calcula con el General.
      await expect(await precioEnListado(page, producto)).toContainText('$ 10.000,00 (USD 10,00)')

      // Crear el tipo «Blue» a $ 1.500.
      await page.goto('/cotizacion')
      await page.getByRole('button', { name: 'Por proveedor' }).click()
      await page.getByRole('button', { name: '+ Nuevo tipo de dólar' }).click()
      const tarjetaTipos = page.locator('section[aria-labelledby="titulo-tipos-dolar"]')
      await tarjetaTipos.getByLabel('Nombre').fill(tipo)
      await tarjetaTipos.getByLabel('Cotización', { exact: true }).fill('1500')
      await tarjetaTipos.getByRole('button', { name: 'Crear' }).click()
      await expect(tarjetaTipos.getByText(tipo).first()).toBeVisible()
      // El General se ve como campo de solo lectura.
      await expect(tarjetaTipos.getByLabel('Cotización de General')).toHaveValue('1000')

      // Asignarlo al proveedor: moneda en dólares y ese tipo (el cambio de moneda con productos en USD pide confirmar).
      await page.getByRole('button', { name: `Cambiar moneda y dólar de ${proveedor}` }).click()
      const dialogo = page.getByRole('dialog', { name: `Moneda y dólar de ${proveedor}` })
      // En pesos no se usa dólar: no hay vista previa.
      await dialogo.getByRole('button', { name: 'Pesos' }).click()
      // La vista previa se pide 250 ms después de elegir: se espera de más para que, si apareciera, se vea.
      await page.waitForTimeout(1500)
      await expect(dialogo.getByText(/Vista previa|Calculando la vista previa/)).toHaveCount(0)
      await dialogo.getByRole('button', { name: 'Dólares' }).click()
      await expect(dialogo.getByRole('heading', { name: /Vista previa/ })).toBeVisible()
      await dialogo.getByRole('button', { name: new RegExp(`^${tipo} · `) }).click()
      await dialogo.getByRole('button', { name: 'Aplicar', exact: true }).click()
      // El cambio de moneda con productos en USD exige confirmar: el mismo botón pasa a «Confirmar y aplicar».
      await dialogo.getByRole('button', { name: 'Confirmar y aplicar' }).click()
      await expect(dialogo).toBeHidden()

      // El precio y el costo salen del dólar del proveedor: $ 15.000 y margen del 60 % con el mismo dólar.
      const fila = await precioEnListado(page, producto)
      await expect(fila).toContainText('$ 15.000,00 (USD 10,00)')
      await expect(fila).toContainText('60 %')

      // Vender: la línea guarda el dólar efectivo y el costo en pesos con él.
      const token = await tokenDe(correo)
      const comprobante = await rpc<{ id: string; updated_at: string }>(token, 'crear_comprobante', {
        p_tipo: 'factura', p_empresa_id: empresa.id, p_cliente_id: cliente.id, p_canal: 'mostrador', p_fecha: new Date().toISOString().slice(0, 10),
      })
      await rpc(token, 'guardar_lineas_comprobante', {
        p_id: comprobante.id, p_lineas: [{ producto_id: prod.id, cantidad: 1, deposito_id: deposito.id }], p_actualizado_en: comprobante.updated_at,
      })
      await rpc(token, 'confirmar_comprobante', { p_id: comprobante.id })
      const linea = async () => (await leer<{ cotizacion: string; costo_unitario: string }>(`comprobantes_venta_lineas?comprobante_id=eq.${comprobante.id}&select=cotizacion,costo_unitario`, 'dominio'))[0]
      expect(Number((await linea()).cotizacion)).toBe(1500)
      expect(Number((await linea()).costo_unitario)).toBe(6000)

      // Mover el tipo mueve el precio al instante; lo ya vendido conserva su cotización.
      const [fila1] = await leer<{ id: string }>(`tipos_dolar?organizacion_id=eq.${org.id}&nombre=eq.${encodeURIComponent(tipo)}&select=id`, 'dominio')
      await rpc(token, 'guardar_cotizaciones_tipos', { p_cambios: [{ tipo_dolar_id: fila1.id, valor: 1600, valor_esperado: 1500 }], p_confirmar: false })
      await expect(await precioEnListado(page, producto)).toContainText('$ 16.000,00 (USD 10,00)')
      expect(Number((await linea()).cotizacion)).toBe(1500)
      expect(Number((await linea()).costo_unitario)).toBe(6000)
      await contexto.close()
    } finally {
      if (orgId) {
        await borrar(`usuarios_organizacion?organizacion_id=eq.${orgId}`)
        await borrar(`organizaciones?id=eq.${orgId}`)
      }
      if (idUsuario) await borrarUsuario(idUsuario)
    }
  })
})
