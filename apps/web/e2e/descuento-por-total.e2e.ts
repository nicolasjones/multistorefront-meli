import { randomUUID } from 'node:crypto'
import type { Page } from '@playwright/test'
import { expect, test } from './fixture'
import { CONTRASENA_E2E, UPSERT_FUSIONAR, altaUsuario, borrar, borrarUsuario, cabeceras, leer, limpiarOrganizacion, rest, serviceKey, url } from './soporte/fixtures'

// Descuento por total de la compra (MSF-1078). F-PRE-22 (MSF-1079), tramos por tienda: el administrador entra en «Configuración de ventas →
// Descuentos por monto», carga dos tramos, recarga y los ve, enciende y apaga el interruptor y comprueba que la otra tienda sigue
// vacía. F-PRE-22 no toca precios: no usa la bandera `descuento_total`. Todo entra por la pantalla; la service-role solo SIEMBRA
// lo que el alta real también hace (organización, empresas y usuario de Auth).
// F-PRE-23 (MSF-1080), aplicación en la venta: con la bandera `descuento_total` encendida en el entorno de prueba (D38, se restaura al
// terminar), un comprobante que llega al tramo cobra el descuento con su marca y su frase, y al bajar la cantidad vuelve al precio de lista.
// F-PRE-24 (MSF-1081), combinar con los otros descuentos: ante el mismo total, el cliente con lista −20 % paga la lista y el cliente sin lista paga el
// tramo; nunca los dos sumados, y la frase cierra con el ahorro sobre el precio normal. Enciende también `listas_precios` (se restaura).
// F-PRE-25 (MSF-1082), conservar al copiar, facturar y en notas de crédito: presupuesto con tramo, copia con los tramos vigentes, factura del original
// con su snapshot aunque los tramos cambien y nota de crédito parcial al precio cobrado con la misma marca (D38: la bandera se restaura).

// D38: la bandera `descuento_total` nace APAGADA y ninguna migración la enciende; el E2E la enciende y devuelve el valor previo al terminar.
async function fijarBandera(clave: string, activa: boolean): Promise<boolean> {
  const ruta = `banderas_plataforma?clave=eq.${clave}`
  const previa = (await leer<{ activa: boolean }>(`${ruta}&select=activa`))[0]?.activa ?? false
  const r = await fetch(`${url}/rest/v1/${ruta}`, {
    method: 'PATCH',
    headers: cabeceras({ 'content-profile': 'public' }),
    body: JSON.stringify({ activa }),
  })
  if (!r.ok) throw new Error(`bandera ${clave}: ${r.status} ${await r.text()}`)
  return previa
}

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

