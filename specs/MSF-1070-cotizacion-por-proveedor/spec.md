# Feature Specification: Precios y dólar · Cotización por proveedor

**Épica**: MSF-1070 · **Spec**: `cotizacion-por-proveedor` · **Prioridad**: P1 · **Pedido por**: Cliente (propuesta comercial, sección 4, y definiciones del 29-dic)
**Historias**: F-PRE-16 (MSF-1071), F-PRE-17 (MSF-1072), F-PRE-18 (MSF-1073)
**Alcance de entrega**: `refine`, `supabase` (sin `kestra`, `superset` ni `workers`: el cálculo es al leer y las escrituras son RPC transaccionales).
**Fuentes**: ticket MSF-1070, `design/pantallas/CotizacionProveedor.dc.html` y `Cotizacion.dc.html` (+ inventarios), `design/GUIA-pedidos-cliente.md`. Las decisiones y sus alternativas están en `decisiones.md` (D1–D15). Esta spec **traduce**; no agrega alcance. Bloquea a «Precio calculado desde costo y margen» (MSF-1074).

## Objetivo

Al terminar, el administrador crea los tipos de dólar que necesite, carga sus valores cuando quiera y asigna a cada proveedor una moneda de costo y un tipo de dólar o un valor propio. Ese dólar se usa en todos los lugares donde corresponda para sus productos: costo, rentabilidad y precio de venta en panel, tiendas, presupuestos, comprobantes, reportes y publicaciones.

## Qué ya existe (verificado en el código)

- **General = la cotización actual**: `dominio.cotizacion_inicial`, `cotizacion_pendiente`, `cotizaciones` (historial append-only), `cotizacion_aplicada`, `cotizacion_configuracion` (alcance sistema/empresa, umbral, redondeo) y las RPC `cargar_cotizacion`, `previsualizar_cotizacion`, `confirmar_cotizacion`, `descartar_cotizacion`, `listar_cotizaciones`, `cotizacion_del_dia`. Pantalla `/cotizacion` (`apps/web/src/pages/cotizacion/`) e historial (`pages/historial/CotizacionesTab.tsx`, `lib/cotizacionHistorial.ts`). **Esta épica no cambia nada de esa pantalla salvo el selector de vista** (supuesto del ticket).
- **Único punto de conversión hoy**: `private.a_pesos(importe, moneda, org[, empresa])` → `private.cotizacion_para(org, empresa)`. Lo llaman unos 40 archivos de migración: vista `productos_precio_costo` (costo y margen), `precio_para`/`precio_linea_venta`(+`_calculo`), `precio_final_publico`, `precio_sin_sesion`, precio propio y promociones, motor de presupuesto de la tienda, `confirmar_comprobante` (guarda `comprobantes_venta_lineas.cotizacion`), analítica de margen, simulador e impacto del dólar.
- `dominio.proveedores` (+ `proveedores_empresas`), `dominio.productos` (`moneda`, `proveedor_id`, un solo proveedor), `dominio.producto_costos` (costo, solo sección `rentabilidad`).
- **No existe**: tipos de dólar, moneda ni dólar por proveedor. Estado de las historias: las tres **por hacer**.

### Esquema de datos (Constitución, Principio VII)

| Objeto | Esquema | Historia | Justificación | Acceso |
|---|---|---|---|---|
| `dominio.tipos_dolar` (**nueva**) | `dominio` | F-PRE-16 | Dato de negocio del producto (política de precios). | RLS por organización; `select` con `cotizacion_dolar`≥`lectura`; escritura solo por RPC; `anon` sin privilegios; `grant … to service_role` |
| `dominio.proveedor_moneda_dolar` (**nueva**) | `dominio` | F-PRE-16 | Moneda de costo y dólar de cada proveedor. | Ídem; FK compuesta a `proveedores` y `tipos_dolar` |
| `dominio.cotizaciones` (**alterada**: `tipo_dolar_id`, `proveedor_id`, `tipo_dolar_nombre`, `productos_alcanzados`) | `dominio` | F-PRE-16 (columnas) y F-PRE-17 (cargas) | Mismo historial inmutable. | RLS y trigger append-only vigentes |
| RPC `public.*` y `private.cotizacion_producto`, `a_pesos_producto` | `public` / `private` | todas | Superficie de ejecución y cálculo; no guardan datos. | `revoke … from public, anon`; `grant execute … to authenticated` solo las RPC |

