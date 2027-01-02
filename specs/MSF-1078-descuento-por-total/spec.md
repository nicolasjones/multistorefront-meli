# Feature Specification: Descuento por total de la compra (F-PRE-22…25)

**Épica**: MSF-1078 (Cliente · Precios y dólar · Descuento por total de la compra) · **Spec**: `descuento-por-total` · **Historias**: MSF-1079 `F-PRE-22` Tramos de descuento por total, editables y activables (P1, S) · MSF-1080 `F-PRE-23` Aplicar el descuento por total en la venta (P1, M) · MSF-1081 `F-PRE-24` Combinar con los otros descuentos: rige el mayor (P1, M) · MSF-1082 `F-PRE-25` Conservar el descuento al copiar, facturar y en notas de crédito (P1, M)
**Alcance de entrega**: `refine` y `supabase` (sin `kestra`, `superset` ni `workers`: el cálculo ocurre al guardar las líneas, dentro de la base).
**Estado**: F-PRE-22, F-PRE-23 y F-PRE-24 mergeadas en `dokploy` (PR #1419, #1424 y #1428); F-PRE-25 (MSF-1082) en el PR #1431.
**Fuente**: ticket MSF-1078 y sus cuatro historias (requisitos y escenarios, ver «Correspondencia con el ticket»), `design/GUIA-pedidos-cliente.md`, prototipos `VentasConfiguracion.dc.html` (pestaña «Descuentos por monto») y `VentasComprobante.dc.html` con sus inventarios, constitución (Principios VII y VIII), specs `MSF-1087-proteccion-margen` y `MSF-1132-descuentos-por-cantidad` y el código de `dokploy`. Decisiones y alternativas descartadas: [`decisiones.md`](./decisiones.md).

## Objetivo

Que el descuento dependa de cuánto compra el cliente en total: el Administrador carga, por tienda, los **tramos** («Compra desde $ X, descuento Y %»), la venta los aplica sola línea por línea y **respeta el descuento máximo de cada producto**. Cuando hay varios descuentos posibles (lista o descuento del cliente, escala por cantidad, total de la compra, promoción) **rige el precio menor para el cliente, es decir el mayor descuento**, sin sumar.

## Qué ya existe (verificado en `dokploy`)

| Pieza | Estado |
|---|---|
| «Configuración de ventas» (`apps/web/src/pages/ventas/configuracion`): selector «Empresa», pestañas por catálogo, escritura solo del Administrador | **Existe y se extiende** con la pestaña «Descuentos por monto» |
| Descuento máximo del producto y `private.descuento_con_tope(producto, organización, %)` (MSF-1087, `20270617000000`) | **Existe**: se llama, no se redefine |
| Motor de precio de línea `private.precio_linea_venta(_calculo)` con escala, lista y promoción (`20270619000400`); `private.neto_escala` | **Existe y se extiende** |
| `guardar_lineas_comprobante`, `copiar_presupuesto`, `facturar_presupuesto`, `emitir_nota_credito` (última versión vigente: `20270619000400`), `obtener_comprobante` (`20270619000700`) y `private.lineas_con_promocion_desactualizada` (`20270604000000`) | **Existen y se extienden** |
| Bandera de plataforma (`public.banderas_plataforma`, `private.bandera_activa`) | **Existe**: se suma la clave `descuento_total`, apagada (D21) |
| Venta de mostrador (`lib/ventasMostrador.ts` → `guardar_lineas_comprobante`; `pages/ventas/mostrador.tsx` muestra la marca de escala y de lista) | **Existe y se extiende** con la misma marca del tramo (D31) |
| Tramos, interruptor por tienda y RPC (F-PRE-22) | **Implementados** (F-PRE-22) |
| Total de referencia, snapshot, marcas «Por monto −N %» y frase del total | **No existen**: nuevos (F-PRE-23 en adelante) |
| Tienda online, presupuesto de la tienda y barra de progreso | **Fuera**: MSF-1083 (D16) |

F-PRE-22, F-PRE-23 y F-PRE-24 están **mergeadas** en `dokploy` (PR #1419, #1424 y #1428); F-PRE-25 está **en revisión** (PR #1431). «MSF-1081» (combinar descuentos) **es la historia F-PRE-24 de esta épica**, no una épica aparte.

## Decisiones delegadas y supuestos a confirmar

Detalle en `decisiones.md`. Los marcados **(confirmar)** los resuelve el dueño; si no responde, rige lo escrito.

| # | Decisión | Estado |
|---|---|---|
| S1 | Tramos e interruptor **por tienda**; apagado y sin tramos por defecto (D1, D6). | Decidido |
| S2 | Total que elige el tramo: **con IVA, antes de descuentos**, sin las líneas manuales (D4, D5). | Decidido |
| S3 | Reglas del tramo: mayor que 0 y menor que 100 %, sin repetir «Compra desde», máximo 20, el descuento no baja al subir el tramo (D2, D30). | **(confirmar)** |
| S4 | Edita solo el Administrador **con** `ventas` = edición en la tienda; ven los demás con `ventas` ≥ lectura (D3). | **(confirmar)** |
| S5 | Rige el precio menor; la promoción solo gana si es estrictamente menor; empate: normal (lista) → escala → total (D7). | Decidido (guía) · empate **(confirmar)** |
| S6 | El tope del producto frena el % del tramo en un solo punto (D8). | Decidido (ticket) |
| S7 | Autoguardado sin botón «Guardar», como el prototipo (D13). | **(confirmar)** |
| S8 | El tramo no se recalcula al facturar ni en la nota de crédito; un borrador cuyo tramo o tope cambió se rechaza al confirmar (D10–D12). | **(confirmar)** |
| S9 | La tienda online y el presupuesto de la tienda no reciben el descuento hasta MSF-1083 (D16). | Decidido (ticket) |
| S10 | El descuento queda detrás de la bandera `descuento_total`, apagada al crearse y que enciende el equipo técnico por SQL, entorno por entorno (D21). | Decidido (regla del repo) |

## Modelo de datos (DER)

Dos tablas nuevas en `dominio` (reglas de negocio del producto por tienda; Principio VII verificado objeto por objeto: nada es de plataforma; la bandera es una fila de la tabla de plataforma existente). Se **alteran** `comprobantes_venta` (3 columnas) y `comprobantes_venta_lineas` (2 columnas), todas nulables (aditivo). Las RPC viven en `public` y el cálculo en `private`.

| Tabla | Estado | Cambio |
|---|---|---|
| `dominio.descuento_total_config` | nueva | Interruptor «Activado/Apagado» de cada tienda y versión de su configuración |
| `dominio.descuento_total_tramos` | nueva | Tramos de cada tienda: «Compra desde» y «Descuento» |
| `dominio.comprobantes_venta` | alterada | Snapshot del total de referencia con IVA y del tramo que rigió |
| `dominio.comprobantes_venta_lineas` | alterada | Snapshot del % del tramo aplicado y del precio de lista de la línea |
| `dominio.empresas` | existente | Tienda dueña de los tramos |
| `dominio.productos` | existente | Su «Descuento máximo» frena el tramo (sin cambios) |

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
    timestamptz updated_at "nueva: versión; se mueve con cualquier cambio de interruptor o tramos"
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
    numeric total_con_iva
    numeric total_referencia_con_iva "nueva: total con IVA antes de descuentos; nulo si la tienda estaba apagada o sin tramos"
    numeric total_tramo_desde "nueva: Compra desde del tramo que rigió; nulo si ninguno"
    numeric total_tramo_pct "nueva: % del tramo que rigió, antes del tope del producto"
  }
  comprobantes_venta_lineas {
    uuid id PK
    uuid comprobante_id FK
    uuid producto_id FK
    text escala_concepto
    numeric total_descuento_pct "nueva: % efectivo del tramo aplicado a la línea (con tope); nulo si no rigió"
    numeric precio_lista_unitario "nueva: precio de la tienda sin descuentos, para el ahorro"
  }
  productos {
    uuid id PK
    numeric descuento_maximo
  }
  empresas { uuid id PK }
```

Coherencia: `(empresa_id, organizacion_id)` de las dos tablas nuevas apunta a `empresas (id, organizacion_id)`; `unique (empresa_id, desde)`; los dos campos del tramo del encabezado están los dos o ninguno (`check`); `total_descuento_pct` y `precio_lista_unitario` son nulos en precio manual, líneas sin catálogo, tienda apagada y comprobantes anteriores. Índice de uso: `descuento_total_tramos (empresa_id, desde)`. Las dos columnas de la línea **no reciben `select`** para `authenticated` (la tabla tiene `select` por columna con lista fija; D34) y se leen solo por `obtener_comprobante`. Las cinco columnas nuevas y las dos tablas entran en la exportación total (`private.exportacion_total_columnas`).

## User Scenarios & Testing *(mandatory)*

### US1 · Tramos de descuento por total, editables y activables (F-PRE-22, MSF-1079) — P1

El Administrador abre «Configuración de ventas», elige la tienda, entra en «Descuentos por monto», ve la tarjeta «Descuento por total de la compra» con el interruptor y la tarjeta «Tramos» con la tabla **Compra desde ($) · Descuento (%)**. Agrega tramos con «+ Agregar tramo», los edita y los quita con «Quitar». Los demás roles con acceso a ventas ven la pestaña sin poder editar. Cada tienda tiene los suyos. Hasta que el equipo técnico enciende la bandera por SQL (D21) el interruptor se guarda pero no cambia precios.

### US2 · Aplicar el descuento por total en la venta (F-PRE-23, MSF-1080) — P1

Al guardar las líneas de un presupuesto o factura borrador, el servidor calcula el total con IVA antes de descuentos, busca el tramo que rige y baja el precio de cada línea de catálogo **sin pasar el descuento máximo del producto**; lo que un máximo no deja descontar **no se redistribuye**. La línea muestra «Por monto −N %» (y «(tope del producto)» si el máximo la frenó) y sobre la tabla se lee «Total de la compra con IVA: $ X → tramo del N %.» o «La compra no llega al primer tramo.». Agregar, quitar o cambiar líneas recalcula todo al guardar. La guarda de precios desactualizados ya reconoce el tramo.

### US3 · Combinar con los otros descuentos: rige el mayor (F-PRE-24, MSF-1081) — P1

En cada línea compiten el precio normal del cliente (con la lista o el descuento personal del cliente), la escala por cantidad, el tramo por total y la promoción: **rige el precio menor, sin sumar**. La línea dice cuál rigió y la frase suma «Ahorro sobre el precio normal: $ …». El máximo del producto frena escala y tramo, no la lista ni una promoción publicada.

### US4 · Conservar el descuento al copiar, facturar y en notas de crédito (F-PRE-25, MSF-1082) — P1

Copiar un presupuesto recalcula con las líneas copiadas y los tramos vigentes; facturar un presupuesto conserva precio y marca de cada línea; la nota de crédito devuelve al precio cobrado y muestra la misma marca. Cambiar los tramos después no modifica lo ya guardado. Al terminar la historia el descuento queda listo para **encenderse por SQL** entorno por entorno (D21); ninguna migración lo enciende.

## Requirements *(mandatory)*

**Tramos (F-PRE-22)**
- **RF-PRE-22-1** DEBE guardar, por tienda, un interruptor y una lista de tramos; una tienda nueva arranca apagada y sin tramos (sin fila de configuración = apagada).
- **RF-PRE-22-2** DEBE validar cada tramo: «Compra desde» mayor que 0 y menor que 1 000 000 000 000; descuento mayor que 0 y menor que 100 con hasta 2 decimales; sin dos tramos con el mismo «Compra desde»; máximo 20. Una carga malformada (`p_tramos` que no es arreglo, elementos que no son objetos, valores no numéricos o nulos, claves ajenas, `p_activo` o `p_empresa` nulos) responde `22023` con `hint` y no escribe nada (D33).
- **RF-PRE-22-3** DEBE rechazar una lista en la que un total más alto tenga menos descuento (D2).
- **RF-PRE-22-4** Las tablas se escriben **solo** por la RPC `guardar_descuento_total` (sin políticas ni `grant` de `insert`/`update`/`delete`), que exige ser Administrador **y** `ventas` = edición en esa tienda (`42501` en otro caso); una empresa ajena o inexistente responde igual. Ven los tramos quienes tengan `ventas` ≥ lectura en esa tienda.
- **RF-PRE-22-5** DEBE guardar la lista completa de una vez con control de conflicto por la versión de la configuración (D22): tienda sin fila = versión nula; cualquier cambio mueve la versión; el guardado bloquea la fila; versión vieja o choque de clave → `40001` (nunca `23505`); mismo contenido con la versión vigente = éxito sin cambios.
- **RF-PRE-22-6** DEBE registrar un evento `descuento_total.guardado` en Actividad **sin importes ni porcentajes** (empresa, interruptor y cantidad de tramos).
- **RF-PRE-22-7** DEBE mostrar la pestaña «Descuentos por monto» como el prototipo y guardar sin botón «Guardar» (D13), con guardados serializados y los avisos de D14.
- **RF-PRE-22-8** La migración NO DEBE cargar tramos ni montos fijos.
- **RF-PRE-22-9** Al cambiar la empresa activa de la barra superior el selector de la pantalla vuelve a esa empresa y se recargan tramos e interruptor (D28).

**Aplicación (F-PRE-23)**
- **RF-PRE-23-1** DEBE calcular en el servidor el total de referencia con IVA antes de descuentos al guardar las líneas de un presupuesto pendiente o una factura borrador, en dos pasadas (validar, luego calcular; D26), y recalcular al agregar, quitar o cambiar líneas.
- **RF-PRE-23-2** DEBE elegir el tramo de mayor «Compra desde» menor o igual al total (D6) y aplicar su % a cada línea de catálogo sin precio manual, con el neto de `private.neto_escala` (D9).
- **RF-PRE-23-3** DEBE topar el % con `private.descuento_con_tope` en un solo punto (`private.descuento_total_aplicable`, D8); un máximo de 0 % excluye al producto.
- **RF-PRE-23-4** NO DEBE sumar al total ni descontar las líneas con precio manual, sin catálogo o `sin_stock` (D5).
- **RF-PRE-23-5** DEBE guardar el snapshot según D10 (qué queda nulo cuando la tienda está apagada, sin tramos o sin tramo alcanzado).
- **RF-PRE-23-6** DEBE mostrar en la línea «Por monto −N %» y avisar «(tope del producto)» cuando el máximo la frenó, y sobre la tabla la frase del total; la pantalla solo muestra lo que devolvió el servidor.
- **RF-PRE-23-7** `obtener_comprobante` DEBE devolver las claves nuevas del snapshot (líneas y encabezado) sin romper las existentes; un comprobante anterior devuelve nulos y la pantalla no muestra la frase.
- **RF-PRE-23-8** NO DEBE redistribuir en otras líneas lo que el máximo de un producto no deja descontar.
- **RF-PRE-23-9** `private.lineas_con_promocion_desactualizada` DEBE pasar el mismo total al motor y, antes de sus otras salidas (salvo la de `origen_presupuesto_id`) y fuera del filtro de candidatas, rechazar la confirmación de un borrador cuyo tramo vigente difiere del guardado (`PT412`, `precios_cambiaron`, detalle `descuento_total`) o cuyo % guardado **supera** el tope vigente (detalle `descuento_maximo`; subir el máximo no lo dispara), con las banderas de promociones y listas apagadas (D12).
- **RF-PRE-23-10** Las firmas de `guardar_lineas_comprobante`, `copiar_presupuesto` y de las RPC públicas NO DEBEN ganar parámetros de total, % ni tramo; un total, % o tramo dentro del `jsonb` de líneas se ignora (D23).
- **RF-PRE-23-11** Todo el cálculo del tramo DEBE quedar detrás de la bandera `descuento_total` (apagada por defecto; D21): apagada, el comportamiento es idéntico al de hoy.
- **RF-PRE-23-12** La venta de mostrador DEBE recibir el mismo descuento (pasa por `guardar_lineas_comprobante`) y mostrar la misma marca «Por monto −N %» con el helper compartido de `lib/ventasLineas.ts` (D31).
- **RF-PRE-23-13** Las dos columnas nuevas de `comprobantes_venta_lineas` NO DEBEN tener `select` para `authenticated`; se leen solo por `obtener_comprobante` (D34).

**Combinación (F-PRE-24)**
- **RF-PRE-24-1** DEBE resolver cada línea por el precio menor entre el precio normal del cliente, la escala y el total; la promoción solo si es estrictamente menor que ese mejor (D7); nunca suma descuentos ni encarece.
- **RF-PRE-24-2** DEBE desempatar precio normal del cliente (lista o descuento personal) → escala → total y guardar el snapshot **solo del que rigió**: si gana el tramo se limpian escala y lista y `descuento_aplicado` pasa a 0; si gana la promoción `total_descuento_pct` queda nulo.
- **RF-PRE-24-3** DEBE tratar la lista y el descuento personal del cliente como el «precio normal del cliente»: el tramo se compara contra ellos y no se suma.
- **RF-PRE-24-4** El máximo del producto DEBE frenar escala y tramo y NO DEBE frenar la lista, el descuento personal ni encarecer una promoción publicada.
- **RF-PRE-24-5** DEBE mostrar «Ahorro sobre el precio normal: $ …» (texto del prototipo) con la suma de (precio de lista de la tienda − precio cobrado) × cantidad de las líneas de catálogo, con el criterio de IVA de la pantalla.

**Conservar (F-PRE-25)**
- **RF-PRE-25-1** `copiar_presupuesto` DEBE recalcular el total y el tramo con las líneas copiadas y los tramos vigentes y guardar el snapshot completo; con la tienda apagada no aplica tramo (D10).
- **RF-PRE-25-2** `facturar_presupuesto` DEBE copiar sin recalcular los precios y el snapshot de cada línea y del encabezado.
- **RF-PRE-25-3** `emitir_nota_credito` DEBE copiar el snapshot de la línea original y devolver al precio cobrado, sin volver a elegir tramo; su encabezado no lleva el snapshot (D10).
- **RF-PRE-25-4** Cambiar tramos o el interruptor NO DEBE alterar ningún comprobante ya guardado; la copia, la factura y la nota de crédito devuelven el snapshot por `obtener_comprobante`.
- **RF-PRE-25-5** Ninguna migración de la épica (ni la que crea la bandera en F-PRE-23 ni la de esta historia) DEBE encender la bandera `descuento_total`; `docs/deployment.md` DEBE documentar cómo encenderla y apagarla por SQL en cada entorno (desarrollo → staging → producción).

**Transversales**
- **RF-DT-1** Ninguna RPC de tienda ni de la API pública devuelve tramos, totales de referencia ni porcentajes del descuento por total; `anon` no ejecuta nada nuevo (D16).
- **RF-DT-2** Las tablas nuevas tienen RLS por organización y tienda accesible, `grant … to service_role`, y entran en la exportación total junto con las cinco columnas nuevas; las RPC de `public` llevan `revoke … from public, anon` y `grant execute … to authenticated`; las funciones `private` nuevas **y las recreadas** (`precio_linea_venta` y `precio_linea_venta_calculo` con `p_total_referencia`, por cada firma nueva), `revoke … from public, anon, authenticated, service_role` (D25, D35); `p_total_referencia` vive solo en funciones `private`.

## Correspondencia con el ticket

| Requisito o escenario de la historia (tracker) | Cubierto por |
|---|---|
| MSF-1079 RF-PRE-22-1 (agregar, editar, quitar) · -2 (activar) · -3 (arranca sin tramos y desactivado) · -4 (sin montos fijos) · -5 (duplicados y % fuera de rango) | RF-PRE-22-1, -7 · RF-PRE-22-1 · RF-PRE-22-1 y CA-PRE-22-4 · RF-PRE-22-8 · RF-PRE-22-2 (rango más estricto, D30) |
| MSF-1079 CA-PRE-22-1 (5 % desde $ 250 000, total $ 300 000) · CA-PRE-22-2 (desactivado no aplica) · CA-PRE-22-3 (instalación nueva sin tramos) | CA-PRE-23-1 · CA-PRE-23-4 · CA-PRE-22-4 |
| MSF-1080 RF-PRE-23-1 (tramo más alto) · -2 (recalcular) · -3 (máximo) · -4 (indicar y avisar el tope) · -5 (no redistribuir) | RF-PRE-23-2 · RF-PRE-23-1 y CA-PRE-23-8 · RF-PRE-23-3 · RF-PRE-23-6 · RF-PRE-23-8 y CA-PRE-23-9 |
| MSF-1080 CA-PRE-23-1…3 | CA-PRE-23-1, CA-PRE-23-2 |
| MSF-1081, por texto: comparar cantidad y total y aplicar el mayor / no sumarlos · limitar al máximo · misma regla con promociones, descuento del cliente y listas · el máximo no encarece una promoción publicada; escenarios 10 % cantidad vs 5 % total, 10 % con máximo 8 %, solo total | RF-PRE-24-1 · RF-PRE-24-4 y RF-PRE-23-3 · RF-PRE-24-1 y RF-PRE-24-3 · RF-PRE-24-4 y CA-PRE-24-3 · CA-PRE-24-2 |
| MSF-1082, por texto: facturar con los mismos descuentos · nota de crédito al precio cobrado · copiar recalcula con las reglas vigentes; escenarios 5 % y tramos cambiados, línea cobrada con 8 % | RF-PRE-25-2, CA-PRE-25-2 · RF-PRE-25-3, CA-PRE-25-3 · RF-PRE-25-1, CA-PRE-25-1 |

## Criterios de aceptación

**Estado de la bandera**: **desde F-PRE-23**, salvo CA-PRE-23-4 y CA-PRE-25-4 (bandera apagada), todos los criterios se prueban con la bandera `descuento_total` **encendida** en el test (D38). Los CA-PRE-22-* no dependen de la bandera (F-PRE-22 no toca precios y la fila de la bandera nace en F-PRE-23).

| ID | Criterio | Historia |
|---|---|---|
| CA-PRE-22-1 | Guardar 100 000/3 % y 250 000/5 % en una tienda y releer devuelve los dos tramos ordenados; la otra tienda no los ve | US1 |
| CA-PRE-22-2 | «Compra desde» 0 o negativo, descuento 0, 100 o con 3 decimales, dos tramos iguales o 21 tramos se rechazan y no se escribe nada | US1 |
| CA-PRE-22-3 | 100 000/5 % y 250 000/3 % se rechaza (un total más alto no puede tener menos descuento) | US1 |
| CA-PRE-22-4 | Una instalación nueva no tiene tramos y el interruptor figura «Apagado»; apagar conserva los tramos | US1 |
| CA-PRE-22-5 | Un vendedor con `ventas` = edición que no es administrador recibe `42501`; con `lectura` ve sin controles; un administrador de otra organización o sin acceso a esa tienda recibe el mismo error que ante un id inexistente; un `insert` o `update` directo como `authenticated` falla | US1 |
| CA-PRE-22-6 | Dos personas que editan a la vez no se pisan (`40001`); el primer guardado de una tienda sin fila acepta versión nula y un segundo primer guardado simultáneo da `40001`; un choque de clave da `40001` y no `23505`; reintentar el mismo contenido con la versión vigente no mueve `updated_at`; un desenfoque con guardado en vuelo espera y no da `40001` falso | US1 |
| CA-PRE-22-7 | Elegir otra píldora carga sus tramos; cambiar la empresa activa de la barra superior devuelve el selector a esa empresa, recarga tramos e interruptor y descarta las filas sin guardar; un aviso abierto no guarda datos de la tienda anterior | US1 |
| CA-PRE-22-8 | El evento `descuento_total.guardado` no contiene importes ni porcentajes | US1 |
| CA-PRE-23-1 | Con tramos 100 000/3 % y 250 000/5 % y total de referencia de $ 260 000, cada línea de catálogo recibe 5 %; con $ 99 999,99 ninguna; con $ 100 000 exactos, 3 %; con $ 300 000 y un tramo de 250 000/5 %, 5 % | US2 |
| CA-PRE-23-2 | Un producto con máximo 3 % recibe 3 % cuando rige 8 % y la línea dice «(tope del producto)»; con máximo 0 % no recibe nada | US2 |
| CA-PRE-23-3 | Una línea con precio manual o sin catálogo (p. ej. flete) no suma al total ni cambia de precio; un precio manual no autorizado falla antes de contarse | US2 |
| CA-PRE-23-4 | Con la bandera apagada, la tienda apagada, sin tramos o sin tramo alcanzado, todos los precios y totales son idénticos a los de antes (pgTAP de paridad) | US2 |
| CA-PRE-23-5 | El total se calcula con el precio de la tienda sin lista del cliente, escala ni promoción, con el IVA de cada línea; un total, % o tramo inyectado en el payload o como parámetro se ignora o no existe (test de catálogo sobre las firmas) | US2 |
| CA-PRE-23-6 | El comprobante muestra «Por monto −N %» y la frase del total o «La compra no llega al primer tramo.»; un comprobante anterior no muestra la frase | US2 |
| CA-PRE-23-7 | Cambiar la empresa activa de la barra superior con un comprobante abierto no altera sus precios ni lo recarga con otros | US2 |
| CA-PRE-23-8 | Agregar, quitar o cambiar la cantidad de una línea hasta cruzar de tramo recalcula todas las líneas al guardar | US2 |
| CA-PRE-23-9 | Con un producto que el máximo deja en 3 % y otro sin máximo en un tramo de 8 %, el segundo recibe 8 % y el primero 3 %; nada se reparte | US2 |
| CA-PRE-23-10 | Confirmar un borrador cuyo tramo vigente cambió desde el guardado responde `PT412` (`precios_cambiaron`, `descuento_total`) aun con las banderas de promociones y listas apagadas; sin cambio confirma normal; una factura que nace de un presupuesto no se controla; bajar el máximo del producto tras guardar da `PT412` (`descuento_maximo`) y **subirlo no** | US2 |
| CA-PRE-23-11 | Encendida y con tramos pero sin tramo alcanzado el encabezado guarda el total y el tramo nulo; apagada o sin tramos todo nulo; con tienda encendida, con tramos y ninguna línea elegible (solo flete, manual o `sin_stock`) se guarda total 0, tramo nulo y se muestra «La compra no llega al primer tramo.» | US2 |
| CA-PRE-23-12 | La venta de mostrador con un total que alcanza un tramo recibe el descuento y su línea muestra «Por monto −N %» con el mismo helper; cambiar la empresa activa con el mostrador abierto **descarta la venta en curso con aviso** y no guarda datos de la tienda anterior | US2 |
| CA-PRE-23-13 | `authenticated` no tiene `select` sobre `total_descuento_pct` ni `precio_lista_unitario`, y sigue sin tenerlo sobre `costo_unitario` ni `cotizacion`; el borde de $ 100 000,00 / $ 99 999,99 de CA-PRE-23-1 usa el IVA redondeado por línea | US2 |
| CA-PRE-24-1 | Cliente con lista −20 % y tramo 8 % paga la lista; sin lista paga el tramo; nunca los dos sumados | US3 |
| CA-PRE-24-2 | 10 % por cantidad y 5 % por total rige 10 %; 10 % por cantidad con máximo 8 % y 5 % por total rige 8 %; sin escala y 5 % por total rige 5 %; el snapshot guarda solo el que rigió | US3 |
| CA-PRE-24-3 | Promoción estrictamente menor que el mejor gana («Promoción») y deja `total_descuento_pct` nulo; igual o mayor no rige; el tope nunca encarece una promoción | US3 |
| CA-PRE-24-4 | Empate de precio (gana el precio normal del cliente): con lista del cliente −8 % sobre un precio de lista de $ 100 000 (neto $ 92 000) y tramo 8 % (neto $ 92 000) rige la lista, sin marca «Por monto»; con escala −8 % y tramo 8 % rige la escala | US3 |
| CA-PRE-24-5 | Cuando gana el tramo, `descuento_aplicado`, la lista y la escala de la línea quedan en 0 o nulos | US3 |
| CA-PRE-24-6 | «Ahorro sobre el precio normal» (calculado contra el precio de lista de la tienda) suma escala, tramo, lista y promoción de las líneas de catálogo | US3 |
| CA-PRE-25-1 | Copiar un presupuesto con tramo 5 % crea otro con el mismo tramo, snapshot y frase; si los tramos cambiaron usa los vigentes; con la tienda apagada copia sin tramo | US4 |
| CA-PRE-25-2 | Facturar un presupuesto conserva los precios y la marca de cada línea aunque los tramos hayan cambiado | US4 |
| CA-PRE-25-3 | La nota de crédito devuelve al precio con descuento y muestra la misma marca; una devolución parcial no vuelve a elegir tramo; su encabezado no lleva la frase | US4 |
| CA-PRE-25-4 | Editar o apagar los tramos no cambia ningún comprobante ya guardado; la bandera sigue apagada tras todas las migraciones de la épica y `docs/deployment.md` explica cómo encenderla y apagarla por SQL | US4 |
| CA-DT-1 | Ni la tienda, ni el presupuesto de la tienda, ni las RPC públicas devuelven datos del descuento por total; `anon` no ejecuta las funciones nuevas y `authenticated` ni `service_role` ejecutan las `private`, y ninguna función con un parámetro `p_total_referencia` es ejecutable por un rol de la API (test de catálogo genérico) | todas |
| CA-DT-2 | Aislamiento entre organizaciones y entre tiendas sin acceso, con `search_path = ''` en las funciones `security definer`; las tablas y las cinco columnas figuran en la exportación total; `obtener_comprobante` y el motor no filtran datos entre organizaciones; las dos RPC públicas tienen `search_path = ''` | todas |

## Verificación por requisito

pgTAP para tablas, RPC, motor, guarda, combinaciones, copia, factura, nota de crédito, exportación y aislamiento; Vitest para la pestaña y el comprobante; un E2E por historia con cambio visible. El detalle está en `plan.md` y `tasks.md`.

## Matriz pantalla↔criterios

`pnpm prototipo:inventario` sobre `VentasConfiguracion` y `VentasComprobante` (inventarios versionados). El inventario no recoge lo que la maqueta arma por código (tarjetas, interruptor, frase del total); se suma a mano. Solo entra lo de esta épica.

| Ítem del prototipo | Dueño | Nota |
|---|---|---|
| `VentasConfiguracion` · pestaña «Descuentos por monto» (última de la barra de pestañas) | CA-PRE-22-1 | Las pestañas de catálogo no cambian |
| Tarjeta «Descuento por total de la compra» con su texto y el interruptor «Activado» / «Apagado» | CA-PRE-22-4 | Guarda al instante (D13) |
| Tarjeta «Tramos», su texto, la tabla «Compra desde» (prefijo $) y «Descuento» (sufijo %), placeholder «Sin cargar» | CA-PRE-22-1…3 | Valida y guarda al salir del campo (D13) |
| Botones «Quitar» y «+ Agregar tramo» y el texto «Todavía no hay tramos: no se aplica ningún descuento.» | CA-PRE-22-1, CA-PRE-22-4 | La fila nueva no se guarda hasta completarse |
| Selector «Empresa» (píldoras «San Javucho», «Mundo JC») con su nota | CA-PRE-22-7 | Ya existe; cambia solo que se reinicia con la empresa activa (D28) |
| Tablas, campos y diálogos de formas de pago, envío, RMA, contrarreembolso y estados; botón «Cancelar» del diálogo | — | **Fuera de alcance**: no cambian |
| Avisos de validación (D14) | CA-PRE-22-2, CA-PRE-22-3, CA-PRE-22-6 | **Adición declarada**: el prototipo no trae los textos de error |
| `VentasComprobante` · tabla Producto / Cantidad / Precio / Importe: marca en «Precio» («Por monto −N %», «(tope del producto)») e «Importe» | CA-PRE-23-1, CA-PRE-23-6 | La marca de la escala ya existe (MSF-1132); el helper compartido la extiende |
| Frase sobre la tabla «Total de la compra con IVA: $ … → tramo del N %.» / «La compra no llega al primer tramo.» | CA-PRE-23-6, CA-PRE-23-11 | Con lo que devuelve el servidor |
| Cierre de la frase «Ahorro sobre el precio normal: $ … (+ IVA)» y «No se suman: en cada línea rige el que más conviene.» | CA-PRE-24-6 | El sufijo « + IVA» sigue el criterio de IVA de la pantalla (consumidor final sin sufijo) |
| Texto de ayuda del cliente (`cliHelp`: «Cada línea usa el precio que más conviene: por cantidad de unidades, por el total de la compra o en promoción.» y «Cliente mayorista: rige el descuento que más conviene.») | CA-PRE-24-1 | Se muestra tal cual |
| Marca de lista «Lista: Revendedores −20 %», chip «Promoción» y precio anterior tachado | CA-PRE-24-1, CA-PRE-24-3 | Existen; se verifica que convivan con la marca del tramo |
| Campo de agregar producto (escaneo, «Agregar», cantidad ± ) | CA-PRE-23-8 | Agregar o cambiar recalcula al guardar |
| `VentasMostrador` · línea de la venta con su marca de precio | CA-PRE-23-12 | **Diferencia anotada**: la maqueta del mostrador no trae el tramo; se reutiliza la marca del comprobante, sin UI nueva (D31). El resto del mostrador no cambia |
| «Agregar flete» y líneas manuales | CA-PRE-23-3 | No suman ni reciben descuento |
| Botones «Copiar» y «Facturar» | CA-PRE-25-1, CA-PRE-25-2 | Solo que conserven o recalculen según la spec; los botones no cambian. La copia y la factura muestran la frase y las marcas con el código de F-PRE-23, sin UI nueva |
| «Nota de crédito» / «Emitir nota de crédito» (diálogo y líneas) | CA-PRE-25-3 | El diálogo no cambia. La tarjeta de la nota en la factura conserva las columnas del prototipo (precio cobrado); la marca «Por monto −N %» se ve al abrir la nota como comprobante (sin «(tope del producto)»: su encabezado no guarda el tramo, D10) |
| Resto del comprobante (datos del cliente, entrega, envío, cobro, «Ir a Pagos», WhatsApp, correo, impresión y remito, «Local»/«Principal», historial, «Comprobantes») | — | **Fuera de alcance**: sin cambios |
| **Empresa activa** | D17, D28 | **Configuración**: la pestaña edita la tienda de su selector «Empresa»; al cambiar la empresa activa de la barra superior el selector vuelve a ella, se invalidan y recargan todos los datos de la pestaña, se descartan las filas sin guardar y un aviso o diálogo abierto se cierra sin guardar datos de la tienda anterior; «Todas mis empresas» no se ofrece (CA-PRE-22-7). **Comprobante**: usa la empresa del propio comprobante; cambiar la empresa activa no lo altera (CA-PRE-23-7). **Mostrador**: cambiar la empresa activa **descarta la venta en curso con aviso** (`mostrador.tsx:42,79-81,175`) y no guarda datos de la tienda anterior (CA-PRE-23-12). Tests Vitest que cambian de empresa en las tres pantallas |

No se absorbe en otra pantalla: la pestaña vive en «Configuración de ventas», donde ya conviven los catálogos por tienda. **Carga infinita**: excepción declarada (D29), la tabla de tramos tiene como máximo 20 filas y se carga completa. **Ayuda y manual**: entrada de ayuda de la pestaña, mapeo en `manualPorDestino.ts` y capturas (`pnpm docs:capturas`).

## Flujos

1. **Configurar**: Configuración de ventas → elegir tienda → «Descuentos por monto» → «+ Agregar tramo» → completar → se guarda → encender el interruptor.
2. **Vender**: agregar líneas al presupuesto → al guardar el servidor valida, calcula el total con IVA, elige el tramo y descuenta cada línea → la pantalla muestra la frase y las marcas.
3. **Conservar**: copiar recalcula; facturar y la nota de crédito heredan lo guardado.

## Alcance y límites

- **Límite de vigencia**: el descuento por total no rige en la tienda online ni en el presupuesto de la tienda (MSF-1083); un presupuesto de la tienda que se reedite en el panel sí lo recibe.
- **Deriva del tope**: si se baja el «Descuento máximo» de un producto después de guardar un borrador, la guarda de confirmación lo detecta (`PT412`, `descuento_maximo`); las facturas que nacen de un presupuesto no se controlan y conservan lo pactado.
- **Escalas**: la guarda sigue sin detectar cambios de escala entre guardar y confirmar (límite de MSF-1132); no se amplía acá.
- **Encendido de la bandera**: al encenderla, un borrador guardado antes (snapshot nulo) cuya tienda ya tiene un tramo alcanzable recibe `PT412` una vez al confirmar y se resuelve re-guardando las líneas. La puede cambiar el equipo técnico por SQL y `service_role` (tiene `select` y `update` sobre la tabla); no `authenticated` ni `anon` (D21).
- **Guarda**: además de la salida por `origen_presupuesto_id` y las de banderas apagadas, la función tiene una tercera salida temprana («empresa no encontrada», `20270604000000:725-727`); el diseño lee empresa y organización antes del chequeo nuevo (D12).
- **Cotización**: el total usa el dólar vigente; un borrador cerca del borde de un tramo puede pedir recalcular otro día (D27).

## Riesgos y desvíos declarados

- **El motor de precios es compartido** (listas, promociones, escalas, presupuestos, mostrador): el parámetro del total es opcional y nulo no cambia nada; paridad bit a bit con la bandera o la tienda apagadas; las funciones se recrean solo donde cambia un `returns table`, partiendo de su última versión vigente.
- **Total dependiente de todas las líneas**: al cambiar una cantidad cambia el precio de las demás; es lo pedido y la pantalla relee el comprobante tras guardar.
- **Precio propio de la tienda**: el neto del tramo sale de `neto_escala` (precio de lista con la regla de la tienda, igual que la escala), que no mira el precio propio; el total de referencia sí lo usa. Si el precio propio es menor, el tramo no rige (no encarece).
- **Contradicción prototipo/requisitos**: en un empate el prototipo prefiere el monto y acá rige la lista (D7); se anota en el PR de implementación.
- **Ramas en paralelo**: MSF-1083 puede redefinir las mismas funciones; cada migración parte de la última versión vigente en `origin/dokploy` y se renumera al integrar.
- **Migraciones aditivas**; reversión en `plan.md` y `decisiones.md` (D20).

## Fuera de alcance

Tope general, tope por proveedor y calculadora de prueba · tienda online, barra de progreso y presupuesto de la tienda (MSF-1083) · tramos por organización, por cliente o por categoría · sumar descuentos · recalcular tramos al facturar o en la nota de crédito · editar el descuento máximo del producto (MSF-1087) · descuentos manuales en líneas · importación o API de tramos.
