---
owner: producto
sources:
  - apps/web/src/pages/cotizacion
---

# Cargar la cotización del dólar

## Para qué sirve

Los productos cargados en dólares tienen su precio en pesos según la cotización del día. Una vez por día cargás cuánto vale el dólar, ves qué precios van a cambiar y confirmás. Así todas las tiendas pasan a los precios nuevos al mismo tiempo. Los productos cargados en pesos no se tocan.

## Quién puede hacerlo

Con los permisos que trae el sistema por defecto:

| Tarea | Quién |
|---|---|
| Cargar y confirmar la cotización | Administrador y Administración |
| Ver la cotización vigente y el historial | Operador, Mostrador y Consulta |
| Entrar a la pantalla | Depósito y Técnico no la ven |

El Administrador puede ajustar esto en [Usuarios y roles](usuarios-y-roles.md).

## Dónde lo encontrás

En el menú de la izquierda: **Administración → Cotización del dólar**.

![Pantalla Cotización del dólar con el valor vigente, la cantidad de productos en USD y el historial de cargas](img/cotizacion/01-cotizacion.png)

*Administración → Cotización del dólar: valor vigente arriba e historial de cargas debajo.*

## Qué ves en la pantalla

![Pantalla Cotización del dólar en la vista General: valor vigente, productos con precio en USD, configuración e historial de cargas](img/precios-dolar/01-vigente-historial.png)

*La vista General en pantalla ancha: a la izquierda lo vigente y la configuración; a la derecha el historial de cargas. En pantalla angosta quedan una debajo de otra.*

- **Vigente**: el valor del dólar con el que se calculan hoy los precios, quién lo cargó y cuándo («Cargada hoy 09:40 por…»).
- **Al día** o **Sin cargar hoy**: te dice si ya cargaste la cotización de hoy. Cuando falta, aparece además un aviso «Todavía no se cargó el dólar de hoy» con el valor que se sigue usando y un botón **Cargar ahora**.
- **Productos con precio en USD**: cuántos productos dependen del dólar.
- **Historial de cargas**: cada valor que se cargó, con **Fecha**, **Valor**, **Variación** respecto de la carga anterior, quién lo **Cargó** y qué pasó con los **Precios** («198 precios» recalculados, o «Sin cambios (< 1 %)»). Las más nuevas van primero; usá **Anterior** y **Siguiente** para recorrerlo. El historial no se puede editar ni borrar.

![Historial de cargas de la cotización con fecha, valor, variación, quién cargó y cantidad de precios recalculados](img/precios-dolar/05-historial.png)

*El historial de cargas: cada valor con su variación y los precios que se recalcularon.*

