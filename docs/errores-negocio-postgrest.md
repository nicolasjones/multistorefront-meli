---
owner: tecnico
sources:
  - apps/web/src/lib/mensajeErrorBase.ts
  - apps/web/src/lib/ventasPresupuestos.ts
  - apps/web/src/lib/facturasElegibles.ts
  - apps/web/src/components/ventas/DialogoNuevaDevolucion.tsx
  - apps/web/src/lib/reparaciones.ts
  - apps/web/src/lib/reparacionAvisos.ts
  - apps/web/src/lib/enlaceConsulta.ts
  - apps/web/src/lib/reparacionItems.ts
  - apps/web/src/lib/reparacionAdjuntos.ts
  - supabase/migrations/20270507180000_anular_comprobante_rechaza_entregada_y_con_cobros.sql
  - supabase/migrations/20270507180500_obtener_reparacion_responde_404.sql
  - supabase/migrations/20270507310000_aceptar_presupuesto_responde_4xx.sql
  - supabase/migrations/20270507340000_comprobantes_responden_4xx.sql
  - supabase/migrations/20270507350000_despacho_y_cobros_responden_4xx.sql
  - supabase/migrations/20270507360000_catalogos_envio_y_contrarreembolsos_responden_4xx.sql
  - supabase/migrations/20270507410000_productos_proveedores_categorias_y_promociones_responden_4xx.sql
  - supabase/migrations/20270507420000_alicuotas_escalas_precios_y_proveedores_responden_4xx.sql
  - supabase/migrations/20270507430000_service_catalogos_historial_y_consultas_responden_4xx.sql
  - supabase/migrations/20270507440000_comprobantes_despacho_y_cobros_estado_responden_409.sql
  - supabase/migrations/20270507450000_gastos_rma_contactos_consultas_y_notas_responden_4xx.sql
  - supabase/migrations/20270510000000_estados_consulta_conectados_a_consultas.sql
  - supabase/migrations/20270507470000_listas_precios_variantes_y_precios_masivos_responden_4xx.sql
  - supabase/migrations/20270507480000_tienda_api_documentos_presupuestos_correo_y_fusion_responden_404.sql
  - supabase/migrations/20270507490000_catalogo_presupuestos_conexiones_reportes_responden_404.sql
  - supabase/migrations/20270507500000_migracion_organizaciones_y_otras_responden_4xx.sql
  - supabase/migrations/20270518000000_service_avisos_enlaces_newsletter_y_entregas_responden_4xx.sql
  - supabase/migrations/20270602000000_variantes_stock_saldo_y_exportar_clientes_responden_4xx.sql
  - supabase/migrations/20270604000000_cierre_serie_errcodes_responden_4xx.sql
  - supabase/verificacion/postgrest_errcodes.sh
  - scripts/postgrest-errcodes.test.mjs
  - supabase/functions/invitar-miembro/handler.ts
  - supabase/functions/invitar-cliente/handler.ts
  - supabase/functions/verificar-dominio-tienda/handler.ts
  - apps/web/src/lib/ventasConfirmacion.ts
  - apps/web/src/lib/ventas/pagos.ts
  - apps/web/src/pages/acceso/definir-contrasena.tsx
  - apps/web/src/lib/exportarClientes.ts
  - supabase/migrations/20270512000000_proveedores_condiciones_compra.sql
  - supabase/migrations/20270512000100_productos_proveedores.sql
  - supabase/migrations/20270512000200_listas_precios_asignacion_masiva.sql
  - supabase/migrations/20270512000300_listas_precios_por_tipo_cliente.sql
  - supabase/migrations/20270512000500_ventas_por_lista_precios.sql
  - supabase/migrations/20270530000000_margen_por_lista_precios.sql
  - apps/web/src/lib/condicionesCompra.ts
  - apps/web/src/lib/productosProveedores.ts
  - apps/web/src/lib/ventasPorLista.ts
  - apps/web/src/lib/ventasDespacho.ts
  - apps/web/src/lib/ventasEnvio.ts
  - apps/web/src/lib/ventasFaltantes.ts
  - apps/web/src/lib/ventas/cobros.ts
  - apps/web/src/lib/estadosComprobante.ts
  - apps/web/src/lib/anularComprobante.ts
  - apps/web/src/lib/ventas.ts
  - apps/web/src/lib/gastos.ts
  - apps/web/src/lib/rma.ts
  - apps/web/src/lib/notaCredito.ts
  - apps/web/src/lib/consultas.ts
  - apps/web/src/lib/contactos.ts
  - apps/web/src/lib/ventas/enviosMotoRendicion.ts
  - apps/web/src/lib/listasPrecios.ts
  - apps/web/src/lib/productos-variantes.ts
  - apps/web/src/lib/preciosMasivos.ts
  - apps/web/src/lib/ventasImpresion.ts
  - apps/web/src/lib/ventasPresupuestoCorreo.ts
  - apps/web/src/lib/clientes.ts
  - apps/web/src/lib/migracion.ts
  - apps/web/src/lib/cuentasCliente.ts
  - apps/web/src/lib/rentabilidad.ts
  - apps/web/src/lib/exportarProveedores.ts
  - apps/web/src/lib/opiniones.ts
---

# Errores de negocio de las RPC y su respuesta HTTP

Lote de la auditoría MSF-647: errores de negocio que PostgREST contesta como 5xx o 4xx inconsistente
(MSF-599, MSF-654, MSF-655, MSF-638; el servidor sigue por olas), la anulación con cobros parciales (MSF-600) y «Nueva devolución»
(MSF-721).

## Qué pasa hoy

Las RPC de `public` avisan «no» al usuario con `raise exception ... using errcode = '<código>'`. PostgREST
traduce el SQLSTATE a HTTP por **clase**. La columna HTTP sale de la documentación de PostgREST y **no está verificada
contra la versión instalada** (en especial la fila `40001`):

| SQLSTATE | Uso en las RPC | HTTP de PostgREST |
|---|---|---|
| `P0002` | «no existe» / fuera de tu alcance | 500 (clase `P0`; solo `P0001` es 400) |
| `55000` | estado que no admite la acción (presupuesto vencido, comprobante cerrado…) | 500 (clase `55`) |
| `55006` | ya hay un respaldo en curso | 500 (clase `55`) |
| `54000` | tope de filas del lote o de la exportación | 413 (clase `54`) |
| `40001` | conflicto de edición (bloqueo optimista) | 500 (clase `40`) |

**El cliente ya lee `error.code`**, no el estado HTTP (`supabase-js` entrega `error.code`). Por eso la persona
ve un mensaje accionable; lo que se degrada es el monitoreo del servidor (alertas, reintentos, ruido). Casi
todas las pantallas ya traducen estos códigos en su módulo de `apps/web/src/lib` (`mensajeDeErrorComprobante`,
`mensajeDeErrorReparacion`, `mensajeDeAnulacion`, `mensajeDeErrorDespacho`, `mensajeDeRma`…).

## Criterio adoptado

1. **Normalizar en el cliente, no reescribir funciones.** Cambiar el SQLSTATE de decenas de RPC rompe a los
   clientes que ya ramifican por código (p. ej. `55000` y `40001` en Ventas y Service) y a sus pgTAP, y no hay en el
   repo el patrón `PT404`/`PT409` de PostgREST (`raise ... using errcode = 'PT409'`) que permita un 4xx sin
   cambiar de semántica. Sin ese patrón probado contra la versión instalada, no se introduce uno nuevo.
2. **Catálogo central en `lib/mensajeErrorBase.ts`**: `mensajeDeErrorBase` ahora traduce también `55000`, `55006`
   y `54000` con un texto accionable (los textos propios de cada pantalla tienen prioridad). El estado HTTP y el
   monitoreo del servidor no cambian: ver «Pendiente».
3. **Brecha concreta cerrada**: `aceptar_presupuesto` responde `55000` con «El presupuesto está vencido…» y la
   pantalla mostraba el genérico «Este comprobante ya está cerrado». `mensajeDeAceptarPresupuesto` muestra el
   texto fijo del catálogo que coincide con el de la RPC (nunca el `message` del servidor).
4. **Facturar presupuesto** (lote 39): `facturar_presupuesto` responde `55000` («Aceptá el presupuesto antes de facturarlo»,
   vencido, otro estado), `22023` (sin líneas, cliente no disponible, producto inactivo con su nombre) y `42501`.
   `mensajeDeFacturarPresupuesto` (`lib/ventasPresupuestos.ts`) muestra el texto fijo del catálogo que coincide con el de la RPC y,
   para cualquier otro mensaje, cae al catálogo general (nunca muestra el `message` desconocido del servidor).
