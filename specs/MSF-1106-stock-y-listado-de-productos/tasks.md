# Tasks · MSF-1106 Stock y listado de productos

**Spec:** [`spec.md`](./spec.md) · **Plan:** [`plan.md`](./plan.md). Las tareas van en tabla (spec sin implementar: ninguna casilla abierta suelta). Al implementar, cada fase las marca en su side-car `specs/MSF-1106-stock-y-listado-de-productos/tasks/<HISTORIA>.md` y `pnpm tareas:consolidar` las vuelca acá; ninguna queda sin cerrar (se hace con evidencia o se cierra con `Desvío:` y seguimiento trazado). Se implementa fase por fase.

| Tracker | Historia | Fase | Tareas |
|---|---|---|---|
| MSF-1107 | F-STK-19 | 2 | T004–T014 |
| MSF-1108 | F-STK-20 | 3 | T015–T024 |
| MSF-1109 | F-CAT-19 | 4 | T025–T033 |
| MSF-1110 | F-CAT-20 | 5 | T034–T038 |
| — | Cierre | 6 | T039–T042 |

## Fase 1: Base compartida

| Tarea | Historia | Descripción | Archivo |
|---|---|---|---|
| T001 | Base | Migración `codigo_web` en `dominio.productos` (columna, check, normalización) y reversión documentada | `supabase/migrations/` |
| T002 | Base (paralelizable) | pgTAP de `codigo_web`: recorte, vacío→nulo, largo, producto sin dato | `supabase/tests/database/` |
| T003 | Base | Helper `private.categoria_rama(uuid)` y pgTAP de la rama (3 niveles, otra organización) | `supabase/migrations/`, `supabase/tests/database/` |

**Checkpoint:** migraciones aplican en limpio; `pnpm test:db` en verde.

## Fase 2: F-STK-19 · Stock por categorías y «Reservado» (MSF-1107)

| Tarea | Historia | Descripción | Archivo |
|---|---|---|---|
| T004 | US1 | pgTAP primero: `stock_resumen_categorias` (CA-STK-19-1, -3, -4), `fuera_de_tienda`, sin categoría, permisos, `anon` cerrado |  |
| T005 | US1 | Migración `stock_resumen_categorias` y listados de stock con `categoria_id` (Stock, Movimientos, Más vendidos, Toma) con contrato de Mercado Libre vacío |  |
| T006 | US1 (paralelizable) | Vitest primero: `ArbolCategoriasStock` (abrir/cerrar, sumas, tandas, «Cargar más», vacío, error con reintentar) |  |
| T007 | US1 | Componente `ArbolCategoriasStock` y `SelectorTiendaStock` (desplegable con buscador) | `apps/web/src/components/stock/` |
| T008 | US1 | Stock actual: selector Lista / Por categorías, columna «Mercado Libre» («Sin publicar», «en N cuentas»), aviso de productos fuera, textos de «Reservado» | `pages/stock/list.tsx` |
| T009 | US1 (paralelizable) | Movimientos → resumen por producto: vista por categorías y columna «Mercado Libre» | `pages/stock/movimientos.tsx` |
| T010 | US1 (paralelizable) | Más vendidos: vista por categorías y tienda | `pages/stock/mas-vendidos.tsx` |
| T011 | US1 (paralelizable) | Toma de inventario: vista por categorías y conteo por depósito | `pages/stock/toma-inventario.tsx` |
| T012 | US1 | Test de empresa activa en las cuatro pantallas: cambiar de empresa recarga todo, descarta la categoría no visible y cierra «Registrar movimiento» con aviso |  |
| T013 | US1 | E2E: filtrar por categoría, depósito y SKU; leer «Reservado» (CA-STK-19-1, -2, -5, -6) |  |
| T014 | US1 | Documentación: `docs/producto/stock-*.md`, `docs/tecnico/`, ayuda y `manualPorDestino.ts`; capturas `pnpm docs:capturas` |  |

**Checkpoint:** US1 demostrable; ninguna tarea abierta.

## Fase 3: F-STK-20 · «Compra a nombre de» (MSF-1108)

