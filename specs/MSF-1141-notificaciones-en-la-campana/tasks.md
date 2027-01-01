# Tasks · MSF-1141 Notificaciones en la campana

**Spec:** [`spec.md`](./spec.md) · **Plan:** [`plan.md`](./plan.md).

Las tareas van en tabla porque esta spec se mergea sin implementar y el merge rechaza cualquier casilla abierta. Al implementar cada fase, el orquestador las escribe como casillas en su side-car `tasks/<HISTORIA>.md`, `pnpm tareas:consolidar` las vuelca acá y `pnpm tareas:check` exige cerrarlas: se hacen con evidencia o se cierran con `Desvío:` y seguimiento trazado. Un PR por historia.

| Tracker | Historia | Fase | Tareas |
|---|---|---|---|
| MSF-1142 | F-NOT-03 · Cada notificación lleva a su contenido | 1 | T001–T010 |
| MSF-1143 | F-NOT-04 · Todo lo que genera una alerta aparece en la campana | 2 | T011–T024 |
| — | Cierre | 3 | T025–T027 |

## Fase 1: F-NOT-03 · Cada notificación lleva a su contenido (MSF-1142)

| Tarea | Historia | Descripción | Archivo |
|---|---|---|---|
| T001 | US1 | pgTAP primero: `check` de `destino` (válidos e hostiles), `destino`/`empresa_id` en `listar_notificaciones` con respaldo al `destino_base`, filtro por sección y por empresa accesible en lista y conteo (persona sin sección, persona a la que le quitan la empresa, suspendida), `emitir_aviso` con 3, 4 y 5 argumentos, destinos de consulta y presupuesto de la tienda, aislamiento entre organizaciones, `anon` (CA-NOT-03-1, -2, -3, -7, -8, -10) | `supabase/tests/database/notificaciones_destino.test.sql` |
| T002 | US1 | Migración: columnas `destino`, `empresa_id`, `tipos_aviso.canal` y `destino_base`, relleno de `canal` y `destino_base` de los 3 tipos actuales, índice; reversión en el encabezado | `supabase/migrations/…_avisos_destino.sql` |
| T003 | US1 | Migración: `emitir_aviso` (drop de la firma vigente y create de la nueva, con comment y revoke) con `p_destino`, `emitir_aviso_consulta` y `emitir_aviso_presupuesto_tienda` con su destino puntual, `listar_notificaciones` con `destino`, `empresa_id` y `contar_notificaciones_sin_leer`, ambas con el filtro por empresa accesible (partiendo de los cuerpos vigentes en `origin/dokploy`) | `supabase/migrations/…_avisos_destino_funciones.sql` |
| T004 | US1 | pgTAP de la regla: todo tipo tiene `canal` y `destino_base` válido de su sección con la tabla de correspondencia declarada (falla si un tipo nuevo no los declara; CA-NOT-03-11) | `supabase/tests/database/tipos_aviso_regla.test.sql` |
| T005 | US1 | Vitest primero: `validarDestino` (formato, primer segmento, clave de query `consulta`, hostiles) y que la lista de segmentos cubra las rutas de `App.tsx` | `apps/web/src/components/navegacion/destinoNotificacion.test.ts` |
| T006 | US1 | Vitest primero: el toque marca, navega y cierra; activa la empresa del contenido salvo con «Todas»; falla de marcar igual navega (y se espera el cambio de empresa antes de navegar); doble toque; sin destino solo marca (CA-NOT-03-1 a -9) | `apps/web/src/components/navegacion/CampanitaNotificaciones.destino.test.tsx` |
| T007 | US1 | `destinoNotificacion.ts`, tipo `Notificacion` con `destino` y `empresa_id`, `abrirAviso` con navegación y activación de empresa | `apps/web/src/components/navegacion/` |
| T008 | US1 | E2E: toco un aviso de consulta de otra empresa y llego a la consulta con esa empresa activa | `apps/web/e2e/notificaciones.e2e.ts` |
| T009 | US1 | Documentación (`docs/notificaciones-en-panel.md`, `docs/avisos-por-correo.md`, `docs/tecnico/avisos-y-listas.md`, manual y ayuda), capturas con `pnpm docs:capturas` o declaración en el PR | `docs/` |
| T010 | US1 | `pnpm der:check`, `pnpm matriz:check`, `pnpm docs:check`, `pnpm estilos:check`, `pnpm ui:empresas:check`, `pnpm prepush` | — |

**Checkpoint:** los tres tipos actuales llevan a su contenido.

## Fase 2: F-NOT-04 · Todo lo que genera una alerta aparece en la campana (MSF-1143)

