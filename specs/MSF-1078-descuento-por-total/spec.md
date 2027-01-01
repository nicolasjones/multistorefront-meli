# Feature Specification: Descuento por total de la compra (F-PRE-22…25)

**Épica**: MSF-1078 (Cliente · Precios y dólar · Descuento por total de la compra) · **Spec**: `descuento-por-total` · **Historias**: `F-PRE-22` Tramos de descuento por total, editables y activables (P1, S) · `F-PRE-23` Aplicar el descuento por total en la venta (P1, M) · `F-PRE-24` Combinar con los otros descuentos: rige el mayor (P1, M) · `F-PRE-25` Conservar el descuento al copiar, facturar y en notas de crédito (P1, M)
**Alcance de entrega**: `refine` y `supabase` (sin `kestra`, `superset` ni `workers`: el cálculo ocurre al guardar las líneas, dentro de la base).
**Estado**: spec redactada, **sin implementar**. No hay migraciones, RPC ni pantallas en este PR.
**Fuente**: ticket MSF-1078 y sus cuatro historias, `design/GUIA-pedidos-cliente.md`, prototipos `VentasConfiguracion.dc.html` (pestaña «Descuentos por monto») y `VentasComprobante.dc.html` con sus inventarios, constitución (Principios VII y VIII), specs `MSF-1087-proteccion-margen` y `MSF-1132-descuentos-por-cantidad` y el código de `dokploy`. Decisiones y alternativas descartadas: [`decisiones.md`](./decisiones.md).

## Objetivo

Que el descuento dependa de cuánto compra el cliente en total: el Administrador carga, por tienda, los **tramos** («Compra desde $ X, descuento Y %»), la venta los aplica sola línea por línea y **respeta el descuento máximo de cada producto**. Cuando hay varios descuentos posibles (lista o descuento del cliente, escala por cantidad, total de la compra, promoción), **rige el precio menor**, sin sumar.

## Qué ya existe (verificado en `dokploy`)

| Pieza | Estado |
|---|---|
| «Configuración de ventas» (`apps/web/src/pages/ventas/configuracion`): selector «Empresa», pestañas por catálogo (`FormasPagoTab`, `FormasEnvioTab`…), escritura solo del Administrador | **Existe y se extiende** con la pestaña «Descuentos por monto» |
| Descuento máximo del producto y `private.descuento_con_tope(producto, organización, %)` (MSF-1087, migración `20270617000000`) | **Existe**: se llama, no se redefine |
| Motor de precio de línea `private.precio_linea_venta(_calculo)` con escala por cantidad, lista y promoción (`20270619000400`), que devuelve el snapshot de la escala; `private.neto_escala` | **Existe y se extiende** |
| `public.guardar_lineas_comprobante`, `copiar_presupuesto`, `facturar_presupuesto`, `emitir_nota_credito`, `obtener_comprobante` (snapshot de la escala en la línea) y `private.lineas_con_promocion_desactualizada` | **Existen y se extienden** |
| Tabla de tramos, interruptor por tienda, RPC de tramos, cálculo del total, snapshot del tramo, marcas «Por monto −N %» y frase del total en el comprobante | **No existen**: todo nuevo |
| Tienda online, presupuesto de la tienda y barra de progreso | **Fuera**: MSF-1083 (D16) |
| Combinación «rige el menor» completa entre todos los descuentos (ticket MSF-1081) | **No existe como épica aparte implementada**; esta spec entrega la parte que involucra al total (F-PRE-24) |

Las cuatro historias están **por hacer**.

## Decisiones delegadas y supuestos a confirmar

Detalle en `decisiones.md`. Los marcados **(confirmar)** los resuelve el dueño; si no responde, rige lo escrito.

