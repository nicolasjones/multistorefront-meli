---
owner: producto
sources:
  - specs/20261016-120000-actividad-y-ambientes
  - specs/20261102-100000-auditoria-avanzada-y-soporte
  - supabase/migrations/20270507280000_registrar_actividad_empresa_por_seccion.sql
  - supabase/tests/database/lote44_registrar_actividad_por_seccion.test.sql
  - apps/web/src/pages/actividad/list.tsx
  - apps/web/src/lib/actividad.ts
  - apps/web/src/lib/actividad.tipos.test.ts
  - apps/web/e2e/actividad-detalle.e2e.ts
  - infra/kestra/flows/depuracion-actividad.yml
  - supabase/migrations/20261016120000_registro_actividad.sql
  - supabase/migrations/20270207100001_registro_inalterable_antes_despues.sql
  - supabase/migrations/20270207100002_depurar_registro_actividad.sql
  - supabase/migrations/20270210110000_exportar_actividad.sql
  - supabase/migrations/20270214300001_exportar_actividad_cursor.sql
  - supabase/migrations/20270217900001_exportar_actividad_constancia_servidor.sql
  - supabase/migrations/20270218300000_exportar_actividad_limites.sql
  - supabase/migrations/20270421000200_actividad_por_empresa_accesible.sql
  - supabase/migrations/20270507180100_revertir_cobro.sql
  - supabase/migrations/20270507180300_clientes_id_externo_por_organizacion_y_aceptacion_correo.sql
---

# Actividad e historial (F-AUD-01)

> **Opiniones (MSF-1095):** la Actividad suma el tipo `opinion.eliminada` («Opinión eliminada», no sensible): registra la puntuación y el producto, nunca el texto de la opinión. Ver [moderación de opiniones](tienda-opiniones.md).

> **Precio calculado (MSF-1074):** la Actividad suma los tipos `precio.calculo_guardado` («Cálculo de precio guardado») y `categoria.margen_guardado` («Margen de categoría guardado»); no llevan importes.

> **Guía de referencia de ingeniería.** Existe una versión reorganizada: [guía de uso](producto/actividad.md). Esta página conserva el detalle de contratos, RPC, migraciones y decisiones que las otras versiones pueden no repetir; ante una diferencia, verificá contra el código y la spec.

Registro transversal de «qué pasó, quién lo hizo y cuándo» de una organización.
Spec: `specs/20261016-120000-actividad-y-ambientes/` (épica MSF-455, historia MSF-463).

## Qué se ve

- Destino de menú **Actividad** (`/actividad`, sección `actividad` de la matriz de permisos), en *Operación*.
  Carga diferida: la pantalla se descarga al entrar.
- Listado del más reciente al más antiguo: **Cuándo** (hora de `America/Argentina/Buenos_Aires`),
  **Tipo**, **Tienda** («Compartido» si el evento no es de una empresa), **Detalle** y **Quién**
  («Sistema» si no hay actor; «Tienda online» en el evento `presupuesto.creado_desde_tienda`, que pide un cliente desde la tienda y no tiene actor de panel). Nunca se muestran identificadores técnicos.
- Filtros combinables: período (hoy / 7 / 30 días / todo), tienda, usuario y tipo; búsqueda
  «Buscar en la actividad» (sin distinguir mayúsculas ni tildes; `%` y `_` son literales); paginación
  en servidor («1–10 de N»).
- El filtro **Tienda** lista las empresas accesibles y **sigue la empresa activa** de la barra superior
  (F-ROL-06): al cambiarla arriba, la Actividad se filtra por esa tienda. El filtro de píldoras
  (`FiltroEmpresa`) puede fijar otra tienda o «Todas» sin cambiar la activa persistida
  (`hooks/useFiltroPorEmpresaActiva.ts`).
- Cada fila tiene **Ver detalle**: abre el detalle del evento (cuándo, tipo, tienda, quién, detalle) y, campo por
  campo, el valor **Antes → Después** (F-AUD-02). Es solo consulta: no hay «deshacer». Un evento sin valores
  (anterior a F-AUD-02 o de un tipo no sensible) dice «Este evento no tiene valores registrados.». Si cambiás de
  empresa en la barra superior con el detalle abierto, se cierra con un aviso.
- Botón **Exportar** en el encabezado, solo para quien puede exportar (ver «Exportar a CSV (F-AUD-03)» más abajo).

## Permisos

Los fija únicamente la matriz (`private.nivel_seccion('actividad')`), tanto en la pantalla como en la RLS:

| Rol | Nivel hoy | Ve |
|-----|-----------|----|
| Administrador | `edicion` | todos los eventos de su organización |
| Operador | `lectura` | todos, incluidos los de usuarios y permisos |
| Administración | `lectura` | todos |
| Consulta, Mostrador, Depósito, Miembro | `ninguno` | nada (sin menú, la ruta redirige, la consulta directa devuelve 0 filas) |

**Exportar** (F-AUD-03) pide además la acción `exportar` y el nivel `edicion` en Actividad: por defecto solo el Administrador.

Si la matriz cambia, la pantalla y la RLS siguen a la matriz sin tocar código. Nadie —tampoco el
administrador— edita ni borra eventos desde la app: el registro es solo de agregado e **inalterable** (ver abajo).

## Esquema de datos

`public.registro_actividad` (esquema **`public`**: tabla transversal de plataforma, como
`eventos_membresia`; no es una entidad de negocio, así que no va en `dominio`). Migración aditiva
`20261016120000_registro_actividad.sql`.

| Columna | Detalle |
|---------|---------|
| `id` | uuid |
| `organizacion_id` | FK a `organizaciones`; la fija el servidor |
| `empresa_id` | opcional, sin FK (la empresa vive en `dominio`) |
| `actor_id` / `actor_nombre` | quién lo hizo; el nombre es una foto al registrar (el perfil es self-only por RLS) |
| `tipo` | formato `entidad.accion` (`producto.creado`, `empresa.pausada`), máx. 60 |
| `detalle` | texto legible, máx. 500 (se trunca con «…») |
| `creado_en` | fecha del servidor |

RLS: solo `select` para `authenticated`, con `organizacion_id = private.organizacion_id()` y nivel
`lectura`/`edicion` en `actividad`. Sin policies ni grants de escritura; sin privilegios para `anon`.

## Contrato de registro para otros componentes (SC-005)

Desde una RPC de otro componente (`security definer`, en la **misma transacción** que la operación):

```sql
perform private.registrar_actividad('producto.creado', 'Creó el producto Lámpara', p_empresa_id);
```

- `p_tipo`: `entidad.accion` en minúsculas y `_` (`^[a-z][a-z0-9_]*\.[a-z][a-z0-9_]*$`).
- `p_detalle`: no vacío, texto para personas.
- `p_empresa_id`: opcional; si se pasa, debe ser de la organización (si no, `22023`).
- La **organización** y el **actor** salen de la sesión (`private.organizacion_id()`, `auth.uid()`): no se
  eligen. Sin sesión u organización, `42501`.
- Si la RPC de origen revierte, el evento también (un reintento no pierde ni duplica el evento).

