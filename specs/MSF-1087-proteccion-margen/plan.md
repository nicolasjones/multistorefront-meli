# Plan: Protección de margen (MSF-1087)

**Spec**: [`spec.md`](./spec.md) · **Decisiones**: [`decisiones.md`](./decisiones.md) · **Historia**: F-PRE-30 (MSF-1088). Una sola fase de implementación (talla S).

## Enfoque

Aditivo y sin efecto en precios: una columna nulable, dos parámetros opcionales en las RPC de producto, una función de cálculo y la tarjeta en la ficha. Hasta que MSF-1078/1132 llamen la función, nada cambia (reversión funcional = vaciar el campo).

## Esquemas (Principio VII; re-verificado)

Columna en `dominio.productos` (dato de negocio del producto); función en `private`; RPC existentes en `public`. Sin tabla nueva (por eso no aplican `grant … service_role` de T1 ni la exportación total de T4: la tabla ya está incluida).

## Migraciones (numeración por encima de la máxima de `origin/dokploy`, hoy `20270609000000`; MSF-1070 reserva `20270609…`; se re-verifica y renumera al implementar)

| Migración | Contenido |
|---|---|
| `20270610000000_productos_descuento_maximo.sql` | `alter table … add column descuento_maximo numeric(5,2)` con `check` 0–100; `grant insert, update (descuento_maximo) to authenticated`; `private.descuento_con_tope` (`revoke … from public, anon`; ejecutable por `authenticated` y `service_role`); reversión en el encabezado |
| `20270610000100_productos_rpc_descuento_maximo.sql` | `create or replace` de `crear_producto` y `actualizar_producto` **partiendo de la última definición vigente** (`20270507410000`; re-verificar con `grep` al implementar) con los parámetros nuevos al final y `default`; mismo `grant execute … to authenticated` / `revoke … from public, anon`; se incluye el disparador de Actividad si lista columnas |

## Web

- `apps/web/src/lib/productos.ts`: campo `descuento_maximo` (texto en el formulario), validación 0–100 con ≤ 2 decimales (acepta coma), mapeo a `p_descuento_maximo` + `p_cambiar_descuento_maximo`, lectura de la fila.
- Tarjeta «Descuento por monto» en el formulario de producto compartido por alta y edición (componentes del template; un único `TextField` numérico con adorno `%`); deshabilitada sin `productos` = edición.
- `duplicarProducto.ts`: copia el campo.
- Ayuda (`ayuda/contenidos`, `manualPorDestino.ts` si corresponde), `docs/producto/…` y `docs/proteccion-margen.md` con el contrato D4 para MSF-1078/1132; capturas con `pnpm docs:capturas`.

## Pruebas por riesgo

- **pgTAP (primero)**: columna y `check`; la función (casos 2.1–2.2, ajeno, inexistente, nulo); RPC (permiso `42501`, `default` no pisa el valor, vaciar = nulo vs `0`, bloqueo optimista); `anon` sin ejecución ni lectura; **catálogo**: ninguna función `publico.*` devuelve la columna; **regresión de precios** (SC-006) con un producto con máximo; evento `producto.editado`.
- **Vitest**: validación y mapeo; tarjeta (valor, vacío, `0`, errores, deshabilitada por permiso, alta, duplicado); cambio de empresa activa no altera el campo.
- **E2E (Playwright)**: editar un producto → guardar `15` → recargar y verlo → vaciarlo.
- **Seguridad**: SR-001–SR-003 en pgTAP; sin secretos ni superficie nueva.

## Documentación

`docs/proteccion-margen.md`, ayuda y manual con capturas, `pnpm der:check`, `pnpm docs:check`, y al cierre la fila de `docs/roadmap-template.md`.