| # | Decisión | Estado |
|---|---|---|
| S1 | Tramos e interruptor **por tienda**; apagado por defecto; sin tramos no hay descuento (D1, D6). | Decidido |
| S2 | Total que elige el tramo: **con IVA, antes de descuentos**, sin las líneas manuales (D4, D5). | Decidido |
| S3 | Reglas del tramo: mayor que 0 y menor que 100 %, sin repetir «Compra desde», máximo 20, **el descuento no baja al subir el tramo** (D2). | **(confirmar)** |
| S4 | Edita solo el Administrador; ven los demás con `ventas` ≥ lectura (D3). | **(confirmar)** |
| S5 | Rige el precio menor entre normal, escala y total; la promoción solo gana si es estrictamente menor; empate: normal → escala → total (D7). | Decidido (guía) · empate **(confirmar)** |
| S6 | El tope del producto frena el % del tramo en un solo punto (D8). | Decidido (ticket) |
| S7 | Autoguardado, sin botón «Guardar», como el prototipo (D13). | **(confirmar)** |
| S8 | El tramo no se recalcula al facturar ni en la nota de crédito; el borrador que cambió de tramo antes de confirmar se rechaza (D10–D12). | **(confirmar)** |
| S9 | La tienda online y el presupuesto de la tienda no reciben el descuento hasta MSF-1083 (D16). | Decidido (ticket) |

## Modelo de datos (DER)

Dos tablas nuevas en `dominio` (reglas de negocio del producto por tienda, igual que `formas_pago`; Principio VII verificado objeto por objeto: nada es de plataforma). Se **alteran** `comprobantes_venta` (3 columnas) y `comprobantes_venta_lineas` (2 columnas), todas nulables (aditivo). Las RPC viven en `public` y las funciones de cálculo en `private`.

| Tabla | Estado | Cambio |
|---|---|---|
| `dominio.descuento_total_config` | nueva | Interruptor «Activado/Apagado» de cada tienda |
| `dominio.descuento_total_tramos` | nueva | Tramos de cada tienda: «Compra desde» y «Descuento» |
| `dominio.comprobantes_venta` | alterada | Snapshot del total de referencia con IVA y del tramo que rigió |
| `dominio.comprobantes_venta_lineas` | alterada | Snapshot del % del tramo aplicado y del precio de lista de la línea |
| `dominio.empresas` | existente | Tienda dueña de los tramos |
| `dominio.productos` | existente | Su «Descuento máximo» frena el tramo (`descuento_maximo`, sin cambios) |

```mermaid
erDiagram
  empresas ||--o| descuento_total_config : "activa o apaga"
  empresas ||--o{ descuento_total_tramos : "tiene"
  empresas ||--o{ comprobantes_venta : "vende en"
  comprobantes_venta ||--o{ comprobantes_venta_lineas : "tiene"
  productos ||--o{ comprobantes_venta_lineas : "se vende en"

  descuento_total_config {
    uuid empresa_id PK "nueva: FK compuesta (empresa_id, organizacion_id)"
    uuid organizacion_id FK "nueva"
    boolean activo "nueva: default false"
    timestamptz created_at "nueva"
    timestamptz updated_at "nueva: versión para el control de conflicto"
  }
  descuento_total_tramos {
    uuid id PK "nueva"
    uuid organizacion_id FK "nueva"
    uuid empresa_id FK "nueva: FK compuesta (empresa_id, organizacion_id)"
    numeric desde "nueva: numeric(14,2), mayor que 0, único por empresa"
    numeric descuento_pct "nueva: numeric(5,2), mayor que 0 y menor que 100"
    timestamptz created_at "nueva"
  }
  comprobantes_venta {
    uuid id PK
    uuid empresa_id FK
    numeric total_con_iva "existente"
    numeric total_referencia_con_iva "nueva: total con IVA antes de descuentos, nulo si no se calculó"
    numeric total_tramo_desde "nueva: Compra desde del tramo que rigió, nulo si ninguno"
    numeric total_tramo_pct "nueva: % del tramo que rigió (antes del tope del producto)"
  }
  comprobantes_venta_lineas {
    uuid id PK
    uuid comprobante_id FK
    uuid producto_id FK
    text escala_concepto "existente: snapshot de la escala, sin cambios"
    numeric total_descuento_pct "nueva: % efectivo del tramo aplicado a la línea (con tope), nulo si no rigió"
    numeric precio_lista_unitario "nueva: precio de la tienda sin descuentos, para el ahorro"
  }
  productos {
    uuid id PK
    numeric descuento_maximo "existente: sin cambios"
  }
  empresas { uuid id PK }
```

