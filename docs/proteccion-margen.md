---
owner: tecnico
sources:
  - specs/MSF-1087-proteccion-margen
  - supabase/migrations/20270617000000_productos_descuento_maximo.sql
  - supabase/migrations/20270617000100_productos_rpc_descuento_maximo.sql
  - supabase/migrations/20270704000000_margen_minimo.sql
  - supabase/migrations/20270704000100_margen_minimo_calculo.sql
  - supabase/migrations/20270704000200_margen_minimo_actividad.sql
  - supabase/migrations/20270704000300_margen_minimo_rpc.sql
  - supabase/migrations/20270704000400_margen_minimo_previa.sql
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

## Reversión

Exportar antes los valores. Migración posterior: recrear las firmas anteriores de `crear_producto` y `actualizar_producto`, restaurar
los dos triggers a su tupla anterior, `drop function private.descuento_con_tope` y `drop column descuento_maximo`.

**Margen mínimo:** exportar antes `productos.margen_minimo` y `precios_empresa.margen_minimo`; recrear las cinco RPC con su firma
anterior, `exportar_actividad`, `tocar_precios_empresa`, `registrar_regla_precio_empresa` y los dos triggers de `productos` con sus
definiciones previas; restaurar la política `registro_actividad_select`; `drop` de los triggers diferidos y de las funciones
`private.evaluar_margen`, `margen_calculo`, `margen_de_sesion*` y `evento_actividad_visible`; quitar las dos columnas de
`exportacion_total_columnas` y de las tablas.

## Fuera de alcance

Reportes de margen (F-PRE-32, MSF-1090: columna, filtro «bajo el mínimo», alerta y Rentabilidad). Topes por proveedor, generales o por
tienda. Avisar o registrar al importar por planilla.

> El campo «Descuento máximo» muestra la etiqueta siempre arriba, para que «Sin máximo» se vea con el campo vacío; la tarjeta va entre «Precio y costo» y «Variantes».
