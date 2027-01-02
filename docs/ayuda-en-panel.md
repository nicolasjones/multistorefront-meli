---
owner: producto
sources:
  - infra/docs
  - apps/web/Dockerfile
  - apps/web/src/ayuda/contenidos
  - apps/web/src/ayuda/manual.ts
  - apps/web/src/ayuda/manualPorDestino.ts
  - apps/web/src/ayuda/resolverAyuda.ts
  - apps/web/src/ayuda/tipos.ts
  - apps/web/src/components/navegacion/destinosPanel.ts
  - apps/web/src/components/navegacion/PanelAyuda.tsx
  - apps/web/e2e/ayuda.e2e.ts
revisada: 2026-11-29
---

# Ayuda dentro del panel (MSF-385 · F-CFG-02)

> **Productos (MSF-1074):** la ayuda de Productos menciona la vista «Precios calculados» (márgenes por categoría).

El botón **Ayuda** (icono de signo de pregunta) de la barra superior, a la derecha de la campanita de notificaciones, abre un
panel lateral con una explicación breve de la pantalla en la que está la persona: el nombre de la pantalla, para qué sirve y los
pasos o consejos principales. Se cierra con «Cerrar» o con Escape y devuelve el foco al botón.

**La ayuda es contenido versionado en el repo.** No hay tabla, ni consultas, ni red: abrirla no lee datos de la empresa y no
depende de la empresa activa. Se revisa en el PR como cualquier otro texto. Ejemplo reciente: la ayuda de Consultas (`contenidos/canales.ts`) explica que un «Error reportado» puede venir sin contacto (MSF-1093) y la de Opiniones (`contenidos/canales.ts`) explica que cada opinión muestra sus fotos y las compras del cliente (solo en el panel) y que «Eliminar» borra la opinión con sus fotos (MSF-1095).

## Piezas

| Pieza | Dónde |
|---|---|
| Botón y panel lateral | `apps/web/src/components/navegacion/PanelAyuda.tsx` (usado en `EncabezadoPanel`) |
| Textos, un módulo por sección del menú | `apps/web/src/ayuda/contenidos/` |
| Tipos y topes de longitud | `apps/web/src/ayuda/tipos.ts` |
| Resolución ruta → ayuda | `apps/web/src/ayuda/resolverAyuda.ts` |
| Dirección del manual (UN solo lugar) | `apps/web/src/ayuda/manual.ts` (`VITE_MANUAL_URL`) |
| Pantalla → página del manual | `apps/web/src/ayuda/manualPorDestino.ts` |
| Criterio de coincidencia de rutas (compartido con las migas de pan) | `coincideRuta` en `apps/web/src/components/navegacion/destinosPanel.ts` |
| Tests | `ayuda/resolverAyuda.test.ts`, `ayuda/ayuda-contenidos.test.ts`, `ayuda/ayuda-cobertura.test.ts`, `ayuda/manual.test.ts`, `PanelAyuda.test.tsx`, `coincideRuta.test.ts` |
| E2E | `apps/web/e2e/ayuda.e2e.ts` |

## Cómo se elige la ayuda de una pantalla

1. Se buscan los destinos de `SECCIONES_PANEL` cuya ruta coincide con la ubicación (exacta, o por prefijo para subrutas como
   fichas y formularios; la raíz `/` solo coincide exacta).
2. Si coinciden varios (p. ej. `/stock` y `/stock/movimientos`) gana el **más específico** (la ruta más larga). Las migas de pan
   se quedan con el primero del menú y no cambiaron; para la ayuda sería engañoso mostrar la de «Stock» en «Movimientos».
3. Si la ruta no coincide con ningún destino, el panel dice «Esta pantalla todavía no tiene ayuda».

**Limitación heredada de las migas de pan:** la coincidencia por prefijo no exige separador, así que una ruta futura como
`/stockx` coincidiría con `/stock`. Hoy ninguna ruta real colisiona (`/organizacion` y `/organizaciones` se resuelven por
«gana la más larga»). Si se endurece, hacerlo en `coincideRuta`, un solo lugar, y revisar las migas.