Coherencia: `(empresa_id, organizacion_id)` de las dos tablas nuevas apunta a `empresas (id, organizacion_id)` (misma organización); `unique (empresa_id, desde)` en tramos; `total_descuento_pct` y `precio_lista_unitario` nulos en precio manual, líneas sin catálogo y comprobantes anteriores. Un `check` exige que `total_tramo_desde` y `total_tramo_pct` estén los dos o ninguno. Índice de uso: `descuento_total_tramos (empresa_id, desde)`.

## User Scenarios & Testing *(mandatory)*

### US1 · Tramos de descuento por total, editables y activables (F-PRE-22) — P1

El Administrador abre «Configuración de ventas», elige la tienda, entra en la pestaña «Descuentos por monto», ve la tarjeta «Descuento por total de la compra» con el interruptor (Activado/Apagado) y la tarjeta «Tramos» con la tabla **Compra desde ($) · Descuento (%)**. Agrega tramos con «+ Agregar tramo», los edita y los quita con «Quitar». Los demás roles con acceso a ventas ven la pestaña sin poder editar. Cada tienda tiene los suyos.

**Escenarios**: (1) con «Todavía no hay tramos» el texto «no se aplica ningún descuento» está a la vista; (2) cargar 100 000 → 3 % y 250 000 → 5 % guarda y al recargar siguen; (3) un total más alto con menos descuento se rechaza con aviso; (4) apagar el interruptor conserva los tramos pero no aplican; (5) cambiar de tienda muestra los tramos de la otra.

### US2 · Aplicar el descuento por total en la venta (F-PRE-23) — P1

Al guardar las líneas de un presupuesto o factura borrador, el servidor calcula el total con IVA antes de descuentos, busca el tramo que rige y baja el precio de cada línea de catálogo según ese %, **sin pasar el descuento máximo del producto**. La línea muestra «Por monto −N %» (con «(tope del producto)» si el máximo la frenó) y sobre la tabla se lee «Total de la compra con IVA: $ X → tramo del N %.» o «La compra no llega al primer tramo.».

**Escenarios**: (1) total de $ 260 000 con tramos 100 000/3 % y 250 000/5 % → rige el 5 %; (2) el total justo en el borde entra al tramo; (3) un producto con máximo 3 % recibe 3 % aunque rija el 8 %; (4) un producto con máximo 0 % no recibe nada; (5) una línea con precio manual no suma ni recibe; (6) tienda apagada o sin tramos: precios idénticos a hoy.

### US3 · Combinar con los otros descuentos: rige el mayor (F-PRE-24) — P1

En cada línea compiten el precio normal (con la lista o el descuento personal del cliente), la escala por cantidad, el tramo por total y la promoción: **rige el precio menor para el cliente, sin sumar**. La línea dice cuál rigió y la frase sobre la tabla suma «Ahorro sobre el precio normal: $ …».

**Escenarios**: (1) lista del cliente −20 % y tramo 8 % → paga la lista; sin lista paga el tramo; (2) escala Caja −10 % y tramo 5 % → escala; con tramo 8 % → tramo; (3) promoción menor que todos → «Promoción»; promoción igual o mayor al mejor → no rige; (4) empate escala/tramo → escala; (5) al cambiar la cantidad cambia el tramo de todas las líneas y se recalcula.

### US4 · Conservar el descuento al copiar, facturar y en notas de crédito (F-PRE-25) — P1

Copiar un presupuesto recalcula el total con las líneas copiadas y los tramos vigentes y guarda el resultado; facturar un presupuesto conserva el precio y la marca de cada línea tal cual; la nota de crédito devuelve al precio cobrado y muestra la misma marca. Cambiar los tramos después no modifica lo ya guardado.

**Escenarios**: (1) copiar un presupuesto con tramo del 5 % deja uno nuevo con el 5 % y su frase del total; (2) cambiar los tramos y facturar el presupuesto viejo conserva el precio; (3) nota de crédito de un producto de una compra con descuento devuelve el precio con descuento; (4) confirmar un borrador cuyo tramo cambió desde que se guardó pide recalcular.

## Requirements *(mandatory)*

