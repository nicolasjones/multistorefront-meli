# Tasks: Descuentos a la vista y pedido simple (MSF-1083)

**Spec**: [`spec.md`](./spec.md) · **Plan**: [`plan.md`](./plan.md)
**Formato**: tabla `| Tarea | Descripción | Estado |` (`T### [P] [Historia] descripción (RF/CA)`). Las marcas de cada historia las escribe el orquestador en su side-car `tasks/<HISTORIA>.md` (no se edita este archivo en los PR de historia); `pnpm tareas:consolidar` las vuelca al cerrar la spec y `pnpm tareas:check` falla si queda una tarea abierta de una historia cerrada. Ninguna tarea se deja abierta con una nota de desvío: o se hace o se cierra con seguimiento trazado.
**Unidades de entrega**: **cada historia es un PR independiente**, en este orden: F-TDA-29, F-TDA-31, F-TDA-30 (requiere CE-1) y F-CLI-22, con `/clear` entre una y otra; cada fase termina en un Checkpoint. Todo lo nuevo nace detrás de una bandera apagada, así que cada PR puede mergearse solo.
**Validación por fase**: `verificar-migraciones --estricto`, `pnpm der:check specs/MSF-1083-descuentos-en-la-tienda/spec.md`, `pnpm matriz:check`, `pnpm prototipo:check`, `pnpm ui:empresas:check`, `pnpm estilos:check`, `pnpm tareas:check`, `pnpm docs:check`, `pnpm lint`, `pnpm build` y `pnpm test`. Esquema re-verificado (Principio VII). **Bandera**: cada pgTAP fija las banderas en ambos sentidos; cada E2E usa `fijarBandera` (service-role solo en el setup) y la restaura en el `finally`.

## Matriz de trazabilidad

| Historia | US | RF / CA dueños | Tareas |
|---|---|---|---|
| F-TDA-29 | US1 | RF-TDA-29-1…9, CA-TDA-29-1…8, CA-DT-1/2 (tabla, ficha) | T001–T014 |
| F-TDA-31 | US3 | RF-TDA-31-1…5, CA-TDA-31-1…5 | T015–T022 |
| F-TDA-30 | US2 | RF-TDA-30-1…7, CA-TDA-30-1…8, CA-DT-1/2 (precio, lista, motor) | T023–T037 |
| F-CLI-22 | US4 | RF-CLI-22-1…6, CA-CLI-22-1…6, CA-DT-1/2 (oferta, funciones de servicio) | T038–T051 |
| Cierre | — | seguridad, docs, roadmap | T052–T055 |

## Fase 1: F-TDA-29 · Ficha con descuentos por cantidad y elección de unidades (US1) — un PR

