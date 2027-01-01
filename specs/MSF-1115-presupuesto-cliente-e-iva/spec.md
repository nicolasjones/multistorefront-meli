# Feature Specification: Presupuesto: cliente e IVA (F-VTA-43…45)

**Épica**: MSF-1115 (Cliente · Presupuesto: cliente e IVA) · **Spec**: `presupuesto-cliente-e-iva` · **Historias**: MSF-1116 `F-VTA-43` Condición frente al IVA y CUIT/DNI · MSF-1117 `F-VTA-44` Datos de entrega y WhatsApp · MSF-1118 `F-VTA-45` IVA a consumidor final · **Prioridad**: P1 (US1 y US2), P2 (US3)
**Alcance de entrega**: `refine`, `supabase` y `workers` (solo las plantillas de PDF de factura y presupuesto en `workers/comprobantes-pdf`, para US3; sin `kestra` ni `superset`).
**Estado**: spec redactada, **sin implementar**. Este PR no trae migraciones, RPC ni pantallas.
**Fuente**: ticket MSF-1115 y sus tres historias, `design/GUIA-pedidos-cliente.md`, prototipo `VentasComprobante.dc.html` (+ inventario), constitución (Principios VII y VIII) y el código de `dokploy`. Decisiones y descartes: [`decisiones.md`](./decisiones.md).

## Objetivo

Que el comprobante (presupuesto o factura en borrador) permita **cargar y guardar** la condición frente al IVA, el CUIT/DNI y los datos de entrega (dirección, localidad, código postal, teléfono con botón de WhatsApp y datos adicionales), hoy de solo lectura; y que un **consumidor final** vea el precio final con IVA, sin discriminar, con un solo total.

## Qué ya existe (verificado en `dokploy`)

| Pieza | Estado |
|---|---|
| Pantalla `apps/web/src/pages/ventas/comprobante.tsx`: «CUIT / DNI» y «Dirección de entrega» en solo lectura desde el cliente (`obtenerClienteParaComprobante`); «Condición frente al IVA» fija en «—» con «Todavía no se registra en la ficha del cliente» | **Existe y cambia** (US1, US2) |
| `dominio.clientes`: `condicion_iva` (texto libre ≤ 60, con vía de carga), `documento`, `direccion`, `localidad`, `codigo_postal`, `telefono`, `celular`, `acepta_whatsapp`, `es_consumidor_final` | **Existe**: fuente de lo que se propone |
| `private.documento_cliente_valido` (DNI/CUIT en el servidor) | **Existe**: se reutiliza |
| `dominio.comprobantes_venta` sin columnas de documento, condición ni entrega; RPC `crear_comprobante`, `guardar_comprobante`, `obtener_comprobante`, `copiar_presupuesto` | **Existe y se extiende** |
| `LineasComprobante` con «Precio s/IVA», «Subtotal», pie «Subtotal sin IVA / IVA / Total» y `alicuota_porcentaje` por línea | **Existe y cambia** (US3) |
| PDF de presupuesto, factura y remito: los arma el worker `workers/comprobantes-pdf` con el JSON de `private.datos_documento_comprobante` (`cliente.documento`, `cliente.condicion_iva` y `cliente.direccion` salen hoy de la ficha del cliente) y las plantillas muestran «Precio s/IVA» y «Subtotal sin IVA / IVA / Total» | **Existe y se ajusta**: US1/US2 cambian la función SQL; US3 cambia las plantillas (D9) |
| Carga en grilla de líneas del mismo comprobante | **Fuera**: MSF-1119 |

## Decisiones delegadas y supuestos a confirmar

| # | Supuesto / recomendación | Estado |
|---|---|---|
| S1 | «Consumidor final sin IVA» = **no mostrar el IVA aparte**; se cobra lo mismo (D4). No se informa «IVA contenido». | **(confirmar con el cliente y su contador)** |
| S2 | No se exige CUIT a un Responsable inscripto (D6). | **(confirmar)** |
| S3 | La impresión del presupuesto y de la factura interna a consumidor final sigue el mismo criterio que la pantalla (precio final, un total). | **(confirmar)** |
| S4 | Las condiciones agregadas son de la organización y se pueden usar en todas las tiendas; no se renombran ni eliminan (el pedido es solo «agregar»). | **(confirmar)** |
| S5 | WhatsApp abre el chat con el teléfono del comprobante (D7); no envía mensajes. | **(confirmar)** |
| S6 | Con precio manual a consumidor final, la persona escribe el precio final y se guarda el neto redondeado a 2 decimales (`precio_unitario` es `numeric(14,2)`); el final que se muestra se recalcula del neto y puede diferir en 1 centavo (100 → neto 82,64 → 99,99). El total cobrado es el `total_con_iva` guardado. No se amplía la precisión de la columna. | **(confirmar)** |

