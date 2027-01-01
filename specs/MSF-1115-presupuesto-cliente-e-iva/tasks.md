# Tasks: Presupuesto, cliente e IVA (MSF-1115)

**Spec**: [`spec.md`](./spec.md) · **Plan**: [`plan.md`](./plan.md) · Formato tabla `| Tarea | Descripción | Estado |`; al iniciar la implementación (`desarrollar-epica`) las filas pasan al formato de casillas de cada historia. TDD: el test va antes que el código. Un PR por historia (US1 → US2 → US3); `/speckit-implement` se invoca historia por historia.

## Matriz de trazabilidad

| Tracker | Historia | US | RF / CA dueños | Tareas |
|---|---|---|---|---|
| MSF-1116 | F-VTA-43 | US1 | RF-VTA-43-1…9, CA-VTA-43-1…9 | T001–T010 |
| MSF-1117 | F-VTA-44 | US2 | RF-VTA-44-1…4, CA-VTA-44-1…4 | T011–T016 |
| MSF-1118 | F-VTA-45 | US3 | RF-VTA-45-1…3, CA-VTA-45-1…5 | T017–T022 |
| Cierre | — | — | docs, manual, roadmap, seguridad | T023–T025 |

## Phase 1: F-VTA-43 · Condición frente al IVA y CUIT/DNI (US1)

| Tarea | Descripción | Estado |
|---|---|---|
| T001 | [F-VTA-43][US1] Verificar con `grep` la última versión vigente en `origin/dokploy` de `crear_comprobante`, `guardar_comprobante`, `obtener_comprobante`, `copiar_presupuesto`, `private.datos_documento_comprobante`, `solicitar_documento_comprobante` (no cambia; si hiciera falta se parte de `20270507330000`), `private.datos_documento_comprobante` (partida `20270201200129`) y `conjuntos_exportacion_total()`, anotar migración de partida y los grants vigentes que hay que re-emitir — evidencia: lista en el PR | Pendiente |
| T002 | [F-VTA-43][US1] Tests pgTAP primero: `condiciones_iva.test.sql` (único normalizado, duplicado devuelve la existente, tope de 50, nunca nace CF, sin insert/update/delete directo, RLS entre organizaciones, `anon` cerrado, `lectura` sin escritura, siembra, evento de Actividad `condicion_iva_creada` con solo el nombre y declarado en el seed de `registro_inalterable.test.sql`) y `comprobante_cliente_iva.test.sql` (documento válido/inválido/vacío con error sin el valor, condición de otra organización, otra tienda u organización sin acceso, 409 si no editable, round-trip, `copiar_presupuesto`, sin sobrecargas ni firma sin `revoke`, relleno de viejos sin tocar importes, JSON de `private.datos_documento_comprobante`) — evidencia: pgTAP en rojo | Pendiente |
| T003 | [F-VTA-43][US1] Migración `…_condiciones_iva.sql` (tabla con `unique (id, organizacion_id)`, RLS, grants incl. `service_role`, siembra, disparador y RPC `security definer` con `search_path = ''`) — evidencia: pgTAP en verde | Pendiente |
| T004 | [F-VTA-43][US1] Migración `…_condiciones_iva_exportacion_total.sql` partiendo de la versión vigente — evidencia: `exportacion_total.test.sql` y `verificar-trampas-conocidas.mjs` (T4/T6) | Pendiente |
| T005 | [F-VTA-43][US1] Migración `…_comprobante_cliente_iva.sql` (`condicion_iva_id` y `documento_cliente`, relleno, RPC redefinidas con `drop` de la firma anterior y grants, `private.datos_documento_comprobante`) con reversión documentada — evidencia: pgTAP, `pnpm der:check`, `verificar-migraciones --estricto` | Pendiente |
| T006 | [F-VTA-43][US1] Vitest primero: re-propuesta D5, agregar condición, documento, solo `lectura` (incluye «Nueva condición»/«Agregar»), comprobante no editable, estados de carga y error del catálogo — evidencia: Vitest en rojo | Pendiente |
| T007 | [F-VTA-43][US1] `lib/condicionesIva.ts`, tipos y `obtenerClienteParaComprobante` ampliado — evidencia: Vitest | Pendiente |
| T008 | [F-VTA-43][US1] Pantalla: «CUIT / DNI» y «Condición frente al IVA» editables con «+ Agregar condición…», «Nueva condición» y «Agregar» — evidencia: Vitest y captura lado a lado con el prototipo (`pnpm --filter @platform/web pantallas:capturar`) | Pendiente |
| T009 | [P] [F-VTA-43][US1] Fila «Empresa activa»: test que cambia de empresa con datos sin guardar — evidencia: Vitest | Pendiente |
| T010 | [F-VTA-43][US1] Guardas de la fase: `pnpm prototipo:check`, `matriz:check`, `ui:empresas:check`, `estilos:check`, `tareas:check`, `docs:check`, `lint`, `build`, `pnpm test` — evidencia: salida | Pendiente |

