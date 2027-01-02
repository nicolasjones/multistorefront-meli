---
owner: producto
sources:
  - specs/20261017-120000-catalogo-alta-y-edicion
  - apps/web/src/pages/productos/create.tsx
  - apps/web/src/pages/productos/edit.tsx
  - apps/web/src/pages/productos/list.tsx
  - apps/web/src/components/productos/DialogoProducto.tsx
  - apps/web/src/components/productos/FormularioProducto.tsx
  - apps/web/src/lib/productos.ts
  - supabase/migrations/20261017120300_catalogo_sku_unico.sql
---

# Catálogo: alta y edición (MSF-456)

> **Precio calculado (MSF-1074):** con acceso de edición a Rentabilidad, el alta y la ficha ofrecen calcular el precio desde el costo; ver [Precio calculado desde el costo](./precio-calculado.md).

**Épica:** MSF-456 · **Historias:** F-CAT-02 (alta), F-CAT-03 (SKU único), F-CAT-04 (edición), F-CAT-05 (imágenes) y
F-CAT-06 (activo / inactivo).
**Spec:** `specs/20261017-120000-catalogo-alta-y-edicion/`.
**Construcción interna:** [Catálogo: alta y edición (técnico)](../tecnico/catalogo-alta-y-edicion.md). Referencia
completa por historia: [Catálogo de productos](../catalogo.md).

## Qué resuelve

El equipo puede cargar un producto nuevo con sus fotos, corregirlo, desactivarlo sin perderlo y reactivarlo. El
sistema impide repetir un SKU y todo queda en Actividad (sin mostrar costo ni precio).

## Para quién

| Persona | Qué puede hacer |
|---|---|
| Administrador | Todo lo del Operador, y además ve y edita el **costo** (acceso a Rentabilidad). |
| Operador (edita Productos) | Crear, editar, subir fotos y activar/desactivar. **No ve** el campo costo. |
| Consulta (solo lectura) | Ve la grilla, la ficha y las fotos; no puede guardar, subir, quitar ni cambiar el estado. |

## Cómo se usa

- **Alta** (`/productos/create`, botón «Nuevo producto»): nombre y precio de lista (> 0, sin IVA, en USD o ARS)
  son obligatorios; descripción, «Compatible con» (lista de valores libres) y SKU son opcionales. No hay «Stock
  inicial». «Precio en pesos» figura como «No disponible» hasta que Precios lo entregue. El producto nace
  **activo**.
- **SKU único:** no puede repetirse dentro de la organización, sin distinguir mayúsculas ni espacios en los
  extremos (otra organización sí puede repetirlo). Si se deja vacío, el sistema asigna uno con formato
  `PRD-XXXXXXXX`.
- **Edición** (`/productos/:id/edit`): se corrigen nombre, descripción, SKU, «Compatible con», moneda y precio. Si
  otra persona guardó antes, se avisa del conflicto y no se pisa su cambio.
- **Fotos:** hasta 4 por producto, JPG, PNG o WebP de hasta 15 MB; se optimizan solas al elegirlas (WebP, lado largo de hasta 1600 px, típicamente mucho más livianas) y el resultado debe pesar hasta 2 MB; la primera es la principal. Se suben al guardar.
  Mientras se optimizan las fotos recién elegidas el botón Guardar queda deshabilitado, para que el guardado no las deje afuera.
- **Proveedores en la ficha:** al editar un producto aparece el bloque de proveedores del producto ([Proveedores](proveedores.md)). Si un proveedor tiene otro costo, cambiar el proveedor principal modifica el costo del producto y exige edición en Rentabilidad; no se puede cambiar el proveedor principal y el costo a la vez en ese caso (se guarda primero el proveedor y después el costo).
- **Estado:** Activar/Desactivar desde la fila de la grilla `/productos` (nombre, SKU y estado) o desde la ficha.
  Un producto inactivo conserva datos e imágenes y se muestra con la etiqueta «Inactivo». No hay borrado.
