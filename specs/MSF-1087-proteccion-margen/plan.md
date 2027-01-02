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

- **pgTAP (primero)** (los triggers de registro son diferidos: los tests ejecutan `set constraints all immediate` antes de leer los eventos, y un caso fuerza el fallo del registro para probar que el guardado persiste): columna y `check`; la función (casos 2.1–2.2, ajeno, inexistente, nulo, llamada `definer` con producto de otra organización, sin permiso de lectura, `authenticated` no ejecuta); RPC (**una sola sobrecarga** de cada una, `42501` en las dos RPC; el `update` directo de un rol sin edición afecta 0 filas y deja el valor intacto (la política `productos_update` filtra con `using`, no lanza error); rol de solo lectura, `p_cambiar = false` ignora el valor, `default` no pisa, vaciar = nulo vs `0`, bloqueo optimista); `anon` y sesión de cuenta web sin lectura; **catálogo** (SC-005 a–d); **regresión de precios** (SC-006); cambiar solo el máximo mueve `updated_at` y deja `producto.editado`; la exportación total sigue completa.
- **Vitest**: validación y mapeo; tarjeta (valor, vacío, `0`, errores, deshabilitada por permiso, alta, duplicado); cambio de empresa activa no altera el campo.
- **E2E (Playwright)**: editar un producto → guardar `15` → recargar y verlo → vaciarlo.
- **Seguridad**: SR-001–SR-003 en pgTAP; sin secretos ni superficie nueva.

## Documentación

`docs/proteccion-margen.md`, ayuda y manual con capturas, `pnpm der:check`, `pnpm docs:check`, y al cierre la fila de `docs/roadmap-template.md`.


---

# F-PRE-31 · Margen mínimo (MSF-1089)

**Rama**: `epic/MSF-1087-margen-minimo` · decisiones D13–D20, D24–D29, D31 y D32.

## Enfoque

Dos columnas nulables, cinco RPC de escritura con parámetros opcionales, tres RPC de aviso (D27 y D32), tres funciones de cálculo y el aviso al guardar. Aditivo: sin mínimo cargado, nada cambia.

## Esquemas (Principio VII; re-verificado)

Columnas en `dominio.precios_empresa` y `dominio.productos`; funciones en `private`; RPC en `public`. Sin tabla nueva (no aplican T1 ni T4; T6 tampoco: no se redefine `conjuntos_exportacion_total()`). Las dos columnas nuevas se agregan a `private.exportacion_total_columnas` (se actualizan `exportacion_total.test.sql` y `docs/exportacion-total.md`).

## Migraciones (numeración por encima de la máxima de `origin/dokploy` **al implementar**; re-verificar con `git ls-tree origin/dokploy` y renumerar con `git mv`)

| Migración | Contenido |
|---|---|
| `…_margen_minimo.sql` | Columnas con `check` ≥ 0; `grant insert, update (margen_minimo)` a `authenticated` en `dominio.productos` y en `dominio.precios_empresa` (la RPC es `invoker`); `private.tocar_precios_empresa()` con la columna en la tupla y `private.registrar_regla_precio_empresa()` (el cambio del mínimo deja evento sin valores); filas de `exportacion_total_columnas`; los dos tipos de evento en `public.tipos_evento_actividad` (no sensibles); reversión en el encabezado |
| `…_margen_minimo_calculo.sql` | `private.margen_calculo` (núcleo por conjuntos), `private.evaluar_margen` (`definer`, `search_path = ''`, organización explícita, valida producto y empresa, `revoke … from public, anon, authenticated`, solo `service_role`), `private.margen_de_sesion` y `private.margen_de_sesion_supuestos` (`definer`, compuerta `rentabilidad` y empresa accesible dentro, `grant` a `authenticated`, `revoke … from public, anon`) y los **triggers de restricción diferidos** de registro (`definer`, sin `grant`) sobre `dominio.productos`, `dominio.producto_costos`, `dominio.precios_propios_empresa` y `dominio.precios_empresa` (D16c: solo escriben con la marca `margen.registrar`, se omiten con `margen.lote`, sin duplicar por transacción con `margen.vez`) |
| `…_margen_minimo_actividad.sql` | Restricción de lectura de los dos eventos (D31): `private.evento_actividad_visible`, la política `registro_actividad_select` (partiendo de `20270421000200`), la redefinición de `exportar_actividad` (partiendo de `20270507200300`) y de los demás lectores `definer` de `registro_actividad` que resultó de la auditoría con `grep` (`listar_actividad`, `obtener_detalle_actividad`, `opciones_actividad`) |
| `…_margen_minimo_rpc.sql` | `drop function if exists` de la **firma vigente exacta** y `create`, partiendo de la última definición de cada una, de: `crear_producto` y `actualizar_producto` (`20270617000100`), `guardar_regla_precio_empresa` y `fijar_precio_propio` (`20270507420000`) y `aplicar_actualizacion_precios` (`20270507470000`), con `p_confirmo_bajo_minimo` y, según la RPC, `p_margen_minimo` y `p_cambiar_margen_minimo`; `revoke … from public, anon` y `grant … to authenticated` sobre cada firma nueva; `42501` dentro; la rama idempotente y `private.registrar_regla_precio_empresa()` consideran el mínimo; redefine los triggers `conservar_updated_at_producto` y `registrar_actividad_producto_editado` con `margen_minimo` en las tuplas; ponen `set_config('margen.registrar', 'on', true)` y `margen.confirmo` (y `margen.lote` en la masiva, que escribe su propio evento de lote, D16c); el registro ocurre solo cuando el guardado cambia precio, costo o mínimo (D18) y las RPC no devuelven ningún indicador |
| `…_margen_minimo_previa.sql` | `public.previsualizar_margen_minimo`, `public.previsualizar_margen_minimo_regla` (D27) y `public.previsualizar_margen_minimo_precio_propio` (D32; `security invoker`, `rentabilidad` ≥ lectura o `42501`, validan que producto y empresa son de la organización de la sesión, `revoke … from public, anon`, `grant … to authenticated`); la vista previa masiva existente (`previsualizar_actualizacion_precios`, partiendo de su versión vigente) suma `bajo_minimo` (nula sin `rentabilidad`) |