## Cómo agregar la ayuda de una pantalla nueva

1. Agregá el destino a `SECCIONES_PANEL` (`destinosPanel.ts`) con su `id`.
2. En el módulo de su sección (`apps/web/src/ayuda/contenidos/<seccion>.ts`) agregá una entrada **con la clave igual al `id`**:
   `titulo` (igual a la etiqueta del menú), `resumen` y, si ayuda, `pasos`.
3. Escribí en castellano rioplatense (voseo), sin términos técnicos, y **solo lo que la pantalla hace hoy**: cada botón, pestaña
   o filtro que nombres tiene que existir con ese nombre. Si el permiso condiciona una acción, decilo.
4. Corré `pnpm --filter @platform/web test`.

## Enlace al manual de producto

Al pie de cada panel de ayuda hay un enlace **«Ver el manual completo de esta pantalla»**, que abre en una pestaña nueva la página del
manual de producto (`docs/producto/<pagina>.md`) que corresponde a esa pantalla. Si la pantalla no tiene página propia (administración de
la plataforma, reporte de inventario) o la ruta no coincide con ningún destino, el enlace dice **«Abrir el manual»** y lleva al índice
(la carpeta del manual). Hay un solo botón «?» en toda la aplicación, así que un solo cambio cubre todas las pantallas.

**La dirección del manual vive en un solo lugar: `apps/web/src/ayuda/manual.ts`.** Las pantallas nunca llevan una dirección; solo dicen
qué *página* les corresponde (`manualPorDestino.ts`, con nombres sin extensión como `catalogo-productos`). La dirección es una
**plantilla con `{pagina}`**; el índice del manual es todo lo que va antes de `{pagina}` (la carpeta del manual), sin configurarlo aparte:

- Por defecto: la plantilla `MANUAL_URL_POR_DEFECTO` de `manual.ts` (termina en `/producto/{pagina}/`), que apunta al sitio de documentación publicado
  (MkDocs Material, `infra/docs`; lo sirve Traefik con autenticación básica). El índice es esa misma dirección sin `{pagina}`. **El sitio se publica aparte**:
  una página nueva del manual no aparece ahí hasta que se vuelve a publicar el sitio y, mientras tanto, el enlace da 404.
- **Si el manual cambia de lugar** (dominio propio, otro sitio, o los archivos de GitHub: `…/docs/producto/{pagina}.md`), se define
  `VITE_MANUAL_URL` al construir la imagen (build-arg de `apps/web/Dockerfile`; documentada en `.env.example`), p. ej.
  `https://manual.ejemplo.com/ayuda/{pagina}/`, y todos los enlaces la siguen sin tocar ninguna pantalla. También se puede cambiar
  `MANUAL_URL_POR_DEFECTO` en `manual.ts`.
- Una plantilla inválida (que no empiece con `http(s)://` o no lleve `{pagina}` en la ruta, no en la consulta ni en el ancla) se descarta, se usa
  la de por defecto y se avisa en la consola: una variable mal puesta no puede generar un `javascript:` ni un enlace roto.

**Cómo se mantiene.** `manual.test.ts` falla si un destino del menú no figura en `MANUAL_POR_DESTINO` ni en `SIN_PAGINA_PROPIA`, si el mapa
nombra un destino que ya no existe, o si un valor del mapa no es un nombre de página (por ejemplo, una dirección). Que la página exista en
`docs/producto/` **no** lo puede comprobar el CI de `dokploy` (el manual vive en `main`): al agregar o renombrar una página hay que revisar el
mapa. Al agregar una pantalla nueva al menú, además de su ayuda se decide su página del manual (o se la declara sin página propia).

## La regla de cobertura

`ayuda-cobertura.test.ts` falla si a un destino del menú le falta su ayuda o si hay una entrada sin destino. Así el CI impide
dejar una pantalla sin ayuda y evita textos huérfanos tras renombrar un destino.