| Tarea | Descripción | Estado |
|---|---|---|
| T001 | [F-TDA-29] Inventario con `grep` sobre `origin/dokploy`: última versión vigente de cada función del ciclo del borrador (`catalogo_vivo`, `validar_catalogo_tienda`, `detalle_cambios_tienda`, `guardar_borrador_tienda`, `publicar_tienda`, `restaurar_version_tienda`, `instantanea_tienda`), de `precio_referencia_pedido`, `descuento_escala_aplicable`, `precio_final_publico_cantidad`, `precio_con_iva_visible` y de `conjuntos_exportacion_total`; máxima real de migraciones y renumeración de la ventana `20270622…`; re-verificar la lista de tests del plan | Pendiente |
| T002 | [F-TDA-29] pgTAP primero `tienda_descuentos_vista.test.sql`: sin fila = los dos encendidos; guardar en el borrador no cambia lo publicado; publicar lo aplica y descartar lo vuelve; clave ajena o no booleana → `22023` sin escribir; usuario sin edición en `empresas` o de otra organización/tienda → `42501`; `insert`/`update` directo como `authenticated` falla; `anon` sin acceso; tabla en la exportación total; restaurar una versión repone los interruptores (CA-TDA-29-6, 29-7, CA-DT-1, CA-DT-2) | Pendiente |
| T003 | [F-TDA-29] pgTAP primero `tienda_descuentos_ficha.test.sql` (bandera en ambos sentidos): escalas de 5 u./5 % y 10 u./10 % sobre $ 5.000 con sus precios c/u; visitante vs cuenta con lista −20 % vs cuenta mayorista; interruptor apagado, bandera apagada, sin escalas y producto oculto/ajeno/inexistente con **respuesta idéntica**; claves exactas sin costo ni máximo; tope de 12 escalas; `hay_monto` sin montos; cupo de 60 por minuto (la 61.ª da `limite`) y otro visitante no afectado (CA-TDA-29-1, 29-2, 29-4, 29-5, CA-DT-1) | Pendiente |
| T004 | [F-TDA-29] Migración `20270622000000_tienda_descuentos_ficha.sql`: bandera apagada, tabla con RLS y grants (incl. `service_role`), filas de exportación, `descuentos_vista`, `listar_descuentos_vista_tienda`, ciclo del borrador con la clave `descuentos` (cada función desde su última versión vigente), `limite_descuentos_por_minuto`, `precio_tienda_linea` sin total, `descuentos_ficha_por_dominio` (cupo antes de leer, `search_path = ''`, `revoke … from public, anon` + `grant … to anon, authenticated` justificado); reversión en el encabezado (RF-TDA-29-4…9) | Pendiente |
| T005 | [F-TDA-29] Actualizar las dos listas cerradas de `anon` (`lote42_superficie_global_seguridad.test.sql:20-30`, `seguridad_global_higiene_base.test.sql:26-36`) con `descuentos_ficha_por_dominio`; test de catálogo: las funciones `private` nuevas no son ejecutables por ningún rol de la API (CA-DT-1) | Pendiente |
| T006 | [F-TDA-29] Vitest primero de `lib/tiendaDescuentos.ts` (lectura de la RPC, caché por host y producto, error → sin cuadro) y de `useListaPedido.agregar(productoId, cantidad)` (suma la cantidad, topes de 9.999 y 50 líneas con sus avisos) (RF-TDA-29-3) | Pendiente |
| T007 | [F-TDA-29] Vitest primero de la ficha: cuadro con filas y fila resaltada según la cantidad, celular sin frase y con «· N u.», frase solo con `hay_monto`, cuadro ausente con cada caso apagado, tabla «Tus precios por cantidad» reemplazada solo con el cuadro, «−»/«+» (mínimo 1, máximo 9.999), botón «Agregar al pedido · $ …» que suma esa cantidad, cambio de tienda/dominio sin mezclar datos, axe a 320/768/1440 px (CA-TDA-29-1…4) | Pendiente |
| T008 | [F-TDA-29] Ficha: `CuadroDescuentos.tsx`, selector de cantidad y «Agregar al pedido · $ …» en `BotonAgregarALista`, `PreciosCliente` condicionado al cuadro, `rutas/producto.tsx`; `MiniaturaProducto` no aplica (la ficha ya tiene su galería) (RF-TDA-29-1…3, 29-6) | Pendiente |
| T009 | [F-TDA-29] Vitest primero de la tarjeta «Descuentos a la vista»: dos interruptores, «Guardar y publicar» y «Descartar» los incluyen, resumen de cambios, solo con edición, **cambiar la empresa activa con cambios sin guardar** avisa, recarga los interruptores de la nueva tienda y no guarda nada de la anterior (CA-TDA-29-6, 29-8) | Pendiente |
| T010 | [F-TDA-29] Tarjeta: `TarjetaDescuentosVista.tsx` en `pestanas/catalogo.tsx`, `lib/tiendaBorrador.ts` (clave `descuentos` del área `catalogo`), `useCatalogoTienda`; invalidar y recargar el borrador al cambiar de empresa (RF-TDA-29-7) | Pendiente |
| T011 | [F-TDA-29] Actualizar los tests existentes del plan afectados por texto o estructura (`BotonAgregarALista.test.tsx`, `FichaProducto.test.tsx:400,407`, `ficha-precios-cliente.test.tsx`, `e2e/tienda-lista-pedido.e2e.ts` en «Agregar a la lista»; confirmar que Favoritos no cambia) | Pendiente |
| T012 | [F-TDA-29] E2E `tienda-descuentos-ficha.e2e.ts`: administrador apaga/enciende cada interruptor y publica; visitante ve el cuadro en escritorio y celular, elige 7 unidades, agrega y ve la lista con 7; con interruptor o bandera apagados no hay cuadro (CA-TDA-29-1, 29-3, 29-6) | Pendiente |
| T013 | [F-TDA-29] Documentación: ayuda de la tarjeta y de la ficha, `manualPorDestino.ts`, `docs/tienda-compra-y-cuentas.md`, `docs/tiendas-online.md`, `docs/precios-escalas.md`, `docs/deployment.md` (encender y apagar `tienda_descuentos_a_la_vista` por SQL, entorno por entorno), capturas con `pnpm docs:capturas`, fila de `docs/roadmap-template.md` | Pendiente |
| T014 | [F-TDA-29] Guardas de la fase (lista de «Validación por fase») — evidencia: salida | Pendiente |

