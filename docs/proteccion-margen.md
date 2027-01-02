---
owner: tecnico
sources:
  - supabase/migrations/20270717000000_descuento_total_motor.sql
  - specs/MSF-1087-proteccion-margen
  - supabase/migrations/20270617000000_productos_descuento_maximo.sql
  - supabase/migrations/20270617000100_productos_rpc_descuento_maximo.sql
  - supabase/migrations/20270706000000_margen_minimo.sql
  - supabase/migrations/20270706000100_margen_minimo_calculo.sql
  - supabase/migrations/20270706000200_margen_minimo_actividad.sql
  - supabase/migrations/20270706000300_margen_minimo_rpc.sql
  - supabase/migrations/20270706000400_margen_minimo_previa.sql
  - supabase/migrations/20270708000000_margen_minimo_reportes_calculo.sql
  - supabase/migrations/20270708000100_margen_minimo_reportes_listado.sql
  - supabase/migrations/20270708000200_margen_minimo_reportes_analitica.sql
  - supabase/migrations/20270708000300_margen_minimo_reportes_alerta.sql
  - apps/web/src/lib/productosListado.ts
  - apps/web/src/lib/inicio.ts
  - infra/superset/dashboards/rentabilidad/datasets/Rentabilidad_analitica/margen_producto_canal.yaml
  - apps/web/src/components/productos/DescuentoMaximoProducto.tsx
revisada: 2027-01-01
---

# Protección de margen: descuento máximo y margen mínimo

Épica MSF-1087 · historia F-PRE-30 (MSF-1088) · [spec](../specs/MSF-1087-proteccion-margen/spec.md) ·
[decisiones](../specs/MSF-1087-proteccion-margen/decisiones.md).

Cada producto puede tener un **descuento máximo** (`dominio.productos.descuento_maximo`, `numeric(5,2)`, nulable, 0–100) que
frena los descuentos por total de la compra (MSF-1078) y por cantidad (MSF-1132).

| Valor | Significa |
|---|---|
| vacío (nulo) | sin máximo: recibe el descuento completo |
| `0` | el producto no admite descuento (así se excluyen las ofertas) |
| `15` | ningún descuento por total ni por cantidad pasa de 15 % |

**Qué entrega esta épica:** el dato, su edición (tarjeta «Descuento por monto» en el alta y la edición de producto) y la función de
tope. **No cambia ningún precio ni descuento que ya se calcula**: las escalas x5/x10/x50 actuales son precios fijos, no porcentajes.

## Edición

- `crear_producto(…, p_descuento_maximo)` escribe el valor en el alta.
- `actualizar_producto(…, p_descuento_maximo, p_cambiar_descuento_maximo)` lo cambia solo con `p_cambiar_descuento_maximo = true`
  (con `false` el valor enviado se ignora; llamar sin los parámetros nuevos no lo toca). La ficha siempre lo reenvía: vaciar el campo
  guarda nulo, no `0`.
- Exige `productos` = edición (`42501` dentro de la RPC). El `update` directo de quien solo lee afecta 0 filas por RLS.
- Valores fuera de 0–100 o con más de 2 decimales: `22023` (y `check` de la tabla). La interfaz muestra «Ingresá un porcentaje entre 0 y 100.».
- Cambiar solo el máximo mueve `updated_at` (bloqueo optimista) y deja el evento `producto.editado`.
- No se publica: ni la tienda ni `publico.*` lo devuelven; `anon` no ejecuta las RPC ni lee la columna. La importación por planilla no lo incluye.

## Contrato para los consumidores (MSF-1078 y MSF-1132)

`private.descuento_con_tope(p_producto uuid, p_organizacion uuid, p_descuento numeric) returns numeric`

- `least(p_descuento, descuento_maximo)` si el producto tiene máximo; si no, `p_descuento` sin cambios. Descuento nulo → nulo.
- Producto inexistente, nulo o de otra organización → el descuento llega sin cambios (no revela si existe).
- `security definer` con filtro explícito por `p_organizacion`; **sin `grant` a `authenticated` ni `anon`** (solo `service_role`): se
  llama desde RPC `security definer` de los consumidores, así no es un oráculo del máximo.
