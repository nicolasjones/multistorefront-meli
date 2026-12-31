# Feature Specification: Precios y dólar · Protección de margen

**Épica**: MSF-1087 · **Spec**: `proteccion-margen` · **Prioridad**: P1 · **Pedido por**: Cliente (propuesta comercial, sección 5, y decisiones del 29-dic)
**Historias**: F-PRE-30 (MSF-1088, **en alcance**) · F-PRE-31 (MSF-1089, fuera: «para después») · F-PRE-32 (MSF-1090, fuera: «sin definir»)
**Alcance de entrega**: `refine`, `supabase` (sin `kestra`, `superset` ni `workers`: es un campo de la ficha y una función de cálculo).
**Fuentes**: ticket MSF-1087, `design/pantallas/ProductoEditar.dc.html` (+ inventario), `design/GUIA-pedidos-cliente.md`. Decisiones y alternativas en `decisiones.md` (D1–D12). Esta spec **traduce**; no agrega alcance. Bloquea a «Descuento por total de la compra» (MSF-1078) y «Descuentos por cantidad» (MSF-1132).

## Objetivo

Al terminar, cada producto puede tener un **descuento máximo** que frena los descuentos por total de la compra y por cantidad. Vacío = sin máximo; 0 % = el producto no admite descuento (así se excluyen las ofertas).

## Qué ya existe (verificado en el código)

- `dominio.productos` no tiene ningún campo de descuento máximo (`grep` de `descuento_maximo` y «descuento máximo» en migraciones, web y docs: sin resultados). Hay un precedente de campo opcional del producto: `disponibilidad_manual`, escrito por `crear_producto`/`actualizar_producto` (`security invoker`; `actualizar_producto` vigente en `20270507410000`, con bloqueo optimista `p_actualizado_en`; `crear_producto` vigente en `20261022120900`). Los triggers `conservar_updated_at_producto` y `registrar_actividad_producto_editado` comparan una lista explícita de columnas (`20261022120900`).
- Descuentos hoy: `clientes.descuento` (F-VTA-32), listas de precios (`ajuste_pct`) y escalas fijas x5/x10/x50 (`dominio.producto_precios_escala`). **Ninguno es un descuento por total ni por cantidad en porcentaje**: esos son MSF-1078 y MSF-1132, aún sin especificar en `specs/`.
- El prototipo `ProductoEditar` ya dibuja la tarjeta «Descuento por monto» con el campo «Descuento máximo» y, en las escalas, la marca «Frenado por el máximo (N %)» (esta última es de MSF-1132).
- Estado de las historias: F-PRE-30 **por hacer**; F-PRE-31 y F-PRE-32 **sin requisitos** (no hay nada que especificar).

## Modelo de datos (DER)

| Tabla | Estado | Cambio |
|---|---|---|
| `dominio.productos` | alterada | Columna `descuento_maximo` (0–100, nulable) |
| `dominio.producto_precios_escala` | existente | Escalas fijas x5/x10/x50; no se frenan (D2) |
| `public.organizaciones` | existente | Organización dueña del producto |

```mermaid
erDiagram
  organizaciones ||--o{ productos : "es dueña de"
  productos ||--o{ producto_precios_escala : "escalas"
  productos {
    uuid id
    uuid organizacion_id
    numeric descuento_maximo "nueva: 0 a 100, nulo = sin máximo"
  }
```

**Esquema (Principio VII, re-verificado):** es un dato de negocio del producto → `dominio` (la columna vive donde vive el producto); la función de tope es de cálculo → `private`; no hay tablas nuevas.

## User Scenarios & Testing

### Historia 1 — Descuento máximo por producto (F-PRE-30, P1)

Como administrador quiero fijar en la ficha de un producto cuánto descuento admite como máximo, para que ningún descuento por total ni por cantidad se coma el margen.

