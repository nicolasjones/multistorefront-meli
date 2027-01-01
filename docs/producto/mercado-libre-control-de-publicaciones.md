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
| **Con edición en Mercado Libre** | Ver, registrar, editar, importar y exportar publicaciones. |
| **Con lectura en Mercado Libre** | Ver y exportar, sin botones de alta, edición ni importación. |
| **Sin acceso a Mercado Libre** | No ver el menú; al entrar por la dirección se lee «Sin permiso». |

Cambiar el **código web** desde esta pantalla requiere además permiso de edición en **Productos**.

## Dónde está

En el menú de la izquierda: **Canales → Control de publicaciones**.

La pantalla muestra el filtro de tienda, las vistas **Registro**, **Historial** y **Productividad** y los filtros **Persona**, **Cuenta**, **Período**, **Desde–hasta** y **Estado**:

![Pantalla Control de publicaciones con las vistas Registro, Historial y Productividad, los filtros y la tabla con el código web](img/mercado-libre-control-de-publicaciones/01-registro.png)

La tabla muestra **Fecha**, **Producto** (con SKU y número de la publicación), **Código web**, **Acción**, **Cuenta**, **Cant.**, **Suma stock**, **Estado** y **Cargó**. El buscador acepta producto, SKU, código web o publicación. El filtro **Persona** se conserva al cambiar de vista.

## Registrar una publicación

![Pantalla Control de publicaciones con el botón Registrar publicación resaltado con el número 1](img/mercado-libre-control-de-publicaciones/02-boton-registrar.png)

1. Pulsar **+ Registrar publicación** (disponible en las tres vistas).
2. Si hay más de una tienda, elegir **a cuál** pertenece.
3. Buscar el **producto** por nombre, SKU o código web. La **cantidad** arranca en 1.
4. Revisar el **código web**: es el del producto. Quien tiene permiso de edición en Productos puede cambiarlo; el cambio vale para todas las publicaciones de ese producto y queda registrado en Actividad. Si otra persona lo cambió mientras el diálogo estaba abierto, no se pisa y se avisa. Sin permiso en Productos se ve y no se puede cambiar.
5. Opcional: pegar el **número o enlace** de la publicación. Se guarda sin parámetros ni credenciales del enlace y no puede repetirse en la misma cuenta («Esa publicación ya está registrada»). Si el enlace trae una `@` después de un `?` o un `#`, se rechaza: hay que pegarlo sin esa parte.
6. Marcar la **acción**, la **cuenta** (una existente u **Otra cuenta** para escribir una nueva), si **suma stock** y el **estado** (Revisar, Analizar, Publicar o Sumar). La fecha y quién carga se guardan solos.
7. Pulsar **Guardar**: la publicación aparece arriba del listado.

![Diálogo Registrar publicación con el producto, el código web, la cantidad, el número o enlace, la acción, la cuenta, Suma stock y el estado](img/mercado-libre-control-de-publicaciones/03-dialogo-registrar.png)

## Editar

Pulsar **Editar** en la fila. La fecha y quién la cargó no cambian. Si otra persona editó la misma publicación mientras estaba abierta, se avisa y hay que volver a abrirla: no se pisa su cambio.

## Ver el historial de cambios

La vista **Historial** lista, de lo más reciente a lo más antiguo, **cuándo** pasó, **quién** lo hizo, **qué hizo** y **la publicación** (producto, cuenta y número). Cada alta queda como «Registró la publicación» o «Vinculó la publicación»; cada edición, como «Editó la publicación» o «Cambió el estado a «X»». Se filtra por **Persona**, **Cuenta**, **Período** y **Desde–hasta**, y carga más al llegar al final de la lista (o con **Cargar más**). Es de solo lectura: nadie puede modificar ni borrar una línea.

![Vista Historial del control de publicaciones con los filtros por persona, cuenta y período](img/mercado-libre-control-de-publicaciones/04-historial.png)

## Ver la productividad por persona

La vista **Productividad** muestra, por cada persona que cargó publicaciones, cuántas **cargó**, cuántas fueron **subidas** y cuántas **vinculadas**, cuántas están **pendientes de publicar** (estado «Publicar») y cuántas **unidades** suman. La barra de **Comparación** indica qué parte del total le corresponde a cada persona: las barras suman 100 %. Se filtra por **Persona**, **Cuenta**, **Período** y **Desde–hasta** (no por estado). Sin publicaciones en el período se lee «Sin publicaciones en el período».

![Vista Productividad del control de publicaciones con los filtros por persona, cuenta y período](img/mercado-libre-control-de-publicaciones/05-productividad.png)

## Exportar e importar el Excel

**Exportar** (si no hay filas, no descarga nada y lo avisa) descarga en Excel todas las publicaciones que cumplen los filtros a la vista (no solo las cargadas en pantalla), con las columnas Fecha, Producto, SKU, Código web, Acción, Cuenta, Cantidad, Suma stock, Estado, N.º o enlace y Cargó. Desde Historial o Productividad se descarga el mismo listado de publicaciones, sin Estado ni búsqueda. Queda registrado en Actividad con la cantidad de filas, sin nombres de productos. Al cambiar de tienda mientras se exporta o se importa, la operación se corta.

**Importar Excel** (con permiso de edición): elegir **una tienda**, subir el `.xlsx` (hasta 5 MB y 2000 filas) y revisar la **vista previa** antes de cargar: cuántas filas entran, cuántas ya existen y cuáles tienen error y por qué. Al confirmar se cargan solo las válidas, con la fecha de la planilla y a nombre de la persona de la columna «Cargó» (vacía: quien importa). La columna «Código web» de un archivo exportado se ignora al importar. Volver a subir el mismo archivo no duplica nada. Hay una plantilla de ejemplo y un límite de 2000 filas importadas cada 10 minutos por persona.

## Cambiar de empresa

La lista se acota a la tienda activa de la barra superior; con **Todas las tiendas** se suma la columna **Empresa**. La Productividad también se acota a la tienda activa y, con **Todas las tiendas**, suma las de todas las tiendas por persona. Si se cambia de empresa con el diálogo abierto, se cierra con un aviso y no se guarda nada.