Desde el frontend se usa `public.registrar_actividad(p_tipo, p_detalle, p_empresa_id)`, que exige
`private.puede_escribir()` **o** la sección Empresas en edición (la misma condición que `empresas_update`, desde `20270507280000`; antes solo `puede_escribir()` y un rol personalizado con Empresas en edición pausaba la tienda sin dejar rastro) y acepta solo `empresa.pausada`, `empresa.reactivada` y `empresa.actualizada`
(`42501` para cualquier otro tipo; los `usuario.*`, `invitacion.*` y `permisos.*` los registra solo el
servidor; `22023` sin empresa). `private.registrar_actividad` no es ejecutable por `authenticated`. Límite
conocido: `p_detalle` es texto libre del cliente (no está atado al tipo: un Administrador puede registrar un `empresa.*` sin haber editado nada, solo en su organización; el actor lo fija el servidor) y se arma en servidor recién cuando la edición pase a RPC; no hay tope de frecuencia, y mover el registro de `empresa.*` a la misma transacción que la edición
queda como mejora cuando esa edición pase a una RPC. `actor_nombre` guarda una foto del nombre o correo del
actor sin política de retención definida (decisión de producto pendiente). `lib/eventosActividad.ts`
sigue siendo el punto de emisión: `lib/destinoActividad.ts` (instalado en `main.tsx`) lleva los
`empresa.*` a esa RPC; un fallo del registro **no** revierte la edición.

Los eventos de membresía los escribe un trigger `after insert` en la misma transacción que la RPC de origen: acoplamiento intencional, para que el evento y el cambio nunca diverjan (si el registro falla, el cambio se revierte).

Para mostrar un tipo nuevo con nombre propio, sumarlo a `ETIQUETA_TIPO_ACTIVIDAD` en `lib/actividad.ts`;
sin eso se muestra igual, legible (`stock.ajuste_manual` → «Stock ajuste manual»).
Los eventos `tipo_dolar.*` (incluido `tipo_dolar.valor_actualizado`, al guardar cotizaciones) y `proveedor.dolar_asignado` (cotización por proveedor, ver `docs/cotizacion-por-proveedor.md`) tienen etiqueta propia y no registran importes de costo.

Los eventos `concepto_escala.creado`, `concepto_escala.editado` (también cuando el aviso de MSF-1135 aplica un cambio de unidades o %) y `concepto_escala.eliminado` (catálogo de conceptos de descuento por cantidad, ver `docs/precios.md`) no son sensibles y su detalle lleva solo conteos —cuántos conceptos hay o cuántos productos usan el editado—, nunca nombres de conceptos ni importes.

## Alta de empresas

- `empresa.creada` (no sensible): lo registra `public.crear_empresa` en la misma transacción del alta
  (migración `20270507000500`), con la empresa y el actor. Detalle sin UUID: «Creó la empresa «X»» o, si copió
  la configuración de otra, «… copiando la configuración de «Y»». Si el alta se rechaza, no queda evento.
  Prueba: `alta_de_empresas.test.sql`.

## Eventos de Acceso

- `usuario.agregado`, `usuario.rol_cambiado`, `usuario.removido`, `usuario.suspendido`,
  `usuario.reactivado`, `invitacion.enviada|reenviada|cancelada`: los refleja el trigger
  `registrar_actividad_membresia` desde `eventos_membresia`, sin modificar las RPC de Acceso.
- `permisos.matriz_guardada` y `permisos.matriz_restablecida`: `guardar_matriz_permisos` y
  `restablecer_matriz_permisos` pasan de un `raise log` a registrar el evento.
- `usuario.empresa_activa_cambiada` (etiqueta «Cambio de empresa activa», F-ROL-06): lo registra
  `cambiar_empresa_activa` en la misma transacción, con la empresa elegida; ver `docs/empresa-activa.md`.
- `usuario.empresas_asignadas` (etiqueta «Empresas asignadas», F-ROL-07): lo registra
  `asignar_empresas_usuario` en la misma transacción que el reemplazo de asignaciones; ver
  `docs/usuarios-y-empresas.md`.
- `lista_precios.creada|editada|archivada|restaurada` (F-PRE-14): las RPC de listas de precios las registran en la misma transacción; `editada` guarda el porcentaje anterior y el nuevo (no es de los seis sensibles). `cliente.lista_precio_asignada` (F-CLI-21): `asignar_lista_precios_cliente` guarda la lista anterior y la nueva (nombre y porcentaje), sin datos de contacto.
- `cliente.creado|editado|archivado|restaurado` (F-CLI-01): el trigger `registrar_actividad_cliente` los
  registra en la misma transacción, solo con sesión y ante cambios reales; el detalle lleva «Nº <número> ·
  <nombre>», sin datos de contacto.
- `cliente.fusionado` (F-CLI-18, MSF-447): `fusionar_clientes` lo registra en la misma transacción; el detalle nombra a
  los dos clientes («Nº <n> · <nombre>»), sin DNI/CUIT.
- `producto.creado` (F-CAT-02): el trigger `registrar_actividad_producto` lo registra en la misma transacción,
  solo con sesión; el detalle lleva «<nombre> (SKU …)», sin costo ni precio. Ver `docs/catalogo.md`.
- `producto.editado` (F-CAT-04): el trigger `registrar_actividad_producto_editado` lo registra en la misma
  transacción, solo con sesión y **solo ante cambios reales** (`updated_at` avanzó; un cambio de estado `activo`
  no cuenta; lo cubre el pgTAP `catalogo_actualizar_producto`); mismo detalle, sin costo ni precio.
- `producto.precio_bajo_minimo` y `precios.bajo_minimo_lote` (F-PRE-31, MSF-1089): triggers de restricción diferidos los registran
  al cerrar la transacción, solo con sesión, solo si la RPC lo marcó y **sin importes** (no sensibles). Solo los ve quien tiene
  `rentabilidad`: la política de lectura y `exportar_actividad` usan `private.evento_actividad_visible`. Ver
  [Protección de margen](proteccion-margen.md).
- `producto.empresas_actualizadas` (F-CAT-07, MSF-160): los triggers por sentencia de `dominio.producto_empresa`
  lo registran en la misma transacción, solo con sesión y **solo ante cambios reales**; un evento por guardado con el
  detalle «Cambió las empresas del producto <nombre> (SKU …): agregó …; quitó …», sin precios ni costo. Lo cubre el
  pgTAP `catalogo_producto_empresa`. Ver [Catálogo: listado y categorías](producto/catalogo-listado-y-categorias.md).
- `categoria.creada|editada|reordenada|eliminada` (F-CAT-08, MSF-160): los triggers por sentencia de
  `dominio.categorias` los registran en la misma transacción, solo con sesión y **solo ante cambios reales**; la
  visibilidad por tienda cuenta como edición. Las RPC marcan la transacción para que un reordenado emita **un** evento
  («Reordenó las categorías (N cambios)») y la eliminación no deje un «editada» por cada subcategoría que sube.
  Detalles: «Creó la categoría|subcategoría <ruta>», «Editó la categoría <ruta>», «Eliminó la categoría <ruta>: N
  productos quedaron sin categoría; M subcategorías subieron a raíz». Lo cubre el pgTAP `catalogo_categorias`. Ver
  [Catálogo: listado y categorías](producto/catalogo-listado-y-categorias.md).