**Checkpoint**: PR de F-VTA-43 con las tres revisiones y merge.

## Phase 2: F-VTA-44 · Datos de entrega y WhatsApp (US2)

| Tarea | Descripción | Estado |
|---|---|---|
| T011 | [F-VTA-44][US2] Tests pgTAP primero: columnas de entrega (largos, recorte, nulos, 409, otra tienda/organización, `copiar_presupuesto`, JSON de documento con respaldo del cliente y sin teléfono ni datos adicionales) — evidencia: pgTAP en rojo | Pendiente |
| T012 | [F-VTA-44][US2] Migración `…_comprobante_entrega.sql` (5 columnas, 4 RPC redefinidas desde la versión de US1 con `drop` de la firma y grants, `private.datos_documento_comprobante`) — evidencia: pgTAP en verde, `der:check` | Pendiente |
| T013 | [F-VTA-44][US2] Vitest primero: normalización del teléfono (`011 5555-1234` → `5491155551234`, móvil con 15, internacional, letras o >15 dígitos, inyección), botón deshabilitado, `href` `https://wa.me/\d+` con `rel="noopener noreferrer"`, reutilizando `lib/whatsapp.ts`; solo `lectura` en los campos de entrega — evidencia: Vitest en rojo | Pendiente |
| T014 | [F-VTA-44][US2] Pantalla: Dirección, Localidad, Código postal, Teléfono + «WhatsApp», Datos adicionales, con re-propuesta (D5) — evidencia: Vitest y captura lado a lado | Pendiente |
| T015 | [F-VTA-44][US2] Test de que «datos adicionales» con `<script>` y comillas se ve como texto en pantalla, sin `innerHTML` (los PDF no lo imprimen) — evidencia: Vitest | Pendiente |
| T016 | [F-VTA-44][US2] Guardas de la fase (las de T010) — evidencia: salida | Pendiente |

**Checkpoint**: PR de F-VTA-44.

## Phase 3: F-VTA-45 · Consumidor final sin discriminar IVA (US3)

| Tarea | Descripción | Estado |
|---|---|---|
| T017 | [F-VTA-45][US3] Vitest primero de `LineasComprobante` con y sin consumidor final (1000 al 21 % → 1210, exentas, pie solo «Total») — evidencia: Vitest en rojo | Pendiente |
| T018 | [F-VTA-45][US3] Modo `consumidorFinal` en `LineasComprobante` y en la pantalla (condición marcada, no cliente) — evidencia: Vitest y captura lado a lado | Pendiente |
| T019 | [F-VTA-45][US3] Precio manual en consumidor final (1210→1000→1210; 100→82,64→99,99; total guardado intacto, S6) — evidencia: Vitest | Pendiente |
| T020 | [F-VTA-45][US3] Migración `…_documento_consumidor_final.sql` (`private.datos_documento_comprobante` con `cliente.consumidor_final`, partida US2), `tipos.ts` y plantillas `factura.ts` y `presupuesto.ts` del worker (sin «Subtotal sin IVA» ni «IVA»; otra condición como hoy) — evidencia: tests del worker, pgTAP del JSON | Pendiente |
| T021 | [F-VTA-45][US3] Test de que cambiar la condición no altera `total_sin_iva`, `iva` ni `total_con_iva` — evidencia: pgTAP o Vitest | Pendiente |
| T022 | [F-VTA-45][US3] E2E: presupuesto a consumidor final con entrega, WhatsApp y vuelta a Responsable inscripto; guardas de la fase — evidencia: Playwright y salida | Pendiente |

**Checkpoint**: PR de F-VTA-45.

## Cierre

| Tarea | Descripción | Estado |
|---|---|---|
| T023 | [Cierre] Documentación: `docs/` de Ventas, ayuda (`ayuda/contenidos`, `manualPorDestino.ts`), `pnpm docs:capturas 20-ventas`, `AGENTS.md` si aplica — evidencia: `pnpm docs:check` | Pendiente |
| T024 | [Cierre] Actualizar `docs/roadmap-template.md` (estado y link a la spec) al mergear — evidencia: diff | Pendiente |
| T025 | [Cierre] Revisión de seguridad final: RLS, `anon`, escape de texto libre, enlace de WhatsApp, sin PII en pruebas — evidencia: comentario `REVISIÓN SEGURIDAD` | Pendiente |
