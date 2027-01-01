import { randomUUID } from 'node:crypto'
import type { Page } from '@playwright/test'
import { expect, test } from './fixture'
import { CONTRASENA_E2E, UPSERT_FUSIONAR, altaUsuario, borrarUsuario, cabeceras, leer, limpiarOrganizacion, rest, serviceKey, url } from './soporte/fixtures'

// Descuentos por cantidad en cada producto (F-PRE-27, MSF-1134): el administrador agrega una escala desde la ficha del producto, ve el
// precio por unidad, la guarda, y una venta que alcanza esas unidades sale al precio de la escala con su marca «Caja −10 %»; una
// cantidad menor paga el precio de lista. Todo entra por la pantalla o por las RPC con la sesión de la persona: la service-role solo
// SIEMBRA lo que el alta real también hace (organización, empresa, cliente, producto, stock, concepto y usuario de Auth).

const MENOS = '−'

async function sesionDe(correo: string): Promise<string> {
  const r = await fetch(`${url}/auth/v1/token?grant_type=password`, { method: 'POST', headers: cabeceras(), body: JSON.stringify({ email: correo, password: CONTRASENA_E2E }) })
  if (!r.ok) throw new Error(`sesión de ${correo}: ${r.status} ${await r.text()}`)
  return ((await r.json()) as { access_token: string }).access_token
}

async function rpc<T>(token: string, funcion: string, argumentos: unknown): Promise<T> {
  const r = await fetch(`${url}/rest/v1/rpc/${funcion}`, { method: 'POST', headers: cabeceras({ authorization: `Bearer ${token}` }), body: JSON.stringify(argumentos) })
  if (!r.ok) throw new Error(`RPC ${funcion}: ${r.status} ${await r.text()}`)
  return (await r.json().catch(() => null)) as T
}

async function ingresar(page: Page, correo: string) {
  await page.goto('/login')
  await page.getByLabel('Correo').fill(correo)
  await page.getByLabel('Contraseña').fill(CONTRASENA_E2E)
  await page.getByRole('button', { name: 'Ingresar' }).click()
  await expect(page).not.toHaveURL(/\/login/)
}

type Comprobante = { id: string; updated_at: string }
type Linea = { precio_unitario: number; escala_concepto: string | null; escala_unidades: number | null; escala_descuento_pct: number | null }