**Checkpoint F-TDA-29**: historia entregada y verificada; la ficha no cambia mientras la bandera siga apagada. Mergear su PR con `scripts/merge-con-revisiones.sh` antes de seguir.

## Fase 2: F-TDA-31 · Un solo botón «Enviar pedido» (US3) — un PR

| Tarea | Descripción | Estado |
|---|---|---|
| T015 | [F-TDA-31] Inventario exhaustivo con `grep` de los textos y componentes del pedido (lista del plan: `rutas/lista.test.tsx`, `DialogoPresupuesto.test.tsx`, `ConfirmacionPedido.test.tsx`, `FormularioPedido`, `e2e/tienda-lista-pedido.e2e.ts`, `e2e/tienda-presupuesto.e2e.ts`) y de cuántos son de Favoritos o Mi cuenta (no cambian) | Pendiente |
| T016 | [F-TDA-31] Vitest primero (`rutas/lista.test.tsx` y `DialogoPresupuesto.test.tsx`): un solo botón; visitante valida y abre «¿Enviamos tu pedido?» con «N productos · total $ X. No se cobra nada.»; «Volver a mi lista» no envía; «Sí, enviar» envía **una** consulta (doble clic y reintento con la misma clave); con cuenta cotiza, muestra el detalle y crea el presupuesto; `limite_cuenta` ofrece «Enviar como consulta»; lista vacía no abre nada; producto no disponible se saca y avisa (CA-TDA-31-1…4) | Pendiente |
| T017 | [F-TDA-31] `FormularioPedido` (un botón y las dos notas), `PantallaLista` (sin `pedirPresupuesto`, un diálogo), `DialogoPresupuesto` («¿Enviamos tu pedido?», «Volver a mi lista», «Sí, enviar», «Enviar como consulta» ante el tope) y `ConfirmacionPedido` (RF-TDA-31-1…5) | Pendiente |
| T018 | [F-TDA-31] Actualizar los tests existentes de la lista de T015 (textos y estructura) sin bajar su cobertura | Pendiente |
| T019 | [F-TDA-31] Vitest de recarga: recargar la página conserva la lista y no reenvía; la tienda pública no tiene selector de empresa (CA-TDA-31-5) | Pendiente |
| T020 | [F-TDA-31] E2E `tienda-pedido-simple.e2e.ts`: visitante envía con un botón y ve «Recibimos tu pedido»; cuenta envía y ve «Pedimos tu presupuesto Nº …» en «Mi cuenta» (CA-TDA-31-2, 31-3) | Pendiente |
| T021 | [F-TDA-31] Documentación: ayuda y manual del pedido, `docs/tienda-compra-y-cuentas.md`, capturas, fila del roadmap; los pasos `lista → confirmar → enviado → cuenta` en `docs/tienda-compra-y-cuentas.md` para MSF-1096 | Pendiente |
| T022 | [F-TDA-31] Guardas de la fase — evidencia: salida | Pendiente |

**Checkpoint F-TDA-31**: historia entregada y verificada; sin migración. Mergear su PR antes de seguir.

## Fase 3: F-TDA-30 · Barra de próximo descuento y descuentos en «Mi lista» (US2) — un PR

