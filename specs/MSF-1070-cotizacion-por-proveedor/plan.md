# Plan: Cotización por proveedor (MSF-1070)

**Spec**: [`spec.md`](./spec.md) · **Decisiones**: [`decisiones.md`](./decisiones.md) · **Historias**: F-PRE-16 (MSF-1071), F-PRE-17 (MSF-1072), F-PRE-18 (MSF-1073, en dos fases).

## Enfoque

- **Aditivo y al leer**: nada de lo guardado se reescribe. La nueva fuente de dólar entra por **un punto único** (`private.cotizacion_producto`) y se cambia, función por función, cada lugar que hoy llama a `private.a_pesos` con un producto a mano. El General no se toca.
- **Orden por riesgo**: 1) tablas y pantalla de gestión (sin efecto en precios), 2) cargas e historial (sin efecto en precios: nadie usa aún el dólar del proveedor), 3) el motor (único paso que cambia lo que se ve, con su gate de catálogo primero), 4) superficies restantes. Cada fase se mergea y verifica sola.
- **Sin bandera**: las asignaciones nacen vacías (sin fila = USD + General), así que el comportamiento es idéntico al de hoy hasta que el administrador asigne un dólar. Es la forma de reversión funcional: borrar las asignaciones.

## Esquemas (Principio VII; re-verificado en spec, plan y tareas)

`tipos_dolar`, `proveedor_moneda_dolar` y las columnas nuevas de `cotizaciones` → `dominio` (dato de negocio). RPC → `public`. Cálculo → `private`. Ninguna tabla va a `public`.

## Modelo (resumen; el DER completo está en la spec)

- `dominio.tipos_dolar(id, organizacion_id, nombre, valor numeric(14,4) > 0, activo, creado_por, creado_en, updated_at)`; `unique (id, organizacion_id)`; índice único `(organizacion_id, lower(nombre))`; `check` que impide «general» y «propio» como nombre.
- `dominio.proveedor_moneda_dolar(proveedor_id unique, organizacion_id, moneda_costo, dolar_modo, tipo_dolar_id, valor_propio, updated_at)`; FK compuestas `(proveedor_id, organizacion_id)` y `(tipo_dolar_id, organizacion_id)` con `on delete restrict`; `check` de coherencia (modo `tipo` ⇒ tipo y sin valor propio; `propio` ⇒ valor y sin tipo; `general` ⇒ ninguno; moneda `ARS` ⇒ modo `general`).
- `dominio.cotizaciones`: `tipo_dolar_id`, `proveedor_id` (FK compuestas), `tipo_dolar_nombre`, `costos_recalculados int default 0`, `check (tipo_dolar_id is null or proveedor_id is null)`. Índice `(organizacion_id, tipo_dolar_id, cargada_en desc)`.
- RLS en las tres: `organizacion_id = private.organizacion_id()` y `nivel_seccion('cotizacion_dolar')` ≥ `lectura`; sin política de escritura; `revoke all … from public, anon, authenticated`; `grant select … to authenticated`; `grant … to service_role`; ambas nuevas dentro de `conjuntos_exportacion_total()` partiendo de la **última** versión vigente en `origin/dokploy` (trampas T1, T4, T6).

## Migraciones (numeración por encima de la máxima de `origin/dokploy`, hoy `20270608000100`; renumerar al integrar)

| Migración | Fase | Contenido (reversión en el encabezado) |
|---|---|---|
| `20270609000000_tipos_dolar.sql` | 1 | Tabla `tipos_dolar`, RLS, grants, RPC `guardar_tipo_dolar`, `cambiar_estado_tipo_dolar`, `eliminar_tipo_dolar` (con actividad y bloqueo optimista por `updated_at`) |
| `20270609000100_proveedor_moneda_dolar.sql` | 1 | Tabla, RLS, RPC `asignar_dolar_proveedor`, `listar_proveedores_dolar` (invoker, sin CUIT) |
| `20270609000200_tipos_dolar_exportacion_y_eventos.sql` | 1 | `conjuntos_exportacion_total()` (lista completa vigente + 2 filas) y filas de `tipos_evento_actividad` |
| `20270609000300_cotizaciones_tipo_dolar.sql` | 2 | Columnas y `check` en `cotizaciones`, triggers de inmutabilidad ampliados, filtro `General` en **todo** lector existente (`cotizacion_vigente`, aviso de Inicio, variación, `listar_cotizaciones`), RPC `previsualizar_cotizaciones_tipos`, `guardar_cotizaciones_tipos` (atómica, `p_confirmar` >15 %), `previsualizar_dolar_proveedor` |
| `20270609000400_cotizacion_producto.sql` | 3 | `private.cotizacion_producto`, `private.a_pesos_producto` (definer, `search_path = ''`, deduce la organización del producto) |
| `20270609000500…` | 3 | Un archivo por familia de funciones migradas (vista `productos_precio_costo`, `precio_*`, precio propio y promociones, tienda y presupuesto, `confirmar_comprobante`, analítica de margen, simulador e impacto): `create or replace` con la **definición vigente** más el cambio |