5. **MSF-638** (`obtener_reparacion`): una reparación de una tienda inaccesible se trata como inexistente a
   propósito (no revela que existe) y la ficha, la orden y el remito ya muestran «Esa reparación ya no existe»
   (`mensajeDeErrorReparacion`, código `P0002`). El estado HTTP se corrigió solo para esta función (ver «MSF-638: `obtener_reparacion` fuera del alcance»); el resto sigue pendiente.

## Pendiente (y por qué)

> **Actualización (decimoctava ola):** la serie está cerrada; lo que sigue es el estado de origen y su historia. Ver «Estado final de la serie».

- **Estado HTTP 4xx en el servidor** para `P0002`/`55000`/`55006`/`40001` en las funciones de `public`. Propuesta:
  1) verificar con un JWT real contra el PostgREST instalado que `raise ... using errcode = 'PT404'` / `'PT409'` se
  traducen a 404/409 (`message`/`detail`/`hint` se conservan); 2) crear un helper `private.error_negocio(tipo,
  mensaje, hint)` y migrar por olas, empezando por las críticas (`obtener_reparacion`, `aceptar_presupuesto`,
  `anular_comprobante`, `confirmar_comprobante`, `cambiar_estado_despacho`, `actualizar_producto`), cada ola con su
  pgTAP; 3) actualizar a la vez los mapeos del cliente para aceptar el código viejo y el nuevo.
- Alcance por código, **contado por migraciones, sin verificar contra `pg_proc`** (última definición de cada función
  de `public`): `P0002` 163 funciones (más 22 en `private` y 2 en `publico`), `55000` 39, `40001` 38, `54000` 13,
  `55006` 3. Consulta para verificarlo en una base:
  `select proname from pg_proc where pronamespace = 'public'::regnamespace and prosrc ~* 'errcode\s*=\s*''55000''';`
- `publico.registrar_interes_whatsapp` y `publico.crear_consulta_publica` lanzan `P0002` ante un host desconocido y
  los llama `anon`: se resuelven con la misma convención, cuidando de no revelar qué hosts existen.

## MSF-600: anular una factura con cobros parciales

**Resuelto en el lote 32.** Con la decisión de negocio tomada (MSF-667: contra-asiento auditado), `anular_comprobante` rechaza
una factura con cobros registrados (error de negocio, «revertí el cobro o corregila con una nota de crédito») y la persona sale con
`revertir_cobro` (solo administrador activo o superadmin con organización activa: `private.puede_escribir()`). También rechaza la factura ya entregada (MSF-661). Detalle en
`docs/cobros-por-comprobante.md`.

## MSF-638: `obtener_reparacion` fuera del alcance

**Primera ola de la convención `PT404`** (lote 32): `obtener_reparacion` responde `PT404` (HTTP 404) con el mismo mensaje cuando la
reparación no existe, es de otra organización o de una tienda inaccesible (sin oráculo de existencia), y `42501` (403) sin la
sección `service_tecnico`. El cliente acepta `P0002` y `PT404`. Sigue pendiente la verificación con un JWT real contra el
PostgREST instalado y el resto de las olas (propuesta de arriba).

## Segunda ola: `aceptar_presupuesto` (MSF-599)

`aceptar_presupuesto` responde `PT409` (HTTP 409) cuando el presupuesto está vencido o ya no se puede aceptar y `PT404`
(HTTP 404) cuando no existe o es de otra organización (mismo código y mensaje: sin oráculo). Se eligió esta función porque
es el caso del hallazgo y tiene una sola definición vigente, así que el cambio es un `create or replace` aditivo sin tocar
grants. Regla: el cliente tiene que aceptar el código viejo **y** el nuevo (`mensajeDeErrorBase`, `mensajeDeErrorComprobante`
y `mensajeDeAceptarPresupuesto` los tratan igual), porque la migración y el despliegue de la web no son simultáneos. Las demás
funciones se migraron en olas posteriores (ver la tabla de abajo); los respaldos (`55006`) los consume Kestra por
código y no una pantalla, así que no se tocan. Cada ola nueva repite el patrón: migración con la definición vigente, pgTAP que
afirma código y mensaje, y el mapeo del cliente en el mismo cambio.

## Tercera ola: comprobantes de venta (MSF-654 y MSF-655, parciales)

La familia elegida es la de comprobantes de venta, porque es donde la persona ve el error y donde ya había un único camino de
mensajes en el cliente: `guardar_comprobante`, `guardar_lineas_comprobante`, `confirmar_comprobante`, `anular_comprobante`,
`cambiar_estado_comprobante`, `obtener_comprobante`, `historial_comprobante`, `transiciones_permitidas_comprobante`,
`saldo_comprobante` y `cobros_de_comprobante`. Cada una se redefine con `create or replace` a partir de su definición vigente y
cambia solo el código; mensajes, grants y `security definer` quedan igual.

Convención ampliada:

- **«No existe»** usa `PT404` (HTTP 404), como `obtener_reparacion` y `aceptar_presupuesto`.
- **Conflicto de edición** (bloqueo optimista por `updated_at`) usa `PT412` (HTTP 412). Se eligió un código propio y no `PT409` porque
  el cliente trata `PT409` como «el estado no admite la acción» (con otro texto: «recargá para ver cómo está») y mezclar los dos
  mostraría un mensaje equivocado ante un conflicto de edición.
- **El cliente acepta el código viejo y el nuevo** (`esCodigoDeConflicto` y el mapeo de cada módulo), porque migración y despliegue
  de la web no son simultáneos. Cuando todas las pantallas lean solo el código nuevo se puede retirar el viejo.

## Cuarta ola: despacho, envíos y cobros (MSF-654 y MSF-655, parciales)

Misma regla (`P0002` a `PT404`, `40001` a `PT412`, mensaje intacto) para `cambiar_estado_despacho`, `registrar_faltantes_despacho`,
`guardar_envio_comprobante`, `obtener_despacho_comprobante`, `obtener_envio_comprobante`, `listar_responsables_despacho`,
`registrar_cobro`, `revertir_cobro`, `actualizar_forma_pago`, `actualizar_cuenta_cobro`, `cambiar_estado_forma_pago` y
`cambiar_estado_cuenta_cobro`. Ninguna es llamable por `anon` ni la consume Kestra, un worker o una Edge Function; el cliente
acepta los dos códigos. Antes de copiar un cuerpo hay que comprobar que ningún barrido posterior lo reescribió en la base
(`20270418000401` cambió `public.clientes` por `dominio.clientes`): ya falló una vez en CI por eso.

## Quinta ola: formas de envío, transportes, contrarreembolsos y envíos en moto (MSF-654 y MSF-655, parciales)

Misma regla para `actualizar_forma_envio`, `cambiar_estado_forma_envio`, `actualizar_transporte`, `cambiar_estado_transporte`,
`marcar_contrarreembolso_cobrado` y `actualizar_envio_moto` (esta última solo tenía el conflicto de edición). Ninguna es llamable por
`anon` ni la consume Kestra, un worker o una Edge Function. `conciliar_pago` y `revertir_conciliacion_pago` quedan afuera: son
envoltorios que delegan en funciones de `private`, donde se lanzan los errores. `cambiar_estado_forma_envio` y `cambiar_estado_transporte` solo emiten `PT404`: no
usan bloqueo optimista.

## Sexta ola: productos, categorías, proveedores y promociones de precio (MSF-654 y MSF-655, parciales)

Misma regla (`P0002` a `PT404`, `40001` a `PT412`, mensaje intacto) para `actualizar_producto`, `cambiar_estado_producto`,
`definir_empresas_producto`, `asignar_categoria_producto`, `guardar_relacionados`, `guardar_categoria`, `eliminar_categoria`,
`reordenar_categorias`, `actualizar_proveedor`, `cambiar_estado_proveedor`, `guardar_promocion_precio` y `anular_promocion_precio`.
Ninguna es llamable por `anon` ni la consume Kestra, un worker o una Edge Function (el script de datos de demostración llama a tres,
sin leer el código de error). Quedan afuera `guardar_variantes_producto` (su rechazo por stock usa `40001` con `detail = 'stock'`,
un contrato propio) y las operaciones masivas (`mover_productos_categoria`, `cambiar_estado_productos`,
`definir_empresas_productos`), que validan los ids con un auxiliar de `private` y siguen con `P0002`. Los códigos que emite cada
función están en la tabla de abajo; el cliente acepta los dos (`esCodigoDeConflicto` y el mapeo de cada módulo).

## Séptima ola: alícuotas, escalas y precios propios, y empresas y contactos de proveedores (MSF-654 y MSF-655, parciales)

