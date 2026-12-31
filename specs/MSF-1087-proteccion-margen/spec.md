# Feature Specification: Precios y dólar · Protección de margen

**Épica**: MSF-1087 · **Spec**: `proteccion-margen` · **Prioridad**: P1 · **Pedido por**: Cliente (propuesta comercial, sección 5, y decisiones del 29-dic)
**Historias** (un PR por historia, en este orden): F-PRE-30 (MSF-1088, **entregada**) · F-PRE-31 (MSF-1089, margen mínimo) · F-PRE-32 (MSF-1090, reportes; va última, D23)
**Alcance de entrega**: `refine`, `supabase` (sin `kestra`, `superset` ni `workers`: son campos, funciones de cálculo y una alerta que ya recalcula el proceso existente de Inicio).
**Fuentes**: ticket MSF-1087, `design/pantallas/ProductoEditar.dc.html` (+ inventario), `design/GUIA-pedidos-cliente.md`. Decisiones y alternativas en `decisiones.md` (D1–D26; D12 reemplazada: el dueño delegó F-PRE-31/32 el 2026-12-31). Esta spec **traduce**; no agrega alcance. Bloquea a «Descuento por total de la compra» (MSF-1078) y «Descuentos por cantidad» (MSF-1132).

## Objetivo

Al terminar, cada producto puede tener un **descuento máximo** que frena los descuentos por total de la compra y por cantidad (vacío = sin máximo; 0 % = no admite descuento; así se excluyen las ofertas). Además, cada empresa tiene un **margen mínimo** (porcentaje mínimo de ganancia sobre el costo) que se puede pisar por producto: si un precio queda por debajo, el panel avisa y pide confirmar sin bloquear, y los reportes muestran qué productos están fuera de margen.

## Qué ya existe (verificado en el código)

