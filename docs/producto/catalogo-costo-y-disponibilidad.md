---
owner: producto
sources:
  - specs/20261022-120000-catalogo-costo-y-disponibilidad
  - apps/web/e2e/catalogo-costo-disponibilidad.e2e.ts
  - apps/web/src/pages/productos/list.tsx
  - apps/web/src/lib/productosListado.ts
  - apps/web/src/components/productos/FormularioProducto.tsx
---

# Catálogo: costo y disponibilidad (MSF-179)

> **Precio calculado (MSF-1074):** el costo original, el descuento de compra, los gastos y el margen pueden fijar el precio de venta; ver [Precio calculado desde el costo](./precio-calculado.md).

**Épica:** MSF-179 · **Historias:** F-CAT-16 (costo, proveedor y escalas de precio), F-CAT-17 (disponibilidad) y
F-CAT-14 (código de barras buscable).
**Spec:** `specs/20261022-120000-catalogo-costo-y-disponibilidad/` (rama
`epic/MSF-179-catalogo-catalogo-costo-y-disponibilidad`, ya integrada en el código vigente).
**Construcción interna:** [Catálogo: costo y disponibilidad (técnico)](../tecnico/catalogo-costo-y-disponibilidad.md).

Completa el catálogo con lo que faltaba para vender y reponer: cada producto tiene una **disponibilidad**
clara, un **código de barras** que se busca con lector, el **costo** —que solo ve quien tiene acceso a
Rentabilidad— y, en la ficha, las **escalas de precio por cantidad** que define Precios.

## Qué resuelve

- Antes, el listado dejaba «Stock» y «Costo» en «—» y el buscador solo encontraba por nombre o SKU. No se
  podía saber de un vistazo si un producto se podía vender, cuánto costaba ni encontrarlo escaneando su código.
- Ahora la columna **Stock** muestra la disponibilidad (**Stock**, **Sin stock**, **A pedido** o **Stock
  entrante en breve**), el listado se filtra por disponibilidad y el buscador acepta un **EAN-13** escaneado.
- El **costo** se ve y se edita solo con acceso a **Rentabilidad**; el **proveedor** y su código siguen la
  regla de Proveedores (MSF-205). La ficha muestra y edita los **descuentos por cantidad** del producto (reemplazan a las escalas x1, x5, x10 y x50; ver [Precios](../precios.md)).

## Para quién

| Persona | Qué puede hacer |
|---|---|
| **Administrador/a** (con `rentabilidad`) | Ver y editar el costo en la ficha y ver la columna Costo en el listado; elegir proveedor y disponibilidad |
| **Administración** (con `rentabilidad` en lectura) | Ver el costo sin editarlo |
| **Operador/a** (con `productos` en edición) | Editar el producto, el proveedor, el código de barras y la disponibilidad; **no** ve el costo ni en la ficha ni en el listado |
| **Mostrador o depósito** | Escanear el código de barras en el listado para encontrar el producto al instante |
| **Quien no tiene acceso a Stock** | Ve la disponibilidad correcta sin ver cantidades |

El costo lo restringe la base por la sección `rentabilidad`: ocultar la columna es comodidad, no la
autorización (el Operador obtiene 0 filas de `dominio.producto_costos` aunque la pida a mano). El proveedor,
en cambio, quedó como lo entregó Proveedores y Productos (MSF-205): lo ve y elige quien edita productos;
restringirlo al Administrador quedó **fuera de alcance** (Decisión 1 de la spec).

## Cómo se usa

### Disponibilidad

La ficha y el alta tienen una sección **Disponibilidad** con cuatro estados:

| Estado | Cómo se obtiene |
|---|---|
| **Stock** | Calculado: el producto tiene unidades disponibles. |
| **Sin stock** | Calculado: no tiene unidades disponibles. |
| **A pedido** | Se elige a mano; manda sobre el calculado. |
| **Stock entrante en breve** | Se elige a mano; manda sobre el calculado. |

