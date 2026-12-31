# Tasks: Líneas en grilla (MSF-1119)

**Spec**: [`spec.md`](./spec.md) · **Plan**: [`plan.md`](./plan.md) · Formato: tabla `| Tarea | Descripción | Estado |`; al implementar (`desarrollar-epica`) las filas pasan a casillas `- [ ]` por historia. TDD: el test Vitest va antes que el código. **Al cerrar cada fase ninguna tarea queda `[ ]`**: se hace con evidencia o se cierra con `[x]` + `Desvío:` y seguimiento trazado.

## Matriz de trazabilidad

| Tracker | Historia | US | RF / CA dueños | Tareas |
|---|---|---|---|---|
| MSF-1120 | F-VTA-46 | US1 | RF-VTA-46-1…7, RF-LG-5, CA-VTA-46-1…8 | T001–T008 |
| MSF-1121 | F-VTA-47 | US2 | RF-VTA-47-1…7, RF-LG-1, 2, 4, CA-VTA-47-1…7 | T009–T016 |
| MSF-1140 | F-STK-21 | US3 | RF-STK-21-1…5, CA-STK-21-1…5 | T017–T022 |
| Cierre | — | — | docs, roadmap, E2E | T023–T025 |

## Phase 1: F-VTA-46 · Guardado automático del comprobante (US1)

| Tarea | Descripción | Estado |
|---|---|---|
| T001 | Verificar que MSF-1078 no tenga PR abierto sobre `LineasComprobante` ni `pages/ventas/comprobante.tsx` (D18); si lo tiene, `sdlc pendiente` y esperar su merge — evidencia: salida de `gh pr list` | Pendiente |
| T002 | [US1] Vitest primero del hook `useAutoguardadoComprobante`: espera de 1 s y una escritura por ráfaga de cambios, cola única con dos Enter antes de que responda `crear_comprobante` (un solo borrador, líneas en orden), reintento automático de la primera línea (3 intentos), fallo → formulario intacto, `PT412`, solo borrador editable con `edicion` — evidencia: rojo antes del código | Pendiente |
| T003 | [US1] Implementar el hook y `lib` de apoyo (`obtenerConsumidorFinal` para el cliente por defecto) — evidencia: Vitest verde | Pendiente |
| T004 | [US1] Vitest primero de la pantalla: abrir y salir no escribe nada, primer producto crea el borrador y pasa a su ruta conservando lo escrito, cabecera inválida marca el campo y no guarda, organización sin Consumidor final avisa y conserva el producto, comprobante emitido sin autoguardado — evidencia: rojo | Pendiente |
| T005 | [US1] `pages/ventas/comprobante.tsx`: quitar «Guardar cambios»/«Crear» del borrador editable, estado `role="status"` («Guardando…», «Guardado automáticamente», «No se pudo guardar» + «Reintentar») — evidencia: Vitest verde | Pendiente |
| T006 | [US1] Test «cambiar de empresa» con borrador nuevo sin crear (cambia la tienda del formulario, conserva lo escrito) y con borrador creado (cierra con el aviso de hoy y cancela el autoguardado pendiente: nunca se guarda con la tienda anterior) — evidencia: Vitest | Pendiente |
| T007 | [US1] Registrar errores de guardado solo con el código de la RPC (sin cabecera ni cliente) — evidencia: test que espía `console.error` | Pendiente |
| T008 | Guards de la historia: `pnpm lint`, `pnpm build`, `pnpm test`, `pnpm estilos:check`, `pnpm matriz:check`, `pnpm tareas:check`, `pnpm docs:check` — evidencia: salida | Pendiente |

**Checkpoint F-VTA-46**: historia entregada y verificada.

## Phase 2: F-VTA-47 · Carga en grilla en el comprobante (US2)