- `producto.categoria_asignada` (F-CAT-08, MSF-160): el trigger `productos_actividad_categoria` lo registra en la misma
  transacción, solo con sesión y ante un cambio real de `categoria_id`; detalle «Asignó la categoría <ruta> al producto
  <nombre> (SKU …)» o «Quitó la categoría del producto <nombre> (SKU …)», sin costo ni precio. La baja de una categoría
  la cubre `categoria.eliminada` (no genera un evento por producto). Lo cubre el pgTAP `catalogo_categorias`. Ver
  [Catálogo: listado y categorías](producto/catalogo-listado-y-categorias.md).
- `producto.activado|desactivado` (F-CAT-06): el trigger `registrar_actividad_producto_estado` los registra en la
  misma transacción, solo con sesión y ante un cambio real de `activo`; detalle «Activó|Desactivó el producto
  <nombre> (SKU …)», sin costo ni precio; lo cubre el pgTAP `catalogo_estado_producto`.
- `producto.imagen_agregada` y `producto.imagen_eliminada` (F-CAT-05): el trigger `producto_imagenes_registrar_actividad`
  los registra en la misma transacción y solo con sesión; el detalle nombra el producto («Agregó una imagen de <nombre>
  (SKU …)»), sin ruta de archivo ni costo. Lo cubre el pgTAP `catalogo_producto_imagenes`.
- `producto.empresas_actualizadas` (F-CAT-07): los triggers por sentencia de `dominio.producto_empresa` lo registran en la
  misma transacción, solo con sesión y **solo ante cambios reales**; un evento por guardado con el detalle «Cambió las
  empresas del producto <nombre> (SKU …): agregó …; quitó …», sin precios ni costo. Lo cubre el pgTAP
  `catalogo_producto_empresa`. Ver `docs/catalogo.md`.
- `producto.variantes_editadas` (F-CAT-15): `public.guardar_variantes_producto` lo registra en la misma transacción, solo con
  sesión y **solo ante cambios reales** (alta, edición, activar/desactivar, reorden o stock contado); detalle con los
  nombres y códigos de las variantes, sin precios ni costo. Lo cubre el pgTAP `catalogo_variantes_rpc`. Ver `docs/catalogo.md`.
- `producto.relacionados_editados` (F-CAT-18): `public.guardar_relacionados` lo registra en la misma transacción, solo con
  sesión y **solo ante cambios reales** (agregar, quitar o reordenar); detalle «Cambió los productos relacionados de
  <nombre> (SKU …): <lista en orden>», sin precios ni costo. Lo cubre el pgTAP `catalogo_relacionados`. Ver `docs/catalogo.md`.
- `proveedor.creado|editado|desactivado|reactivado` (F-PRV-01): los triggers `registrar_actividad_proveedor_alta` y
  `registrar_actividad_proveedor` los registran en la misma transacción, solo con sesión y ante cambios reales
  (`updated_at` avanzó; repetir un estado o guardar sin cambios no duplica); detalle «Creó|Editó|Desactivó|Reactivó
  el proveedor <razón social>», sin CUIT ni identificadores. Lo cubre el pgTAP `proveedores`. Ver `docs/proveedores.md`.
- `tienda.titular_suprimido` (MSF-944, lote 105): `private.suprimir_titular_tienda` lo registra al suprimir a pedido del titular los datos personales de consultas y presupuestos de la tienda; sin actor de panel («Sistema») y con **cantidades** en el detalle, nunca datos de la persona. Etiqueta: «Datos de un titular suprimidos a su pedido». Ver `docs/consultas.md`.
- `sistema.notas_presupuestos_vaciadas` (MSF-944 historia 3, lote 117): `private.vaciar_notas_presupuestos_tienda_antiguos` lo registra, por organización, al vaciar por plazo (24 meses desde el alta) la nota de los presupuestos de la tienda; sin actor de panel («Sistema») y con la **cantidad** en el detalle, nunca datos de la persona. No es sensible. Etiqueta: «Notas de presupuestos de la tienda vaciadas por plazo». Ver `docs/consultas.md`.
- `proveedores.exportados` (MSF-526): `exportar_proveedores` lo registra en cada llamada que devuelve filas; el primer lote declara el total y los filtros (estado, tienda, «con texto»: nunca el texto buscado) y los lotes con cursor dejan «Continuó la exportación». Lo cubre el pgTAP `proveedores_numero_y_exportar`.
- `proveedor.contacto_agregado|contacto_principal_cambiado` (F-PRV-08): las RPC `agregar_contacto_proveedor` y
  `marcar_contacto_principal` los registran en la misma transacción por `private.registrar_actividad_contacto_proveedor`;
  detalle con la razón social y el nombre del contacto, **sin correo ni teléfono**. Lo cubre el pgTAP
  `proveedores_contactos`.
- `cuenta_cobro.creada|editada|desactivada|reactivada` (F-VTA-03): los triggers
  `registrar_actividad_cuenta_cobro_alta` y `registrar_actividad_cuenta_cobro` los registran en la misma transacción,
  solo con sesión y ante cambios reales (`updated_at` avanzó; repetir «No usar» no duplica; un cambio solo de
  «Disponible en» cuenta como edición); detalle «Creó|Editó|Marcó «No usar» en|Reactivó la cuenta de cobro <nombre>»,
  **sin CBU ni CUIT**. Lo cubre el pgTAP `cuentas_cobro`. Ver `docs/cuentas-cobro.md`.
- `categoria.creada|editada|reordenada|eliminada` (F-CAT-08): los triggers por sentencia de `dominio.categorias` los registran en la
  misma transacción, solo con sesión y **solo ante cambios reales**; la visibilidad por empresa cuenta como edición. Las RPC marcan la
  transacción para que un reordenado emita **un** evento («Reordenó las categorías (N cambios)») y la eliminación no deje un «editada»
  por cada subcategoría que sube. Detalles: «Creó la categoría|subcategoría <ruta>», «Editó la categoría <ruta>», «Eliminó la categoría
  <ruta>: N productos quedaron sin categoría; M subcategorías subieron a raíz». Lo cubre el pgTAP `catalogo_categorias`. Ver `docs/catalogo.md`.
- `producto.categoria_asignada` (F-CAT-08): el trigger `productos_actividad_categoria` lo registra en la misma transacción, solo con
  sesión y ante un cambio real de `categoria_id`; detalle «Asignó la categoría <ruta> al producto <nombre> (SKU …)» o «Quitó la categoría
  del producto <nombre> (SKU …)», sin costo ni precio. La baja de una categoría la cubre `categoria.eliminada` (no genera un evento por
  producto). Lo cubre el pgTAP `catalogo_categorias`. Ver `docs/catalogo.md`.
- `modelo.creado|editado|desactivado|reactivado` y `estado.creado|editado|desactivado|reactivado|reordenado`
  (F-SVC-01, Service técnico): los triggers `registrar_actividad_modelo[_alta]` y `registrar_actividad_estado[_alta]` los
  registran en la misma transacción, solo con sesión (el sembrado no registra) y ante cambios reales; detalle «Creó|Editó|
  Desactivó|Reactivó el modelo <equipo> <modelo>» / «el estado de reparación <nombre>», sin ids. Lo cubre el pgTAP
  `service_catalogos`. Ver `docs/service-tecnico.md`.