Migraciones **aditivas**, cada una con su reversión en el encabezado (ver `plan.md`). Las ventas ya hechas no se tocan.

## Modelo de datos (DER)

| Tabla | Estado | Cambio |
|---|---|---|
| `dominio.tipos_dolar` | nueva | Tipo de dólar de la organización: nombre único, valor vigente, activo |
| `dominio.proveedor_moneda_dolar` | nueva | Moneda de costo y dólar (general, tipo o valor propio) de un proveedor |
| `dominio.cotizaciones` | alterada | Historial: suma `tipo_dolar_id`, `proveedor_id`, `tipo_dolar_nombre`, `productos_alcanzados` |
| `dominio.proveedores` | existente | Sin cambios; es el origen de la asignación |
| `dominio.productos` | existente | `moneda` y `proveedor_id` determinan el dólar efectivo |
| `dominio.producto_costos` | existente | Costo (solo `rentabilidad`) |
| `dominio.cotizacion_aplicada` | existente | General vigente |
| `dominio.cotizacion_inicial` | existente | General de arranque |
| `dominio.cotizacion_configuracion` | existente | Alcance del General |
| `dominio.empresas` | existente | Tienda; define el General cuando el alcance es por empresa |
| `dominio.comprobantes_venta_lineas` | existente | Guarda `cotizacion` por línea |
| `public.registro_actividad` | existente | Eventos de tipos y asignaciones |
| `public.tipos_evento_actividad` | existente | Filas nuevas: eventos de la épica (no sensibles) |

```mermaid
erDiagram
  organizaciones ||--o{ tipos_dolar : tiene
  organizaciones ||--o{ proveedor_moneda_dolar : tiene
  proveedores ||--o| proveedor_moneda_dolar : configura
  tipos_dolar ||--o{ proveedor_moneda_dolar : "es usado por"
  tipos_dolar ||--o{ cotizaciones : "historial de"
  proveedores ||--o{ cotizaciones : "valor propio de"
  proveedores ||--o{ productos : abastece
  productos ||--o| producto_costos : "costo de"
  productos ||--o{ comprobantes_venta_lineas : "se vende en"
  empresas ||--o{ cotizacion_aplicada : "General de"
  empresas ||--o{ proveedores_empresas : abastece
  proveedores ||--o{ proveedores_empresas : "abastece a"
  organizaciones ||--|| cotizacion_configuracion : configura
  organizaciones ||--o{ cotizacion_inicial : arranca
  organizaciones ||--o{ registro_actividad : audita
  tipos_evento_actividad ||--o{ registro_actividad : "tipo del evento"

  tipos_dolar {
    uuid id PK "nueva"
    uuid organizacion_id FK "nueva"
    text nombre "nueva: único por organización, sin «General» ni «Propio»"
    numeric valor "nueva: pesos por dólar, mayor que cero"
    boolean activo "nueva"
  }
  proveedor_moneda_dolar {
    uuid proveedor_id PK "nueva"
    uuid organizacion_id FK "nueva"
    text moneda_costo "nueva: USD o ARS"
    text dolar_modo "nueva: general, tipo o propio"
    uuid tipo_dolar_id FK "nueva: solo con modo tipo"
    numeric valor_propio "nueva: solo con modo propio"
  }
  cotizaciones {
    uuid id PK
    uuid organizacion_id FK
    numeric valor
    uuid tipo_dolar_id FK "alterada: nulo = General o propio"
    uuid proveedor_id FK "alterada: valor propio de un proveedor"
    text tipo_dolar_nombre "alterada: instantánea del nombre"
    integer productos_alcanzados "alterada: productos en USD alcanzados"
  }
  proveedores { uuid id PK }
  productos {
    uuid id PK
    text moneda
    uuid proveedor_id FK
  }
  producto_costos { uuid producto_id PK }
  cotizacion_aplicada { uuid id PK }
  cotizacion_inicial { uuid organizacion_id PK }
  cotizacion_configuracion { uuid organizacion_id PK }
  empresas { uuid id PK }
  proveedores_empresas { uuid proveedor_id PK }
  comprobantes_venta_lineas { uuid id PK }
  organizaciones { uuid id PK }
  registro_actividad { uuid id PK }
  tipos_evento_actividad { text tipo PK }
```