**Escenarios**
1. **Fijar el máximo.** En la ficha de un producto escribo `15` en «Descuento máximo» y guardo. Al reabrir, el campo muestra `15`.
2. **Sin máximo.** Dejo el campo vacío y guardo: el producto «recibe el descuento completo». El placeholder dice «Sin máximo».
3. **Cero.** Escribo `0`: el producto no admite descuento. `0` y vacío son cosas distintas y se conservan distintas al reabrir.
4. **Quitar el máximo.** Borro un valor existente y guardo: vuelve a «Sin máximo» (no queda `0`).
5. **Valores inválidos.** `-1`, `101`, `abc` o más de 2 decimales no se guardan y el campo muestra «Ingresá un porcentaje entre 0 y 100.»; el servidor también los rechaza.
6. **Alta y duplicado.** El alta de producto lleva la misma tarjeta; duplicar un producto conserva el máximo.
7. **Permisos.** Sin permiso de edición de productos el campo se ve deshabilitado y el servidor rechaza el cambio (`42501`); quien solo lee ve el valor.
8. **Edición simultánea.** Si otra persona modificó el producto entre la carga y el guardado, rige el aviso de conflicto actual (no se pisa).

### Historia 2 — El tope disponible para los descuentos (F-PRE-30, P1)

Como equipo que construye el descuento por total y por cantidad, necesito una única regla de tope para no repetirla.

**Escenarios**
1. Descuento 20 % y máximo 15 % → 15 %. Descuento 10 % y máximo 15 % → 10 %.
2. Máximo 0 % → 0 % sea cual sea el descuento. Sin máximo → el descuento sin tocar.
3. Producto de otra organización, inexistente o nulo → el descuento llega sin cambios y no se revela si existe.
4. **No frena** la lista mayorista ni una promoción publicada; nunca encarece una promo (D4).

### Historias fuera de alcance

- **F-PRE-31 · Margen mínimo (P3)** y **F-PRE-32 · Reportes coherentes con topes y márgenes (P3)**: el ticket dice que «quedan por definir; no entran en la primera tanda». No se especifican; quedan como **pendiente del dueño** (qué se pide y si lo pidió el cliente).

## Requirements

### Funcionales
- **FR-001** `dominio.productos` suma `descuento_maximo numeric(5,2)` nulable con `check` 0–100; nulo = sin máximo (D1).
- **FR-002** `actualizar_producto` acepta `p_descuento_maximo` y `p_cambiar_descuento_maximo` y `crear_producto` acepta `p_descuento_maximo`; el cambio exige `productos` = edición con chequeo explícito `42501` dentro de la RPC; con `p_cambiar = false` el valor enviado se ignora y llamar sin los parámetros nuevos no cambia el valor; queda **una sola sobrecarga** de cada RPC (D6).
- **FR-003** La ficha de producto (alta y edición) muestra la tarjeta «Descuento por monto» con el campo «Descuento máximo» como en el prototipo (título, texto de apoyo, placeholder, unidad %, ayuda).
- **FR-004** Vacío se guarda como nulo y `0` como 0; los dos se distinguen al reabrir (escenarios 2–4).
- **FR-005** Valores fuera de 0–100 o con más de 2 decimales se rechazan en la interfaz y en la base.
- **FR-006** `private.descuento_con_tope(p_producto, p_organizacion, p_descuento)` devuelve el descuento topado según D3 (`definer`, filtro explícito por organización, sin `grant` a `anon` ni `authenticated`).
- **FR-007** El máximo no se expone en la tienda ni en `publico.*`, ni lo devuelve una fila completa de productos (D8).
- **FR-008** Duplicar un producto copia el máximo (D9).
- **FR-009** Cambiar solo el máximo mueve `updated_at` y deja `producto.editado`; los dos triggers incluyen la columna (D11).
- **FR-010** Ningún precio ni descuento calculado hoy cambia (D2): los comprobantes, la tienda y los presupuestos dan el mismo resultado antes y después de la migración.

### Seguridad
- **SR-001** Escribir el máximo exige `productos` = edición, en el servidor (chequeo `42501` dentro de las RPC; en el `update` directo la RLS deja 0 filas afectadas); la interfaz solo refleja el permiso.
- **SR-002** La función de tope no lee productos de otra organización: filtra por `p_organizacion` y los consumidores la pasan desde `private.organizacion_id()` o un pedido validado, nunca del cliente. No es ejecutable por `authenticated` (sin oráculo).
- **SR-003** `anon` sin ejecución ni `select` sobre la columna; una sesión de cuenta web (sin la sección `productos`) no la lee ni por consulta directa ni por RPC.

## Criterios de aceptación