Por defecto la cotización es una sola para todo el negocio y no cambia según la empresa que tengas elegida arriba. Si el Administrador eligió una cotización por empresa, ver [Configuración de la cotización](#configuracion-de-la-cotizacion).

## Cotización por proveedor

![Pantalla Cotización del dólar con el selector General y Por proveedor resaltado con el número 1](img/precios-dolar/06-selector-vista.png)

Arriba de la pantalla (selector **General / Por proveedor**) elegí **Por proveedor** (**General** vuelve a la pantalla de siempre). Ahí el Administrador crea **tipos de dólar** con **+ Nuevo tipo de dólar** (nombre y cotización) y, en la tabla de proveedores, pulsa **Cambiar** para elegir la **moneda de costo** (Dólares o Pesos) y el **dólar que usa** el proveedor: **General**, uno de los tipos o un **Propio**. Un tipo que algún proveedor usa no se puede desactivar ni eliminar; uno con historial se desactiva pero no se elimina. Si el cambio mueve mucho el dólar del proveedor, el sistema pide confirmar. Con permiso de lectura ves los tipos y proveedores sin botones.

![Pantalla Cotización del dólar con la vista Por proveedor resaltada: tipos de dólar y tabla de proveedores con su moneda de costo, dólar que usan, cotización y productos](img/precios-dolar/07-por-proveedor.png)

Al final de la vista está el **Historial de cargas** con el tipo de dólar de cada carga (General, un tipo o el Propio de un proveedor), su variación y cuántos costos o precios alcanzó:

![Historial de cargas de la vista Por proveedor con una columna del tipo de dólar: General, Dólar mayorista y Propio de un proveedor](img/precios-dolar/08-por-proveedor-abajo.png)

El botón **+ Nuevo tipo de dólar** abre el alta en línea (nombre y cotización, con **Crear** y **Cancelar**):

![Tarjeta Tipos de dólar con el alta en línea abierta: campos Nombre y Cotización y los botones Crear y Cancelar](img/precios-dolar/09-nuevo-tipo-de-dolar.png)

**Cambiar** abre el cuadro del proveedor, con la moneda de costo, el dólar que usa y la vista previa de costos y precios de venta:

![Cuadro de moneda y dólar de un proveedor con la moneda de costo, el dólar que usa y la vista previa de costo y venta hoy y nuevos](img/precios-dolar/10-cambiar-dolar-del-proveedor.png)

Para cambiar el valor de uno o varios tipos, editá su campo: aparece «N cambio(s) sin guardar» y se habilita **Guardar cotizaciones** (**Descartar** deja todo como estaba). Antes de guardar ves el impacto por tipo (cuántos proveedores y productos en dólares alcanza) y, si algún valor se mueve más de lo configurado, el sistema te pide confirmar la variación inusual. Si otra persona cambió el mismo tipo mientras editabas, te avisa y no pisa su valor. Con la moneda **Dólares**, el cuadro del proveedor muestra además una **vista previa** de cómo cambian los costos y los precios de venta de una muestra de sus productos (los costos, solo con acceso a Rentabilidad); con **Pesos** no hay vista previa, porque no se usa ningún dólar. En la tarjeta **Tipos de dólar**, las cotizaciones que no se editan ahí (la General, las de tipos desactivados y todas con permiso de lectura) se ven como campos de solo lectura. Más abajo, el **Historial de cargas** muestra cada carga con su tipo de dólar: filtrá por **Todos**, **General**, un tipo o **Propio**, buscá por nombre y usá **Cargar más** para ver las anteriores. La elección que guardás **ya se usa**: el sistema calcula con ella los costos y los precios de los productos en dólares de ese proveedor.

**Esa elección se aplica a los precios**: el costo, el margen y el precio de venta de un producto en dólares se calculan con el dólar de su proveedor (el tipo o el valor propio que elegiste) y, si el proveedor usa el General o está en pesos, con el dólar General. Costo y precio de un mismo producto siempre usan el mismo dólar. Al cambiar un tipo, los precios cambian al instante; las ventas ya confirmadas conservan la cotización con la que se vendieron.

## Configuración de la cotización

Debajo de la tarjeta **Vigente** está la tarjeta **Configuración**. Ahí el Administrador decide cómo se usa el dólar. Si entrás solo con permiso de lectura, ves los valores pero no podés cambiarlos.

Hasta ahora estos valores eran fijos. Si no cambiás nada, el sistema se comporta igual que antes:

| Campo | Qué decide | Valor de arranque |
|---|---|---|
| **Alcance** | **Una para todo el sistema** o **Una por empresa** | Una para todo el sistema |
| **Redondeo del precio en pesos** | A cuánto se redondean los precios nuevos que ves en «Qué va a cambiar» (sin redondeo, $ 10, $ 50 o $ 100) | Al $ 10 más cercano (opciones: sin redondeo, $ 10, $ 50 o $ 100) |
| **Umbral para recalcular** | Si el dólar varía menos que este porcentaje, se anota el valor pero no se tocan los precios | 1 % |
| **Aviso en Inicio** | Muestra la alerta cuando no se cargó el dólar de hoy | Activo |

Este redondeo es el del recálculo del dólar. El redondeo del ajuste de cada tienda se sigue eligiendo en su pestaña **Precios y moneda** y no cambia.

### Cambiar los valores

1. Entrá a **Administración → Cotización del dólar**.
2. En **Configuración**, cambiá el redondeo, el umbral o el interruptor **Aviso en Inicio**.
3. Hacé clic en **Guardar configuración**. Vas a ver «Configuración guardada» y la próxima carga ya usa los valores nuevos.

El umbral tiene que ser un número mayor o igual que 0 y **menor que el porcentaje de «variación inusual»** (15 % de arranque; ese porcentaje hoy no se edita desde la pantalla): si no, ves un mensaje y no se guarda nada. Con el aviso apagado, no aparece la alerta de «dólar sin cargar» ni en Inicio ni en esta pantalla; al volver a encenderlo, vuelve.

### Pasar de una cotización general a una por empresa

1. En **Alcance**, elegí **Una por empresa** y confirmá el cambio.
2. Antes de aplicar, ves una vista previa por empresa con cuántos precios cambian. Al principio cada empresa arranca con el valor vigente, así que no cambia ninguno.
3. Si estás de acuerdo, confirmá. Si no, cancelá: todo queda igual.

Con **Una por empresa**, cada empresa carga su propio dólar y los productos en dólares usan el de su empresa. La carga, el historial y el aviso son los de la empresa que tengas elegida arriba; si elegiste **Todas mis empresas**, la pantalla te pide que elijas una. Al cambiar de empresa se recarga todo.

Para volver a **Una para todo el sistema** hacés lo mismo: la vista previa muestra, por empresa, cuántos precios pasan a usar el valor general, y no se aplica hasta que confirmes.

En la pestaña **Precios y moneda** de cada empresa, **Cotización que usa** dice «La de <empresa>» o «La general del sistema» según este alcance.

Otra organización no ve ninguno de estos cambios.

## Cargar la cotización del día

1. Entrá a **Administración → Cotización del dólar**.
2. Hacé clic en **Cargar cotización** (o en **Cargar ahora**, en el aviso).

![Pantalla Cotización del dólar con el botón Cargar cotización resaltado con el número 1](img/precios-dolar/02-boton-cargar.png)

*Paso 2: **Cargar cotización** está arriba a la derecha.*

Debajo del campo puede aparecer una **cotización sugerida**: el dólar oficial del día que el sistema consulta en una fuente pública.

- **Con la fuente disponible** ves, por ejemplo, «Sugerida: $ 1.405,50 por USD · DolarApi (dólar oficial, venta) · actualizada el 10/11/2026» y el botón **Usar este valor**.
- **Usar este valor** solo completa el campo. No carga la cotización ni cambia precios: podés corregirla o escribir otro valor y seguir con los pasos de siempre.
- **Si la fuente no responde** ves «No pudimos consultar la cotización sugerida. Cargá el valor a mano.» y la carga manual funciona igual.

La sugerencia es el **dólar oficial, precio de venta**, y es la misma para todas las empresas: no cambia según la empresa activa. Se consulta cada vez que abrís el cuadro y no queda guardada.

3. En **Dólar del día (pesos por dólar)** escribí el valor. Sirven los formatos «1490», «1490,50» o «1.490,5». Si usaste la sugerencia, el campo ya viene completo. Debajo ves el valor **Anterior** y la **Variación**.

![Cuadro Cargar dólar del día con el valor 1600 escrito, el valor anterior y la variación](img/precios-dolar/03-formulario-valor.png)

*Paso 3: el valor escrito y, debajo, la comparación con el anterior.*

4. Si la variación supera el 15 % (el valor de confirmación de la configuración), aparece «Variación inusual». Es solo un aviso: revisá que el valor esté bien escrito y seguí.

![Cuadro Cargar dólar del día con un valor 1850 y el aviso amarillo Variación inusual](img/precios-dolar/04-variacion-inusual.png)

*Paso 4: si el valor se aleja más del 15 % del anterior, aparece el aviso amarillo.*

5. Hacé clic en **Cargar dólar**. Todavía no cambió ningún precio.
6. Se abre el paso siguiente con **Qué va a cambiar**: un cuadro por empresa con la cantidad de precios que se modifican y una muestra de productos con «<Empresa> hoy» y «Nuevo». Los precios se redondean según el **Redondeo del precio en pesos** configurado (sin redondeo, $ 10, $ 50 o $ 100; al principio, $ 10).
7. Si estás de acuerdo, hacé clic en **Aplicar y recalcular**. Vas a ver «Cotización aplicada · N precios recalculados». Si no, hacé clic en **Cancelar**: se descarta lo que cargaste y todo queda como estaba.

### Cuando el cambio es muy chico

Si el dólar varió menos del umbral configurado (1 % de arranque) respecto del valor vigente, el sistema no recalcula precios: avisa «Sin recálculo» y el botón dice **Registrar cotización**. El valor queda anotado en el historial, pero los precios siguen igual.

## Cuándo se recalculan los precios en pesos

- Solo cuando confirmás con **Aplicar y recalcular**. Hasta entonces rigen los precios del último dólar confirmado.
- Con la cotización general, se recalculan todas las tiendas juntas. Con una cotización por empresa, solo cambian los precios en dólares de la empresa que cargó su valor.
- Si no confirmás en un día, la cotización cargada vence y hay que volver a cargarla.
- Los productos en pesos no cambian con el dólar.

## Preguntas frecuentes

**¿Me equivoqué al escribir el valor, qué hago?** Si todavía no confirmaste, hacé clic en **Cancelar** y cargalo de nuevo. Si ya aplicaste, cargá la cotización correcta: queda en el historial y se recalcula otra vez.

**¿Por qué mis precios en pesos no cambiaron?** Puede ser que el dólar haya variado menos que el umbral de la **Configuración**, o que todavía no hayas hecho clic en **Aplicar y recalcular**.

**¿Qué pasa con las tiendas online?** Muestran el precio nuevo en cuanto confirmás.

**¿De dónde sale la cotización sugerida?** Del dólar oficial (precio de venta) que publica una fuente pública. No es el blue ni el MEP: si necesitás otro valor, escribilo a mano.

**¿La sugerencia cambia según la empresa?** No: es el mismo valor para todas las empresas. Lo que puede cambiar según la configuración es con qué valor se carga y a qué empresa aplica.

**¿La sugerencia carga sola la cotización?** No. Solo completa el campo; nada cambia hasta que confirmás, igual que cuando la escribís a mano.

## Si algo no sale

| Mensaje | Qué significa y qué hacer |
|---|---|
| **Ingresá un valor válido, por ejemplo 1490 o 1490,50.** | El valor está vacío, es cero o tiene letras. Corregilo. |
| **La cotización cargada venció; volvé a cargarla.** | Pasó demasiado tiempo desde que la cargaste sin confirmarla. Cargala de nuevo. |
| **Tu rol no puede cargar la cotización del dólar.** | Pedile al Administrador que te dé el permiso, o pedile que la cargue. |
| **No pudimos cargar / confirmar la cotización. Intentá de nuevo.** | Falló la conexión. Probá otra vez. |
| **No pudimos calcular qué va a cambiar.** | Usá el botón **Reintentar** del paso de vista previa. |
| **No pudimos consultar la cotización sugerida. Cargá el valor a mano.** | La fuente pública no respondió. Escribí el valor vos; la carga funciona igual. |

Ver también: [Precio propio y simulador](precios-e-iva.md#precio-propio-de-un-producto-en-una-empresa), [Precios e IVA](precios-e-iva.md) y [Productos y categorías](catalogo-productos.md).

### Si el valor cambia mucho (variación inusual)

Si el valor que cargaste se aleja más del porcentaje de variación inusual (15 % de arranque) de la cotización con la que se calculan hoy los precios, el sistema te lo avisa y **exige que lo confirmes de forma explícita** al aplicar; sin esa confirmación no cambia nada (esto vale también si la carga llega desde otro sistema). La confirmación es sobre el porcentaje que viste: si otra persona cambió el dólar mientras revisabas, ves «El dólar cambió mientras revisabas: revisá de nuevo» y se recalcula la vista previa. El umbral y la variación se miden siempre contra la cotización **aplicada** (la de los precios), no contra la última que cargaste: varias cargas chicas seguidas no dejan los precios atrasados sin aviso.

### Precios propios

Cada cambio de un precio propio (quién, de cuánto a cuánto y cuándo) queda guardado en un historial que no se puede modificar ni borrar, y lo ve quien tiene acceso a Productos.

### Por qué el historial puede mostrar otro porcentaje

La variación que ves al confirmar se mide contra la cotización que usan hoy los precios. En el historial, cada fila muestra la variación contra la carga anterior. Si la última carga quedó bajo el umbral (se anotó pero no cambió precios), los dos números pueden diferir: por ejemplo, con precios en 1.000, una carga anotada en 1.040 y una nueva de 1.151, al confirmar ves +15,1 % y el historial muestra +10,67 %.