## Reglas de negocio

- **R1 · Dólar efectivo (D5).** Producto en USD con proveedor en moneda USD → el dólar de ese proveedor (tipo asignado o valor propio). Cualquier otro caso (sin proveedor, proveedor en pesos, sin asignación o asignado a «General») → General de la empresa. Producto en pesos → ningún dólar.
- **R2 · Costo, rentabilidad y venta usan el mismo dólar.** El costo en pesos, el margen y el precio de venta de un producto salen del mismo dólar efectivo; no hay un dólar para costo y otro para venta.
- **R3 · Todo se calcula al leer.** Cambiar un tipo o el valor propio cambia al instante lo que se ve; no se reescriben precios guardados. Lo ya vendido conserva su cotización (D10).
- **R4 · Validación.** Un valor es un número mayor que cero; el nombre de un tipo no está vacío, no repite uno de la organización (sin distinguir mayúsculas) ni usa «General» o «Propio».
- **R5 · Un tipo desactivado** no se ofrece al asignar; los proveedores que lo usan no pueden quedar apuntando a él (D9).

## User Scenarios & Testing *(mandatory)*

### User Story 1 · Tipos de dólar, moneda y dólar de cada proveedor (F-PRE-16, P1, talla M)

El administrador crea tipos de dólar y fija, por proveedor, su moneda de costo y su dólar.

**Acceptance Scenarios**:
1. **Given** la pantalla de cotización, **When** elige «Por proveedor», **Then** ve «Tipos de dólar» (siempre «General» primero, sin edición de su valor aquí), «+ Nuevo tipo de dólar» y la tabla de proveedores con `Proveedor`, `Moneda de costo`, `Usa`, `Cotización`, `Productos`; «General» vuelve a la pantalla actual sin cambios.
2. **Given** «+ Nuevo tipo de dólar», **When** completa `Nombre` y `Cotización` válidos y pulsa «Crear», **Then** el tipo aparece con «0 proveedor(es) lo usan»; «Cancelar» cierra sin crear.
3. **Given** un nombre repetido, vacío, «General» o «Propio», o un valor fuera del rango 1 a 1.000.000, **When** pulsa «Crear», **Then** ve el mensaje claro y no se crea nada (R4).
4. **Given** un tipo con proveedores, **When** pulsa «Desactivar» o «Eliminar», **Then** ve «No se puede desactivar/eliminar «X»: N proveedor(es) lo usan…» y no cambia nada (D9).
5. **Given** un tipo sin proveedores, **When** pulsa «Desactivar», **Then** queda «Desactivado» con «Reactivar»; **When** pulsa «Eliminar» sin historial, **Then** desaparece; con historial, ve «tiene historial: se puede desactivar, no eliminar».
6. **Given** un proveedor, **When** pulsa «Cambiar», **Then** se abre «Moneda y dólar de <proveedor>» con `Moneda de costo` (Dólares/Pesos), los dólares activos con su valor, «Propio» y `Valor propio (pesos por dólar)`.
7. **Given** moneda «Pesos», **When** mira el diálogo, **Then** lee «En pesos no se usa ningún dólar…» y no elige dólar ni ve la vista previa (columna `Usa` «No aplica», `Cotización` «—»).
8. **Given** el diálogo con moneda distinta de la actual, **When** lo mira, **Then** lee «Al cambiar la moneda, los costos ya cargados no se convierten solos: hay que cargar los nuevos.» y, al aplicar, la moneda de los productos existentes **no cambia** (D4).
9. **Given** «Propio» sin valor positivo, **When** pulsa «Aplicar», **Then** ve «Cargá un valor propio mayor que cero.» y no se guarda.
9b. **Given** una asignación de proveedor cuyo dólar efectivo antes o después no existe (por ejemplo, un cambio de moneda), **When** pulsa «Aplicar», **Then** el servidor compara contra el dólar General; y exige confirmar (`p_confirmar`, con la alerta en el diálogo) si cambia la moneda con productos en USD o si el dólar efectivo del proveedor se mueve más de 15 %. El diálogo se rotuló «Todavía no se aplica a los precios» en las fases 1 y 2, mientras el motor no usaba el dólar del proveedor; la fase 4 retira el rótulo.
10. **Given** un proveedor con 38 productos, **When** cambia su dólar, **Then** la tabla muestra el nuevo `Usa`/`Cotización` y la columna `Productos` cuenta los productos del proveedor.
11. **Given** un usuario con solo lectura, **When** abre la vista, **Then** ve tipos y proveedores sin botones de escritura; sin `cotizacion_dolar` no entra.
12. **Given** dos organizaciones, **When** una crea tipos o asigna dólares, **Then** la otra no los ve y no puede asignar un tipo ajeno.
13. **Given** la empresa activa A con la vista y un diálogo de proveedor abiertos, **When** cambia a la empresa B o a «Todas mis empresas», **Then** se recargan tipos, proveedores, historial y vista previa, el diálogo se cierra con aviso y nada se guarda con datos de A; la columna `Cotización` de quien usa General muestra el de la empresa activa.