Reversión funcional de la fase 3: restaurar cada función a su cuerpo anterior (se cita la migración de origen en el encabezado) y borrar las dos funciones nuevas; no hay datos que migrar.

## Lectores de `cotizaciones` y lugares de conversión (inventario)

El inventario se **genera por código** (no a mano) y vive en un test pgTAP `supabase/tests/database/cotizacion_producto_catalogo.test.sql`: recorre `pg_proc`/`pg_views` buscando `a_pesos(` y compara con una lista explícita de excepciones (General: carga, vista previa del General, aviso de Inicio, `cotizacion_sugerida`). Familias cubiertas: costo y margen (`productos_precio_costo`), precio central y final (`precio_para*`, `precio_final_publico*`, `precio_sin_sesion`), precio propio y promociones, listas de cliente, motor de presupuesto y tienda, comprobantes (`confirmar_comprobante*`, `guardar_lineas_comprobante`), analítica y márgenes, simulador e impacto del dólar. Del lado web: `lib/precios.ts`, `lib/productosListado.ts`, `components/precios/*`, `FormularioProducto`, `pages/ventas/presupuestos.tsx`, `tienda-publica/lista/DialogoPresupuesto.tsx`, `lib/tiendaPedido.ts` y la tarjeta del Inicio: ninguno convierte por su cuenta; muestran lo que devuelve el servidor (se verifica con un grep guardián en Vitest y se corrige lo que convierta en el cliente).

## Seguridad (resumen; decisiones D7, D8, D10, D11, D13)

Conversión `definer` que deduce la organización del producto; tablas nuevas sin acceso de `anon`; escritura solo por RPC con `cotizacion_dolar` = `edicion`; confirmación >15 % en el servidor; `cargada_por` fijado por la base; costos solo con `rentabilidad`; listado sin CUIT ni contacto y conteo bajo RLS; historial con `check` de exclusión y triggers append-only extendidos; `cotizacion` de línea solo la calcula el servidor.

## Pruebas por riesgo

- **pgTAP (TDD primero)**: dólar efectivo (casos R1), aislamiento entre organizaciones, permisos por rol, `anon`, integridad referencial (`restrict`, FK compuestas), confirmación >15 %, concurrencia por tipo, cargar un tipo no cambia `cotizacion_para`, comprobante confirmado inmutable, catálogo de `a_pesos`.
- **Vitest**: vista «Por proveedor», diálogos, vista previa, historial con filtro y «Cargar más», **cambio de empresa activa**, permisos (lectura/edición/sin `rentabilidad`).
- **E2E (Playwright)**: crear tipo → asignarlo a un proveedor → ver costo y precio de un producto cambiar → confirmar una venta y verificar su cotización guardada.
- **Documentación**: `docs/cotizacion-por-proveedor.md`, ayuda y manual con capturas (`pnpm docs:capturas`), `docs/roadmap-template.md` al cierre.

## Fases

1. **F-PRE-16** · tipos y asignación (migraciones 1–3, RPC, pantalla y selector).
2. **F-PRE-17** · cargas, vista previa e historial (migración 4, UI de guardado e historial).
3. **F-PRE-18a** · motor (gate de catálogo, funciones nuevas, migración de cada familia, comprobantes). Primera tarea: el test de catálogo.
4. **F-PRE-18b** · superficies de panel, reportes y publicaciones, y verificación extremo a extremo.
5. **Cierre** · documentación, capturas, roadmap.