- `p_organizacion` sale de `private.organizacion_id()` o de un pedido ya validado, **nunca de un valor del cliente**.
- El tope se aplica **a cada descuento por separado** (escala y total); luego rige el precio menor para el cliente, sin sumar.
- **Consumidor vigente (F-PRE-23)**: `private.descuento_total_aplicable` aplica `descuento_con_tope` al % del tramo por producto (un `descuento_maximo` de 0 lo anula); ver [Precios](precios.md). La guarda de confirmación avisa si el máximo bajó por debajo del % guardado.
- **No frena** la lista mayorista, el descuento del cliente ni una promoción publicada; el tope nunca encarece una promo, que se
  compara **después** de topar.

## Margen mínimo (F-PRE-31, MSF-1089)

Porcentaje mínimo de **ganancia sobre el costo** por empresa, con valor general de la empresa y excepción por producto. Es **un aviso,
nunca un bloqueo**: la protección dura es el descuento máximo de arriba. Decisiones D13–D32 de la spec.

| Dato | Dónde | Significa |
|---|---|---|
| Mínimo de la empresa | `dominio.precios_empresa.margen_minimo` (`numeric(6,2)`, ≥ 0), en «Precios y moneda» | rige para todos los productos de esa empresa |
| Mínimo del producto | `dominio.productos.margen_minimo` (nulo = rige el de la empresa; `0` = mínimo real de 0 %) | pisa el de la empresa |

- **Efectivo** = el del producto si lo tiene, si no el de la empresa; sin ninguno no hay control.
- **Cuenta** (D13): queda bajo el mínimo si `precio neto sin IVA < round(costo × (1 + mínimo/100), 2)`. El precio es el de la empresa (propio
  o por regla) y el costo se pasa a pesos con el mismo dólar; lo calcula `private.margen_calculo` por conjuntos, que replica la lógica de
  `private.precio_neto_empresa` y `private.a_pesos_producto`. La comparación es exacta y la ganancia que muestra el aviso
  se redondea a 2 decimales: en el límite puede verse «ganancia 30 %» con «mínimo 30 %» y aun así estar apenas bajo el mínimo. Costo nulo o `0`
  no se evalúa. No resta comisión de canal ni `costos_adicionales_canal`.
- **Quién**: el de la empresa lo edita quien tiene `empresas` = edición (solo Administrador); el del producto, `productos` = edición. El
  aviso y la confirmación solo los ve quien tiene `rentabilidad` (compuerta en el servidor).
- **Aviso**: al guardar, si el cambio deja un precio bajo el mínimo, el panel pide confirmación («Queda bajo el margen mínimo») con las
  empresas afectadas; en la regla de empresa y en la actualización masiva muestra la **cantidad** de productos. Confirmar manda
  `p_confirmo_bajo_minimo`. **Nunca bloquea** y las RPC de guardado no devuelven indicador: la interfaz consulta antes
  `previsualizar_margen_minimo`, `previsualizar_margen_minimo_regla`, `previsualizar_margen_minimo_precio_propio` o el campo `bajo_minimo` de `previsualizar_actualizacion_precios`.
- **Actividad**: `producto.precio_bajo_minimo` y `precios.bajo_minimo_lote` (no sensibles, sin importes). Los escriben triggers de
  restricción **diferidos** (evalúan el estado final de la transacción) y solo si la RPC puso la marca `margen.registrar`; la función del
  trigger captura cualquier excepción y emite un aviso: **un fallo del registro nunca revierte el guardado**. Las importaciones, los
  workers y el SQL directo no registran. Solo ve estos eventos quien tiene `rentabilidad` (`private.evento_actividad_visible`, usada por la
  política `registro_actividad_select` y por `exportar_actividad`).