- `reparacion.creada|editada` (F-SVC-02, Service técnico): los triggers `registrar_actividad_reparacion_alta` y
  `registrar_actividad_reparacion` los registran en la misma transacción, solo con sesión y ante cambios reales;
  detalle «Creó|Editó la reparación R-000N», con el código visible y nunca ids. Un cambio que solo toca estado,
  entrega o anulación no genera `reparacion.editada` (esos eventos son de F-SVC-03). Lo cubre el pgTAP
  `service_reparaciones`. Ver `docs/service-tecnico.md`.
- `reparacion.estado_cambiado|entregada|anulada` (F-SVC-03, Service técnico): el trigger
  `registrar_actividad_reparacion_estado` los registra en la misma transacción que las RPC
  `cambiar_estado_reparacion`, `registrar_entrega_reparacion` y `anular_reparacion`, solo con sesión. Un único evento
  por operación (la entrega cambia el estado pero solo registra `reparacion.entregada`); elegir el estado actual no
  registra nada. Detalle «Cambió la reparación R-000N de <estado> a <estado>», «Entregó la reparación R-000N
  (<estado>) a <quién>» y «Anuló la reparación R-000N: <motivo>», con nombres y código visible, nunca ids. Lo cubre el
  pgTAP `service_estado_entrega`. Ver `docs/service-tecnico.md`.
- `reparacion.item_agregado` y `reparacion.item_quitado` (F-SVC-06, Service técnico): los triggers
  `reparacion_items_registrar_actividad_alta` y `_baja` los registran en la misma transacción que las RPC
  `agregar_item_reparacion` / `quitar_item_reparacion`, solo con sesión (migraciones y sembrados no registran) y
  ante cada alta/baja real. El detalle nombra el tipo, la descripción y la cantidad del ítem y el código visible de la
  reparación (`R-000N`), nunca ids; el evento lleva la tienda de la reparación. Lo cubre el pgTAP
  `service_items`. Ver `docs/service-items.md`.
- `reparacion.adjunto_agregado` y `reparacion.adjunto_quitado` (F-SVC-20, Service técnico): los registran las RPC
  `registrar_adjunto_reparacion` y `quitar_adjunto_reparacion` en la misma transacción que la fila de
  `dominio.reparacion_adjuntos`. El detalle nombra el archivo y el código visible de la reparación («Agregó la foto
  «frente.png» a la reparación R-000N»), nunca ids; el evento lleva la tienda de la reparación. Lo cubre el pgTAP
  `service_adjuntos`. Ver `docs/service-adjuntos.md`.
- `reparacion.reingreso_garantia` (F-SVC-21, Service técnico): lo registra la RPC `reingresar_por_garantia` en
  la misma transacción que la fila de la reparación nueva y su evento `alta` del historial. El detalle nombra los
  dos códigos visibles («Reingresó por garantía R-0001 como R-0002»), nunca ids; el evento lleva la tienda de
  la reparación original. Lo cubre el pgTAP `service_garantia`. Ver `docs/service-garantia.md`.
  Un reingreso deja **dos** eventos, a propósito: `reparacion.creada` (el trigger de alta de `reparaciones`, porque nace
  una reparación nueva) y `reparacion.reingreso_garantia` (el vínculo con la original).
- `comision.regla_guardada` y `comision.reparto_cambiado` (comisiones de técnicos, lote 100): los registran las RPC `guardar_regla_comision` y
  `guardar_reparto_comision`. Son eventos **neutros** («Cargó una regla de comisión», «Cambió el reparto de comisión de R-0003»): sin técnicos,
  porcentajes, motivo ni valores anterior y nuevo, porque la Actividad se lee con otro permiso que `ver_comisiones`. El antes y el después
  quedan en `dominio.reparacion_comision_historial` (solo con `ver_comisiones`). No son tipos sensibles. Ver `docs/tecnico/service-comisiones.md`.
- `reparacion.enlace_generado` (F-SVC-22, Service técnico): lo registra la RPC `obtener_enlace_consulta` solo cuando
  **crea** el enlace de seguimiento de una reparación (los pedidos siguientes devuelven el mismo token y no registran
  nada), en la misma transacción que la fila de `dominio.reparacion_enlaces_consulta`. El detalle nombra el código
  visible («Generó el enlace de seguimiento de R-0001»), nunca el token ni ids; el evento lleva la tienda de la
  reparación. Lo cubre el pgTAP `service_enlace_consulta`. Ver `docs/service-seguimiento.md`.
- `caja.cerrada` y `caja.reabierta` (Ventas, MSF-349): los registran las RPC `cerrar_caja` y `reabrir_caja` en la misma transacción; las etiquetas en la lista son «Caja cerrada» y «Caja reabierta» y el detalle de la reapertura incluye el motivo y el total y la cantidad de líneas del resumen anterior (que se borra al reabrir). Ver [Cierre de caja (técnico)](tecnico/ventas-cierre-caja.md).
- `reparacion.enlace_regenerado` (Service técnico): lo registra la RPC `regenerar_enlace_consulta` cuando se regenera el enlace de seguimiento; su etiqueta en la lista es «Enlace de consulta regenerado».
- `reparacion.enlace_regenerado` (Service técnico): lo registra la RPC `regenerar_enlace_consulta` cada vez que se
  regenera el enlace de seguimiento (el token anterior deja de funcionar); admite hasta 10 por persona por hora. El detalle nombra el código visible, nunca
  el token; el evento lleva la tienda de la reparación. Lo cubre el pgTAP `service_regenerar_enlace_y_reportes_empresa`.
  Ver `docs/service-seguimiento.md`.
- `reparacion.comprobante_generado` (F-SVC-13, Service técnico): lo registra `private.registrar_actividad` en la
  misma transacción que la RPC `generar_comprobante_reparacion` (solo cuando el comprobante se crea; una repetición
  idempotente no vuelve a registrar). Detalle «Generó la factura <número> de la reparación R-000N», con el código
  visible y nunca ids; lleva la tienda de la reparación. Lo cubre el pgTAP `service_cobro`. Ver
  `docs/service-cobro.md`.
- `reparacion.aviso_solicitado`, `reparacion.aviso_enviado` y `reparacion.aviso_fallido` (F-SVC-14, Service técnico):
  `private.registrar_actividad` registra `aviso_solicitado` en la misma transacción que la RPC
  `avisar_cliente_reparacion` (solo cuando se crea el aviso; una repetición idempotente no vuelve a registrar), y
  `private.cerrar_aviso_reparacion` registra `aviso_enviado` o `aviso_fallido` una sola vez por aviso (el cierre es
  idempotente), con quien pidió el aviso como actor y la tienda de la reparación. El detalle usa el código visible
  (`R-000N`) y el nombre del estado, nunca ids ni el correo del cliente. Lo cubre el pgTAP `service_avisos`. Ver
  `docs/service-avisos.md`.