## Modelo de datos (DER)

| Tabla | Estado | Cambio |
|---|---|---|
| `dominio.comprobantes_venta` | alterada | 7 columnas nuevas en dos PR: US1 agrega `condicion_iva_id` y `documento_cliente`; US2 agrega las 5 de entrega. El DER muestra el estado final de la épica |
| `dominio.condiciones_iva` | nueva | Catálogo por organización de condiciones frente al IVA (esquema `dominio`: dato de negocio del producto, Principio VII) |
| `dominio.comprobantes_venta_lineas` | existente | Sin cambios: el IVA por línea ya está (`alicuota_porcentaje`) |
| `dominio.clientes` | existente | Sin cambios: solo se lee para proponer |
| `public.organizaciones` | existente | Sin cambios |

```mermaid
erDiagram
  organizaciones ||--o{ condiciones_iva : "tiene"
  organizaciones ||--o{ comprobantes_venta : "tiene"
  clientes ||--o{ comprobantes_venta : "compra"
  condiciones_iva ||--o{ comprobantes_venta : "condición"
  comprobantes_venta ||--o{ comprobantes_venta_lineas : "líneas"
  condiciones_iva {
    uuid id PK "nueva: unique (id, organizacion_id) para la FK compuesta"
    uuid organizacion_id FK "nueva"
    text nombre "nueva: único por organización sin mayúsculas ni espacios"
    boolean es_consumidor_final "nueva: una sola por organización"
    timestamptz creado_en "nueva"
  }
  comprobantes_venta {
    uuid id PK
    uuid organizacion_id FK
    uuid cliente_id FK
    uuid condicion_iva_id FK "nueva: null en comprobantes viejos sin rellenar"
    text documento_cliente "nueva: CUIT o DNI, opcional"
    text entrega_direccion "nueva"
    text entrega_localidad "nueva"
    text entrega_codigo_postal "nueva"
    text entrega_telefono "nueva"
    text entrega_datos_adicionales "nueva"
    numeric total_con_iva
  }
  comprobantes_venta_lineas {
    uuid id PK
    uuid comprobante_id FK
    numeric alicuota_porcentaje
  }
  clientes {
    uuid id PK
    uuid organizacion_id FK
    text condicion_iva
    boolean es_consumidor_final
  }
  organizaciones {
    uuid id PK
  }
```

## User Scenarios & Testing *(mandatory)*

### US1 · Condición frente al IVA y CUIT/DNI en el comprobante (F-VTA-43, MSF-1116) — P1
Quien arma un comprobante elige la condición en un desplegable (Consumidor final por defecto, salvo que el cliente traiga otra), puede **agregar una condición nueva** desde «+ Agregar condición…» y escribe a mano el CUIT o DNI. Todo se guarda en el comprobante.
- **Escenario 1**: comprobante nuevo con el cliente Consumidor final → condición «Consumidor final», documento vacío («Sin cargar»).
- **Escenario 2**: se elige un mayorista cuya condición coincide con una del catálogo → se propone esa; si no coincide, «Responsable inscripto» (D5).
- **Escenario 3**: se agrega «Responsable no inscripto» → queda elegida, disponible en todos los comprobantes de la organización y no se puede duplicar.
- **Escenario 4**: documento inválido (letras, dígito verificador de CUIT incorrecto) → se rechaza con mensaje claro; vacío se acepta.

### US2 · Datos de entrega y WhatsApp (F-VTA-44, MSF-1117) — P1
Dirección de entrega, localidad, código postal, teléfono y datos adicionales se editan a mano, con lo del cliente como propuesta; «WhatsApp» abre el chat con ese teléfono.
- **Escenario 1**: cliente con dirección → los campos vienen propuestos; se corrige la dirección y solo cambia el comprobante, no el cliente.
- **Escenario 2**: teléfono con formato local («011 5555-1234») → «WhatsApp» abre `wa.me/5491155551234`; sin teléfono válido, deshabilitado.
- **Escenario 3**: al volver a abrir el comprobante, los campos conservan lo guardado aunque el cliente haya cambiado después.

