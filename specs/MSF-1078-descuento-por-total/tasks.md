# Tasks: Descuento por total de la compra (MSF-1078)

**Spec**: [`spec.md`](./spec.md) · **Plan**: [`plan.md`](./plan.md)
**Formato**: tabla `| Tarea | Descripción | Estado |` (`T### [P] [Historia] descripción (RF/CA)`). Las marcas de cada historia las escribe el orquestador en su side-car `tasks/<HISTORIA>.md` (no se edita este archivo en los PR de historia); `pnpm tareas:consolidar` las vuelca al cerrar la spec y ninguna queda abierta (regla del repo). **TDD: en cada historia el test va antes que el código que lo hace pasar.**
**Unidades de entrega**: **cada historia es un PR independiente** (F-PRE-22, F-PRE-23, F-PRE-24 y F-PRE-25), con `/clear` entre una y otra; cada fase termina en un Checkpoint. Todas pueden mergearse solas: el descuento queda detrás de la bandera `descuento_total`, que enciende F-PRE-25.
**Validación por fase**: `verificar-migraciones --estricto`, `pnpm der:check`, `pnpm matriz:check`, `pnpm prototipo:check`, `pnpm ui:empresas:check`, `pnpm estilos:check`, `pnpm tareas:check`, `pnpm docs:check`, `pnpm lint`, `pnpm build` y `pnpm test`. Esquema re-verificado (Principio VII).

## Matriz de trazabilidad

| Tracker | Historia | US | RF / CA dueños | Tareas |
|---|---|---|---|---|
| MSF-1079 | F-PRE-22 | US1 | RF-PRE-22-1…9, CA-PRE-22-1…8, RF-DT-2 (tablas), CA-DT-2 | T001–T009 |
| MSF-1080 | F-PRE-23 | US2 | RF-PRE-23-1…11, CA-PRE-23-1…11, RF-DT-1, RF-DT-2 (columnas y funciones), CA-DT-1 | T010–T021 |
| MSF-1081 | F-PRE-24 | US3 | RF-PRE-24-1…5, CA-PRE-24-1…6 | T022–T028 |
| MSF-1082 | F-PRE-25 | US4 | RF-PRE-25-1…5, CA-PRE-25-1…4 | T029–T035 |
| — | Cierre | — | docs, roadmap, seguridad, maqueta | T036–T038 |

## Fase 1: F-PRE-22 · Tramos por tienda, editables y activables (US1, MSF-1079) — un PR