- `reparacion.aviso_whatsapp_solicitado` (MSF-952, Service técnico): lo registra `private.registrar_actividad` en la
  misma transacción que la RPC `avisar_cliente_whatsapp` (solo cuando se crea el aviso; una repetición idempotente no
  vuelve a registrar). El detalle nombra el código visible (`R-000N`) y el estado avisado, **nunca el número de
  teléfono** del cliente. El cierre del aviso por el flow de WhatsApp reutiliza `reparacion.aviso_enviado` y
  `reparacion.aviso_fallido` (el detalle dice «por WhatsApp»). Lo cubre el pgTAP `service_aviso_whatsapp`. Ver
  `docs/service-avisos.md`.
- `comprobante.impreso` y `comprobante.reimpreso` (F-VTA-21, Ventas): los registra la RPC `registrar_impresion` en
  la misma transacción que la fila de `dominio.comprobante_impresiones`. `impreso` es la primera impresión de un
  tipo de documento de un comprobante («Imprimió la factura 00000001», «Imprimió el remito …») y `reimpreso` cada
  una de las siguientes («Reimprimió la factura …»). Llevan la tienda del comprobante y el actor de la sesión; el
  detalle nombra el documento y el número, nunca ids. Lo cubre el pgTAP `ventas_impresion_marcas`. Ver
  `docs/ventas-impresion.md`.
- `presupuesto.enviado_por_correo` y `presupuesto.envio_fallido` (F-VTA-20, Ventas): los registra
  `private.cerrar_envio_correo` cuando el flow `comprobantes-correo` de Kestra cierra el envío de un presupuesto, con la
  tienda del presupuesto y como actor quien pidió el envío («Envió por correo el presupuesto P-0001 a
  cliente@…», «No se pudo enviar por correo el presupuesto P-0001 a …»). Se registra una vez por envío (el cierre es
  idempotente) y nunca lleva el mensaje del SMTP. Lo cubre el pgTAP `ventas_impresion_presupuesto`. Ver
  `docs/ventas-impresion.md`.
- No se reconstruye el historial anterior a la migración.

## Lectura

- `public.listar_actividad(p_desde, p_hasta, p_empresa, p_actor, p_tipo, p_texto, p_pagina, p_tamano)`:
  `security invoker` (rige la RLS), fechas inclusivas en hora de Buenos Aires, tamaño de página acotado a 1–100,
  texto acotado a 100 caracteres. Devuelve la página y el `total` del filtro.
- `public.opciones_actividad()`: tipos y usuarios presentes, para los filtros (hasta 200 de cada uno).

**Eventos de contexto (MSF-985)**: los tipos que no son un cambio de negocio (`private.tipos_de_contexto_actividad()`,
hoy `usuario.empresa_activa_cambiada`) no ocupan la lista: se filtran en `listar_actividad` y en `exportar_actividad`
salvo que se pidan por tipo. Ver «Eventos de contexto» más abajo.

**Alcance por empresa (MSF-968)**: además de la organización y la sección `actividad`, la lectura exige que el evento no tenga empresa (evento de toda la organización) o que la persona acceda a esa empresa (`private.empresas_de_actividad()`: como `empresas_accesibles()` pero incluyendo las pausadas). Aplica a la política `registro_actividad_select` y a `exportar_actividad`. Quien tiene una sola tienda asignada ya no ve el historial de las demás (Operador y Administración); el Administrador accede a todas las empresas de su organización y sigue viendo todo; el Superadmin ve las empresas de su organización activa (la que tiene seleccionada), no las de otras organizaciones. Los filtros, el contador `total` y la exportación salen del mismo predicado (repetido en la política y en `exportar_actividad`, que no pasa por ella), así que conteos y cursor son coherentes con lo que se ve; el filtro por tienda de una empresa ajena devuelve cero filas. El pgTAP `actividad_por_empresa.test.sql` cubre el aislamiento y fija con una guardia estructural que solo cinco funciones `security definer` leen el registro (`alertar_tope_confirmaciones_newsletter`, `depurar_registro_actividad`, `exportar_actividad`, `historial_comprobante` y `regenerar_enlace_consulta`); una sexta debe aplicar el mismo alcance o justificarse y sumarse a esa lista.

## Datos de ejemplo

`supabase/seed.sql` siembra unos eventos por organización sin historial (solo local, tras `supabase db reset`).
Para sembrar una organización puntual en local/staging, insertar filas en `public.registro_actividad` como
`postgres`; nunca en producción.

## Exportar a CSV (F-AUD-03)

Spec: `specs/20261102-100000-auditoria-avanzada-y-soporte/` (US2, FR-010…FR-013). El botón **Exportar** del
encabezado baja el historial **con los filtros de la pantalla** (período, tienda, usuario, tipo y búsqueda) y la
**empresa activa** de la barra superior, no solo la página que se ve.

- **Quién**: nivel `edicion` en Actividad **y** la acción `exportar` de la matriz (`private.puede_accion('actividad','exportar')`).
  Por defecto es solo el Administrador; el Operador y Administración, que leen la pantalla, no ven el botón y la
  llamada directa devuelve `42501` (CA-AUD-03-2). El spec y el contrato de MSF-170 ya dicen esto (el nivel `edicion` se
  sumó a la acción porque la historia pide que el Operador de solo lectura no exporte).
- **RPC** `public.exportar_actividad(p_desde, p_hasta, p_empresa, p_actor, p_tipo, p_texto, p_corte, p_cursor_creado_en,
  p_cursor_id, p_limite, p_entregadas, p_exportacion, p_con_total)` (migración `20270210110000`, reemplazada por
  `20270214300001`, que elimina la firma de 9 parámetros): mismos filtros, zona horaria (America/Argentina/Buenos_Aires)
  y orden que `listar_actividad`, así que `total` coincide con el «N» del listado (SC-004). Devuelve
  `{ filas, total, tope, recortado, corte, hay_mas, siguiente, exportacion }`. `security definer` (necesita registrar la exportación;
  el spec decía `invoker`) con chequeo explícito de permiso (`coalesce`: un NULL de `nivel_seccion`/`puede_accion` nunca
  deja pasar) y toda lectura acotada a la organización de la sesión. El superadmin en modo soporte resuelve edición y
  `exportar` por esas funciones. `anon` no ejecuta.
- **Lotes por cursor y corte estable**: se pide de a 1.000 filas con un cursor `(creado_en, id)` (`siguiente` de la
  respuesta anterior) y `LIMIT`, sin recalcular el filtro entero en cada lote. El `total` real se calcula solo en la
  primera llamada (`p_con_total`). La primera respuesta trae `corte` (el instante), que el cliente reenvía: el
  historial sigue creciendo mientras se exporta y sin corte las páginas se correrían.
- **Tope de 50.000 filas** por archivo (RF-AUD-03-3, CA-AUD-03-3). Si el filtro da más, **no se descarga nada**: queda un
  aviso persistente (hasta cerrarlo) «El filtro tiene N filas y el máximo por archivo es 50.000… acotá el período o los
  filtros y exportá de nuevo». Si la base no entrega todas las filas (corte antes de tiempo o conteo distinto del total)
  es un **error** con Reintentar y tampoco se descarga: nunca un archivo parcial.
