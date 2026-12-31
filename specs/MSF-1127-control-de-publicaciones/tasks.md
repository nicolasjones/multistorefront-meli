# Tasks: Control de publicaciones de Mercado Libre (MSF-1127)

**Spec**: [`spec.md`](./spec.md) · **Plan**: [`plan.md`](./plan.md) · Formato: tabla `| Tarea | Descripción | Estado |` con `T### [P] [HISTORIA][USy] descripción — evidencia`; al iniciar la implementación (`desarrollar-epica`) las filas pasan al formato de casillas `- [ ]` de cada historia. TDD: el test pgTAP o Vitest va antes que el código. **Al cerrar cada fase ninguna tarea queda `[ ]`**: se hace con evidencia o se cierra con `[x]` + `Desvío: <motivo>` y seguimiento trazado.

## Matriz de trazabilidad

| Tracker | Historia | US | RF / CA dueños | Tareas |
|---|---|---|---|---|
| MSF-1128 | F-MLP-08 | US1 | RF-MLP-1…6, 8, 8a, 8b, 15, 16, 17, 18…20, CA-MLP-1…7, 20, 21, 24 | T001–T011 |
| MSF-1129 | F-MLP-09 | US2 | RF-MLP-7, 9, CA-MLP-8…10 | T012–T016 |
| MSF-1130 | F-MLP-10 | US3 | RF-MLP-10, 11 (también usado por el filtro del Registro), CA-MLP-11…13 | T017–T021 |
| MSF-1131 | F-MLP-11 | US4 | RF-MLP-12…14, CA-MLP-14…19, 22, 23 | T022–T029 |
| Cierre | — | — | docs, roadmap, seguridad | T030–T033 |

## Phase 1: F-MLP-08 · Registrar y editar publicaciones (US1)

| Tarea | Descripción | Estado |
|---|---|---|
| T001 | [F-MLP-08][US1] Tests pgTAP primero: `publicaciones_control_rpc.test.sql` (alta, edición, validaciones, clave natural y referencia repetidas en una misma tanda (RF-MLP-8a), tope de 120 altas con cambios por minuto y ediciones sin cambios o cuentas nuevas fuera del tope, referencia única y normalizada, conflicto por `updated_at`, cuenta nueva, stock intacto comparando un snapshot de **todas** las tablas de stock) — evidencia: tests en rojo y luego en verde | Hecha (con desvío, ver `tasks/MSF-1128.md`) |
| T002 | [F-MLP-08][US1] Migración `…_control_publicaciones.sql`: tablas con sus `unique` y FK compuestas, checks, índices, RLS, grants (incl. `service_role`), triggers de inmutabilidad (historial y las cinco columnas protegidas de la publicación) — evidencia: `rls_en_toda_tabla` y `privilegios_anon_endurecidos` verdes | Hecha |
| T003 | [F-MLP-08][US1] Migración `…_control_publicaciones_rpc.sql`: `guardar_publicacion_control`, `sugerir_cuentas_control`, `personas_control_publicaciones` con la autorización común (RF-MLP-18), validación de producto y cuenta en la RPC (CA-MLP-24; las FK compuestas nacen en T002) y `pg_advisory_xact_lock` (RF-MLP-8a) — evidencia: T001 verde | Hecha |
| T004 | [P] [F-MLP-08][US1] Migración `…_exportacion_total.sql` partiendo de la versión vigente en `origin/dokploy` — evidencia: `exportacion_total.test.sql` y `verificar-trampas-conocidas.mjs` (T4/T6) | Hecha |
| T005 | [P] [F-MLP-08][US1] pgTAP `publicaciones_control_seguridad.test.sql` (FK compuestas: cuenta de otra empresa y producto de otra organización rechazados; enlace con token o credenciales guardado sin ellos, otra organización, otra empresa, persona con `edicion` solo en la empresa A que escribe en B, `anon`, solo `lectura`, `search_path`, mismo error que «no existe», correo ausente en toda respuesta, fechas con la hora de Buenos Aires y no `current_date`) — evidencia: salida | Hecha |
| T006 | [F-MLP-08][US1] Migración `…_consulta.sql`: `listar_publicaciones_control` y `contar_publicaciones_control` — evidencia: pgTAP `publicaciones_control_consulta.test.sql` | Hecha |
| T007 | [F-MLP-08][US1] Pantalla: ruta, pestaña Registro, filtros, buscador, tabla con `MiniaturaProducto`, carga infinita y estados compartidos; botón de entrada en la pantalla de publicaciones — evidencia: Vitest | Hecha (con desvío, ver `tasks/MSF-1128.md`) |
| T008 | [F-MLP-08][US1] Extender `SelectorEmpresas` a selección única (con test) y diálogo «Registrar/Editar publicación» (producto, cantidad, referencia, acción, cuenta con sugerencias, suma stock, estado; conflicto y duplicado) — evidencia: Vitest | Hecha |
| T009 | [P] [F-MLP-08][US1] Fila «Empresa activa»: test que cambia de empresa con pantalla y diálogo abiertos (se cierra con aviso, nada se guarda en la anterior); columna «Empresa» y `SelectorEmpresas` con «Todas mis empresas» — evidencia: Vitest | Hecha |
| T010 | [P] [F-MLP-08][US1] Permisos en la UI (sin `edicion` no hay «Registrar» ni «Editar»; sin `lectura` no hay menú) y ayuda/`manualPorDestino.ts` — evidencia: Vitest, `ayuda-cobertura`, `manual.test` | Hecha |
| T011 | [F-MLP-08][US1] `verificar-migraciones --estricto`, `pnpm der:check`, `pnpm matriz:check`, `pnpm ui:empresas:check`, `pnpm estilos:check`, `pnpm tareas:check`, `pnpm docs:check`, lint, build y `pnpm test` — evidencia: salida | Hecha |
**Checkpoint F-MLP-08**: se registran y editan publicaciones; el stock no cambia.

