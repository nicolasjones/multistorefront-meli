# Tasks: Precio calculado desde costo y margen (MSF-1074)

**Spec**: [`spec.md`](./spec.md) · **Plan**: [`plan.md`](./plan.md)
**Formato**: la historia en curso usa casillas `- [ ] T### [P] [Historia][USx] descripción (FR/SC)` (las marcas `[x]` con su evidencia viven en `tasks/<HISTORIA>.md` y se vuelcan con `pnpm tareas:consolidar`, MSF-914); las historias que aún no empezaron siguen como tabla `Tarea | Historia | Descripción` (atajo de spec mergeada sola: sin casillas abiertas) y `desarrollar-epica` las convierte al empezarlas.
**Validación por fase**: `pnpm test:db`, `pnpm lint`, `pnpm build`, `pnpm test:web`, `pnpm der:check`, `pnpm docs:check`, `pnpm prototipo:check`, `pnpm matriz:check`. Cada tabla nueva: esquema `dominio` re-verificado (Principio VII). Antes de cada fase: re-verificar la numeración de migraciones contra `origin/dokploy`. Tras tocar código: `graphify update .`. Un PR por historia.

## Fase 1: F-PRE-19 · Costo, margen y precio calculado en la ficha

- [x] T000 [F-PRE-19][US1] Inventario de todos los escritores de `dominio.productos.precio_lista` (cuerpo vigente de cada función: `crear_producto`, `actualizar_producto`, F-PRE-10, importación masiva y RPC de worker) y su comportamiento ante un producto calculado (un solo producto rechaza con `22023`; los lotes saltean la fila con motivo), anotado en `docs/precio-calculado.md` (FR-003, R7) Evidencia: marca de cierre en `tasks/F-PRE-19.md`.
- [x] T000b [F-PRE-19][US1] Barrera del invariante sin revocar grants: pgTAP de catálogo (`authenticated` sin privilegios sobre `producto_precio_calculo`; fijar `precios.calculando` desde `authenticated` no permite escribir `precio_lista` ni `moneda`). Desvío: no se crea la migración de `revoke` (ver decisiones, «Ajustes de implementación F-PRE-19») Evidencia: marca de cierre en `tasks/F-PRE-19.md`.
- [x] T001 [F-PRE-19][US1] pgTAP primero `precio_calculado.test.sql`: `CA-PRE-19-1/2/3`, margen efectivo (producto, categoría, abuelo a tres niveles, ninguno), un caso por escritor de `precio_lista`, el trigger con `is distinct from` y la marca local a la transacción, rangos R5, resultado ≤ 0 o desbordado, a mano en pesos y en USD, existentes a mano, fila huérfana, dos organizaciones, con y sin `rentabilidad`, `anon`, **toda** función nueva de `private` sin `execute` para `authenticated` (catálogo), `NaN`/`Infinity` rechazados, fijar `precios.calculando` desde una sesión `authenticated` no permite escribir `precio_lista` ni `moneda` (ni directo ni por `actualizar_producto`) y `authenticated` sin ningún privilegio de escritura sobre las tres tablas nuevas (catálogo) y el trigger rechaza la escritura directa de `precio_lista`/`moneda` de un calculado, trigger sobre `precio_lista` y `moneda`, cambio de `moneda` de un producto calculado rechazado (FR-001, FR-002, SC-001) Evidencia: marca de cierre en `tasks/F-PRE-19.md`.
- [x] T002 [F-PRE-19][US1] Migración `20270709000200_producto_precio_calculo.sql`: tabla, RLS, grants (incl. `service_role`), exportación total, `private.margen_efectivo`, `private.calcular_precio_producto` e invariante de `precio_lista` y `moneda` (FR-001, FR-002, FR-009) Evidencia: marca de cierre en `tasks/F-PRE-19.md`.
- [x] T003 [F-PRE-19][US1] pgTAP primero `precio_calculado.test.sql`: margen de una categoría de cualquier nivel, no cambia precios, y por cada RPC nueva tres casos: dos organizaciones, sin `rentabilidad` (`42501`) y `anon` sin `execute` (FR-001, US1·10) Evidencia: marca de cierre en `tasks/F-PRE-19.md`.
- [x] T003b [F-PRE-19][US1] Migración `20270709000100_categoria_margenes.sql` (alta sus columnas en `private.exportacion_total_columnas`): tabla, RLS, `guardar_margen_categoria` (no cambia precios), `listar_margenes_categoria`, evento con su seed en `registro_inalterable.test.sql` (FR-001, FR-008, US1·10) Evidencia: marca de cierre en `tasks/F-PRE-19.md`.
- [x] T004 [F-PRE-19][US1] pgTAP primero `precio_calculado.test.sql`: append-only (sin insert/update/delete directos), RLS por `rentabilidad`, exportación, aislamiento, borrar la organización con historial, «Usuario eliminado» (FR-004, FR-009) Evidencia: marca de cierre en `tasks/F-PRE-19.md`.
- [x] T004b [F-PRE-19][US1] Migración `20270709000300_precio_costo_historial.sql` (alta sus columnas en `private.exportacion_total_columnas`): tabla, RLS, grants, triggers de inmutabilidad (FR-004, FR-009) Evidencia: marca de cierre en `tasks/F-PRE-19.md`.
- [x] T005 [F-PRE-19][US1] pgTAP `precio_calculado.test.sql`: vista previa sin escribir, guardado atómico de costo, parámetros, `precio_lista` y snapshot, historial con origen «ficha», sin `rentabilidad` no cambia ni ve parámetros, el motivo y el `22023` sin `rentabilidad` son neutros y no revelan el modo, las firmas de `crear/actualizar_producto` suman `p_calculo` opcional al final, `previsualizar_precio_producto` con tres casos (otra organización, sin `rentabilidad`, `anon`), `actualizar_producto` rechaza con `22023` escribir `precio_lista` o `moneda` de un producto calculado y los lotes saltean la fila (R7), carrera con recálculo (FR-003, SC-001) Evidencia: marca de cierre en `tasks/F-PRE-19.md`.
- [x] T006 [F-PRE-19][US1] Migración `20270709000400_ficha_precio_calculado.sql`: `previsualizar_precio_producto`, `guardar_precio_calculo`, extensión de `crear_producto`/`actualizar_producto` sin romper firmas, evento y seed (FR-003, FR-008) Evidencia: marca de cierre en `tasks/F-PRE-19.md`.
- [x] T007 [P] [F-PRE-19][US1] `apps/web/src/lib/precioCalculado.ts` y hooks: mapeo de errores a mensajes, formato y guardián Vitest «el navegador no repite la fórmula» (SC-003) Evidencia: marca de cierre en `tasks/F-PRE-19.md`.
- [x] T008 [F-PRE-19][US1] Tarjeta «Precio y costo» en `edit.tsx` y `create.tsx`: campos, `Dólares/Pesos`, vista previa del servidor, «Prefiero poner el precio yo», avisos de margen y rangos; oculta sin `rentabilidad` (FR-010, US1·1–9, 12) Evidencia: marca de cierre en `tasks/F-PRE-19.md`.
- [x] T009 [F-PRE-19][US1] Vista «Precios calculados» (cuarta vista del listado de Productos, no una ruta) con solo «Margen por categoría»; «Actualizar precios» no se toca salvo el salto de productos calculados (FR-010, US1·10, D15) Evidencia: marca de cierre en `tasks/F-PRE-19.md`.
- [x] T010 [F-PRE-19][US1] Vitest de la tarjeta en ficha y en alta (tests separados), «marcar de nuevo conserva el último precio» (US1·7), márgenes, y de la **empresa activa** (ficha y márgenes no cambian ni guardan con datos de otra empresa) (US1·14, SC-004) Evidencia: marca de cierre en `tasks/F-PRE-19.md`.
- [x] T011 [F-PRE-19][US1] Ayuda (`ayuda/contenidos`, `manualPorDestino.ts`), `docs/precio-calculado.md`, `docs/precios.md`, capturas (`pnpm docs:capturas`), `pnpm prototipo:inventario` y validaciones de la fase (FR-010) Evidencia: marca de cierre en `tasks/F-PRE-19.md`.