- **CSV** (`lib/exportarActividad.ts` sobre `lib/exportarCsv.ts`): UTF-8 con BOM, separador `;`, fin de línea CRLF,
  columnas **Cuándo, Tipo, Tienda, Detalle, Quién** (las de la tabla), hora de Buenos Aires, celdas que empiezan con
  `= + - @` neutralizadas con apóstrofo, comillas, `;` y saltos de línea escapados (CA-AUD-03-4), y nombre
  `actividad-AAAA-MM-DD.csv`. No lleva los valores antes/después (fuera de alcance del spec).
- **Estados**: «Exportando…» mientras corre; si falla no se descarga nada y se ofrece **Reintentar**; sin filas dice
  «No hay actividad para exportar.» y no baja archivo. Si se cambia la empresa activa a mitad de la exportación, se
  descarta lo traído (nunca se baja un archivo de otra empresa).
- **Constancia y conteo del lado servidor** (migración `20270217900001`, hallazgo de la revisión independiente de MSF-170):
  la constancia `actividad.exportada` se registra en la **primera llamada** de cada exportación («Inició la exportación
  de N registros de la actividad a CSV (filtros: …)», con los filtros en palabras y sin ids y N = el total real; si
  supera el tope se agrega «(supera el tope de 50000)»). Así quedan cubiertos quien pagina y abandona, y el filtro que excede el tope (la primera
  llamada ya entrega hasta 1.000 filas). El cliente genera un id por corrida (`p_exportacion`);
  `private.exportaciones_actividad` (clave `organizacion_id + usuario_id + id`) guarda `entregadas` y `cerrada`. El tope
  de 50.000 se aplica con ese conteo: `p_entregadas` lo manda el cliente y **se ignora** (queda en la firma por
  compatibilidad). El id se cierra al entregar la última fila o llegar al tope; **reutilizar un id cerrado, incluido el
  reintento de la última página, se rechaza** (`22023`, «Esa exportación ya está registrada: iniciá una nueva»). Esto corrige
  el comentario de `20270214300001`, que decía que un reintento «no vuelve a registrar»: lanza `22023`. Un reintento tras
  un fallo del navegador usa un id nuevo y deja otra constancia (preferible a una exportación sin rastro). La constancia
  se escribe al pedir los datos, no al completarse la descarga en el navegador (la base no ve eso). **El tope de 50.000 es de UX; el control real es la constancia.** Quien use un id nuevo en cada
  página deja una constancia por página, así que el rastro queda; además el servidor rechaza (`22023`, «Superaste el
  límite de 60 exportaciones por hora…») la exportación nueva número 61 de una persona en una hora (uso normal: unas pocas).
  Lo que hace el código (migración `20270218300000`): el alta y el conteo del límite por hora se serializan por
  organización y persona con un candado asesor (`pg_advisory_xact_lock`), así que sesiones en paralelo con ids nuevos
  no esquivan el límite de 60. El tope de 50.000 es **por id**: con ids nuevos cada exportación tiene su propia
  constancia y el volumen máximo por persona es 60 exportaciones por hora. Repetir la misma página (mismo id, mismo
  cursor y un límite que no baja) es idempotente: no suma `entregadas`; con un límite menor se cuenta como entrega
  nueva (criterio conservador, no se puede reciclar el crédito). La primera llamada del id **fija los filtros**
  (hash en `private.exportaciones_actividad`) y el **corte**: otro filtro con el mismo id se rechaza (`22023`, «Los
  filtros no coinciden…») y el `p_corte` de las llamadas siguientes se ignora. Cuando el filtro excede el
  tope, la primera llamada ya entregó hasta 1.000 filas que el navegador descarta; por eso la constancia se escribe ahí,
  con el total real. El hook muestra el mensaje propio de cualquier `22023`. Tipo no
  sensible, dado de alta en `tipos_evento_actividad`.
- **Purga**: `private.depurar_registro_actividad` borra además las filas de `private.exportaciones_actividad` con más de
  **30 días** (decisión conservadora: un id viejo ya no se reutiliza; la constancia vive en el historial de 24 meses).
- **Reversión** (migración posterior): `drop function public.exportar_actividad(date, date, uuid, uuid, text, text, timestamptz, timestamptz, uuid, integer, integer, uuid, boolean);`,
  `alter table private.exportaciones_actividad drop column cerrada, drop column entregadas;` (o `drop table` si se retira todo) y `delete from public.tipos_evento_actividad where tipo = 'actividad.exportada';`.
- **E2E del detalle**: `apps/web/e2e/actividad-detalle.e2e.ts` (cambio de rol con Antes/Después y baja real con «—» del lado nuevo). Con sesión: se omite sin `SUPABASE_URL`/`SUPABASE_SERVICE_ROLE_KEY` y el job `application` del CI solo corre `acceso-publico.e2e.ts` (sin kong/postgrest), así que **no está verificado en el CI**: se corre con `pnpm dev:supabase` y `pnpm --filter @platform/web test:e2e actividad-detalle`. El job `e2e-sesion` (`docs/e2e-app.md`) aún no está activo.
- **Pruebas de los límites**: pgTAP `exportar_actividad_limites.test.sql` (clave exacta del candado asesor, reintento de la misma página con límite igual, menor y mayor, filtros y corte fijados, y adopción de filas abiertas sin hash ni corte; la concurrencia real no se simula).
- **Pruebas**: pgTAP `exportar_actividad.test.sql` (incluye abandono, `p_entregadas` falso, filtro de exactamente 50.000 filas e id reutilizado); Vitest `exportarActividadCsv.test.ts`,
  `exportarActividad.test.tsx` (hook), `BotonExportarActividad.test.tsx` y E2E `e2e/actividad-exportar.e2e.ts`
  (CA-AUD-03-1/3/4).

## Orden de compra (MSF-1102)

`orden_compra.proveedor_definido` (no sensible) se registra cuando una orden `emitida` sin proveedor recibe el suyo; su etiqueta es «Proveedor de la orden de compra definido».

`orden_compra.recibida` (no sensible, MSF-1103) se registra una vez por cada orden que pasa a `recibida`, sea por un ingreso de mercadería que la trae o por «Marcar como recibida» (ambos pasan por `private.recibir_orden_compra`); el detalle lleva solo el número de la orden («Recibió la orden 14») y su etiqueta es «Orden de compra recibida». Un rechazo (orden ya recibida, fecha anterior, sin acceso) no deja evento.

## Reversión

En una migración posterior (no en el mismo PR): quitar el trigger `registrar_actividad_membresia` y su
función, restaurar `guardar_matriz_permisos` / `restablecer_matriz_permisos` de
`20261013140000_editar_matriz_permisos.sql`, y luego `opciones_actividad`, `listar_actividad`,
`registrar_actividad` (public y private), `insertar_actividad`, `etiqueta_rol` y la tabla
(exportar el historial antes: la tabla se pierde).

## Repuestos de Service (épica MSF-217)

Agregar o quitar un repuesto sigue registrando `reparacion.item_agregado` / `reparacion.item_quitado` (ver
`docs/service-items.md`); el movimiento de stock asociado queda en el historial de movimientos con origen `service`.
Detalle en `docs/service-repuestos-stock.md` y `docs/service-repuestos-devolucion.md`.

