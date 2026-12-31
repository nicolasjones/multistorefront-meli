# Plan: Descuentos por cantidad (MSF-1132)

**Spec**: [`spec.md`](./spec.md) · **Decisiones**: [`decisiones.md`](./decisiones.md) · **Estado**: spec redactada, sin implementar.

## Enfoque

- **Dos tablas y un motor único**: catálogo de conceptos por organización y escalas por producto con valores propios nulos = general. El precio de línea se resuelve en el motor existente (`private.precio_para_calculo` / `precio_linea_venta`), que gana una rama «escala por cantidad» detrás de **una sola función** (`private.descuento_escala_aplicable`), punto de enganche del tope de MSF-1087 (`private.descuento_con_tope`).
- **Paridad primero**: con un producto sin escalas el motor devuelve lo mismo que hoy (prueba de paridad contra una copia del cálculo anterior, como en `precio_lista_cliente.test.sql`).
- **Orden por riesgo**: 1) catálogo (F-PRE-26), 2) escalas, conversión y motor (F-PRE-27, la de más riesgo: precios reales), 3) aviso de cambio general (F-PRE-28), 4) vista de todos los productos (F-PRE-29), 5) cierre. Cada fase se implementa y se mergea por separado.

## Esquemas (Principio VII, re-verificado en spec, plan y tareas)

| Objeto | Esquema | Por qué |
|---|---|---|
| `conceptos_escala`, `producto_escalas`, columnas nuevas de `comprobantes_venta_lineas` | `dominio` | Datos de negocio del producto |
| RPC `guardar_concepto_escala`, `eliminar_concepto_escala`, `listar_conceptos_escala`, `listar_escalas_producto`, `guardar_escalas_producto`, `contar_impacto_concepto`, `listar_impacto_concepto`, `aplicar_cambio_concepto`, `listar_escalas_productos`, `contar_escalas_productos` | `public` | Superficie de ejecución sin datos propios |
| `descuento_escala_aplicable`, `escala_para_linea` (cambia), validadores y disparadores | `private` | Sin `execute` para `anon`/`authenticated` |

## Migraciones (aditivas; la máxima hoy es `20270609000000`; se propone `20270611…` (la fase 1 se numeró `20270615…` porque la máxima de `dokploy` ya era `20270614000400`; las siguientes se renumeran igual al integrar) y se renumera al integrar con `verificar-migraciones --estricto`)

| Migración | Fase | Contenido |
|---|---|---|
| `20270615000000_conceptos_escala.sql` (renumerada) | 1 | **Las dos tablas** `conceptos_escala` y `producto_escalas` (FK compuestas, `on delete restrict` al concepto, `check`, único normalizado), disparador de unicidad efectiva sobre ambas, RLS, grants (incl. `service_role`), RPC `guardar_concepto_escala` (cambia unidades/% solo si el concepto no está en uso, D19), `eliminar_concepto_escala`, `listar_conceptos_escala` (con conteo de uso), Actividad |
| `20270611000100_conceptos_escala_exportacion_total.sql` | 1 | **No existe** (desvío): la exportación total se declara por columna en `private.exportacion_total_columnas` dentro de `20270615000000_conceptos_escala.sql`, como `tipos_dolar`; `conjuntos_exportacion_total()` no se toca |
| `20270611000200_producto_escalas_rpc.sql` | 2 | `guardar_escalas_producto` (versión, choques, tope de 50, Actividad) y `listar_escalas_producto`; columnas de snapshot en la línea (con `check`, `escala_concepto` ≤ 60) |
| `20270611000300_escalas_motor_precio.sql` | 2 | Funciones del motor según el inventario de abajo (D22), con `drop function` y recreación donde cambia un `returns table`, siempre desde la última versión vigente |
| `20270611000400_escalas_conversion.sql` | 2 | Conversión x5/x10/x50 → escalas propias verificada contra el motor por producto y empresa (lo que no coincide no se convierte y se informa; no aborta); resumen en Actividad; `guardar_precios_escala` pasa a convertir (RF-DQ-6) |
| `20270620000000_concepto_cambio_general.sql` (renumerada) | 3 | `contar_impacto_concepto`, `listar_impacto_concepto`, `aplicar_cambio_concepto` (modos, choques, conflicto por `updated_at` del concepto, tope de 5000 productos por concepto). `guardar_concepto_escala` no se redefine (desvío): sigue permitiendo solo el nombre de un concepto en uso y el cambio de unidades o % pasa únicamente por `aplicar_cambio_concepto` |
| `20270611000600_escalas_listado.sql` | 4 | `listar_escalas_productos`, `contar_escalas_productos` e índices de apoyo |

