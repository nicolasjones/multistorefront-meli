# Plan: Descuento por total de la compra (MSF-1078)

**Spec**: [`spec.md`](./spec.md) · **Decisiones**: [`decisiones.md`](./decisiones.md) · **Estado**: spec redactada, sin implementar.

## Enfoque

- **Un parámetro nuevo en el motor, detrás de una bandera.** `private.precio_linea_venta_calculo` gana `p_total_referencia numeric default null` (el total con IVA antes de descuentos de todo el comprobante). Con `null` se comporta **exactamente** como hoy (también la tienda y el presupuesto de la tienda, D16). Con un total elige el tramo, lo topa con `descuento_con_tope` y compite como un candidato más. **Todo el cálculo se hace solo si `private.bandera_activa('descuento_total')`** (D21): la crea F-PRE-23 con `insert … on conflict do nothing` y `activa = false` y **ninguna migración la enciende**: la enciende el equipo técnico por SQL, entorno por entorno (`docs/deployment.md`, líneas 50-55 y 715-722). Así cada PR puede mergearse solo sin cobrar un descuento que luego se pierde al facturar o devolver, y hasta el encendido F-PRE-22 a F-PRE-25 no cambian ningún precio.
- **El total lo calcula una sola función** `private.total_referencia_comprobante`, usada por el guardado, la copia y la guarda, para que los tres vean el mismo número (D4, D26).
- **Un solo punto para cada decisión**: `private.tramo_descuento_total(p_empresa, p_total)` (única lectura de los tramos en el cálculo) y `private.descuento_total_aplicable(p_producto, p_pct)` (único enganche del tope, gemela de `descuento_escala_aplicable`).
- **Reparto honesto entre F-PRE-23 y F-PRE-24**: el motor es una sola función, así que el núcleo del «rige el menor» (comparación secuencial normal → escala → total → promoción con `<` estricto y snapshot exclusivo) entra en F-PRE-23, que ya debe guardar datos correctos. F-PRE-24 entrega lo que la historia pide además: la matriz exhaustiva de combinaciones y sus pruebas, el ahorro, las marcas de lista y promoción junto a la del tramo, y corrige el motor si la matriz muestra una discrepancia.
- **Orden y un PR por historia** (`/speckit-implement` por historia, con `/clear` entre una y otra): F-PRE-22 tablas, RPC y pestaña (no cambia precios) → F-PRE-23 cálculo, snapshot, guarda y lectura (la de más riesgo) → F-PRE-24 combinación y ahorro → F-PRE-25 copia, factura, nota de crédito y el procedimiento documentado para encender la bandera.

## Esquemas (Principio VII, re-verificado en spec, plan y tareas)

| Objeto | Esquema | Por qué |
|---|---|---|
| `descuento_total_config`, `descuento_total_tramos`, columnas nuevas de `comprobantes_venta` y `comprobantes_venta_lineas` | `dominio` | Reglas y datos de negocio de la tienda |
| Fila `descuento_total` de `banderas_plataforma` | `public` | Tabla de plataforma existente |
| RPC `obtener_descuento_total(p_empresa)` y `guardar_descuento_total(p_empresa, p_activo, p_tramos, p_actualizado_en)` | `public` | Superficie de ejecución sin datos propios |
| `tramo_descuento_total`, `descuento_total_aplicable`, `total_referencia_comprobante`, motor y guarda | `private` | Sin `execute` para ningún rol de la API |

## Migraciones (aditivas; la máxima hoy en `dokploy` es `20270620000100`; se proponen `20270621…` y se renumeran al integrar con `verificar-migraciones --estricto`)