### User Story 2 · Carga de cotizaciones con vista previa e historial (F-PRE-17, P1, talla M)

El administrador edita el valor de uno o varios tipos, ve el impacto y guarda; todo queda en el historial.

**Acceptance Scenarios**:
1. **Given** los valores de los tipos (no el General), **When** edita uno, **Then** aparece «N cambio(s) sin guardar» y se habilita «Guardar cotizaciones»; «Descartar» restaura los valores.
2. **Given** un valor inválido (vacío, cero, negativo, no numérico), **When** edita, **Then** ve «Hay un valor inválido: usá un número mayor que cero» y no puede guardar.
3. **Given** cambios válidos, **When** pulsa «Guardar cotizaciones», **Then** ve primero una vista previa del impacto (por tipo: proveedores, costos y precios que cambian) y recién al confirmar se guarda todo en una transacción; cancelar no escribe.
4. **Given** una variación mayor al umbral de confirmación del General (`confirmacion_pct`, 15 % por defecto) en algún tipo, **When** confirma, **Then** debe aceptar una alerta de «Variación inusual»; la RPC lo exige en el servidor (`p_confirmar`) y rechaza sin él; un valor fuera de 1–1.000.000 se rechaza (D8).
5. **Given** el guardado, **When** termina, **Then** el historial suma una fila por tipo con `Fecha`, `Tipo de dólar`, `Valor`, `Variación`, `Cargó`, `Precios` (productos alcanzados) y `Mercado Libre` «—»; sin cambios de valor no se registra nada.
6. **Given** el valor propio de un proveedor, **When** lo cambia en «Moneda y dólar de…» y aplica, **Then** queda en el historial como tipo «Propio» con el proveedor.
7. **Given** el historial, **When** filtra por «Todos», un tipo o «Propio», **Then** ve solo esas filas (el General sigue visible en «Todos»); el campo «buscar» filtra por nombre de tipo; la `Variación` de cada fila se mide contra la carga anterior **de la misma serie** (General, cada tipo, cada valor propio); conserva todas las columnas actuales (el historial de cotizaciones no tiene exportación: nunca la tuvo).
8. **Given** el historial actual del General, **When** se despliega la épica, **Then** sus filas siguen igual (tipo «General»).
9. **Given** el diálogo «Moneda y dólar de…», **When** cambia la selección (moneda, dólar o valor propio), **Then** ve «Vista previa · así cambian costos y precios de venta» con `Producto`, `Costo USD`, `Costo hoy`, `Costo nuevo`, `Venta hoy`, `Venta nueva` (muestra de productos, sin escribir); sin `rentabilidad` no ve las columnas de costo.
10. **Given** «Cancelar» en cualquier diálogo, **When** lo pulsa, **Then** no se escribe nada; «Aplicar» guarda y registra el evento en la actividad (sin importes de costo).
11. **Given** el historial, **When** hay muchas filas, **Then** carga por tandas con «Cargar más» (sin paginación numerada).
12. **Given** una escritura concurrente sobre el mismo tipo, **When** dos personas guardan, **Then** la segunda ve un aviso de conflicto y no pisa el valor.