«Stock» y «Sin stock» se muestran como *calculado* y no se eligen. Con «Quitar la elección manual» el producto
vuelve a la etiqueta calculada. El listado muestra la etiqueta en la columna **Stock** y suma el filtro
**Disponibilidad** (Todos, Stock, Sin stock, A pedido, Stock entrante en breve), que se resuelve en el servidor. Quien además ve Stock tiene el chip «Stock bajo» (productos en o bajo el mínimo, sin llegar a cero), también resuelto en el servidor: [Listado y categorías](catalogo-listado-y-categorias.md).

> **Límite importante:** esta entrega **solo guarda y muestra la etiqueta**. Que un producto «A pedido» reserve
> o descuente stock al venderse es una regla de Stock y Ventas que llega con **MSF-292**. Hasta entonces, el
> texto de ayuda de «A pedido» no afirma nada sobre el stock («Se consigue bajo pedido.»), y el prototipo sí
> lo hacía: la diferencia quedó anotada en la spec (Decisión 2).

### Costo, proveedor y escalas de precio

- El **costo** se carga en el alta o la edición y se ve en la **columna Costo** del listado, con dos decimales.
  La columna solo existe para quien tiene lectura o edición en **Rentabilidad**; si no hay costo cargado, o la
  consulta de costos falla, muestra «—» (con un aviso en el segundo caso).
  Si el producto tiene un proveedor principal, su costo es el costo de ese proveedor: ver [Proveedores](proveedores.md).
- **Proveedor** y **Código del proveedor** se eligen en el formulario; un código sin proveedor se rechaza.
- La ficha muestra la tarjeta **Descuentos por cantidad** (F-PRE-27): una fila por concepto con **Desde unidades**,
  **Descuento** y **Precio c/u sin IVA** (calculado sobre el precio de lista). Con acceso a Rentabilidad avisa «Queda debajo del
  costo» cuando el precio c/u no supera el costo; sin ese acceso no hay ninguna pista del costo. Antes (F-CAT-16) mostraba
  los precios fijos x1, x5, x10 y x50 en solo lectura.

### Código de barras con lector

1. Poné el foco en el buscador del listado.
2. Escaneá el código (el lector teclea los 13 dígitos y envía Enter). La búsqueda sale al instante, sin la
   pausa de tipeo, y el campo queda listo para el siguiente escaneo.
3. Un texto de exactamente 13 dígitos busca por **coincidencia exacta** de código de barras en la
   organización; cualquier otro texto sigue buscando por nombre o SKU. Sin coincidencia: «No hay productos que
   coincidan».

El campo **Código de barras (EAN-13)** del alta y la edición acepta 13 dígitos, es único por organización y se
puede escanear («13 dígitos, o escanealo» / «Se puede escanear al armar un pedido o ingresar mercadería»). El
lector es el de teclado o USB; la cámara del teléfono quedó fuera de alcance.

## Matriz pantalla ↔ criterios

Las pantallas son las de Catálogo que ya existían; esta épica las amplía, no las rediseña. El detalle
pantalla por ítem (qué es de esta épica y qué queda fuera) está en `## Matriz pantalla↔criterios` de la spec.

| Pantalla | Qué suma esta épica | Criterio |
|---|---|---|
| **Productos · listado** (`/productos`) | Columna Costo (solo con Rentabilidad), columna Stock con la disponibilidad, filtro Disponibilidad y búsqueda por código de barras | FR-002, FR-009, FR-012, FR-013 |
| **Producto · edición** (`/productos/:id/edit`) | Sección Disponibilidad y tarjeta «Descuentos por cantidad» (antes «Precios por escala · sin IVA») | FR-004, FR-008 |
| **Producto · alta** (`/productos/create`) | Sección Disponibilidad | FR-008 |
| **Empresa activa** | No cambia estos datos: la disponibilidad, el costo y el código de barras son **de la organización**. La empresa activa solo ordena el filtro de tienda del listado (MSF-160) | FR-002, FR-009, FR-012 (sin efecto por empresa) |

## Empresa activa

