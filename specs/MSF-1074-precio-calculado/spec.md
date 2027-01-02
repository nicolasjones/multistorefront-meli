# Feature Specification: Precios y dólar · Precio calculado desde costo y margen

**Épica**: MSF-1074 · **Spec**: `precio-calculado` · **Prioridad**: P1 · **Pedido por**: Cliente (propuesta comercial, secciones 4 y 8)
**Historias**: F-PRE-19 (MSF-1075), F-PRE-20 (MSF-1076), F-PRE-21 (MSF-1077)
**Alcance de entrega**: `refine`, `supabase` (sin `kestra`, `superset` ni `workers`: todo se calcula y aplica con RPC transaccionales).
**Fuentes**: ticket MSF-1074 y sus tres historias, `design/pantallas/ProductoEditar.dc.html` (tarjeta «Precio y costo») y `PreciosCalculados.dc.html` (+ inventarios), `design/GUIA-pedidos-cliente.md`. Decisiones y alternativas: `decisiones.md` (D1–D17). Esta spec **traduce**; no agrega alcance. Depende de MSF-1070 (dólar del proveedor), ya en `dokploy`.

## Objetivo

Al terminar, el precio de venta de un producto puede calcularse solo a partir de su costo, moneda, dólar del proveedor, descuento de compra, gastos adicionales y margen; los cambios se revisan antes de publicarse y los precios que se quieran dejar a mano no se mueven.

## Qué ya existe (verificado en el código)

- `dominio.productos(moneda, precio_lista, proveedor_id, codigo_proveedor, sku)`; `dominio.producto_costos(costo)` (RLS `rentabilidad`) y su historial `producto_costos_historial` (solo costo, usado por analítica de margen). El precio es **un importe en la moneda del producto**; los lectores lo convierten al leer con `private.a_pesos_producto` (MSF-1070).
- **Dólar efectivo** (MSF-1070): `private.cotizacion_producto`, `private.dolares_proveedores()`, `public.dolar_de_proveedor(p_proveedor)` (vista previa de la ficha).
- **Actualización masiva F-PRE-10** (MSF-363): `previsualizar_actualizacion_precios` / `aplicar_actualizacion_precios`, `dominio.actualizaciones_precio`, pantalla `/productos/precios-masivos` (porcentaje o CSV; vista previa, clave idempotente, bloqueo optimista, tope 5.000, bandera `precios_masivos`). Solo sube o baja `precio_lista` y `costo`; no conoce descuento, gastos, margen ni modo.
- Ficha `apps/web/src/pages/productos/edit.tsx` y alta `create.tsx` con costo, moneda y precio. Vistas «Listado», «Por categoría» y «Descuentos por cantidad» de Productos.
- **No existe**: descuento de compra, gastos adicionales, margen (de producto ni de categoría), modo calculado/a mano, historial con origen y usuario, importación por Excel, ni la pantalla `PreciosCalculados`. Estado de las historias: las tres **por hacer**.

### Esquema de datos (Constitución, Principio VII)

| Objeto | Esquema | Historia | Justificación | Acceso |
|---|---|---|---|---|
| `dominio.producto_precio_calculo` (**nueva**) | `dominio` | F-PRE-19 | Dato de negocio: parámetros y snapshot del cálculo de cada producto. | RLS por organización; `select` con `rentabilidad`≥`lectura`; escritura solo por RPC; `anon` sin privilegios; `grant … to service_role` |
| `dominio.categoria_margenes` (**nueva**) | `dominio` | F-PRE-19 | Dato de negocio: margen de una categoría. | Ídem |
| `dominio.precio_costo_historial` (**nueva**) | `dominio` | F-PRE-19 (tabla y escritura) y F-PRE-21 (consulta) | Registro inalterable de cambios de costo y precio con origen y usuario. | Ídem; append-only (triggers de inmutabilidad) |
| RPC `public.*`, `private.calcular_precio_producto` y `private.margen_efectivo` | `public` / `private` | todas | Superficie de ejecución y cálculo; no guardan datos. | `revoke … from public, anon`; `grant execute … to authenticated` solo las RPC |

Migraciones **aditivas**, cada una con su reversión en el encabezado (ver `plan.md`). Ninguna tabla va a `public`.

## Modelo de datos (DER)

