# Tasks: Calidad de la tienda (MSF-1091)

**Spec**: [`spec.md`](./spec.md) · **Plan**: [`plan.md`](./plan.md)
**Formato**: tabla `| Tarea | Descripción | Estado |` (atajo de solo documentación); al iniciar la implementación pasan a casillas `[ ]` y ninguna queda abierta (regla del repo).
**Validación por fase**: `pnpm test:db`, `pnpm lint`, `pnpm build`, `pnpm test:web`, `pnpm der:check`, `pnpm docs:check`, `pnpm prepush`. Esquema re-verificado (Principio VII). Cada fase se implementa por separado con `/clear` entre una y otra.

## Fase 1 · F-TDA-28 · Reportar un error desde la ficha y el carrito (MSF-1092)

| Tarea | Descripción | Estado |
|---|---|---|
| T001 | [F-TDA-28] Auditar con `grep` cada consumidor de `consultas.nombre`/`contacto`/`mensaje` (avisos, «Responder por», exportación total, analítica, IA, retención `anonimizar_consultas_antiguas`, supresión de titular) y listar en el PR cuáles toleran nulo (CA-203) | hecho: auditoría en la descripción del PR; todo lo no tolerante se corrigió en esta fase (retención, supresión, aviso, tipos y consumidores web) |
| T002 | [F-TDA-28] pgTAP `consultas_origen_error.test.sql`: `check`s (CA-206), `insert` de otro origen con nulos falla, retención y supresión con filas `error`, bandera apagada → `sin_acceso`, host genérico, aislamiento entre tiendas, límites (3/min, diario por tienda sobre filas guardadas, sin IP, contador propio), texto inválido en descripción/nombre/contacto/`pagina`, producto ajeno ignorado, catálogo de `anon` con la RPC declarada (CA-101…CA-109) | hecho: `consultas_origen_error.test.sql` (51 aserciones; se ejecuta en CI) |
| T003 | [F-TDA-28] Migraciones `20270618000000` y `20270618000100` (consultas, retención, supresión, RPC, bandera), renumeradas sobre `origin/dokploy`; reversión en el encabezado | hecho: migraciones `20270618000000` y `20270618000100` (renumeradas sobre `origin/dokploy`) |
| T004 | [P] [F-TDA-28] Vitest de `tiendaReportarError.ts` y del formulario (validación por campo, estados de envío y error con «Reintentar», `limite`, confirmación, ficha y carrito, bandera apagada = sin botón) | hecho: `tiendaReportarError.test.ts` y `ReportarError.test.tsx` |
| T005 | [F-TDA-28] Componente `ReportarError` en la ficha y el carrito y `lib/tiendaReportarError.ts`; `pnpm prototipo:inventario` y matriz | hecho: `ReportarError.tsx` en ficha y carrito; sin pantalla en el prototipo (fuera de alcance del inventario) |
| T006 | [F-TDA-28] E2E Playwright: visitante reporta desde la ficha y el carrito con la bandera encendida | hecho: `e2e/tienda-reportar-error.e2e.ts` (se ejecuta en CI) |
| T007 | [F-TDA-28] Documentación (`docs/tienda-contacto.md`, `docs/seguridad-tienda-opiniones.md` con el modelo de amenazas del reporte, ayuda, manual) y fila de `docs/roadmap-template.md` | hecho: `docs/tienda-contacto.md`, `docs/seguridad-tienda-opiniones.md`, fila del roadmap. Desvío: ayuda y manual describen pantallas del panel y la acción vive en la tienda; la ayuda de la bandeja va en la Fase 2 (T011) |

**Checkpoint F1**: validaciones verdes y PR con las tres revisiones.

## Fase 2 · F-CON-13 · Recibir los reportes en Consultas (MSF-1093)