**Tramos (F-PRE-22)**
- **RF-PRE-22-1** DEBE guardar, por tienda, un interruptor y una lista de tramos (Compra desde, Descuento); sin configuración la tienda está apagada.
- **RF-PRE-22-2** DEBE validar cada tramo: «Compra desde» mayor que 0 y menor que 1 000 000 000 000, descuento mayor que 0 y menor que 100 con hasta 2 decimales, sin dos tramos con el mismo «Compra desde» y máximo 20.
- **RF-PRE-22-3** DEBE rechazar una lista en la que un total más alto tenga menos descuento (D2).
- **RF-PRE-22-4** DEBE permitir editar solo al Administrador con `ventas` = edición (`42501` para el resto, las políticas de la tabla y la RPC) y dejar ver a quien tenga `ventas` ≥ lectura en esa tienda; nadie ve los tramos de una tienda que no le corresponde.
- **RF-PRE-22-5** DEBE guardar la lista completa de una vez, con control de conflicto por la versión de la configuración de la tienda (`40001` ante una versión vieja) y sin duplicar nada al reintentar el mismo contenido.
- **RF-PRE-22-6** DEBE registrar en Actividad un evento `descuento_total.guardado` sin importes ni porcentajes (D18).
- **RF-PRE-22-7** DEBE mostrar en la pestaña «Descuentos por monto» lo que dibuja el prototipo y guardar sin botón «Guardar» (D13), con los avisos de D14.

**Aplicación (F-PRE-23)**
- **RF-PRE-23-1** DEBE calcular en el servidor el total de referencia con IVA antes de descuentos (D4) al guardar las líneas de un presupuesto pendiente o una factura borrador.
- **RF-PRE-23-2** DEBE elegir el tramo de mayor «Compra desde» menor o igual al total (D6) y aplicar su % a cada línea de catálogo sin precio manual, con el neto de `private.neto_escala` (D9).
- **RF-PRE-23-3** DEBE topar el % con `private.descuento_con_tope` en un solo punto (`private.descuento_total_aplicable`, D8); un máximo de 0 % excluye al producto.
- **RF-PRE-23-4** NO DEBE sumar al total ni descontar las líneas con precio manual, sin catálogo o `sin_stock` (D5).
- **RF-PRE-23-5** DEBE guardar en la línea `total_descuento_pct` y `precio_lista_unitario`, y en el comprobante el total de referencia y el tramo (D15); con la tienda apagada o sin tramo alcanzado deja el tramo nulo y los precios iguales a los de hoy.
- **RF-PRE-23-6** DEBE mostrar en la línea «Por monto −N %» (con «(tope del producto)» si corresponde) y sobre la tabla la frase del total (D15); la pantalla solo muestra lo que devolvió el servidor.

**Combinación (F-PRE-24)**
- **RF-PRE-24-1** DEBE resolver cada línea por el precio menor entre normal, escala y total, y la promoción solo si es estrictamente menor que ese mejor (D7); nunca suma descuentos y nunca encarece.
- **RF-PRE-24-2** DEBE desempatar normal → escala → total y guardar el snapshot **solo del descuento que rigió** (si gana el total, los campos de la escala de la línea quedan nulos y viceversa).
- **RF-PRE-24-3** DEBE respetar el descuento personal y la lista del cliente como «precio normal»: el total no se suma a ellos.
- **RF-PRE-24-4** DEBE pasar el mismo total de referencia a `private.lineas_con_promocion_desactualizada` y rechazar la confirmación de un borrador cuyo tramo ya no es el guardado (`PT412`, hint `precios_cambiaron`, detalle `descuento_total`) (D12).
- **RF-PRE-24-5** DEBE mostrar «Ahorro sobre el precio normal: $ …» con la suma de (precio de lista − precio cobrado) × cantidad de las líneas de catálogo, con el criterio de IVA del resto de la pantalla.

**Conservar (F-PRE-25)**
- **RF-PRE-25-1** `copiar_presupuesto` DEBE recalcular el total y el tramo con las líneas copiadas y los tramos vigentes y guardar el snapshot completo (líneas y comprobante).
- **RF-PRE-25-2** `facturar_presupuesto` DEBE copiar sin recalcular los precios y el snapshot del tramo de cada línea y del comprobante.
- **RF-PRE-25-3** `emitir_nota_credito` DEBE copiar el snapshot de la línea original y devolver al precio cobrado, sin volver a elegir tramo (D11).
- **RF-PRE-25-4** `obtener_comprobante` DEBE devolver el snapshot (líneas y comprobante) con claves nuevas sin romper las existentes; un comprobante anterior devuelve nulos y la pantalla no muestra la frase.
- **RF-PRE-25-5** Cambiar tramos o el interruptor NO DEBE alterar ningún comprobante ya guardado.