Misma regla (`P0002` a `PT404`, `40001` a `PT412`, mensaje intacto) para `guardar_regla_precio_empresa`, `previsualizar_precios_empresa`,
`guardar_precios_escala`, `asignar_alicuota_producto`, `guardar_alicuota_categoria`, `fijar_precio_propio`, `quitar_precio_propio`,
`guardar_empresas_de_proveedor`, `agregar_contacto_proveedor` y `marcar_contacto_principal`. Ninguna es llamable por `anon` ni la consume
Kestra, un worker o una Edge Function (el script de datos de demostración llama a cuatro, sin leer el código de error) y los auxiliares de
`private` que usan no lanzan `P0002` ni `40001`. Solo `guardar_regla_precio_empresa` tiene bloqueo optimista; las demás solo emiten `PT404`.
El cliente acepta los dos códigos (`esCodigoDeConflicto` y el mapeo de cada módulo).

## Octava ola: Service técnico, catálogos, historial y consultas (MSF-654 y MSF-655, parciales)

Misma regla (`P0002` a `PT404`, `40001` a `PT412`, mensaje intacto) para `actualizar_modelo_equipo`, `cambiar_estado_modelo_equipo`,
`actualizar_estado_reparacion`, `cambiar_estado_estado_reparacion`, `mover_estado_reparacion`, `historial_reparacion`,
`listar_adjuntos_reparacion`, `comprobante_de_reparacion` y `obtener_vinculos_garantia`. Ninguna es llamable por `anon` ni la consume
Kestra, un worker o una Edge Function (el script de datos de demostración llama a cuatro, sin leer el código de error). Solo
`actualizar_modelo_equipo` y `actualizar_estado_reparacion` tienen bloqueo optimista; las demás solo emiten `PT404`. Quedan afuera
`agregar_item_reparacion`, `quitar_item_reparacion`, `registrar_adjunto_reparacion` y `quitar_adjunto_reparacion` (validan con auxiliares de
`private` que siguen con `P0002` y `55000`), `actualizar_reparacion`, `cambiar_estado_reparacion`, `registrar_entrega_reparacion`,
`anular_reparacion`, `generar_comprobante_reparacion` y `reingresar_por_garantia` (emiten también `55000`) y las del flujo de avisos al
cliente (`avisar_cliente_reparacion`, `avisos_de_reparacion`, `obtener_enlace_consulta`). El cliente acepta los dos códigos
(`esCodigoDeConflicto` y el mapeo de cada módulo de Service).

Funciones migradas por ola (las olas 1 a 8 usan `PT404` para «no existe» y `PT412` para conflicto de edición; las que no tienen
bloqueo optimista solo emiten `PT404`; la ola 9 solo convierte `55000` a `PT409`; las olas 10 y 11 combinan las tres conversiones según la función; la ola 12 convierte `P0002` y `40001`, las olas 13 y 14 solo `P0002`, la ola 15 `P0002` y `40001`, la decimosexta (fila 17) `P0002` y `55000` y la decimoséptima (fila 18) `40001` y `P0002`; la fila 16 no es una ola sino un cambio de `actualizar_consulta`):

| Ola | Migración | Funciones |
|---|---|---|
| 1 | `20270507180500` | `obtener_reparacion` |
| 2 | `20270507310000` | `aceptar_presupuesto` (con `PT409` para el estado que no admite aceptar) |
| 3 | `20270507340000` | `guardar_comprobante`, `guardar_lineas_comprobante`, `confirmar_comprobante` (solo `PT404`), `anular_comprobante`, `cambiar_estado_comprobante`, `obtener_comprobante`, `historial_comprobante`, `transiciones_permitidas_comprobante`, `saldo_comprobante`, `cobros_de_comprobante` |
| 4 | `20270507350000` | `cambiar_estado_despacho`, `registrar_faltantes_despacho`, `guardar_envio_comprobante`, `obtener_despacho_comprobante`, `obtener_envio_comprobante`, `listar_responsables_despacho`, `registrar_cobro`, `revertir_cobro`, `actualizar_forma_pago`, `actualizar_cuenta_cobro`, `cambiar_estado_forma_pago`, `cambiar_estado_cuenta_cobro` |
| 5 | `20270507360000` | `actualizar_forma_envio`, `cambiar_estado_forma_envio`, `actualizar_transporte`, `cambiar_estado_transporte`, `marcar_contrarreembolso_cobrado`, `actualizar_envio_moto` (solo conflicto) |
| 6 | `20270507410000` | `actualizar_producto`, `cambiar_estado_producto` (solo `PT404`), `definir_empresas_producto` (solo `PT404`), `asignar_categoria_producto` (solo `PT404`), `guardar_relacionados` (solo `PT404`), `guardar_categoria` (solo `PT404`), `eliminar_categoria` (solo `PT404`), `reordenar_categorias` (solo `PT404`), `actualizar_proveedor`, `cambiar_estado_proveedor` (solo `PT404`), `guardar_promocion_precio`, `anular_promocion_precio` |
| 7 | `20270507420000` | `guardar_regla_precio_empresa` (`PT404` y `PT412`), `previsualizar_precios_empresa` (solo `PT404`), `guardar_precios_escala` (solo `PT404`), `asignar_alicuota_producto` (solo `PT404`), `guardar_alicuota_categoria` (solo `PT404`), `fijar_precio_propio` (solo `PT404`), `quitar_precio_propio` (solo `PT404`), `guardar_empresas_de_proveedor` (solo `PT404`), `agregar_contacto_proveedor` (solo `PT404`), `marcar_contacto_principal` (solo `PT404`) |
| 8 | `20270507430000` | `actualizar_modelo_equipo` (`PT404` y `PT412`), `cambiar_estado_modelo_equipo` (solo `PT404`), `actualizar_estado_reparacion` (`PT404` y `PT412`), `cambiar_estado_estado_reparacion` (solo `PT404`), `mover_estado_reparacion` (solo `PT404`), `historial_reparacion` (solo `PT404`), `listar_adjuntos_reparacion` (solo `PT404`), `comprobante_de_reparacion` (solo `PT404`), `obtener_vinculos_garantia` (solo `PT404`) |
| 9 | `20270507440000` | `PT409` (antes `55000`): `confirmar_comprobante`, `anular_comprobante`, `cambiar_estado_comprobante`, `guardar_comprobante`, `guardar_lineas_comprobante`, `cambiar_estado_despacho`, `registrar_faltantes_despacho`, `guardar_envio_comprobante`, `registrar_cobro`, `revertir_cobro`, `marcar_contrarreembolso_cobrado`, `actualizar_envio_moto` (29 rechazos: 1 + 5 + 2 + 1 + 1 + 3 + 3 + 3 + 2 + 5 + 1 + 2, en el orden de la lista) |
| 10 | `20270507450000` | `guardar_gasto` (`PT404` y `PT412`), `anular_gasto` (`PT404` y `PT412`), `cambiar_estado_rma` (`PT404` y `PT412`), `registrar_rma` (`PT404` y `PT409`), `reingresar_stock_rma` (`PT404` y `PT409`), `vincular_nota_credito_rma` (`PT404` y `PT409`), `rendir_envios_moto` (solo `PT409`), `emitir_nota_credito` (solo `PT409`), `facturar_presupuesto` (solo `PT409`), `actualizar_contacto` (solo `PT412`), `anonimizar_contacto` (solo `PT412`), `actualizar_consulta` (solo `PT412`), `guardar_correo_avisos_consultas` (solo `PT412`), `cambiar_estado_estado_consulta` (solo `PT404`), `renombrar_estado_consulta` (solo `PT404`) |
| 11 | `20270507460000` | `emitir_nota_credito` (solo `PT404`), `facturar_presupuesto` (solo `PT404`), `confirmar_cotizacion` (solo `PT404`), `detalle_anulacion_nota_credito` (solo `PT404`), `borrar_datos_suscriptor_newsletter` (solo `PT404`), `dar_de_baja_suscriptor_newsletter` (solo `PT404`), `detalle_newsletter` (solo `PT404`), `cancelar_envio_newsletter` (`PT404` y `PT409`), `descartar_newsletter` (`PT404` y `PT409`), `enviar_newsletter` (`PT404`, `PT409` y `PT412`), `guardar_newsletter` (`PT404`, `PT409` y `PT412`), `actualizar_reparacion` (`PT404`, `PT409` y `PT412`), `anular_reparacion` (`PT404` y `PT409`), `cambiar_estado_reparacion` (`PT404` y `PT409`), `registrar_entrega_reparacion` (`PT404` y `PT409`), `generar_comprobante_reparacion` (`PT404` y `PT409`), `reingresar_por_garantia` (`PT404` y `PT409`) |
| 12 | `20270507470000` | `archivar_lista_precios` (`PT404` y `PT412`), `restaurar_lista_precios` (`PT404` y `PT412`), `guardar_lista_precios` (`PT404` y `PT412`), `asignar_lista_precios_cliente` (solo `PT404`), `guardar_variantes_producto` (`PT404` y `PT412`, el `40001` de stock con `detail` no cambia), `mover_productos_categoria` (solo `PT404`, la categoría), `previsualizar_cotizacion` (solo `PT404`), `aplicar_actualizacion_precios` (solo `PT412`) |
| 13 | `20270507480000` | `guardar_borrador_tienda`, `obtener_borrador_tienda`, `descartar_borrador_tienda`, `publicar_tienda`, `listar_versiones_tienda`, `restaurar_version_tienda` (la empresa y la versión), `vista_previa_tienda`, `rutas_tienda_sin_referencia`, `revocar_clave_api`, `rotar_clave_api`, `actualizar_suscripcion_api`, `eliminar_suscripcion_api`, `rotar_secreto_suscripcion_api`, `listar_documentos_comprobante`, `obtener_documento_comprobante`, `ultimas_impresiones_comprobante`, `solicitar_documento_comprobante`, `enviar_presupuesto_correo`, `listar_envios_correo_presupuesto`, `obtener_importacion_productos`, `vista_previa_fusion_clientes` (todas solo `PT404`) |
| 14 | `20270507490000` | `listar_catalogo_tienda`, `copiar_presupuesto`, `fusionar_clientes`, `registrar_impresion`, `guardar_costo_adicional`, `dar_baja_costo_adicional`, `archivo_exportacion_comprobantes`, `crear_conexion`, `actualizar_credencial_conexion`, `iniciar_conexion_oauth`, `confirmar_conexion_oauth` (la de dos argumentos), `actualizar_integracion_oauth`, `establecer_roles_default_reporte`, `asignar_reporte`, `habilitar_feature` (todas solo `PT404`) |
| 15 | `20270507500000` | `cerrar_carga_migracion`, `aplicar_lote_archivo_ingresos`, `aplicar_lote_clientes`, `aplicar_lote_proveedores`, `aplicar_lote_vinculos_proveedor_producto`, `informe_conciliacion_migracion`, `vincular_identificador_externo`, `aprovisionar_servidor_organizacion`, `entrar_a_organizacion` (la de dos argumentos), `cambiar_estado_cuenta_cliente`, `depositos_para_repuesto`, `guardar_empresas_de_cliente`, `asignar_empresas_usuario`, `detalle_campana_correo` (todas solo `PT404`), `guardar_umbral_margen_bajo`, `exportar_proveedores`, `moderar_opinion` (solo `PT412`; el `55000` de bandera apagada no cambia) |
| 16 | `20270510000000` | `actualizar_consulta`: `PT404` si el estado elegido no existe en la organización y `PT412` con `detail = estado` si está desactivado (el `PT412` sin `detail` sigue siendo el conflicto de edición); los estados configurables de `consultas.estado` están en [`listas-configurables.md`](./listas-configurables.md) |
| 17 | `20270518000000` | `avisar_cliente_reparacion` (`PT404` y `PT409`), `avisar_cliente_whatsapp` (`PT404` y `PT409`), `avisos_de_reparacion`, `obtener_enlace_consulta`, `regenerar_enlace_consulta`, `quitar_item_reparacion`, `quitar_adjunto_reparacion`, `registrar_imagen_newsletter`, `guardar_newsletter`, `guardar_newsletter_configuracion`, `solicitar_prueba_newsletter`, `vista_previa_newsletter`, `productos_para_imagenes_newsletter` (todas solo `PT404`), `guardar_reparto_comision` (solo `PT409`), `reintentar_entrega_api` (`PT404` si la entrega no existe y `PT409` si no está agotada); además los auxiliares de `private` `bloquear_reparacion_para_items` y `bloquear_reparacion_para_adjuntos` (`PT404` y `PT409`: `agregar_item_reparacion`, `registrar_adjunto_reparacion` y las dos de quitar) `exigir_admin_newsletter` y `armar_bloques_newsletter` (`PT404` «La tienda no existe»: las RPC de newsletter que validan la tienda) |
| 18 | `20270602000000` | `guardar_variantes_producto` (`PT412` con `detail = stock`, antes `40001`), `private.saldo_comprobante` (`PT404`), `private.exportar_clientes_lote` (`PT412`; la llama `exportar_clientes`) |
| 19 | `20270604000000` | cierre de la serie: `P0002` a `PT404` en los auxiliares de `private` (`empresa_de_cotizacion`, `bloquear_productos_masivo`, `exigir_gestion_cuenta_cliente`, `guardar_empresas_cuenta_cobro`, `registrar_cobro_interno`, `marcar_estado_cobro_comprobante`, `revertir_venta_comprobante`, `devolver_stock_nota_credito`, `aplicar_conciliacion`, `empresa_de_tienda_editable`), las invitaciones (`aceptar_invitacion`, `cancelar_invitacion`, `vincular_invitacion`, `guardar_asignaciones_invitacion`), las cuentas web (`vincular_cuenta_cliente`, `cuentas_web_de_cliente`), `proveedores_efectivos_de_cliente`, `elegir_proveedor_capacidad_cliente` y las dos de `publico` que ejecuta `service_role` (`crear_consulta_publica`, `registrar_interes_whatsapp`); `55000` a `PT409` en `registrar_cobro_interno`, `marcar_estado_cobro_comprobante`, `aplicar_conciliacion`, `preparar_verificacion_tienda` y `registrar_verificacion_dns`; `40001` a `PT412` en `aplicar_conciliacion`, `confirmar_comprobante` y `private.lineas_con_promocion_desactualizada` (con su hint `precios_cambiaron`) |