**Checkpoint F-PRE-19**: validaciones de la fase verdes.

## Fase 2: F-PRE-20 · Recálculo y simulación con vista previa

| Tarea | Historia | Descripción |
|---|---|---|
| T012 | [F-PRE-20][US2] | pgTAP `recalculo_simulacion.test.sql`: `CA-PRE-20-1/2`, a mano intacto en precio y con costo cambiado, alcance por proveedor y categoría, 0 % = desactualizados, «no se puede calcular» sin abortar, huella de insumos (`40001`), modo precio con `updated_at` cambiado (`40001`, como hoy), motivo neutro sin `rentabilidad`, idempotencia, tope `54000`, bandera `55000`, `rentabilidad`/`productos` insuficientes, productos calculados salteados por F-PRE-10 en modo precio, `productos`=`edicion` sin `rentabilidad` en modo precio sin ningún dato de costo ni margen, simulación e importación con `42501` sin `rentabilidad`, dos organizaciones, historial con origen y lote (FR-005, FR-007, SC-002) |
| T013 | [F-PRE-20][US2] | Migración `20270710000100_recalculo_y_simulacion.sql`: extensión de `previsualizar_actualizacion_precios` (base `20270228300200`) y `aplicar_actualizacion_precios` (base vigente `20270507470000`, conserva el remapeo de errores 4xx) (alcance, modo, huella, orden de bloqueo, historial) y `private.precio_desactualizado` (FR-005, FR-007) |
| T014 | [F-PRE-20][US2] | `PreciosCalculados`: «Simular», tabla «Revisar antes de aplicar», `Aplicar N precios` con diálogo de confirmación, conflicto y tope; «Actualizar precios» sigue como está (FR-010, US2·1–11) |
| T015 | [F-PRE-20][US2] | Vitest de simulación, «0 %» lista solo desactualizados (US2·5), fila «No se puede calcular» (US2·10), aplicar y conflicto, y de la **empresa activa** (el diálogo se cierra con aviso, nada se aplica con datos de otra) (US2·12, SC-004) |
| T016 | [F-PRE-20][US2] | Documentación (`docs/precios-masivos.md`, ayuda, manual), capturas y validaciones de la fase |