| Tabla | Estado | Cambio |
|---|---|---|
| `dominio.producto_precio_calculo` | nueva | Modo, descuento de compra, gastos, margen propio y snapshot del último cálculo de cada producto |
| `dominio.categoria_margenes` | nueva | Margen de rentabilidad de una categoría |
| `dominio.precio_costo_historial` | nueva | Cambios de costo y precio: producto, proveedor, antes/después, origen y usuario |
| `dominio.productos` | existente | `precio_lista`, `moneda`, `proveedor_id`, `sku`, `codigo_proveedor`: el precio calculado se escribe en `precio_lista` |
| `dominio.producto_costos` | existente | Costo original del producto (solo `rentabilidad`) |
| `dominio.producto_costos_historial` | existente | Historia de costos para analítica de margen; sin cambios |
| `dominio.categorias` | existente | Árbol de hasta tres niveles; origen del margen heredado |
| `dominio.proveedores` | existente | Alcance de simulación e historial |
| `dominio.tipos_dolar` | existente | Dólar de los proveedores (MSF-1070) |
| `dominio.proveedor_moneda_dolar` | existente | Moneda y dólar del proveedor (MSF-1070) |
| `dominio.actualizaciones_precio` | existente | Lote aplicado (F-PRE-10); el historial lo referencia |
| `public.registro_actividad` | existente | Eventos de la épica |
| `public.tipos_evento_actividad` | existente | Filas nuevas: eventos de la épica (no sensibles) |

```mermaid
erDiagram
  organizaciones ||--o{ producto_precio_calculo : tiene
  organizaciones ||--o{ categoria_margenes : tiene
  organizaciones ||--o{ precio_costo_historial : tiene
  productos ||--o| producto_precio_calculo : "se calcula con"
  productos ||--o| producto_costos : "costo de"
  productos ||--o{ producto_costos_historial : "historia de"
  productos ||--o{ precio_costo_historial : "cambios de"
  categorias ||--o| categoria_margenes : "margen de"
  categorias ||--o{ productos : agrupa
  proveedores ||--o{ productos : abastece
  proveedores ||--o{ precio_costo_historial : "proveedor al cambiar"
  proveedores ||--o| proveedor_moneda_dolar : configura
  tipos_dolar ||--o{ proveedor_moneda_dolar : "es usado por"
  actualizaciones_precio ||--o{ precio_costo_historial : "lote de"
  organizaciones ||--o{ registro_actividad : audita
  tipos_evento_actividad ||--o{ registro_actividad : "tipo del evento"

  producto_precio_calculo {
    uuid producto_id PK "nueva"
    uuid organizacion_id FK "nueva"
    text modo "nueva: calculado o mano"
    numeric descuento_compra_pct "nueva: 0 a menos de 100"
    numeric gastos_adicionales "nueva: pesos, 0 o más"
    numeric margen_pct "nueva: propio; nulo = el de la categoría"
    numeric costo_usado "nueva: snapshot del último cálculo"
    numeric dolar_usado "nueva: snapshot; nulo en pesos"
    numeric margen_usado "nueva: snapshot"
    numeric precio_calculado "nueva: snapshot del precio guardado"
    timestamptz calculado_en "nueva"
    timestamptz updated_at "nueva"
  }
  categoria_margenes {
    uuid categoria_id PK "nueva"
    uuid organizacion_id FK "nueva"
    numeric margen_pct "nueva: 0 a 1000"
    timestamptz updated_at "nueva"
  }
  precio_costo_historial {
    uuid id PK "nueva"
    uuid organizacion_id FK "nueva"
    uuid producto_id FK "nueva"
    uuid proveedor_id "nueva: proveedor al momento del cambio (sin FK: el dato se conserva)"
    text campo "nueva: costo o precio"
    numeric valor_anterior "nueva"
    numeric valor_nuevo "nueva"
    text origen "nueva: ficha, simulacion, recalculo o excel"
    uuid lote_id "nueva: lote de actualizaciones_precio si aplica (sin FK)"
    uuid usuario_id "nueva"
    timestamptz creado_en "nueva"
  }
  productos {
    uuid id PK
    uuid proveedor_id FK
    uuid categoria_id FK
    numeric precio_lista
    text moneda
    text sku
    text codigo_proveedor
  }
  producto_costos { uuid producto_id PK }
  producto_costos_historial { uuid id PK }
  categorias { uuid id PK }
  proveedores { uuid id PK }
  tipos_dolar { uuid id PK }
  proveedor_moneda_dolar { uuid proveedor_id PK }
  actualizaciones_precio { uuid id PK }
  organizaciones { uuid id PK }
  registro_actividad { uuid id PK }
  tipos_evento_actividad { text tipo PK }
```