## Phase 2: F-MLP-09 · Historial de cambios y responsable (US2)

| Tarea | Descripción | Estado |
|---|---|---|
| T012 | [F-MLP-09][US2] Tests pgTAP primero: `publicaciones_control_historial.test.sql` (texto por tipo, `cambio_estado`, edición sin cambios sin historial, un `throws_ok` por cada columna protegida (`organizacion_id`, `empresa_id`, `cargado_por`, `fecha`, `created_at`), inmutabilidad del historial con `throws_ok`, `persona_id` = quien actuó) | Hecha |
| T013 | [F-MLP-09][US2] Migración `…_historial_consulta.sql`: `listar_historial_control` con cursor y filtros — evidencia: T012 verde | Hecha |
| T014 | [F-MLP-09][US2] Pestaña Historial (Cuándo, Persona, Qué hizo, Publicación) con carga infinita — evidencia: Vitest | Hecha |
| T015 | [P] [F-MLP-09][US2] Fila «Empresa activa» del historial y filtros Persona/Cuenta/Período/Desde–hasta — evidencia: Vitest | Hecha |
| T016 | [F-MLP-09][US2] Guards de la fase: `verificar-migraciones --estricto`, `pnpm der:check`, `pnpm matriz:check`, `pnpm ui:empresas:check`, `pnpm estilos:check`, `pnpm tareas:check`, `pnpm docs:check`, lint, build y `pnpm test` | Hecha |
**Checkpoint F-MLP-09**: cada alta y edición queda en el historial con persona y hora.

## Phase 3: F-MLP-10 · Productividad (US3)

| Tarea | Descripción | Estado |
|---|---|---|
| T017 | [F-MLP-10][US3] Tests pgTAP primero: `productividad_control` (seis medidas, filtros, coincidencia con el conteo del Registro, personas de empresas no accesibles excluidas) | Hecha |
| T018 | [F-MLP-10][US3] Migración `…_productividad.sql`: índice de apoyo y RPC `productividad_control` — evidencia: T017 verde | Hecha |
| T019 | [F-MLP-10][US3] Pestaña Productividad (tabla y barra de Comparación, estado vacío, nombre visible sin correo) — evidencia: Vitest | Hecha |
| T020 | [P] [F-MLP-10][US3] Fila «Empresa activa» de la productividad y `EXPLAIN` con ~50.000 registros — evidencia: Vitest y nota con el resultado | Hecha (con desvío, ver `tasks/MSF-1130.md`) |
| T021 | [F-MLP-10][US3] E2E `control-publicaciones.e2e.ts`: registrar, editar, ver historial y productividad — evidencia: corrida verde | Hecha (con desvío, ver `tasks/MSF-1130.md`) |
**Checkpoint F-MLP-10**: la productividad por persona y rango coincide con el Registro.