| Tarea | Descripción | Estado |
|---|---|---|
| T008 | [F-CON-13] Vitest y pgTAP primero: bandeja con origen `error`, «Sin contacto», sin «Responder por», descripción como texto (`<script>`, `javascript:`), permisos por sección y tienda, cambio de empresa activa (CA-201, CA-202, CA-204, CA-205, CA-108) | hecho: `pages/consultas/list.test.tsx` (bloque «reportes de error de la tienda», 6 casos); el pgTAP de permisos y aislamiento ya vive en `consultas_origen_error.test.sql` de la Fase 1 |
| T009 | [F-CON-13] Etiqueta «Error reportado» y manejo de contacto nulo en `pages/consultas` y en los consumidores del lado web auditados en T001 | hecho en la Fase 1 (ver T001 y commit de la Fase 1: `lib/consultas.ts`, `list.tsx`, `DetalleConsulta`, `responderConsulta`); en la Fase 2 queda la bandeja con permisos, empresa activa y su test |
| T010 | [F-CON-13] E2E: el reporte de la Fase 1 aparece en la bandeja del Administrador y no en otra tienda | hecho: segundo test de `apps/web/e2e/tienda-reportar-error.e2e.ts` (corre en el job `e2e-tienda`; con control positivo en cada bandeja ajena) |
| T011 | [F-CON-13] Documentación (`docs/consultas.md`, ayuda, manual) y capturas `pnpm docs:capturas` | hecho: `docs/consultas.md` (sección «Bandeja»), `docs/producto/consultas.md` (Fase 1) y la ayuda de `consultas` en `ayuda/contenidos/canales.ts`. Desvío: capturas no rehechas, `pnpm docs:capturas` necesita el stack local con Docker, que este nodo no tiene, y la bandeja de la Fase 2 no cambia lo que ilustran las 7 capturas existentes (el origen nuevo no aparece en ellas); se rehacen cuando un nodo con stack las corra; deuda anotada con `sdlc pendiente` en MSF-1093 |

**Checkpoint F2**: validaciones verdes y PR con las tres revisiones.

## Fase 3 · F-OPI-22 · Fotos en las opiniones (MSF-1094)

| Tarea | Descripción | Estado |
|---|---|---|
| T012 | [F-OPI-22] pgTAP `opiniones_fotos.test.sql`: tabla y cascadas sin huérfanos, aislamiento, exportación total, cuenta ajena/suspendida/panel → `sin_acceso`, máximo 3 con subidas paralelas, la opinión vuelve a `pendiente` solo al confirmar (la reserva y la liberación no cambian su estado), reserva/confirmación/liberación (reserva vencida, fallo de subida, tres inválidas no bloquean), `anon`/otra cuenta/otra tienda no obtienen ruta alguna, `storage.objects` (sin políticas de escritura para `anon`/`authenticated`; otra organización no lista), catálogo de `anon` y cupos (CA-302…CA-307) | hecho: `supabase/tests/database/opiniones_fotos.test.sql` (120 aserciones) y la lista de claves de `opiniones_lectura.test.sql`; no se corrió localmente (sin Docker), lo valida el job `database` |
| T013 | [F-OPI-22] Migraciones `20270619000800` y `20270619000900`, renumeradas; `conjuntos_exportacion_total()` desde la última versión vigente | hecho: `20270619000800_opiniones_fotos.sql` y `20270619000900_opiniones_fotos_rpc.sql`. Desvío: no se redefine `conjuntos_exportacion_total()` (desde `20270516000100` lee `private.exportacion_total_columnas`; se agrega una fila por columna) ni `guardar_/borrar_opinion_por_dominio` (editar el texto conserva las fotos y borrar cae por la cascada; lo prueba el pgTAP), ver commit de la Fase 3 |
| T014 | [P] [F-OPI-22] Tests Deno primero de `opinion-foto` (firma de bytes, SVG/GIF/polyglot, tope de lectura, EXIF con fixture con GPS, cuenta, bandera, cupo, 404 uniforme, URL de 60 s, firma sin IP falla cerrada, liberación ante fallo, barrido sin autorización, barrido de un Administrador limitado a su organización y sin tocar archivos con fila vigente) y Vitest de `lib/tiendaOpinionesFotos.ts` | hecho: `supabase/functions/opinion-foto/{handler,imagen}.test.ts` (78 casos con `node --test`, el runner que usa el repo para las funciones) y `lib/tiendaOpinionesFotos.test.ts` |
| T015 | [F-OPI-22] Edge Function `opinion-foto` (subir, borrar, firmar, barrido); `service_role` solo dentro de la función; variables nuevas solo en `.env.example` | hecho: `supabase/functions/opinion-foto/index.ts` y `handler.ts`; `config.toml` (`verify_jwt = false`: `firmar` lo llama un visitante) y `package.json` (`test:edge:opinion-foto`). Sin variables nuevas: reutiliza `SEGUIMIENTO_IP_SALT`. El barrido existe y está probado pero se invoca a pedido (`service_role` o Administrador): lo dispara «eliminar» en la Fase 4 y su programación periódica queda como pendiente trazado (los huérfanos no se borran solos). Sin verificar contra Storage ni en un runtime de Deno |
| T016 | [F-OPI-22] Campo de fotos con estados por foto y «Reintentar», miniaturas con `MiniaturaProducto` en la ficha y «Mis opiniones»; Vitest de componentes y a11y | hecho: `FormularioOpinion`, `FotoFirmadaOpinion`, `OpinionesProducto`, `MisOpiniones` y `lib/tiendaOpinionesFotos.ts`, con Vitest y a11y |
| T017 | [F-OPI-22] E2E: subir foto → pendiente no accesible → aceptada visible → rechazada deja de firmarse | hecho: tercer test de `apps/web/e2e/tienda-opiniones.e2e.ts` (reserva y confirma con la sesión de la cuenta; pendiente no se firma, aceptada sí, rechazada deja de firmarse). Desvío: la subida real y la URL firmada no se prueban en el E2E porque el stack del job se levanta sin `edge-runtime`; las cubre `node --test` con dobles y queda sin verificar contra un runtime real (anotado con `sdlc pendiente` en MSF-1094) |
| T018 | [F-OPI-22] Documentación (`docs/tienda-opiniones.md`, `docs/seguridad-tienda-opiniones.md` con el modelo de amenazas de fotos, ayuda, manual) | hecho: `docs/tienda-opiniones.md` (sección «Fotos»), `docs/seguridad-tienda-opiniones.md` (modelo de amenazas de fotos) y fila del roadmap. Desvío: ayuda y manual describen pantallas del panel y el campo de fotos vive en la tienda; la ayuda de Opiniones del panel va en la Fase 4 |