## Brevedad

`ayuda-contenidos.test.ts` verifica: el título coincide con la etiqueta del menú, el resumen y los pasos respetan los topes de
longitud (sin pasos repetidos) y que no aparezcan términos técnicos (RPC, API, RLS, etc.). Los topes viven **solo** en
`tipos.ts` (`AYUDA_MAX_*`): ahí se ajustan.

## Accesibilidad

El panel es un diálogo con nombre accesible (el título de la pantalla), se opera por teclado, tiene botón «Cerrar», cierra con
Escape y devuelve el foco al botón. `PanelAyuda.test.tsx` verifica el diálogo, el foco y axe; el ancho (320, 768 y 1440 px: el botón
y el panel caben en la pantalla y la página no desborda) lo verifica **solo el E2E** `ayuda.e2e.ts`, porque jsdom no tiene layout.

## Empresa activa: no aplica

La ayuda es la misma para todas las empresas y no consulta datos.

## Reversión

Quitar `<PanelAyuda />` de `EncabezadoPanel` oculta la función. No hay migraciones ni datos que revertir.

## Verificación de los textos

Los textos de ayuda se contrastaron contra el código de cada pantalla (botones, pestañas, filtros, permisos) con una verificación
independiente; las afirmaciones no respaldadas se corrigieron antes del PR. Si cambia una pantalla, revisá su ayuda.

La entrada de «Ingreso de mercadería» (`ayuda/contenidos/stock.ts`) se redacta en infinitivo y cubre el depósito
de destino, «Stock resultante» y «Últimos ingresos» (MSF-1108).

> Nota (lote 125, MSF-349): la pantalla «Cierre de caja» (`ventas-cierre-caja`) tiene entrada de ayuda contextual y apunta a la página del manual `ventas-cierre-caja`; la cobertura de ayuda por destino del menú la sigue verificando.

> Nota (MSF-1106): la ayuda de Stock suma la vista «Por categorías» y la explicación de «Reservado», la de Catálogo suma la vista «Por categoría» de Productos y el «Código web», y la de Ingreso de mercaderia suma «Compra a nombre de». La ayuda de Stock y de Movimientos usa los textos de la vista «Por categorías» en tabla (MSF-1107), en infinitivo. Detalle en [Stock: movimientos](producto/stock-movimientos.md) y [Catálogo, listado y categorías](producto/catalogo-listado-y-categorias.md).

> Nota (MSF-1127): la ayuda de «Control de publicaciones» (`control-publicaciones`, grupo Canales) suma desde MSF-1129 la pestaña «Historial» (quién hizo cada cambio y cuándo, de solo lectura) y apunta a la página del manual `mercado-libre-control-de-publicaciones`; desde MSF-1130 suma la pestaña «Productividad» y desde MSF-1131 los botones «Exportar» e «Importar Excel».

La ayuda de «Cotización» menciona la vista «Por proveedor» (tipos de dólar, su carga con vista previa y el dólar de cada proveedor); un paso de la ayuda no pasa de 140 caracteres. Detalle en `docs/cotizacion-por-proveedor.md`.

> Nota (MSF-1134): la ayuda de «Comprobantes» (`ventas-comprobantes`) aclara que un precio manual manda y que un descuento por cantidad (y desde MSF-1080, por monto) rige si es menor que el precio de la lista; el descuento por cantidad o por monto parte del precio de lista y no mira el precio propio de la tienda.

> Nota (MSF-1113): el paso de la ayuda de «Venta de mostrador» sobre cantidad y quitar suma el aviso de stock (líneas «Sin stock» o «Hay N» frenan «Cobrar»).

> Nota (MSF-1114): el paso de la ayuda de «Venta de mostrador» sobre los totales pasó a cambiar la cantidad o quitar la línea (los precios se ven con IVA y hay un solo total).

> Nota (MSF-1112): la ayuda de «Venta de mostrador» (`ventas-mostrador`) suma en sus pasos la búsqueda por nombre, código web o SKU además del escaneo (un paso de 131 caracteres, dentro del tope de 140).

