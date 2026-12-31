# Plan: Líneas en grilla (MSF-1119)

**Spec**: [`spec.md`](./spec.md) · **Decisiones**: [`decisiones.md`](./decisiones.md) · **Estado**: spec redactada, sin implementar.

## Enfoque

- **Solo frontend (`apps/web`)**: ninguna migración, tabla ni RPC nueva (D1). Todo se apoya en `crear_comprobante`, `guardar_comprobante`, `guardar_lineas_comprobante` y consultas al catálogo con la RLS vigente.
- **Un componente, tres pantallas** (D2): `components/base/BuscadorProductoGrilla.tsx` nace en la historia del comprobante y las pantallas de stock lo reusan.
- **Una cola de escrituras** (D8b): un hook `useAutoguardadoComprobante` serializa creación, líneas y cabecera; es el corazón de F-VTA-46.
- **Orden por dependencia**: F-VTA-46 (autoguardado) → F-VTA-47 (renglón en el comprobante, que extrae el componente) → F-STK-21 (lo reusa). Cada historia, un PR (regla del repo); **no se empieza F-VTA-46 ni F-VTA-47 si MSF-1078 tiene un PR abierto sobre `LineasComprobante` o `pages/ventas/comprobante.tsx`** (D18).

## Esquemas (Principio VII, re-verificado en spec, plan y tareas)

Sin objetos de base nuevos: no hay tabla, función ni columna que ubicar en `public`, `dominio` ni `private`.

## Estructura

| Archivo | Cambio |
|---|---|
| `apps/web/src/components/base/BuscadorProductoGrilla.tsx` (+ test) | **Nuevo**: campo con borde punteado, lista de coincidencias (combobox accesible, `renderOpcionProducto`), «No encontramos productos», tope opcional, anuncio «Agregado: …» |
| `apps/web/src/lib/buscarProductoGrilla.ts` (+ test) | **Nuevo**: `resolverEnter(texto)` (código de barras por igualdad en `productos.codigo_barras` → SKU exacto → primera por nombre) y `buscarCoincidencias` sobre `buscarProductosConAviso` |
| `apps/web/src/hooks/useAutoguardadoComprobante.ts` (+ test) | **Nuevo**: cola única, espera de 1 s de la cabecera, estados `guardando`/`guardado`/`error`, reintento de la primera línea (3 intentos), conflicto `PT412` |
| `apps/web/src/pages/ventas/comprobante.tsx` | Quita «Guardar cambios» del borrador creado (F-VTA-46) y «Crear» del comprobante nuevo (F-VTA-47); crea el borrador al primer producto; cliente por defecto Consumidor final; estado de guardado en el encabezado; cancela el autoguardado al cambiar de empresa |
| `apps/web/src/components/ventas/LineasComprobante.tsx` | Reemplaza `AgregarProductoDialog` por el renglón |
| `apps/web/src/components/ventas/AgregarProductoDialog.tsx` y su test | **Se borran** cuando nada los importe |
| `apps/web/src/components/stock/IngresoMercaderiaForm.tsx`, `LoteStockForm.tsx`, `lib/ingresos.ts`, `lib/lotes.ts` | Sin línea vacía inicial; renglón al final; suma de unidad; tope de 100 con aviso; «Limpiar» deja solo el renglón |
| Ayuda (`ayuda/contenidos/…`), `docs/producto/ventas-comprobantes.md`, `ingreso-de-mercaderia.md`, `stock-lotes-e-inventario.md` y capturas | Actualización |

## Decisiones técnicas con su porqué

- **Cola en un hook y no en la pantalla**: `comprobante.tsx` ya tiene 1.184 líneas; el hook se prueba aislado con temporizadores falsos y RPC simuladas.
- **`resolverEnter` sin RPC de mostrador**: la RPC exige permiso de Ventas y 13 dígitos exactos; la igualdad sobre `codigo_barras` con la RLS del catálogo sirve a las tres pantallas.
- **La línea agregada se calcula sobre el estado confirmado + lo encolado**, no sobre el último estado pintado, para que dos Enter rápidos no se pisen (`reemplazarLineas` reemplaza todo el conjunto).
- **Creación y navegación (D8c)**: `crearComprobante` devuelve `updated_at` (o la cola relee); la cola se vacía antes de pasar de `/nuevo` a `/:id` y la pantalla recibe el comprobante por `location.state`; el cambio de cliente encola `guardar_lineas_comprobante` tras guardar la cabecera.
- **Entrega por historia (D17b)**: F-VTA-46 autoguarda borradores ya creados y deja «Crear» en el nuevo; F-VTA-47 trae el renglón y la creación al primer producto.
- **Disponible en la lista (D14b)**: solo comprobante, `disponibleParaVenta` para las primeras 8 opciones, «—» si falla.
- **Estado «No se pudo guardar»** conserva `formulario` y líneas mostradas; el reintento reusa el `id` ya creado.

## Pruebas por riesgo

| Riesgo | Prueba |
|---|---|
| Dos escrituras que se pisan, borrador duplicado | Vitest del hook con dos Enter antes de que responda `crear_comprobante` |
| Borrador vacío por abrir/salir | Vitest de la pantalla: sin escritura mientras no haya producto |
| Pérdida de lo cargado ante un fallo | Vitest: RPC que falla → formulario intacto → «Reintentar» |
| Guardar con la tienda equivocada al cambiar de empresa | Vitest «cambiar de empresa» por pantalla (matriz) |
| Permisos | Vitest: sin `edicion` o comprobante cerrado no hay renglón |
| Escáner sin permiso de Ventas | Vitest de `resolverEnter` con `codigo_barras` y sin RPC |
| Regresión de cálculo | Los tests actuales de `LineasComprobante`, ingreso y lote siguen en verde |
| Recorrido | E2E `lineas-en-grilla.e2e.ts` |

## Documentación y cierre

Ayuda y manual de las tres pantallas, capturas con `pnpm docs:capturas`, `docs/roadmap-template.md` al mergear, `pnpm prototipo:check`, `pnpm matriz:check`, `pnpm der:check`, `pnpm estilos:check`, `pnpm tareas:check` y `pnpm docs:check`.