- **Firmas** (una sola sobrecarga cada una): `crear_producto(…, p_margen_minimo, p_confirmo_bajo_minimo)`, `actualizar_producto(…,
  p_margen_minimo, p_cambiar_margen_minimo, p_confirmo_bajo_minimo)`, `guardar_regla_precio_empresa(…, p_margen_minimo,
  p_cambiar_margen_minimo, p_confirmo_bajo_minimo)`, `fijar_precio_propio(…, p_confirmo_bajo_minimo)` y
  `aplicar_actualizacion_precios(…, p_confirmo_bajo_minimo)`. Un llamador viejo (sin los parámetros nuevos) no borra el mínimo.
- **Valores**: menor que 10 000 con 2 decimales; fuera de rango `22023` (producto) o `23514` (regla de empresa).
- No se publica (ni la tienda ni `publico.*`), la planilla de importación no lo incluye y duplicar un producto copia su mínimo.
- **Límite conocido**: la importación por planilla no avisa ni registra productos que queden bajo el mínimo.

## Reportes del margen mínimo (F-PRE-32, MSF-1090)

Tres lugares muestran qué productos están fuera de margen. Todos se calculan con el mismo núcleo (`private.margen_calculo`) y exigen
`rentabilidad` ≥ lectura **en el servidor**: quien no la tiene no puede deducir costos ni con un filtro armado a mano (D19).

- **Precio con el que se evalúa (D23):** el precio neto vigente de la empresa (lista o precio propio, ya con la regla de la empresa), **sin**
  descuentos por cantidad ni por total: MSF-1132 y MSF-1078 todavía no guardan un precio final, así que no entran en la cuenta. Cuando lo
  hagan, el cálculo se actualiza en `margen_calculo` y en la vista de `analitica` (hoy son dos copias de la misma fórmula y un pgTAP las compara).
- **Listado de productos** (`public.v_productos_listado`, `security_invoker`): suma `empresas_bajo_minimo uuid[]` (empresas accesibles donde el
  producto queda bajo el mínimo), `ganancia_empresas jsonb` (`{empresa_id: ganancia % sobre el costo}`) y `minimo_visible boolean`. Más `filtro_bajo_minimo uuid[]`, solo para filtrar: el mismo dato calculado por conjuntos (`private.bajo_minimo_sesion()`, una pasada del núcleo) y unido con un `left join` que el planificador quita si la consulta no lo pide. Las otras son subconsultas
  escalares: si la consulta no las pide, no se calculan. La pantalla las pide solo con `rentabilidad`. Columna «Ganancia sobre el costo» con la marca
  «Bajo el mínimo»: con una empresa elegida muestra la de esa empresa; con «Todas» la **peor**. El filtro «Bajo el mínimo» es
  `minimo_visible = false OR filtro_bajo_minimo && {empresa}` (sin empresa: `<> '{}'`): sin permiso deja pasar todo, así el resultado y el
  contador no cambian. Reinicia la lista y, al cambiar la empresa activa, se vuelve a resolver para la empresa nueva (Principio VIII).
- **Rentabilidad de productos** (Superset): la vista `analitica.margen_producto_canal` suma `ganancia_costo_pct`, `margen_minimo` y `bajo_minimo`
  con su propia conversión de dólar (el rol de Superset no ejecuta funciones de `private`); el dataset, el gráfico «Productos por canal» y el
  dashboard «Por producto» agregan la columna «Ganancia s/ costo», la marca y el filtro «Mínimo de margen». Compara todas las empresas y no depende
  de la empresa activa; el aislamiento es el de siempre (cláusula `rls` por `organizacion_id` del token, que ya exige la sección `rentabilidad`).
- **Alerta de Inicio** `margen_bajo_minimo` («N productos bajo el mínimo de margen»): por empresa, sección `rentabilidad`, enlace `/productos?bajo_minimo=1`
  (listado ya filtrado). La calcula `recalcular_alertas_inicio` por conjuntos con `private.margen_calculo` (una llamada por empresa); se ve
  solo con `rentabilidad` y la empresa accesible. Los `check` de `dominio.alertas_inicio` se ampliaron (tipo, enlace y
  `alertas_inicio_tipo_coherente`).
