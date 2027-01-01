# Feature Specification: Precios y dólar · Protección de margen

**Épica**: MSF-1087 · **Spec**: `proteccion-margen` · **Prioridad**: P1 (F-PRE-30) y P3 (F-PRE-31/32) · **Pedido por**: Cliente (propuesta comercial, sección 5, y decisiones del 29-dic)
**Historias** (un PR por historia, en este orden): F-PRE-30 (MSF-1088, **entregada**) · F-PRE-31 (MSF-1089, margen mínimo, **entregada**) · F-PRE-32 (MSF-1090, reportes; va última, D23)
**Alcance de entrega**: `refine`, `supabase` y, en F-PRE-32, `superset` (columna y filtro en el tablero de Rentabilidad de productos, YAML versionado). Sin `kestra` ni `workers`: la alerta de Inicio la recalcula el proceso que ya existe.
**Fuentes**: ticket MSF-1087, `design/pantallas/ProductoEditar.dc.html` (+ inventario), `design/GUIA-pedidos-cliente.md`. Decisiones y alternativas en `decisiones.md` (D1–D32; D12 reemplazada: el dueño delegó F-PRE-31/32 el 2026-12-31). Esta spec **traduce**; no agrega alcance. Bloquea a «Descuento por total de la compra» (MSF-1078) y «Descuentos por cantidad» (MSF-1132).

## Objetivo

Al terminar, cada producto puede tener un **descuento máximo** que frena los descuentos por total de la compra y por cantidad (vacío = sin máximo; 0 % = no admite descuento; así se excluyen las ofertas). Además, cada empresa tiene un **margen mínimo** (porcentaje mínimo de ganancia sobre el costo) que se puede pisar por producto: si un precio queda por debajo, el panel avisa y pide confirmar sin bloquear, y los reportes muestran qué productos están fuera de margen.

## Qué ya existe (verificado en el código)