| Tarea | Descripción | Estado |
|---|---|---|
| T001 | [F-PRE-22] Tests pgTAP primero `descuento_total_tramos.test.sql`: validaciones de D2 y D30, guardado y relectura ordenada, otra tienda sin verlos, apagado y sin tramos por defecto (sin montos cargados por la migración), vendedor con `edicion` no administrador → `42501`, administrador de otra organización o sin acceso a la tienda → igual que un id inexistente, `lectura` sin escritura, **`insert`/`update` directo como `authenticated` falla**, primer guardado con versión nula y segundo simultáneo → `40001`, choque de clave → `40001` (no `23505`), cualquier cambio mueve `updated_at`, idempotencia, **evento `descuento_total.guardado` sin importes ni porcentajes**, `anon` sin ejecución, exportación de las dos tablas (CA-PRE-22-1…6, 22-8, CA-DT-2) | Pendiente |
| T002 | [F-PRE-22] Migración `…_descuento_total_tramos.sql`: las dos tablas, RLS, grants (incl. `service_role`), filas de `exportacion_total_columnas` de las dos tablas, tipo de evento declarado en el seed de `registro_inalterable.test.sql`, RPC `obtener_descuento_total` y `guardar_descuento_total` con D3, D22 y `revoke … from public, anon` / `grant execute … to authenticated`; reversión en el encabezado; renumerar sobre `origin/dokploy` (RF-PRE-22-1…6, 22-8, RF-DT-2) | Pendiente |
| T003 | [F-PRE-22] Vitest primero de `lib/ventas/descuentoTotal.ts`: validación espejo (D2), traducción de errores, mapeo de la RPC y cola de guardados serializados con la versión devuelta (RF-PRE-22-2, 22-3, 22-5) | Pendiente |
| T004 | [F-PRE-22] Pestaña «Descuentos por monto» (`DescuentosMontoTab.tsx`) registrada en «Configuración de ventas»: tarjeta del interruptor, tarjeta «Tramos», tabla, «Quitar», «+ Agregar tramo», texto vacío, avisos de D14, autoguardado serializado de D13/D22, solo lectura sin controles y nota de ayuda de que el interruptor rige al encenderse la bandera (D21); `pnpm prototipo:inventario` y matriz (RF-PRE-22-7) | Pendiente |
| T005 | [P] [F-PRE-22] Vitest de la pestaña: alta, edición, quitar, interruptor, fila incompleta que no se guarda, errores, desenfoque con guardado en vuelo sin `40001` falso, `40001` real con recarga, solo `lectura` (CA-PRE-22-1…6) | Pendiente |
| T006 | [F-PRE-22] `pages/ventas/configuracion/index.tsx`: el selector vuelve a la empresa activa cuando esta cambia (D28) y test que lo cubre para todas las pestañas; test de la pestaña que cambia la empresa (selector y barra superior) con filas sin guardar y un aviso abierto: recarga, descarta y no guarda datos de la tienda anterior (RF-PRE-22-9, CA-PRE-22-7) | Pendiente |
| T007 | [F-PRE-22] E2E Playwright: cargar dos tramos, recargar y verlos; encender y apagar; ver la otra tienda vacía | Pendiente |
| T008 | [F-PRE-22] Documentación: ayuda de la pestaña, `manualPorDestino.ts`, `docs/precios.md`, `pnpm docs:capturas`, fila de `docs/roadmap-template.md` | Pendiente |
| T009 | [F-PRE-22] Guardas de la fase (lista de «Validación por fase») — evidencia: salida | Pendiente |

**Checkpoint F-PRE-22**: historia entregada y verificada; no cambia ningún precio. Mergear su PR con `scripts/merge-con-revisiones.sh` antes de seguir.

## Fase 2: F-PRE-23 · Aplicar el descuento por total en la venta (US2, MSF-1080) — un PR