- **Rendimiento:** el pgTAP `margen_minimo_reportes.test.sql` mide con 50.000 productos: cálculo de la alerta con 50.000 productos < 5 s (el recálculo completo < 1 min), una página del
  listado con las columnas de margen < 2 s. El filtro completo se calcula por conjuntos (`private.bajo_minimo_sesion()`, una pasada del núcleo por
  empresa; el medido por fila tardaba 3 min): el límite del pgTAP es de 30 s. Los límites son absolutos medidos en el CI (no hay línea base del listado
  anterior en el pgTAP); el «20 % del listado actual» del plan queda cubierto por el test de plan que exige que el listado que no filtra no pague el
  cálculo por conjuntos.
- **Núcleo más rápido:** `20270708000000` separa en `margen_calculo` la rama «lista de productos» de la de «todos los activos» (una sola condición `or` hacía recorrer el catálogo en cada llamada: ~8 ms por producto con 50.000). Además `emp` pasa a `materialized` para que la cotización se calcule una vez por empresa y no por producto. El resultado no cambia. La vista de `analitica` omite los pares con precio neto ≤ 0 (su filtro previo); el núcleo los evalúa como «bajo el mínimo» (alerta y listado).
- **Activos e inactivos:** la alerta de Inicio cuenta solo productos activos (el núcleo sin lista evalúa los activos). El listado muestra el chip y el filtro «Bajo el mínimo» también para los inactivos cuando el filtro de estado los incluye (por defecto «Todos»), así que el listado al que lleva la alerta puede traer más filas que su cantidad. Es deliberado: la columna y el filtro dicen lo mismo para todo producto visible; para ver solo los activos se usa el filtro de estado.
- **Límites:** la ganancia no resta comisión ni costos adicionales del canal (igual que el aviso); un producto sin costo o sin mínimo no se evalúa.
- **Reversión (migración posterior):** borrar los avisos y el tipo (`delete from public.avisos_pendientes where tipo_aviso = 'alerta_margen_bajo_minimo'`;
  `delete from public.tipos_aviso where clave = 'alerta_margen_bajo_minimo'`) y `delete from dominio.alertas_inicio where tipo = 'margen_bajo_minimo'`;
  restaurar los tres `check` de `20270325000000` y `recalcular_alertas_inicio` de `20270707000300` (la de `20270614000200` perdería los avisos
  de campana); recrear `v_productos_listado` (definición de `20270610000100`) y la vista de `analitica` (definición de `20270616000600`);
  `private.margen_calculo` a la de `20270706000100`; `drop function private.minimo_visible()`, `private.empresas_bajo_minimo_de(uuid)`,
  `private.ganancias_por_empresa_de(uuid)` y `private.bajo_minimo_sesion()`.

## Reversión

Exportar antes los valores. Migración posterior: recrear las firmas anteriores de `crear_producto` y `actualizar_producto`, restaurar
los dos triggers a su tupla anterior, `drop function private.descuento_con_tope` y `drop column descuento_maximo`.

**Margen mínimo:** exportar antes `productos.margen_minimo` y `precios_empresa.margen_minimo`; recrear las cinco RPC con su firma
anterior, `exportar_actividad`, `tocar_precios_empresa`, `registrar_regla_precio_empresa` y los dos triggers de `productos` con sus
definiciones previas; restaurar la política `registro_actividad_select`; `drop` de los triggers diferidos y de las funciones
`private.evaluar_margen`, `margen_calculo`, `margen_de_sesion*` y `evento_actividad_visible`; quitar las dos columnas de
`exportacion_total_columnas` y de las tablas.

## Fuera de alcance

Topes por proveedor, generales o por
tienda. Avisar o registrar al importar por planilla.

> El campo «Descuento máximo» muestra la etiqueta siempre arriba, para que «Sin máximo» se vea con el campo vacío; la tarjeta va entre «Precio y costo» y «Variantes».