### US3 · Consumidor final ve el precio con IVA, sin discriminar (F-VTA-45, MSF-1118) — P2
Con condición «Consumidor final», cada línea muestra el precio final (con IVA), hay un solo total y no aparecen «Subtotal sin IVA» ni «IVA». Con cualquier otra condición queda como hoy.
- **Escenario 1**: línea de 1000 neto con 21 % → muestra 1210; total = suma de finales = `total_con_iva`.
- **Escenario 2**: se cambia la condición a Responsable inscripto → vuelve «Precio s/IVA», subtotal, IVA y total.
- **Escenario 3**: el importe cobrado y registrado no cambia por mostrarlo distinto.

## Requirements *(mandatory)*

- **RF-VTA-43-1** El comprobante guarda `condicion_iva_id` y `documento_cliente`; `crear_comprobante`/`guardar_comprobante`/`obtener_comprobante`/`copiar_presupuesto` los reciben y devuelven.
- **RF-VTA-43-2** `dominio.condiciones_iva` es el catálogo por organización, sembrado con las cuatro del prototipo y con una sola `es_consumidor_final`. `authenticated` solo tiene `select` (sin `insert`/`update`/`delete`: no se renombra ni elimina). La UI lee el catálogo con `listar_condiciones_iva()` y agrega con `agregar_condicion_iva(nombre)`; ambas son `security definer` con `search_path = ''`, deriva organización y permiso de la sesión (`ventas` en `edicion`, nunca de un parámetro), siempre inserta `es_consumidor_final = false`, valida nombre único normalizado (1–60 caracteres; ante un duplicado devuelve la existente, de forma determinista), un **tope de 50 condiciones por organización** (rechazo claro) y deja el evento de Actividad `condicion_iva_creada` con **solo el nombre** en el payload (declarado en el seed de `registro_inalterable.test.sql`). Sin permiso (rol o tienda) responde siempre `42501`, sin distinguir «existe» de «no tenés permiso».
- **RF-VTA-43-3** Valor propuesto y re-propuesta según D5; lo editado a mano se conserva.
- **RF-VTA-43-4** El documento se valida en el servidor con `private.documento_cliente_valido`; vacío permitido. El mensaje de error no devuelve el valor ingresado. Ningún evento de Actividad, log ni error copia documento, teléfono, dirección ni datos adicionales.
- **RF-VTA-43-8** Las cuatro RPC redefinidas (`crear_comprobante`, `guardar_comprobante`, `obtener_comprobante`, `copiar_presupuesto`) conservan sin cambios su chequeo de rol por tienda (42501) y de estado editable (409); `condicion_iva_id` se valida contra la organización del comprobante con error mapeado (no una FK cruda); `obtener_comprobante` devuelve los datos nuevos solo a quien ya puede ver el comprobante; `copiar_presupuesto` copia condición y documento (y la entrega desde US2) dentro de la misma organización. Se reemplaza la firma anterior (`drop function` de la vieja, parámetros nuevos con `default null`) y se re-emiten `revoke … from public, anon` y `grant execute … to authenticated`.
- **RF-VTA-43-9** Un comprobante con `condicion_iva_id` nulo (ninguno tras el relleno, salvo ramas en vuelo) se trata como **no** consumidor final: se ve discriminado como hoy y la condición figura «—». El relleno de existentes usa la misma regla D5.
- **RF-VTA-44-1** El comprobante guarda dirección (≤ 200), localidad (≤ 120), código postal (≤ 20), teléfono (≤ 60) y datos adicionales (≤ 500), todos opcionales y recortados.
- **RF-VTA-44-2** El botón «WhatsApp» arma el enlace según D7 reutilizando `apps/web/src/lib/whatsapp.ts` (o declarando por qué no), con solo dígitos en el `href`, y se deshabilita sin teléfono válido; no guarda ni envía nada.
- **RF-VTA-44-3** `private.datos_documento_comprobante` arma `cliente.documento`, `cliente.condicion_iva` (nombre de la condición del comprobante) y `cliente.direccion` (dirección, localidad y código postal del comprobante, más la provincia de la ficha del cliente para no perderla, como hoy: «dirección, localidad, provincia») desde el comprobante, con respaldo en el cliente solo si el comprobante no los tiene (D9). `cliente.consumidor_final` (booleano) lo agrega la migración de US3. **El teléfono y los datos adicionales no se imprimen** en ningún documento. El texto libre se muestra siempre como texto (sin `innerHTML`).
- **RF-VTA-43-5 / 44-4** Los campos nuevos se editan solo mientras el comprobante es editable (`puede_editar`); la base lo verifica y responde 409 si no. Los de solo `lectura` los ven sin poder editar.
- **RF-VTA-45-1** Con la condición marcada `es_consumidor_final`, la tabla de líneas muestra «Precio» y «Subtotal» **con IVA** (neto × (1 + alícuota de la línea), exentas sin recargo), un solo «Total» y sin «Subtotal sin IVA» ni «IVA»; el total mostrado es `total_con_iva` guardado.
- **RF-VTA-45-2** Con precio manual (acción `editar_precio`), en consumidor final se escribe el precio final y se guarda el neto redondeado a 2 decimales (S6); el final mostrado puede diferir en 1 centavo y el total cobrado es el guardado.
- **RF-VTA-45-3** Los importes guardados (neto, IVA, total), los cobros y las notas de crédito no cambian de valor por esta épica; los PDF de presupuesto y factura siguen el mismo criterio (S3, plantillas del worker).
- **RF-VTA-43-6** **Empresa activa** (Principio VIII): ver «Matriz pantalla↔criterios».
- **RF-VTA-43-7** Migraciones aditivas, sin tocar `anon`: toda RPC nueva con `revoke … from public, anon` y `grant execute … to authenticated`; la tabla nueva con RLS y `grant … to service_role`; entra en `conjuntos_exportacion_total()`.

