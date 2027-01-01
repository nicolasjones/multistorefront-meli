---
owner: tecnico
sources:
  - specs/20270105-100000-configuracion-dolar-y-precio-propio
  - supabase/migrations/20270213100001_cotizacion_configuracion.sql
  - supabase/migrations/20270213100002_cotizacion_alcance_empresa.sql
  - supabase/migrations/20270213100003_cotizacion_cambio_alcance.sql
  - supabase/migrations/20270213100004_cotizacion_usa_configuracion.sql
  - supabase/migrations/20270213100005_precios_propios_empresa.sql
  - supabase/migrations/20270213100006_precios_propios_calculo.sql
  - supabase/migrations/20270213100007_alertas_inicio_respeta_aviso.sql
  - supabase/migrations/20270213200001_simulador_precio_propio.sql
  - supabase/migrations/20270213200002_precio_propio_tienda_y_lineas.sql
  - supabase/migrations/20270213200003_margen_respeta_precio_propio.sql
  - supabase/migrations/20270216400000_confirmar_comprobante_cotizacion_por_empresa.sql
  - supabase/migrations/20270218500100_cotizacion_alcance_independiente_de_sesion.sql
  - supabase/migrations/20270218500200_cotizacion_medida_contra_aplicada_y_confirmacion.sql
  - supabase/migrations/20270218500300_cotizacion_configuracion_y_alcance_revision.sql
  - supabase/migrations/20270218500400_precios_propios_historial.sql
  - supabase/migrations/20270218500500_analitica_cotizacion_vigente.sql
  - supabase/migrations/20270218500600_precio_final_publico_sin_escala_x1.sql
  - supabase/migrations/20270218500700_exportacion_total_precios_propios_historial.sql
  - apps/web/src/components/cotizacion/BloqueQueVaACambiar.tsx
  - apps/web/src/components/precios/ReglaPrecioEmpresa.tsx
  - apps/web/src/components/precios/PrecioPropioEmpresas.tsx
  - apps/web/src/lib/formatoImporte.ts
revisada: 2026-11-29
---

# Configuración del dólar y precio propio (épica MSF-352)

> **Guía de referencia de ingeniería.** Existe una versión reorganizada: [versión técnica](tecnico/configuracion-dolar-y-precio-propio.md). Esta página conserva el detalle de contratos, RPC, migraciones y decisiones que las otras versiones pueden no repetir; ante una diferencia, verificá contra el código y la spec.

Spec: `specs/20270105-100000-configuracion-dolar-y-precio-propio/`. Alcance de entrega: `refine` y `supabase`. Tres historias sobre la cotización del dólar y los precios por empresa:

| Historia | Qué hace | Detalle |
|---|---|---|
| F-PRE-06 (MSF-419) | Configuración de la cotización: alcance (sistema o por empresa), redondeo, umbral para recalcular, confirmación y aviso en Inicio | `dolar-y-recalculo.md` |
| F-PRE-08 (MSF-423) | Precio propio de un producto en una empresa, en pesos o en dólares | `precios.md`, sección «Precio propio de un producto en una empresa» |
| F-PRE-09 (MSF-427) | Simulador «Así quedan los precios» con marca de precio propio | `precios.md`, sección «Simulador…» |

## Piezas de base de datos

Todas son aditivas. Las versiones se asignaron al integrar la épica con `dokploy` (las originales quedaban por debajo del máximo).