- Avisos «Faltan datos obligatorios» y diálogo «Descartar cambios» en alta y edición.
- **Desde el listado:** «Nuevo producto» y «Editar» (en la fila) abren el formulario en un popup, sin salir de
  `/productos`. El popup no se cierra con Esc ni al hacer clic afuera: se sale con «Cancelar» (pide confirmar si hay
  datos escritos) o con «Cerrar» una vez guardado, y el listado se recarga. Las rutas directas `/productos/create` y
  `/productos/:id/edit` siguen disponibles.

## Empresa activa

No aplica: los productos son del catálogo de la organización, no de una empresa (`dominio.productos` filtra por
`organizacion_id`, sin columna de empresa; ver [técnico](../tecnico/catalogo-alta-y-edicion.md)).

## Cómo probarlo

### Prerrequisitos

- **Entorno:** DEV, o local con `pnpm dev:supabase` y la web servida (`/productos`).
- **Dos usuarios de la misma organización:** un **Administrador** y un **Operador** (ver
  [Permisos por rol](../permisos-por-rol.md)); opcionalmente un usuario de **Consulta** (solo lectura) y una
  segunda organización para comprobar el aislamiento.
- Tres archivos de prueba: dos imágenes válidas (JPG/PNG/WebP ≤ 15 MB), una de más de 15 MB y un PDF; más de 4
  imágenes válidas para el tope.

### Pasos

1. Como **Operador**, abrí `/productos` y pulsá «Nuevo producto». Se ve el formulario **sin** campo Costo, **sin**
   «Stock inicial» y con «Precio en pesos: No disponible».
2. Pulsá Guardar con todo vacío. Aparece «Faltan datos obligatorios», se marcan nombre y precio y no se crea nada.
3. Cargá nombre «Joystick Pro», descripción, «Compatible con» (dos valores), moneda USD, precio 10 y SKU «ABC-1».
   Elegí dos imágenes válidas y guardá. El producto queda creado y **activo**, con aviso de éxito y sus fotos
   (la primera es la principal).
4. Creá otro producto con SKU «abc-1 » (minúsculas y espacio final). Se rechaza con «Ese SKU ya existe» y se
   conserva lo cargado. Dejá el SKU vacío y guardá: el sistema le pone uno `PRD-XXXXXXXX` que se ve en la ficha.
5. Escribí algo en el formulario de alta y pulsá Cancelar: aparece «Descartar cambios».
6. Abrí `/productos/:id/edit` de «Joystick Pro», cambiá nombre y precio y guardá: los cambios persisten. Guardar
   sin cambios no genera evento.
7. En la ficha intentá sumar una imagen de más de 15 MB, un PDF y una quinta imagen válida: cada una se rechaza con
   mensaje claro. Quitá la imagen principal: la siguiente pasa a ser la principal.
8. Con dos pestañas abiertas sobre el mismo producto, guardá en una y luego en la otra: la segunda avisa del
   conflicto, conserva lo escrito y ofrece recargar.
9. En `/productos` pulsá Desactivar en la fila de «Joystick Pro»: pasa a «Inactivo». Abrí su ficha: datos e
   imágenes intactos. Pulsá Activar: vuelve a activo.
10. Ingresá como **Administrador** y abrí la ficha: ahora sí se ve el campo **Costo**; cargalo y guardá.
11. Como usuario de **Consulta**, abrí la ficha: se ve todo pero no se puede guardar, subir ni cambiar el estado, y
    la grilla no muestra acciones.
12. Abrí `/actividad`: hay eventos de creación, edición, imagen agregada/eliminada, activado y desactivado, con
    quién y cuándo, y **sin** costo ni precio.
13. (Aislamiento) En otra organización creá un producto con SKU «ABC-1»: se permite y no ve los productos de la
    primera.

### Resultado esperado

- **Given** una persona con permiso de edición en Productos, **when** completa nombre y precio válidos y guarda,
  **then** el producto queda activo, con hasta 4 fotos y un evento en Actividad.
- **Given** un SKU ya usado en la organización, **when** se guarda otro igual (sin distinguir mayúsculas ni
  espacios extremos), **then** se rechaza sin perder lo cargado; con SKU vacío se genera uno.
- **Given** un producto activo, **when** se desactiva y se reactiva, **then** conserva el 100 % de sus datos e
  imágenes y ambos movimientos quedan en Actividad.
- **Given** un Operador, **then** nunca ve ni modifica el costo; **given** solo lectura, **then** no puede escribir.