test.describe('Descuento por total · tramos por tienda en Configuración de ventas', () => {
  test.skip(!url || !serviceKey, 'Requiere el stack local de Supabase (SUPABASE_URL y SUPABASE_SERVICE_ROLE_KEY).')
  test.setTimeout(120_000)

  test('carga dos tramos, recarga y los ve; enciende y apaga el interruptor; la otra tienda está vacía', async ({ page }) => {
    const sufijo = randomUUID().slice(0, 8)
    const correo = `admin-tramos-${sufijo}@example.com`
    const tiendaA = `Tienda A ${sufijo}`
    const tiendaB = `Tienda B ${sufijo}`
    let orgId: string | undefined
    let idUsuario: string | undefined
    try {
      const [org] = await rest<{ id: string }>('organizaciones', { nombre: `E2E tramos ${sufijo}` })
      orgId = org.id
      idUsuario = await altaUsuario(correo)
      await rest('usuarios_organizacion', { user_id: idUsuario, organizacion_id: org.id, rol_id: 'administrador' })
      const [a] = await rest<{ id: string }>('empresas', { organizacion_id: org.id, nombre: tiendaA, activa: true }, 'dominio')
      await rest('empresas', { organizacion_id: org.id, nombre: tiendaB, activa: true }, 'dominio')
      await rest('usuario_empresa_activa', { user_id: idUsuario, empresa_id: a.id })

      await ingresar(page, correo)
      await page.goto('/ventas/configuracion')
      await page.getByRole('tab', { name: 'Descuentos por monto' }).click()
      await expect(page.getByRole('heading', { name: 'Descuento por total de la compra' })).toBeVisible()
      await expect(page.getByText('Todavía no hay tramos: no se aplica ningún descuento.')).toBeVisible()
      await expect(page.getByText('Apagado')).toBeVisible()

      // Dos tramos: cada uno se guarda al salir de su fila.
      await page.getByRole('button', { name: '+ Agregar tramo' }).click()
      await page.getByLabel('Compra desde, tramo 1').fill('100000')
      await page.getByLabel('Descuento, tramo 1').fill('3')
      await page.getByLabel('Descuento, tramo 1').blur()
      await page.getByRole('button', { name: '+ Agregar tramo' }).click()
      await page.getByLabel('Compra desde, tramo 2').fill('250000')
      await page.getByLabel('Descuento, tramo 2').fill('5')
      await page.getByLabel('Descuento, tramo 2').blur()

      // Un tramo inválido avisa y no se guarda.
      await page.getByRole('button', { name: '+ Agregar tramo' }).click()
      await page.getByLabel('Compra desde, tramo 3').fill('500000')
      await page.getByLabel('Descuento, tramo 3').fill('100')
      await page.getByLabel('Descuento, tramo 3').blur()
      await expect(page.getByText('El descuento tiene que ser mayor que 0 y menor que 100.')).toBeVisible()
      await page.getByRole('button', { name: 'Quitar tramo 3' }).click()

      // Recargar: los tramos siguen ahí, ordenados.
      await page.reload()
      await page.getByRole('tab', { name: 'Descuentos por monto' }).click()
      await expect(page.getByLabel('Compra desde, tramo 1')).toHaveValue('100000')
      await expect(page.getByLabel('Descuento, tramo 1')).toHaveValue('3')
      await expect(page.getByLabel('Compra desde, tramo 2')).toHaveValue('250000')
      await expect(page.getByLabel('Descuento, tramo 2')).toHaveValue('5')
      await expect(page.getByLabel('Compra desde, tramo 3')).toHaveCount(0)

      // Encender y apagar conserva los tramos.
      const interruptor = page.getByLabel('Descuento por total de la compra', { exact: true })
      await interruptor.check()
      await expect(page.getByText('Activado')).toBeVisible()
      await page.reload()
      await page.getByRole('tab', { name: 'Descuentos por monto' }).click()
      await expect(page.getByText('Activado')).toBeVisible()
      await page.getByLabel('Descuento por total de la compra', { exact: true }).uncheck()
      await expect(page.getByText('Apagado')).toBeVisible()
      await expect(page.getByLabel('Compra desde, tramo 2')).toHaveValue('250000')

      // Quitar guarda al instante.
      await page.getByRole('button', { name: 'Quitar tramo 1' }).click()
      await page.reload()
      await page.getByRole('tab', { name: 'Descuentos por monto' }).click()
      await expect(page.getByLabel('Compra desde, tramo 1')).toHaveValue('250000')
      await expect(page.getByLabel('Compra desde, tramo 2')).toHaveCount(0)

      // La otra tienda no ve los tramos de esta.
      await page.getByRole('button', { name: tiendaB }).click()
      await expect(page.getByText('Todavía no hay tramos: no se aplica ningún descuento.')).toBeVisible()
      await expect(page.getByText('Apagado')).toBeVisible()
    } finally {
      if (idUsuario) await borrarUsuario(idUsuario)
      if (orgId) await limpiarOrganizacion(orgId)
    }
  })

  test('una venta que llega al tramo cobra el descuento con su marca y su frase; al bajar la cantidad vuelve al precio de lista', async ({ page }) => {
    const sufijo = randomUUID().slice(0, 8)
    const correo = `admin-venta-total-${sufijo}@example.com`
    let orgId: string | undefined
    let idUsuario: string | undefined
    let banderaPrevia = false
    try {
      banderaPrevia = await fijarBandera('descuento_total', true)
      const [org] = await rest<{ id: string }>('organizaciones', { nombre: `E2E venta total ${sufijo}` })
      orgId = org.id
      const [deposito] = await leer<{ id: string }>(`depositos?organizacion_id=eq.${org.id}&por_defecto=eq.true&select=id`, 'dominio')
      idUsuario = await altaUsuario(correo)
      await rest('usuarios_organizacion', { user_id: idUsuario, organizacion_id: org.id, rol_id: 'administrador' })
      const [empresa] = await rest<{ id: string }>('empresas', { organizacion_id: org.id, nombre: `Tienda total ${sufijo}`, activa: true }, 'dominio')
      await rest('depositos_empresas', { deposito_id: deposito.id, empresa_id: empresa.id, organizacion_id: org.id }, 'dominio')
      await rest('usuario_empresa_activa', { user_id: idUsuario, empresa_id: empresa.id })
      const [cliente] = await rest<{ id: string }>('clientes', { organizacion_id: org.id, nombre: `Cliente total ${sufijo}`, tipo: 'minorista', archivado_en: null })
      // Lista de $ 60.000: una unidad no llega al tramo de $ 100.000 (con o sin IVA) y dos sí.
      const [producto] = await rest<{ id: string }>('productos', { organizacion_id: org.id, nombre: `Consola total ${sufijo}`, sku: `TOT-${sufijo}`, moneda: 'ARS', precio_lista: 60000 }, 'dominio')
      await rest('producto_empresa', { producto_id: producto.id, empresa_id: empresa.id, organizacion_id: org.id }, 'dominio')
      await rest('existencias?on_conflict=producto_id', [{ producto_id: producto.id, organizacion_id: org.id, cantidad: 50, reservado: 0 }], 'dominio', UPSERT_FUSIONAR)
      await rest('existencias_deposito', [{ producto_id: producto.id, deposito_id: deposito.id, organizacion_id: org.id, cantidad: 50, reservado: 0 }], 'dominio')
      await rest('descuento_total_config', { empresa_id: empresa.id, organizacion_id: org.id, activo: true }, 'dominio')
      await rest('descuento_total_tramos', { organizacion_id: org.id, empresa_id: empresa.id, desde: 100000, descuento_pct: 5 }, 'dominio')

      const token = await sesionDe(correo)
      const c = await rpc<{ id: string; updated_at: string }>(token, 'crear_comprobante', { p_tipo: 'factura', p_empresa_id: empresa.id, p_cliente_id: cliente.id, p_canal: 'mostrador', p_fecha: new Date().toISOString().slice(0, 10) })
      const guardar = async (cantidad: number) => {
        const actual = await rpc<{ updated_at: string }>(token, 'obtener_comprobante', { p_id: c.id })
        await rpc(token, 'guardar_lineas_comprobante', { p_id: c.id, p_lineas: [{ producto_id: producto.id, cantidad, deposito_id: deposito.id }], p_actualizado_en: actual.updated_at })
      }

      await ingresar(page, correo)

      // Una unidad: no llega al primer tramo.
      await guardar(1)
      await page.goto(`/ventas/comprobantes/${c.id}`)
      await expect(page.getByText('La compra no llega al primer tramo.')).toBeVisible()
      await expect(page.getByText(/Por monto/)).toHaveCount(0)

      // Dos unidades: rige el tramo del 5 % y la línea lo dice.
      await guardar(2)
      await page.reload()
      await expect(page.getByText(/Total de la compra con IVA: \$ [\d.]+ \u2192 tramo del 5 %\./)).toBeVisible()
      await expect(page.getByText('Por monto \u22125 %')).toBeVisible()
      const dos = await rpc<{ lineas: { precio_unitario: number; total_descuento_pct: number }[] }>(token, 'obtener_comprobante', { p_id: c.id })
      expect(Number(dos.lineas[0].precio_unitario)).toBe(57000)
      expect(Number(dos.lineas[0].total_descuento_pct)).toBe(5)

      // Bajar la cantidad hasta cambiar de tramo recalcula la línea al precio de lista.
      await guardar(1)
      await page.reload()
      await expect(page.getByText('La compra no llega al primer tramo.')).toBeVisible()
      await expect(page.getByText(/Por monto/)).toHaveCount(0)
      const una = await rpc<{ lineas: { precio_unitario: number }[] }>(token, 'obtener_comprobante', { p_id: c.id })
      expect(Number(una.lineas[0].precio_unitario)).toBe(60000)
    } finally {
      await fijarBandera('descuento_total', banderaPrevia).catch(() => undefined)
      if (idUsuario) await borrarUsuario(idUsuario)
      if (orgId) await limpiarOrganizacion(orgId)
    }
  })

  test('ante el mismo total, el cliente con lista −20 % paga la lista y el que no tiene lista paga el tramo; el ahorro cierra la frase (F-PRE-24)', async ({ page }) => {
    const sufijo = randomUUID().slice(0, 8)
    const correo = `admin-combina-${sufijo}@example.com`
    let orgId: string | undefined
    let idUsuario: string | undefined
    let totalPrevia: boolean | undefined
    let listasPrevia: boolean | undefined
    try {
      // Se leen los dos valores previos ANTES de modificar cualquiera: si algo falla entre medio, el `finally` solo restaura lo que se llegó a fijar.
      const leerBandera = async (clave: string) => (await leer<{ activa: boolean }>(`banderas_plataforma?clave=eq.${clave}&select=activa`))[0]?.activa ?? false
      const totalOriginal = await leerBandera('descuento_total')
      const listasOriginal = await leerBandera('listas_precios')
      await fijarBandera('descuento_total', true)
      totalPrevia = totalOriginal
      await fijarBandera('listas_precios', true)
      listasPrevia = listasOriginal
      const [org] = await rest<{ id: string }>('organizaciones', { nombre: `E2E combina ${sufijo}` })
      orgId = org.id
      const [deposito] = await leer<{ id: string }>(`depositos?organizacion_id=eq.${org.id}&por_defecto=eq.true&select=id`, 'dominio')
      idUsuario = await altaUsuario(correo)
      await rest('usuarios_organizacion', { user_id: idUsuario, organizacion_id: org.id, rol_id: 'administrador' })
      const [empresa] = await rest<{ id: string }>('empresas', { organizacion_id: org.id, nombre: `Tienda combina ${sufijo}`, activa: true }, 'dominio')
      await rest('depositos_empresas', { deposito_id: deposito.id, empresa_id: empresa.id, organizacion_id: org.id }, 'dominio')
      await rest('usuario_empresa_activa', { user_id: idUsuario, empresa_id: empresa.id })
      const [conLista] = await rest<{ id: string }>('clientes', { organizacion_id: org.id, nombre: `Cliente con lista ${sufijo}`, tipo: 'minorista', archivado_en: null })
      const [sinLista] = await rest<{ id: string }>('clientes', { organizacion_id: org.id, nombre: `Cliente sin lista ${sufijo}`, tipo: 'minorista', archivado_en: null })
      // Lista de $ 60.000: dos unidades (con IVA, $ 145.200) alcanzan el tramo del 5 %.
      const [producto] = await rest<{ id: string }>('productos', { organizacion_id: org.id, nombre: `Consola combina ${sufijo}`, sku: `CMB-${sufijo}`, moneda: 'ARS', precio_lista: 60000 }, 'dominio')
      await rest('producto_empresa', { producto_id: producto.id, empresa_id: empresa.id, organizacion_id: org.id }, 'dominio')
      await rest('existencias?on_conflict=producto_id', [{ producto_id: producto.id, organizacion_id: org.id, cantidad: 50, reservado: 0 }], 'dominio', UPSERT_FUSIONAR)
      await rest('existencias_deposito', [{ producto_id: producto.id, deposito_id: deposito.id, organizacion_id: org.id, cantidad: 50, reservado: 0 }], 'dominio')
      await rest('descuento_total_config', { empresa_id: empresa.id, organizacion_id: org.id, activo: true }, 'dominio')
      await rest('descuento_total_tramos', { organizacion_id: org.id, empresa_id: empresa.id, desde: 100000, descuento_pct: 5 }, 'dominio')

      const token = await sesionDe(correo)
      const lista = await rpc<string>(token, 'guardar_lista_precios', { p_id: null, p_nombre: `Revendedores ${sufijo}`, p_descripcion: null, p_ajuste_pct: -20, p_actualizado: null })
      await rpc(token, 'asignar_lista_precios_cliente', { p_cliente: conLista.id, p_lista: lista })

      const crear = async (clienteId: string) => {
        const c = await rpc<{ id: string }>(token, 'crear_comprobante', { p_tipo: 'factura', p_empresa_id: empresa.id, p_cliente_id: clienteId, p_canal: 'mostrador', p_fecha: new Date().toISOString().slice(0, 10) })
        const actual = await rpc<{ updated_at: string }>(token, 'obtener_comprobante', { p_id: c.id })
        await rpc(token, 'guardar_lineas_comprobante', { p_id: c.id, p_lineas: [{ producto_id: producto.id, cantidad: 2, deposito_id: deposito.id }], p_actualizado_en: actual.updated_at })
        return c.id
      }
      const conListaId = await crear(conLista.id)
      const sinListaId = await crear(sinLista.id)

      await ingresar(page, correo)

      // Con lista −20 %: 48.000 por unidad (la lista gana al tramo de 57.000), sin marca de tramo; ahorro (60.000 − 48.000) × 2.
      await page.goto(`/ventas/comprobantes/${conListaId}`)
      await expect(page.getByText(/Total de la compra con IVA: \$ 145\.200 \u2192 tramo del 5 %\./)).toBeVisible()
      await expect(page.getByText(/Por monto/)).toHaveCount(0)
      await expect(page.getByText(/Lista: Revendedores .* \u221220 %/)).toBeVisible()
      await expect(page.getByText(/Ahorro sobre el precio normal: \$ 24\.000 \+ IVA/)).toBeVisible()
      await expect(page.getByText(/No se suman: en cada línea rige el que más conviene\./)).toBeVisible()
      const a = await rpc<{ lineas: { precio_unitario: number; total_descuento_pct: number | null }[] }>(token, 'obtener_comprobante', { p_id: conListaId })
      expect(Number(a.lineas[0].precio_unitario)).toBe(48000)
      expect(a.lineas[0].total_descuento_pct).toBeNull()

      // Sin lista, ante el mismo total: paga el tramo (57.000), con su marca; ahorro (60.000 − 57.000) × 2.
      await page.goto(`/ventas/comprobantes/${sinListaId}`)
      await expect(page.getByText('Por monto \u22125 %')).toBeVisible()
      await expect(page.getByText(/Ahorro sobre el precio normal: \$ 6\.000 \+ IVA/)).toBeVisible()
      const b = await rpc<{ lineas: { precio_unitario: number; total_descuento_pct: number }[] }>(token, 'obtener_comprobante', { p_id: sinListaId })
      expect(Number(b.lineas[0].precio_unitario)).toBe(57000)
      expect(Number(b.lineas[0].total_descuento_pct)).toBe(5)
    } finally {
      if (listasPrevia !== undefined) await fijarBandera('listas_precios', listasPrevia).catch(() => undefined)
      if (totalPrevia !== undefined) await fijarBandera('descuento_total', totalPrevia).catch(() => undefined)
      if (idUsuario) await borrarUsuario(idUsuario)
      if (orgId) await limpiarOrganizacion(orgId)
    }
  })

  test('copiar recalcula con los tramos vigentes; facturar y la nota de crédito conservan el precio y la marca del original (F-PRE-25)', async ({ page }) => {
    const sufijo = randomUUID().slice(0, 8)
    const correo = `admin-documentos-${sufijo}@example.com`
    let orgId: string | undefined
    let idUsuario: string | undefined
    let banderaPrevia: boolean | undefined
    try {
      banderaPrevia = await fijarBandera('descuento_total', true)
      const [org] = await rest<{ id: string }>('organizaciones', { nombre: `E2E documentos ${sufijo}` })
      orgId = org.id
      const [deposito] = await leer<{ id: string }>(`depositos?organizacion_id=eq.${org.id}&por_defecto=eq.true&select=id`, 'dominio')
      idUsuario = await altaUsuario(correo)
      await rest('usuarios_organizacion', { user_id: idUsuario, organizacion_id: org.id, rol_id: 'administrador' })
      const [empresa] = await rest<{ id: string }>('empresas', { organizacion_id: org.id, nombre: `Tienda documentos ${sufijo}`, activa: true }, 'dominio')
      await rest('depositos_empresas', { deposito_id: deposito.id, empresa_id: empresa.id, organizacion_id: org.id }, 'dominio')
      await rest('usuario_empresa_activa', { user_id: idUsuario, empresa_id: empresa.id })
      const [cliente] = await rest<{ id: string }>('clientes', { organizacion_id: org.id, nombre: `Cliente documentos ${sufijo}`, tipo: 'minorista', archivado_en: null })
      // Lista de $ 60.000: dos unidades (con IVA, $ 145.200) alcanzan el primer tramo.
      const [producto] = await rest<{ id: string }>('productos', { organizacion_id: org.id, nombre: `Consola documentos ${sufijo}`, sku: `DOC-${sufijo}`, moneda: 'ARS', precio_lista: 60000 }, 'dominio')
      await rest('producto_empresa', { producto_id: producto.id, empresa_id: empresa.id, organizacion_id: org.id }, 'dominio')
      await rest('existencias?on_conflict=producto_id', [{ producto_id: producto.id, organizacion_id: org.id, cantidad: 50, reservado: 0 }], 'dominio', UPSERT_FUSIONAR)
      await rest('existencias_deposito', [{ producto_id: producto.id, deposito_id: deposito.id, organizacion_id: org.id, cantidad: 50, reservado: 0 }], 'dominio')
      await rest('descuento_total_config', { empresa_id: empresa.id, organizacion_id: org.id, activo: true }, 'dominio')
      const fijarTramo = async (pct: number) => {
        await borrar(`descuento_total_tramos?empresa_id=eq.${empresa.id}`, 'dominio')
        await rest('descuento_total_tramos', { organizacion_id: org.id, empresa_id: empresa.id, desde: 100000, descuento_pct: pct }, 'dominio')
      }
      await fijarTramo(5)

      const token = await sesionDe(correo)
      const presupuesto = await rpc<{ id: string }>(token, 'crear_comprobante', { p_tipo: 'presupuesto', p_empresa_id: empresa.id, p_cliente_id: cliente.id, p_canal: 'mostrador', p_fecha: new Date().toISOString().slice(0, 10) })
      const actual = await rpc<{ updated_at: string }>(token, 'obtener_comprobante', { p_id: presupuesto.id })
      await rpc(token, 'guardar_lineas_comprobante', { p_id: presupuesto.id, p_lineas: [{ producto_id: producto.id, cantidad: 2, deposito_id: deposito.id }], p_actualizado_en: actual.updated_at })
      const leerLinea = async (id: string) => {
        const c = await rpc<{ id: string; total_tramo_pct: number | null; lineas: { id: string; precio_unitario: number; total_descuento_pct: number | null }[] }>(token, 'obtener_comprobante', { p_id: id })
        return { pct: c.total_tramo_pct === null ? null : Number(c.total_tramo_pct), precio: Number(c.lineas[0].precio_unitario), marca: c.lineas[0].total_descuento_pct === null ? null : Number(c.lineas[0].total_descuento_pct), lineaId: c.lineas[0].id }
      }
      expect(await leerLinea(presupuesto.id)).toMatchObject({ pct: 5, precio: 57000, marca: 5 })

      // Los tramos pasan al 8 %: la copia recalcula con los vigentes y el original no se mueve.
      await fijarTramo(8)
      const copia = await rpc<{ id: string }>(token, 'copiar_presupuesto', { p_id: presupuesto.id })
      expect(await leerLinea(copia.id)).toMatchObject({ pct: 8, precio: 55200, marca: 8 })
      expect(await leerLinea(presupuesto.id)).toMatchObject({ pct: 5, precio: 57000, marca: 5 })

      await ingresar(page, correo)
      await page.goto(`/ventas/comprobantes/${copia.id}`)
      await expect(page.getByText(/Total de la compra con IVA: \$ 145\.200 \u2192 tramo del 8 %\./)).toBeVisible()
      await expect(page.getByText('Por monto \u22128 %')).toBeVisible()

      // Facturar el original con los tramos en el 10 %: la factura conserva el 5 % y el precio del presupuesto aceptado.
      await rpc(token, 'aceptar_presupuesto', { p_id: presupuesto.id })
      await fijarTramo(10)
      const factura = await rpc<{ id: string }>(token, 'facturar_presupuesto', { p_presupuesto_id: presupuesto.id })
      expect(await leerLinea(factura.id)).toMatchObject({ pct: 5, precio: 57000, marca: 5 })
      await page.goto(`/ventas/comprobantes/${factura.id}`)
      await expect(page.getByText(/Total de la compra con IVA: \$ 145\.200 \u2192 tramo del 5 %\./)).toBeVisible()
      await expect(page.getByText('Por monto \u22125 %')).toBeVisible()

      // Nota de crédito parcial (1 de 2): devuelve al precio cobrado, con la misma marca y sin la frase del total.
      await rpc(token, 'confirmar_comprobante', { p_id: factura.id })
      const { lineaId } = await leerLinea(factura.id)
      const nota = await rpc<{ id: string }>(token, 'emitir_nota_credito', { p_factura_id: factura.id, p_tipo: 'devolucion_productos', p_lineas: [{ linea_id: lineaId, cantidad: 1 }], p_concepto: null })
      expect(await leerLinea(nota.id)).toMatchObject({ pct: null, precio: 57000, marca: 5 })
      await page.goto(`/ventas/comprobantes/${nota.id}`)
      await expect(page.getByText('Por monto \u22125 %')).toBeVisible()
      await expect(page.getByText(/Total de la compra con IVA/)).toHaveCount(0)
    } finally {
      if (banderaPrevia !== undefined) await fijarBandera('descuento_total', banderaPrevia).catch(() => undefined)
      if (idUsuario) await borrarUsuario(idUsuario)
      if (orgId) await limpiarOrganizacion(orgId)
    }
  })
})