**Transversales**
- **RF-DT-1** Ninguna RPC de tienda ni de la API pública devuelve tramos, totales de referencia ni porcentajes del descuento por total; `anon` no ejecuta nada nuevo (D16).
- **RF-DT-2** Las tablas nuevas tienen RLS por organización y por tienda accesible, sin políticas de escritura directa, `grant … to service_role`, y entran en la exportación total; las RPC de `public` llevan `revoke … from public, anon` y `grant execute … to authenticated`.

## Criterios de aceptación

| ID | Criterio | Historia |
|---|---|---|
| CA-PRE-22-1 | Guardar 100 000/3 % y 250 000/5 % en una tienda y releer devuelve los dos tramos ordenados; la otra tienda no los ve | US1 |
| CA-PRE-22-2 | «Compra desde» 0 o negativo, descuento 0, 100 o con 3 decimales, dos tramos iguales o 21 tramos se rechazan y no se escribe nada | US1 |
| CA-PRE-22-3 | 100 000/5 % y 250 000/3 % se rechaza (un total más alto no puede tener menos descuento) | US1 |
| CA-PRE-22-4 | Apagar el interruptor conserva los tramos; una tienda sin configuración figura «Apagado» | US1 |
| CA-PRE-22-5 | Con `ventas` = lectura la pestaña se ve sin controles de edición y las RPC de escritura responden `42501`; con otra organización responden igual que ante un id inexistente | US1 |
| CA-PRE-22-6 | Dos personas que editan a la vez no se pisan (`40001`); reintentar el mismo contenido no duplica ni cambia `updated_at` | US1 |
| CA-PRE-22-7 | Cambiar de tienda (selector o barra superior) recarga los tramos y descarta las filas sin guardar; el aviso de error no guarda datos de la tienda anterior | US1 |
| CA-PRE-23-1 | Con tramos 100 000/3 % y 250 000/5 % y total de referencia de $ 260 000, cada línea de catálogo recibe 5 %; con $ 99 999,99 ninguna; con $ 100 000 exactos, 3 % | US2 |
| CA-PRE-23-2 | Un producto con máximo 3 % recibe 3 % cuando rige 8 %, y la línea dice «(tope del producto)»; con máximo 0 % no recibe nada | US2 |
| CA-PRE-23-3 | Una línea con precio manual no suma al total ni cambia de precio; quitarla puede bajar al cliente de tramo | US2 |
| CA-PRE-23-4 | Con la tienda apagada, sin tramos o con el interruptor encendido pero sin tramo alcanzado, todos los precios y totales son idénticos a los de antes (pgTAP de paridad) | US2 |
| CA-PRE-23-5 | El total del encabezado se calcula con el precio de la tienda sin lista del cliente, escala ni promoción, con el IVA de cada línea; el navegador no lo envía ni lo decide | US2 |
| CA-PRE-23-6 | El comprobante muestra «Por monto −N %» y la frase «Total de la compra con IVA: … → tramo del N %.» o «La compra no llega al primer tramo.»; un comprobante anterior no muestra la frase | US2 |
| CA-PRE-24-1 | Cliente con lista −20 % y tramo 8 % paga la lista; sin lista paga el tramo; nunca los dos sumados | US3 |
| CA-PRE-24-2 | Escala −10 % contra tramo 5 % rige la escala; contra tramo 8 % rige el tramo, y el snapshot guarda solo el que rigió | US3 |
| CA-PRE-24-3 | Promoción estrictamente menor que el mejor gana («Promoción»); igual o mayor no rige; el tope nunca encarece una promoción | US3 |
| CA-PRE-24-4 | Empate de precio entre escala y tramo: rige la escala | US3 |
| CA-PRE-24-5 | Subir la cantidad de una línea hasta cambiar de tramo recalcula todas las líneas de la compra al guardar | US3 |
| CA-PRE-24-6 | Confirmar un borrador guardado con un tramo que después cambió responde `PT412` (`precios_cambiaron`, detalle `descuento_total`); sin cambio de tramo confirma normal y la guarda no da falsos positivos por el total | US3 |
| CA-PRE-24-7 | «Ahorro sobre el precio normal» suma escala, tramo, lista y promoción de las líneas de catálogo | US3 |
| CA-PRE-25-1 | Copiar un presupuesto con tramo 5 % crea otro con el mismo tramo, snapshot y frase; si los tramos cambiaron, el copiado usa los vigentes | US4 |
| CA-PRE-25-2 | Facturar un presupuesto conserva los precios y la marca de cada línea aunque los tramos hayan cambiado | US4 |
| CA-PRE-25-3 | La nota de crédito devuelve al precio con descuento y muestra la misma marca; una devolución parcial no vuelve a elegir tramo | US4 |
| CA-PRE-25-4 | Editar o apagar los tramos no cambia ningún comprobante ya guardado | US4 |
| CA-DT-1 | Ni la tienda, ni el presupuesto de la tienda, ni las RPC públicas devuelven datos del descuento por total; `anon` no ejecuta las funciones nuevas (test de catálogo) | todas |
| CA-DT-2 | Aislamiento entre organizaciones y entre tiendas sin acceso, con `search_path = ''` en las funciones `security definer` | todas |

