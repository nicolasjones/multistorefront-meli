import { randomUUID } from 'node:crypto'
import { abrirContextoGrabado, cerrarContextoGrabado, expect, test } from './fixture'
import type { sembrarStock } from './semillas'
import { paso, prepararPaginaVisible } from './visible'

// Ninguna pantalla del panel se pasa de ancho a 1280 px ni a 1440 px, con datos en las tablas: ni la página, ni una tabla
// que se desplaza dentro de su tarjeta, ni una tira de pestañas que esconde pestañas a la derecha. No se quita nada para
// lograrlo (se juntan datos en una celda, se baja de renglón o se achican márgenes). MSF-1144, RF-UI-ANCHO-1 a 3.
//
// Dos modos:
// - Por defecto siembra una organización con una persona administradora, productos de nombre largo con movimientos y clientes,
//   y mide las 22 pantallas. Las que necesitan más datos (comprobantes, devoluciones, despacho…) se miden con lo que haya:
//   el contenedor de una tabla vacía no se desborda, así que esas pasan por una tabla con encabezados o por el vacío.
// - `E2E_ANCHO_DEMO=1` (solo lectura: no siembra ni borra nada y no necesita SUPABASE_URL) entra como `admin@demo.msf.test` al dataset de demostración (docs/dataset-demo.md): es la medición
//   con todas las tablas llenas, la que se corre contra el entorno de desarrollo antes de cerrar un cambio de tablas.
const DEMO = process.env.E2E_ANCHO_DEMO === '1'

const PANTALLAS = [
  { ruta: '/', nombre: 'Inicio' },
  { ruta: '/stock', nombre: 'Stock actual' },
  { ruta: '/stock/movimientos', nombre: 'Stock: Movimientos' },
  { ruta: '/stock/ingresos', nombre: 'Ingreso de mercadería' },
  { ruta: '/stock/ordenes-compra', nombre: 'Stock: Órdenes de compra' },
  { ruta: '/stock/depositos', nombre: 'Depósitos' },
  { ruta: '/stock/faltantes', nombre: 'Faltantes de stock' },
  { ruta: '/stock/mas-vendidos', nombre: 'Stock: Más vendidos' },
  { ruta: '/clientes', nombre: 'Clientes' },
  { ruta: '/productos', nombre: 'Productos' },
  { ruta: '/ventas/devoluciones', nombre: 'Devoluciones' },
  { ruta: '/ventas/transportes', nombre: 'Transportes' },
  { ruta: '/service-tecnico/estados', nombre: 'Estados de reparación' },
  { ruta: '/ventas/pagos', nombre: 'Pagos' },
  { ruta: '/ventas/presupuestos', nombre: 'Presupuestos' },
  { ruta: '/mercado-libre/control-publicaciones', nombre: 'Control de publicaciones' },
  { ruta: '/service-tecnico', nombre: 'Reparaciones' },
  { ruta: '/ventas/comprobantes', nombre: 'Comprobantes' },
  { ruta: '/ventas/faltantes', nombre: 'Faltantes de despacho' },
  { ruta: '/roles', nombre: 'Roles y permisos' },
  { ruta: '/ventas/cuentas-cobro', nombre: 'Cuentas de cobro' },
  { ruta: '/ventas/despacho', nombre: 'Despacho' },
]
const ANCHOS = [1280, 1440]

type Medida = { pagina: number; culpables: string[] }

// Mide en el navegador: cuánto sobra de la página y qué contenedores con desplazamiento horizontal (auto/scroll)
// tienen contenido más ancho que ellos (tablas, tiras de pestañas, tarjetas). Un texto recortado con «…» a propósito no cuenta.
function medirDesborde(): Medida {
  const raiz = document.documentElement
  const culpables: string[] = []
  for (const elemento of Array.from(document.querySelectorAll('body *'))) {
    const estilo = getComputedStyle(elemento)
    if (!/auto|scroll/.test(estilo.overflowX)) continue
    if (elemento.clientWidth === 0 || elemento.scrollWidth <= elemento.clientWidth + 1) continue
    // El menú lateral y los diálogos no son pantallas: se miden las del panel.
    if (elemento.closest('nav, [role="dialog"], [role="presentation"], [role="tooltip"]')) continue
    const clases = String(elemento.className).split(' ').filter((c) => c.startsWith('Mui')).slice(0, 2).join('.')
    culpables.push(`${elemento.tagName.toLowerCase()}.${clases} (+${elemento.scrollWidth - elemento.clientWidth} px)`)
  }
  return { pagina: raiz.scrollWidth - raiz.clientWidth, culpables: culpables.slice(0, 5) }
}