## Web

- `lib/productos.ts` y `duplicarProducto.ts`: campo `margen_minimo` (≥ 0, ≤ 2 decimales, coma, vacío = nulo, mensaje «Ingresá un porcentaje de 0 o más.»); llamadores de las cinco RPC con la firma nueva: `lib/productos.ts`, `lib/precios.ts` (también el dataset demo, `scripts/demo-dataset/modulos/02-catalogo.mjs`), `lib/preciosPropios.ts`, `lib/preciosMasivos.ts`, `pages/productos/create.tsx` y `edit.tsx`.
- Ficha: campo «Margen mínimo» como hermano de la tarjeta «Descuento por monto» (no va dentro de ella; el prototipo no lo dibuja, D25); `pages/empresas/precios.tsx`: campo en `ReglaPrecioEmpresa` (deshabilitado sin `empresas` = edición).
- Aviso: diálogo «Queda bajo el margen mínimo» (patrón de `DialogoCargarDolar`) llamado antes de guardar, con la RPC de aviso, solo con `rentabilidad`; aviso con cantidad en la regla de empresa y en la vista previa masiva; **nunca bloquea**.
- `lib/actividad.ts` (etiquetas y `actividad.tipos.test.ts`), ayuda (`ayuda/contenidos`, `manualPorDestino.ts` si corresponde), `docs/proteccion-margen.md`, `docs/precios.md`, `docs/actividad.md` y las páginas de usuario con capturas (`pnpm docs:capturas`).

## Pruebas por riesgo

- **pgTAP (primero)**: columnas, `check` y grants (`update` directo sin permiso = 0 filas); núcleo y funciones (cuenta 130,00/129,99, costo `0`, USD con dólar de proveedor, de empresa y General, precio propio en USD, producto y empresa de organizaciones distintas, `execute` solo para quien corresponde, compuerta `rentabilidad`); **las cinco RPC y las tres de aviso con un rol `authenticated` real** (el guardado funciona; una sola sobrecarga; `anon` sin ejecución; `42501`; un llamador sin los parámetros nuevos no borra el mínimo); disparador acotado (guardar solo el nombre no registra; subir el mínimo de la empresa registra el lote); eventos (tipo, no sensible, sin importes, con y sin confirmar, un fallo de registro no revierte); lectura de Actividad (detalle, lista y CSV) con rol sin `rentabilidad`; catálogo SC-015 incluidas las dos columnas contra `anon` y cuenta web; exportación total; seed de `registro_inalterable.test.sql`; firmas literales actualizadas en los pgTAP existentes (`catalogo_actualizar_producto`, `catalogo_productos`, `lote38_producto_borrar_costo`, `proveedores_productos`, `precios_empresa`, `precios_propios_empresa`, conteo de `catalogo_codigo_barras`).
- **Rendimiento** (≥ 50 000 productos; está en `supabase/tests/database/margen_minimo.test.sql` con `generate_series`): `guardar_regla_precio_empresa` completo (conteo por conjuntos en el trigger de `precios_empresa`, con el evento de lote escrito; medido en el CI ≈ 14 s, tope de regresión 2 min) y el evento de lote de la edición masiva (`private.registrar_bajo_minimo_lote` sobre los 50.000 productos; medido ≈ 35 s, tope 2 min). `aplicar_actualizacion_precios` se mide por tanda de 200 (el máximo por llamada): con más de 50.000 productos en la organización y el evento de lote escrito tarda 0,90 s en local (≈ 3,6 a 6,3 s en el CI) bajo `statement_timeout = '8s'`, en `recalculo_simulacion.test.sql`; el evento de lote sobre 200 ids cuesta 0,03 s (0,45 s con 5.000 y 5,1 s con 50.000 ids en local), por lo que no hay optimización pendiente. Detalle en el side-car de F-PRE-31.
- **Vitest**: validación; campos de ficha y empresa (permisos, vacío vs `0`); diálogo (guardar igual, volver, sin `rentabilidad`); llamadores con la firma nueva; cambio de empresa activa.
- **E2E**: fijar el mínimo de la empresa y de un producto, guardar un precio bajo el mínimo y confirmar.