| Migración | Historia | Contenido |
|---|---|---|
| `20270621000000_descuento_total_tramos.sql` | F-PRE-22 | Las dos tablas (FK compuestas a `empresas`, `check`, único `(empresa_id, desde)`); RLS (`select`: organización + `private.nivel_ventas_en_empresa(empresa_id)` ≥ lectura); `revoke all` a `public`/`anon`/`authenticated` + `grant select` a `authenticated` + `grant … to service_role`; **filas de `private.exportacion_total_columnas` para las dos tablas** (precedente `20270619000300`, sin tocar `conjuntos_exportacion_total()`); tipo de evento `descuento_total.guardado` (no sensible); RPC `obtener_descuento_total` y `guardar_descuento_total` (`security definer`, `search_path = ''`, `revoke … from public, anon`, `grant execute … to authenticated`), con la concurrencia de D22 |
| `20270621000100_descuento_total_motor.sql` | F-PRE-23 | Bandera `descuento_total` (`insert … on conflict do nothing`, `activa = false`); **`revoke execute … from public, anon, authenticated, service_role` por cada firma nueva** de `precio_linea_venta` y `precio_linea_venta_calculo` (D35); **sin `select` por columna** sobre las dos columnas de la línea (D34); las cinco columnas nulables con `check`; **filas de `exportacion_total_columnas` para las tres columnas de `comprobantes_venta` y las dos de `comprobantes_venta_lineas`** (y su reversión); funciones `private` (`tramo_descuento_total`, `descuento_total_aplicable`, `total_referencia_comprobante`); `drop` y recreación de `precio_linea_venta(_calculo)`; `guardar_lineas_comprobante`, `obtener_comprobante` y `lineas_con_promocion_desactualizada` desde su última versión vigente |
| `20270621000200_descuento_total_combinacion.sql` | F-PRE-24 | Ajustes del motor que deje la matriz de pruebas; `ahorro` en `obtener_comprobante` |
| `20270621000300_descuento_total_documentos.sql` | F-PRE-25 | `copiar_presupuesto`, `facturar_presupuesto` y `emitir_nota_credito` con el snapshot (la migración **no** toca la bandera; D21) |

Cada función parte de su **última versión vigente en `origin/dokploy`**, verificada con `grep` al implementar: `guardar_lineas_comprobante`, `copiar_presupuesto`, `facturar_presupuesto`, `emitir_nota_credito` y `precio_linea_venta(_calculo)` en `20270619000400`; `obtener_comprobante` en `20270619000700`; `lineas_con_promocion_desactualizada` en `20270604000000`. Una migración por historia: ninguna ya mergeada se amplía.

**Reversión** (migración posterior, exportando antes los datos; nada se destruye en el PR que lo crea): apagar la bandera (`update … set activa = false`) ya revierte el comportamiento sin migrar; luego restaurar los cuerpos de las funciones desde las migraciones de partida; `drop function` de las funciones nuevas y de las dos RPC; `alter table … drop column` de las cinco columnas; borrar las filas de `exportacion_total_columnas` (las de las tablas y las de las columnas), el tipo de evento y la fila de la bandera; `drop table` de las dos tablas.

## Inventario del motor (cada función parte de su última versión vigente)