**Checkpoint F-PRE-20**: validaciones de la fase verdes.

## Fase 3: F-PRE-21 · Importar la lista del proveedor e historial

| Tarea | Historia | Descripción |
|---|---|---|
| T017 | [F-PRE-21][US3] | `supply-chain-security` sobre la librería de lectura `.xlsx` (no el paquete `xlsx` de npm; evaluar `exceljs` o `read-excel-file`, con tope de hojas y celdas); si se rechaza, solo CSV y anotar el desvío (plan, «Dependencia nueva») |
| T018 | [F-PRE-21][US3] | pgTAP `importacion_costos_historial.test.sql`: `CA-PRE-21-1/2`, motivos de falla, código repetido, ajeno o inactivo fuera del alcance con el mismo motivo, moneda distinta, > 5.000 filas, rangos, clave idempotente, aplicar solo correctas, historial con origen «excel» y usuario, filtros y tandas, sin `rentabilidad`, dos organizaciones, `anon`, payload no arreglo, elemento no objeto, texto largo y 2 MB (`54000`/`22023`), `NaN`/`Infinity`, misma clave con otro contenido (conflicto), comodines y cursor inválidos del historial, payload de eventos sin costos (FR-004, FR-006, FR-012, SC-002) |
| T019 | [F-PRE-21][US3] | Migración `20270711000100_importacion_costos_e_historial.sql`: `previsualizar_importacion_costos`, `listar_historial_precios` y origen `excel` en aplicar (FR-004, FR-006) |
| T020 | [F-PRE-21][US3] | `lib/importacionCostos.ts`: lectura de `.xlsx`/CSV (solo valores, topes de 2 MB y 5.000 filas, prefijo `'` ante `=`, `+`, `-`, `@`, tab y retorno de carro en plantilla y archivo de errores), modelo descargable y «Descargar las que fallan» (US3·1–2, 8) |
| T021 | [F-PRE-21][US3] | Sección «Importar lista del proveedor» (tabla `Fila`/`Código`/`Costo leído`/`Resultado`, pasa por «Revisar antes de aplicar») y sección «Historial de costos y precios» con filtro `Proveedor`, búsqueda y «Cargar más» (FR-010, US3·1–7) |
| T022 | [F-PRE-21][US3] | Vitest de importación, historial y **empresa activa** (se descarta la importación con aviso); E2E Playwright del flujo completo de la épica (US3·11, SC-004) |
| T023 | [F-PRE-21][US3] | Documentación (`docs/precio-calculado.md`, ayuda, manual), capturas y validaciones de la fase |

**Checkpoint F-PRE-21**: E2E y validaciones verdes.

## Fase 4: Cierre

| Tarea | Historia | Descripción |
|---|---|---|
| T024 | — | Actualizar `docs/roadmap-template.md` (estado y link a la spec), `docs/precios.md` y `docs/dolar-y-recalculo.md` con un puntero a esta spec; alinear `tasks.md` con lo implementado; `pnpm tareas:consolidar` y `pnpm tareas:check` |
| T025 | — | `pnpm prepush` y PR de implementación contra `dokploy` por historia; anotar en la descripción las diferencias con el prototipo (regla de fuentes), p. ej. el diálogo de confirmación de «Aplicar» |