## Documentación

`docs/proteccion-margen.md`, `docs/actividad.md`, `docs/exportacion-total.md`, ayuda y manual, `pnpm der:check`, `pnpm docs:check`, `pnpm matriz:check`, `pnpm prototipo:check`.

---

# F-PRE-32 · Reportes de margen (MSF-1090) — va última

**Rama**: `epic/MSF-1087-reportes-de-margen` · decisiones D21–D23, D30. Alcance de entrega: `refine`, `supabase`, `superset`. Se implementa **después** de F-PRE-31; al empezar se re-verifica el estado de MSF-1132 y MSF-1078 (D23).

## Migraciones (numeración por encima de la máxima de `origin/dokploy` al implementar)

| Migración | Contenido |
|---|---|
| `20270708000000…0300_margen_minimo_reportes_*.sql` (cuatro) | `_calculo`: `private.margen_calculo` separa la rama de lista de productos y calcula la cotización una vez por empresa. `_listado`: `v_productos_listado` (partiendo de su última versión, `security_invoker`) suma `empresas_bajo_minimo uuid[]`, `ganancia_empresas jsonb`, `minimo_visible` y `filtro_bajo_minimo` (el filtro por conjuntos, con `private.bajo_minimo_sesion()`); todo vacío sin `rentabilidad`. `_analitica`: la vista de Rentabilidad de productos (`margen_producto_canal`) suma ganancia sobre el costo, mínimo y marca con su **propia conversión de dólar** (el rol de Superset no ejecuta funciones de `private`, precedente `20270616000600`) y un pgTAP de contrato en los dos sentidos contra el núcleo. `_alerta`: tres `check` de `dominio.alertas_inicio` ampliados con reversión, tipo de aviso `alerta_margen_bajo_minimo` y `recalcular_alertas_inicio` (desde `20270707000300`) emite `margen_bajo_minimo` con `seccion = 'rentabilidad'` por conjuntos con `private.margen_calculo`. **Rendimiento con 50 000 productos** (pgTAP, umbrales absolutos medidos en el CI; desvío declarado en `tasks/F-PRE-32.md`): bloque de la alerta < 5 s, recálculo completo < 60 s, página del listado < 2 s, filtro completo < 30 s. Regresión de los dependientes de `v_productos_listado` (`public.nombre_norm(v_productos_listado)`, `exportar_productos` y los que cita `20270510000100`) |

## Web y tablero

`pages/productos/list.tsx`, `lib/productosListado.ts` y `FiltrosListado.tsx` (columna, marca, filtro resuelto en la consulta del servidor; carga infinita por tandas, D30; empresa por `useFiltroPorEmpresaActiva`); tablero de Superset de Rentabilidad de productos: el dataset `infra/superset/dashboards/rentabilidad/datasets/Rentabilidad_analitica/margen_producto_canal.yaml` con la columna nueva, los charts y el dashboard `Rentabilidad_Por_producto_2.yaml` (columna, marca y filtro) y `tableroPorProducto.contrato.test.ts` actualizado; `lib/inicio.ts` (`TipoAlerta`, `ENLACE_ALERTA` con el enlace nuevo, `ORDEN_ALERTA`) y `AlertasInicio`.

## Pruebas

pgTAP (vistas con y sin `rentabilidad`, filtro armado a mano sin permiso, contador, empresa activa y todas, alerta por empresa y sección, `check` ampliados, contrato `analitica` vs núcleo), Vitest (columna, filtro, alerta, cambio de empresa), contrato del tablero y un E2E del filtro.
