import { randomUUID } from 'node:crypto'
import { expect, test, type Page } from '@playwright/test'
import { altaUsuario, asignarEmpresasComoAdministrador, borrar, borrarUsuario, claveAnonima, fijarBanderaPlataforma, rest, serviceKey, url } from './soporte/fixtures'

// MSF-1093 (CA-201, CA-202, CA-204, CA-205): un reporte de error enviado desde la tienda aparece en la bandeja de Consultas del
// Administrador con origen «Error reportado» y «Sin contacto», sin «Responder por …»; la persona asignada solo a OTRA tienda de
// la misma organización y el administrador de otra organización no lo ven. Siembra con la API admin desde Node (la service-role key
// nunca llega al navegador). Sin SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY el archivo se omite: ver docs/e2e-app.md y docs/consultas.md.

const password = 'Correcta-12345!'

// El reporte entra por la RPC pública con la clave anónima, como lo hace la tienda.
async function reportarError(host: string, descripcion: string) {
  const r = await fetch(`${url}/rest/v1/rpc/reportar_error_por_dominio`, {
    signal: AbortSignal.timeout(15_000),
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
    const descripcion = `El botón de compra no responde ${sufijo}`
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
      await rest('tiendas', { organizacion_id: org.id, empresa_id: empresaId, dominio: host }, 'dominio')
      await rest('empresas', { organizacion_id: otra.id, nombre: `Ajena ${sufijo}` }, 'dominio')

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

      // Persona asignada solo a OTRA tienda de la misma organización: no ve el reporte.
      const contextoOtraTienda = await browser.newContext()
      const otraTienda = await contextoOtraTienda.newPage()
      await ingresar(otraTienda, correos.otraTienda)
      await otraTienda.goto('/consultas')
      await expect(otraTienda.getByText(descripcion)).toHaveCount(0)
      await expect(otraTienda.getByRole('row', { name: /Reporte de error/ })).toHaveCount(0)
      await contextoOtraTienda.close()

      // Otra organización: ni la bandeja lo muestra.
      const contextoAjena = await browser.newContext()
      const ajena = await contextoAjena.newPage()
      await ingresar(ajena, correos.ajena)
      await ajena.goto('/consultas')
      await expect(ajena.getByRole('row', { name: /Reporte de error/ })).toHaveCount(0)
      await contextoAjena.close()
    } finally {
      for (const org of orgs) await borrar(`organizaciones?id=eq.${org}`)
      for (const id of usuarios) await borrarUsuario(id)
      await fijarBanderaPlataforma('tienda_reportar_error', previa ?? false)
    }
  })
})
