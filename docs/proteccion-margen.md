---
owner: tecnico
sources:
  - specs/MSF-1087-proteccion-margen
  - supabase/migrations/20270617000000_productos_descuento_maximo.sql
  - supabase/migrations/20270617000100_productos_rpc_descuento_maximo.sql
  - apps/web/src/components/productos/DescuentoMaximoProducto.tsx
revisada: 2026-12-31
---

# Protección de margen: descuento máximo por producto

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

## Reversión

Exportar antes los valores. Migración posterior: recrear las firmas anteriores de `crear_producto` y `actualizar_producto`, restaurar
los dos triggers a su tupla anterior, `drop function private.descuento_con_tope` y `drop column descuento_maximo`.

## Fuera de alcance

Margen mínimo (F-PRE-31, MSF-1089) y reportes (F-PRE-32, MSF-1090): sin requisitos hasta que el dueño los defina. Topes por
proveedor, generales o por tienda.

> El campo «Descuento máximo» muestra la etiqueta siempre arriba, para que «Sin máximo» se vea con el campo vacío; la tarjeta va entre «Precio y costo» y «Variantes».
