# Plan: Protección de margen (MSF-1087)

**Spec**: [`spec.md`](./spec.md) · **Decisiones**: [`decisiones.md`](./decisiones.md) · **Historia**: F-PRE-30 (MSF-1088). Una sola fase de implementación (talla S).

## Enfoque

Aditivo y sin efecto en precios: una columna nulable, dos parámetros opcionales en las RPC de producto, una función de cálculo y la tarjeta en la ficha. Hasta que MSF-1078/1132 llamen la función, nada cambia (reversión funcional = vaciar el campo).

## Esquemas (Principio VII; re-verificado)

Columna en `dominio.productos` (dato de negocio del producto); función en `private`; RPC existentes en `public`. Sin tabla nueva (por eso no aplican `grant … service_role` de T1 ni la exportación total de T4: la tabla ya está incluida).

## Migraciones (numeración por encima de la máxima de `origin/dokploy`, hoy `20270609000000`; MSF-1070 reserva `20270609…`; se re-verifica y renumera al implementar)

| Migración | Contenido |
|---|---|
| `20270610000000_productos_descuento_maximo.sql` | `alter table … add column descuento_maximo numeric(5,2)` con `check` 0–100; `grant insert, update (descuento_maximo) to authenticated`; `private.descuento_con_tope` (`security definer`, filtro explícito por `p_organizacion`; `revoke … from public, anon, authenticated`, solo `service_role`); reversión en el encabezado |
| `20270610000100_productos_rpc_descuento_maximo.sql` | Para cada RPC: `drop function` de la **firma vigente exacta**, `create` partiendo de **su** última definición — `actualizar_producto` en `20270507410000`, `crear_producto` en `20261022120900` (re-verificar con `grep` por función al implementar) — con los parámetros nuevos al final y `default`; `revoke … from public, anon` y `grant execute … to authenticated` sobre la firma nueva; chequeo `42501` explícito dentro. Además redefine `private.conservar_updated_at_producto()` y `private.registrar_actividad_producto_editado()` (`20261022120900:284-333`) sumando `descuento_maximo` a las tuplas `new`/`old` (incluida la rama de `activo`) |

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