| Función | Cambio | Llamadores a adaptar |
|---|---|---|
| `private.tramo_descuento_total(empresa, total)` | **Nueva**: tramo de mayor `desde` ≤ total si la bandera y la tienda están activas; sin filas si no | motor y guarda |
| `private.descuento_total_aplicable(producto, pct)` | **Nueva**: único lugar que llama a `private.descuento_con_tope` para el total | motor y guarda |
| `private.total_referencia_comprobante(...)` | **Nueva**: suma de las líneas **elegibles ya validadas** (D4, D5, D26) con `precio_para_calculo(…, 'x1', null)` y el IVA de cada línea; versión sobre las filas guardadas para la guarda | `guardar_lineas_comprobante`, `copiar_presupuesto`, guarda |
| `private.precio_linea_venta_calculo` / `precio_linea_venta` | `drop` y recreación con `p_total_referencia` al final y `total_descuento_pct`, `precio_lista_unitario` al final del `returns table`; con `null` todo igual que hoy | `guardar_lineas_comprobante`, `copiar_presupuesto`, la guarda y `private.motor_presupuesto_tienda` (este último **sin cambio de lógica**: pasa `null`, solo se adapta la lista de columnas; `publico.cotizar_presupuesto_tienda` no llama al motor de línea y no cambia) |
| `public.guardar_lineas_comprobante` | **Dos pasadas** (D26): 1) valida cada línea con el código de hoy (incluido el permiso del precio manual) y arma las filas validadas; 2) calcula el total sobre esas filas, lo pasa al motor y guarda cada línea; las líneas con `precio_manual` o `sin_stock` no suman. Llamador real de la RPC: `lib/ventasLineas.ts:208`, que usan el comprobante y `lib/ventasMostrador.ts:83,112` (el mostrador **sí** pasa por esta RPC, D31); `pages/ventas/comprobante.tsx` y `lib/presupuestoDesdePedido.ts` no la llaman directo | — |
| `private.lineas_con_promocion_desactualizada` | Orden de salidas: (1) `origen_presupuesto_id` → 0 (sin cambio); (2) **nuevo** chequeo de tramo y de tope con la bandera encendida (recalcula el total sobre **todas** las líneas elegibles, compara el tramo vigente con el guardado, incluidos los nulos, y el % de cada línea con `total_descuento_pct` contra `descuento_total_aplicable` de hoy: **rechaza solo si el guardado lo supera**, subir el máximo no lo dispara; `PT412` / `precios_cambiaron` / detalle `descuento_total` o `descuento_maximo`); (3) las salidas actuales por banderas apagadas y la de «empresa no encontrada» (`20270604000000:725-727`; empresa y organización se leen antes del chequeo nuevo); (4) el CTE `candidatas` actual, cuya llamada al motor ahora pasa el mismo total | confirmación de factura |
| `public.copiar_presupuesto`, `facturar_presupuesto`, `emitir_nota_credito`, `obtener_comprobante` | `obtener_comprobante`: F-PRE-23 (lectura). `copiar_presupuesto`: **sin cambios de lógica en F-PRE-23** (llama al motor sin total por el `default null`; D37); copia del total y del snapshot en F-PRE-25, junto con `facturar_presupuesto` y `emitir_nota_credito` | — |

**Algoritmo del motor (por línea, con bandera y total informados)**: (1) `v_normal` como hoy (lista del cliente o descuento personal incluidos); (2) escala como hoy (gana si es estrictamente menor); (3) tramo: `pct = descuento_total_aplicable(producto, tramo.pct)`; si `pct > 0`, `neto = round(neto_escala(producto, empresa, pct), 2)`; gana si `neto >= 0,01` y es **estrictamente menor** que el mejor hasta ahí; al ganar: `descuento_aplicado = 0`, `lista_precio_id` y `lista_ajuste_pct` nulos, snapshot de la escala nulo y `total_descuento_pct = pct` (igual que hace la escala en `20270619000400`); (4) promoción como hoy (estrictamente menor que lo anterior; si gana, `total_descuento_pct` queda nulo). `precio_lista_unitario` = neto de `precio_para_calculo(…, 'x1', null)` (nulo si falta cotización). Encabezado según D10.

## Piezas fuera de la base (`apps/web`)

- `pages/ventas/configuracion/DescuentosMontoTab.tsx` (registrada en `PESTANAS_CATALOGO`; es una pestaña con su propia forma, sin tabla de catálogo) y `lib/ventas/descuentoTotal.ts` (lectura, guardado **serializado** con la versión devuelta por el anterior, validación espejo solo informativa, traducción de `42501`/`40001`/`22023`). `pages/ventas/configuracion/index.tsx`: el selector vuelve a la empresa activa cuando esta cambia (D28). Usa el selector «Empresa» existente (`FiltroEmpresa`/píldoras según lo que ya use la pantalla), el aviso flotante de la pantalla y los campos con prefijo `$` y sufijo `%` del template; interruptor accesible (`role="switch"`). Sin carga infinita (D29).
- `lib/ventasLineas.ts`, `LineasComprobante` y `pages/ventas/mostrador.tsx:313`: rótulo «Por monto −N %» junto a `rotuloDescuentoPorCantidad`, frase del total y ahorro a partir de `obtener_comprobante`; nota de crédito con la misma marca; el mostrador reutiliza el helper (D31).
- Ayuda y manual (`ayuda/contenidos/…`, `manualPorDestino.ts`, capturas con `pnpm docs:capturas`), `docs/precios.md` (sección «Descuento por total»), `docs/proteccion-margen.md` (nuevo consumidor del tope) y fila de `docs/roadmap-template.md`. Sin `kestra`, `superset` ni `workers`.