## Phase 4: F-MLP-11 · Importar y exportar (US4)

| Tarea | Descripción | Estado |
|---|---|---|
| T022 | [F-MLP-11][US4] Tests primero: pgTAP `publicaciones_control_importacion.test.sql` (producto por SKU/nombre, ambiguo, «Persona no válida», fecha futura, duplicados con y sin referencia, cuentas nuevas y tope de 200, empresa única, idempotencia, tandas concurrentes sobre la misma cuenta sin duplicar (RF-MLP-8a), tope por persona) y Vitest de exportación (fórmulas neutralizadas) | Hecha (con desvío, ver `tasks/MSF-1131.md`) |
| T023 | [F-MLP-11][US4] Eventos `publicacion_control.exportada\|importada` en el seed de `registro_inalterable.test.sql` y migración `…_importacion.sql`: `exportar_publicaciones_control`, `validar_importacion_control`, `importar_publicaciones_control` con revalidación por fila — evidencia: T022 verde | Hecha |
| T024 | [F-MLP-11][US4] Exportar `.xlsx` del listado filtrado con evento de Actividad (solo conteos; el seed lo declara T023) — evidencia: Vitest y pgTAP | Hecha |
| T025 | [F-MLP-11][US4] Importar Excel (empresa única elegida, aviso de cuentas nuevas y de límite): límite de 5 MB antes de parsear y de 2000 filas apenas leída la hoja, vista previa con errores por fila, confirmación, resumen y plantilla descargable — evidencia: Vitest con archivos grande, con fórmulas y con filas inválidas | Hecha |
| T026 | [P] [F-MLP-11][US4] Fila «Empresa activa»: cambiar de empresa cierra la vista previa con aviso y no carga nada — evidencia: Vitest | Hecha |
| T027 | [F-MLP-11][US4] Etiquetas de los eventos en Actividad y ayuda de importar/exportar — evidencia: Vitest de Actividad y cobertura de ayuda | Hecha |
| T028 | [F-MLP-11][US4] E2E: importar un archivo pequeño y verlo en Registro e Historial — evidencia: corrida verde | Hecha (con desvío, ver `tasks/MSF-1131.md`) |
| T029 | [F-MLP-11][US4] Guards de la fase: `verificar-migraciones --estricto`, `pnpm der:check`, `pnpm matriz:check`, `pnpm ui:empresas:check`, `pnpm estilos:check`, `pnpm tareas:check`, `pnpm docs:check`, lint, build y `pnpm test` | Hecha |
**Checkpoint F-MLP-11**: el Excel actual se importa y el registro se exporta.

## Phase 5: Cierre

| Tarea | Descripción | Estado |
|---|---|---|
| T030 | [CIERRE] Documentación: `docs/control-publicaciones.md`, `docs/producto/…` con capturas (`pnpm docs:capturas`), `permisos-por-rol.md`, `actividad.md`, `mkdocs.yml` — evidencia: `pnpm docs:check` | Hecha (con desvío, ver `tasks/CIERRE.md`) |
| T031 | [CIERRE] Revisión de seguridad integral (RLS, `anon`, `security definer`, grants, importación y exportación) en `docs/` — evidencia: nota | Hecha |
| T032 | [CIERRE] `docs/roadmap-template.md`: fila de Control de publicaciones — evidencia: diff | Hecha |
| T033 | [CIERRE] Seguimientos trazados de lo confirmable por el dueño (S1–S6: estado «Publicada», cuentas reales, formato del Excel) — evidencia: tareas `seguimiento` en el tracker | Hecha |