### Cómo automatizarlo

El E2E de punta a punta «crear, editar, subir fotos y desactivar» con Administrador y Operador es la tarea T025 de la
spec, rótulo `[MSF-456:T025]`. **Todavía no existe**: se cerró con desvío por falta de fixtures por rol (seguimiento
MSF-499, ver [E2E de la app](../e2e-app.md)). **Pendiente de automatizar:** todos los pasos anteriores; dueño:
Catálogo. Hoy los cubren pgTAP (`catalogo_productos`, `catalogo_sku_unico`, `catalogo_actualizar_producto`,
`catalogo_producto_imagenes`, `catalogo_estado_producto`) y Vitest (`pages/productos`, `lib/productos`,
`lib/productoImagenes`, `components/productos`).

## Fuera de alcance y roadmap

Categoría y listado completo (MSF-160), proveedor y código de barras (MSF-205, hoy entregado por separado),
IVA y «Precio en pesos» (MSF-114), variantes, relacionados, escalas de precio, stock inicial, video, sugerencias de
«Compatible con» (F-CAT-09), publicaciones de Mercado Libre y borrado físico.

## Estado

Implementada. Ampliada después por [costo y disponibilidad (MSF-179)](catalogo-costo-y-disponibilidad.md).

> Nota (MSF-1106): el alta y la edición de producto suman el campo opcional «Código web» (distinto del SKU) y Productos suma la vista «Por categoría»; el resto de lo descripto acá no cambia. Detalle en [Catálogo, listado y categorías](catalogo-listado-y-categorias.md).

> Nota (dólar del proveedor): en el bloque «Precio y costo» del alta y la edición, un producto en dólares se convierte con el dólar del proveedor elegido (si tiene uno propio) y el texto lo aclara; sin proveedor, o con uno que usa el General, se usa el dólar General (ver [Cotización por proveedor](../cotizacion-por-proveedor.md)).

> Nota (MSF-1134): la ficha de un producto ya creado suma la tarjeta **Descuentos por cantidad** (concepto, desde unidades, descuento y precio por unidad, con «Guardar escalas») en lugar de los precios fijos por escala; el alta no la ofrece, se carga al editar. Los precios fijos x5/x10/x50 que ya había se convirtieron en descuentos propios del producto sin cambiar ningún precio. Ver [Precios](../precios.md).

> Nota (MSF-1088): el alta y la edición de producto suman la tarjeta «Descuento por monto» con el campo opcional «Descuento máximo» (vacío = sin máximo; 0 % = no admite descuento). No cambia ningún precio actual; el resto de lo descripto acá no cambia. Detalle en [Protección de margen](../proteccion-margen.md).

> Nota (MSF-1089): el formulario suma, a continuación de la tarjeta «Descuento por monto», el campo opcional «Margen mínimo» (% de ganancia sobre el costo; vacío = rige el de la empresa; 0 % = mínimo real de 0). Si al guardar un precio queda bajo el mínimo en alguna empresa, quien tiene permiso de rentabilidad ve «Queda bajo el margen mínimo» con las empresas afectadas y elige «Guardar igual» o «Volver»: nunca se bloquea el guardado. El mínimo general de cada empresa se carga en «Precios y moneda». Detalle en [Protección de margen](../proteccion-margen.md).

> Nota (MSF-1127): el «Código web» del producto también se ve y se puede cambiar desde Control de publicaciones (con edición en Productos). El cambio queda en Actividad como «Editó el producto» y avanza la fecha de actualización del producto.

> En el formulario, «Variantes» y «Productos relacionados» van a continuación de «Descuento por monto», que a su vez sigue a «Precio y costo» (como en la maqueta).

## Ancho de la tabla (MSF-1144)

A 1280 px o más la tabla de esta pantalla entra completa, sin desplazarla hacia los costados: no se quitó ninguna columna, dato ni acción. Las acciones de cada fila y los textos largos bajan de renglón y las celdas tienen menos aire lateral.

Con acceso a Rentabilidad, el listado de productos suma la columna «Ganancia sobre el costo» (con la marca «Bajo el mínimo») y el filtro «Bajo el mínimo»; sin ese acceso no aparecen. Detalle en [Protección de margen](../proteccion-margen.md).
