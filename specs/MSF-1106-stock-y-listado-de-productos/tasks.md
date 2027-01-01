# Tasks · MSF-1106 Stock y listado de productos

**Spec:** [`spec.md`](./spec.md) · **Plan:** [`plan.md`](./plan.md).

Las tareas van en tabla porque esta spec se mergea sin implementar y el merge rechaza cualquier casilla abierta. Al implementar cada fase, el orquestador las escribe como casillas en su side-car `tasks/<HISTORIA>.md`, `pnpm tareas:consolidar` las vuelca acá y `pnpm tareas:check` exige cerrarlas: se hacen con evidencia o se cierran con `Desvío:` y seguimiento trazado. Una fase por corrida de `/speckit-implement`.

| Tracker | Historia | Fase | Tareas |
|---|---|---|---|
| — | Base compartida | 1 | T001–T004 |
| MSF-1107 | F-STK-19 · Stock por categorías y «Reservado» | 2 | T005–T017 |
| MSF-1108 | F-STK-20 · «Compra a nombre de» | 3 | T018–T027 |
| MSF-1109 | F-CAT-19 · Vista por categoría | 4 | T028–T036 |
| MSF-1110 | F-CAT-20 · Accesos y orden | 5 | T037–T040 |
| — | Cierre | 6 | T041–T044 |

## Fase 1: Base compartida

| Tarea | Historia | Descripción | Archivo |
|---|---|---|---|
| T001 | Base | pgTAP primero: `codigo_web` (recorte, vacío→nulo, largo, sin dato) y `crear_producto`/`actualizar_producto` con el parámetro nuevo; sin sobrecargas ambiguas | `supabase/tests/database/productos_codigo_web.test.sql` |
| T002 | Base | Migración `codigo_web` en `dominio.productos`, reemplazo de firma de `crear_producto`/`actualizar_producto` (mismos permisos) y columna en `v_productos_listado`; reversión documentada | `supabase/migrations/…_productos_codigo_web.sql` |
| T003 | Base | pgTAP primero y migración de `private.categoria_rama(uuid)` (3 niveles, otra organización, sin grant a `authenticated`) | `supabase/migrations/…_categoria_rama.sql`, `supabase/tests/database/` |
| T004 | Base | Extender `FiltroEmpresa` con la variante desplegable con buscador (test propio); `pnpm ui:empresas:check` en verde | `apps/web/src/components/pagina/FiltroEmpresa.tsx` |

**Checkpoint:** Migraciones aplican en limpio; `pnpm test:db` en verde.

## Fase 2: F-STK-19 · Stock por categorías y «Reservado» (MSF-1107)

| Tarea | Historia | Descripción | Archivo |
|---|---|---|---|
| T005 | US1 | pgTAP primero: `stock_resumen_categorias` (CA-STK-19-1, -3, -4), visibilidad con una empresa y con «Todas», `fuera_de_tienda`, «Sin categoría», aislamiento entre organizaciones y empresas, valores inválidos (período incompleto, invertido o de más de 366 días), `anon` cerrado | `supabase/tests/database/stock_resumen_categorias.test.sql` |
| T006 | US1 | Migración `stock_resumen_categorias` con contrato de Mercado Libre vacío y período opcional | `supabase/migrations/…_stock_categorias.sql` |
| T007 | US1 | pgTAP y migración de las RPC de lectura por pantalla con `p_categoria`/`p_sin_categoria`: `listar_stock`, `listar_movimientos_resumen`, `listar_mas_vendidos_categoria`, `listar_toma_inventario` (firmas definidas aquí, tope de filas, estados cerrados) | `supabase/migrations/…_stock_categorias.sql`, `supabase/tests/database/` |
| T008 | US1 | Vitest primero: `ArbolCategoriasStock` (abrir/cerrar, sumas, tandas, «Cargar más», vacío, error con reintentar, «Sin categoría») | `apps/web/src/components/stock/ArbolCategoriasStock.test.tsx` |
| T009 | US1 | Componente `ArbolCategoriasStock` con tandas por `IntersectionObserver` | `apps/web/src/components/stock/ArbolCategoriasStock.tsx` |
| T010 | US1 | Stock actual: selector Lista / Por categorías, columna «Mercado Libre» («Sin publicar», «en N cuentas»), aviso de productos fuera y textos de «Reservado» (RF-STK-19-7) | `apps/web/src/pages/stock/list.tsx` |
| T011 | US1 | Movimientos → resumen por producto: vista por categorías, columna «Mercado Libre» y vendidas del período | `apps/web/src/pages/stock/movimientos.tsx` |
| T012 | US1 | Más vendidos: vista por categorías, tienda y vendidas del período | `apps/web/src/pages/stock/mas-vendidos.tsx` |
| T013 | US1 | Toma de inventario: vista por categorías y conteo por depósito | `apps/web/src/pages/stock/toma-inventario.tsx` |
| T014 | US1 | Vitest por pantalla de stock: selector de vista, mismas sumas (CA-STK-19-5) y aserción del texto de «Reservado» y «los pedidos y presupuestos de la web no reservan» (RF-STK-19-7); test de que las cuatro usan `ArbolCategoriasStock` | `apps/web/src/pages/stock/*.test.tsx` |
| T015 | US1 | Test de empresa activa en las cuatro pantallas: cambiar de empresa y a «Todas mis empresas» recarga todo, descarta la categoría no visible y cierra «Registrar movimiento» con aviso | `apps/web/src/pages/stock/*.empresa.test.tsx` |
| T016 | US1 | E2E: filtrar por categoría, depósito y SKU; leer «Reservado» (CA-STK-19-1, -2, -6) | `apps/web/e2e/stock-por-categorias.e2e.ts` |
| T017 | US1 | Documentación: `docs/producto/stock-*.md`, `docs/tecnico/`, ayuda y `manualPorDestino.ts`; capturas `pnpm docs:capturas` | `docs/`, `apps/web/src/ayuda/` |