| Tarea | Historia | Descripción | Archivo |
|---|---|---|---|
| T015 | US2 | pgTAP primero: `nombres_compra` (sembrado, duplicado sin mayúsculas, igual a una empresa, permisos, RLS, `anon`), ingreso con nombre, ingreso anterior intacto (CA-STK-20-1…-3) |  |
| T016 | US2 | Migración `dominio.nombres_compra`, siembra, `crear_nombre_compra`, `listar_opciones_compra` y `empresa_id` nullable con `check` de una sola referencia |  |
| T017 | US2 | Migración de `registrar_ingreso_mercaderia`, `listar_ingresos_mercaderia` (filtro y `a_nombre`) y `detalle_ingreso_mercaderia`; evento de actividad sin empresa; pgTAP del filtro (CA-STK-20-4) |  |
| T018 | US2 (paralelizable) | Vitest primero: formulario (lista con buscador, «Agregar», sin duplicados) e historial (columna y filtro) |  |
| T019 | US2 | Formulario: «Compra a nombre de» con buscador y «Agregar»; valor inicial = empresa activa | `IngresoMercaderiaForm.tsx` |
| T020 | US2 | Historial: columna «A nombre de» (reemplaza «Tienda») y filtro «Ver compras de» | `HistorialIngresos.tsx` |
| T021 | US2 | Test de empresa activa: valor inicial y filtro al cambiar de empresa; lo ya elegido no se pisa |  |
| T022 | US2 | E2E: ingreso a nombre de un nombre nuevo y de Mercado Libre; filtrar (CA-STK-20-1, -4) |  |
| T023 | US2 | Actualizar `docs/producto/ingreso-de-mercaderia.md`, `docs/tecnico/ingreso-de-mercaderia.md` y ayuda; capturas |  |
| T024 | US2 | Verificar `pnpm der:check` y la lista de exportación total (`conjuntos_exportacion_total`) para la tabla nueva |  |

**Checkpoint:** US2 demostrable.

## Fase 4: F-CAT-19 · Vista por categoría (MSF-1109)

| Tarea | Historia | Descripción | Archivo |
|---|---|---|---|
| T025 | US3 | pgTAP primero: `listar_productos_por_categoria` (CA-CAT-19-1, -3), vendidos 30 días con notas de crédito, tienda, permisos |  |
| T026 | US3 | Migración `listar_productos_por_categoria` y `codigo_web` en `v_productos_listado` |  |
| T027 | US3 (paralelizable) | Vitest primero: selector de vista, tabla, «—» sin código web, aviso de tomado, estados de carga |  |
| T028 | US3 | Campo «Código web» en alta y edición del producto | `pages/productos/create.tsx`, `edit.tsx` |
| T029 | US3 | Selector Listado / Por categoría en Productos; el listado actual sigue por defecto | `pages/productos/list.tsx` |
| T030 | US3 | Vista «Por categoría» con selector de categoría, tabla y miniatura con zoom (`MiniaturaProducto`) |  |
| T031 | US3 | Test de empresa activa: cambia de empresa, recarga, descarta la categoría no visible |  |
| T032 | US3 | E2E: 22 unidades y 5 tomadas → 22 / 5 / 17; entrar a Productos se ve igual que hoy (CA-CAT-19-1, -2) |  |
| T033 | US3 | Documentación (`docs/producto/catalogo-listado-y-categorias.md`), ayuda y capturas |  |

**Checkpoint:** US3 demostrable.

## Fase 5: F-CAT-20 · Accesos y orden (MSF-1110)

| Tarea | Historia | Descripción | Archivo |
|---|---|---|---|
| T034 | US4 | pgTAP primero: contadores de inactivos y stock bajo, filtro y todos los órdenes (CA-CAT-20-1, -2) |  |
| T035 | US4 | Accesos «Inactivos · N» y «Stock bajo · N» y «Ordenar por» en la vista | `pages/productos/` |
| T036 | US4 (paralelizable) | Vitest: accesos, contadores por categoría, orden |  |
| T037 | US4 | E2E: pulsar «Stock bajo» y ordenar por más vendidos |  |
| T038 | US4 | Documentación y capturas |  |

**Checkpoint:** US4 demostrable.

## Fase 6: Cierre

| Tarea | Historia | Descripción | Archivo |
|---|---|---|---|
| T039 | — | Revisar la matriz pantalla↔criterios contra lo construido y `pnpm prototipo:check`, `pnpm matriz:check`, `pnpm der:check` |  |
| T040 | — | Actualizar `docs/roadmap-template.md` (estado y link a la spec) |  |
| T041 | — | `pnpm lint`, `pnpm build`, `pnpm test`, `pnpm docs:check`, `pnpm ui:empresas:check` |  |
| T042 | — | Dejar anotados los supuestos a confirmar y cualquier desvío con su seguimiento |  |