## Reglas de negocio

- **R1 · Fórmula única (D1, D8).** `precio = (costo × dólar × (1 − descuento/100) + gastos) × (1 + margen/100)`, con `dólar` = el efectivo del producto (MSF-1070) si el costo está en USD y 1 si está en pesos; los gastos son pesos. El resultado se guarda en la moneda del producto (en USD, dividido por el mismo dólar) redondeado a 2 decimales. El cálculo vive solo en `private.calcular_precio_producto`; ni el navegador ni otra función repiten la fórmula.
- **R2 · Margen efectivo (D5).** El del producto; si no tiene, el de la categoría más cercana con margen, subiendo por sus antecesores hasta la raíz (hasta tres niveles, reutilizando `private.categoria_rama`). Sin ninguno el producto **no se puede calcular**: la ficha lo avisa y no ofrece guardar en modo calculado.
- **R3 · A mano manda (D6, D7).** Un producto a mano (o sin fila de cálculo, como todos al desplegar) nunca es tocado por el motor: ni al guardar costos, ni por simulaciones, recálculos o importaciones; su costo sí puede cambiar, su `precio_lista` no.
- **R4 · Nada se publica sin revisar (D9).** Cambiar un dólar, un margen de categoría o un costo no reescribe precios: el producto calculado queda «desactualizado» y se aplica desde la vista previa, con confirmación. Guardar la ficha recalcula ese producto.
- **R5 · Validación.** Costo ≥ 0 y ≤ 99.999.999.999.999,99; descuento de 0 a menos de 100; gastos ≥ 0; margen de 0 a 1000; el precio resultante debe ser mayor que 0 y caber en `numeric(14,2)` (`NaN` e infinitos se rechazan de forma explícita en checks y RPC, no solo con `>= 0`; si no, es «no se puede calcular» y esa fila no se guarda ni se aplica, sin abortar un lote).
- **R6 · Cada precio explica su origen (D3, D11).** Todo cambio de costo o de precio hecho por el cálculo de esta épica (ficha con cálculo; F-PRE-20 y F-PRE-21 suman recálculo, simulación y Excel) deja una fila en `precio_costo_historial` con origen y usuario, y el snapshot del cálculo.
- **R7 · Invariante y permisos (D2, D14).** En un producto calculado, `precio_lista` solo lo escribe el cálculo; `actualizar_producto` (un solo producto) rechaza con `22023` y los escritores en lote (F-PRE-10, importación masiva de productos) saltean la fila con motivo (en ambos casos neutro, «precio no editable desde acá», para quien no tiene `rentabilidad`: no se revela el modo), y cambiar la `moneda` de un producto calculado fuera de `guardar_precio_calculo` se rechaza (`22023`); cambiar proveedor o categoría solo lo marca «desactualizado». **F-PRE-10 en modo precio** (porcentaje o planilla de precio) sigue como hoy (`productos`=`edicion`; sin `rentabilidad` no sale ningún dato de costo, margen ni modo). **Simulación, recálculo, importación, historial y «desactualizados»** exigen `rentabilidad`≥`lectura` (sin ella `42501`); aplicarlos exige `rentabilidad`=`edicion` y `productos`=`edicion` en todas las tiendas.

## User Scenarios & Testing *(mandatory)*

### User Story 1 · Costo, margen y precio calculado en la ficha del producto (F-PRE-19, P1, talla M)

El administrador carga cuánto cuesta el producto y cuánto quiere ganar, y el precio de venta se completa solo.