| ID | Criterio | Cubre |
|---|---|---|
| SC-001 | Guardar `15`, `0`, vacío y quitar un valor se reflejan al reabrir sin confundir `0` con vacío | FR-001, FR-004 |
| SC-002 | `-1`, `101`, `abc`, `10.123` se rechazan en interfaz y base con el mensaje indicado | FR-005 |
| SC-003 | La función devuelve 15, 10, 0 y «sin cambios» (sin máximo) en los casos de los escenarios 2.1–2.2; sin cambios para producto ajeno o inexistente; llamada `definer` con producto de otra organización no devuelve su máximo; llamada sin permiso de lectura de `productos` da el mismo resultado que con permiso; `authenticated` no puede ejecutarla | FR-006, SR-002 |
| SC-004 | Rol sin edición (incluido uno de solo lectura de `productos`): campo deshabilitado, ambas RPC con `42501` y `update` directo sin efecto (0 filas, valor intacto); `p_cambiar = false` ignora el valor; `anon` no lee la columna | SR-001, SR-003 |
| SC-005 | Prueba de catálogo: (a) ninguna función de `publico` ni RPC de tienda referencia `descuento_maximo`; (b) ninguna función ni vista de `publico`/tienda devuelve la fila completa de `dominio.productos`; (c) `anon` sin `select`; (d) una sesión de cuenta web no la lee por consulta directa ni por RPC | FR-007, SR-003 |
| SC-006 | Antes/después de la migración, los precios de lista, escala, cliente y promo de un producto con máximo dan lo mismo | FR-010 |
| SC-007 | Alta y duplicado llevan el máximo | FR-003, FR-008 |
| SC-008 | Cambiar solo el máximo mueve `updated_at` (el bloqueo optimista detecta la edición simultánea) y deja `producto.editado`; la exportación total sigue completa | FR-009 |

## Matriz pantalla↔criterios

`pnpm prototipo:inventario` sobre `ProductoEditar` (inventario ya versionado). Solo entra lo de esta historia (regla de fuentes, punto 4).

| Ítem | Dueño | Nota |
|---|---|---|
| Tarjeta «Descuento por monto» con su texto «Si el total de la compra da un descuento mayor, este producto no pasa del máximo.» | FR-003, SC-001 | Con los componentes y tokens del template, sin copiar HTML |
| Campo «Descuento máximo» (%, placeholder «Sin máximo», ayuda «Vacío: recibe el descuento completo. 0 %: no admite descuento.») | FR-003–FR-005, SC-001, SC-002 | |
| Tarjeta «Descuentos por cantidad de este producto» (tabla, «Conceptos…», «Eliminar», «Aplicar», «Cancelar», marca «Frenado por el máximo») | — | **Fuera de alcance: MSF-1132** |
| Tarjeta «Precio y costo» (costo, moneda, descuento de compra, gastos, margen, IVA, precio fijo) | — | **Fuera de alcance: MSF-1074** |
| Resto de tarjetas de la ficha (datos, proveedor, imágenes, variantes, stock mínimo, destacados) | — | Sin cambios |
| **Empresa activa** | D10 | **No aplica**: el producto y su máximo son de toda la organización, no de una tienda. Un test confirma que cambiar de empresa no altera ni recarga el campo con otro valor |

Diferencia anotada para el PR: el prototipo ubica la tarjeta entre «Precio y costo» y «Variantes»; se respeta ese orden.

## Supuestos a confirmar (del redactor, no del dueño)

D5 (el descuento del cliente y las listas no se frenan) · D7 (basta `productos` = edición) · D9 (alta lleva el campo; el CSV no) · D10 (sin tope por tienda). Los supuestos del ticket (sin topes por proveedor ni general; ofertas = máximo 0 %) se respetan tal cual.

## Riesgos y reversión

- Aditiva: columna nulable sin efecto hasta que MSF-1078/1132 llamen la función. Reversión (migración posterior; exportar antes los valores): `alter table dominio.productos drop column descuento_maximo`, `drop function private.descuento_con_tope`, restaurar los dos triggers a su tupla anterior y recrear las firmas anteriores de `crear_producto` (`20261022120900`) y `actualizar_producto` (`20270507410000`) tras `drop` de las nuevas.
- Riesgo: que un consumidor no llame la función. Mitigación: la prueba de contrato de SC-003 y la nota en `docs/` que los consumidores deben citar.

## Fuera de alcance

Margen mínimo y reportes (F-PRE-31/32) · topes por proveedor, generales o por tienda · frenar lista mayorista, promociones, descuento del cliente o escalas fijas actuales · columna en la importación CSV · el descuento por total y por cantidad en sí (MSF-1078, MSF-1132).