| Tarea | Descripción | Estado |
|---|---|---|
| T009 | Re-verificar T001 (MSF-1078) antes de empezar — evidencia: salida | Pendiente |
| T010 | [US2] Vitest primero de `resolverEnter` y `buscarCoincidencias`: código de barras por igualdad sin permiso de Ventas, SKU exacto, primera por nombre, caracteres del filtro (`,` `(` `%`), error de red sin bucle, sin coincidencias — evidencia: rojo | Pendiente |
| T011 | [US2] Vitest primero de `BuscadorProductoGrilla`: Enter, flechas, Escape, escáner sin esperar la lista, «No encontramos productos» que conserva el texto, foco al renglón tras agregar, anuncio «Agregado: …», tope y `disabled` — evidencia: rojo | Pendiente |
| T012 | [US2] Implementar `lib/buscarProductoGrilla.ts` y `components/base/BuscadorProductoGrilla.tsx` (lista con `renderOpcionProducto`, imágenes solo con la lista abierta, estilos del tema) — evidencia: Vitest verde y `pnpm estilos:check` | Pendiente |
| T013 | [US2] `LineasComprobante`: reemplazar `AgregarProductoDialog` por el renglón (suma de unidad con `conProductoAgregado`, solo con `edicion` y editable), borrar `AgregarProductoDialog` y su test; ajustar `LineasComprobante.test.tsx` — evidencia: Vitest verde, sin referencias a «Agregar producto» en el comprobante | Pendiente |
| T014 | [US2] Test de paridad: los precios, escala, IVA, disponible y totales de la línea agregada por el renglón son los que devuelve la base (RPC simulada igual que en los tests actuales) — evidencia: Vitest | Pendiente |
| T015 | [US2] Ayuda de la pantalla y `docs/producto/ventas-comprobantes.md`; `pnpm prototipo:check` | Pendiente |
| T016 | Guards de la historia (como T008) y comparación lado a lado con el prototipo (`pnpm --filter @platform/web pantallas:capturar`) — evidencia: salida | Pendiente |

**Checkpoint F-VTA-47**: historia entregada y verificada.

## Phase 3: F-STK-21 · Carga en grilla en ingreso y carga en lote (US3)

| Tarea | Descripción | Estado |
|---|---|---|
| T017 | [US3] Vitest primero de `IngresoMercaderiaForm`: sin línea vacía inicial, Enter agrega, repetido suma 1, «Cargá al menos un producto», tope de 100 con aviso, «Limpiar», stock solo al «Registrar ingreso», clave de idempotencia intacta — evidencia: rojo | Pendiente |
| T018 | [US3] Vitest primero de `LoteStockForm` con los mismos casos y «Confirmar» — evidencia: rojo | Pendiente |
| T019 | [US3] `lib/ingresos.ts`, `lib/lotes.ts` y los dos formularios: lista sin líneas vacías, renglón compartido, quitar «Agregar producto» y desplegables por línea; cantidad y costo editables como hoy — evidencia: Vitest verde | Pendiente |
| T020 | [US3] Tests «cambiar de empresa»: ingreso conserva líneas y registra con la tienda del campo; lote no depende de la empresa — evidencia: Vitest | Pendiente |
| T021 | [US3] Ayuda y manual (`ingreso-de-mercaderia.md`, `stock-lotes-e-inventario.md`); `pnpm prototipo:check` | Pendiente |
| T022 | Guards de la historia (como T008) y comparación con los prototipos — evidencia: salida | Pendiente |

**Checkpoint F-STK-21**: historia entregada y verificada.

## Phase 4: Cierre

| Tarea | Descripción | Estado |
|---|---|---|
| T023 | E2E `apps/web/e2e/lineas-en-grilla.e2e.ts` (presupuesto nuevo → producto → guardado solo → segundo producto → recargar; ingreso con dos productos) — evidencia: corrida del job E2E | Pendiente |
| T024 | Capturas del manual con `pnpm docs:capturas` (comprobante, ingreso, lote) o declarar en el PR por qué no corresponde — evidencia: PR | Pendiente |
| T025 | `docs/roadmap-template.md`: estado y link de MSF-1119 al mergear — evidencia: diff | Pendiente |