## Criterios de aceptación

| ID | Criterio | Historia |
|---|---|---|
| CA-VTA-43-1 | Presupuesto nuevo a Consumidor final: condición «Consumidor final» y documento vacío | US1 |
| CA-VTA-43-2 | Mayorista con condición «responsable inscripto» (otra grafía) propone la del catálogo; sin coincidencia, Responsable inscripto | US1 |
| CA-VTA-43-3 | Agregar «Responsable no inscripto» la deja elegida y deja evento de Actividad con solo el nombre; repetirla (« responsable NO inscripto ») devuelve la existente sin duplicar; aparece en otro comprobante de la organización y no en otra; la 51.ª se rechaza; nunca nace `es_consumidor_final`; `lectura` y `anon` no pueden agregar ni modificar ni borrar | US1 |
| CA-VTA-43-4 | CUIT con dígito verificador incorrecto o letras se rechaza; vacío y DNI/CUIT válidos se guardan y reaparecen al reabrir | US1 |
| CA-VTA-43-5 | Cambiar de cliente re-propone los campos no editados y conserva los editados | US1 |
| CA-VTA-43-6 | Un comprobante no editable rechaza (409) cambios de condición, documento y entrega; un usuario de `lectura` ve los campos y «Nueva condición»/«Agregar» sin poder editar; un usuario de otra tienda u otra organización no lee ni escribe los campos nuevos | US1, US2 |
| CA-VTA-44-1 | Corregir la dirección en el comprobante no modifica al cliente y se conserva al reabrir | US2 |
| CA-VTA-44-2 | «WhatsApp» abre `https://wa.me/5491155551234` para «011 5555-1234»; también para móvil con 15 y para número internacional con `+`; con letras o más de 15 dígitos, o vacío, está deshabilitado; el `href` solo contiene dígitos y el enlace lleva `rel="noopener noreferrer"` | US2 |
| CA-VTA-44-3 | El JSON de documento (remito, presupuesto, factura) trae documento, condición y dirección del comprobante; sin ellos usa el cliente; teléfono y datos adicionales no salen; un «datos adicionales» con `<script>` se ve como texto en pantalla | US2 |
| CA-VTA-44-4 | Textos fuera de largo se rechazan; los espacios se recortan; valores vacíos quedan nulos | US2 |
| CA-VTA-45-1 | Con Consumidor final, línea neto 1000 al 21 % muestra 1210 y el pie solo tiene «Total» = `total_con_iva` | US3 |
| CA-VTA-45-2 | Con Responsable inscripto, se ve «Precio s/IVA», subtotal, IVA y total como hoy | US3 |
| CA-VTA-45-3 | Cambiar la condición no altera `total_sin_iva`, `iva` ni `total_con_iva` guardados | US3 |
| CA-VTA-45-4 | Precio manual en consumidor final (21 %): 1210 guarda neto 1000 y muestra 1210; 100 guarda neto 82,64 y muestra 99,99 (S6); el total guardado no cambia | US3 |
| CA-VTA-45-5 | Los PDF de presupuesto y factura a consumidor final no traen «Subtotal sin IVA» ni «IVA» y muestran precio final y un total; a otra condición, como hoy | US3 |
| CA-VTA-43-8 | Un comprobante con condición nula se ve discriminado y con «—»; el desplegable en carga muestra estado de carga y, si falla, un error con reintentar | US1 |
| CA-VTA-43-9 | Con datos editados sin guardar, al cambiar la empresa la pantalla se cierra con aviso y no guarda nada en la empresa anterior; el catálogo de condiciones no se recarga por ese motivo | US1 |
| CA-VTA-43-7 | La RPC nueva y la tabla nueva respetan RLS por organización y no son ejecutables por `anon` (pgTAP) | US1 |