| Tarea | Descripción | Estado |
|---|---|---|
| T010 | [F-PRE-23] Inventario con `grep` sobre `origin/dokploy` de la **última versión vigente** de cada función del plan (motor, `guardar_lineas_comprobante`, `obtener_comprobante`, `lineas_con_promocion_desactualizada` y sus llamadores) y de `private.descuento_con_tope`; anotarlo en el encabezado de la migración | Pendiente |
| T011 | [F-PRE-23] Tests pgTAP primero `descuento_total_motor.test.sql`: paridad bit a bit (bandera apagada, tienda apagada, sin tramos, sin tramo alcanzado, total `null`), borde del tramo, IVA mixto y exentos, USD, precio propio, tope 3 % con rige 8 %, máximo 0 %, no redistribuir (CA-PRE-23-9), líneas manuales y precio manual no autorizado que falla antes de contarse, snapshot y nulos del encabezado (CA-PRE-23-11), total o % inyectado en el `jsonb` ignorado, exportación de las cinco columnas, tienda y presupuesto de la tienda intactos (CA-PRE-23-1…5, 23-8, 23-9, 23-11) | Pendiente |
| T012 | [F-PRE-23] Tests pgTAP primero `descuento_total_guarda.test.sql`: salida por `origen_presupuesto_id`, chequeo del tramo antes de las otras salidas con las banderas de promociones y listas apagadas, cambio de tramo (`PT412`, `descuento_total`), bajada del máximo (`PT412`, `descuento_maximo`), sin falsos positivos con tramo ganador (CA-PRE-23-10) | Pendiente |
| T013 | [F-PRE-23] Test de catálogo primero (falla hasta T014): las firmas de `guardar_lineas_comprobante`, `copiar_presupuesto` y las RPC públicas no tienen parámetros de total, % ni tramo; `anon`, `authenticated` y `service_role` sin `execute` sobre las funciones `private` nuevas y `search_path = ''`; `motor_presupuesto_tienda`, la cotización y `precios_cliente` no devuelven datos del descuento por total (RF-PRE-23-10, RF-DT-1, CA-DT-1) | Pendiente |
| T014 | [F-PRE-23] Migración `…_descuento_total_motor.sql`: bandera, columnas con `check`, filas de exportación de las cinco columnas, funciones `private` con `revoke … from public, anon, authenticated, service_role`, motor con `p_total_referencia`, `guardar_lineas_comprobante` en dos pasadas, guarda con el orden de salidas del plan, `obtener_comprobante` con las claves nuevas; reversión en el encabezado (RF-PRE-23-1…11, RF-DT-2) | Pendiente |
| T015 | [F-PRE-23] Vitest primero: rótulo de línea «Por monto −N %» y «(tope del producto)», frase «Total de la compra con IVA: … → tramo del N %.» / «La compra no llega al primer tramo.», comprobante anterior sin frase, criterio de IVA del consumidor final, aviso de precios cambiados con los detalles nuevos (CA-PRE-23-6, 23-10) | Pendiente |
| T016 | [F-PRE-23] `ventasLineas.ts` y `LineasComprobante` (y los llamadores `pages/ventas/comprobante.tsx`, `lib/presupuestoDesdePedido.ts`): rótulo y frase a partir de lo que devuelve el servidor, sin cálculo en el navegador; `pnpm prototipo:inventario` y matriz (RF-PRE-23-6, 23-7) | Pendiente |
| T017 | [P] [F-PRE-23] Fila «Empresa activa» del comprobante: test que cambia la empresa activa con un comprobante abierto y no lo altera (CA-PRE-23-7) | Pendiente |
| T018 | [F-PRE-23] E2E: cargar tramos con la bandera encendida en el entorno de prueba, armar un presupuesto que llegue al tramo, ver la marca y la frase, y bajar la cantidad hasta cambiar de tramo (CA-PRE-23-1, 23-8) | Pendiente |
| T019 | [F-PRE-23] Documentación: ayuda y manual del comprobante, `docs/precios.md`, `docs/proteccion-margen.md`, bandera `descuento_total` y cómo apagarla, `pnpm docs:capturas` | Pendiente |
| T020 | [F-PRE-23] Guardas de la fase — evidencia: salida | Pendiente |
| T021 | [F-PRE-23] Verificación previa al merge: con la bandera encendida en un entorno de prueba, los precios coinciden con la tabla de CA-PRE-23-1 — evidencia: salida de pgTAP | Pendiente |

**Checkpoint F-PRE-23**: historia entregada y verificada; con la bandera apagada nada cambia en producción.

## Fase 3: F-PRE-24 · Combinar con los otros descuentos: rige el mayor (US3, MSF-1081) — un PR