La disponibilidad, el costo y el código de barras son datos **de la organización**: no cambian con la empresa
activa. Lo único que la empresa activa ordena en esta pantalla es el filtro de tienda del listado (MSF-160), que
acota qué productos se ven; al cambiarla se vuelve a consultar el listado y cada producto conserva su propia
etiqueta de disponibilidad y su costo. Los diálogos de esta épica (alta, edición, «Descartar cambios») no
guardan datos de empresa: la organización sale de la sesión.

## Cómo probarlo

Guía para probar la épica a mano hoy, sin pedirle código a nadie.

### Prerrequisitos

- **Entorno:** DEV, o local con `pnpm dev:supabase` y la web servida (`/productos`).
- **Dos usuarios en la misma organización:** uno con rol **Administrador** (tiene `rentabilidad`) y uno con rol
  **Operador** (edita `productos`, sin `rentabilidad`). Ver [Permisos por rol](../permisos-por-rol.md).
- **Datos a sembrar** (como hace el E2E, `apps/web/e2e/catalogo-costo-disponibilidad.e2e.ts`):
  - Producto A con costo cargado (p. ej. 12,50), un EAN-13 de 13 dígitos y existencias de 4 unidades.
  - Producto B con costo cargado y disponibilidad manual «A pedido», sin existencias.
- Un concepto de escala creado (por ejemplo «Caja»: 10 unidades, 10 %) para ver y cargar los descuentos por cantidad.

### Pasos

1. Ingresá como **Administrador** y abrí `/productos`. Tiene que verse la columna **Costo** (A muestra `12,50`) y la
   columna **Stock** con «Stock» para A y «A pedido» para B.
2. Ingresá como **Operador** y abrí `/productos`. Ambos productos se ven con su etiqueta de disponibilidad, pero
   **no hay columna Costo** ni el valor `12,50` en la página.
3. Como Operador, en el filtro **Disponibilidad** elegí «A pedido». Solo queda B; volvé a «Todos» y vuelven los dos.
4. Como Operador, en el buscador («Buscar por nombre, SKU o código de barras») pegá el EAN-13 de A y presioná
   Enter. La búsqueda sale al instante, queda solo A y el foco sigue en el buscador, listo para otro escaneo.
5. Escribí un texto que no sea de 13 dígitos (p. ej. parte del nombre): busca por nombre o SKU. Un EAN inexistente
   muestra «No hay productos que coincidan».
6. Abrí `/productos/:id/edit` de A como Administrador: en **Disponibilidad** elegí «Stock entrante en breve» y
   guardá; el listado lo muestra. Con «Quitar la elección manual» vuelve a la etiqueta calculada («Stock»).
7. En la misma ficha verificá la tarjeta **Descuentos por cantidad** (concepto, desde unidades, descuento y precio c/u) y que el campo **Código del proveedor** sin proveedor se rechaza.
8. En la ficha de A como Operador el campo de costo no aparece ni se puede consultar.

### Resultado esperado

- **Given** un Administrador y un Operador de la misma organización con productos con y sin costo,
  **when** cada uno abre el listado, **then** solo el Administrador ve el costo; ambos ven la disponibilidad
  (Stock, Sin stock, A pedido, Stock entrante en breve) y pueden filtrar por ella.
- **Given** un producto con código de barras, **when** se escanea (13 dígitos + Enter) en el buscador,
  **then** se muestra solo ese producto por coincidencia exacta.
- **Given** una elección manual de disponibilidad, **when** se quita, **then** el producto vuelve a «Stock» o
  «Sin stock» según sus existencias.

### Cómo automatizarlo

Existe el E2E `apps/web/e2e/catalogo-costo-disponibilidad.e2e.ts` (tarea T022 de la spec, rótulo
`[MSF-179:T022]`), que cubre los pasos 1 a 4 (costo Administrador vs Operador, disponibilidad, filtro y escaneo).
Todavía **no tiene el rótulo `[MSF-179:T022]` en el título del test** (el título actual es «el Administrador ve el costo y el Operador no; ambos ven la disponibilidad y escanean») y no se ejecutó en el entorno de la épica
(sin Docker). **Pendiente de automatizar:** pasos 6 a 8 (edición de disponibilidad, escalas de precio y costo
oculto en la ficha); dueño: Catálogo. Cubren esa base hoy los tests pgTAP `catalogo_disponibilidad`,
`catalogo_codigo_barras` y `catalogo_listado_codigo_barras`.