## Verificación por requisito

pgTAP para tablas, RPC, motor, combinaciones, copia, factura, nota de crédito y aislamiento; Vitest para la pestaña y el comprobante; un E2E por historia con cambio visible (F-PRE-22 y F-PRE-23/24 juntos en el flujo de venta); el detalle y las tareas están en `plan.md` y `tasks.md`.

## Matriz pantalla↔criterios

`pnpm prototipo:inventario` sobre `VentasConfiguracion` y `VentasComprobante` (inventarios ya versionados). El inventario no recoge lo que la maqueta arma por código (tarjetas, interruptor, frase del total); se suma a mano. Solo entra lo de esta épica.

| Ítem del prototipo | Dueño | Nota |
|---|---|---|
| `VentasConfiguracion` · pestaña «Descuentos por monto» (última de la barra de pestañas, junto a las de catálogo) | CA-PRE-22-1 | Las pestañas de catálogo no cambian |
| Tarjeta «Descuento por total de la compra» con su texto «Cuanto más compra el cliente, menos paga. Cada tienda tiene sus tramos; se comparan con el total con IVA.» | CA-PRE-22-4 | |
| Interruptor y texto «Activado» / «Apagado» | CA-PRE-22-4 | Guarda al instante (D13) |
| Tarjeta «Tramos» con su texto «Se cargan a mano: desde qué total de compra y qué descuento.» | CA-PRE-22-1 | |
| Tabla «Compra desde» (prefijo $, placeholder «Sin cargar») y «Descuento» (sufijo %, placeholder «Sin cargar») | CA-PRE-22-1, CA-PRE-22-2, CA-PRE-22-3 | Valida y guarda al salir del campo (D13) |
| Botón «Quitar» por fila | CA-PRE-22-1 | |
| Botón «+ Agregar tramo» | CA-PRE-22-1 | Suma una fila vacía que no se guarda hasta completarse |
| Texto «Todavía no hay tramos: no se aplica ningún descuento.» | CA-PRE-22-4 | |
| Selector «Empresa» (una píldora por tienda) y su nota «Cada tienda tiene sus propios catálogos. Arranca en la empresa activa de la barra superior; los cambios aplican solo a la elegida.» | CA-PRE-22-7 | Ya existe en la pantalla; se reutiliza |
| Tablas y diálogos de formas de pago, envío, RMA, contrarreembolso y estados (`Orden`, `Activo`, «Cancelar», campos del alta) | — | **Fuera de alcance**: no cambian |
| Avisos de validación (D14) | CA-PRE-22-2, CA-PRE-22-3, CA-PRE-22-6 | **Adición declarada**: el prototipo no trae los textos de error; salen por el aviso flotante del prototipo |
| `VentasComprobante` · texto de cada línea («Por monto −N %», «(tope del producto)») y la marca de lista | CA-PRE-23-6, CA-PRE-24-1, CA-PRE-24-2 | La marca de la escala («Caja −10 %») ya existe (MSF-1132) |
| Frase sobre la tabla «Total de la compra con IVA: $ … → tramo del N %.» / «La compra no llega al primer tramo.» y «Ahorro sobre el precio normal: $ …» | CA-PRE-23-6, CA-PRE-24-7 | Se arma con lo que devuelve el servidor |
| Chip «Promoción» y precio anterior tachado | CA-PRE-24-3 | Existen; solo se verifica que sigan |
| Nota de crédito (diálogo, tipos, líneas) | CA-PRE-25-3 | Solo la marca y el precio cobrado de las líneas; el diálogo no cambia |
| Resto del comprobante (datos del cliente, entrega, envío, cobro, historial, impresión) | — | **Fuera de alcance**: sin cambios |
| **Empresa activa** | D17 | **Configuración**: la pestaña edita la tienda elegida en su selector «Empresa», que arranca en la empresa activa de la barra superior; «Todas mis empresas» no se ofrece; al cambiar la empresa se invalidan y recargan todos los datos de la pestaña (tramos e interruptor), se descartan las filas sin guardar y un aviso o diálogo abierto se cierra sin guardar datos de la tienda anterior. **Comprobante**: usa la empresa del propio comprobante; cambiar la empresa activa de la barra superior no lo altera ni lo recarga con otros precios. Tests Vitest que cambian de empresa en ambas pantallas |

