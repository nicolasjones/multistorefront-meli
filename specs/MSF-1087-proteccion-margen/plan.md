# Plan: Protección de margen (MSF-1087)

**Spec**: [`spec.md`](./spec.md) · **Decisiones**: [`decisiones.md`](./decisiones.md) · **Historias**: F-PRE-30 (MSF-1088, entregada) · F-PRE-31 (MSF-1089) · F-PRE-32 (MSF-1090). **Un PR por historia**, en ese orden; `tasks.md` no se toca en los PR de historia (marcas en `tasks/<HISTORIA>.md`).

## Enfoque

Aditivo y sin efecto en precios: una columna nulable, dos parámetros opcionales en las RPC de producto, una función de cálculo y la tarjeta en la ficha. Hasta que MSF-1078/1132 llamen la función, nada cambia (reversión funcional = vaciar el campo).

## Esquemas (Principio VII; re-verificado)

Columna en `dominio.productos` (dato de negocio del producto); función en `private`; RPC existentes en `public`. Sin tabla nueva (por eso no aplican `grant … service_role` de T1 ni la exportación total de T4: la tabla ya está incluida).

## Migraciones (numeración por encima de la máxima de `origin/dokploy`; al implementar se renumeraron a `20270617…`, por encima de `20270616000900`)

| Migración | Contenido |
|---|---|
| `20270617000000_productos_descuento_maximo.sql` | `alter table … add column descuento_maximo numeric(5,2)` con `check` 0–100; `grant insert, update (descuento_maximo) to authenticated`; `private.descuento_con_tope` (`security definer`, filtro explícito por `p_organizacion`; `revoke … from public, anon, authenticated`, solo `service_role`); reversión en el encabezado |
| `20270617000100_productos_rpc_descuento_maximo.sql` | Para cada RPC: `drop function` de la **firma vigente exacta**, `create` partiendo de **su** última definición — `actualizar_producto` en `20270507410000`, `crear_producto` en `20261022120900` (re-verificar con `grep` por función al implementar) — con los parámetros nuevos al final y `default`; `revoke … from public, anon` y `grant execute … to authenticated` sobre la firma nueva; chequeo `42501` explícito dentro. Además redefine `private.conservar_updated_at_producto()` y `private.registrar_actividad_producto_editado()` (`20261022120900:284-333`) sumando `descuento_maximo` a las tuplas `new`/`old` (incluida la rama de `activo`) |

## Web

- `apps/web/src/lib/productos.ts`: campo `descuento_maximo` (texto en el formulario), validación 0–100 con ≤ 2 decimales (acepta coma), mapeo a `p_descuento_maximo` (+ `p_cambiar_descuento_maximo` al editar), lectura de la fila. La ficha lee el valor de la misma fuente que hoy usa para `disponibilidad_manual` (se verifica al implementar); **no se agrega a la vista de listado** salvo que haga falta, y T004 cubre vistas además de funciones.
- Tarjeta «Descuento por monto» en el formulario de producto compartido por alta y edición (componentes del template; un único `TextField` numérico con adorno `%`); deshabilitada sin `productos` = edición.
- `duplicarProducto.ts`: copia el campo.
- Ayuda (`ayuda/contenidos`, `manualPorDestino.ts` si corresponde), `docs/producto/…` y `docs/proteccion-margen.md` con el contrato D4 para MSF-1078/1132; capturas con `pnpm docs:capturas`.

## Pruebas por riesgo

- **pgTAP (primero)**: columna y `check`; la función (casos 2.1–2.2, ajeno, inexistente, nulo, llamada `definer` con producto de otra organización, sin permiso de lectura, `authenticated` no ejecuta); RPC (**una sola sobrecarga** de cada una, `42501` en las dos RPC; el `update` directo de un rol sin edición afecta 0 filas y deja el valor intacto (la política `productos_update` filtra con `using`, no lanza error); rol de solo lectura, `p_cambiar = false` ignora el valor, `default` no pisa, vaciar = nulo vs `0`, bloqueo optimista); `anon` y sesión de cuenta web sin lectura; **catálogo** (SC-005 a–d); **regresión de precios** (SC-006); cambiar solo el máximo mueve `updated_at` y deja `producto.editado`; la exportación total sigue completa.
- **Vitest**: validación y mapeo; tarjeta (valor, vacío, `0`, errores, deshabilitada por permiso, alta, duplicado); cambio de empresa activa no altera el campo.
- **E2E (Playwright)**: editar un producto → guardar `15` → recargar y verlo → vaciarlo.
- **Seguridad**: SR-001–SR-003 en pgTAP; sin secretos ni superficie nueva.

## Documentación

`docs/proteccion-margen.md`, ayuda y manual con capturas, `pnpm der:check`, `pnpm docs:check`, y al cierre la fila de `docs/roadmap-template.md`.


---

# F-PRE-31 · Margen mínimo (MSF-1089)

**Rama**: `epic/MSF-1087-margen-minimo` · decisiones D13–D20, D24–D26.

## Enfoque

Dos columnas nulables, tres RPC con parámetros opcionales, dos funciones de cálculo y el aviso al guardar. Aditivo: sin mínimo cargado, nada cambia.

## Esquemas (Principio VII; re-verificado)

Columnas en `dominio.precios_empresa` y `dominio.productos`; funciones en `private`; RPC en `public`. Sin tabla nueva (no aplican T1 ni T4: las dos tablas ya están en la exportación total, pero hay que **agregar las dos columnas nuevas a `private.exportacion_total_columnas`**, como se hizo con `descuento_maximo`; no se redefine `conjuntos_exportacion_total()`).

