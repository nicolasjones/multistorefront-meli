---
owner: producto
sources:
  - apps/web/src/components/precios/PrecioCostoBloque.tsx
  - apps/web/src/components/productos/VistaPreciosCalculados.tsx
  - apps/web/src/components/productos/SimularCostos.tsx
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

## Simular un aumento o una baja de costos

En Productos, vista **Precios calculados**, pestaña **Simular aumento**: elegís a quién (todos los productos, un proveedor o una categoría) y cuánto cambia el costo (%; negativo para bajar). Requiere que «Actualizar precios» esté activado y permiso de edición de productos en todas las tiendas.

1. Elegí **A quién** (todos, un proveedor o una categoría) y escribí el **Cambio del costo**. Pulsá **Simular**: no cambia nada todavía.
2. En **Revisar antes de aplicar** ves, por producto, el costo y el precio de hoy y cómo quedarían, y el modo (**Calculado** o **A mano**).
3. Los productos **a mano** cambian su costo pero **no su precio**. Si un producto calculado no se puede calcular (por ejemplo, sin margen), la fila dice «No se puede calcular: …» y no se aplica; las demás sí.
4. Pulsá **Aplicar N precios** y confirmá (aplicar exige permiso de edición en Rentabilidad; con solo lectura podés simular pero no aplicar). Si la conexión se corta, volvé a pulsar **Aplicar**: no se duplica el cambio. Hasta 500 productos se aplican todo junto o nada; con más, se aplican en tandas de 500 (cada tanda es todo o nada y cada una queda como un lote en Actividad) y, si una falla, las anteriores quedan aplicadas: el aviso dice cuántos productos se aplicaron y no hay que simular otra vez el aumento sobre esos. Si alguien cambió un producto mientras revisabas, no se aplica y te pide simular de nuevo.

Con un cambio de **0 %** la simulación lista solo los precios calculados **desactualizados** (por ejemplo, después de mover un dólar o un margen): es el recálculo. Se pueden revisar hasta 5.000 productos por vez (se aplican en tandas de 500, con el avance a la vista; si una falla podés reintentar esa tanda); si hay más, acotá el alcance. Cada cambio queda registrado con su origen (Simulación o Recálculo) y quién lo hizo.

## Qué pasa con los productos que ya tenías

Todos quedan «a mano»: ningún precio cambia al activar esta función. Un producto calculado no acepta otro precio desde otra pantalla: para cambiarlo, cambiá su costo o su margen.