## Etiquetas e importes legibles (MSF-618)

La columna **Tipo** (y el filtro por tipo) muestran la etiqueta de cada tipo de evento, nunca el nombre interno:
«Categoría creada», «Cuenta de cobro creada», «Nota de crédito emitida», «Reparación creada».

- **Mapa** `ETIQUETA_TIPO_ACTIVIDAD` (`apps/web/src/lib/actividad.ts`): trae una etiqueta con tildes para **todos** los
  tipos que emiten las migraciones y el frontend (187 tipos al momento de este cambio). Si una migración agrega un tipo
  nuevo, hay que agregar su etiqueta: lo vigila el test `apps/web/src/lib/actividad.tipos.test.ts`, que recorre las
  migraciones, arma la lista de tipos que se registran y falla si alguno no tiene etiqueta, si sobra alguna o si alguna
  etiqueta conserva el formato interno (con guion bajo).
- **Respaldo**: un tipo que todavía no figure en el mapa se muestra legible igual («Reparación creada» a partir de
  `reparacion.creada`), con el diccionario de palabras de `PALABRA_ACTIVIDAD`.
- **Importes del detalle**: `formatearDetalleActividad` (`apps/web/src/lib/actividad.ts`) da formato argentino a los
  importes al mostrarlos: «Cobro de $ 859.100,00», «Cobro de US$ 100,50», «$ 1.250,50». Sirve para las filas ya
  guardadas y para las nuevas; no toca los números que no son importes ni los importes que ya traen separador de miles.
  La tabla y el **CSV** (FR-012) muestran el mismo texto.
- **De dónde sale la moneda**: la del **importe**, que es la del comprobante que se cobra. `dominio.comprobantes_venta`
  no tiene columna de moneda (sus importes son pesos: F-PRE-03 recalcula a pesos los precios en dólares), así que hoy
  es ARS. El evento `comprobante.cobro_registrado` lo escribe en el detalle («Cobro de ARS 859100 por …», migración
  `20270432000000_cobro_actividad_con_moneda.sql`) y la pantalla muestra la moneda que trae el texto: no la supone.
  La cuenta de cobro dice dónde entra el dinero, no en qué unidad se cobra: una cuenta en dólares no convierte el
  importe. Cuando el comprobante tenga moneda, se lee de ahí y es el único lugar que hay que cambiar.
- **Tipos de la última tanda**: `comprobante.cobro_revertido` («Cobro revertido», lo escribe `revertir_cobro`, migración
  `20270507180100_revertir_cobro.sql`; ver [Cobros por comprobante](cobros-por-comprobante.md)) y
  `clientes.aceptacion_correo_marcada` («Aceptación de correo marcada», lo escribe `marcar_aceptacion_correo_clientes`,
  migración `20270507180300_clientes_id_externo_por_organizacion_y_aceptacion_correo.sql`; ver
  [Correo masivo](correo-masivo.md)). Ambos tienen etiqueta en `ETIQUETA_TIPO_ACTIVIDAD`.
- **Excepciones del formato de importe**: `total_clientes` y `saldo_stock` son conteos o unidades y se muestran crudos
  (`CAMPOS_QUE_NO_SON_IMPORTE`); en `costos_adicionales_canal`, `valor` solo se formatea como moneda cuando el `tipo` del
  mismo registro es `monto` (con `porcentaje` queda crudo).
- **Fuera de alcance**: la descripción de la pantalla (MSF-604) y las filas «Cambio de empresa activa» (MSF-985, que se
  resolvieron en historias propias: ver «Eventos de contexto» más abajo).

## Eventos de contexto: no ocupan la lista (MSF-985)

Seguimiento de MSF-618 (épica MSF-585): cambiar de empresa activa escribía una fila «Cambio de empresa activa» en cada
cambio, y con varias personas alternando entre tiendas el historial se llenaba de filas que no cuentan un cambio de
negocio.

**Decisión**: el evento `usuario.empresa_activa_cambiada` **se sigue registrando** —lo escriben
`public.cambiar_empresa_activa` y `public.usar_todas_las_empresas` en la misma transacción del cambio, y el registro es
inalterable— pero **no aparece en la lista ni en el CSV**, salvo que se pida ese tipo explícitamente (filtro **Tipo**).
La razón de no borrar el evento: la empresa activa decide el rol con el que la persona opera en las secciones por
empresa (ventas, consultas, reportes), así que el cambio es trazabilidad de contexto.

- **Dónde se aplica**: `private.tipos_de_contexto_actividad()` (migración
  `20270507200300_actividad_eventos_de_contexto.sql`) es la única fuente de verdad. `public.listar_actividad` y
  `public.exportar_actividad` filtran con `r.tipo <> all (private.tipos_de_contexto_actividad()) or p_tipo = r.tipo`: el
  contador `total`, el bloque «Actividad reciente» del inicio y el CSV salen con la misma regla que la lista, así que
  pantalla y archivo cuentan lo mismo.
- **Cómo se ven**: con el filtro **Tipo** en «Cambio de empresa activa» (el tipo sigue en las opciones, que se derivan
  del historial) aparecen todas esas filas, con los demás filtros combinados.
- **Lo que no cambia**: el evento se sigue escribiendo en la misma transacción que el cambio de empresa activa, el
  registro sigue siendo inalterable y el detalle del evento se puede abrir como el de cualquier otro.
- **Prueba**: pgTAP `actividad_eventos_contexto.test.sql` (el evento se registra, la lista no lo muestra, se ve si se
  pide por tipo, y el CSV sale con las mismas filas que la pantalla).

## Registro inalterable con antes y después (F-AUD-02)

Spec: `specs/20261102-100000-auditoria-avanzada-y-soporte/` (épica MSF-170, historia MSF-259). Todo en el
esquema **`public`** (plataforma, Principio VII); migraciones aditivas `20270207100001_registro_inalterable_antes_despues.sql`
y `20270207100002_depurar_registro_actividad.sql`.

- **Catálogo de tipos** `public.tipos_evento_actividad` (`tipo`, `sensible`, `descripcion`; RLS: `select` para
  `authenticated`, nada para `anon`, sin escritura desde la app). Son **sensibles**: `usuario.rol_cambiado`,
  `usuario.removido`, `usuario.suspendido`, `usuario.reactivado`, `permisos.matriz_guardada` y
  `permisos.matriz_restablecida`. Un tipo ausente del catálogo es no sensible. Para marcar uno nuevo, agregar la fila
  en una migración.
- **Valores**: `registro_actividad.valor_anterior` / `valor_nuevo` (`jsonb`, objeto `{campo: valor}`, hasta 8 KB cada uno;
  nullable: los eventos viejos y los no sensibles no los tienen).
- **Inalterable**: triggers `before update`, `before delete` y `before truncate` rechazan con `42501` para cualquier rol
  (también el dueño de la tabla) y se revocó `update, delete, truncate`. Únicas excepciones: el borrado en cascada al
  eliminar la organización (solo si la organización ya no existe) y la depuración por retención.
- **Detalle**: `public.obtener_detalle_actividad(p_id)` (security invoker, rige la RLS; 0 filas si no es de la
  organización o sin permiso; sin acceso para `anon`).