**Checkpoint F3**: validaciones verdes y PR con las tres revisiones.

## Fase 4 · F-OPI-23 · Aprobar con los datos de compra y eliminar (MSF-1095)

| Tarea | Descripción | Estado |
|---|---|---|
| T019 | [F-OPI-23] pgTAP `opiniones_eliminar_y_compras.test.sql`: `eliminar_opinion` (solo Administrador, `PT412`, idempotencia, sin rutas devueltas, evento sin texto), compras (factura, presupuesto excluido, anulado, nota de crédito que resta, otro cliente u organización, canal nulo), `listar_opiniones` con `fotos` y `compras` y rechazo a otro rol (CA-401…CA-406) | pendiente |
| T020 | [F-OPI-23] Migración `20270619001000_opiniones_eliminar_y_compras` (`eliminar_opinion`, `private.compras_de_opinion`, `create or replace` de `listar_opiniones` con la misma firma, tipo de evento), renumerada | pendiente |
| T021 | [P] [F-OPI-23] Vitest primero de `lib/opiniones.ts` (validación por fila de fotos y compras) y de la pantalla: recuadro del cliente, «No registra compras», diálogo de eliminar, cierre de diálogos al **cambiar de empresa activa** | pendiente |
| T022 | [F-OPI-23] Pantalla `Opiniones`: fotos, recuadro del cliente, compras con enlace al comprobante, «Eliminar» y su diálogo; `pnpm prototipo:inventario` y matriz | pendiente |
| T023 | [F-OPI-23] E2E: el Administrador ve compras y fotos, acepta, elimina y los archivos desaparecen | pendiente |
| T024 | [F-OPI-23] Documentación, ayuda y manual, capturas `pnpm docs:capturas opiniones`, fila de `docs/roadmap-template.md` y cierre de la épica (aviso al dueño de los supuestos) | pendiente |

**Checkpoint F4**: validaciones verdes y PR con las tres revisiones.
