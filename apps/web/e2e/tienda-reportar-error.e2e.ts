import { randomUUID } from 'node:crypto'
import { expect, test, type Page } from '@playwright/test'
import { altaUsuario, asignarEmpresasComoAdministrador, borrar, borrarUsuario, claveAnonima, crearConsulta, fijarBanderaPlataforma, leer, limpiarOrganizacion, rest, serviceKey, TOPE_FETCH_MS, url } from './soporte/fixtures'

// MSF-1092 (CA-101, CA-103, CA-201): con la bandera `tienda_reportar_error` encendida un visitante reporta un error desde la ficha
// (el reporte lleva el producto) y desde el carrito (sin producto: error general) y los dos llegan a `dominio.consultas` de SU
// empresa con origen `error`; apagada, la acción no se dibuja. Siembra y lee con la API admin desde Node (la service-role key nunca
// llega al navegador). Sin SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY el archivo se omite: ver docs/e2e-app.md.

// Los dos tests de este archivo comparten la bandera global `tienda_reportar_error`: van en serie y ningún otro archivo la toca.
test.describe.configure({ mode: 'serial' })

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

// MSF-1093 (CA-201, CA-202, CA-204, CA-205): el reporte enviado desde la tienda aparece en la bandeja de Consultas del Administrador con origen
// «Error reportado» y «Sin contacto», sin «Responder por …»; quien está asignado a OTRA tienda de la misma organización y el administrador de otra
// organización no lo ven (con una consulta propia visible como control de que su bandeja cargó).
const password = 'Correcta-12345!'

// El reporte entra por la RPC pública con la clave anónima, como lo hace la tienda.
async function reportarError(host: string, descripcion: string) {
  const r = await fetch(`${url}/rest/v1/rpc/reportar_error_por_dominio`, {
    signal: AbortSignal.timeout(TOPE_FETCH_MS),
    method: 'POST',
    headers: { apikey: claveAnonima(), authorization: `Bearer ${claveAnonima()}`, 'content-type': 'application/json', 'content-profile': 'publico' },
    body: JSON.stringify({ host, descripcion, pagina: 'carrito' }),
  })
  if (!r.ok) throw new Error(`reportar_error_por_dominio: ${r.status} ${await r.text()}`)
  const resultado = (await r.json()) as { estado: string }
  if (resultado.estado !== 'ok') throw new Error(`reportar_error_por_dominio devolvió ${resultado.estado}`)
}

async function ingresar(page: Page, correo: string) {
  await page.goto('/login')
  await page.getByLabel('Correo').fill(correo)
  await page.getByLabel('Contraseña').fill(password)
  await page.getByRole('button', { name: 'Ingresar' }).click()
  await expect(page).not.toHaveURL(/\/login/)
}

