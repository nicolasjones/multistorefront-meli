# Plan: Descuento por total de la compra (MSF-1078)

**Spec**: [`spec.md`](./spec.md) · **Decisiones**: [`decisiones.md`](./decisiones.md) · **Estado**: spec redactada, sin implementar.

## Enfoque

- **Una cadena de cálculo, un parámetro nuevo.** El motor de línea `private.precio_linea_venta_calculo` gana un parámetro opcional `p_total_referencia numeric default null` (el total con IVA antes de descuentos de todo el comprobante). Con `null` se comporta **exactamente** como hoy (paridad, también para la tienda y el presupuesto de la tienda, D16). Con un total elige el tramo, lo topa con `descuento_con_tope` y compite como un candidato más (D7).
- **El total lo calcula una sola función** `private.total_referencia_comprobante(...)`, llamada por `guardar_lineas_comprobante`, `copiar_presupuesto` y la guarda de precios desactualizados, para que los tres vean el mismo número.
- **El tramo que rige** lo decide `private.tramo_descuento_total(p_empresa, p_total)` (única lectura de la tabla de tramos en el cálculo) y el % de cada línea `private.descuento_total_aplicable(p_producto, p_pct)` (único punto de enganche del tope, gemela de `descuento_escala_aplicable`).
- **Orden por riesgo y un PR por historia** (memoria del proyecto: un PR por historia de usuario): 1) F-PRE-22 tablas, RPC y pestaña (sin tocar ningún precio); 2) F-PRE-23 cálculo y snapshot en la venta (la de más riesgo: precios reales); 3) F-PRE-24 combinación, guarda y ahorro; 4) F-PRE-25 copiar, facturar, nota de crédito y lectura. Cada una se implementa y se mergea por separado (`/speckit-implement` por historia, con `/clear` entre una y otra).

## Esquemas (Principio VII, re-verificado en spec, plan y tareas)

| Objeto | Esquema | Por qué |
|---|---|---|
| `descuento_total_config`, `descuento_total_tramos`, columnas nuevas de `comprobantes_venta` y `comprobantes_venta_lineas` | `dominio` | Reglas y datos de negocio de la tienda |
| RPC `obtener_descuento_total(p_empresa)` y `guardar_descuento_total(p_empresa, p_activo, p_tramos, p_actualizado_en)` | `public` | Superficie de ejecución sin datos propios |
| `tramo_descuento_total`, `descuento_total_aplicable`, `total_referencia_comprobante`, motor y guarda | `private` | Sin `execute` para `anon`/`authenticated` |

## Migraciones (aditivas; la máxima hoy en `dokploy` es `20270620000100`; se proponen `20270621…` y se renumeran al integrar con `verificar-migraciones --estricto`)

| Migración | Historia | Contenido |
|---|---|---|
| `20270621000000_descuento_total_tramos.sql` | F-PRE-22 | Las dos tablas (FK compuestas a `empresas`, `check`, único `(empresa_id, desde)`), RLS (lectura: organización + `ventas` ≥ lectura en la empresa; sin políticas de escritura), `revoke all` a `public`/`anon`/`authenticated` + `grant select` a `authenticated` + `grant … to service_role`, filas en `private.exportacion_total_columnas` (como `conceptos_escala`, sin tocar `conjuntos_exportacion_total()`), tipo de evento `descuento_total.guardado` en `tipos_evento_actividad` (no sensible), RPC `obtener_descuento_total` y `guardar_descuento_total` (`security definer`, `search_path = ''`, `revoke … from public, anon`, `grant execute … to authenticated`) |
| `20270621000100_descuento_total_motor.sql` | F-PRE-23 | Columnas nuevas nulables del comprobante y la línea (con `check`), funciones `private.tramo_descuento_total`, `descuento_total_aplicable`, `total_referencia_comprobante`; `drop` y recreación de `precio_linea_venta(_calculo)` con `p_total_referencia` y las columnas de retorno nuevas; `guardar_lineas_comprobante` (última: `20270619000400`) y `obtener_comprobante` (última: `20270619000700`) desde su última versión vigente |
| `20270621000200_descuento_total_combinacion.sql` | F-PRE-24 | Ajuste del desempate y del snapshot exclusivo en el motor; `private.lineas_con_promocion_desactualizada` (última: `20270604000000`) con el total y el chequeo del tramo; `ahorro` en `obtener_comprobante` |
| `20270621000300_descuento_total_documentos.sql` | F-PRE-25 | `copiar_presupuesto` (última: `20270619000400`), `facturar_presupuesto` y `emitir_nota_credito` (última vigente: verificar con `grep` en `origin/dokploy`; hoy `20270507460000` vía `20270619000400`) con el snapshot nuevo |