**Ajena e inexistente responden igual (`20270507700000`).** `actualizar_credencial_conexion` y `confirmar_conexion_oauth` (la de dos argumentos) solo
ven las conexiones de una organización de la que la persona es miembro activo (o todas, si es superadmin; un miembro suspendido no ve ninguna): una conexión ajena responde `PT404`, con el mismo
mensaje que una inexistente, y así un UUID ajeno no revela que existe. Un miembro activo que no administra su propia organización sigue recibiendo `42501`.

**Cómo revertir una ola:** volver a aplicar, en una migración nueva, la definición vigente anterior de cada función (la última migración previa que la redefine; los códigos `PT404`/`PT412`/`PT409` solo cambian el `errcode`) y restaurar los `comment on function` previos (los de la última migración anterior que los fijó, no los de la migración de la ola). Las migraciones ya aplicadas no se editan.

La documentación técnica de producto y API no enumera qué función emite cada código: remite a esta página.

Queda para próximas olas (**superado: la serie se cerró en la decimoctava ola, ver «Estado final de la serie»**; texto histórico, los tickets seguían abiertos; el inventario completo de lo que queda, con el motivo de cada exclusión, está en la «Decimoséptima ola»): el resto de las funciones con `P0002` y `40001` (los auxiliares de `private` de otras áreas: `empresa_de_cotizacion`, `bloquear_productos_masivo`, `exigir_gestion_cuenta_cliente`, `guardar_empresas_cuenta_cobro`, `registrar_cobro_interno`, `marcar_estado_cobro_comprobante`, `revertir_venta_comprobante`, `devolver_stock_nota_credito`, `empresa_de_tienda_editable` y `aplicar_conciliacion`; el flujo de avisos al cliente, los ítems y adjuntos de reparaciones, el enlace de seguimiento y la tienda del newsletter salieron en la decimosexta ola), `confirmar_comprobante` (contrato propio por hint `precios_cambiaron`), el `P0002` de producto inexistente de las operaciones masivas de productos (lo lanza un auxiliar de `private`), la conciliación de pagos (las funciones públicas delegan en `private.aplicar_conciliacion`), el resto de los `P0002` de `public` (los proveedores efectivos de un cliente y la elección de proveedor por capacidad, con contrato propio por prefijo de mensaje; `marcar_conexion_oauth_invalida`, que solo ejecuta `service_role`; `guardar_catalogo_tienda` y `guardar_tienda_identidad`, que no ejecuta `authenticated` y solo las llama `publicar_tienda`), las que consume una Edge Function por código (invitaciones, cuentas web de clientes y verificación de dominio de la tienda), `iniciar_verificacion_restauracion` (su `P0002` y su `55006` los consume Kestra), los `55000` de bandera apagada, los topes `54000` (`aplicar_lote_clientes`, el de `exportar_clientes`, el resto de los lotes de importación y `exportar_proveedores`), los respaldos `55006` (los consume Kestra por código) y las funciones del esquema `publico` llamables por `anon`. Sigue sin verificarse contra un PostgREST real con JWT que `PT412` se traduzca a 412.

## Novena ola: estado o regla de negocio que impide la acción, `55000` a `PT409` (MSF-599)