| Migración | Contenido | Esquema |
|---|---|---|
| `20270213100001_cotizacion_configuracion.sql` | `dominio.cotizacion_configuracion`, `obtener_configuracion_cotizacion`, `guardar_configuracion_cotizacion` | tabla en **`dominio`**, RPC en `public` |
| `20270213100002_cotizacion_alcance_empresa.sql` | `empresa_id` en cotizaciones, `private.cotizacion_para`, sobrecarga de `a_pesos` con empresa | `dominio` / `private` |
| `20270213100003_cotizacion_cambio_alcance.sql` | `previsualizar_cambio_alcance`, `cambiar_alcance_cotizacion` | `public` |
| `20270213100004_cotizacion_usa_configuracion.sql` | previsualizar, confirmar y descartar leen la configuración y reciben la empresa | `public` |
| `20270213100005_precios_propios_empresa.sql` | `dominio.precios_propios_empresa`, `fijar_precio_propio`, `quitar_precio_propio` | tabla en **`dominio`**, RPC en `public` |
| `20270213100006_precios_propios_calculo.sql` | el precio propio rige en `precio_neto_empresa`, `precios_empresa_neto` y las vistas previas | `private` / `public` |
| `20270213100007_alertas_inicio_respeta_aviso.sql` | `recalcular_alertas_inicio` respeta el aviso configurado | `public` (solo `service_role`) |
| `20270213200001_simulador_precio_propio.sql` | `previsualizar_precios_empresa` suma `precio_propio` | `public` |
| `20270216400000_confirmar_comprobante_cotizacion_por_empresa.sql` | `confirmar_comprobante` guarda costo y cotización de cada línea con la cotización de la empresa del comprobante (`private.cotizacion_para`) | `public` |
| `20270213200002_precio_propio_tienda_y_lineas.sql` | el precio propio rige en la tienda pública (`precio_final_publico*`) y en las líneas (`precio_para`); `private.neto_precio_propio` (retirada después: hoy es `private.neto_precio_propio_producto`) | `private` |
| `20270213200003_margen_respeta_precio_propio.sql` | `analitica.margen_producto_canal` usa el precio propio | `analitica` (vista) |
| `20270218500100_cotizacion_alcance_independiente_de_sesion.sql` | `private.cotizacion_alcance`; `cotizacion_para` ya no depende de la sesión | `private` |
| `20270218500200_cotizacion_medida_contra_aplicada_y_confirmacion.sql` | umbral y variación contra la cotización aplicada; `confirmar_cotizacion(p_empresa, p_variacion_vista)`; `estado_cotizacion.aplicada`; muestra con precio propio | `public` |
| `20270218500300_cotizacion_configuracion_y_alcance_revision.sql` | vista previa del cambio de alcance con precio propio y cotización destino; actividad con valor anterior y nuevo; recalcula las alertas de Inicio | `public` |
| `20270218500400_precios_propios_historial.sql` | `dominio.precios_propios_historial` (append-only) alimentada por `fijar_` y `quitar_precio_propio` | tabla en **`dominio`**, RPC en `public` |
| `20270218500500_analitica_cotizacion_vigente.sql` | Rentabilidad con la cotización aplicada por empresa: `analitica.cotizacion_para`, `cotizacion_cercana` por empresa, vistas de margen actual e histórico | `analitica` |
| `20270218500600_precio_final_publico_sin_escala_x1.sql` | saca el código muerto `escala = 'x1'` de `precio_final_publico` | `private` |
| `20270218500700_exportacion_total_precios_propios_historial.sql` | el historial de precios propios entra a la exportación total de la organización | `private` |

## Revisión de seguridad de la épica (T039, FR-028)

- **RLS**: `dominio.cotizacion_configuracion` y `dominio.precios_propios_empresa` con RLS por organización y por sección (`cotizacion_dolar` para la configuración; `productos` para los precios propios y su historial: lo que ve precios, ve precios propios); `select` para `authenticated`, **sin escritura directa**; sin privilegios para `anon`.
- **Claves foráneas compuestas** con la organización (`(empresa_id, organizacion_id)`, `(producto_id, organizacion_id)`): una empresa o un producto de otra organización no puede tener precio propio ni cotización.
- **RPC**: todas con `revoke … from public, anon` y `grant … to authenticated`; las `security definer` fijan `search_path = ''`, sacan organización y rol de la sesión (nunca de un parámetro) y devuelven `42501` sin el permiso. `recalcular_alertas_inicio` solo la ejecuta `service_role`.
- **Funciones `private.*` con grant a `authenticated`** (`cotizacion_config`, `precio_propio_empresa`, `cotizacion_para`, `a_pesos`): son `security definer` o `invoker` según el caso y acotan por la organización de la sesión; el esquema `private` no está expuesto por la API, así que solo se alcanzan desde otras funciones, vistas y políticas.
- **Actividad**: fijar y quitar un precio propio quedan en el historial de Actividad **sin importes** (el detalle lo ve quien ve Actividad); los importes viven en `dominio.precios_propios_historial` (sección `productos`). Guardar la configuración y cambiar el alcance dejan el valor anterior y el nuevo en la propia Actividad (registro inalterable).
- **Mercado Libre**: el precio propio no genera cola ni columna propia (FR-020).
- **Hallazgo corregido**: la vista previa del simulador convertía el precio central con la cotización de la **organización** aunque la empresa tuviera una propia, así que podía mostrar un central distinto del que cobra la tienda. Ahora usa la de la empresa, igual que `precios_empresa_neto`.
- **Verificación**: pgTAP `cotizacion_configuracion`, `cotizacion_alcance`, `precios_propios_empresa` y `simulador_precio_propio`, más `rls_en_toda_tabla` y los tests de `anon`, que corren en el job `database` del CI.