| Tarea | Historia | Descripción | Archivo |
|---|---|---|---|
| T011 | US2 | pgTAP primero: `emitir_notificacion` (destinatarios por sección, empresa y edición; sin correo; preferencias solo en `correo_propio`; canal cruzado rechazado; `authenticated` sin ejecución), el correo nunca reclama `solo_campana` | `supabase/tests/database/notificaciones_canal.test.sql` |
| T012 | US2 | pgTAP primero: alertas por episodio (aparece, actualiza cantidad, leído con alerta viva durante varios recálculos = un solo aviso, desaparece, reaparece dentro de las 6 horas (se reabre, también con un aviso que ya vivía más de 6 horas antes) y fuera (nace otro), elección de un único candidato, concurrencia), destinatarios contra la política de Inicio con roles distintos por empresa, 7 tipos, dos organizaciones, falla de avisar no frena el recálculo (CA-NOT-04-1 a -6, -12) | `supabase/tests/database/notificaciones_alertas.test.sql` |
| T013 | US2 | pgTAP primero: resúmenes semanal y de reposición (destinatarios, baja personal, idempotencia del cierre, `p_solo_user` de otra organización), ventana de 90 días y barrido acotado a su organización (incluido el resumen semanal), `listar_preferencias_aviso` sin `solo_campana` (CA-NOT-04-7 a -10, -13) | `supabase/tests/database/notificaciones_resumenes.test.sql` |
| T014 | US2 | Migración: `clave_episodio`, `descartado_en`, índice único parcial, estado `solo_campana` (reemplazo del `check` por uno más ancho), 8 tipos nuevos con `canal`, `seccion` y `destino_base`; reversión documentada | `supabase/migrations/…_avisos_canal_campana.sql` |
| T015 | US2 | Migración: `private.emitir_notificacion` y `private.avisar_alertas_inicio`; `recalcular_alertas_inicio` redefinida desde su cuerpo vigente con la llamada aislada en bloque con `exception` | `supabase/migrations/…_avisos_alertas_inicio.sql` |
| T016 | US2 | Migración: `cerrar_resumen_semanal` y `cerrar_resumen_reposicion` desde sus cuerpos vigentes, con la notificación idempotente | `supabase/migrations/…_avisos_resumenes_campana.sql` |
| T017 | US2 | Migración: `listar_notificaciones`/`contar_notificaciones_sin_leer` con la ventana de 90 días (el filtro por empresa ya está desde T003); `listar_preferencias_aviso` sin los `solo_campana` (la escritura, `guardar_preferencia_aviso`, no se endurece: decisión 20) | `supabase/migrations/…_avisos_ventana_y_preferencias.sql` |
| T018 | US2 | Supresión de titular y anonimización: pgTAP que comprueba que tras la supresión ni `datos` ni `destino` de las filas del titular lo identifican (decisión 19); sin cambio de función salvo que el test lo exija | `supabase/migrations/…`, `supabase/tests/database/` |
| T019 | US2 | Verificar los checks de trampas del repo (`verificar-trampas-conocidas.mjs` T1, T4, T6), `verificar-migraciones --estricto` que `avisos_pendientes` sigue excluida de la exportación total, y que `scripts/demo-dataset/sql/99-fechas.sql` no choca con la ventana de 90 días | `scripts/` |
| T020 | US2 | Vitest: la lista muestra las alertas y resúmenes con su destino; el toque de una alerta lleva a su pantalla; «Avisos por correo» no lista `solo_campana` | `apps/web/src/components/navegacion/`, `apps/web/src/pages/cuenta/` |
| T021 | US2 | Vitest: test guardián que falla si aparece una función `private.emitir_*` que no use `emitir_aviso`/`emitir_notificacion` (regla de RF-NOT-04-7) | `apps/web/src/higieneAvisos.test.ts` |
| T022 | US2 | E2E: se genera una alerta, aparece en la campana y el toque lleva a Stock; dos roles con distinto acceso | `apps/web/e2e/notificaciones.e2e.ts` |
| T023 | US2 | Documentación: regla de avisos nuevos en `CLAUDE.md`, `docs/notificaciones-en-panel.md`, `docs/avisos-por-correo.md`, `docs/resumen-semanal-correo.md`, `docs/stock-avisos-reposicion.md`, `docs/tecnico/`, manual y ayuda; capturas | `docs/`, `CLAUDE.md` |
| T024 | US2 | `pnpm der:check`, `pnpm matriz:check`, `pnpm docs:check`, `pnpm test:db`, `pnpm prepush` | — |

**Checkpoint:** las 7 alertas y los dos resúmenes llegan a la campana y la regla está en el CI.

## Fase 3: Cierre

| Tarea | Historia | Descripción | Archivo |
|---|---|---|---|
| T025 | — | Avisar en MSF-1101 (F-PRV-12) la condición de entrada CE-2 (su tipo declara `canal`, `seccion`, `destino_base`) con un comentario en el ticket, y trazar T025 y T026 en MSF-1143; sin ticket nuevo | tracker |
| T026 | — | Actualizar la fila correspondiente de `docs/roadmap-template.md` al cerrar | `docs/roadmap-template.md` |
| T027 | — | Verificación en el entorno de desarrollo: una consulta real y una alerta real desde la campana | — |