Una migración por fase: ninguna ya mergeada se amplía después. **Antes del merge de la fase 2**: consulta de verificación en cada entorno (cuántos precios x5/x10/x50 hay, cuántos no se convierten); si hay no convertibles se informa al dueño (S2).

Reversión (documentada, no ejecutada en este PR): `drop function` de las RPC y de las funciones `private`, restaurar los cuerpos anteriores del motor (de `20270348000100`), `drop` de las columnas de snapshot y de las dos tablas en una migración posterior, exportando antes los datos; la tabla heredada `producto_precios_escala` no se toca, por lo que se puede volver a precios fijos.

## Inventario del motor (D22; cada función parte de su última versión vigente, verificada con `grep` en T007)

| Función | Cambio | Llamadores a adaptar |
|---|---|---|
| `private.escala_por_cantidad(producto, cantidad)` | **Nueva**: escala de mayores unidades efectivas ≤ cantidad (concepto, unidades, %) | — |
| `private.descuento_escala_aplicable(producto, cantidad)` | **Nueva**: único lugar del % aplicable (piso de $ 0,01; único lugar que llama a `private.descuento_con_tope` de MSF-1087; la organización sale del producto) | — |
| `private.precio_para_calculo` (última: `20270348000100`) | `drop` y recreación con `p_cantidad integer default 1` y columnas de escala al final; el neto de la escala sigue la cadena de D6 | `precio_para`, `precio_linea_venta_calculo`, `precio_final_publico*`; la tabla de tramos de `precios_cliente` la ven **solo quienes la ven hoy** (cliente con cuenta y tipo mayorista, misma condición) y pasa a mostrar **desde cuántas unidades y el precio por unidad resultante** de cada escala en lugar de x1…x50, **sin nombre de concepto ni %**; un cliente sin tipo o sin cuenta no recibe tramos ni conceptos, de modo que el mayorista no vea tramos congelados y nadie vea la política comercial de más |
| `private.precio_linea_venta_calculo` / `precio_linea_venta` | Recreadas con la cantidad y el snapshot; el precio es el menor entre normal y escala (D7) | `guardar_lineas_comprobante` |
| `public.guardar_lineas_comprobante` (última: `20270507440000`, no `20270348000200`) | Guarda el snapshot en las columnas nuevas; `escala = 'x1'` | mostrador |
| Otros llamadores de `precio_linea_venta(_calculo)`: `private.lineas_con_promocion_desactualizada` (última `20270604000000`), `20270431000000`, la guarda de `20270507220000` y `copiar_presupuesto` (última `20270507490000`); `facturar_presupuesto` (última `20270507460000`) **no se recrea**: solo hereda la guarda y se ejercita en pgTAP | Cada uno se recrea desde su última versión pasando la cantidad de la línea. **La guarda de «precios desactualizados» recalcula con la escala**: si la escala por cantidad cambió entre guardar y confirmar, el recálculo difiere y responde `40001 precios_cambiaron` (comportamiento nuevo y deseado, mejora la limitación MSF-970 para escalas); cuando gana la escala, `lista_precio_id` queda nulo como con el precio fijo de hoy | T007 y T011 los ejercitan en pgTAP |
| Copia de presupuesto (`20261204150100` y posteriores) y `emitir_nota_credito` (`20261212120400` y posteriores) | Heredan el snapshot de la línea original (la copia recalcula con la escala vigente) | — |
| `private.precio_final_publico_escala` (`20270348000300`) | Se conserva sin llamadores; nueva `private.precio_final_publico_cantidad(producto, empresa, cantidad, cliente)` | tienda: `20270320100300`, `20270348000300`, `20270430000000`, `20270507000200`, `20270507300200` |
| `precios_cliente` de la ficha de la tienda (última `20270510000200`, arma la tabla de tramos `x1…x50` con `precio_final_publico_escala`), `precio_referencia_pedido` (`20270507110000`) y la validación de ítems de la tienda (`20270321100100`; hoy `case when p_tipo is null then 'x1'`) | `precio_referencia_pedido` y la validación de ítems pasan a escala por cantidad **para todos**, sin tipo de cliente. `precios_cliente` **conserva su condición actual** (cuenta activa y tipo mayorista; un minorista con cuenta sigue recibiendo solo la fila x1): solo a quien la cumple devuelve tramos (desde cuántas unidades y precio por unidad), **sin concepto ni %**; a un cliente sin tipo o sin cuenta no le devuelve tramos | pgTAP T014 |
| `private.escala_para_linea(tipo, cantidad)` (`20261203200300`) | Queda **sin cambios**, sin llamadores en el motor de línea; **se retira solo si ya no tiene llamadores, si no en una migración posterior** (T032) | todos los de arriba |