Cada función parte de su **última versión vigente en `origin/dokploy`**, verificada con `grep` al implementar (no de la tabla de arriba, que es la del momento de redactar). Una migración por historia: ninguna ya mergeada se amplía.

**Reversión** (migración posterior, exportando antes los datos; nada se destruye en el PR que lo crea): restaurar los cuerpos de `guardar_lineas_comprobante`, `copiar_presupuesto`, `facturar_presupuesto`, `emitir_nota_credito`, `obtener_comprobante`, `precio_linea_venta(_calculo)` y `lineas_con_promocion_desactualizada` desde `20270619000400`/`20270619000700`/`20270604000000`; `drop function` de las funciones nuevas y de las dos RPC; `alter table … drop column` de las cinco columnas; borrar las filas de `exportacion_total_columnas` y el tipo de evento; `drop table` de las dos tablas.

## Inventario del motor (cada función parte de su última versión vigente)

| Función | Cambio | Llamadores a adaptar |
|---|---|---|
| `private.tramo_descuento_total(empresa, total)` | **Nueva**: tramo de mayor `desde` ≤ total si la tienda está activa; sin filas si no | motor y guarda |
| `private.descuento_total_aplicable(producto, pct)` | **Nueva**: único lugar que llama a `private.descuento_con_tope` para el total; piso de $ 0,01 lo decide el motor (D9) | motor |
| `private.total_referencia_comprobante(comprobante \| líneas, empresa)` | **Nueva**: suma de líneas elegibles (D4, D5) con `precio_para_calculo(…, 'x1', null)` (sin lista del cliente) y el IVA de cada línea | `guardar_lineas_comprobante`, `copiar_presupuesto`, guarda |
| `private.precio_linea_venta_calculo` / `precio_linea_venta` | `drop` y recreación con `p_total_referencia numeric default null` al final y columnas `total_descuento_pct`, `precio_lista_unitario` al final del `returns table`; con `null` todo igual que hoy | `guardar_lineas_comprobante`, `copiar_presupuesto`, `lineas_con_promocion_desactualizada`, `motor_presupuesto_tienda` y cotización (estos dos **sin cambios de lógica**: siguen pasando `null`, solo se adapta la lista de columnas) |
| `public.guardar_lineas_comprobante` | Calcula el total **antes** del bucle de líneas (hoy cada línea se calcula sola), lo pasa al motor y guarda el snapshot de línea y de encabezado; las líneas con `precio_manual` o `sin_stock` no suman | panel y mostrador |
| `private.lineas_con_promocion_desactualizada` | Pasa el total al motor (evita falsos positivos) y compara el tramo guardado con el vigente (`PT412`, detalle `descuento_total`) | confirmación de factura |
| `public.copiar_presupuesto`, `facturar_presupuesto`, `emitir_nota_credito`, `obtener_comprobante` | Ver F-PRE-25 | — |

**Algoritmo del motor (por línea, con total informado)**: (1) `v_normal` como hoy; (2) escala como hoy (gana si es estrictamente menor); (3) tramo: `pct = descuento_total_aplicable(producto, tramo.pct)`; si `pct > 0`, `neto = round(neto_escala(producto, empresa, pct), 2)`; gana si `neto >= 0,01` y es **estrictamente menor** que el mejor hasta ahí; al ganar se limpia el snapshot de la escala y de la lista y se llena `total_descuento_pct`; (4) promoción como hoy (estrictamente menor que lo anterior). Como la comparación es secuencial con `<`, el empate resuelve normal → escala → total (D7). `precio_lista_unitario` = neto de `precio_para_calculo(…, 'x1', null)` (nulo si falta cotización).

## Piezas fuera de la base (`apps/web`)

