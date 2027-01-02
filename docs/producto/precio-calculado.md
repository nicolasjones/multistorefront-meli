---
owner: producto
sources:
  - apps/web/src/components/precios/PrecioCostoBloque.tsx
  - apps/web/src/components/productos/VistaPreciosCalculados.tsx
---

# Precio calculado desde el costo

> Detalle de ingeniería: [guía de referencia](../precio-calculado.md).

## Para qué sirve

En la ficha de un producto podés cargar cuánto te cuesta y cuánto querés ganar, y el **precio de venta se completa solo**. El sistema hace la cuenta con el dólar de tu proveedor, el descuento de compra y los gastos adicionales que cargues. Si preferís fijar el precio vos, marcá «Prefiero poner el precio yo» y todo sigue como siempre.

## Quién puede hacerlo

Solo quien tiene acceso a **Rentabilidad** con permiso de edición (hoy, el Administrador). Quien no lo tiene ve el precio, pero no la tarjeta de costo ni los márgenes.

## Cómo se carga

1. Abrí la ficha del producto (o «Nuevo producto»). En «Precio y costo» desmarcá «Prefiero poner el precio yo».
2. Elegí la moneda del costo (Dólares o Pesos) y escribí el **costo original**.
3. Si corresponde, cargá el **descuento de compra** (%) y los **gastos adicionales** (en pesos).
4. Escribí el **margen de rentabilidad** (%). Si lo dejás vacío rige el de la categoría del producto.
5. Mirá «Precio de venta (sin IVA)»: lo calcula el sistema y debajo dice con qué datos. Pulsá «Guardar cambios».

Ejemplo: costo US$ 13,31, dólar $ 1.510 y margen 45 % dan US$ 19,30 (el precio se guarda en dólares con 2 decimales), o sea $ 29.143 al dólar de hoy.

Si el producto no tiene margen propio ni de categoría, el sistema avisa «Cargá un margen en el producto o en su categoría» y no lo guarda como calculado.

## Margen por categoría

En Productos, vista **Precios calculados**, cargá el margen de cada categoría; lo heredan sus subcategorías y los productos que no tengan margen propio. Cargar un margen **no cambia ningún precio** por sí solo.

## Qué pasa con los productos que ya tenías

Todos quedan «a mano»: ningún precio cambia al activar esta función. Un producto calculado no acepta otro precio desde otra pantalla: para cambiarlo, cambiá su costo o su margen.

## Simular un aumento o una baja de costos

En la vista **Precios calculados** elegí **A quién** (todos los productos, un proveedor o una categoría), escribí el **Cambio del costo** en % (negativo baja el costo) y pulsá **Simular**. Ves la tabla **Revisar antes de aplicar** con el costo y el precio de hoy y el nuevo de cada producto, y si es calculado o a mano. **No se cambia nada hasta que aceptes.**

- Los productos **a mano** cambian su costo; su precio no se mueve.
- Un producto calculado que no se puede calcular (por ejemplo, sin margen) aparece con «No se puede calcular» y su motivo; no impide aplicar los demás.
- Con **0 %** ves solo los productos calculados cuyo precio quedó desactualizado (por un cambio de dólar o de margen): es la forma de publicar ese cambio.
- **Aplicar N precios** pide una confirmación y se aplica todo junto o nada. Si algo cambió mientras mirabas (un costo, el dólar o un margen), no se aplica nada y te pide simular de nuevo.
- Hasta 5.000 productos por vez: si hay más, elegí un proveedor o una categoría.
- Cada cambio de costo y de precio queda en el historial con su origen («Simulación» o «Recálculo») y quién lo aplicó.