### User Story 3 · Usar el dólar del proveedor en todos los lugares (F-PRE-18, P1, talla L — dos fases)

El dólar efectivo (R1) rige en todas las superficies que hoy convierten USD a pesos.

**Acceptance Scenarios**:
1. **Given** un proveedor en USD con el tipo «Blue» a $ 1.510 y General a $ 1.465, **When** se ve su producto de US$ 10, **Then** costo y precio central se calculan a 1.510 (R2) y los de un producto sin proveedor, a 1.465.
2. **Given** el proveedor asignado a General, **When** el General cambia, **Then** sus productos siguen al General (D5); con alcance por empresa, al General de **cada** empresa.
3. **Given** un proveedor en pesos con un producto en USD, **When** se calcula, **Then** usa el General (D5).
4. **Given** el listado, la ficha, el simulador y el impacto del dólar, **When** el valor cambia, **Then** muestran el cálculo del servidor con el dólar efectivo; la vista previa de «Guardar cotizaciones» coincide con lo que se ve después.
5. **Given** la tienda (con y sin sesión), el presupuesto de la tienda y el panel de presupuestos, **When** se calculan precios, **Then** usan el dólar efectivo del producto.
6. **Given** un comprobante que se confirma, **When** guarda sus líneas, **Then** cada línea guarda `cotizacion` = el dólar efectivo y el costo en pesos con ese dólar; un comprobante ya confirmado **no cambia** al mover cualquier dólar (D10).
7. **Given** los reportes de margen, rentabilidad y analítica, **When** se consultan, **Then** usan el dólar efectivo en costo y venta; una venta ya hecha usa su cotización guardada.
8. **Given** una publicación (precio a publicar), **When** se prepara, **Then** el precio es el de venta calculado con el dólar efectivo; sin envío a Mercado Libre en esta épica (D14).
9. **Given** el inventario de lugares que convierten USD→pesos, **When** corre el test de catálogo, **Then** falla si una función o vista con producto a mano llama a `a_pesos` sin el dólar efectivo y no está en la lista explícita de excepciones (D11).
10. **Given** dos organizaciones, **When** una cambia sus dólares, **Then** la otra no varía; ninguna RPC de `public` ni vista devuelve el dólar de un producto ajeno, y `private.cotizacion_producto` no se expone por la API (D13, ajustes de la fase 3).
11. **Given** `Costo` y `Rentabilidad`, **When** una persona sin sección `rentabilidad` consulta, **Then** sigue sin ver costo ni margen (no se debilita nada).

## Requisitos funcionales