**Acceptance Scenarios**:
1. **Given** la ficha (y el alta) de un producto, **When** la abre con `rentabilidad`=`edicion` (con `lectura` la ficha queda como hoy: sin la tarjeta; ver decisiones), **Then** la tarjeta «Precio y costo» muestra `Costo original`, `Moneda` (Dólares/Pesos), `Descuento de compra` %, `Gastos adicionales` $, `Margen de rentabilidad` %, el bloque «Precio de venta (sin IVA)» con su detalle, la casilla «Prefiero poner el precio yo» y el enlace «Cotización →»; **no** se crea pantalla aparte (RF-PRE-19-5).
2. **Given** costo US$ 13,31, dólar $ 1.510, margen 45 %, sin descuento ni gastos, **When** abre la ficha, **Then** el precio es $ 29.143 (`CA-PRE-19-1`: el precio se guarda en USD con 2 decimales, 19,30, y 19,30 × 1.510 = 29.143) y el detalle muestra costo, dólar, descuento, gastos y margen usados.
3. **Given** el campo margen vacío, **When** el producto tiene categoría con margen, **Then** el detalle dice «Margen de la categoría X: N %» (o «heredado de X» si viene de un antecesor); **When** escribe un margen, **Then** reemplaza al de la categoría; **When** no hay ninguno, **Then** ve «Cargá un margen en el producto o en su categoría» y no se calcula (R2).
4. **Given** cambios en cualquier campo, **When** escribe, **Then** el precio de la tarjeta se actualiza con el cálculo del **servidor** (vista previa sin escribir) y no se guarda nada hasta «Guardar cambios».
5. **Given** un cálculo válido, **When** pulsa «Guardar cambios», **Then** se guardan costo, parámetros, `precio_lista` y snapshot (costo, dólar y margen usados), y el historial suma las filas de costo y precio con origen «Ficha» y el usuario.
6. **Given** un producto con «Prefiero poner el precio yo» marcada, **When** cambia el dólar, el costo, el descuento o el margen de la categoría, **Then** su `precio_lista` no cambia (`CA-PRE-19-2`: se prueba con un producto a mano en pesos y otro en USD, D7); marcar la casilla muestra el campo de precio `$`.
7. **Given** un producto a mano, **When** desmarca la casilla, **Then** la ficha muestra el precio calculado y recién al guardar pasa a calculado; marcar de nuevo conserva el último precio como importe a mano.
8. **Given** un proveedor en pesos o un producto en pesos, **When** carga el costo, **Then** no interviene ningún dólar (`CA-PRE-19-3`) y el detalle no lo menciona.
9. **Given** un valor inválido (R5), **When** pulsa «Guardar cambios», **Then** ve el mensaje claro junto al campo y no se guarda.
10. **Given** «Margen por categoría» en `PreciosCalculados`, **When** edita el % de una categoría y guarda, **Then** el margen queda guardado, ningún precio cambia y los productos calculados de esa categoría sin margen propio pasan a «desactualizados» (R4); vaciar el % lo quita.
11. **Given** los productos existentes, **When** se despliega la épica, **Then** todos están a mano y ningún precio cambia (D6).
12. **Given** una persona sin `rentabilidad`, **When** abre la ficha, **Then** ve el precio y no la tarjeta de costo, ni margen ni historial, y el servidor rechaza cualquier escritura de esos datos (`42501`).
13. **Given** dos organizaciones, **When** una carga márgenes o costos, **Then** la otra no los ve ni los afecta.
14. **Given** la empresa activa A con la ficha abierta, **When** cambia a la empresa B o a «Todas mis empresas», **Then** la ficha no cambia (costo, margen y precio de lista son de la organización, D17) y no se guarda con datos de A bajo B.

### User Story 2 · Recálculo y simulación con vista previa (F-PRE-20, P1, talla M)

El administrador ve cómo quedan los precios antes de aplicarlos, incluso probando un aumento de costos.