Convierte en bloque los `55000` de estado de negocio de funciones ya migradas en las olas 3, 4 y 5 (comprobantes, despacho, cobros, contrarreembolsos
y envíos en moto). Solo cambia el errcode de los rechazos «el estado o la regla de negocio no admite la acción» (factura cerrada,
borrador, anulada, ya entregada, con cobros, cobro ya revertido o conciliado, transición de despacho inválida, envío rendido…) a
`PT409` (HTTP 409); mensaje, firma, `security definer` y grants no cambian. Funciones: ver la fila 9 de la tabla (29 rechazos). Ninguna es
llamable por `anon` ni la consume Kestra, un worker o una Edge Function.

Se dejaron con `55000` a propósito:

- **Bandera apagada («desactivada en este entorno»)**: `guardar_promocion_precio`, listas de precios, newsletter, opiniones y precios
  masivos. Es una falla de configuración del entorno y no una regla de negocio de la persona, así que un 5xx es legítimo.
- **Contrato propio por `detail`**: la verificación de dominio de la tienda (`demasiado_pronto`, `verificacion_obsoleta`).
- **Lanzados por un auxiliar de `private`**: `private.registrar_cobro_interno` (lo usan `registrar_cobro` y
  `marcar_contrarreembolso_cobrado`: ante un rechazo de ese auxiliar, «La factura no está en un estado operativo: no admite cobros», borrador o anulada, sigue llegando `55000`),
  `private.marcar_estado_cobro_comprobante`, `private.abrir_contrarreembolso` y `private.aplicar_conciliacion`.
- **Funciones no migradas todavía**: Service, newsletter (los `55000` de `rendir_envios_moto`, `emitir_nota_credito`, `facturar_presupuesto` y RMA se convirtieron en la décima ola; los de estado de newsletter y Service, en la undécima).

Efecto en el cliente: `lib/mensajeErrorBase.ts` exporta `esCodigoDeEstado` (`55000` o `PT409`) y lo usan los mapeos de comprobantes,
confirmación, anulación, estados, despacho, envío, faltantes, cobros, envíos en moto y contrarreembolsos; muestran lo mismo con los dos
códigos (test `lib/ventasErrorDeEstado.test.ts`). Ningún consumidor reintenta ni alerta por 5xx para estos errores: el cambio es solo que
el servidor deja de contarlos como falla.

## Décima ola: gastos, devoluciones, contactos, consultas, rendición de motos, notas de crédito y facturación de presupuestos (MSF-599)

Aplica las tres conversiones de las olas anteriores (no existe, conflicto de edición y estado que no admite la acción) a las funciones de
gastos, devoluciones (RMA), contactos de clientes, consultas y sus estados, y convierte solo los rechazos de estado de `rendir_envios_moto`,
`emitir_nota_credito` y `facturar_presupuesto`. Qué código emite cada función está en la tabla de arriba (fila 10); mensaje, firma,
`security definer` o `invoker`, `search_path` y grants no cambian. Ninguna es llamable por `anon` ni la consume Kestra, un worker o una
Edge Function (el script de datos de demostración llama a dos, sin leer el código de error). Cada función parte de su definición vigente
y la migración conserva el texto de los comentarios salvo el código que mencionan.

Lo que conserva el código anterior (bandera apagada, auxiliares de `private`, datos inconsistentes, hint `precios_cambiaron`, «no existe» de
`emitir_nota_credito` y `facturar_presupuesto`) está en la fila 10 de la tabla y en «Queda para próximas olas».

Efecto en el cliente: los mapeos de gastos, devoluciones, notas de crédito, rendición de motos, facturación de presupuestos, consultas, contactos,
correo de avisos y estados de consulta aceptan el código viejo y el nuevo (`esCodigoDeConflicto`, `esCodigoDeEstado`, `P0002` o `PT404`); test
`lib/errores4xxGastosRmaContactosConsultas.test.ts` y pgTAP `lote73_gastos_rma_contactos_consultas_y_notas_4xx.test.sql`.

## Undécima ola: notas de crédito, presupuestos, cotización, newsletter y Service (MSF-599)

Aplica las tres conversiones (no existe, conflicto de edición y estado que no admite la acción) a las funciones de notas de crédito,
facturación de presupuestos, confirmación de la cotización del dólar, newsletter y Service técnico (reparaciones). Qué código emite cada
función está en la tabla de arriba (fila 11); mensaje, firma, `security definer`, `search_path` y grants no cambian. Ninguna es llamable
por `anon` ni la consume Kestra, un worker o una Edge Function. Cada función parte de su definición vigente y solo cambia el errcode;
cinco comentarios que nombraban el código viejo se actualizan.

Se dejaron con el código anterior a propósito: la bandera apagada del newsletter, el `P0002` «La tienda no existe» del newsletter (lo lanza
un auxiliar de `private` antes del cuerpo, por eso `guardar_newsletter_configuracion`, `solicitar_prueba_newsletter` y `vista_previa_newsletter`
no se tocan), los ítems y adjuntos de reparaciones (validan con auxiliares de `private`), el flujo de avisos al cliente (lo consume
Kestra y la consulta pública) y el hint `precios_cambiaron`.

Efecto en el cliente: los mapeos de notas de crédito, cotización, newsletter, reparaciones, garantía y comprobante de reparación aceptan el
código viejo y el nuevo (`esCodigoDeConflicto`, `esCodigoDeEstado`, `P0002` o `PT404`); test `lib/errores4xxNotasNewsletterService.test.ts` y
pgTAP `lote74_notas_presupuestos_newsletter_y_service_4xx.test.sql`.

## Duodécima ola: listas de precios, variantes, productos masivos y cotización (MSF-599)

Aplica `P0002` a `PT404` y `40001` a `PT412` a las funciones de listas de precios, variantes de producto, mover productos de categoría,
actualización masiva de precios y vista previa de la cotización. Qué código emite cada función está en la tabla de arriba (fila 12);
mensaje, firma, `security definer` o `invoker`, `search_path` y grants no cambian. Ninguna es llamable por `anon` ni la consume Kestra, un
worker o una Edge Function. Cada función parte de su definición vigente y solo cambia el errcode; cinco comentarios que nombraban el código
viejo se actualizan.

Se dejaron con el código anterior a propósito: la bandera apagada, el contrato propio por `detail` de las variantes, el producto
inexistente de las operaciones masivas (lo lanza un auxiliar de `private`) y la conciliación de pagos (sus funciones públicas solo delegan
en un auxiliar de `private`).

Efecto en el cliente: los mapeos de listas de precios, variantes y precios masivos aceptan el código viejo y el nuevo
(`esCodigoDeConflicto`, `P0002` o `PT404`); test `lib/errores4xxListasVariantesPrecios.test.ts` y pgTAP
`lote75_listas_precios_variantes_y_precios_masivos_4xx.test.sql`.

## Decimotercera ola: tienda, claves de API, documentos, presupuestos por correo, importación y fusión de clientes (MSF-599)

Aplica `P0002` a `PT404` a las funciones de la tienda online (borrador, publicación y versiones), de claves y suscripciones de API, de
documentos e impresiones de comprobantes, de presupuestos por correo, la consulta de una importación de productos y la vista previa de la
fusión de clientes. Qué función cambia está en la tabla de arriba (fila 13); mensaje, firma, `security definer`, `search_path` y grants no
cambian. Ninguna es llamable por `anon` ni la consume Kestra, un worker o una Edge Function. Cada función parte de su definición vigente y
solo cambia el errcode; un comentario que nombraba el código viejo se actualiza.

Se dejaron con el código anterior a propósito: la bandera apagada y el contrato por `detail` de la verificación de dominio, las funciones
que consume una Edge Function por código (invitaciones, cuentas web de clientes), `reintentar_entrega_api` (su `P0002` mezcla «no existe» y
«no está agotada») y el resto de las áreas, por tamaño del lote.

Efecto en el cliente: los mapeos de impresión de comprobantes, presupuesto por correo, fusión de clientes, suscripciones de API y seguimiento
de la importación aceptan el código viejo y el nuevo (`P0002` o `PT404`); test `lib/errores4xxTiendaApiDocumentosCorreoFusion.test.ts` y pgTAP
`lote76_tienda_api_documentos_correo_y_fusion_4xx.test.sql`.

## Decimocuarta ola: catálogo, presupuestos, conexiones, reportes y funcionalidades (MSF-599)

Aplica `P0002` a `PT404` a las funciones de listado del catálogo de la tienda, copia de presupuestos, fusión de clientes, registro de
impresiones, costos adicionales, estado de la exportación de comprobantes, conexiones (incluidas las de OAuth), integraciones, reportes y
funcionalidades por organización. Qué función cambia está en la tabla de arriba (fila 14); mensaje, firma, `security definer`,
`search_path` y grants no cambian. Ninguna es llamable por `anon` ni la consume Kestra, un worker o una Edge Function (el script de datos
de demostración llama a algunas, sin leer el código de error). Cada función parte de su definición vigente y solo cambia el errcode; los
comentarios de los costos adicionales que nombraban el código viejo se actualizan.