## Fuera de alcance y roadmap

| Tema | Estado |
|---|---|
| Reserva y descuento de stock de «A pedido» y «Stock entrante en breve» | MSF-292 (Stock · depósitos y reservas) |
| Depósitos, stock por depósito y reservado | MSF-292 |
| Cálculo, edición y margen de las escalas; tipo de cliente | Precios (MSF-114) |
| Columna Margen del listado | Ya se ve, solo con acceso a Rentabilidad: es una estimación `(precio de lista − costo) / precio de lista` en pesos, sin impuestos ni descuentos, y «—» si falta el precio o el costo; sale de la base con el mismo dólar que el precio, incluido el del proveedor si lo tiene (ver [Catálogo de productos](../catalogo.md)). Stock numérico y «Stock bajo»: Stock |
| Exportar e importar CSV | Ya se puede (solo el Administrador): ver [filtrar por compatible, importar y exportar planillas](catalogo-compatibilidad-y-planillas.md) |
| Edición masiva y variantes | Ya existen: ver [Catálogo de productos](../catalogo.md) y [variantes y relacionados](catalogo-variantes-y-relacionados.md). Cada variante tiene su propio código de barras |
| Restringir el proveedor al Administrador | Decisión abierta de MSF-205 |
| Lector por cámara | Fuera de alcance (el lector es de teclado/USB) |
| Rediseño del listado y de las pantallas | Fuera de alcance: se amplían las de MSF-456 y MSF-160 |

## Estado

Implementado y fusionado desde la rama `epic/MSF-179-catalogo-catalogo-costo-y-disponibilidad` (merge `a485805f`).
Depende de MSF-160 (listado y vista `v_productos_listado`) y MSF-205 (proveedores). El E2E de cierre está escrito pero **no se ejecutó** por falta de Docker en el entorno; se corre a
mano con `pnpm dev:supabase` (ver [Suite E2E](../e2e-app.md)).

## Para profundizar

- [Catálogo: costo y disponibilidad (técnico)](../tecnico/catalogo-costo-y-disponibilidad.md)
- [Catálogo de productos](../catalogo.md)
- [Stock: movimientos, historial, mínimo y sin negativos](../stock.md)
- [Permisos por rol](../permisos-por-rol.md)
- [Proveedores](../proveedores.md)

## Vaciar el costo (lote 38)

Si dejás el campo **Costo** vacío en la ficha y tenés edición en Rentabilidad, el costo se **borra** (antes quedaba el anterior y el mensaje decía igual «Producto guardado»). Borrar el costo no toca la historia de costos ni lo ya vendido. Sin permiso de costo, el campo no se ve y el costo nunca se toca. Técnico: `actualizar_producto(..., p_borrar_costo)`.

> Nota (MSF-1088): el alta y la edición de producto suman la tarjeta «Descuento por monto» con el campo opcional «Descuento máximo» (vacío = sin máximo; 0 % = no admite descuento). No cambia ningún precio actual; el resto de lo descripto acá no cambia. Detalle en [Protección de margen](../proteccion-margen.md).

> En el formulario, «Variantes» y «Productos relacionados» van a continuación de «Descuento por monto», que a su vez sigue a «Precio y costo» (como en la maqueta).

## Ancho de la tabla (MSF-1144)

A 1280 px o más la tabla de esta pantalla entra completa, sin desplazarla hacia los costados: no se quitó ninguna columna, dato ni acción. Las acciones de cada fila y los textos largos bajan de renglón y las celdas tienen menos aire lateral.

Con acceso a Rentabilidad, el listado de productos suma la columna «Ganancia sobre el costo» (con la marca «Bajo el mínimo») y el filtro «Bajo el mínimo»; sin ese acceso no aparecen. Detalle en [Protección de margen](../proteccion-margen.md).