**Acceptance Scenarios**:
1. **Given** `PreciosCalculados` (cuarta vista del listado de Productos, **adicional** a «Actualizar precios», que no se reemplaza: las vistas nuevas son adicionales según la guía, D15), **When** la abre, **Then** ve «Nada cambia sin revisar y aceptar», «Margen por categoría», «Simular un aumento o una baja de costos» y «Historial de costos y precios».
2. **Given** `A quién` (todos los productos, un proveedor o una categoría) y `Cambio del costo` en % (negativo baja), **When** los completa, **Then** ve «Revisar antes de aplicar» con `Producto`, `Proveedor`, `Costo hoy`, `Costo nuevo`, `Precio hoy`, `Precio nuevo` y `Modo` de cada producto afectado y el total («Aplicar N precios»); la vista previa no escribe nada (RF-PRE-20-1, 2).
3. **Given** una simulación de 5 % sin aplicar, **When** sale de la pantalla o la descarta, **Then** costos y precios quedan igual (`CA-PRE-20-1`).
4. **Given** un producto a mano dentro del alcance, **When** se aplica, **Then** su costo cambia, su precio no, y la fila lo muestra con `Modo` «A mano» y precio nuevo igual al de hoy (`CA-PRE-20-2`, R3).
5. **Given** un cambio de 0 %, **When** revisa, **Then** la vista previa lista solo los productos calculados «desactualizados» (R4): es el recálculo.
6. **Given** la vista previa, **When** pulsa «Aplicar N precios», **Then** ve un diálogo de confirmación con la cantidad; recién al confirmar se aplica en una transacción por llamada (todo o nada dentro de cada llamada, RF-PRE-20-4: hasta 200 productos; con más, la pantalla aplica en tandas secuenciales y cada tanda es todo o nada, ver US2·8 y decisiones); «Cancelar» no escribe.
7. **Given** que un producto cambió después de la vista previa, **When** confirma, **Then** se rechaza esa llamada (con hasta 200 productos, todo) con aviso de conflicto y se pide revisar de nuevo (si ya se aplicaron tandas anteriores, el aviso dice cuántos); repetir la misma confirmación no duplica el cambio (clave idempotente). El bloqueo por `updated_at` de F-PRE-10 se conserva y, para los calculados, se suma la huella de los insumos (costo, dólar, margen): si algo cambió desde la vista previa, `PT412` (el código de conflicto de F-PRE-10; ver decisiones) sin aplicar nada.
8. **Given** hasta 1.500 productos en el alcance, **When** confirma, **Then** la pantalla los aplica en tandas secuenciales de hasta 200 (una llamada por tanda, cada una todo o nada e idempotente con su clave derivada), con el avance visible («tanda 2 de 8»); si una tanda falla por la red se reintenta esa con su misma clave y, ante un conflicto, se frenan las siguientes y se informa cuántos productos se aplicaron; **Given** más de 1.500, **Then** ve el aviso del tope y no puede aplicar hasta acotar el alcance. Una llamada a la base admite hasta 200 productos (restricción técnica: `statement_timeout` de 8 s del rol `authenticated`). Aprobado por el dueño el 2027-01-02, respuesta directa en la sesión de coordinación: tope de revisión 1.500 y tandas de 200 («Sí, 1.500 por vez» y «Sí, tandas de 200»), con aplicación parcial entre tandas si una falla («Sí, tandas de 500» al aprobar la aplicación parcial; el tamaño se bajó luego a 200).
9. **Given** el resultado de aplicar, **When** termina, **Then** el historial suma, por producto con cambio real, una fila de costo y otra de precio con origen «Simulación» o «Recálculo» (0 %) y el lote.
10. **Given** el cálculo de un producto que da un precio no positivo o sin margen disponible, **When** revisa, **Then** la fila aparece con «No se puede calcular: <motivo>» y no se aplica; no bloquea al resto.
11. **Given** la bandera `precios_masivos` apagada o permisos insuficientes (`productos` en todas las tiendas, o sin `rentabilidad` para simular, recalcular o importar), **When** abre o aplica, **Then** ve el mismo bloqueo de «Actualizar precios» y el servidor responde `42501`/`55000`; quien tiene `productos`=`edicion` sin `rentabilidad` sigue usando «Actualizar precios» en modo precio sin ver costos.
12. **Given** la empresa activa A con la pantalla y la vista previa abiertas, **When** cambia de empresa, **Then** se recargan los márgenes, la simulación se descarta con aviso y pide simular de nuevo (no se recarga sola con datos de B), el diálogo de confirmación se cierra con aviso y nada se aplica con datos de A; es una pantalla de organización: el listado no se filtra por empresa.

### User Story 3 · Importar la lista del proveedor e historial de costos y precios (F-PRE-21, P1, talla M)

El administrador sube el Excel del proveedor y consulta qué cambió.

