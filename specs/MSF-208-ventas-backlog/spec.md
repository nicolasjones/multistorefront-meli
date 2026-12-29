# Feature Specification: Ventas y despacho · Ventas backlog (compuerta de F-VTA-34 y F-VTA-35)

**Épica**: MSF-208 · **Spec**: `ventas-backlog` · **Historias**: F-VTA-34 Facturación electrónica ARCA (MSF-356, XL) y F-VTA-35 Pedidos desde la tienda online (MSF-364, L) · **Prioridad**: P3 · **Hito**: Backlog, sin fecha · **Horas**: a estimar
**Alcance de entrega**: `refine`, `supabase`, `workers` **cuando se prioricen** (ARCA necesitaría un proceso aislado; ver D-6). **Esta spec no entrega nada**: es la compuerta de las dos ideas y no abre trabajo de construcción. Sin `kestra` ni `superset` previstos.
**Fuente**: el ticket MSF-208, el código verificado en `HEAD` (2026-12-29) y las specs entregadas `20261027-100000-ventas-mejoras` (que ya declara que F-VTA-34/35 no son suyas) y `20270306-100000-tienda-compra-y-cuentas` (decisión D-1: checkout, pagos y ARCA quedan fuera).

## Objetivo

Dejar por escrito, sin inventar requisitos, qué son F-VTA-34 y F-VTA-35, qué existe hoy, qué las separa de lo ya entregado y **qué tiene que pasar para que cada una pase a un hito** (condiciones de entrada). Cuando el cliente decida priorizarlas, se redacta una spec de construcción por historia a partir de esta; hasta entonces el backlog no se toca.

## Estado actual (verificado en el código)

| Tema | Hoy | Consecuencia |
|---|---|---|
| Comprobantes de Ventas | `dominio.comprobantes_venta` con `tipo` ∈ `factura|presupuesto`. Son **internos**: sin validez impositiva; la impresión lleva «Documento no válido como factura» (`docs/producto/ventas-comprobantes.md`). | La facturación fiscal se resuelve **fuera** de la plataforma. Es el supuesto del ticket y sigue vigente. |
| Facturar presupuesto | Entregada (`20271118-110000-lote-39-facturar-presupuesto`): convierte un presupuesto aceptado en factura **interna** con vínculo. | F-VTA-34 parte de ahí: una factura interna confirmada es lo que se informaría a ARCA. No se rehace. |
| ARCA | No hay ninguna integración, certificado ni campo fiscal (CAE, punto de venta, CUIT emisor) en el esquema. Solo menciones en specs como «fuera de alcance». | F-VTA-34 es construcción completa, no ajuste. |
| Pedidos desde la tienda | Entregada la «lista de pedido sin cobro» (llega a Consultas con ítems) y el «presupuesto desde la tienda» (comprobante `presupuesto`, canal `tienda_online`), detrás de la bandera `tienda_pedidos` (`20270306-100000-tienda-compra-y-cuentas`). Sin checkout, pago ni envío. | F-VTA-35 no es «ordenar»: es lo que falta para que el pedido de la tienda se convierta en venta con su despacho. |
| Checkout y pagos en línea | No existen; son F-TDA-26 (MSF-334, otra épica, fuera de esta). | F-VTA-35 depende de F-TDA-26 cuando se priorice; **sin link Blocks** hoy. |

## Historias

### F-VTA-34 · Facturación electrónica ARCA (P3, XL)

**Qué es (según el ticket):** emitir facturas electrónicas fiscales ante ARCA desde la plataforma. Es la F-VEN-05 del componente Consultas y ventas y **se divide al planificar** por su tamaño.
**Qué no es (hoy):** no cambia los comprobantes internos ni su leyenda; mientras no se haga, la facturación fiscal sigue fuera.
**Requisitos:** *sin redactar*. Se redactan con el cliente (ver «Condiciones de entrada»).

### F-VTA-35 · Pedidos desde la tienda online (P3, L)

**Qué es (según el ticket):** que los pedidos hechos en la tienda online lleguen a Ventas como ventas para despachar. Reemplaza a F-VEN-04.
**Qué no es (hoy):** no rehace la lista de pedido ni el presupuesto desde la tienda, que ya existen.
**Requisitos:** *sin redactar*; dependen de F-TDA-26 (cobro y envío en línea).

## Condiciones de entrada (para pasar a un hito)

Cada historia pasa a un hito solo cuando se cumplan **todas** las suyas; recién entonces se redacta su spec de construcción (con DER, matriz pantalla↔criterios, empresa activa y alcance de entrega).