No se absorbe en otra pantalla: la pestaña vive en «Configuración de ventas», donde ya conviven los catálogos por tienda. **Ayuda y manual**: entrada de ayuda de la pestaña, mapeo en `manualPorDestino.ts` y capturas del manual (`pnpm docs:capturas`).

## Flujos

1. **Configurar**: Configuración de ventas → elegir tienda → «Descuentos por monto» → «+ Agregar tramo» → completar → se guarda → encender el interruptor.
2. **Vender**: agregar líneas al presupuesto → al guardar el servidor calcula el total con IVA, elige el tramo y descuenta cada línea → la pantalla muestra la frase y las marcas.
3. **Conservar**: copiar recalcula; facturar y la nota de crédito heredan lo guardado.

## Riesgos y desvíos declarados

- **El motor de precios es compartido** (listas, promociones, escalas, presupuestos, mostrador): el nuevo parámetro del total es opcional y nulo no cambia nada; se exige paridad bit a bit con tienda apagada y se recrean las funciones solo donde cambia un `returns table`, partiendo de su última versión vigente (verificada con `grep`).
- **Total dependiente de todas las líneas**: al cambiar una cantidad cambia el precio de las demás. Es lo pedido; la pantalla relee el comprobante tras guardar (ya lo hace).
- **Limitación heredada**: la guarda de precios desactualizados detecta el cambio de tramo (D12) pero sigue sin detectar cambios de escala entre guardar y confirmar (MSF-1132); no se amplía acá.
- **Lo que paga el público no cambia** (D16): un presupuesto de la tienda reeditado en el panel sí recibe el descuento por total.
- **Precio propio de la tienda**: el neto del tramo sale de `neto_escala` (precio de lista con la regla de la tienda, igual que la escala), que no mira el precio propio de la tienda; el total de referencia sí lo usa. Si el precio propio es menor que el neto del tramo, el tramo no rige (no encarece).
- **Ramas en paralelo**: MSF-1081 o MSF-1083 pueden redefinir las mismas funciones; cada migración parte de la última versión vigente en `origin/dokploy` y se renumera al integrar.
- **Migraciones aditivas**; reversión en `plan.md` y `decisiones.md` (D20).

## Fuera de alcance

Tope general, tope por proveedor y calculadora de prueba · tienda online, barra de progreso y presupuesto de la tienda (MSF-1083) · tramos por organización, por cliente o por categoría · cantidad de unidades como criterio (es MSF-1132) · sumar descuentos · recalcular tramos al facturar o en la nota de crédito · editar el descuento máximo del producto (MSF-1087) · líneas manuales con descuento · importación o API de tramos.