## Piezas fuera de la base (`apps/web`)

- `components/productos/EscalasPrecio.tsx` se reescribe como tarjeta de escalas por concepto (filas, valores propios, precio c/u, «+ Agregar escala», «Guardar escalas»); `lib/escalas.ts` y `escalasPrecio.ts` se reemplazan por `lib/escalasCantidad.ts` (cálculo espejo del precio c/u, solo informativo: la autoridad es la base).
- Diálogo «Conceptos…» y aviso de cambio general (tres opciones, lista «uno por uno» con buscador y carga por tandas).
- Vista «Descuentos por cantidad» en `pages/productos/` (ruta lazy, cuarta vista del listado), con `MiniaturaProducto`, carga infinita con `IntersectionObserver` y «Cargar más».
- Adaptaciones: `ventasLineas.ts` (texto de la escala en la línea y la nota de crédito), `LineasComprobante`, tienda (`tiendaPedido.ts`, `tiendaPreciosCliente.ts`, `LineaLista.tsx`: dejan de depender del tipo de cliente), `ProductoAlta` y `ProductosCarga`, importación de productos (`importacion-productos.ts`, workers) y `supabase/functions/api-v1` / `entregar-webhook` / `openapi.json` solo si dependen de columnas que cambian de significado (se verifica en T-fase 2 y se declara en el PR).
- Ayuda y manual (`ayuda/contenidos/…`, `manualPorDestino.ts`, capturas con `pnpm docs:capturas`), `docs/precios.md` y `docs/tecnico/` (nuevo `descuentos-por-cantidad.md`), roadmap.
- Sin `kestra`, `superset` ni `workers` nuevos.

## RLS, permisos y grants

- Tablas: RLS por organización y `private.nivel_seccion('productos') >= lectura` para `select`; sin políticas de `insert`/`update`/`delete`; `revoke all` a `public`/`anon`/`authenticated` y `grant select` solo a `authenticated`; `grant … to service_role` (T1).
- RPC: `security definer`, `search_path = ''`, `revoke … from public, anon`, `grant execute … to authenticated`; nivel y organización dentro (`42501`); errores indistinguibles entre ajeno e inexistente; listas acotadas (RF-DQ-8); el conteo de impacto y el cambio general exigen `edicion`.
- Actividad: eventos `concepto_escala.creado|editado|eliminado`, `concepto_escala.cambio_general_aplicado`, `producto_escalas.guardado` (ficha, vista F-PRE-29 y `guardar_precios_escala`) y `producto_escalas.conversion_resumen` (conteos, sin nombres ni importes), declarados en el seed de `registro_inalterable.test.sql` en la tarea que crea cada uno (T002, T010, T012, T019).

## Pruebas previstas (por riesgo)

- **pgTAP**: `conceptos_escala`, `producto_escalas`, `escalas_conversion` (antes = después al centavo, USD, no convertibles), `escalas_motor_precio` (paridad sin escalas, cantidad, lista del cliente, promoción, snapshot, nota de crédito, `guardar_precios_escala`), `concepto_cambio_general`, `escalas_listado`, `escalas_seguridad` (dos organizaciones, `anon`, `lectura`, `search_path`, topes de lista) y guardianes `rls_en_toda_tabla`, `privilegios_anon_endurecidos`, `exportacion_total`.
- **Vitest**: tarjeta de escalas, «Conceptos…», aviso (tres opciones y cancelar), vista nueva (carga infinita, filtro, ventana), cambio de empresa (no cierra nada), axe a 320/768/1440 px, cobertura de ayuda y `manual.test`.
- **E2E**: `apps/web/e2e/descuentos-por-cantidad.e2e.ts` (concepto → escala en un producto → cambio de general con aviso → venta de una cantidad que alcanza la escala).
- **Checks del repo**: `pnpm der:check`, `matriz:check`, `ui:empresas:check`, `estilos:check`, `tareas:check`, `docs:check`, `verificar-migraciones --estricto`, `prepush`.

## Riesgos

- Conversión de precios reales (fase 2): verificación previa por entorno; lo que no coincide no se convierte y se informa (la migración no aborta).
- Dos ramas que redefinen `conjuntos_exportacion_total()`: rebasar sobre la vigente antes de cada merge.
- Motor compartido: cambios con firmas retrocompatibles y paridad probada; la guarda de precios desactualizados **no detecta cambios de escala** (solo líneas con promoción o lista; limitación declarada, con seguimiento).