## Migraciones (numeración por encima de la máxima de `origin/dokploy` al implementar; re-verificar y renumerar con `git mv`)

| Migración | Contenido |
|---|---|
| `…_margen_minimo.sql` | Columnas con `check` ≥ 0; `grant insert, update (margen_minimo)` a `authenticated` en `dominio.productos` (en `precios_empresa` la escritura es solo por RPC, sin grant directo; verificar al implementar); `private.margen_minimo_efectivo` y `private.producto_bajo_minimo` (`security definer`, `search_path = ''`, filtro explícito de organización, `revoke … from public, anon, authenticated`, `grant … to service_role`); filas de `exportacion_total_columnas`; tipos de evento en `public.tipos_evento_actividad` (sensibles); reversión en el encabezado |
| `…_margen_minimo_rpc.sql` | `drop function` de la **firma vigente exacta** y `create` de `guardar_regla_precio_empresa` (parte de la vigente en `20270507420000`; re-verificar con `grep`), `crear_producto` y `actualizar_producto` (parten de `20270617000100`) con los parámetros nuevos; `revoke`/`grant` sobre la firma nueva; chequeo `42501` dentro; registro de `producto.precio_bajo_minimo` y `precios.bajo_minimo_lote` por cálculo del servidor; redefine los dos triggers de `updated_at` y Actividad con `margen_minimo` en las tuplas. `fijar_precio_propio` y `aplicar_actualizacion_precios` se redefinen **partiendo de su última versión** para registrar el evento |
| `…_margen_minimo_previa.sql` | RPC de solo lectura `public.previsualizar_margen_minimo(p_producto, p_precio, p_empresa)` y la de cantidad para regla de empresa y masivo (`security invoker`, exige `rentabilidad` ≥ lectura, `42501`; revoke/grant explícitos) que alimentan el aviso sin que la web calcule con el costo |

## Web

- `lib/productos.ts` y `duplicarProducto.ts`: campo `margen_minimo` (validación ≥ 0 con ≤ 2 decimales, vacío = nulo, coma, mensaje «Ingresá un porcentaje de 0 o más.»).
- Ficha: campo «Margen mínimo» junto a «Descuento por monto» (componente propio chico, con ayuda «sobre el costo», no «sobre el precio»); `pages/empresas/precios.tsx`: campo en `ReglaPrecioEmpresa` (deshabilitado sin `empresas` = edición).
- Aviso: diálogo «Queda bajo el margen mínimo» (componentes del template; patrón de `DialogoCargarDolar`) llamado antes de guardar en la ficha y el precio propio, y aviso con cantidad en regla de empresa y vista previa masiva; solo con `rentabilidad`; **nunca bloquea**.
- `lib/actividad.ts` con las etiquetas de los dos tipos; ayuda (`ayuda/contenidos`, `manualPorDestino.ts` si corresponde); `docs/proteccion-margen.md`, `docs/precios.md` y las páginas de usuario con capturas (`pnpm docs:capturas`).

## Pruebas por riesgo

- **pgTAP (primero)**: columnas y `check`; funciones (cuenta 130/129,99, pisa el producto, sin costo, sin mínimo, precio propio y regla, aislamiento por organización, sin ejecución para `authenticated`/`anon`); RPC (una sola sobrecarga de cada una, `42501`, `update` directo sin efecto, `p_cambiar = false`); eventos (tipo, sensible, confirmó o no, el servidor registra igual); nunca rechaza; catálogo (SC-015); exportación total; seed de `registro_inalterable.test.sql`.
- **Vitest**: validación; campos de ficha y empresa (permisos, vacío vs `0`); diálogo (guardar igual, volver, sin `rentabilidad`); cambio de empresa activa.
- **E2E**: fijar el mínimo de la empresa y de un producto, guardar un precio bajo el mínimo y confirmar.

## Documentación

`docs/proteccion-margen.md`, `docs/actividad.md`, ayuda y manual, `pnpm der:check`, `pnpm docs:check`, `pnpm matriz:check`, `pnpm prototipo:check`.

---

# F-PRE-32 · Reportes de margen (MSF-1090) — va última

**Rama**: `epic/MSF-1087-reportes-de-margen` · decisiones D21–D23. Se implementa **después** de F-PRE-31 y se re-verifica el estado de MSF-1132 y MSF-1078 antes de empezar (D23).

## Migraciones

| Migración | Contenido |
|---|---|
| `…_margen_minimo_reportes.sql` | Columna calculada «ganancia sobre el costo» y marca «bajo el mínimo» en `public.productos_precio_costo` (vista vigente en `20270616000100`; **se redefine partiendo de ella**, `security_invoker`, solo con `rentabilidad`) y en la vista de Rentabilidad de productos (`analitica`, partiendo de su última versión); filtro «bajo el mínimo» expuesto a la lista; tipo de alerta `margen_bajo_minimo` en `recalcular_alertas_inicio` (partiendo de su última versión) |

## Web

`pages/productos/list.tsx` y `lib/productosListado.ts` (columna, marca y filtro; carga infinita, el filtro reinicia la lista; empresa por `useFiltroPorEmpresaActiva`); `pages/rentabilidad/…` (idem); `lib/inicio.ts` (`TipoAlerta`, `ENLACE_ALERTA`, `ORDEN_ALERTA`) y `AlertasInicio`.

## Pruebas

pgTAP (vistas con y sin `rentabilidad`, empresas, la alerta cuenta por empresa), Vitest (columna, filtro, alerta, cambio de empresa) y un E2E del filtro.