**Acceptance Scenarios**:
1. **Given** «Importar lista del proveedor», **When** pulsa «Descargar modelo», **Then** baja un archivo con las columnas código del proveedor o SKU, costo y moneda (RF-PRE-21-1); «Elegir Excel» acepta `.xlsx` (y el CSV de F-PRE-10).
2. **Given** un archivo, **When** lo elige, **Then** ve antes de cargar la tabla `Fila`, `Código`, `Costo leído`, `Resultado` con las filas correctas y las que fallan, cada una con su motivo (producto no encontrado, costo inválido, moneda distinta de la del producto, código repetido en varios productos o en el archivo, fila vacía), y puede **descargar las que fallan** para corregirlas (RF-PRE-21-2).
3. **Given** un Excel con una fila que no coincide con ningún producto, **When** lo sube, **Then** esa fila se informa y las demás se pueden cargar (`CA-PRE-21-1`).
4. **Given** las filas correctas, **When** pulsa para continuar, **Then** pasan por «Revisar antes de aplicar» de F-PRE-20 con el costo nuevo de cada una y su precio nuevo según el modo; nada cambia hasta confirmar (RF-PRE-21-3).
5. **Given** la lista del proveedor con costos de productos a mano, **When** se aplica, **Then** el costo cambia y el precio no (R3).
6. **Given** costos importados, **When** consulta el historial, **Then** figuran con origen «Excel» y el usuario (`CA-PRE-21-2`).
7. **Given** «Historial de costos y precios» (`Quién` solo muestra miembros de la misma organización; un usuario retirado figura como «Usuario eliminado»), **When** lo abre, **Then** ve `Fecha`, `Producto`, `Proveedor`, `Qué cambió` (valor anterior → nuevo), `Origen` y `Quién`, del más reciente al más antiguo, carga por tandas con «Cargar más» (sin paginación numerada) y se filtra por `Proveedor` y por búsqueda de producto; el cambio de filtro reinicia la lista.
8. **Given** un archivo que supera 1.500 filas, 2 MB, un formato no admitido o celdas con fórmulas, **When** lo elige, **Then** se rechaza con motivo (sin evaluar fórmulas: solo se leen valores); nada se guarda en el servidor salvo al aplicar.
9. **Given** un código o SKU de otra organización, **When** se sube, **Then** la fila falla con el mismo motivo que «no encontrado» (no se revela su existencia).
10. **Given** una persona sin `rentabilidad`, **When** intenta importar o abrir el historial, **Then** no ve la sección y el servidor responde `42501`.
11. **Given** la empresa activa A con importación e historial abiertos, **When** cambia de empresa, **Then** se recarga el historial, la importación en curso se descarta con aviso (no se aplica nada con datos de A) y el historial no se filtra por empresa.

## Requisitos funcionales