**Checkpoint:** US1 demostrable; ninguna tarea abierta.

## Fase 3: F-STK-20 · «Compra a nombre de» (MSF-1108)

| Tarea | Historia | Descripción | Archivo |
|---|---|---|---|
| T018 | US2 | pgTAP primero: `nombres_compra` (sembrado, duplicado sin mayúsculas, igual a una empresa, tope de 200, inmutables salvo la baja de la organización —con prueba de baja—, permisos, RLS, `anon`, evento `nombre_compra.creado`), ingreso con nombre, ingreso anterior intacto (CA-STK-20-1…-3) | `supabase/tests/database/nombres_compra.test.sql` |
| T019 | US2 | Migración `dominio.nombres_compra` (privilegios explícitos, `unique (id, organizacion_id)`), siembra y rutina de alta, `crear_nombre_compra`, `listar_opciones_compra`, alta en `conjuntos_exportacion_total()` (partiendo de la lista vigente de `origin/dokploy`) y en `baja_organizacion`; evento declarado en el seed de `registro_inalterable.test.sql` | `supabase/migrations/…_nombres_compra.sql`, `supabase/tests/database/registro_inalterable.test.sql` |
| T020 | US2 | pgTAP primero: ingreso a nombre de un nombre en `registrar`, `listar` (filtro «Ver compras de», CA-STK-20-4), `detalle`, anulación, archivado e historial de costos | `supabase/tests/database/ingresos_a_nombre_de.test.sql` |
| T021 | US2 | Migración: `empresa_id` nullable con `check`, `nombre_compra_id`, reemplazo de firmas de `registrar_`/`listar_`/`detalle_ingreso_mercaderia` con `revoke`/`grant`, y corrección de `anular_ingreso_mercaderia`, `historial_costos_producto` y `archivo_ingresos_mercaderia` | `supabase/migrations/…_ingresos_a_nombre_de.sql` |
| T022 | US2 | Vitest primero: formulario (lista con buscador, «Agregar», sin duplicados) e historial (columna «A nombre de» y filtro) | `apps/web/src/components/stock/IngresoMercaderiaForm.test.tsx`, `HistorialIngresos.test.tsx` |
| T023 | US2 | Formulario: «Compra a nombre de» con buscador y «Agregar»; valor inicial = empresa activa, sin valor inicial con «Todas mis empresas» | `apps/web/src/components/stock/IngresoMercaderiaForm.tsx` |
| T024 | US2 | Historial: columna «A nombre de» (reemplaza «Tienda») y filtro «Ver compras de» | `apps/web/src/components/stock/HistorialIngresos.tsx` |
| T025 | US2 | Test de empresa activa: valor inicial y filtro al cambiar de empresa y con «Todas mis empresas»; lo ya elegido no se pisa | `apps/web/src/components/stock/IngresoMercaderiaForm.empresa.test.tsx` |
| T026 | US2 | E2E: ingreso a nombre de un nombre nuevo y de Mercado Libre; filtrar (CA-STK-20-1, -4) | `apps/web/e2e/ingresos-mercaderia.e2e.ts` |
| T027 | US2 | Documentación (`docs/producto/ingreso-de-mercaderia.md`, `docs/tecnico/ingreso-de-mercaderia.md`), ayuda, capturas, `pnpm der:check` | `docs/` |
| T048 | US2 | Fidelidad al prototipo (RF-STK-20-5…-8, CA-STK-20-5, -6): depósito de destino (migración `20270640000000`, pgTAP `ingresos_deposito_destino`), «Stock resultante», listas en chip, «Últimos ingresos», Vitest, E2E y documentación | `apps/web`, `supabase/` |