- `pages/ventas/configuracion/DescuentosMontoTab.tsx` (registrada en `PESTANAS_CATALOGO`, con una forma de pestaña sin tabla de catálogo) y `lib/ventas/descuentoTotal.ts` (lectura, guardado, validación espejo solo informativa: la autoridad es la base, traducción de `42501`/`40001`/`23505`/`22023`). Usa el selector «Empresa» ya existente en la pantalla, el aviso flotante de la pantalla y los campos con prefijo `$` y sufijo `%` del template; interruptor accesible (`role="switch"`).
- `lib/ventasLineas.ts` y `LineasComprobante`: rótulo «Por monto −N %» junto a `rotuloDescuentoPorCantidad`, frase del total y «Ahorro…» a partir de lo que devuelve `obtener_comprobante`; nota de crédito con la misma marca.
- Ayuda y manual (`ayuda/contenidos/…`, `manualPorDestino.ts`, capturas con `pnpm docs:capturas`), `docs/precios.md` (sección «Descuento por total»), `docs/proteccion-margen.md` (el consumidor ya existe: cita la nueva función) y fila del `docs/roadmap-template.md`. Sin `kestra`, `superset` ni `workers`.

## RLS, permisos y grants

- Tablas: RLS con `organizacion_id = private.organizacion_id()` y acceso a la empresa con `private.nivel_ventas_en_empresa(empresa_id) in ('lectura','edicion')` para `select`; sin políticas de `insert`/`update`/`delete` (se escribe solo por la RPC); `anon` sin privilegios; `grant … to service_role` (T1 de `verificar-trampas-conocidas`).
- `guardar_descuento_total`: exige `ventas` = edición en la empresa **y** ser Administrador (como `formas_pago`); valida que la empresa sea de la organización; los errores no distinguen empresa ajena de inexistente; lista acotada a 20 (`22023`).
- `obtener_descuento_total`: `lectura` alcanza.
- Funciones `private` de cálculo: `security definer`, `search_path = ''`, filtro explícito por organización, sin `grant` a `anon`/`authenticated`.
- Actividad: evento `descuento_total.guardado` (D18), declarado en el seed de `registro_inalterable.test.sql` en la tarea que lo crea.

## Pruebas previstas (por riesgo)

- **pgTAP**: `descuento_total_tramos` (validaciones, permisos, conflicto, idempotencia, exportación), `descuento_total_motor` (paridad tienda apagada/sin tramos/`null`, borde del tramo, IVA mixto, exentos, USD, precio propio, tope, máximo 0, líneas manuales, snapshot), `descuento_total_combinacion` (matriz normal/lista/descuento personal × escala × total × promoción, empates, snapshot exclusivo, guarda sin falsos positivos y `PT412` por cambio de tramo), `descuento_total_documentos` (copiar, facturar, nota de crédito, inmutabilidad ante cambio de tramos), `descuento_total_seguridad` (dos organizaciones, tiendas sin acceso, `anon`, `lectura`, `search_path`, ninguna RPC pública devuelve tramos).
- **Vitest**: pestaña (carga, alta, edición, «Quitar», interruptor, errores, solo lectura, cambio de empresa), líneas y frase del comprobante, nota de crédito, axe a 320/768/1440 px, cobertura de ayuda y `manual.test`.
- **E2E**: `apps/web/e2e/descuento-por-total.e2e.ts` (cargar tramos → armar un presupuesto que llegue al tramo → ver la marca y la frase → copiar → facturar).
- **Checks del repo**: `pnpm der:check`, `matriz:check`, `prototipo:check`, `ui:empresas:check`, `estilos:check`, `tareas:check`, `docs:check`, `verificar-migraciones --estricto`, `prepush`.

## Riesgos

- **Cambio de precio real**: la migración del motor cambia lo que se cobra solo en tiendas con el interruptor encendido; nace apagado y sin tramos, por lo que desplegarla no mueve ningún precio. La paridad se prueba contra una copia del cálculo anterior.
- **Cálculo en dos pasadas**: el total exige conocer todas las líneas antes de fijar el precio de cada una; el costo es una pasada extra por líneas (tope de 200) con las funciones ya indexadas.
- **Dos ramas que redefinen `conjuntos_exportacion_total()` o las funciones de venta**: rebasar sobre la vigente antes de cada merge.
