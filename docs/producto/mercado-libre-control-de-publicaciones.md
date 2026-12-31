---
owner: producto
sources:
  - apps/web/src/pages/mercado-libre/control-publicaciones
---

# Control de publicaciones de Mercado Libre

> Detalle de ingeniería: [guía de referencia](../control-publicaciones.md).

## Para qué sirve

La pantalla **Control de publicaciones** reemplaza el Excel con el que se llevaba lo que se sube o se vincula en Mercado Libre. Cada publicación queda registrada con el producto, la cuenta, la acción (Subida o Vinculada), la cantidad, el estado, la fecha y la persona que la cargó. Funciona con carga manual: no depende de la integración con Mercado Libre.

«Suma stock» es solo una marca: **no modifica el stock**.

## Quién puede hacerlo

| Rol | Qué puede hacer |
|---|---|
| **Con edición en Mercado Libre** | Ver, registrar y editar publicaciones. |
| **Con lectura en Mercado Libre** | Ver el registro, sin botones de alta ni de edición. |
| **Sin acceso a Mercado Libre** | No ve el menú; si entra por la dirección ve «No tenés acceso a esta sección». |

## Dónde lo encontrás

En el menú de la izquierda: **Canales → Control de publicaciones**.

Así se ve la pantalla con las pestañas **Registro**, **Historial** y **Productividad**, el filtro de tienda y los filtros del Registro:

![Pantalla Control de publicaciones con el filtro de tienda, las pestañas Registro, Historial y Productividad y los filtros del Registro](img/mercado-libre-control-de-publicaciones/01-registro.png)

## Cómo registrar una publicación

![Pantalla Control de publicaciones con el botón Registrar publicación resaltado con el número 1](img/mercado-libre-control-de-publicaciones/02-boton-registrar.png)

1. Pulsá **+ Registrar publicación**.
2. Si hay más de una tienda, elegí **a cuál** pertenece.
3. Buscá el **producto** por nombre o SKU. La **cantidad** arranca en 1.
4. Opcional: pegá el **número o enlace** de la publicación. Se guarda sin parámetros ni credenciales del enlace y no puede repetirse en la misma cuenta («Esa publicación ya está registrada»). Si el enlace trae una `@` después de un `?` o un `#`, se rechaza con «La referencia no es válida: quitá lo que sigue a «?» o «#»»: pegá el enlace sin esa parte.
5. Elegí la **acción**, la **cuenta** (una existente o escribí una nueva), si **suma stock** y el **estado** (Revisar, Analizar, Publicar o Sumar).
6. Pulsá **Guardar**: aparece arriba del listado con la fecha de hoy y tu nombre.

![Diálogo Registrar publicación con la tienda, el producto, la cantidad, el número o enlace, Subida o Vinculada, la cuenta, Suma stock y el estado](img/mercado-libre-control-de-publicaciones/03-dialogo-registrar.png)

## Cómo editar

Pulsá **Editar** en la fila. La fecha y quién la cargó no cambian. Si otra persona editó la misma publicación mientras la tenías abierta, se avisa y hay que volver a abrirla: no se pisa su cambio.

## Historial de cambios

La pestaña **Historial** lista, de lo más reciente a lo más antiguo, **cuándo** pasó, **quién** lo hizo, **qué hizo** y **la publicación** (producto, cuenta y número). Cada alta queda como «Registró la publicación» o «Vinculó la publicación»; cada edición, como «Editó la publicación» o «Cambió el estado a «X»» (si el estado cambió, aunque cambien otros datos). Se filtra por **Persona**, **Cuenta**, **Período** y **Desde–hasta**, igual que el Registro, y carga más al llegar al final de la lista (o con **Cargar más**). Es de solo lectura: nadie puede modificar ni borrar una línea del historial.

![Pestaña Historial del control de publicaciones con los filtros por persona, cuenta y período](img/mercado-libre-control-de-publicaciones/04-historial.png)

## Productividad por persona

La pestaña **Productividad** muestra, por cada persona que cargó publicaciones, cuántas **cargó**, cuántas fueron **subidas** y cuántas **vinculadas**, cuántas están **pendientes de publicar** (estado «Publicar») y cuántas **unidades** suman. La barra de **Comparación** indica qué parte del total cargado le corresponde a cada persona: las barras suman 100 %. Se filtra por **Persona**, **Cuenta**, **Período** y **Desde–hasta** (no por estado). Si en el período no hay publicaciones se lee «Sin publicaciones en el período». Solo aparecen las personas que cargaron algo en ese filtro y las tiendas a las que tenés acceso.

![Pestaña Productividad del control de publicaciones con los filtros por persona, cuenta y período](img/mercado-libre-control-de-publicaciones/05-productividad.png)

## Exportar e importar el Excel

**Exportar** descarga en Excel todo lo que filtra el Registro (no solo la página que ves), con las columnas Fecha, Producto, SKU, Acción, Cuenta, Cantidad, Suma stock, Estado, N.º o enlace y Cargó. Queda registrada en Actividad con la cantidad de filas (un registro por tanda de hasta 1000), sin nombres de productos. Si cambiás de tienda mientras se exporta o se importa, la operación se corta y el archivo no se descarga. Un archivo exportado se puede volver a importar.

**Importar Excel** (con permiso de edición) carga la planilla que ya usabas. Elegís **una tienda** (el Excel no trae esa columna), subís el `.xlsx` (hasta 5 MB y 2000 filas) y antes de cargar nada ves una **vista previa**: cuántas filas entran, cuántas ya existen y cuáles tienen error y por qué (producto inexistente o repetido, persona no válida, fecha futura, cantidad inválida…). Al confirmar se cargan solo las válidas, con la fecha de la planilla y a nombre de la persona de la columna «Cargó» (si está vacía, la tuya); en el Historial queda «Importó la publicación». Volver a subir el mismo archivo no duplica nada. Podés descargar una plantilla de ejemplo. Hay un límite de 2000 filas importadas cada 10 minutos por persona.

## Qué cambia al cambiar de empresa

La lista (Registro e Historial) se acota a la tienda activa de la barra superior; con **Todas las tiendas** se suma la columna **Empresa**. La Productividad también se acota a la tienda activa y, con **Todas las tiendas**, suma las de todas tus tiendas por persona, sin columna Empresa. Si cambiás de empresa con el diálogo abierto, se cierra con un aviso y no se guarda nada.