Se dejaron con el código anterior a propósito: las funciones que no ejecuta `authenticated` (solo las llama `publicar_tienda`, que ya validó
la empresa), las de contrato propio por prefijo de mensaje, las que ejecuta solo `service_role`, `reintentar_entrega_api` y el resto de las
áreas, por tamaño del lote; el detalle está en «Queda para próximas olas».

Efecto en el cliente: los mapeos de costos adicionales, impresión de comprobantes, copia de presupuestos y fusión de clientes aceptan el
código viejo y el nuevo (`P0002` o `PT404`); las pantallas de conexiones, integraciones, reportes y funcionalidades usan el mensaje genérico
por código, que ya cubre `PT404`; test `lib/errores4xxCatalogoPresupuestosConexionesReportes.test.ts` y pgTAP
`lote77_catalogo_presupuestos_conexiones_y_reportes_4xx.test.sql`.

## Decimoquinta ola: migración de datos, organizaciones y otras áreas (MSF-599)

Aplica `P0002` a `PT404` y `40001` a `PT412` a las funciones de las cargas de migración y los lotes de importación, la vinculación de
identificadores externos, el aprovisionamiento de servidores y el acceso de soporte a organizaciones, además de otras áreas
sueltas que las olas 13 y 14 habían dejado por tamaño del lote (cuentas web, depósitos de repuestos, tiendas de un cliente, umbral de
margen, exportación de proveedores, moderación de opiniones, asignaciones de empresas y campañas de correo). Qué código emite cada función
está en la tabla de arriba (fila 15); mensaje, firma, `security definer` o `invoker`, `search_path` y grants no cambian. Ninguna es llamable
por `anon` ni la consume Kestra, un worker o una Edge Function (el script de datos de demostración llama a algunas, sin leer el código de
error). Cada función parte de su definición vigente y solo cambia el errcode; tres comentarios que nombraban el código viejo se actualizan.

Se dejaron con el código anterior a propósito: las invitaciones y las cuentas web que consume una Edge Function, los respaldos que consume
Kestra, el flujo de avisos al cliente, la bandera apagada (también en `moderar_opinion`) y los contratos propios; el detalle está en «Queda
para próximas olas» y en el encabezado de la migración.

Efecto en el cliente: los mapeos de cargas de migración, cuentas web, ítems de reparaciones, umbral de margen, exportación de proveedores,
opiniones y detalle de campañas aceptan el código viejo y el nuevo (`P0002` o `PT404`, `esCodigoDeConflicto`); test
`lib/errores4xxMigracionOrganizacionesYOtras.test.ts` y pgTAP `lote78_migracion_organizaciones_y_otras_4xx.test.sql`.

## Decimosexta ola: avisos al cliente, enlace de seguimiento, ítems y adjuntos de reparaciones, newsletter y entregas de la API (MSF-599)

Aplica `P0002` a `PT404` y `55000` a `PT409` a las RPC del aviso al cliente de una reparación (correo y WhatsApp) y su historial, el enlace
de seguimiento, la baja de ítems y adjuntos, la imagen del newsletter, el reparto de comisión (`PT409` de «anulada») y el reintento de
entregas de la API. Qué código emite cada función está en la tabla de arriba (fila 17); mensaje, firma, `security definer`, `search_path`,
volatilidad y grants no cambian (salvo el texto de `reintentar_entrega_api`, abajo). Cada función parte de su definición vigente y solo
cambia el errcode.

Cuatro auxiliares de `private` se migran porque sin ellos las RPC públicas que los llaman seguirían contestando 500: los dos que bloquean la
reparación para ítems y adjuntos (`PT404` si no existe o su tienda es inaccesible, `PT409` si está anulada, entregada o cerrada) y los dos del
newsletter: el que exige el permiso de administrador y el que arma los bloques del correo (`PT404` «La tienda no existe»; con tienda nula el
auxiliar solo comprueba el rol y el rechazo sale del cuerpo de las RPC). Todos sus llamadores son RPC de `public` que ejecuta
`authenticated`; ninguna Edge Function, Kestra ni worker los llama por código.

`reintentar_entrega_api` mezclaba dos casos con un solo `P0002`: ahora una entrega que no es de la organización (o no existe) responde
`PT404` con «La entrega no existe» y una propia que no está agotada responde `PT409` con «La entrega no está agotada: ya volvió a la cola
o se entregó». Una entrega ajena e inexistente siguen respondiendo igual.

Se dejaron con el código anterior a propósito: las invitaciones, las cuentas web, la verificación de dominio de la tienda y la restauración
de respaldos (las consume una Edge Function o Kestra por código), las funciones que no ejecuta `authenticated` o solo `service_role`
(`guardar_catalogo_tienda`, `guardar_tienda_identidad`, `marcar_conexion_oauth_invalida`), las de contrato propio por prefijo de mensaje
(`proveedores_efectivos_de_cliente`, `elegir_proveedor_capacidad_cliente`), los `55000` de bandera apagada y de inconsistencia de datos, el
`40001` con hint `precios_cambiaron` y los auxiliares de otras áreas (lista en «Queda para próximas olas»). Las funciones que el pedido de
la ola nombraba (fusión de clientes, impresiones, catálogo e identidad de la tienda, integraciones, cargas de migración, exportación de
comprobantes, copia de presupuestos, costos adicionales y reportes) ya salieron en las olas 13 a 15.

Efecto en el cliente: los mapeos de avisos, enlace de seguimiento, ítems y adjuntos aceptan el código viejo y el nuevo (`P0002` o `PT404`,
`esCodigoDeEstado`); test `lib/errores4xxServiceNewsletterYEntregas.test.ts` y pgTAP
`lote102_service_avisos_enlaces_newsletter_y_entregas_4xx.test.sql` (más los pgTAP de Service, newsletter y entregas que afirmaban el código
viejo, ya actualizados).

## Decimoséptima ola: inventario de lo que queda y tres funciones más (MSF-599)

**Inventario real** (lote 120): se aplicaron todas las migraciones a una base descartable y se consultó `pg_proc` por la última definición
vigente de cada función de `public`, `publico` y `private` que todavía lanza `P0002`, `55000` o `40001` (`select proname from pg_proc where
pronamespace = 'public'::regnamespace and prosrc ~* 'errcode\s*=\s*''(P0002|55000|40001)'''`). Quedaban 29 funciones de `public`, 2 de
`publico` y 22 de `private`. La migración `20270602000000` convierte las tres que se podían migrar sin romper a un consumidor:

- `guardar_variantes_producto`: el `40001` de stock («El stock de la variante cambió mientras editabas…») pasa a `PT412` **conservando
  `detail = 'stock'`**. `PT412` tiene entonces dos causas en esta función, que el cliente distingue como siempre (por el texto del mensaje, que
  ya acepta `40001` y `PT412` con `esCodigoDeConflicto`) y que las pruebas distinguen por `detail`: el producto cambió (sin `detail`) y el stock
  de una variante cambió (`detail = 'stock'`).
- `private.saldo_comprobante`: el comprobante inexistente pasa de `P0002` a `PT404`. Lo llaman, en nombre de RPC de `authenticated`,
  `anular_comprobante`, `revertir_cobro`, `rendir_envios_moto`, `cuenta_corriente_cliente` y, vía otros auxiliares (`registrar_cobro_interno`,
  `sincronizar_efectos_nota_credito`, `abrir_contrarreembolso`), `registrar_cobro`, `marcar_contrarreembolso_cobrado` y las notas de crédito; ninguna atrapa el código. También lo llama `recalcular_alertas_inicio` (solo `service_role`, la usa la
  Edge Function `recalcular-alertas-inicio`, que no lee el código de error).
- `private.exportar_clientes_lote` (la llama solo `exportar_clientes`): el cursor de referencia que ya no existe o es de otra organización pasa
  de `40001` a `PT412`. `lib/exportarClientes.ts` acepta `40001` y `PT412` con el mismo texto (`esCodigoDeConflicto`).

**Decisión tomada (delegada):** se migraron solo las tres de arriba y se dejaron con el código anterior, a propósito, las demás (alternativa
descartada: migrar también los auxiliares de `private` de otras áreas, porque cada uno alcanza varias RPC de familias distintas y conviene una
ola propia que revise a sus llamadores):