| Tarea | Descripción | Estado |
|---|---|---|
| T023 | [F-TDA-30] **Condición de entrada CE-1**: verificar con `grep` sobre `origin/dokploy` que MSF-1078 F-PRE-22 y F-PRE-23 están mergeadas y que cada función citada (`tramo_descuento_total`, `descuento_total_aplicable`, `total_referencia_comprobante`, `precio_linea_venta_calculo(… p_total_referencia)`, bandera `descuento_total`) existe con esa firma; si no, **no empezar** (`sdlc pendiente`) | Pendiente |
| T024 | [F-TDA-30] Inventario con `grep` de la última versión vigente de `lista_pedido_por_dominio`, `crear_consulta_pedido`, `enviar_lista_pedido`, `motor_presupuesto_tienda`, `crear_presupuesto_tienda`, la primitiva por línea de `total_referencia_comprobante` y los tests del plan (claves exactas, motor de reemplazo, prefijo `^(precio\|motor)_`); renumerar la migración sobre la máxima real | Pendiente |
| T025 | [F-TDA-30] pgTAP primero `tienda_precio_linea.test.sql` (banderas en ambos sentidos): paridad bit a bit con `precio_referencia_pedido` con total nulo, `descuento_total` apagada, tienda apagada, sin tramos o sin tramo alcanzado; matriz cantidad × monto × tope × promoción con los números de CA-TDA-30-1; empate con promoción; máximo 0 %; sin sumar; `tope_pct` solo si frenó (CA-TDA-30-1, 30-3, 30-5) | Pendiente |
| T026 | [F-TDA-30] pgTAP primero `tienda_lista_descuentos.test.sql`: claves siempre presentes (con todo apagado van en `null`), barra y marcas con los números de CA-TDA-30-2, interruptores de barra y cantidad, IVA incluido o no, Subtotal − Descuentos = Total = `total_referencia`, 50 líneas y 9.999 unidades sin desborde, total fuera de rango → `invalido`, cupo y respuesta sin costo, cotización ni lista de nadie; un total/%/tramo inyectado en los ítems se ignora (CA-TDA-30-2…8) | Pendiente |
| T027 | [F-TDA-30] pgTAP primero `tienda_consulta_presupuesto_descuento.test.sql`: la consulta guarda el mismo precio que ve la lista; cotización y alta usan el mismo tramo y guardan el snapshot de MSF-1078 (líneas y encabezado); respuestas de `cotizar`/`crear` sin claves nuevas; catálogo de privilegios (`p_total_referencia` solo en `private`, `motor_presupuesto_tienda` recreado sin `execute`) (CA-TDA-30-4, 30-7, CA-DT-1, CA-DT-2) | Pendiente |
| T028 | [F-TDA-30] Migración `20270622000100_tienda_descuentos_lista.sql`: `total_referencia_tienda`, `resumen_descuento_monto`, `precio_tienda_linea` con total, recreación de `lista_pedido_por_dominio`, `crear_consulta_pedido` (mismo total), `motor_presupuesto_tienda` (`drop` + recreación + `revoke` por firma) y `crear_presupuesto_tienda` (snapshot); cada una desde su última versión vigente; reversión en el encabezado (RF-TDA-30-1…7) | Pendiente |
| T029 | [F-TDA-30] Actualizar los tests existentes del plan: claves exactas en `tienda_lista_pedido.test.sql:375-380` y `tienda_lista_pedido_lista_precios.test.sql:206-210`, motor de reemplazo de `tienda_presupuesto_cliente.test.sql:1026-1030`, y reemplazar el test de MSF-1078 que prohíbe datos del descuento en la tienda por la lista permitida (CE-2) | Pendiente |
| T030 | [F-TDA-30] Vitest primero de la lista: por línea bruto/neto y etiqueta («Caja −10 %», «Por monto −5 %»), notas del tope y «Producto en oferta: no suma descuento», barra con cada mensaje y marcas resaltadas, resumen Subtotal/Descuentos/Total, interruptores (barra, cantidad) y bandera apagada sin elementos nuevos, «(con IVA)» con precios sin IVA, axe a 320/768/1440 px (CA-TDA-30-2…6) | Pendiente |
| T031 | [F-TDA-30] UI: `lib/tiendaPedido.ts` (mapeo), `LineaLista` (con `MiniaturaProducto`), `BarraDescuento.tsx`, `ResumenLista.tsx` y `PantallaLista`; la pantalla solo muestra lo que devolvió el servidor (RF-TDA-30-3, 30-4) | Pendiente |
| T032 | [F-TDA-30] Actualizar los tests existentes de `rutas/lista.test.tsx:168` y `e2e/tienda-lista-pedido.e2e.ts:164` («Total de referencia» → «Total») y las del plan que cambien por la estructura | Pendiente |
| T033 | [F-TDA-30] Vitest de cambio de tienda/dominio: precios y marcas de una tienda no se mezclan con los de otra; revalidar al cambiar cantidades recalcula todas las líneas (CA-TDA-30-8) | Pendiente |
| T034 | [F-TDA-30] E2E `tienda-descuentos-lista.e2e.ts` (`fijarBandera` de `descuento_total` y `tienda_descuentos_a_la_vista`): cargar tramos por SQL de servicio en el setup, armar una lista que cruce un tramo y ver barra, etiqueta y resumen; enviar como visitante y como cuenta y ver el mismo precio en la consulta y el presupuesto del panel (CA-TDA-30-1, 30-2, 30-4) | Pendiente |
| T035 | [F-TDA-30] Documentación: «qué descuento rige en la tienda» en `docs/precios.md`, `docs/proteccion-margen.md` (nuevo consumidor del tope), ayuda, manual, capturas, fila del roadmap | Pendiente |
| T036 | [F-TDA-30] `docs/deployment.md`: orden de encendido por entorno (`descuento_total`, luego `tienda_descuentos_a_la_vista`), cómo apagar y qué ve la tienda en cada combinación | Pendiente |
| T037 | [F-TDA-30] Guardas de la fase — evidencia: salida | Pendiente |