- F-PRE-30 ya está entregada (PR #1351): `dominio.productos.descuento_maximo`, `crear_producto`/`actualizar_producto` vigentes en `20270617000100` y `private.descuento_con_tope`. `dominio.precios_empresa` no tiene ningún campo de margen mínimo (`grep` de `margen_minimo`: sin resultados). Los triggers `conservar_updated_at_producto` y `registrar_actividad_producto_editado` comparan una lista explícita de columnas (vigentes en `20270617000100`).
- Descuentos hoy: `clientes.descuento` (F-VTA-32), listas de precios (`ajuste_pct`) y escalas fijas x5/x10/x50 (`dominio.producto_precios_escala`). **Ninguno es un descuento por total ni por cantidad en porcentaje**: esos son MSF-1078 y MSF-1132, aún sin especificar en `specs/`.
- El prototipo `ProductoEditar` ya dibuja la tarjeta «Descuento por monto» con el campo «Descuento máximo» y, en las escalas, la marca «Frenado por el máximo (N %)» (esta última es de MSF-1132).
- Estado de las historias: F-PRE-30 **entregada** (PR #1351). F-PRE-31 **entregada** (PR #1381). F-PRE-32 **en revisión** (PR #1397). Decisiones D13–D32.
- Margen hoy (verificado): la ficha lo calcula en `lib/precios.ts` (`resumirPrecios`, **sobre el precio**, sin IVA); el listado lo trae de `public.productos_precio_costo` (`security_invoker`; solo con `rentabilidad`); la pantalla Rentabilidad usa las vistas `analitica.margen_producto_canal` y `rentabilidad_resumen_empresa` (margen sobre precio neto por producto y tienda). El precio por empresa sale de `private.precio_neto_empresa` (regla de `dominio.precios_empresa` y precio propio de `dominio.precios_propios_empresa`); el costo, de `dominio.producto_costos`.
- La configuración de precios de cada empresa es la pestaña «Precios y moneda» (`pages/empresas/precios.tsx`, RPC `guardar_regla_precio_empresa`, `empresas` = edición, solo Administrador en la matriz de roles). No hay una sección ni un permiso de «precios»: los precios cuelgan de `productos`.
- Actividad: `private.insertar_actividad`; un tipo nuevo se declara en `lib/actividad.ts` (el test `actividad.tipos.test.ts` falla si falta la etiqueta), `docs/actividad.md`, el `insert` en `public.tipos_evento_actividad` (migración) y las aserciones de `registro_inalterable.test.sql` (cuatro sitios).
- Alertas de Inicio: `dominio.alertas_inicio` (vista `alertas_inicio_visibles`), lista cerrada en `lib/inicio.ts`; ya existe `margen_negativo`.

## Modelo de datos (DER)

| Tabla | Estado | Cambio |
|---|---|---|
| `dominio.productos` | alterada | `descuento_maximo` (F-PRE-30, ya entregada) y `margen_minimo` (F-PRE-31: 0 o más, nulable) |
| `dominio.precios_empresa` | alterada | Columna `margen_minimo` (0 o más, nulable): valor general de cada empresa |
| `dominio.empresas` | existente | Empresa dueña de la regla de precios |
| `dominio.producto_costos` | existente | Costo del producto (base de la ganancia sobre el costo) |
| `dominio.precios_propios_empresa` | existente | Precio propio por empresa; entra al precio neto evaluado |
| `dominio.alertas_inicio` | alterada | F-PRE-32: se amplían sus `check` (tipo `margen_bajo_minimo`, sección `rentabilidad` y el enlace al listado filtrado, y `alertas_inicio_tipo_coherente`); sin columnas nuevas |
| `dominio.proveedor_moneda_dolar`, `dominio.tipos_dolar`, `dominio.cotizaciones`, `dominio.cotizacion_inicial` | existente | Dólar efectivo con el que `private.a_pesos_producto` convierte el costo (D13); solo lectura |
| `public.tipos_evento_actividad` | existente | Dos tipos nuevos de evento (filas, no columnas) |
| `public.registro_actividad` | alterada | Solo su política de lectura y las funciones que la leen (D31): sin columnas nuevas |
| `dominio.producto_precios_escala` | existente | Escalas fijas x5/x10/x50; no se frenan (D2) |
| `public.organizaciones` | existente | Organización dueña de todo lo anterior |

```mermaid
erDiagram
  organizaciones ||--o{ productos : "es dueña de"
  organizaciones ||--o{ empresas : "es dueña de"
  empresas ||--o| precios_empresa : "regla de precios"
  empresas ||--o{ precios_propios_empresa : "precio propio"
  productos ||--o{ precios_propios_empresa : "tiene"
  productos ||--o| producto_costos : "costo"
  productos ||--o{ producto_precios_escala : "escalas"
  empresas ||--o{ alertas_inicio : "alertas"
  productos ||--o| proveedor_moneda_dolar : "dólar del proveedor"
  proveedor_moneda_dolar }o--|| tipos_dolar : "tipo de dólar"
  tipos_dolar ||--o{ cotizaciones : "cotizaciones"
  organizaciones ||--o| cotizacion_inicial : "cotización inicial"
  alertas_inicio {
    text tipo "alterada: check admite margen_bajo_minimo"
    text seccion "alterada: check admite rentabilidad para esta alerta"
    text enlace "alterada: check admite el enlace al listado filtrado"
  }
  registro_actividad {
    text tipo "alterada: la política de lectura restringe dos tipos a rentabilidad"
  }
  tipos_evento_actividad {
    text tipo
    boolean sensible "filas nuevas: producto.precio_bajo_minimo, precios.bajo_minimo_lote"
  }
  productos {
    uuid id
    uuid organizacion_id
    numeric descuento_maximo "nueva (F-PRE-30): 0 a 100, nulo = sin máximo"
    numeric margen_minimo "nueva: 0 o más, nulo = rige el de la empresa"
  }
  precios_empresa {
    uuid empresa_id
    uuid organizacion_id
    numeric margen_minimo "nueva: 0 o más, nulo = sin mínimo"
  }
```

**Esquema (Principio VII, re-verificado):** los dos datos son de negocio (el producto y la regla de precios de la empresa) → `dominio`, donde ya viven sus tablas; las funciones de tope y de margen son de cálculo → `private`; las vistas de reporte y las RPC que consume la web → `public`/`analitica` como sus vecinas; no hay tablas nuevas.

## User Scenarios & Testing

### Historia 1 — Descuento máximo por producto (F-PRE-30, P1)

Como administrador quiero fijar en la ficha de un producto cuánto descuento admite como máximo, para que ningún descuento por total ni por cantidad se coma el margen.

**Escenarios**
1. **Fijar el máximo.** En la ficha de un producto escribo `15` en «Descuento máximo» y guardo. Al reabrir, el campo muestra `15`.
2. **Sin máximo.** Dejo el campo vacío y guardo: el producto «recibe el descuento completo». El placeholder dice «Sin máximo».
3. **Cero.** Escribo `0`: el producto no admite descuento. `0` y vacío son cosas distintas y se conservan distintas al reabrir.
4. **Quitar el máximo.** Borro un valor existente y guardo: vuelve a «Sin máximo» (no queda `0`).
5. **Valores inválidos.** `-1`, `101`, `abc` o más de 2 decimales no se guardan y el campo muestra «Ingresá un porcentaje entre 0 y 100.»; el servidor también los rechaza.
6. **Alta y duplicado.** El alta de producto lleva la misma tarjeta; duplicar un producto conserva el máximo.
7. **Permisos.** Sin permiso de edición de productos el campo se ve deshabilitado y el servidor rechaza el cambio (`42501`); quien solo lee ve el valor.
8. **Edición simultánea.** Si otra persona modificó el producto entre la carga y el guardado, rige el aviso de conflicto actual (no se pisa).

### Historia 2 — El tope disponible para los descuentos (F-PRE-30, P1)

Como equipo que construye el descuento por total y por cantidad, necesito una única regla de tope para no repetirla.

**Escenarios**
1. Descuento 20 % y máximo 15 % → 15 %. Descuento 10 % y máximo 15 % → 10 %.
2. Máximo 0 % → 0 % sea cual sea el descuento. Sin máximo → el descuento sin tocar.
3. Producto de otra organización, inexistente o nulo → el descuento llega sin cambios y no se revela si existe.
4. **No frena** la lista mayorista ni una promoción publicada; nunca encarece una promo (D4).

### Historia 3 — Margen mínimo (F-PRE-31, P3)

Como administrador quiero definir cuánto como mínimo debo ganar sobre el costo en cada empresa, y que el panel me avise cuando un precio queda por debajo, para no vender sin ganancia por distracción.

**Escenarios**
1. **Mínimo de la empresa.** En «Precios y moneda» de una empresa escribo `30` en «Margen mínimo» y guardo; al reabrir, `30`. Vacío = sin mínimo. Solo lo edita quien tiene `empresas` = edición; el resto lo ve deshabilitado. Un cliente que guarda la regla sin enviar el mínimo **no** lo borra (D28).
2. **Pisar por producto.** En la ficha escribo `50` en «Margen mínimo» del producto: rige en todas las empresas. Vacío = rige el de la empresa. `0` es un mínimo real (no vender bajo el costo).
3. **Cuenta.** Costo 100 y mínimo 30: precio neto 130,00 está en el límite (no avisa); 129,99 sí (se compara contra `round(costo × (1 + mínimo/100), 2)`). Con mínimo 0 avisa si el neto es menor al costo. Costo vacío o `0`: no se evalúa.
4. **Dólar.** Costo en USD y precio de la empresa en pesos: el costo se convierte con el **mismo dólar que el precio** (de la empresa o General según su alcance; el del proveedor si lo tiene), y un precio propio en USD entra con ese dólar.
5. **Aviso al guardar.** Si guardar **cambia precio, costo o mínimo del producto** y el resultado lo deja bajo el mínimo en alguna empresa, el panel muestra «Queda bajo el margen mínimo» (empresa, mínimo, ganancia que queda) y pide **Guardar igual** o **Volver**. Guardar igual guarda. Rutas: ficha (precio de lista y costo), precio propio, regla y mínimo de la empresa (avisa **cuántos** productos quedarían bajo el mínimo, también al **subir** el mínimo) y edición masiva (la vista previa suma la cantidad y la confirmación que ya existe la cubre).
6. **Sin ruido.** Un guardado que no cambia precio, costo ni mínimo (por ejemplo, el nombre) no avisa ni registra nada, aunque el producto ya estuviera bajo el mínimo; si el cambio lo saca de «bajo el mínimo», tampoco.
7. **Sin `rentabilidad`.** No ve costos: la previsualización le da `42501` y la interfaz no la llama, guarda sin pantalla extra, y las RPC de guardado no devuelven ningún indicador. El servidor igual registra el evento.
8. **No bloquea.** Ningún guardado se rechaza por el margen mínimo, ni siquiera si falla el registro en Actividad.
9. **Actividad.** El guardado que deja el producto bajo el mínimo registra `producto.precio_bajo_minimo` (ficha y precio propio) o `precios.bajo_minimo_lote` (regla de empresa y masivo): producto o cantidad, empresa, el mínimo configurado y si la persona confirmó; **sin precio, costo ni ganancia** (D20). Con y sin confirmar el servidor registra igual.
10. **Inválidos.** `-1`, `abc` o más de 2 decimales no se guardan («Ingresá un porcentaje de 0 o más.»); el servidor también los rechaza.
11. **Duplicado y alta.** Duplicar un producto conserva su mínimo; el alta lleva el campo.

### Historia 4 — Reportes de margen (F-PRE-32, P3)

Como administrador quiero ver qué productos están fuera de margen, para corregirlos.

**Escenarios**
1. **Listado de productos.** Con `rentabilidad`, aparece la columna «Ganancia sobre el costo» con la marca «Bajo el mínimo» y el filtro «Bajo el mínimo»; el filtro y el contador se resuelven en el servidor (el total refleja el resultado) y reinician la lista. El listado ya carga por tandas (carga infinita, D30 reemplazada). Sin `rentabilidad`: columna y marca vacías, el filtro no cambia el resultado ni el contador. La alerta de Inicio cuenta solo productos activos; el listado (estado «Todos» por defecto) marca y filtra también los inactivos, así que puede traer más filas que la cantidad de la alerta (decisión de la ronda 2 de revisión).
2. **Rentabilidad de productos (Superset).** El tablero suma la columna, la marca y el filtro desde la vista de `analitica`; compara todas las empresas y no depende de la empresa activa.
3. **Alerta de Inicio.** «N productos bajo el mínimo de margen» por empresa, con enlace al listado ya filtrado; solo para quien tiene `rentabilidad` (sección de la fila).
4. **Empresa.** En el listado, con una empresa activa se evalúa esa empresa; con «Todas mis empresas», un producto está bajo el mínimo si lo está en alguna y la columna muestra la peor. Cambiar de empresa recarga todo y reencuadra la lista.
5. **Con lo que haya (D23).** Se evalúa con el precio neto vigente de la empresa (lista o precio propio), sin descuentos por cantidad ni por total.

## Requirements

### Funcionales
- **FR-001** `dominio.productos` suma `descuento_maximo numeric(5,2)` nulable con `check` 0–100; nulo = sin máximo (D1).
- **FR-002** `actualizar_producto` acepta `p_descuento_maximo` y `p_cambiar_descuento_maximo` y `crear_producto` acepta `p_descuento_maximo`; el cambio exige `productos` = edición con chequeo explícito `42501` dentro de la RPC; con `p_cambiar = false` el valor enviado se ignora y llamar sin los parámetros nuevos no cambia el valor; queda **una sola sobrecarga** de cada RPC (D6).
- **FR-003** La ficha de producto (alta y edición) muestra la tarjeta «Descuento por monto» con el campo «Descuento máximo» como en el prototipo (título, texto de apoyo, placeholder, unidad %, ayuda).
- **FR-004** Vacío se guarda como nulo y `0` como 0; los dos se distinguen al reabrir (escenarios 2–4).
- **FR-005** Valores fuera de 0–100 o con más de 2 decimales se rechazan en la interfaz y en la base.
- **FR-006** `private.descuento_con_tope(p_producto, p_organizacion, p_descuento)` devuelve el descuento topado según D3 (`definer`, filtro explícito por organización, sin `grant` a `anon` ni `authenticated`).
- **FR-007** El máximo no se expone en la tienda ni en `publico.*`, ni lo devuelve una fila completa de productos (D8).
- **FR-008** Duplicar un producto copia el máximo (D9).
- **FR-009** Cambiar solo el máximo mueve `updated_at` y deja `producto.editado`; los dos triggers incluyen la columna (D11).
- **FR-010** Ningún precio ni descuento calculado hoy cambia (D2): los comprobantes, la tienda y los presupuestos dan el mismo resultado antes y después de la migración.
- **FR-011** (F-PRE-31) `dominio.precios_empresa.margen_minimo` y `dominio.productos.margen_minimo` (`numeric(6,2)` nulables, `check` ≥ 0); grants por columna a `authenticated`; `private.tocar_precios_empresa()` y los dos triggers de `productos` las incluyen (D14, D15, D29).
- **FR-012** (F-PRE-31) El cálculo de D13/D16: núcleo `private.evaluar_margen` (solo `service_role`, organización explícita, valida producto y empresa), `private.margen_de_sesion` (compuerta `rentabilidad` y empresa accesible dentro, `grant` a `authenticated`). No hay función de registro invocable: el evento lo escriben triggers sin `grant` (D16c). Sin costo, con costo `0` o sin mínimo no evalúan.
- **FR-013** (F-PRE-31) El panel avisa y pide confirmación según el disparador de D18 (escenarios 5–6) y nunca bloquea; las RPC de aviso son tres: las dos de D27 (`previsualizar_margen_minimo`, `previsualizar_margen_minimo_regla`) y la del precio propio de D32 (`previsualizar_margen_minimo_precio_propio`).
- **FR-014** (F-PRE-31) Triggers diferidos del servidor (sobre `productos`, `producto_costos`, `precios_propios_empresa` y `precios_empresa`; solo si la RPC marcó `margen.registrar`) registran `producto.precio_bajo_minimo` o `precios.bajo_minimo_lote` (no sensibles, sin importes) por su propio cálculo, con la confirmación solo como dato (D16c, D20); la lectura de esos dos tipos exige `rentabilidad` en todas las rutas de lectura, con un solo punto de decisión (D31); las RPC de guardado no devuelven ningún indicador de «bajo el mínimo».
- **FR-015** (F-PRE-31) La ficha (alta, edición, duplicado) y «Precios y moneda» llevan el campo «Margen mínimo» con ayuda que distingue «sobre el costo» de «sobre el precio» (D13, D25, D26).
- **FR-016** (F-PRE-32) Listado de productos: columna, marca y filtro con `empresas_bajo_minimo` en `v_productos_listado`; Rentabilidad de productos: columna, marca y filtro en la vista de `analitica` y el tablero de Superset; todo con la compuerta `rentabilidad` en el servidor (D21, D22).
- **FR-017** (F-PRE-32) Alerta de Inicio `margen_bajo_minimo` con `seccion = 'rentabilidad'`, por empresa y con enlace al listado filtrado; los `check` de `dominio.alertas_inicio` se amplían con su reversión (D21).
- **FR-018** (F-PRE-31) Las cinco RPC de escritura de D28 quedan con una sola sobrecarga, `anon` sin ejecución y los parámetros nuevos opcionales (un llamador viejo no cambia ni borra el mínimo).

### Seguridad
- **SR-001** Escribir el máximo exige `productos` = edición, en el servidor (chequeo `42501` dentro de las RPC; en el `update` directo la RLS deja 0 filas afectadas); la interfaz solo refleja el permiso.
- **SR-002** La función de tope no lee productos de otra organización: filtra por `p_organizacion` y los consumidores la pasan desde `private.organizacion_id()` o un pedido validado, nunca del cliente. No es ejecutable por `authenticated` (sin oráculo).
- **SR-003** `anon` sin ejecución ni `select` sobre la columna; una sesión de cuenta web (sin la sección `productos`) no la lee ni por consulta directa ni por RPC.
- **SR-004** Ni el margen mínimo ni el cálculo «bajo el mínimo» se exponen en la tienda ni en `publico.*`; el núcleo `private.evaluar_margen` es solo `service_role`; las funciones con `grant` a `authenticated` tienen la compuerta `rentabilidad` **dentro**; el filtro, el contador, la marca, la columna, la alerta y las RPC de aviso la exigen en el servidor (no en la interfaz), de modo que quien no ve costos no puede deducirlos ni con un filtro armado a mano (D19).
- **SR-005** El valor de la empresa se escribe solo con `empresas` = edición y el del producto solo con `productos` = edición, en el servidor (`42501`); el `update` directo sin permiso afecta 0 filas. El evento de Actividad lo decide el servidor y no incluye importes; el parámetro de confirmación no decide nada.
- **SR-006** Las funciones y RPC que reciben `p_producto` o `p_empresa` del cliente validan que pertenecen a la organización de la sesión y que la empresa está entre las **accesibles** de la persona antes de calcular; `empresas_bajo_minimo` no lista empresas fuera de su alcance.

## Criterios de aceptación

| ID | Criterio | Cubre |
|---|---|---|
| SC-001 | Guardar `15`, `0`, vacío y quitar un valor se reflejan al reabrir sin confundir `0` con vacío | FR-001, FR-004 |
| SC-002 | `-1`, `101`, `abc`, `10.123` se rechazan en interfaz y base con el mensaje indicado | FR-005 |
| SC-003 | La función devuelve 15, 10, 0 y «sin cambios» (sin máximo) en los casos de los escenarios 2.1–2.2; sin cambios para producto ajeno o inexistente; llamada `definer` con producto de otra organización no devuelve su máximo; llamada sin permiso de lectura de `productos` da el mismo resultado que con permiso; `authenticated` no puede ejecutarla | FR-006, SR-002 |
| SC-004 | Rol sin edición (incluido uno de solo lectura de `productos`): campo deshabilitado, ambas RPC con `42501` y `update` directo sin efecto (0 filas, valor intacto); `p_cambiar = false` ignora el valor; `anon` no lee la columna | SR-001, SR-003 |
| SC-005 | Prueba de catálogo: (a) ninguna función de `publico` ni RPC de tienda referencia `descuento_maximo`; (b) ninguna función ni vista de `publico`/tienda devuelve la fila completa de `dominio.productos`; (c) `anon` sin `select`; (d) una sesión de cuenta web no la lee por consulta directa ni por RPC | FR-007, SR-003 |
| SC-006 | Antes/después de la migración, los precios de lista, escala, cliente y promo de un producto con máximo dan lo mismo | FR-010 |
| SC-007 | Alta y duplicado llevan el máximo | FR-003, FR-008 |
| SC-008 | Cambiar solo el máximo mueve `updated_at` (el bloqueo optimista detecta la edición simultánea) y deja `producto.editado`; la exportación total sigue completa | FR-009 |
| SC-009 | Guardar y reabrir el mínimo de la empresa y del producto (vacío vs `0`); inválidos rechazados en interfaz y base; `update` directo sin permiso = 0 filas; un guardado de regla **sin** el parámetro nuevo no borra el mínimo y cambiar solo el mínimo mueve `updated_at` | FR-011, FR-015, SR-005 |
| SC-010 | Cuenta: 130,00 no está bajo el mínimo y 129,99 sí; el del producto pisa al de la empresa; sin costo, costo `0` o sin mínimo no evalúa; **costo en USD con dólar de proveedor, de empresa y General**, y precio propio en USD; regla de la empresa; producto y empresa de organizaciones distintas no se mezclan (SR-006) | FR-012 |
| SC-011 | Aviso con «Guardar igual» en ficha (precio y costo), precio propio, regla y mínimo de la empresa (cantidad, también al subir el mínimo) y masivo; guardar solo el nombre no avisa ni registra; sin `rentabilidad` la previsualización da `42501` y no hay aviso; nunca se rechaza un guardado y las RPC de guardado no devuelven indicador | FR-013, SR-004 |
| SC-012 | Cada guardado que deja el producto bajo el mínimo escribe el evento correcto (no sensible, sin importes) por trigger, con la confirmación como dato y con o sin confirmar; **no existe función de registro que un rol pueda llamar** ni forma de fabricar el evento sin cambiar precio, costo o mínimo; guardar solo el costo, precio y costo en la misma llamada, o dar de alta un producto ya bajo el mínimo evalúa con los valores nuevos y registra una vez; una importación, el dataset demo o un `update` directo (sin la marca) no registran nada; un rol con `empresas` = edición y sin `productos` = edición que cambia la regla de la empresa deja igual el evento de lote; el evento está declarado en los cuatro sitios; una persona con `actividad` y sin `rentabilidad` no ve esos eventos en detalle, lista, **CSV (`exportar_actividad`)**, contadores ni opciones, y una persona con la acción `exportar` y sin `rentabilidad` baja un CSV sin ellos (D31); los pgTAP leen los eventos tras `set constraints all immediate` (los triggers son diferidos); un fallo del registro (forzado, por ejemplo con un tipo ausente del catálogo) no revierte el guardado: la excepción se captura y queda un aviso | FR-014 |
| SC-013 | Listado: columna, marca, filtro y contador correctos con `rentabilidad`; **sin `rentabilidad` la columna y la marca vienen vacías, el filtro armado a mano no cambia el resultado ni el contador**; empresa activa y «Todas mis empresas»; cambiar de empresa recarga y reencuadra. Con una persona de acceso limitado a ciertas empresas, la previsualización y `empresas_bajo_minimo` no muestran las demás. Superset: la vista de `analitica` da el mismo resultado que el núcleo para los mismos datos, **no cruza organizaciones** (cada fila usa la suya) y el tablero conserva su contrato; la compuerta es el acceso a la sección `rentabilidad` que condiciona el token | FR-016, SR-004 |
| SC-014 | La alerta se recalcula por conjuntos y su tiempo con un catálogo grande queda medido y dentro del umbral del plan; cuenta por empresa, lleva `seccion = 'rentabilidad'`, enlaza al listado filtrado, la ve solo quien tiene `rentabilidad` y acceso a la empresa; los `check` ampliados siguen rechazando tipos y enlaces no declarados | FR-017 |
| SC-015 | Ninguna función, vista ni RPC de `publico`/tienda referencia `margen_minimo`; `anon` y una cuenta web sin la sección no leen las columnas `productos.margen_minimo` ni `precios_empresa.margen_minimo` por consulta directa ni por RPC; `anon` sin ejecución sobre las funciones | SR-004 |
| SC-016 | Las cinco RPC de D28 y las tres de aviso (D27 y D32, incluida `previsualizar_margen_minimo_precio_propio`) tienen una sola sobrecarga y `anon` sin ejecución; el guardado funciona con un rol `authenticated` real (las funciones con `grant` se pueden llamar desde RPC `invoker`); las firmas literales de los pgTAP y de la web quedan actualizadas | FR-018 |

## Matriz pantalla↔criterios

`pnpm prototipo:inventario` sobre `ProductoEditar` (inventario ya versionado). Solo entra lo de esta historia (regla de fuentes, punto 4).

| Ítem | Dueño | Nota |
|---|---|---|
| Tarjeta «Descuento por monto» con su texto «Si el total de la compra da un descuento mayor, este producto no pasa del máximo.» | FR-003, SC-001 | Con los componentes y tokens del template, sin copiar HTML |
| Campo «Descuento máximo» (%, placeholder «Sin máximo», ayuda «Vacío: recibe el descuento completo. 0 %: no admite descuento.») | FR-003–FR-005, SC-001, SC-002 | |
| Tarjeta «Descuentos por cantidad de este producto» (tabla, «Conceptos…», «Eliminar», «Aplicar», «Cancelar», marca «Frenado por el máximo») | — | **Fuera de alcance: MSF-1132** |
| Tarjeta «Precio y costo» (costo, moneda, descuento de compra, gastos, margen, IVA, precio fijo) | — | **Fuera de alcance: MSF-1074** |
| Resto de tarjetas de la ficha (datos, proveedor, imágenes, variantes, stock mínimo, destacados) | — | Sin cambios |
| **Empresa activa** | D10 | **No aplica**: el producto y su máximo son de toda la organización, no de una tienda. Un test confirma que cambiar de empresa no altera ni recarga el campo con otro valor |

**F-PRE-31 y F-PRE-32 no tienen prototipo** (D25): los ítems de abajo se construyen con los componentes del template, sin copiar HTML, y se anota en cada PR. Las pantallas de abajo ya existen en el prototipo salvo lo nuevo.

| Ítem | Dueño | Nota |
|---|---|---|
| Campo «Margen mínimo» (%) de la empresa en «Precios y moneda», con ayuda «Ganancia mínima sobre el costo» | FR-011, FR-015, SC-009 | Solo `empresas` = edición; si no, deshabilitado |
| Campo «Margen mínimo» del producto en la ficha (alta, edición, duplicado) | FR-011, FR-015, SC-009 | `productos` = edición; vacío = rige el de la empresa |
| Diálogo «Queda bajo el margen mínimo» (empresa, mínimo, ganancia, «Guardar igual», «Volver») y aviso con cantidad en regla de empresa y masivo | FR-013, SC-011 | Solo con `rentabilidad` |
| Columna «Ganancia sobre el costo», marca «Bajo el mínimo» y filtro en el listado de productos (carga infinita por tandas, D30) | FR-016, SC-013 | Solo con `rentabilidad` |
| Columna, marca y filtro en el tablero «Rentabilidad de productos» (Superset) | FR-016, SC-013 | Compara todas las empresas |
| Alerta de Inicio «N productos bajo el mínimo de margen» | FR-017, SC-014 | Lista cerrada de `lib/inicio.ts` |
| **Empresa activa** | D22, D24 | **Valor de la empresa**: se edita en la pestaña de la empresa elegida. **Valor del producto**: no aplica (toda la organización). **Listado de productos**: filtra por la empresa activa; con «Todas mis empresas» evalúa todas y muestra la peor; al cambiar de empresa se invalidan y recargan todas las consultas, se reencuadra la lista y se descarta la selección; un diálogo de aviso abierto se cierra con aviso y nunca guarda con datos de la empresa anterior; un test cambia de empresa. **Rentabilidad (Superset)**: no aplica, compara todas las empresas. **Alerta de Inicio**: por empresa |

Diferencia anotada para el PR: el prototipo ubica la tarjeta entre «Precio y costo» y «Variantes»; se respeta ese orden.

## Supuestos a confirmar (del redactor, no del dueño)

D5 (el descuento del cliente y las listas no se frenan) · D7 (basta `productos` = edición) · D9 (alta lleva el campo; el CSV no) · D10 (sin tope por tienda) · D17 (basta `productos` = edición para el mínimo del producto) · D19 (sin `rentabilidad` no hay aviso ni reportes). Los supuestos del ticket (sin topes por proveedor ni general; ofertas = máximo 0 %) se respetan tal cual. Las decisiones D13–D26 vienen del dueño (delegadas por coordinación, 2026-12-31) salvo las marcadas como supuesto; **D27–D30 son del redactor** (aviso, firmas, listado con carga infinita, funciones) y se someten a confirmación; D31 (lectura de los dos eventos solo con `rentabilidad`) también.

## Riesgos y reversión

- Aditiva: columna nulable sin efecto hasta que MSF-1078/1132 llamen la función. Reversión (migración posterior; exportar antes los valores): `alter table dominio.productos drop column descuento_maximo`, `drop function private.descuento_con_tope`, restaurar los dos triggers a su tupla anterior y recrear las firmas anteriores de `crear_producto` (`20261022120900`) y `actualizar_producto` (`20270507410000`) tras `drop` de las nuevas.
- Riesgo: que un consumidor no llame la función. Mitigación: la prueba de contrato de SC-003 y la nota en `docs/` que los consumidores deben citar.
- F-PRE-31 es aditiva (dos columnas nulables; sin mínimo cargado nada cambia). Reversión (migración posterior; exportar antes los valores): quitar las dos columnas y sus `grant` por columna, las funciones `private` (núcleo y de sesión) y los triggers de registro, las dos RPC `previsualizar_*` y el campo `bajo_minimo` de la vista previa masiva, las filas de `private.exportacion_total_columnas`, y restaurar las firmas anteriores de las cinco RPC (`crear_producto`, `actualizar_producto`, `guardar_regla_precio_empresa`, `fijar_precio_propio`, `aplicar_actualizacion_precios`), de `private.tocar_precios_empresa()` y de los triggers de `productos`, tras `drop` de las nuevas; los tipos de evento se retiran del catálogo solo si no tienen filas (el registro es inalterable) y se restauran la política de lectura de `registro_actividad` y las versiones anteriores de `exportar_actividad` y de las demás funciones que lean esos eventos. Los eventos de Actividad ya escritos quedan (el registro es inalterable).
- F-PRE-32 es aditiva salvo los `check` de `dominio.alertas_inicio`. Reversión (migración posterior): borrar las alertas `margen_bajo_minimo`, los avisos y el tipo `alerta_margen_bajo_minimo`, restaurar los tres `check` anteriores, quitar las columnas nuevas de `v_productos_listado` (`empresas_bajo_minimo`, `ganancia_empresas`, `minimo_visible`, `filtro_bajo_minimo`) y de la vista de `analitica`, volver `private.margen_calculo` y `recalcular_alertas_inicio` a sus versiones anteriores, hacer `drop` de las funciones de apoyo (`minimo_visible`, `empresas_bajo_minimo_de`, `ganancias_por_empresa_de`, `bajo_minimo_sesion`) y sacar el tipo de `lib/inicio.ts`.
- Riesgo: confundir «ganancia sobre el costo» con el «margen» del listado (sobre el precio). Mitigación: rótulos distintos y ayuda en pantalla (D13).

## Fuera de alcance

Topes por proveedor, generales o por tienda · frenar lista mayorista, promociones, descuento del cliente o escalas fijas actuales · columna en la importación CSV (de máximo y de mínimo) · el descuento por total y por cantidad en sí (MSF-1078, MSF-1132) y, hasta que entreguen, su efecto en el margen evaluado (D23) · avisar o confirmar en promociones, listas de precios y escalas por cantidad (D18) · un mínimo por producto y por empresa a la vez · bloquear el guardado por el margen mínimo · avisar o registrar al **importar** productos con precios bajo el mínimo (la importación y los workers no ponen la marca, D16c) · restar comisión y `costos_adicionales_canal` del margen mínimo (límite declarado, D13) · migrar el listado de productos a carga infinita (D30).