- **Las lee un consumidor por código o por mensaje** (causa real de cada una; no migrarlas es lo conservador): `aceptar_invitacion` y el resto
  de las invitaciones (`cancelar_invitacion`, `vincular_invitacion`, `guardar_asignaciones_invitacion`) las lee el frontend (por ejemplo
  `definir-contrasena.tsx`) y las Edge Functions de invitación; las cuentas web de clientes (`vincular_cuenta_cliente`, `cuentas_web_de_cliente`)
  las usa una Edge Function; el handler de `verificar-dominio-tienda` distingue por mensaje los `55000` de `preparar_verificacion_tienda` y
  `registrar_verificacion_dns` (y `private.empresa_de_tienda_editable` las alimenta); `iniciar_verificacion_restauracion` y
  `private.datos_despacho_conexion` / `private.datos_despacho_conexion_oauth` las llama Kestra por JDBC (un error solo hace fallar la tarea; ninguna
  la ejecuta `authenticated`, `anon` ni `service_role`). Se verificó con `grep` en `supabase/functions`, `infra/kestra`, `workers` y `apps/web`.
- **`55000` de bandera apagada** (listas de precios, promociones, actualización masiva de precios, newsletter, opiniones) y **de inconsistencia
  de datos** (`facturar_presupuesto`: figura como facturado y no se encuentra su factura).
- **`40001` con hint `precios_cambiaron`** (`confirmar_comprobante` y `private.lineas_con_promocion_desactualizada`).
- **Auxiliares de `private` de otras áreas**: `empresa_de_cotizacion`, `bloquear_productos_masivo`, `exigir_gestion_cuenta_cliente`,
  `guardar_empresas_cuenta_cobro`, `registrar_cobro_interno`, `marcar_estado_cobro_comprobante`, `revertir_venta_comprobante`,
  `devolver_stock_nota_credito` y `aplicar_conciliacion`. Candidatos de la próxima ola: todos los llamadores son RPC de `authenticated`, pero
  cada cambio exige revisar sus pruebas y mapeos. Además `abrir_contrarreembolso` (nadie la llama), los disparadores
  `clientes_identificadores_externos_organizacion` y `fijar_organizacion_proveedor_capacidad_cliente`, `exigir_indice_valido` (operación de
  índices) y los auxiliares de las funciones de `publico` llamables por `anon` (`crear_consulta_pedido`, `entregar_a_bandeja`,
  `registrar_envio_tienda`, que no deben revelar qué hosts existen).
- **Contrato propio por prefijo de mensaje** (`proveedores_efectivos_de_cliente`, `elegir_proveedor_capacidad_cliente`), las que no ejecuta
  `authenticated` (`guardar_catalogo_tienda`, `guardar_tienda_identidad`, `marcar_conexion_oauth_invalida`) y `publico.registrar_interes_whatsapp`
  y `publico.crear_consulta_publica`.

Pruebas: pgTAP `lote120_variantes_saldo_y_exportar_clientes_4xx.test.sql` (código, mensaje y `detail`; aislamiento entre organizaciones;
la guarda de stock no se dispara cuando el stock leído coincide; las exclusiones conservan su código; grants) y los que afirmaban el código
viejo, ya actualizados (`catalogo_variantes_rpc`, `lote75_…`, `clientes_busqueda_exportacion`); Vitest `lib/exportarClientes.test.ts` y
`lib/productos-variantes.test.ts`. La reversión es la de siempre (ver «Cómo revertir una ola»; los comentarios a restaurar son el de
`guardar_variantes_producto` de `20270507470000`).

## Decimoctava ola: cierre de la serie (MSF-599, MSF-654, MSF-655 y MSF-873)

**Inventario real** (lote 121): se aplicaron todas las migraciones a una base descartable y se consultó `pg_proc` por la última definición vigente
de cada función de `public`, `publico` y `private` que todavía lanzaba `P0002`, `55000` o `40001`: 50 funciones. La migración `20270604000000`
convierte 24 (fila 19 de la tabla de arriba; mensaje, firma, `security definer`, `search_path`, volatilidad y grants no cambian: se comprobó con
la diferencia de `pg_get_functiondef` antes y después, que solo muestra las líneas del código). Las 26 restantes se quedan con su código por una
razón técnica concreta, listada en «Estado final de la serie».

**Decisión tomada (delegada):** a diferencia de la decimoséptima ola, que las dejó por prudencia, esta ola migra también lo que consumía algún
código del cliente, porque se actualizaron **los dos lados en el mismo cambio** (alternativa descartada: dejarlas y mantener la serie abierta).
Cada consumidor acepta el código viejo y el nuevo, porque la migración y el despliegue no son simultáneos:

- **Frontend**: `pages/acceso/definir-contrasena.tsx` (`aceptar_invitacion`, con el nuevo `esCodigoDeNoEncontrado` de `lib/mensajeErrorBase.ts`),
  `lib/ventas/pagos.ts` (conciliación: `esCodigoDeConflicto` y `esCodigoDeNoEncontrado`) y `lib/ventasConfirmacion.ts` (`esPreciosCambiaron`
  reconoce `PT412` o `40001` **siempre con** el hint `precios_cambiaron`; sin el hint sigue siendo un conflicto de edición común). El resto de
  los mapeos ya aceptaban `PT404`, `PT409` y `PT412` o delegan en el catálogo común.
- **Edge Functions**: `invitar-miembro` (404 por invitación inexistente), `invitar-cliente` (409 genérico por cliente ajeno) y
  `verificar-dominio-tienda` (403 por empresa inexistente) aceptan `PT404` junto con `P0002`; `demasiado_pronto` (429) se distingue por el
  mensaje y no depende del código; el resultado de `registrar_verificacion_dns` solo se registra en el log.
- **Kestra y workers**: sin cambios; no leen estos códigos (verificado con `grep` en `infra/kestra`, `workers` y `supabase/functions`).
- **SQL**: ningún auxiliar migrado lo atrapa otra función por código (solo hay `exception when sqlstate 'P0001'` y `exception when others`).

**Un cambio de lógica (revisión de seguridad):** `proveedores_efectivos_de_cliente` y `elegir_proveedor_capacidad_cliente` buscaban el cliente sin
filtrar por organización, así que uno ajeno respondía un error distinto al de uno inexistente (se podía saber que existía). Ahora buscan solo
dentro de lo que la sesión puede ver y ambos casos responden el mismo código y el mismo mensaje; el `NO_AUTORIZADO` queda solo para un miembro
que no administra su propia organización (el cliente es suyo: no hay nada que ocultar). Sin consumidores en el repositorio.

`PT409` queda con la causa de siempre en cada función (estado que no admite la acción) y `PT412` con el hint `precios_cambiaron` (y su `detail`
`lista_precios` o `promocion_no_menor_al_normal`) como único rasgo que lo distingue del conflicto de edición común.

Pruebas: pgTAP `lote121_cierre_serie_errcodes_4xx.test.sql` (código y mensaje de cada rechazo, aislamiento entre organizaciones —«ajeno» e
«inexistente» responden igual—, el inventario exacto de las 26 funciones que conservan un código viejo, de modo que una nueva rompe la prueba, y
grants), más los pgTAP anteriores que afirmaban el código viejo, ya actualizados; Vitest `lib/ventasConfirmacion.test.ts`,
`lib/ventas/pagos.test.ts`, `lib/mensajeErrorBase.test.ts` y `pages/acceso/definir-contrasena.test.tsx`; Deno de los tres handlers. Se verificó
con mutaciones (volver una de las líneas migradas al código viejo rompe la prueba). La reversión es la de siempre (ver «Cómo revertir una ola»;
la migración cita en su encabezado la última migración previa de cada función).

## Estado final de la serie

Funciones de `public`, `publico` y `private` que **conservan** `P0002`, `55000` o `40001`, con la razón técnica de cada una. La lista completa
se obtiene con la consulta de abajo (debe devolver exactamente estas 26, y la prueba pgTAP de la ola lo exige):

```sql
select n.nspname, p.proname from pg_proc p join pg_namespace n on n.oid = p.pronamespace
 where n.nspname in ('public', 'publico', 'private') and p.prosrc ~* 'errcode\s*=\s*''(P0002|55000|40001)'''
 order by 1, 2;
```