**Checkpoint F-TDA-30**: historia entregada y verificada; el monto sigue sin regir hasta encender `descuento_total`. Mergear su PR antes de seguir.

## Fase 4: F-CLI-22 · Crear la cuenta después de enviar el pedido (US4) — un PR

| Tarea | Descripción | Estado |
|---|---|---|
| T038 | [F-CLI-22] **Condición CE-4**: dejar anotado en el PR que el dueño confirmó D14 y D16 y el texto de privacidad antes de encender la bandera en un entorno (la bandera nace apagada; esta tarea no bloquea el merge) | Pendiente |
| T039 | [F-CLI-22] Inventario con `grep` de `enviar_lista_pedido`, `crear_consulta_pedido`, `cuentas_cliente`, `vincular_cuenta_cliente`, `cuenta_cliente_para_recuperar`, la creación de clientes (numeración, tipo) y `clientes_empresas`; evento de Actividad y seed de `registro_inalterable.test.sql`; máxima real de migraciones | Pendiente |
| T040 | [F-CLI-22] pgTAP primero `tienda_cuenta_desde_pedido.test.sql` (bandera en ambos sentidos): oferta solo con bandera, visitante y correo válido; un uso, vence a los 30 min, `clave_envio` ajena/de otra tienda sin efecto; cliente existente o correo de Auth → no crea; cuenta activa → marca para recuperación; cliente creado minorista, habilitado solo en esa tienda, sin lista ni descuento, origen `pedido` con aceptación fechada, consulta vinculada; máximo un correo por correo y tienda cada 24 h; `enviar_lista_pedido` conserva su respuesta `{estado:'ok'}`; Actividad sin correo ni nombre; `service_role` solo ejecuta las funciones de servicio; RLS sin política para `authenticated`; exportación total (CA-CLI-22-2…5, CA-DT-1, CA-DT-2) | Pendiente |
| T041 | [F-CLI-22] Migración `20270622000200_tienda_cuenta_desde_pedido.sql`: bandera apagada, tabla con RLS y grants, columnas con `check`, `registrar_oferta_cuenta`, recreación de `enviar_lista_pedido` desde `20270507300300`, `preparar_cuenta_desde_pedido`, `crear_cuenta_desde_pedido`, `capacidades_pedido_por_dominio`, evento de Actividad; filas de exportación (tabla y columnas); reversión en el encabezado (RF-CLI-22-2, 22-4, 22-5) | Pendiente |
| T042 | [F-CLI-22] Actualizar la lista cerrada de `anon` con `capacidades_pedido_por_dominio` (`lote42_superficie_global_seguridad.test.sql:20-30`, `seguridad_global_higiene_base.test.sql:26-36`) y el seed de Actividad | Pendiente |
| T043 | [F-CLI-22] Test primero `supabase/functions/crear-cuenta-tienda/handler.test.ts`: respuesta idéntica con y sin cliente, con bandera apagada y con oferta vencida; ignora campos extra (correo, nombre); entrada malformada → 400; limpia el usuario de Auth si falla la base; no loguea correo ni nombre; envía recuperación solo con cuenta activa (CA-CLI-22-3, 22-5, 22-6) | Pendiente |
| T044 | [F-CLI-22] Edge Function `crear-cuenta-tienda` (`handler.ts`, `index.ts`), `package.json` (`test:edge:crear-cuenta-tienda` y la cadena de `test:web`), sin tocar `enable_signup` (RF-CLI-22-3) | Pendiente |
| T045 | [F-CLI-22] Vitest primero de la oferta: aparece solo con bandera, visitante y correo; «Crear mi cuenta» llama a la función y muestra «Te mandamos un correo para elegir tu contraseña.» y «Cerrar»; «No, gracias» termina; un error no rompe la confirmación (CA-CLI-22-1, 22-6) | Pendiente |
| T046 | [F-CLI-22] `OfertaCuenta.tsx` en `ConfirmacionPedido`, `lib/tiendaCuentaPedido.ts` y la lectura de `capacidades_pedido_por_dominio` (RF-CLI-22-1) | Pendiente |
| T047 | [F-CLI-22] Vitest de opiniones: una cuenta de origen `pedido` publica una opinión que queda **pendiente de moderación** (D18) (CA-CLI-22-6) | Pendiente |
| T048 | [F-CLI-22] E2E `tienda-cuenta-desde-pedido.e2e.ts` (`fijarBandera` de `tienda_cuenta_desde_pedido`): visitante con correo envía, crea la cuenta, recibe el correo en el buzón de pruebas, define la contraseña e ingresa y ve su pedido; con teléfono no hay oferta (CA-CLI-22-1, 22-2) | Pendiente |
| T049 | [F-CLI-22] Documentación: `docs/tecnico/acceso.md` (registro propio acotado, sin `enable_signup`), `docs/tecnico/api.md`, `docs/funciones-edge-endurecimiento.md`, `docs/seguridad-tienda-compra-y-cuentas.md`, `docs/producto/cuenta-web-cliente.md`, `docs/deployment.md` (bandera), ayuda, manual, capturas, fila del roadmap | Pendiente |
| T050 | [F-CLI-22] Revisión de seguridad específica de la historia (enumeración, abuso de correo, datos personales, `service_role`) — evidencia: comentario `REVISIÓN SEGURIDAD · APROBADO` | Pendiente |
| T051 | [F-CLI-22] Guardas de la fase — evidencia: salida | Pendiente |

**Checkpoint F-CLI-22**: historia entregada y verificada; la cuenta por pedido sigue apagada hasta encender `tienda_cuenta_desde_pedido` por SQL.

## Fase 5: Cierre

| Tarea | Descripción | Estado |
|---|---|---|
| T052 | Revisión de seguridad de la épica completa sobre el SHA final (ficha anónima, lista, oferta, Edge Function, RLS, `search_path`, listas de `anon`, ningún costo ni dato de otro cliente) — evidencia: comentario `REVISIÓN SEGURIDAD · APROBADO` | Pendiente |
| T053 | `pnpm tareas:consolidar`, `pnpm tareas:check`, fila de `docs/roadmap-template.md` a «Implementado» con el link a la spec y `pnpm docs:check` | Pendiente |
| T054 | Verificación en desarrollo con las dos banderas encendidas: ficha, Mi lista con barra, pedido como visitante y con cuenta, creación de cuenta — evidencia: capturas | Pendiente |
| T055 | Avisar a MSF-1096 los pasos del pedido definidos (D20) con `sdlc progreso` | Pendiente |