**Checkpoint:** US2 demostrable.

## Fase 4: F-CAT-19 · Vista por categoría (MSF-1109)

| Tarea | Historia | Descripción | Archivo |
|---|---|---|---|
| T028 | US3 | pgTAP primero: `listar_productos_por_categoria` completa — CA-CAT-19-1, -3; filtro Inactivos y Stock bajo, contadores y los cinco órdenes (CA-CAT-20-1, -2); vendidos 30 días con notas de crédito; tienda y «Todas»; aislamiento; límites, `anon` cerrado | `supabase/tests/database/productos_por_categoria.test.sql` |
| T029 | US3 | Migración `listar_productos_por_categoria` | `supabase/migrations/…_productos_por_categoria.sql` |
| T030 | US3 | Vitest primero: selector de vista, tabla, «—» sin código web, aviso de tomado, estados de carga y campo «Código web» en alta y edición | `apps/web/src/pages/productos/*.test.tsx` |
| T031 | US3 | Campo «Código web» en alta y edición del producto | `apps/web/src/pages/productos/create.tsx`, `edit.tsx` |
| T032 | US3 | Selector Listado / Por categoría en Productos; el listado actual sigue por defecto | `apps/web/src/pages/productos/list.tsx` |
| T033 | US3 | Vista «Por categoría» con selector de categoría, tabla, carga infinita y `MiniaturaProducto` | `apps/web/src/components/productos/` |
| T034 | US3 | Test de empresa activa: cambia de empresa y a «Todas», recarga y descarta la categoría no visible | `apps/web/src/pages/productos/por-categoria.empresa.test.tsx` |
| T035 | US3 | E2E: 22 unidades y 5 tomadas → 22 / 5 / 17; entrar a Productos se ve igual que hoy (CA-CAT-19-1, -2) | `apps/web/e2e/productos-por-categoria.e2e.ts` |
| T036 | US3 | Documentación (`docs/producto/catalogo-listado-y-categorias.md`), ayuda y capturas | `docs/` |

**Checkpoint:** US3 demostrable; el contrato de filtro, contadores y orden queda probado aquí (lo usa US4).

## Fase 5: F-CAT-20 · Accesos y orden (MSF-1110)

| Tarea | Historia | Descripción | Archivo |
|---|---|---|---|
| T037 | US4 | Vitest primero: accesos «Inactivos · N» y «Stock bajo · N» con contadores de la categoría y «Ordenar por» | `apps/web/src/components/productos/*.test.tsx` |
| T038 | US4 | Accesos y orden en la vista (la RPC y su pgTAP ya están en la fase 4) | `apps/web/src/components/productos/` |
| T039 | US4 | E2E: pulsar «Stock bajo» y ordenar por más vendidos (CA-CAT-20-1, -2) | `apps/web/e2e/productos-por-categoria.e2e.ts` |
| T040 | US4 | Documentación y capturas | `docs/` |

**Checkpoint:** US4 demostrable.

## Fase 6: Cierre

| Tarea | Historia | Descripción | Archivo |
|---|---|---|---|
| T041 | Cierre | Revisar la matriz pantalla↔criterios contra lo construido; `pnpm prototipo:check`, `pnpm matriz:check`, `pnpm der:check` | `specs/MSF-1106-stock-y-listado-de-productos/` |
| T042 | Cierre | Actualizar `docs/roadmap-template.md` (estado y link a la spec) | `docs/roadmap-template.md` |
| T043 | Cierre | `pnpm lint`, `pnpm build`, `pnpm test`, `pnpm docs:check`, `pnpm ui:empresas:check` | — |
| T044 | Cierre | Dejar anotados los supuestos a confirmar y cualquier desvío con su seguimiento | `specs/MSF-1106-stock-y-listado-de-productos/` |

**Checkpoint:** Épica cerrada.