| Funciones | Razón técnica | Cómo se verifica |
|---|---|---|
| `aplicar_actualizacion_precios`, `previsualizar_actualizacion_precios`, `previsualizar_importacion_costos`, `asignar_lista_precios_cliente`, `asignar_lista_precios_masiva`, `asignar_lista_precios_tipo_cliente`, `guardar_lista_precios`, `guardar_promocion_precio`, `guardar_newsletter`, `guardar_newsletter_configuracion`, `enviar_newsletter`, `solicitar_prueba_newsletter`, `moderar_opinion` (solo su rechazo de bandera) | La bandera de funcionalidad está apagada en el entorno: el pedido es válido y no hay nada que el cliente pueda corregir; es un estado de la instalación y no un conflicto con el recurso, y el 5xx lo ve el monitoreo del servidor. La pantalla no ofrece la acción con la bandera apagada y los mapeos del cliente (`mensajeErrorLista`, `lib/promociones.ts`, `lib/opiniones.ts`, `lib/preciosMasivos.ts`) leen ese código | pgTAP de cada bandera (afirman el rechazo con la bandera apagada) |
| `facturar_presupuesto` (solo su rechazo de inconsistencia) | El presupuesto figura como facturado y no se encuentra su factura: es un dato inconsistente de la base, una falla del servidor y no un error del pedido; un 4xx ocultaría la corrupción | pgTAP de la ola (cuerpo de la función) y el de facturar |
| `iniciar_verificacion_restauracion`, `datos_despacho_conexion`, `datos_despacho_conexion_oauth` | Las llama Kestra por JDBC (un error solo hace fallar la tarea): no pasan por PostgREST y ningún rol de la API las ejecuta | `has_function_privilege` de `anon`, `authenticated` y `service_role` da falso; `grep` en `infra/kestra/flows` |
| `exigir_indice_valido` | Operación de índices (`private`), sin grant para ningún rol de la API | `has_function_privilege` |
| `guardar_catalogo_tienda`, `guardar_tienda_identidad` | Sin grant para ningún rol de la API: solo las llama `publicar_tienda`, que ya validó la empresa | `has_function_privilege`; llamador único en `pg_proc` |
| `abrir_contrarreembolso` | Nadie la llama ni la ejecuta ningún rol (código sin llamadores) | `has_function_privilege`; búsqueda de llamadores en `pg_proc` |
| `clientes_identificadores_externos_organizacion`, `fijar_organizacion_proveedor_capacidad_cliente` | Disparadores de tablas que `authenticated` solo puede leer (`SELECT`): el error no es alcanzable con una escritura de PostgREST | `information_schema.role_table_grants` de `clientes_identificadores_externos` y `proveedor_capacidad_cliente` |
| `marcar_conexion_oauth_invalida` | Solo `service_role`, y la llama un backend externo de un producto derivado (contrato en `specs/20260930-153545-conexiones-oauth-nango`) que no está en este repositorio: no se puede actualizar el consumidor | `grep` sin llamadores en el repositorio; grants |
| `crear_consulta_pedido`, `entregar_a_bandeja`, `registrar_envio_tienda` | Los llaman funciones de `publico` llamables por `anon` dentro de un bloque `exception when others` que devuelve una respuesta genérica sin revelar nada: el código no llega a PostgREST (en `confirmar_newsletter` la empresa ya fue validada antes de llamarla) | cuerpo de cada función pública en `pg_proc` |

Las dos funciones de `publico` que el pedido original daba por «llamables por `anon`» (`crear_consulta_publica`, `registrar_interes_whatsapp`) las
ejecuta en realidad solo `service_role` (la que usa la tienda es `registrar_consulta_whatsapp`, que atrapa sus errores): se migraron con el mismo
mensaje genérico, de modo que no revelan qué hosts existen.

**Con esto la serie queda cerrada**: ninguna función alcanzable por PostgREST con un rechazo que el cliente pueda corregir responde ya con los
códigos históricos. Lo que queda es deliberado y lo cuida el inventario exacto de `lote121_cierre_serie_errcodes_4xx.test.sql`.

### Verificación contra un PostgREST real

Toda la serie se apoya en que PostgREST traduce `PT404`, `PT409` y `PT412` a 404, 409 y 412 con el `message`, el `hint` y el `detail` intactos.
Eso está probado en pgTAP (el código que lanza la base) pero **no estaba verificado contra un PostgREST real con un JWT**. El script
`supabase/verificacion/postgrest_errcodes.sh` lo comprueba contra el DEV llamando con `curl` a `$SUPABASE_URL/rest/v1/rpc/<función>` con el JWT de
un usuario de prueba. Solo pide recursos inexistentes (UUID al azar) y un cobro sobre una factura en borrador, que la base rechaza antes de
escribir: no deja efectos secundarios.

Uso (lo corre una persona con las claves del DEV; no lo ejecuta el CI):

```
SUPABASE_URL=https://<api-del-dev> SUPABASE_ANON_KEY=<clave anon> \
TEST_USER_EMAIL=<administrador de prueba> TEST_USER_PASSWORD=<contraseña> \
TEST_COMPROBANTE_BORRADOR_ID=<id de una factura en borrador de prueba> \
bash supabase/verificacion/postgrest_errcodes.sh
```

Casos: 404 con `PT404` (`obtener_reparacion`, `cuentas_web_de_cliente` y `cancelar_invitacion` con un UUID inexistente), 412 con `PT412`
(`exportar_clientes` con un cursor inexistente) y 409 con `PT409` (`registrar_cobro` sobre una factura en borrador; sin
`TEST_COMPROBANTE_BORRADOR_ID` el caso se informa como omitido). Para cada uno exige el estado HTTP, el `code` y un `message` en el cuerpo. Termina
con código 0 si todo lo verificado respondió lo esperado, 1 si algún caso falló y 2 si faltan variables o no se obtuvo el JWT. La contraseña y el
JWT viajan por stdin (`curl --config -`), nunca en los argumentos, y no se imprimen ni se escriben a disco. El correo y la contraseña pueden llevar saltos de línea, comillas, barras o unicode (van escapados en el JSON); un salto de línea o cualquier carácter de control en la URL, la clave o los ids, o un carácter de control sin escape en el correo o la contraseña, hace salir con 2 sin pedir nada. El script apaga la traza al empezar (`bash -x` no muestra secretos) y llama a `curl -q` para no leer el `~/.curlrc` del operador. El script se prueba contra un PostgREST simulado
(`scripts/postgrest-errcodes.test.mjs`). Si un código no
llegara con el estado esperado, la serie entera deja de ser 4xx y hay que revisar la versión de PostgREST antes de seguir migrando.

## Funciones nuevas del lote 93: nacen con `PT404`, `PT409` y `PT412`

Las RPC que se agregan en el lote 93 (condiciones de compra del proveedor, proveedores por producto, asignación masiva y por tipo de
las listas de precios, ventas por lista de precios) **no usan los códigos históricos para los casos que ya tienen uno nuevo**: «no existe o
no es de tu organización» responde `PT404`, «el estado no admite la acción» (proveedor desactivado) `PT409` y el conflicto de edición
`PT412`. `PT409` tiene en estas funciones **dos causas** que el cliente distingue por `details` (estable, nunca por el texto): `proveedor_inactivo` (proveedor desactivado) y `rentabilidad` (el cambio modifica el costo efectivo del producto y falta edición en Rentabilidad); además `22023` con `details = 'costo_y_proveedor'` (costo nuevo y proveedor con otro costo en la misma llamada de `actualizar_producto`). Los permisos siguen en `42501`, los datos inválidos en `22023`, la bandera apagada de las listas en `55000` (como las demás
funciones de listas, ver la duodécima ola) y los topes de lote en `54000`. Las pantallas nuevas (`lib/condicionesCompra.ts`,
`lib/productosProveedores.ts`, `lib/ventasPorLista.ts` y `lib/listasPrecios.ts`) traducen cada código con el catálogo común
(`mensajeDeErrorBase`) y nunca muestran el `message` del servidor. Cada función tiene su pgTAP con código y mensaje (`lote93_*.test.sql`).

## MSF-721: «Nueva devolución» no encontraba la factura

El diálogo pedía la página 1 (20 filas) de `listar_comprobantes` y filtraba en el cliente las facturas no
borrador ni anuladas. Ahora `listarFacturasElegibles` (`lib/facturasElegibles.ts`) filtra cada página y sigue con
la siguiente hasta juntar 20 elegibles (tope: 10 páginas de 50), corta si la persona cierra el diálogo o sigue
tipeando, avisa «Hay más resultados: refiná la búsqueda» si se agota el tope con páginas pendientes y, si una página
falla, muestra «No pudimos cargar los comprobantes.» con «Reintentar». Sin cambios en la base.

Hecho: el filtro Estado de Comprobantes ofrece **Borrador** y **Anulada**, tanto en la pantalla como en el prototipo
(`VentasComprobantes.dc.html`) y su inventario. Pendiente: mostrar el estado de despacho en el listado, que cambia lo
visible y exige actualizar primero el prototipo.

## Cierre de caja (MSF-349)

Las RPC del cierre de caja nacen con la convención nueva: «no existe» (el cierre o la tienda, sin revelar si es de otra organización) responde `PT404` y el
bloqueo de cobros de un día cerrado responde `PT409`. Como `PT409` también significa «la factura no admite cobros» en otras pantallas, el cliente
distingue la caja cerrada por el texto de la base (`esErrorDeCajaCerrada` en `lib/cierreCaja.ts`) en el registro de cobros, la conciliación y los
contrarreembolsos. Detalle en [Cierre de caja (técnico)](tecnico/ventas-cierre-caja.md).