- **FR-001** Tabla `tipos_dolar` y RPC `guardar_tipo_dolar`, `cambiar_estado_tipo_dolar`, `eliminar_tipo_dolar` con las reglas R4, R5 y D9 (US1·1–5).
- **FR-002** Tabla `proveedor_moneda_dolar` y RPC `asignar_dolar_proveedor` (moneda, modo, tipo o valor propio) (US1·6–10).
- **FR-003** RPC `listar_proveedores_dolar`: nombre, moneda, dólar que usa, valor y cantidad de productos, sin CUIT ni contacto (D13).
- **FR-004** RPC `guardar_cotizaciones_tipos(p_cambios)` atómica, con bloqueo optimista por tipo y alerta de confirmación (`confirmacion_pct`) (US2·3–5, 12) y `previsualizar_cotizaciones_tipos` sin escritura.
- **FR-005** Columnas nuevas en el historial y filtro por tipo en `listar_cotizaciones` (US2·5–8, 11).
- **FR-006** RPC `previsualizar_dolar_proveedor` con muestra de productos; costo anulado en el servidor sin `rentabilidad` (US2·9).
- **FR-007** `private.cotizacion_producto` y `a_pesos_producto`; todo lugar de US3 pasa por ellos (R1, R2).
- **FR-008** Las líneas de comprobante guardan la cotización efectiva (US3·6).
- **FR-009** Test de catálogo del inventario de conversiones (US3·9).
- **FR-010** Eventos de actividad (la asignación cubre moneda y dólar): `tipo_dolar.creado`, `.valor_actualizado`, `.desactivado`, `.reactivado`, `.eliminado`, `proveedor.dolar_asignado` (no sensibles, sin importes de costo).
- **FR-011** Selector «General | Por proveedor» y vista «Por proveedor» con carga diferida; ayuda del manual y capturas actualizadas.
- **FR-012** Las dos tablas nuevas entran en la exportación total de la organización y llevan `grant … to service_role`.
- **FR-013** Seguridad: `cotizacion_producto(p_producto, p_empresa)` deduce la organización de la fila del producto (D11), nunca de un argumento ni de la sesión (la tienda pública calcula con cualquier sesión, también la de otra organización; un rechazo por sesión la rompería): `anon` no la ejecuta, el esquema `private` no está expuesto por PostgREST, devuelve solo un número y un producto inexistente da `null`; los dólares de los proveedores como tabla (`dolares_proveedores`) sí se acotan a la organización de la sesión; el historial filtra el General por `tipo_dolar_id is null and proveedor_id is null` en todo lector y `check` de exclusión; confirmación por `confirmacion_pct` exigida en el servidor; `cotizacion` de la línea calculada solo en el servidor; el listado exige `proveedores` y `cotizacion_dolar` y cuenta productos bajo la RLS del llamador; confirmación por `confirmacion_pct` también al asignar un dólar a un proveedor; `previsualizar_dolar_proveedor` anula las columnas de costo en el servidor sin `rentabilidad`; FK con `cascade`/`no action` y `for update` contra la carrera tipo↔asignación.

## Matriz pantalla↔criterios

`pnpm prototipo:inventario` mapea `CotizacionProveedor.dc.html` y `Cotizacion.dc.html`. Los indicadores de empresa (selector, columna, filtro o textos) figuran en la fila «Empresa activa». «Datos de ejemplo» de la maqueta no se implementa.