- **FR-001** Tablas `producto_precio_calculo` y `categoria_margenes`, RPC `guardar_precio_calculo` (parámetros, margen y modo de un producto), `guardar_margen_categoria` y lectura de ambas bajo `rentabilidad` (US1·1–13).
- **FR-002** `private.calcular_precio_producto` (R1) y `private.margen_efectivo` (R2); RPC `previsualizar_precio_producto` (`security definer`, exige `rentabilidad`≥`lectura` y `productos`≥`lectura`, verifica la organización del producto, acota `p_parametros`; en el alta recibe costo, moneda, proveedor y categoría sin id) para la ficha, sin escribir (US1·2–4).
- **FR-003** Guardar la ficha escribe `precio_lista`, costo, parámetros y snapshot en una transacción, y el historial (US1·5, R6); `crear_producto` y `actualizar_producto` aceptan los parámetros sin romper sus firmas.
- **FR-004** `precio_costo_historial` append-only y RPC `listar_historial_precios` (filtro por proveedor y producto, tandas) (US3·6–7).
- **FR-005** Extensión de `previsualizar/aplicar_actualizacion_precios` (D10): alcance por proveedor, respeto del modo (R3), `Precio nuevo` por producto, filas «no se puede calcular», historial con origen y lote (US2·2–10).
- **FR-006** RPC `previsualizar_importacion_costos` y su aplicación por el mismo `aplicar_actualizacion_precios`; tope de 1.500 filas; motivos de falla; sin estado en el servidor (US3·2–5, 8–9).
- **FR-007** Detección de «desactualizado» por comparación con el cálculo vigente, sin escribir (R4, US2·5).
- **FR-008** Eventos de actividad (no sensibles; un test verifica que su payload y el de `precios.actualizacion_masiva` no llevan costos ni márgenes): `precio.calculo_guardado`, `categoria.margen_guardado` y `precios.actualizacion_masiva` (existente), declarados en el seed de `registro_inalterable.test.sql`.
- **FR-009** Las tres tablas nuevas entran en la exportación total de la organización y llevan `grant … to service_role`.
- **FR-010** `PreciosCalculados` con «Margen por categoría», «Simular», «Importar lista del proveedor» y «Historial»; tarjeta «Precio y costo» en ficha y alta; ayuda del manual, capturas y documentación.
- **FR-011** Seguridad: todo dato de costo, descuento, gastos, margen, snapshot e historial exige `rentabilidad` (D14); las RPC de lectura que devuelven costo lo anulan en el servidor sin esa sección; `anon` sin ejecución; ninguna RPC devuelve datos de otra organización.
- **FR-012** Importar y aplicar usan clave idempotente única por (organización, clave): repetirla con otro contenido da conflicto y nunca devuelve el resultado de otro; el servidor valida que `p_filas` sea un arreglo de objetos, ≤ 1.500 filas, ≤ 2 MB (`octet_length`) y largo máximo por texto (`54000`/`22023`); la búsqueda por código o SKU se acota a la organización con el mismo motivo para «no existe» y «ajeno» (D12); **toda** función nueva de `private` lleva `revoke … from public, anon, authenticated` (test de catálogo), con la única excepción declarada de `private.producto_es_calculado(uuid)` (la llama el trigger invariante como invocador; solo responde por la organización de la sesión); «Actualizar precios» (`/productos/precios-masivos`) sigue existiendo con sus exigencias de permiso; solo saltea con motivo los productos calculados cuando cambia su precio.

## Matriz pantalla↔criterios

`pnpm prototipo:inventario` mapea `ProductoEditar.dc.html` (tarjeta «Precio y costo») y `PreciosCalculados.dc.html`. El inventario no recoge lo que la maqueta genera por código (guía): se suman a mano las vistas Márgenes, Simular aumento, Importar lista e Historial. «Datos de ejemplo» no se implementa.

| Ítem del prototipo | Criterios | Nota |
|---|---|---|
| `ProductoEditar`: campos `Costo original`, `Descuento de compra`, `Gastos adicionales`, `Margen de rentabilidad` | US1·1–5, 9 | |
| `ProductoEditar`: botones `Dólares` / `Pesos` | US1·1, 8 | |
| `ProductoEditar`: «Precio de venta (sin IVA)» y detalle | US1·2–4 | El cálculo es del servidor |
| `ProductoEditar`: `Prefiero poner el precio yo` y su campo `$` | US1·6–7 | |
| `ProductoEditar`: enlace `Cotización →` | US1·1 | Sin cambios |
| `ProductoEditar`: `Guardar cambios` / `Cancelar` / `Descartar y salir` | US1·5 | Sin cambios de comportamiento |
| `ProductoEditar`: escalas, variantes, publicaciones, descuento máximo, IVA | — | Fuera de alcance: otras épicas (regla de fuentes 4) |
| `ProductoEditar`: resto de la ficha (`Nombre`, `SKU`, `Descripción`, `Categoría`, `Compatible con`, `Proveedor`, `Código del proveedor`, `EAN`, `Video`, `Stock mínimo`, `Lugar en destacados`, imágenes, buscadores, `Productos`, `Seguir editando`, diálogos «Desvincular publicación» y «Descartar cambios») | — | Existente, sin cambios |
| `PreciosCalculados`: botones `Listado`, `Por categoría`, `Precios calculados`, `Descuentos por cantidad` | US2·1 | Cuarta vista; adicional a «Actualizar precios» (D15) |
| `PreciosCalculados`: «Margen por categoría» (campos `%`) | US1·10 | Por código (no está en el inventario) |
| `PreciosCalculados`: `A quién` (píldoras «Todos los productos», «Un proveedor», «Una categoría» y, para las dos últimas, un selector con la lista) y `Cambio del costo` | US2·2–5 | Por código. Desvío declarado de la maqueta (aprobado por el dueño el 2027-01-02, respuesta directa en la sesión de coordinación): el botón explícito «Simular» reemplaza al cálculo en vivo porque el cálculo tarda entre 0,3 y 5 s con un catálogo real; las píldoras eligen el tipo de alcance y un selector elige cuál (la maqueta solo tiene dos proveedores) |
| `PreciosCalculados`: tabla `Producto`, `Proveedor`, `Costo hoy`, `Costo nuevo`, `Precio hoy`, `Precio nuevo`, `Modo` y `Aplicar · precios` | US2·2–10, US3·4 | Se suma el diálogo de confirmación que exige RF-PRE-20-4 |
| `PreciosCalculados`: `Elegir Excel`, `Descargar modelo`, tabla `Fila`, `Código`, `Costo leído`, `Resultado` | US3·1–3, 8–9 | Se suma «Descargar las que fallan» (texto de la maqueta) |
| `PreciosCalculados`: «Historial»: filtro `Proveedor`, `(buscar: Buscar producto)`, tabla `Fecha`, `Producto`, `Proveedor`, `Qué cambió`, `Origen`, `Quién` | US3·6–7 | |
| **Empresa activa** | US1·14, US2·12, US3·11 | Es de la organización: ninguna pantalla filtra por empresa ni muestra su selector; al cambiarla se recargan márgenes e historial, la simulación se descarta con aviso (hay que simular de nuevo), se cierra el diálogo con aviso y se descarta una importación en curso. Test que cambia de empresa en cada pantalla |