test.describe('Descuentos por cantidad · escala en un producto y venta que la alcanza', () => {
  test.skip(!url || !serviceKey, 'Requiere el stack local de Supabase (SUPABASE_URL y SUPABASE_SERVICE_ROLE_KEY).')
  test.setTimeout(180_000)

  test('agrega la escala en la ficha, ve el precio c/u, guarda y la venta de 10 unidades cobra la escala', async ({ page }) => {
    const sufijo = randomUUID().slice(0, 8)
    const correo = `admin-escalas-${sufijo}@example.com`
    const nombre = `Joystick escalas ${sufijo}`
    let orgId: string | undefined
    let idUsuario: string | undefined
    try {
      const [org] = await rest<{ id: string }>('organizaciones', { nombre: `E2E escalas ${sufijo}` })
      orgId = org.id
      const [deposito] = await leer<{ id: string }>(`depositos?organizacion_id=eq.${org.id}&por_defecto=eq.true&select=id`, 'dominio')
      idUsuario = await altaUsuario(correo)
      await rest('usuarios_organizacion', { user_id: idUsuario, organizacion_id: org.id, rol_id: 'administrador' })
      const [empresa] = await rest<{ id: string }>('empresas', { organizacion_id: org.id, nombre: `Tienda escalas ${sufijo}`, activa: true }, 'dominio')
      await rest('depositos_empresas', { deposito_id: deposito.id, empresa_id: empresa.id, organizacion_id: org.id }, 'dominio')
      await rest('usuario_empresa_activa', { user_id: idUsuario, empresa_id: empresa.id })
      const [cliente] = await rest<{ id: string }>('clientes', { organizacion_id: org.id, nombre: `Cliente escalas ${sufijo}`, tipo: 'minorista', archivado_en: null })
      const [producto] = await rest<{ id: string }>('productos', { organizacion_id: org.id, nombre, sku: `ESC-${sufijo}`, moneda: 'ARS', precio_lista: 1000 }, 'dominio')
      await rest('producto_empresa', { producto_id: producto.id, empresa_id: empresa.id, organizacion_id: org.id }, 'dominio')
      await rest('existencias?on_conflict=producto_id', [{ producto_id: producto.id, organizacion_id: org.id, cantidad: 50, reservado: 0 }], 'dominio', UPSERT_FUSIONAR)
      await rest('existencias_deposito', [{ producto_id: producto.id, deposito_id: deposito.id, organizacion_id: org.id, cantidad: 50, reservado: 0 }], 'dominio')
      await rest('conceptos_escala', { organizacion_id: org.id, nombre: 'Caja', unidades: 10, descuento_pct: 5 }, 'dominio')

      // Ficha: la tarjeta empieza vacía, se agrega «Caja» (valores generales) y se ve el precio por unidad sobre la lista.
      await ingresar(page, correo)
      await page.goto(`/productos/${producto.id}/edit`)
      await expect(page.getByRole('heading', { name: 'Descuentos por cantidad' })).toBeVisible()
      await expect(page.getByText(/se vende al precio de lista/)).toBeVisible()

      // «Conceptos…»: se edita en la fila; cerrar con la cruz pide confirmar y «Listo» guarda (el general pasa de 5 % a 10 %).
      const conceptos = page.getByRole('dialog', { name: 'Conceptos de escala' })
      const porcentaje = conceptos.getByLabel('Porcentaje general de Caja')
      await page.getByRole('button', { name: 'Conceptos…' }).click()
      await porcentaje.fill('15')
      await conceptos.getByRole('button', { name: /Cerrar/ }).click()
      await page.getByRole('dialog', { name: 'Descartar cambios' }).getByRole('button', { name: 'Descartar cambios' }).click()
      await expect(conceptos).toBeHidden()
      await page.getByRole('button', { name: 'Conceptos…' }).click()
      await expect(porcentaje).toHaveValue('5')
      await porcentaje.fill('10')
      await conceptos.getByRole('button', { name: 'Listo' }).click()
      await expect(conceptos).toBeHidden()

      await page.getByRole('button', { name: '+ Agregar escala' }).click()
      await page.getByRole('combobox', { name: 'Concepto' }).click()
      await page.getByRole('option', { name: 'Caja' }).click()
      await expect(page.getByText('$ 900')).toBeVisible()
      await page.getByRole('button', { name: 'Guardar escalas' }).click()
      await expect(page.getByText('Escalas guardadas')).toBeVisible()

      // Venta: 9 unidades no alcanzan la escala (lista, $ 1.000); 10 sí (Caja −10 %, $ 900).
      const token = await sesionDe(correo)
      const facturar = async (cantidad: number) => {
        const c = await rpc<Comprobante>(token, 'crear_comprobante', { p_tipo: 'factura', p_empresa_id: empresa.id, p_cliente_id: cliente.id, p_canal: 'mostrador', p_fecha: new Date().toISOString().slice(0, 10) })
        await rpc(token, 'guardar_lineas_comprobante', { p_id: c.id, p_lineas: [{ producto_id: producto.id, cantidad, deposito_id: deposito.id }], p_actualizado_en: c.updated_at })
        const { lineas } = await rpc<{ lineas: Linea[] }>(token, 'obtener_comprobante', { p_id: c.id })
        return { id: c.id, linea: lineas[0] }
      }
      const corta = await facturar(9)
      expect(Number(corta.linea.precio_unitario)).toBe(1000)
      expect(corta.linea.escala_concepto).toBeNull()
      const larga = await facturar(10)
      expect(Number(larga.linea.precio_unitario)).toBe(900)
      expect(larga.linea.escala_concepto).toBe('Caja')
      expect(Number(larga.linea.escala_descuento_pct)).toBe(10)

      // El comprobante muestra la marca de la escala que cobró la línea.
      await page.goto(`/ventas/comprobantes/${larga.id}`)
      await expect(page.getByText(`Caja ${MENOS}10 %`)).toBeVisible()
    } finally {
      if (idUsuario) await borrarUsuario(idUsuario)
      if (orgId) await limpiarOrganizacion(orgId)
    }
  })

  test('la vista «Descuentos por cantidad» lista los productos, cambia una casilla y la venta cobra el valor propio', async ({ page }) => {
    const sufijo = randomUUID().slice(0, 8)
    const correo = `admin-vista-escalas-${sufijo}@example.com`
    const nombre = `Cable vista ${sufijo}`
    let orgId: string | undefined
    let idUsuario: string | undefined
    try {
      const [org] = await rest<{ id: string }>('organizaciones', { nombre: `E2E vista escalas ${sufijo}` })
      orgId = org.id
      const [deposito] = await leer<{ id: string }>(`depositos?organizacion_id=eq.${org.id}&por_defecto=eq.true&select=id`, 'dominio')
      idUsuario = await altaUsuario(correo)
      await rest('usuarios_organizacion', { user_id: idUsuario, organizacion_id: org.id, rol_id: 'administrador' })
      const [empresa] = await rest<{ id: string }>('empresas', { organizacion_id: org.id, nombre: `Tienda vista ${sufijo}`, activa: true }, 'dominio')
      await rest('depositos_empresas', { deposito_id: deposito.id, empresa_id: empresa.id, organizacion_id: org.id }, 'dominio')
      await rest('usuario_empresa_activa', { user_id: idUsuario, empresa_id: empresa.id })
      const [cliente] = await rest<{ id: string }>('clientes', { organizacion_id: org.id, nombre: `Cliente vista ${sufijo}`, tipo: 'minorista', archivado_en: null })
      const [producto] = await rest<{ id: string }>('productos', { organizacion_id: org.id, nombre, sku: `VIS-${sufijo}`, moneda: 'ARS', precio_lista: 1000 }, 'dominio')
      await rest('producto_empresa', { producto_id: producto.id, empresa_id: empresa.id, organizacion_id: org.id }, 'dominio')
      await rest('existencias?on_conflict=producto_id', [{ producto_id: producto.id, organizacion_id: org.id, cantidad: 50, reservado: 0 }], 'dominio', UPSERT_FUSIONAR)
      await rest('existencias_deposito', [{ producto_id: producto.id, deposito_id: deposito.id, organizacion_id: org.id, cantidad: 50, reservado: 0 }], 'dominio')
      const [concepto] = await rest<{ id: string }>('conceptos_escala', { organizacion_id: org.id, nombre: 'Caja', unidades: 10, descuento_pct: 10 }, 'dominio')
      await rest('producto_escalas', { producto_id: producto.id, concepto_id: concepto.id, organizacion_id: org.id }, 'dominio')

      // Vista: la casilla muestra el general; se pasa a valores propios (5 u., 20 %) desde la ventana.
      await ingresar(page, correo)
      await page.goto('/productos')
      await page.getByRole('button', { name: 'Descuentos por cantidad' }).click()
      await page.getByRole('textbox', { name: 'Buscar producto por nombre o código' }).fill(nombre)
      const casilla = page.getByRole('button', { name: new RegExp(`^Caja de ${nombre}: 10 u\\. · 10 %$`) })
      await expect(casilla).toBeVisible()
      await casilla.click()
      const ventana = page.getByRole('dialog', { name: /Caja/ })
      await ventana.getByLabel('Desde unidades').fill('5')
      await ventana.getByLabel('Descuento').fill('20')
      await ventana.getByRole('button', { name: 'Guardar' }).click()
      await expect(page.getByRole('button', { name: new RegExp(`^Caja de ${nombre}: 5 u\\. · 20 % \\(propio\\)$`) })).toBeVisible()

      // El filtro deja solo los que tienen valores propios.
      await page.getByRole('button', { name: /Solo los que tienen valores propios/ }).click()
      await expect(page.getByText(nombre)).toBeVisible()

      // Venta: 5 unidades alcanzan la escala propia (20 %, $ 800 c/u).
      const token = await sesionDe(correo)
      const c = await rpc<Comprobante>(token, 'crear_comprobante', { p_tipo: 'factura', p_empresa_id: empresa.id, p_cliente_id: cliente.id, p_canal: 'mostrador', p_fecha: new Date().toISOString().slice(0, 10) })
      await rpc(token, 'guardar_lineas_comprobante', { p_id: c.id, p_lineas: [{ producto_id: producto.id, cantidad: 5, deposito_id: deposito.id }], p_actualizado_en: c.updated_at })
      const { lineas } = await rpc<{ lineas: Linea[] }>(token, 'obtener_comprobante', { p_id: c.id })
      expect(Number(lineas[0].precio_unitario)).toBe(800)
      expect(Number(lineas[0].escala_descuento_pct)).toBe(20)
    } finally {
      if (idUsuario) await borrarUsuario(idUsuario)
      if (orgId) await limpiarOrganizacion(orgId)
    }
  })
})