| Ítem del prototipo | Criterios | Nota |
|---|---|---|
| Botones `General` / `Por proveedor` (selector de vista) | US1·1 | `Cotizacion.dc.html`: lo único nuevo de esa pantalla |
| Tabla de tipos: `Nombre`, `Cotización`, «N proveedor(es) lo usan» | US1·2, US2·1 | «General» fijo, sin edición de valor aquí |
| `+ Nuevo tipo de dólar`, campos `Nombre`/`Cotización`, `Crear`, `Cancelar` | US1·2–3 | |
| `Desactivar`, `Reactivar`, `Eliminar` (no están en el inventario: se generan por código) | US1·4–5 | Mensajes de la maqueta |
| `Descartar`, `Guardar cotizaciones`, «N cambio(s) sin guardar», mensaje de valor inválido | US2·1–4 | Se suma la vista previa de impacto |
| Tabla de proveedores: `Proveedor`, `Moneda de costo`, `Usa`, `Cotización`, `Productos`, `Cambiar` | US1·1, 6, 10 | |
| Diálogo «Moneda y dólar de ·»: `Dólares`/`Pesos`, lista de dólares, «Propio», `Valor propio (pesos por dólar)`, avisos | US1·6–9 | |
| Vista previa del diálogo: `Producto`, `Costo USD`, `Costo hoy`, `Costo nuevo`, `Venta hoy`, `Venta nueva` | US2·9 | Muestra; «Venta» = precio central en pesos antes del ajuste de empresa |
| `Cancelar` / `Aplicar` del diálogo | US2·10 | |
| Historial: `Fecha`, `Tipo de dólar`, `Valor`, `Variación`, `Cargó`, `Precios`, `Mercado Libre`; filtro (`Todos`, tipos, `Propio`; campo «buscar») | US2·5–8 | `Mercado Libre` «—» (D14) |
| Productos · listado: columnas `Precio` y `Margen` (`Productos.dc.html`) | US3·1, US3·4 | Salen de `productos_precio_costo`, calculados por la base con el dólar efectivo; el cliente no recalcula nada |
| Productos · ficha: `Precio en pesos`, `Costo`, `Margen` del bloque «Precio y costo» (`ProductoAlta.dc.html`, `ProductoEditar.dc.html`) | US3·1, US3·4 | La vista previa usa el dólar del proveedor elegido (`dolar_de_proveedor`) o el General; el texto de ayuda lo aclara. Sin campos ni botones nuevos |
| Productos · empresa activa | — | Empresa activa: no aplica a listado y ficha de producto: el precio central es de la organización (no filtra ni cambia con la empresa activa); lo que sí varía por empresa (simulador, impacto, precios por empresa) ya recarga con la empresa activa |
| **Empresa activa** | US1·13, US3·2 | Tipos y asignaciones son de la organización: no se filtran por empresa. Con alcance «una por empresa» la columna `Cotización` de quien usa General muestra el de la empresa activa; en «Todas mis empresas», «Varía por empresa». Al cambiar de empresa se invalidan y recargan tipos, proveedores, historial y vista previa; un diálogo abierto se cierra con aviso y nunca guarda con datos de la anterior. Test que cambia de empresa. |

Disposición (fidelidad a la maqueta): en la vista General, con pantalla ancha, «Vigente» y «Configuración» van en una columna de 400 px y el historial a la derecha. En «Por proveedor», las cotizaciones que no se editan (General incluido) se ven como campos de solo lectura, el pie de «Tipos de dólar» va a la derecha con separador y la columna de «Cambiar» no tiene título visible.

## Success Criteria

- **SC-001** pgTAP: dólar efectivo (R1) en todos los casos de US3·1–3, aislamiento entre organizaciones (por los listados y las RPC de `public`; `private.cotizacion_producto` no se compara con la sesión, D13), permisos por rol y `anon` sin ejecución.
- **SC-002** El test de catálogo (FR-009) pasa y falla ante una llamada nueva sin cubrir.
- **SC-003** Comprobante confirmado no cambia al mover el dólar (US3·6).
- **SC-004** Vitest de la vista, diálogos y cambio de empresa; E2E del flujo crear tipo → asignar → ver precio.

## Supuestos a confirmar (no son decisión del dueño)

Tipos compartidos entre empresas (D2) · un solo proveedor por producto (D3) · la moneda del producto manda sobre la del proveedor (D4) · sin pendiente de 24 h para tipos (D8; la confirmación usa `confirmacion_pct` del General) · «Venta» de la vista previa = precio central.

## Excepción a la carga infinita

El listado «Por proveedor» no carga por tandas (excepción a la regla de listados de CLAUDE.md). Barrera real: los proveedores por organización son un conjunto acotado y la tabla necesita todos para mostrar el valor efectivo de cada uno (su dólar propio, o el General si no tiene); una tanda parcial lo falsearía. Justificación y seguimiento en `plan.md`.

## Fuera de alcance

Precargar la moneda del proveedor en el alta de producto o la importación (seguimiento); cambiar la pantalla actual del General; cambiar la ficha del proveedor; varios proveedores por producto; envío a Mercado Libre; «Precio calculado desde costo y margen» (MSF-1074).
