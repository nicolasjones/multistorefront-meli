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
4. Pulsá **Aplicar N precios** y confirmá (aplicar exige permiso de edición en Rentabilidad; con solo lectura podés simular pero no aplicar). Si la conexión se corta, volvé a pulsar **Aplicar**: no se duplica el cambio. Hasta 200 productos se aplican todo junto o nada; con más, se aplican en tandas de 200 (cada tanda es todo o nada y cada una queda como un lote en Actividad) y, si una falla, las anteriores quedan aplicadas: el aviso dice cuántos productos se aplicaron y no hay que simular otra vez el aumento sobre esos. Si alguien cambió un producto mientras revisabas, no se aplica y te pide simular de nuevo.

Con un cambio de **0 %** la simulación lista solo los precios calculados **desactualizados** (por ejemplo, después de mover un dólar o un margen): es el recálculo. Se pueden revisar hasta 1.500 productos por vez (se aplican en tandas de 200, con el avance a la vista; si una falla podés reintentar esa tanda); si hay más, acotá el alcance. Cada cambio queda registrado con su origen (Simulación o Recálculo) y quién lo hizo.

## Importar la lista del proveedor

En Productos, vista **Precios calculados**, pestaña **Importar lista**: cargás los costos nuevos desde el Excel (.xlsx) o el CSV que te manda el proveedor. Requiere que «Actualizar precios» esté activado y permiso de edición en Rentabilidad para aplicar.

1. Pulsá **Descargar modelo** para ver las columnas: código del proveedor (o SKU), costo y moneda (opcional). Tu archivo puede traer más columnas; solo se leen esas. Hasta 1.500 filas y 2 MB; se leen los valores, nunca las fórmulas (si el archivo tiene fórmulas, pegalas como valores).
2. Pulsá **Elegir Excel**. Ves **Fila**, **Código**, **Costo leído** y **Resultado**: las filas correctas y las que fallan, cada una con su motivo (producto no encontrado, costo inválido, moneda distinta de la del producto, código repetido, fila vacía). Con **Descargar las que fallan** bajás un CSV para corregirlas. Lo que falla no impide cargar las demás.
3. Pulsá **Continuar con las correctas**: en **Revisar antes de aplicar** ves el costo y el precio de hoy y cómo quedarían. Los productos **a mano** cambian su costo pero no su precio.
4. Pulsá **Aplicar N precios** y confirmá. Hasta 200 productos se aplican todo junto o nada; con más, en tandas de 200.

Nada se guarda hasta que confirmás. El archivo no se guarda en ningún lado.

## Historial de costos y precios

En la pestaña **Historial** ves, del más reciente al más antiguo, cada cambio de costo y de precio: la fecha, el producto, el proveedor, qué cambió (valor anterior → nuevo), el origen (Ficha, Simulación, Recálculo o Excel) y quién lo hizo. Filtrás por **Proveedor** y buscás por producto; se cargan de a poco con **Cargar más**. El historial no se puede modificar ni borrar, y solo lo ve quien tiene acceso a Rentabilidad.

## Qué pasa con los productos que ya tenías

Todos quedan «a mano»: ningún precio cambia al activar esta función. Un producto calculado no acepta otro precio desde otra pantalla: para cambiarlo, cambiá su costo o su margen.
