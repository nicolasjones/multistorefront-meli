// Módulo 09 · Datos de las pantallas nuevas del manual: códigos web e inactivos (Productos y Stock «Por categoría»),
// publicaciones de Mercado Libre (Control de publicaciones) y tipos de dólar con proveedores asignados (Cotización
// «Por proveedor»). Sin esto esas pantallas se ven vacías en el manual. Se siembra por las RPC de la app; el reparto de
// personas y fechas de las publicaciones lo hace `sql/92-publicaciones-control.sql`.
export const nombre = 'Códigos web, inactivos, publicaciones de Mercado Libre y tipos de dólar'

export async function sembrar(ctx) {
  const adm = await ctx.sesion('admin')
  const productos = await adm.leer('productos?select=id,nombre,sku,activo&order=nombre&limit=200', 'dominio')
  if (productos.length < 40) throw new Error('El módulo 09 necesita el catálogo del módulo 02')

  // Código web (campo propio del producto, distinto del SKU) en los primeros 18 productos.
  const conCodigo = productos.slice(0, 18)
  for (const [i, p] of conCodigo.entries()) {
    await adm.rpc('guardar_codigo_web', { p_producto_id: p.id, p_codigo_web: `WEB-${String(1001 + i * 7)}` })
  }
  ctx.log(`código web en ${conCodigo.length} productos`)

  // Tres productos inactivos (aparecen en «Inactivos · 3» de la vista Por categoría).
  const inactivos = productos.filter((_, i) => i % 13 === 5).slice(0, 3)
  for (const p of inactivos) await adm.rpc('cambiar_estado_producto', { p_id: p.id, p_activo: false })
  ctx.log(`${inactivos.length} productos inactivos`)

  // Una devolución de importe abierta (sin nota de crédito todavía): la guía de Devoluciones (RMA) muestra «Emitir nota de crédito».
  const op = await ctx.sesion('operador')
  const facturas = (await adm.rpc('listar_comprobantes', { p_pagina: 1, p_tamano: 200, p_estado: 'confirmada' })).filter((c) => c.tipo === 'factura')
  let rmaImporte = null
  for (const f of facturas) {
    try {
      const ob = await op.rpc('obtener_comprobante', { p_id: f.id })
      const linea = ob.lineas?.[0]
      if (!linea) continue
      rmaImporte = await op.rpc('registrar_rma', {
        p_comprobante_id: f.id, p_lineas: [{ linea_id: linea.id, cantidad: 1 }], p_forma_rma: 'devolucion_importe',
        p_motivo: 'Producto no compatible: reintegro del importe', p_observaciones: 'Pendiente de nota de crédito',
      })
      break
    } catch { /* la factura ya tiene una devolución de esa línea: se prueba la siguiente */ }
  }
  if (!rmaImporte) throw new Error('El módulo 09 no encontró una factura para la devolución de importe abierta')
  ctx.log(`devolución de importe abierta ${rmaImporte.numero}`)

  // Publicaciones de Mercado Libre: dos empresas, dos cuentas por empresa, estados y acciones mezclados.
  const empresas = await adm.leer('empresas?select=id,nombre&order=nombre', 'dominio')
  const cuentas = { 'San Javucho': ['SJ Oficial', 'SJ Outlet'], 'Mundo JC': ['Mundo JC ML', 'MJC Mayorista'] }
  const estados = ['Revisar', 'Analizar', 'Publicar', 'Sumar']
  const candidatos = productos.filter((p) => p.activo !== false && !inactivos.some((x) => x.id === p.id)).slice(20, 60)
  let n = 0
  const editables = []
  for (const emp of empresas) {
    const lista = cuentas[emp.nombre] ?? [`${emp.nombre} ML`]
    for (let i = 0; i < 12; i++) {
      const p = candidatos[(n * 3) % candidatos.length]
      const r = await adm.rpc('guardar_publicacion_control', {
        p_empresa: emp.id, p_producto: p.id, p_cuenta_nombre: lista[i % lista.length],
        p_accion: i % 3 === 0 ? 'Vinculada' : 'Subida', p_cantidad: 1 + ((n * 5) % 24),
        p_suma_stock: i % 4 === 0, p_estado: estados[n % 4],
        p_referencia: `MLA${1400000000 + n * 7919}`,
      })
      if (i % 3 === 1) editables.push({ emp, r })
      n++
    }
  }
  // Ediciones y cambios de estado para que el Historial tenga movimientos de cada tipo.
  for (const { emp, r } of editables) {
    await adm.rpc('guardar_publicacion_control', { p_empresa: emp.id, p_id: r.id, p_actualizado: r.updated_at, p_estado: 'Publicar' })
  }
  ctx.log(`${n} publicaciones de Mercado Libre y ${editables.length} cambios de estado`)

  // Tipos de dólar propios con proveedores asignados.
  const mayorista = await adm.rpc('guardar_tipo_dolar', { p_id: null, p_nombre: 'Dólar mayorista', p_valor: 1540 })
  const importacion = await adm.rpc('guardar_tipo_dolar', { p_id: null, p_nombre: 'Dólar importación', p_valor: 1610 })
  const provs = await adm.leer('proveedores?select=id,razon_social&order=razon_social', 'dominio')
  const por = (txt) => provs.find((p) => p.razon_social.includes(txt))
  const asignar = (p, modo, extra = {}) => adm.rpc('asignar_dolar_proveedor', { p_proveedor: p.id, p_moneda: 'USD', p_modo: modo, p_confirmar: true, ...extra })
  await asignar(por('Distribuidora Gamer Norte'), 'tipo', { p_tipo_dolar: mayorista })
  await asignar(por('Importadora Nippon Games'), 'tipo', { p_tipo_dolar: mayorista })
  await asignar(por('Asia Direct Trading'), 'tipo', { p_tipo_dolar: importacion })
  await asignar(por('Beauty Import'), 'propio', { p_valor_propio: 1585 })
  const pesos = por('Mayorista Celulares')
  await adm.rpc('asignar_dolar_proveedor', { p_proveedor: pesos.id, p_moneda: 'ARS', p_modo: 'general', p_confirmar: true })
  // Una carga con historial por tipo (el valor sube un 2 %: no pide confirmación).
  await adm.rpc('guardar_cotizaciones_tipos', { p_cambios: [{ tipo_dolar_id: mayorista, valor: 1565, valor_esperado: 1540 }], p_confirmar: false })
  ctx.log('tipos de dólar «Dólar mayorista» y «Dólar importación», 4 proveedores con dólar elegido y uno con costo en pesos')
}