test.describe('Panel: ninguna pantalla se pasa de ancho a 1280 y 1440 px', () => {
  test.skip(!DEMO && (!process.env.SUPABASE_URL || !process.env.SUPABASE_SERVICE_ROLE_KEY), 'Requiere el stack local de Supabase (SUPABASE_URL y SUPABASE_SERVICE_ROLE_KEY).')

  test('las pantallas del panel no necesitan desplazamiento horizontal', async ({ browser }, testInfo) => {
    test.setTimeout(420_000)
    const sesion = await abrirContextoGrabado(browser, testInfo)
    const { page } = sesion
    let siembra: Awaited<ReturnType<typeof sembrarStock>> | undefined
    try {
      await prepararPaginaVisible(page)
      if (DEMO) {
        await page.goto('/login')
        await page.getByLabel('Correo').fill('admin@demo.msf.test')
        await page.getByLabel('Contraseña').fill('Demo-Msf-2026!')
        await page.getByRole('button', { name: 'Ingresar' }).click()
        await expect(page).not.toHaveURL(/\/login/)
      } else {
        // Import diferido: `semillas` aborta si SUPABASE_URL apunta a un stack de desarrollo (guarda de los E2E que escriben);
        // el modo demo solo lee, así que no lo necesita.
        const { ingresar, rest, sembrarStock } = await import('./semillas')
        const sufijo = randomUUID().slice(0, 8)
        // Nombres largos y con palabras largas: el peor caso de una celda de producto.
        siembra = await sembrarStock('ancho', ['administrador'], [
          'Módulo pantalla táctil de repuesto compatible con consolas portátiles',
          'Cable adaptador de alimentación universal para cargadores de notebook',
          'Palanca analógica de repuesto para joystick inalámbrico',
        ])
        for (const [i, producto] of siembra.productos.entries()) {
          const r = await siembra.moverStock('administrador', producto.id, 'entrada', 10 + i, undefined)
          if (!r.ok) throw new Error(`movimiento de stock: ${r.status} ${await r.text()}`)
        }
        await rest('clientes', [
          { organizacion_id: siembra.orgId, nombre: `Cliente con nombre y apellido largos ${sufijo}`, tipo: 'minorista', archivado_en: null, correo: `cliente.con.un.correo.bastante.largo.${sufijo}@ejemplo-de-dominio-largo.com.ar` },
          { organizacion_id: siembra.orgId, nombre: `Cliente mayorista ${sufijo}`, tipo: 'mayorista', archivado_en: null },
        ])
        await ingresar(page, siembra.usuarios.administrador.correo)
      }

      for (const ancho of ANCHOS) {
        await page.setViewportSize({ width: ancho, height: 900 })
        for (const { ruta, nombre } of PANTALLAS) {
          await paso(page, `${nombre} a ${ancho} px`, async () => {
            await page.goto(ruta)
            await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
            await page.waitForLoadState('networkidle')
            // Las tablas llegan después del encabezado: se espera la primera (una pantalla sin filas no la tiene y se mide igual).
            await page.locator('table').first().waitFor({ timeout: 5_000 }).catch(() => undefined)
            const medida = await page.evaluate(medirDesborde)
            expect(medida.pagina, `${nombre} (${ruta}) a ${ancho} px: la página se desplaza`).toBeLessThanOrEqual(0)
            expect(medida.culpables, `${nombre} (${ruta}) a ${ancho} px se pasa de ancho`).toEqual([])
          })
        }
      }
    } finally {
      await cerrarContextoGrabado(sesion.contexto, sesion.page, testInfo)
      await siembra?.limpiar()
    }
  })
})