## Success Criteria

- **SC-001** pgTAP: `CA-PRE-19-1/2/3` (cálculo, a mano, pesos), margen efectivo (R2), validaciones (R5), aislamiento entre organizaciones, permisos por rol (con y sin `rentabilidad`), `anon` sin ejecución y sin fuga de costo.
- **SC-002** pgTAP: `CA-PRE-20-1/2` y conflicto, idempotencia, tope, a mano intacto; `CA-PRE-21-1/2` e historial append-only.
- **SC-003** El cálculo se define en un solo lugar: un guardián de Vitest falla si el navegador repite la fórmula y un test de catálogo si otra función de `public`/`private` la reimplementa.
- **SC-004** Vitest de las tres pantallas, el cambio de empresa activa y los diálogos; E2E del flujo ficha → cálculo → simular → importar → historial.

## Supuestos a confirmar (no son decisión del dueño)

Margen sobre el costo (D1; ticket) · el precio calculado se guarda y los cambios de dólar o margen se aplican con revisión (D2, D9) · a mano en USD sigue la regla de MSF-1070 (D7) · moneda del Excel igual a la del producto (D13) · gastos adicionales en pesos (D8) · solo Administrador ve costos y márgenes (D14; guía) · `ProductoAlta` lleva la misma tarjeta (guía). **Preguntas para el dueño, con su recomendación (no bloquean: rige la recomendación hasta que responda; si cambia, se ajusta R1 o D7 antes de implementar la historia afectada):** (1) ¿Confirma el margen sobre el costo? → sí, es lo que dice el ticket. (2) ¿Un producto a mano en dólares debe quedar fijo en pesos? → no, no cambia lo que hoy se ve; si lo quiere, se pasa el producto a pesos.

## Excepción a la carga infinita

La vista previa de «Revisar antes de aplicar» no carga por tandas: es el conjunto exacto que se confirma (tope de 1.500 productos por vez en la simulación, que se aplican en tandas de 200; se dibuja por tandas en pantalla con «Cargar más») y la confirmación debe cubrir todo lo que se ve; una tanda parcial permitiría aplicar lo no revisado. El historial sí carga por tandas.

## Fuera de alcance

Clasificación de clientes de la propuesta (no está en ninguna historia, D16) · integración con Mercado Libre · varios proveedores por producto · cambiar la moneda de productos existentes · reemplazar o retirar «Actualizar precios» (F-PRE-10; el solape del cambio de costo por porcentaje queda como seguimiento) · márgenes por empresa · precargar la moneda del proveedor en el alta · escalas, descuentos por cantidad, descuento máximo e IVA de la ficha.