## Verificación por requisito

| Requisito | Prueba |
|---|---|
| RF-VTA-43-1/2/4/5, 44-1/4 | pgTAP: columnas, RLS, RPC, validación, 409, `anon` cerrado, exportación total |
| RF-VTA-43-3, 44-2, 45-1/2 | Vitest de la pantalla y de `LineasComprobante` |
| RF-VTA-44-3, 45-3 | pgTAP de `obtener_comprobante`/remito + Vitest de impresión |
| RF-VTA-43-6 | Vitest que cambia de empresa |
| Flujo completo | Un E2E: presupuesto a consumidor final con entrega, WhatsApp y vuelta a Responsable inscripto |

## Matriz pantalla↔criterios

`pnpm prototipo:inventario` se corrió sobre `VentasComprobante`. La regla de fuentes manda: el prototipo; lo no pedido queda fuera.

| Ítem del prototipo | Dueño | Nota |
|---|---|---|
| Campo «CUIT / DNI» (editable, «Sin cargar») | CA-VTA-43-1, 4 | |
| Selector «Condición frente al IVA» con «+ Agregar condición…» | CA-VTA-43-1…3 | |
| Campo «Nueva condición» (placeholder «Nombre») y botón «Agregar» | CA-VTA-43-3 | |
| Campos «Dirección de entrega» («Calle y número»), «Localidad», «Código postal» | CA-VTA-44-1, 4 | |
| Campo «Teléfono» («Código de área y número») y botón «WhatsApp» | CA-VTA-44-2 | |
| Campo «Datos adicionales» («Horario, referencia, quién recibe…») | CA-VTA-44-1, 4 | |
| Columna «Precio s/IVA» ↔ «Precio» y pie «Subtotal / IVA / Total» ↔ solo «Total» | CA-VTA-45-1, 2 | |
| «Guardado automáticamente» y botón guardar | fuera de alcance | La carga en grilla y el guardado automático son de MSF-1119 |
| Resto de la pantalla (Tienda, Canal, Cliente, Fecha, Cuenta de cobro, Envío, líneas, Facturar, Copiar, Imprimir, Nota de crédito, historial) | no cambia | No se toca |
| **Empresa activa** | RF-VTA-43-6, CA-VTA-43-9 | La pantalla es de empresa (el comprobante pertenece a una tienda, que queda bloqueada al guardar). Un comprobante nuevo sigue la empresa activa. Al cambiar la empresa con un comprobante abierto, ya hoy la pantalla se cierra con aviso (Principio VIII); el catálogo de condiciones **no** depende de la empresa (es de la organización) y no se recarga por ese motivo. Prueba Vitest: cambia de empresa con datos editados sin guardar → no se guardan en la empresa anterior |

## Flujos

Armar presupuesto → elegir cliente (propone documento, condición y entrega) → corregir a mano → guardar → imprimir/WhatsApp. Cambiar la condición a/desde Consumidor final solo cambia la presentación.

## Riesgos y desvíos declarados

- Redondeo del precio manual a consumidor final (RF-VTA-45-2).
- Dos ramas que redefinan `guardar_comprobante`/`obtener_comprobante`: la migración parte de la última versión vigente en `origin/dokploy`.
- Comprobantes viejos: relleno único desde el cliente; si el cliente cambió desde entonces, el dato rellenado es el actual (se documenta).

## Fuera de alcance

Carga en grilla (MSF-1119), «IVA contenido» (S1), envío de mensajes de WhatsApp, tabla de direcciones del cliente, exigir CUIT, renombrar o eliminar condiciones, cambios en Clientes.