| Tarea | Descripción | Estado |
|---|---|---|
| T022 | [F-PRE-24] Tests pgTAP primero `descuento_total_combinacion.test.sql`: matriz normal (con lista −20 %, con descuento personal) × escala × total × promoción, los números de CA-PRE-24-2 y CA-PRE-24-4, snapshot exclusivo del que rigió (CA-PRE-24-5), tope que no encarece una promoción y no frena la lista, ahorro (CA-PRE-24-1…6) | Pendiente |
| T023 | [F-PRE-24] Migración `…_descuento_total_combinacion.sql`: ajustes del motor que deje la matriz y `ahorro` en `obtener_comprobante`; partir de la última versión vigente; reversión en el encabezado (RF-PRE-24-1…5) | Pendiente |
| T024 | [F-PRE-24] Vitest primero: «Ahorro sobre el precio normal» con y sin sufijo « + IVA», cierre de la frase, texto `cliHelp`, marcas de lista y promoción junto a la del tramo (CA-PRE-24-1, 24-3, 24-6) | Pendiente |
| T025 | [F-PRE-24] UI del comprobante: frase con el ahorro, texto de ayuda y marcas de lista y promoción (RF-PRE-24-5) | Pendiente |
| T026 | [F-PRE-24] E2E: cliente con lista −20 % y cliente sin lista ante el mismo total (CA-PRE-24-1) | Pendiente |
| T027 | [F-PRE-24] Documentación: tabla «qué descuento rige» en `docs/precios.md`, ayuda, manual y capturas | Pendiente |
| T028 | [F-PRE-24] Guardas de la fase — evidencia: salida | Pendiente |

**Checkpoint F-PRE-24**: historia entregada y verificada.

## Fase 4: F-PRE-25 · Conservar el descuento al copiar, facturar y en notas de crédito (US4, MSF-1082) — un PR

| Tarea | Descripción | Estado |
|---|---|---|
| T029 | [F-PRE-25] Tests pgTAP primero `descuento_total_documentos.test.sql`: copiar recalcula con los tramos vigentes (y sin tramo con la tienda apagada), facturar conserva sin recalcular aunque cambien los tramos, nota de crédito total y parcial al precio cobrado con la misma marca, sin re-elegir tramo y sin frase en su encabezado, editar o apagar los tramos no altera lo guardado, bandera encendida por la migración (CA-PRE-25-1…4) | Pendiente |
| T030 | [F-PRE-25] Migración `…_descuento_total_documentos.sql`: `copiar_presupuesto` con `total_referencia_comprobante` y snapshot, `facturar_presupuesto` y `emitir_nota_credito` copiando las columnas nuevas; cada una desde su última versión vigente; **última sentencia** que enciende la bandera; reversión en el encabezado (RF-PRE-25-1…5) | Pendiente |
| T031 | [F-PRE-25] Vitest primero: la nota de crédito muestra la misma marca y el precio cobrado; la copia muestra frase y marcas (CA-PRE-25-1, 25-3) | Pendiente |
| T032 | [F-PRE-25] UI: marca y frase en el presupuesto copiado, la factura y el diálogo «Nota de crédito» (solo las líneas); documento impreso donde ya muestra el rótulo de la escala (verificar con `grep`) | Pendiente |
| T033 | [F-PRE-25] E2E: cargar tramos, presupuesto con descuento, copiar, cambiar los tramos, facturar el original y emitir una nota de crédito parcial (CA-PRE-25-1…4) | Pendiente |
| T034 | [F-PRE-25] Documentación: flujo de conservación y encendido de la bandera en `docs/precios.md`, ayuda, manual y capturas | Pendiente |
| T035 | [F-PRE-25] Guardas de la fase — evidencia: salida | Pendiente |

**Checkpoint F-PRE-25**: historia entregada y verificada; el descuento queda encendido.

## Fase 5: Cierre

| Tarea | Descripción | Estado |
|---|---|---|
| T036 | Revisión de seguridad de la épica completa sobre el SHA final (autorización por tienda y rol, ninguna RPC pública devuelve tramos, `search_path`, `anon`, escritura solo por RPC) — evidencia: comentario `REVISIÓN SEGURIDAD · APROBADO` | Pendiente |
| T037 | `pnpm tareas:consolidar`, `pnpm tareas:check`, fila de `docs/roadmap-template.md` a «Implementado» con el link a la spec y `pnpm docs:check` | Pendiente |
| T038 | Verificación en el entorno de desarrollo: tramos cargados, venta con tramo, copia, factura y nota de crédito — evidencia: capturas | Pendiente |