> Nota (MSF-1089): la ayuda de Productos menciona el «Margen mínimo» junto al «Descuento máximo». Ver [Protección de margen](proteccion-margen.md).

> Nota (MSF-1102): la ayuda de Órdenes de compra explica en infinitivo cómo crear una orden sin proveedor, elegir «Pedido por» y definir el proveedor después. Detalle en [Órdenes de compra](ordenes-compra.md).
>
> Nota (MSF-1103): la ayuda de Ingreso de mercadería suma «Traer de una orden…» (cargar los productos de una orden emitida y dejarla recibida al registrar) y la de Órdenes de compra aclara que solo «Marcar como recibida» no mueve stock. Detalle en [Ingreso de mercadería](ingreso-de-mercaderia.md#ingreso-desde-una-orden-de-compra-f-prv-11-msf-1103).

> Nota (MSF-1105): la ayuda de Ingreso de mercadería suma «Subir Excel» (cargar las líneas desde la plantilla `sku`/`cantidad` y revisarlas antes de registrar). Detalle en [Ingreso de mercadería](ingreso-de-mercaderia.md#ingreso-por-excel-f-stk-22-msf-1105).

> Nota (MSF-1109): la ayuda de Productos indica en infinitivo cómo usar la vista «Por categoría» (elegir una categoría y marcar «Inactivos» o «Stock bajo», que incluye los sin stock). Detalle en [Catálogo, listado y categorías](producto/catalogo-listado-y-categorias.md).

> Nota (MSF-1127, fidelidad con el prototipo): la ayuda de «Control de publicaciones» nombra el «Código web», los filtros por período y fechas y la búsqueda por código web; sus pasos se redactan en infinitivo.

> Nota (MSF-1136): la ayuda de Productos suma el paso de la vista «Descuentos por cantidad» (tocar una casilla para cambiarla). Detalle en [Catálogo, listado y categorías](producto/catalogo-listado-y-categorias.md).

El paso de ayuda de Productos menciona el filtro «Bajo el mínimo» (solo con acceso a Rentabilidad).

> Nota (MSF-1082): la ayuda de «Presupuestos» (`ventas-presupuestos`) suma un paso: «Copiar» calcula con los descuentos de hoy y «Facturar» conserva los precios y el descuento del presupuesto aceptado. Detalle en [Precios](precios.md).
> Nota (MSF-1081): el último paso de la ayuda de «Comprobantes» (`ventas-comprobantes`) pasa a decir que rige el menor entre lista, cantidad, monto y promoción sin sumar, que sobre la tabla se ve el ahorro y que, si el descuento cambia al confirmar, hay que revisar el total (es el aviso «El descuento por el total de la compra cambió: revisá el total…»; el resumen conserva los de «Los precios cambiaron» y «El precio de la lista cambió»). Detalle en [Precios](precios.md).
> Nota (MSF-1080): la ayuda de «Comprobantes» (`ventas-comprobantes`) suma un paso sobre «Por monto −N %» (tramo por el total de la compra: rige el menor y avisa si cambia al confirmar) y aclara que un precio manual manda y que un descuento por cantidad o por monto rige si es menor que la lista; para respetar el tope de 5 pasos se unieron en uno «abrir el detalle» y «Nuevo comprobante». Detalle en [Precios](precios.md).
> Nota (MSF-1079): la ayuda de «Configuración de ventas» (`ventas-configuracion`) suma el paso de la pestaña «Descuentos por monto»: los tramos se guardan solos y solo los cambia el Administrador. Detalle en [Precios](precios.md).

> Nota (MSF-1122): la ayuda de Transportes (`apps/web/src/ayuda/contenidos/ventas.ts`) suma un paso sobre los envíos en moto: Cambio y Devolución, cierre de cada producto desde la etiqueta de Mercadería y el resumen por mensajero debajo de la tabla. Respeta el tope de 5 pasos de 140 caracteres.