- **CE-1 (ambas)** El cliente fija prioridad, hito y horas, y entrega el prototipo de las pantallas (hoy «sin pantallas dibujadas»).
- **CE-2 (ambas)** La spec de construcción declara el comportamiento con la **empresa activa** (una empresa y «Todas mis empresas» si el prototipo lo ofrece) y un test que cambie de empresa.
- **CE-3 (F-VTA-34)** El cliente confirma, por cada empresa que factura, condición ante el IVA, CUIT, puntos de venta y tipos de comprobante a emitir (A/B/C, notas de crédito/débito).
- **CE-4 (F-VTA-34)** Se decide cómo se hablará con ARCA (servicio propio o proveedor) y quién custodia certificados y claves fiscales. **Nunca** viajan al navegador, a Git ni a los logs; viven en un secreto de infraestructura y el proceso que firma es aislado (`workers/`, con su lista de salida de red).
- **CE-5 (F-VTA-34)** Se define qué pasa con las facturas internas ya emitidas y con la leyenda «Documento no válido como factura» (convivencia, no migración retroactiva) y cómo se anula o corrige un comprobante ya autorizado (nota de crédito, no borrado).
- **CE-6 (F-VTA-35)** F-TDA-26 (MSF-334) tiene spec aprobada; hasta entonces F-VTA-35 no se especifica. Al cumplirse se agrega el link Blocks.
- **CE-7 (F-VTA-35)** El cliente define cómo se cobra y se despacha un pedido de la tienda (medios de pago, envíos, quién confirma) y si el stock se reserva al pedir o al pagar.
- **CE-8 (ambas)** Hay una épica con orden de merge claro respecto de `ventas-mejoras` y de Tiendas online, para no pisar migraciones ni la función de exportación total (trampas conocidas del repo).

## Preguntas para el dueño (supuestos a confirmar)

Se preguntan **una sola vez**; si no hay respuesta, rige la recomendación.

| # | Pregunta | Recomendación (supuesto) |
|---|---|---|
| Q-1 | ¿Se quedan las dos historias en backlog sin fecha? | Sí. Es lo que dice el ticket; nadie las prioriza hasta que haya demanda real. |
| Q-2 | ¿ARCA se hace con servicio propio o con un proveedor? | Decidirlo en CE-4, con costo y mantenimiento a la vista. Sin recomendación firme hoy: la licencia y el costo del proveedor son del dueño. |
| Q-3 | ¿F-VTA-34 se divide? | Sí, al planificar (el ticket lo dice): certificados y configuración fiscal; emisión; notas de crédito y anulación; impresión fiscal. |
| Q-4 | ¿Los pedidos de la tienda entran como `factura` en borrador o como `presupuesto`? | Como `presupuesto` aceptado y luego «Facturar presupuesto», para reutilizar lo entregado. Se confirma en CE-7. |

## Alcance de esta spec

- **Dentro:** este documento, el plan y las tareas de cierre documental.
- **Fuera:** todo código, migración, flow, worker, pantalla o prueba. Cualquier requisito funcional de F-VTA-34 o F-VTA-35 (no se inventa: se redacta con el cliente).

## Criterios de aceptación de esta spec

- **AC-1** La spec distingue lo entregado de lo faltante y cita la spec o migración que lo respalda (tabla «Estado actual»).
- **AC-2** Cada historia lista lo que es, lo que no es y sus condiciones de entrada; ningún requisito de negocio está presentado como decisión del dueño.
- **AC-3** Ninguna condición debilita una regla existente; las de seguridad (CE-4) quedan fijadas antes de cualquier diseño.
- **AC-4** `pnpm docs:check`, `pnpm der:check` y `pnpm tareas:check` pasan.

## Modelo de datos (DER)

Sin cambios de esquema. Esta spec no crea ni altera tablas; las que siguen son las que F-VTA-34 y F-VTA-35 tocarían al construirse (candidatas, no comprometidas, sin columnas nuevas). Cada spec de construcción trae su DER completo.

| Tabla | Estado | Cambio |
|---|---|---|
| `dominio.comprobantes_venta` | existente | Sin cambios; sería el lado fiscal (ARCA) y el destino de los pedidos de la tienda |
| `dominio.empresas` | existente | Sin cambios; llevaría los datos fiscales por empresa |
| `dominio.consultas` | existente | Sin cambios; origen del pedido de la tienda |

```mermaid
erDiagram
  empresas ||--o{ comprobantes_venta : emite
  empresas ||--o{ consultas : recibe
```

## Matriz pantalla↔criterios

Esta spec **no tiene pantallas** (no hay prototipo ni inventario: «sin pantallas dibujadas»), por eso no hay ítems que mapear. Empresa activa: no aplica, porque no hay pantalla ni datos de empresa; las historias futuras la declaran (CE-2).