## Auditoría de lectores de `cotizacion_aplicada` (hallazgo bloqueante de la revisión)

`dominio.cotizacion_aplicada` pasó a una fila por empresa (20270213100002). Un lector que la consulta solo por organización puede devolver varias filas (error 21000 en una subconsulta escalar) o la cotización equivocada. Revisados todos los lectores de `cotizacion_aplicada`, `cotizacion_inicial` y `a_pesos` en `supabase/`, `workers/` y `apps/web/src`:

| Lector | Resultado |
|---|---|
| `public.confirmar_comprobante` (20270202201006) | **Arreglado** en 20270216400000: la subconsulta sin `empresa_id` fallaba con alcance «empresa» y el costo usaba la cotización general. Ahora `private.cotizacion_para(org, empresa)` y `private.a_pesos` de 4 argumentos con la empresa del comprobante. |
| `private.cotizacion_para`, `private.cotizacion_vigente_para`, `cotizacion_estado` (20270213100002/100004) | No aplica: filtran por `empresa_id` (igual o nulo) y por alcance. |
| `previsualizar_cambio_alcance`, `cambiar_alcance_cotizacion`, `confirmar_cotizacion` (20270213100003/100004) | No aplica: insertan o borran con `empresa_id` explícito; las lecturas pasan por `cotizacion_para`. |
| `private.a_pesos` de 3 argumentos y sus usuarios (`productos_precio_costo`, `analitica.a_pesos`, inventario valorizado) | No fallan (leen solo la fila general, `empresa_id is null`, una por organización): valorizan con la cotización general. Limitación declarada: con alcance «empresa» ignoran la cotización propia, porque no tienen empresa. |
| Joins a `cotizacion_inicial` (vistas de margen y `productos_precio_costo`) | No aplica: es una fila por organización, no duplica filas. |
| Workers, funciones de borde y `apps/web/src` | No leen `cotizacion_aplicada`: la web solo lee `cotizacion_inicial` (una fila). |

**Textos e importes en pantalla (lote 34).** Los importes en dólares de «Qué va a cambiar» (`BloqueQueVaACambiar.tsx`) se escriben con `formatearNumeroImporte(..., { centavos: 'siempre' })`, el formateador único de importes del panel (`apps/web/src/lib/formatoImporte.ts`: punto de miles, coma decimal, dos decimales). El texto de la regla de precio de empresa aclara que los productos con precio propio ignoran el ajuste y que ese precio se carga al editar el producto, en «Precio propio por empresa» (`ReglaPrecioEmpresa.tsx`). La cotización del dólar, que se guarda con 4 decimales, no usa ese formato de dos decimales: se muestra con `formatearCotizacion` (`apps/web/src/lib/cotizacion.ts`, hasta 4 decimales vía `formatearImporteHasta`; un entero no lleva decimales), también en el texto «Dólar vigente …» de `ReglaPrecioEmpresa.tsx`.
## Correcciones de la revisión independiente (QA y Code/Security)