- `dominio.productos` no tiene ningún campo de descuento máximo (`grep` de `descuento_maximo` y «descuento máximo» en migraciones, web y docs: sin resultados). Hay un precedente de campo opcional del producto: `disponibilidad_manual`, escrito por `crear_producto`/`actualizar_producto` (`security invoker`; `actualizar_producto` vigente en `20270507410000`, con bloqueo optimista `p_actualizado_en`; `crear_producto` vigente en `20261022120900`). Los triggers `conservar_updated_at_producto` y `registrar_actividad_producto_editado` comparan una lista explícita de columnas (`20261022120900`).
- Descuentos hoy: `clientes.descuento` (F-VTA-32), listas de precios (`ajuste_pct`) y escalas fijas x5/x10/x50 (`dominio.producto_precios_escala`). **Ninguno es un descuento por total ni por cantidad en porcentaje**: esos son MSF-1078 y MSF-1132, aún sin especificar en `specs/`.
- El prototipo `ProductoEditar` ya dibuja la tarjeta «Descuento por monto» con el campo «Descuento máximo» y, en las escalas, la marca «Frenado por el máximo (N %)» (esta última es de MSF-1132).
- Estado de las historias: F-PRE-30 **entregada** (PR #1351). F-PRE-31 y F-PRE-32 **por hacer**, con las decisiones D13–D26.
- Margen hoy (verificado): la ficha lo calcula en `lib/precios.ts` (`resumirPrecios`, **sobre el precio**, sin IVA); el listado lo trae de `public.productos_precio_costo` (`security_invoker`; solo con `rentabilidad`); la pantalla Rentabilidad usa las vistas `analitica.margen_producto_canal` y `rentabilidad_resumen_empresa` (margen sobre precio neto por producto y tienda). El precio por empresa sale de `private.precio_neto_empresa` (regla de `dominio.precios_empresa` y precio propio de `dominio.precios_propios_empresa`); el costo, de `dominio.producto_costos`.
- La configuración de precios de cada empresa es la pestaña «Precios y moneda» (`pages/empresas/precios.tsx`, RPC `guardar_regla_precio_empresa`, `empresas` = edición, solo Administrador en la matriz de roles). No hay una sección ni un permiso de «precios»: los precios cuelgan de `productos`.
- Actividad: `private.insertar_actividad`; un tipo nuevo se declara en `lib/actividad.ts` (el test `actividad.tipos.test.ts` falla si falta la etiqueta), `docs/actividad.md`/`public.tipos_evento_actividad` y el seed de `registro_inalterable.test.sql`.
- Alertas de Inicio: `dominio.alertas_inicio` (vista `alertas_inicio_visibles`), lista cerrada en `lib/inicio.ts`; ya existe `margen_negativo`.

## Modelo de datos (DER)

| Tabla | Estado | Cambio |
|---|---|---|
| `dominio.productos` | alterada | `descuento_maximo` (F-PRE-30, ya entregada) y `margen_minimo` (F-PRE-31: 0 o más, nulable) |
| `dominio.precios_empresa` | alterada | Columna `margen_minimo` (0 o más, nulable): valor general de cada empresa |
| `dominio.empresas` | existente | Empresa dueña de la regla de precios |
| `dominio.producto_costos` | existente | Costo del producto (base de la ganancia sobre el costo) |
| `dominio.precios_propios_empresa` | existente | Precio propio por empresa; entra al precio neto evaluado |
| `dominio.alertas_inicio` | existente | Recibe el tipo de alerta `margen_bajo_minimo` (F-PRE-32); solo cambia el dato, no la tabla |
| `public.tipos_evento_actividad` | existente | Dos tipos nuevos de evento (filas, no columnas) |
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
1. **Mínimo de la empresa.** En «Precios y moneda» de una empresa escribo `30` en «Margen mínimo» y guardo; al reabrir, `30`. Vacío = sin mínimo. Solo lo edita quien tiene `empresas` = edición; el resto lo ve deshabilitado.
2. **Pisar por producto.** En la ficha escribo `50` en «Margen mínimo» del producto: para ese producto rige 50 en todas las empresas. Vacío = rige el de la empresa. `0` es un mínimo real (no vender bajo el costo).
3. **Cuenta.** Costo 100 y mínimo 30: el precio neto 130 está en el límite (no avisa); 129,99 sí. Con mínimo 0: avisa si el precio neto es menor al costo.
4. **Aviso al guardar el precio.** Al guardar un precio de lista (ficha) o un precio propio que deja el producto bajo el mínimo en alguna empresa, el panel muestra «Queda bajo el margen mínimo» con la empresa, el mínimo y la ganancia que queda, y pide **Guardar igual** o **Volver**. Guardar igual guarda.
5. **Regla de la empresa y edición masiva.** Cambiar el ajuste de la empresa o aplicar una actualización masiva avisa **cuántos** productos quedarían bajo el mínimo y pide confirmar (en masivo, dentro de la confirmación que ya existe).
6. **Sin costo, sin mínimo, sin `rentabilidad`.** Sin costo cargado o sin mínimo efectivo no se evalúa nada. Quien no tiene `rentabilidad` no ve costos: no recibe el aviso (guarda sin pantalla extra), pero el servidor igual registra el evento.
7. **No bloquea.** Ningún guardado se rechaza por el margen mínimo.
8. **Actividad.** Cada guardado que deja un producto bajo el mínimo queda registrado: `producto.precio_bajo_minimo` (ficha y precio propio) o `precios.bajo_minimo_lote` (regla de empresa y masivo), con si la persona confirmó.
9. **Inválidos.** `-1`, `abc` o más de 2 decimales no se guardan («Ingresá un porcentaje de 0 o más.»); el servidor también los rechaza.
10. **Duplicado y alta.** Duplicar un producto conserva su mínimo; el alta lleva el campo.

### Historia 4 — Reportes de margen (F-PRE-32, P3)

Como administrador quiero ver qué productos están fuera de margen, para corregirlos.

**Escenarios**
1. **Listado de productos.** Con `rentabilidad`, aparece la columna «Ganancia sobre el costo» con la marca «Bajo el mínimo» y el filtro «Bajo el mínimo»; sin `rentabilidad` no hay columna ni filtro. El filtro reinicia la lista y el contador total refleja el resultado.
2. **Rentabilidad de productos.** Misma columna, marca y filtro.
3. **Alerta de Inicio.** «N productos bajo el mínimo de margen» (por empresa), con enlace al listado ya filtrado; solo para quien tiene `rentabilidad`.
4. **Empresa.** Con una empresa activa se evalúa esa empresa; con «Todas mis empresas», un producto está bajo el mínimo si lo está en alguna empresa y la columna muestra la peor. Cambiar de empresa recarga todo y reencuadra la lista.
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
- **FR-011** (F-PRE-31) `dominio.precios_empresa.margen_minimo` y `dominio.productos.margen_minimo` (`numeric(6,2)` nulables, `check` ≥ 0); `guardar_regla_precio_empresa`, `crear_producto` y `actualizar_producto` los escriben con una sola sobrecarga cada una, chequeo `42501` dentro y `p_cambiar_margen_minimo` en la edición del producto (D14, D15, D17).
- **FR-012** (F-PRE-31) `private.margen_minimo_efectivo` y `private.producto_bajo_minimo` calculan D13/D16 (precio neto sin IVA contra costo en pesos con el dólar efectivo); sin costo o sin mínimo no evalúan.
- **FR-013** (F-PRE-31) El panel avisa y pide confirmación al guardar un precio de lista, un precio propio, la regla de la empresa o una actualización masiva que deja productos bajo el mínimo; nunca bloquea (D18, D19).
- **FR-014** (F-PRE-31) El servidor registra en Actividad `producto.precio_bajo_minimo` o `precios.bajo_minimo_lote` (sensibles) por su propio cálculo, con la confirmación como dato (D20).
- **FR-015** (F-PRE-31) La ficha (alta, edición, duplicado) y «Precios y moneda» llevan el campo «Margen mínimo» con ayuda que distingue «sobre el costo» de «sobre el precio» (D13, D25, D26).
- **FR-016** (F-PRE-32) El listado de productos y Rentabilidad de productos muestran «Ganancia sobre el costo», la marca y el filtro «Bajo el mínimo» (carga infinita, sin paginación), solo con `rentabilidad` (D21, D22).
- **FR-017** (F-PRE-32) Alerta de Inicio `margen_bajo_minimo` por empresa con enlace al listado filtrado (D21).

### Seguridad
- **SR-001** Escribir el máximo exige `productos` = edición, en el servidor (chequeo `42501` dentro de las RPC; en el `update` directo la RLS deja 0 filas afectadas); la interfaz solo refleja el permiso.
- **SR-002** La función de tope no lee productos de otra organización: filtra por `p_organizacion` y los consumidores la pasan desde `private.organizacion_id()` o un pedido validado, nunca del cliente. No es ejecutable por `authenticated` (sin oráculo).
- **SR-003** `anon` sin ejecución ni `select` sobre la columna; una sesión de cuenta web (sin la sección `productos`) no la lee ni por consulta directa ni por RPC.
- **SR-004** El margen mínimo y el cálculo de «bajo el mínimo» no se exponen en la tienda ni en `publico.*`; las funciones `private` no son ejecutables por `anon` ni `authenticated`; las vistas de reporte son `security_invoker` o filtran por organización y exigen `rentabilidad`, de modo que quien no ve costos no puede deducirlos del reporte (D19).
- **SR-005** El valor de la empresa se escribe solo con `empresas` = edición y el del producto solo con `productos` = edición, en el servidor (`42501`); la interfaz solo refleja el permiso. El evento de Actividad lo decide el servidor, nunca el parámetro de confirmación.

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
| SC-009 | Guardar y reabrir el mínimo de la empresa y el del producto (vacío vs `0`); inválidos rechazados en interfaz y base; una sola sobrecarga de cada RPC; `42501` sin el permiso; `update` directo sin efecto | FR-011, FR-015, SR-005 |
| SC-010 | Cuenta: costo 100 y mínimo 30 → 130 no está bajo el mínimo y 129,99 sí; el del producto pisa al de la empresa; sin costo o sin mínimo no evalúa; precio propio y regla de la empresa entran al precio evaluado; aislamiento por organización | FR-012 |
| SC-011 | Aviso con «Guardar igual» en ficha, precio propio, regla de empresa (cantidad) y masivo; sin `rentabilidad` no hay aviso; nunca se rechaza un guardado | FR-013 |
| SC-012 | Cada guardado bajo el mínimo deja el evento correcto (sensible, declarado en el seed), con la confirmación como dato; con y sin confirmar el servidor registra igual | FR-014, SR-005 |
| SC-013 | Listado y Rentabilidad: columna, marca y filtro solo con `rentabilidad`; filtro reinicia la lista y el total; empresa activa y «Todas mis empresas»; cambiar de empresa recarga y reencuadra | FR-016 |
| SC-014 | La alerta cuenta por empresa, enlaza al listado filtrado y solo la ve quien tiene `rentabilidad` | FR-017 |
| SC-015 | Ninguna función, vista ni RPC de `publico`/tienda referencia `margen_minimo`; `anon` sin ejecución sobre las funciones | SR-004 |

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
| Columna «Ganancia sobre el costo», marca «Bajo el mínimo» y filtro en el listado de productos y en Rentabilidad de productos | FR-016, SC-013 | Solo con `rentabilidad`; carga infinita |
| Alerta de Inicio «N productos bajo el mínimo de margen» | FR-017, SC-014 | Lista cerrada de `lib/inicio.ts` |
| **Empresa activa** | D22, D24 | **Valor de la empresa**: se edita en la pestaña de la empresa elegida. **Valor del producto**: no aplica (toda la organización). **Listado y Rentabilidad**: filtran por la empresa activa; con «Todas mis empresas» evalúan todas y muestran la peor; al cambiar de empresa se invalidan y recargan todas las consultas, se reencuadra la lista y se descarta la selección; un diálogo de aviso abierto se cierra con aviso y nunca guarda con datos de la empresa anterior. Un test cambia de empresa |

Diferencia anotada para el PR: el prototipo ubica la tarjeta entre «Precio y costo» y «Variantes»; se respeta ese orden.

## Supuestos a confirmar (del redactor, no del dueño)

D5 (el descuento del cliente y las listas no se frenan) · D7 (basta `productos` = edición) · D9 (alta lleva el campo; el CSV no) · D10 (sin tope por tienda) · D17 (basta `productos` = edición para el mínimo del producto) · D19 (sin `rentabilidad` no hay aviso ni reportes). Los supuestos del ticket (sin topes por proveedor ni general; ofertas = máximo 0 %) se respetan tal cual. Las decisiones D13–D26 vienen del dueño (delegadas por coordinación, 2026-12-31) salvo las marcadas como supuesto.

## Riesgos y reversión

- Aditiva: columna nulable sin efecto hasta que MSF-1078/1132 llamen la función. Reversión (migración posterior; exportar antes los valores): `alter table dominio.productos drop column descuento_maximo`, `drop function private.descuento_con_tope`, restaurar los dos triggers a su tupla anterior y recrear las firmas anteriores de `crear_producto` (`20261022120900`) y `actualizar_producto` (`20270507410000`) tras `drop` de las nuevas.
- Riesgo: que un consumidor no llame la función. Mitigación: la prueba de contrato de SC-003 y la nota en `docs/` que los consumidores deben citar.
- F-PRE-31 es aditiva (dos columnas nulables; sin mínimo cargado nada cambia). Reversión (migración posterior; exportar antes los valores): quitar las dos columnas, las dos funciones `private`, y restaurar las firmas anteriores de `guardar_regla_precio_empresa`, `crear_producto` y `actualizar_producto` y los triggers, tras `drop` de las nuevas. Los eventos de Actividad ya escritos quedan (el registro es inalterable).
- F-PRE-32 es aditiva (vistas y un tipo de alerta). Reversión: quitar las vistas y el tipo de alerta de la función de recálculo y de `lib/inicio.ts`.
- Riesgo: confundir «ganancia sobre el costo» con el «margen» del listado (sobre el precio). Mitigación: rótulos distintos y ayuda en pantalla (D13).

## Fuera de alcance

Topes por proveedor, generales o por tienda · frenar lista mayorista, promociones, descuento del cliente o escalas fijas actuales · columna en la importación CSV (de máximo y de mínimo) · el descuento por total y por cantidad en sí (MSF-1078, MSF-1132) y, hasta que entreguen, su efecto en el margen evaluado (D23) · avisar o confirmar en promociones, listas de precios y escalas por cantidad (D18) · un mínimo por producto y por empresa a la vez · bloquear el guardado por el margen mínimo.