- **Matriz de permisos**: `guardar_matriz_permisos` y `restablecer_matriz_permisos` guardan solo lo que cambió, antes y
  después (`{"Operador · stock": "edicion"}` → `{"Operador · stock": "lectura"}`); si hay tantos cambios que no entran
  en 8 KB, el resto se resume en «… otros cambios». El trigger de membresía guarda rol/estado anterior y nuevo.

### Contrato de `registrar_cambio_actividad`

```sql
perform private.registrar_cambio_actividad(
  'usuario.rol_cambiado', 'Cambió el rol de Carla: Consulta → Mostrador',
  jsonb_build_object('rol', 'Consulta'), jsonb_build_object('rol', 'Mostrador'), p_empresa_id);
```

- Misma regla que `registrar_actividad` (organización y actor de la sesión, misma transacción). Con `insertar_cambio_actividad`
  la organización y el actor llegan por parámetro (triggers).
- Si el tipo es **sensible**, ambos valores son obligatorios: alta → anterior `{}`; baja → nuevo `{}`. Sin ellos, o con más
  de 8 KB, `22023` y la operación de origen se revierte.
- `registrar_actividad` / `insertar_actividad` conservan su firma pero **rechazan** (`22023`) los tipos sensibles.
- Los triggers están en **ENABLE ALWAYS** (`20270217900000`): ni `session_replication_role = replica` ni un `disable trigger` desde otro rol (salvo `alter table ... disable trigger` explícito, como hace el fixture de fechas) los saltean. Casos de borde cubiertos en `registro_actividad_bordes.test.sql` (8192/8193 bytes, `TRUNCATE ... CASCADE`, `service_role`).
- Un test que necesite reordenar fechas de eventos debe apagar el trigger `registro_actividad_inalterable_fila` solo
  mientras lo hace (ver `comprobante_estados.test.sql`).

### Depuración por retención

La retención de **24 meses** es una **decisión confirmada** (Nicolás, 2026-11-14), no un supuesto. `private.depurar_registro_actividad(p_hasta default now())` borra los eventos con más de **24 meses** (`p_hasta` nunca pasa de `now()`), deja un evento
`sistema.depurada` («Sistema», sin actor) por organización con la cantidad y es idempotente. Solo la ejecutan
`workers_orquestacion` y `kestra_orquestacion` (el rol con el que corre Kestra). La dispara el flow
`infra/kestra/flows/depuracion-actividad.yml` (todos los días a las 04:00; si la función falla, la ejecución queda en
rojo). El plazo no se edita desde la app. La misma corrida purga las filas de `private.exportaciones_actividad` con más de 30 días.

Reversión: ver el encabezado de cada migración (los eventos escritos se conservan).

## Eventos del resumen semanal (F-REP-08, MSF-265)

- `resumen_semanal.pausado` y `resumen_semanal.reanudado` (etiquetas «Resumen semanal pausado» y «Resumen semanal reanudado»): los registra `configurar_resumen_semanal` en la misma transacción, con el actor de la sesión, **solo ante un cambio real** (repetir el mismo valor no suma otro evento). El detalle es «Pausó|Reanudó el resumen semanal por correo»; no lleva datos del resumen. Lo cubre el pgTAP `resumen_semanal.test.sql`. Ver [Resumen semanal por correo](resumen-semanal-correo.md).

## Eventos del centro de importaciones (F-IMP-01)

`importacion.iniciada`, `importacion.finalizada` e `importacion.cancelada` (no sensibles) los escriben las funciones del proceso masivo en la misma transacción: iniciar, cancelar (una vez por pedido) y cerrar o reconciliar. El detalle trae el nombre del proceso y, al finalizar, las cifras «N correctas y M con error»; nunca referencias, motivos de error ni parámetros. Reversión: `delete from public.tipos_evento_actividad where tipo like 'importacion.%';`.

Las listas de precios (F-PRE-14 y F-CLI-21) registran cinco eventos, todos no sensibles y sin datos de contacto: `lista_precios.creada`, `lista_precios.editada` (porcentaje anterior y nuevo), `lista_precios.archivada`, `lista_precios.restaurada` y `cliente.lista_precio_asignada` (lista anterior y nueva). No figuran entre los seis tipos sensibles del seed de `registro_inalterable.test.sql`, así que no hizo falta tocarlo. Ver [Listas de precios](listas-de-precios.md).

## Importes del antes y después

Los campos de importe (total, importe, monto, precio, costo, saldo, etc.) del detalle de un evento se muestran con formato de moneda. Las filas «Cambio de empresa activa» no ocupan la lista (ver la sección «Eventos de contexto: no ocupan la lista (MSF-985)»).

Los campos con formato de moneda salen de una lista explícita de nombres de columna (importe, monto, total, subtotal, precio, precio_lista, costo, saldo, valor, cobrado, deuda); un campo que solo contiene la palabra (p. ej. `total_items`) no se toca.


> Nota (MSF-1106): el tipo de evento `nombre_compra.creado` («Nombre de compra agregado») se registra al agregar un nombre en «Compra a nombre de» del ingreso de mercadería; no es sensible y no lleva empresa.

> Nota (MSF-1131): `publicacion_control.exportada` y `publicacion_control.importada` (control de publicaciones) están en el catálogo `tipos_evento_actividad`, no son sensibles, llevan solo conteos y tienen etiqueta en `ETIQUETA_TIPO_ACTIVIDAD`. Los emite `exportar_publicaciones_control` (uno por lote, con el conteo de sus filas) e `importar_publicaciones_control` (uno por tanda); ver `docs/control-publicaciones.md`.

> Nota (MSF-1134): `producto_escalas.guardado` («Cambió las escalas por cantidad de un producto») y `producto_escalas.conversion_resumen` («Convirtió precios por escala en descuentos por cantidad») están en el catálogo `tipos_evento_actividad`, no son sensibles, llevan solo conteos y tienen etiqueta en `ETIQUETA_TIPO_ACTIVIDAD`. Los emiten `guardar_escalas_producto`, `guardar_precios_escala` (ahora convertidora) y la conversión inicial de x5/x10/x50; ver `docs/precios.md`.

> Nota (MSF-1079): `descuento_total.guardado` («Descuento por total de la compra guardado») está en el catálogo `tipos_evento_actividad`, no es sensible y tiene etiqueta en `ETIQUETA_TIPO_ACTIVIDAD`. Lo emite `guardar_descuento_total` (una vez por guardado real, con la tienda, el estado del interruptor y la cantidad de tramos); nunca lleva importes ni porcentajes. Ver `docs/precios.md`.

> Nota (MSF-1125): `envio_moto.item_cerrado` («Producto de un envío por moto cerrado») y `envio_moto.item_agregado` («Producto traído por el cliente anotado en un envío por moto») tienen etiqueta en `ETIQUETA_TIPO_ACTIVIDAD` (`apps/web/src/lib/actividad.ts`). No están en el catálogo `tipos_evento_actividad` porque no son sensibles: llevan producto, cantidad, mensajero y resultado, nunca el cliente escrito a mano. Ver [Ventas › Motos](ventas-motos.md).