La revisión de la épica (PR #774) encontró lo siguiente; todo está corregido en migraciones nuevas (nunca se editó una ya aplicada) con pgTAP y Vitest.

- **Bloqueante, `confirmar_comprobante`** (`20270216400000`): ver «Auditoría de lectores» más arriba.
- **Rentabilidad con otra cotización que la tienda** (`20270218500500`): `analitica.margen_producto_canal` convertía con `cotizacion_inicial`. Ahora usa `analitica.cotizacion_para(org, empresa)` (envoltorio `security definer` de `private.cotizacion_para`, `execute` solo para `superset_analitica`) tanto para el precio (propio en USD incluido) como para el costo, calculada una vez por empresa. La alerta `margen_negativo` sale de la misma vista. La historia (`margen_historico_producto_canal`) usa `analitica.cotizacion_cercana(org, fecha, empresa)`: la carga APLICADA (`recalculo_aplicado`; una confirmada bajo el umbral nunca se usó para cobrar) más cercana entre las generales y las de esa empresa (exacto sin conocer el alcance de cada fecha, porque `cargar_cotizacion` guarda `empresa_id` nulo solo con alcance «sistema»). Elige la carga más cercana EN EL TIEMPO a cada fecha, no necesariamente la que estaba vigente en ella. Un cambio de alcance escribe `cotizacion_aplicada` sin fila en `dominio.cotizaciones`, así que no aparece como punto de la historia. Las cargas de antes de la recalculación (`recalculo_aplicado = false` por omisión) no se usan: nunca movieron un precio. La única escritura de `dominio.cotizaciones` en el sistema es `confirmar_cotizacion` (que fija el flag); no hay seeds, workers ni importaciones que la escriban.
- **Variación del historial**: `valor_anterior` y `variacion_pct` guardados (y la variación que lista `listar_cotizaciones`) son contra la carga anterior, mientras que la decisión de recalcular y el aviso se miden contra la aplicada. Pueden diferir: con aplicada 1.000, última carga 1.040 (sin aplicar) y nueva 1.151, el servidor mostró +15,1 % y el historial guarda +10,67 % (contra 1.040). La historia **no** aplica el precio propio (no tenía historial antes de `20270218500400`).
- **Umbral contra lo aplicado** (`20270218500200`): el umbral y la variación se miden contra la cotización aplicada (`private.cotizacion_para`), no contra la última carga: con umbral 5 %, aplicada 1.000, las cargas 1.040 y 1.081 ya no dejan la tienda en 1.000 sin aviso (1.081 es +8,1 % y se aplica). `dominio.cotizaciones.valor_anterior`/`variacion_pct` siguen siendo contra la carga anterior (coinciden con la variación que muestra `listar_cotizaciones`). `estado_cotizacion` suma `aplicada` y pasa a `security definer` con chequeo explícito de `cotizacion_dolar` (la pendiente solo la ve quien edita): un rol sin `productos` también recibe la aplicada. El aviso de Inicio y el diálogo de carga informan y miden contra ese valor.
- **Variación inusual obligatoria en el servidor** (`20270218500200`): `confirmar_cotizacion(p_empresa uuid default null, p_variacion_vista numeric default null)`. Si |variación real| supera `confirmacion_pct`, la base exige `p_variacion_vista` (la variación del aviso que el usuario tenía a la vista) y que coincida con la real ±0,05 puntos (mandá el valor exacto de la vista previa; el servidor tolera hasta 0,05 puntos, de modo que un cliente externo que lo redondee a 1 decimal también pasa): sin ella, `22023` con `hint = 'variacion_inusual'`; si difiere (otro usuario aplicó un dólar distinto o cambió la pendiente mientras se revisaba), `22023` con `hint = 'variacion_cambio'` y el mensaje «El dólar cambió mientras revisabas: revisá de nuevo». Nada se escribe. Un booleano no alcanzaba: la pantalla podía mostrar +16 % y confirmar un +60 % que nadie vio. La pantalla manda la variación del aviso a la vista (null si no había aviso) y ante cualquiera de los dos hints recalcula la vista previa. Las firmas `confirmar_cotizacion(uuid)` y `(uuid, boolean)` se retiran (un cliente que no manda `p_variacion_vista` sigue funcionando para variaciones normales). La función toma el `pg_advisory_xact_lock` antes de leer la configuración, así un `guardar_configuracion_cotizacion` concurrente no deja umbral y confirmación desfasados.
- **Historial de precios propios** (`20270218500400`): `dominio.precios_propios_historial` (valor anterior y nuevo, moneda, empresa, producto, actor, nombre del actor y fecha). La escriben solo `fijar_precio_propio` y `quitar_precio_propio` (una operación idempotente no agrega fila); `authenticated` solo lee (organización de la sesión y `productos` ≥ lectura); triggers de inalterabilidad (update, delete y truncate fallan con `42501` aun para el dueño; solo la baja de la organización lo borra en cascada). Sin claves foráneas a productos ni empresas: sobrevive a su baja, y la baja en cascada de un producto o una empresa deja la fila 'quitado' (trigger sobre `precios_propios_empresa`). Las RPC serializan por (producto, empresa) con un advisory lock. Los triggers de inalterabilidad son `enable always` (no se saltean con `session_replication_role = replica`). `actor_nombre` guarda el nombre o email del actor en el momento (foto al registrar, igual que la actividad): es un dato personal en una tabla inalterable y se rige por la misma política de retención que la actividad.
- **Precio de la tienda independiente de la sesión** (`20270218500100`): `cotizacion_para` leía el alcance con `cotizacion_config`, que devuelve los valores por omisión a una sesión de OTRA organización. Un usuario con membresía en otra organización que navegaba la tienda veía el precio con la cotización general aunque la empresa tuviera la suya. Ahora el alcance sale de `private.cotizacion_alcance` (sin filtro de sesión, solo devuelve el alcance). `cotizacion_config` no cambia.
- **Alertas de Inicio** (`20270218500300`): guardar la configuración (apagar o encender el aviso) o cambiar el alcance reejecuta `recalcular_alertas_inicio` en la misma transacción; antes `dolar_sin_cargar` quedaba desfasada hasta el siguiente barrido.
- **Vistas previas con precio propio** (`20270218500200`, `20270218500300`): `previsualizar_cambio_alcance` y `cambiar_alcance_cotizacion` cuentan con `private.precios_usd_por_empresa` (un producto en USD con precio propio en pesos no cuenta; un precio propio en USD sobre un producto en pesos sí) y simulan con la cotización destino (la general, que rige en ambos sentidos). La muestra incluye los productos en ARS con precio propio en USD (por empresa trae `usd`). `previsualizar_cotizacion` aplica la misma regla de muestra.
- **Escalas x5/x10/x50 con precio propio** (`20270218500600` y pgTAP): un precio de escala cargado a mano gana sobre el precio propio (es un precio por cantidad); el precio propio manda en x1 y donde la escala no tiene precio. `producto_precios_escala` tiene `check (escala in ('x5','x10','x50'))`: no existe una fila x1, así que el hueco «x1 con escala manual» es inalcanzable y el join `escala = 'x1'` de `precio_final_publico` era código muerto (retirado; resultado idéntico).
- **Aviso de cotización**: con alcance «una por empresa» y «Todas mis empresas» el aviso de Inicio pide elegir una empresa en la barra superior (antes mostraba una cotización general que no es de nadie).

### Limitaciones que se conservan (documentadas)

- `public.productos_precio_costo` y `analitica.a_pesos` de 3 argumentos (inventario valorizado) usan la cotización **general** y no el precio propio: el precio central y la valorización del stock son de la organización, no de una empresa. Con alcance «empresa» la tienda puede cobrar distinto del central; el margen por empresa sí usa la cotización de la empresa y su precio propio (Rentabilidad).
- La historia de márgenes no aplica el precio propio de fechas pasadas (no se inventa un historial anterior a `20270218500400`).
- Exportar e importar productos llevan solo `precio_lista`: los precios propios por empresa no viajan (ver `catalogo-exportacion.md`).
- `estado_cotizacion` (`security definer`) devuelve `productos_usd` (un conteo de productos activos en USD, sin importes) a un rol con `cotizacion_dolar` aunque no tenga `productos`.
- `private.cotizacion_alcance(org)` devuelve `'sistema'` también para una organización inexistente o sin configuración. Está otorgada a `authenticated` (la necesita `cotizacion_para`, que es `security invoker`): con SQL directo una sesión puede averiguar el alcance (un bit: sistema o empresa) de otra organización por uuid. No expone la configuración ni importes; el esquema `private` no está expuesto por la API.

### Contrato de `confirmar_cotizacion` y bloqueos (revisión final)

- Con vista previa, la pantalla manda SIEMPRE `p_variacion_vista` (la variación de la vista previa); la base la ignora si la variación real no es inusual. La pantalla decide si muestra el aviso con el `confirmacion_pct` que devuelve la vista previa (el de la base ahora), no con el de la configuración cargada antes: así un umbral cambiado por otra persona no produce rechazos en bucle.
- Reversión de `20270218500200`: hay que BORRAR `confirmar_cotizacion(uuid, numeric)` antes de recrear `confirmar_cotizacion(uuid)`; si no quedarían dos funciones con el mismo nombre.
- Bloqueos: `confirmar_cotizacion`, `guardar_configuracion_cotizacion` y `cambiar_alcance_cotizacion` toman el mismo `pg_advisory_xact_lock('cotizacion:' || organización)` y lo hacen antes de leer la configuración; ninguna toma otro bloqueo ni `for update` en orden inverso (la pendiente se bloquea con `for update` recién después del advisory lock, solo en `confirmar_`). No hay riesgo de deadlock entre ellas.
- **Exportación total**: `dominio.precios_propios_historial` es un dato de negocio de la organización (historia de los precios que cargó el cliente) y se EXPORTA; `20270218500700` la agrega a `private.conjuntos_exportacion_total()` (la guardia pgTAP de completitud de `exportacion_total` la exige en la lista o en las exclusiones). Incluye `actor_nombre`, igual que la actividad exportada.

> Dólar por proveedor (MSF-1070): lo descripto en este documento es el dólar General. Un producto en USD cuyo proveedor tiene un tipo de dólar o un valor propio se calcula con ese dólar; ver [Cotización por proveedor](cotizacion-por-proveedor.md).

> Nota (MSF-1089): «Precios y moneda» suma el «Margen mínimo» de la empresa (% de ganancia sobre el costo; vacío = sin mínimo) y el aviso «Queda bajo el margen mínimo» al guardar la regla o un precio propio. Ver [Protección de margen](proteccion-margen.md).