## RLS, permisos y grants

- Tablas: RLS con `organizacion_id = private.organizacion_id()` y acceso a la empresa con `private.nivel_ventas_en_empresa(empresa_id) in ('lectura','edicion')` para `select`; **sin políticas ni privilegios de escritura** (un `insert`/`update` directo falla, D24); `anon` sin privilegios; `grant … to service_role` (trampa T1).
- `guardar_descuento_total`: exige ser Administrador **y** `ventas` = edición en la empresa (D3; más estricta que `formas_pago`); valida la empresa contra la organización; errores indistinguibles entre ajeno e inexistente; lista acotada a 20 (`22023`); bloqueo y versión según D22. `obtener_descuento_total`: `lectura` alcanza.
- Funciones `private`: `security definer`, `search_path = ''`, filtro explícito por organización y `revoke execute … from public, anon, authenticated, service_role` (D25).
- Actividad: `descuento_total.guardado` declarado en el seed de `registro_inalterable.test.sql` en la tarea que lo crea.

## Pruebas previstas (por riesgo)

- **Cada pgTAP del descuento fija la bandera `activa` explícitamente en ambos sentidos y no confía en el valor por defecto.**
- **Tests vigentes que dependen de la firma de 8 argumentos o de las columnas del resultado** y se actualizan en F-PRE-23: la lista exhaustiva por archivo y línea (A, B, C y D) está en D36 de `decisiones.md`; `p_total_referencia` va al final con `default null` y se hace `drop function if exists` de la firma de 8 antes de crear la de 9.
- **pgTAP**: `descuento_total_tramos` (validaciones, carga malformada `22023`, permisos, primer guardado con versión nula, conflicto, choque de clave → `40001`, idempotencia, escritura directa que falla, evento sin importes, exportación de tablas), `descuento_total_motor` (paridad con bandera o tienda apagada o total nulo, borde del tramo, IVA mixto y exentos, USD, precio propio, tope, máximo 0, no redistribuir, líneas manuales y precio manual no autorizado, snapshot y nulos del encabezado, exportación de las cinco columnas, total inyectado ignorado, catálogo de firmas y de `execute`), `descuento_total_guarda` (salidas en orden, banderas de promociones y listas apagadas, origen presupuesto, cambio de tramo, cambio de tope, sin falsos positivos), `descuento_total_combinacion` (matriz y empates numéricos de la spec), `descuento_total_documentos` (copiar, facturar, nota de crédito, inmutabilidad, bandera encendida), `descuento_total_seguridad` (dos organizaciones, tiendas sin acceso, `anon`, `lectura`, `search_path`, ninguna RPC pública devuelve tramos).
- **Vitest**: pestaña (carga, alta, edición, «Quitar», interruptor, errores, guardados serializados, solo lectura, cambio de empresa con el selector reiniciado), líneas y frase del comprobante, nota de crédito, axe a 320/768/1440 px, cobertura de ayuda y `manual.test`.
- **E2E**: `apps/web/e2e/descuento-por-total.e2e.ts`.
- **Checks del repo**: `pnpm der:check`, `matriz:check`, `prototipo:check`, `ui:empresas:check`, `estilos:check`, `tareas:check`, `docs:check`, `verificar-migraciones --estricto`, `prepush`.

## Riesgos

- **Encendido**: al encender la bandera un borrador guardado antes (snapshot nulo) cuya tienda ya tiene tramo alcanzable recibe `PT412` una vez al confirmar y se resuelve re-guardando (`ConfirmarFacturaDialog.tsx:24`); la bandera la cambian el equipo técnico por SQL y `service_role`.
- **Cambio de precio real**: nace apagado (bandera y tiendas); desplegar F-PRE-22 a F-PRE-25 no mueve ningún precio mientras la bandera siga apagada. La paridad se prueba contra una copia del cálculo anterior.
- **Cálculo en dos pasadas**: una pasada extra por las líneas (tope de 200) con funciones ya indexadas.
- **Dos ramas que redefinen `conjuntos_exportacion_total()` o las funciones de venta**: rebasar sobre la vigente antes de cada merge.