test.describe('Consultas · reportes de error de la tienda (MSF-1093)', () => {
  test.skip(!url || !serviceKey, 'Requiere el stack local de Supabase (SUPABASE_URL y SUPABASE_SERVICE_ROLE_KEY).')

  test('el reporte llega a la bandeja de su tienda, sin contacto y sin «Responder por», y no se ve en otra tienda ni en otra organización', async ({ browser }) => {
    test.setTimeout(120_000)
    const sufijo = randomUUID().slice(0, 8)
    const host = `reporte-${sufijo}.localhost`
    const hostOtraTienda = `otra-${sufijo}.localhost`
    const hostAjena = `ajena-${sufijo}.localhost`
    const descripcion = `El botón de compra no responde ${sufijo}`
    const visitanteOtraTienda = `Visitante otra tienda ${sufijo}`
    const visitanteAjena = `Visitante ajena ${sufijo}`
    const correos = { admin: `admin-rep-${sufijo}@example.com`, otraTienda: `otra-rep-${sufijo}@example.com`, ajena: `ajena-rep-${sufijo}@example.com` }
    const orgs: string[] = []
    const usuarios: string[] = []
    const previa = await fijarBanderaPlataforma('tienda_reportar_error', true)
    try {
      const [org, otra] = await rest<{ id: string }>('organizaciones', [{ nombre: `E2E reportes ${sufijo}` }, { nombre: `E2E reportes ajena ${sufijo}` }])
      orgs.push(org.id, otra.id)
      const [{ id: empresaId }, { id: empresaOtraTienda }] = await rest<{ id: string }>('empresas', [
        { organizacion_id: org.id, nombre: `Tienda Reportes ${sufijo}` },
        { organizacion_id: org.id, nombre: `Otra Tienda ${sufijo}` },
      ], 'dominio')
      const [{ id: empresaAjena }] = await rest<{ id: string }>('empresas', { organizacion_id: otra.id, nombre: `Ajena ${sufijo}` }, 'dominio')
      await rest('tiendas', [
        { organizacion_id: org.id, empresa_id: empresaId, dominio: host },
        { organizacion_id: org.id, empresa_id: empresaOtraTienda, dominio: hostOtraTienda },
        { organizacion_id: otra.id, empresa_id: empresaAjena, dominio: hostAjena },
      ], 'dominio')

      const asignaciones: Array<[string, string, string]> = [
        [correos.admin, org.id, 'administrador'],
        [correos.otraTienda, org.id, 'consulta'],
        [correos.ajena, otra.id, 'administrador'],
      ]
      for (const [correo, organizacion, rol] of asignaciones) {
        const id = await altaUsuario(correo)
        usuarios.push(id)
        await rest('usuarios_organizacion', { user_id: id, organizacion_id: organizacion, rol_id: rol })
        // Fuera del Administrador, la persona ve solo las empresas que se le asignan: esta queda en la OTRA tienda.
        if (rol !== 'administrador') await asignarEmpresasComoAdministrador(correos.admin, id, [{ empresa_id: empresaOtraTienda, rol_id: rol }])
      }

      await reportarError(host, descripcion)
      // Una consulta propia de cada una de las otras bandejas: prueba que cargaron y que ven lo suyo.
      await crearConsulta(hostOtraTienda, { nombre: visitanteOtraTienda, contacto: 'visitante-otra@example.com' })
      await crearConsulta(hostAjena, { nombre: visitanteAjena, contacto: 'visitante-ajena@example.com' })

      // Administrador (consultas=Editar): la fila rotula el origen y no tiene contacto; el diálogo no ofrece «Responder por».
      const contextoAdmin = await browser.newContext()
      const admin = await contextoAdmin.newPage()
      await ingresar(admin, correos.admin)
      await admin.goto('/consultas')
      const fila = admin.getByRole('row', { name: /Reporte de error/ })
      await expect(fila).toBeVisible()
      await expect(fila.getByText('Error reportado')).toBeVisible()
      await expect(fila.getByText('Sin contacto')).toBeVisible()
      await fila.getByRole('button', { name: 'Abrir la consulta de Reporte de error' }).click()
      const detalle = admin.getByRole('dialog', { name: 'Consulta de Reporte de error' })
      await expect(detalle).toBeVisible()
      await expect(detalle.getByText(descripcion)).toBeVisible()
      await expect(detalle.getByText('Sin contacto')).toBeVisible()
      await expect(detalle.getByRole('button', { name: /Responder por/ })).toHaveCount(0)
      // El resto de las acciones funciona igual: se anota y se guarda.
      await detalle.getByLabel('Nota interna').fill('Se revisa con el equipo de la tienda.')
      await detalle.getByRole('button', { name: 'Guardar' }).click()
      await expect(admin.getByText('Consulta guardada · Reporte de error')).toBeVisible()
      await contextoAdmin.close()

      // Persona asignada solo a OTRA tienda de la misma organización: ve su consulta (la bandeja cargó) y no el reporte.
      const contextoOtraTienda = await browser.newContext()
      const otraTienda = await contextoOtraTienda.newPage()
      await ingresar(otraTienda, correos.otraTienda)
      await otraTienda.goto('/consultas')
      await expect(otraTienda.getByRole('row', { name: new RegExp(visitanteOtraTienda) })).toBeVisible()
      await expect(otraTienda.getByText(descripcion)).toHaveCount(0)
      await expect(otraTienda.getByRole('row', { name: /Reporte de error/ })).toHaveCount(0)
      await contextoOtraTienda.close()

      // Otra organización: ve su consulta (la bandeja cargó) y no el reporte.
      const contextoAjena = await browser.newContext()
      const ajena = await contextoAjena.newPage()
      await ingresar(ajena, correos.ajena)
      await ajena.goto('/consultas')
      await expect(ajena.getByRole('row', { name: new RegExp(visitanteAjena) })).toBeVisible()
      await expect(ajena.getByText(descripcion)).toHaveCount(0)
      await expect(ajena.getByRole('row', { name: /Reporte de error/ })).toHaveCount(0)
      await contextoAjena.close()
    } finally {
      for (const org of orgs) await borrar(`organizaciones?id=eq.${org}`)
      for (const id of usuarios) await borrarUsuario(id)
      await fijarBanderaPlataforma('tienda_reportar_error', previa ?? false)
    }
  })
})
