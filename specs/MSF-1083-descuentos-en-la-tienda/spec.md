# Feature Specification: Descuentos a la vista y pedido simple (F-TDA-29, F-TDA-30, F-TDA-31, F-CLI-22)

**Épica**: MSF-1083 (Cliente · Tienda · Descuentos a la vista y pedido simple) · **Spec**: `descuentos-en-la-tienda` · **Historias**: `F-TDA-29` Ficha con descuentos por cantidad y elección de unidades (P1, M) · `F-TDA-30` Barra de próximo descuento y descuentos en «Mi lista» (P1, M) · `F-TDA-31` Un solo botón «Enviar pedido» (P1, M) · `F-CLI-22` Crear la cuenta después de enviar el pedido (P2, M)
**Alcance de entrega**: `refine`, `supabase` y una Edge Function de `supabase/functions` (sin `kestra`, `superset` ni `workers`). La Edge Function nueva (`crear-cuenta-tienda`) toca además CI (`.github/workflows/validate.yml`), `scripts/tests-afectados.mjs`, `package.json` y `supabase/functions/.env.example`.
**Estado**: spec redactada, **sin implementar**. No hay migraciones, RPC ni pantallas en este PR.
**Fuente**: ticket MSF-1083, `design/GUIA-pedidos-cliente.md`, prototipos `TiendaProducto`, `TiendaProductoM`, `TiendaMiLista`, `TiendaMiListaM`, `StoreCatalogo` y `SJ_StoreCatalogo` (con sus inventarios), constitución (Principios VII y VIII), specs `MSF-1078-descuento-por-total`, `MSF-1132-descuentos-por-cantidad`, `MSF-1087-proteccion-margen` y `20270306-100000-tienda-compra-y-cuentas`, y el código de `dokploy`. Decisiones y alternativas: [`decisiones.md`](./decisiones.md).

## Objetivo

Que la tienda muestre los descuentos a cualquier visitante, le avise **cuánto le falta** para el próximo y le deje **mandar su pedido con un solo botón**; y que quien envió su pedido con un correo pueda **crear su cuenta** en ese momento. Rige el **precio menor** (el mayor descuento) entre cantidad y monto, frenado por el descuento máximo del producto; nada se suma.

## Qué ya existe (verificado en `dokploy`)

| Pieza | Estado |
|---|---|
| Lista de pedido (`/lista`, `PantallaLista`), `publico.lista_pedido_por_dominio` (última versión `20270507110000`), `publico.enviar_lista_pedido` (`20270507300300`), `private.crear_consulta_pedido` (`20270507110000`) | **Existen y se extienden** (F-TDA-30, F-CLI-22) |
| Precio de referencia de la lista `private.precio_referencia_pedido` (`20270619000410`: escala por cantidad para todos, lista del cliente, promoción) | **Existe**: se llama, **no se cambia su firma** (la fijan tests) |
| Presupuesto de la tienda: `private.motor_presupuesto_tienda` (`20270619000420`), `publico.cotizar_presupuesto_tienda` (`20270322100400`), `publico.crear_presupuesto_tienda` (`20270619000420`), diálogo «Tu presupuesto» y «Pedir presupuesto» | **Existen y se extienden** (F-TDA-30, F-TDA-31) |
| Ficha (`rutas/producto.tsx`), `BotonAgregarALista` («Agregar a la lista», suma 1), tabla «Tus precios por cantidad» (`precios_cliente_por_dominio`, solo cuenta activa) | **Existen y se extienden** (F-TDA-29) |
| Escalas por cantidad (`private.descuento_escala_aplicable`, `neto_escala`, `precio_final_publico_cantidad`; MSF-1132) y tope (`private.descuento_con_tope`, `20270617000000`; MSF-1087) | **Existen** |
| Borrador y publicación de la tienda (`dominio.tienda_borrador`, área `catalogo`; pestaña «Catálogo visible» `pestanas/catalogo.tsx`): `guardar_borrador_tienda`, `obtener_borrador_tienda`, `descartar_borrador_tienda`, `publicar_tienda`, `restaurar_version_tienda` y `vista_previa_tienda` están en su versión **`20270507480000`** (errcode `PT404`); `validar_catalogo_tienda`, `catalogo_vivo` e `instantanea_tienda` en `20270205110100`; `detalle_cambios_tienda` en `20270311100000` | **Existen y se extienden** con la tarjeta (F-TDA-29) |
| Cuenta web (`public.cuentas_cliente`, Edge Functions `invitar-cliente` y `recuperar-clave-cliente`): «no hay registro libre», `enable_signup = false` (`docs/tecnico/acceso.md:348`); cupo por IP en la base (`private.consumir_cupo_ip`, `public.consumir_cupo_baja_correo`, `20270513000000`) y correo de negocio por SMTP (`_shared/correo.ts`, hoy solo desde funciones con JWT como `solicitar-acceso`: una función **anónima** que lo use es superficie **nueva**, D24) | **Existen**; el alta desde un pedido es nueva (F-CLI-22) |
| Tramos por total y motor con `p_total_referencia` (MSF-1078), bandera `descuento_total` | **No existen todavía** (`grep` en `supabase/` y `apps/web/src` sin resultados): solo la spec. Ver CE-1 |
| Tarjeta «Descuentos a la vista», cuadro «Comprá surtido y pagá menos», barra de progreso, resumen Subtotal/Descuentos/Total, diálogo «¿Enviamos tu pedido?», oferta «¿Querés crear tu cuenta?» | **No existen**: todo nuevo |

Las cuatro historias están **por hacer**.

## Condiciones de entrada

- **CE-1 (F-TDA-30)** MSF-1078 implementada al menos en F-PRE-22 y F-PRE-23 **y mergeada en `dokploy`**: tablas de tramos, `private.tramo_descuento_total`, `private.descuento_total_aplicable`, `private.total_referencia_comprobante` **con su primitiva por línea ya separada** (esta épica no la separa ni toca ninguna función de 1078: si no está, F-TDA-30 no arranca), motor `precio_linea_venta_calculo(… p_total_referencia)` y la bandera `descuento_total` (apagada). Hasta entonces F-TDA-30 no arranca (F-TDA-29, F-TDA-31 y F-CLI-22 no dependen de ella). Al arrancar se verifica con `grep` que cada función citada existe con esa firma; si cambió, el plan se ajusta, no el alcance.
- **CE-2 (F-TDA-30)** MSF-1078 **no** mezcla el descuento por total en la tienda (D16 de MSF-1078 queda superado por esta épica): su test genérico «ninguna RPC pública devuelve datos del descuento por total» se reemplaza por un test de **igualdad de conjuntos**: las claves que esas RPC pueden devolver sobre el descuento por total son **exactamente** las de D9 de esta épica (falla si aparece una clave fuera de D9 **y** si falta una de D9); tiene tarea propia en F-TDA-30 (la de la igualdad de conjuntos en `tasks.md`) y la afirmación CA-DT-1 lo cubre.
- **CE-3** MSF-1132 (escalas, F-PRE-26…28) y MSF-1087 (tope) mergeados: **cumplida** (`20270615…20270619`, `20270617`).
- **CE-4 (F-CLI-22)** Antes de encender `tienda_cuenta_desde_pedido` en un entorno, el dueño confirma D14 y D16 y el texto de la política de privacidad que la tienda enlaza (`tiendaLegal`), y se verifica que el SMTP del entorno envía (`SMTP_*` de `supabase/functions/.env`, ver `docs/deployment.md`).

## Decisiones delegadas y supuestos a confirmar

Detalle en `decisiones.md`. Los marcados **(confirmar)** los resuelve el dueño; si no responde, rige lo escrito.

| # | Decisión | Estado |
|---|---|---|
| S1 | Los descuentos los ve todo el mundo; rige el precio menor sin sumar; el tope frena cantidad y monto (D2, D3) | Decidido (ticket) |
| S2 | Dos interruptores por tienda en el borrador; apagar solo oculta el aviso (D5) | Decidido (prototipo) |
| S3 | Bandera `tienda_descuentos_a_la_vista` apagada al crearse; el equipo técnico la enciende por SQL (D6) | Decidido (regla del repo) |
| S4 | Los tramos se miden con IVA; con precios sin IVA la barra lo aclara (D10) | **(confirmar)** |
| S5 | Un botón: visitante = consulta, cuenta = presupuesto; «Enviar como consulta» solo en el tope de la cuenta (D12) | **(confirmar)** |
| S6 | Registro propio mínimo: solo tras un pedido, solo tras confirmar el buzón con un enlace, solo correos nuevos, bandera apagada (D14, D16, D24–D27) | **(confirmar)** |
| S7 | La cuenta creada por pedido puede opinar, con moderación y como mucho 5 opiniones pendientes por cuenta y 50 por tienda (D18) | **(confirmar)** |

## Modelo de datos (DER)

Tres tablas nuevas en `dominio` (datos de negocio de la tienda; Principio VII verificado objeto por objeto: las banderas son filas de la tabla de plataforma existente, `cuentas_cliente` ya vive en `public` y se le suman dos columnas aditivas, el cupo por IP es `private.cupo_publico_ip` ya existente). Las RPC públicas viven en `publico`, las de gestión y de servicio en `public` y el cálculo en `private`. La clave `descuentos` del borrador es un dato dentro del `jsonb` existente `tienda_borrador.catalogo`: **no cambia el esquema**.

| Tabla | Estado | Cambio |
|---|---|---|
| `dominio.tienda_descuentos_vista` | nueva | Los dos interruptores de «Descuentos a la vista» de cada tienda |
| `dominio.pedido_ofertas_cuenta` | nueva | Oferta de crear la cuenta tras un pedido, con el hash del token de confirmación (de un solo uso) |
| `dominio.pedido_cuentas_cupo_correo` | nueva | Tope de un correo de creación por correo normalizado y tienda cada 24 h (solo HMAC) |
| `public.cuentas_cliente` | alterada | Origen de la cuenta y fecha de aceptación de la política de privacidad |
| `dominio.tienda_borrador` | existente | Sin cambio de esquema: el valor de `catalogo` puede traer la clave `descuentos` (D32) |
| `dominio.consultas` | existente | La consulta del pedido se vincula al cliente recién creado (`cliente_id` ya existe) |
| `dominio.consulta_items` | existente | `precio_referencia` guarda el precio con descuento (sin cambio de esquema) |
| `dominio.empresas` | existente | Tienda dueña de los interruptores, las ofertas y los topes |
| `dominio.clientes` | existente | Fila nueva por cada cuenta creada desde un pedido (minorista) |
| `public.clientes_empresas` | existente | Fila nueva: el cliente queda habilitado solo en esa tienda |
| `dominio.producto_escalas` | existente | Fuente de las escalas del cuadro y del cálculo (lectura) |
| `dominio.conceptos_escala` | existente | Nombre de cada escala (lectura) |
| `public.limite_pedidos_publicos` | existente | Cupo por minuto de la ficha anónima (`registrar_pedido_publico`) |
| `dominio.tienda_envios` | existente | Tope de envíos de pedidos por visitante (lo sigue usando `enviar_lista_pedido`) |
| `private.cupo_publico_ip` | alterada | El `check cupo_publico_ip_ambito_valido` (mismo nombre) admite seis ámbitos `cuenta-tienda-*` de F-CLI-22 (`consumir_cupo_ip`) |
| `public.banderas_plataforma` | existente | Dos filas nuevas: `tienda_descuentos_a_la_vista` y `tienda_cuenta_desde_pedido` |
| `public.registro_actividad` | existente | Eventos nuevos de F-TDA-29 y F-CLI-22 (sin datos personales) |
| `public.tipos_evento_actividad` | existente | Fila nueva `cuenta.creada_desde_pedido` (no sensible; se declara también en el seed de `registro_inalterable.test.sql`) |
| `dominio.tiendas` | existente | Resuelve el host a la empresa y da el dominio canónico del enlace (lectura) |
| `auth.users` | existente | Usuario creado al confirmar; `pedido_ofertas_cuenta.auth_user_id` lo nombra **sin clave foránea física** (D36) |

```mermaid
erDiagram
  empresas ||--o| tienda_descuentos_vista : "configura"
  empresas ||--o{ pedido_ofertas_cuenta : "ofrece en"
  consultas ||--o| pedido_ofertas_cuenta : "origina"
  empresas ||--o{ pedido_cuentas_cupo_correo : "limita en"
  empresas ||--o| tienda_borrador : "prepara"
  clientes ||--o{ cuentas_cliente : "tiene"
  clientes ||--o{ clientes_empresas : "habilitado en"
  empresas ||--o{ clientes_empresas : "habilita"
  empresas ||--o{ cuentas_cliente : "en la tienda"
  clientes ||--o{ consultas : "envía"
  consultas ||--o{ consulta_items : "detalla"
  empresas ||--o{ producto_escalas : "precio por cantidad"
  conceptos_escala ||--o{ producto_escalas : "nombra"
  empresas ||--o{ tienda_envios : "recibe"
  empresas ||--o| tiendas : "tiene dominio"
  cuentas_cliente }o..o| users : "usuario de Auth"
  pedido_ofertas_cuenta }o..o| users : "auth_user_id sin FK"

  tienda_descuentos_vista {
    uuid empresa_id PK "nueva: FK compuesta (empresa_id, organizacion_id)"
    uuid organizacion_id FK "nueva"
    boolean mostrar_barra "nueva: default true"
    boolean mostrar_cantidad "nueva: default true"
    timestamptz updated_at "nueva"
  }
  pedido_ofertas_cuenta {
    uuid id PK "nueva"
    uuid organizacion_id FK "nueva"
    uuid empresa_id FK "nueva"
    uuid consulta_id FK "nueva: FK compuesta (consulta_id, organizacion_id, empresa_id) a consultas_id_org_empresa_uq; unique"
    uuid clave_envio "nueva: unique con empresa_id; solo identifica la oferta"
    timestamptz vence_en "nueva: creada + 30 minutos"
    text token_hash "nueva: sha256 del token; nulo hasta solicitar; unique"
    timestamptz token_vence_en "nueva: emitido + 30 minutos"
    timestamptz token_usado_en "nueva: reclamo atomico; nulo hasta confirmar"
    uuid auth_user_id "nueva: usuario de Auth de esta oferta; unico entre ofertas activas (indice parcial)"
    timestamptz cuenta_creada_en "nueva: nulo hasta crearse la cuenta"
    uuid reclamo_id "nueva: marca del reclamo del token (liberacion idempotente)"
    timestamptz descartada_en "nueva: No fui yo; nulo si no se descarto"
    timestamptz creada_en "nueva"
  }
  pedido_cuentas_cupo_correo {
    uuid id PK "nueva: clave sustituta (el keyset de exportacion no lleva el HMAC)"
    uuid empresa_id FK "nueva: FK compuesta (empresa_id, organizacion_id); unique con correo_hash"
    text correo_hash "nueva: HMAC del correo normalizado; no se exporta"
    uuid organizacion_id FK "nueva"
    uuid oferta_id "nueva: oferta del intento que reclamo el cupo"
    uuid reclamo_id "nueva: marca del reclamo (liberacion idempotente)"
    timestamptz creada_en "nueva: retencion 24 horas"
  }
  cuentas_cliente {
    uuid id PK
    uuid cliente_id FK
    uuid empresa_id FK
    uuid auth_user_id FK
    text estado
    text origen "nueva: panel o pedido, default panel"
    timestamptz privacidad_aceptada_en "nueva: nulo si la creo el panel"
  }
  tienda_borrador {
    uuid empresa_id PK
    jsonb catalogo
  }
  consultas {
    uuid id PK
    uuid organizacion_id FK
    uuid empresa_id FK
    uuid cliente_id FK
    text contacto
  }
  consulta_items {
    uuid id PK
    uuid consulta_id FK
    numeric precio_referencia
  }
  clientes {
    uuid id PK
    text correo
  }
  clientes_empresas {
    uuid cliente_id PK
    uuid empresa_id PK
  }
  producto_escalas {
    uuid producto_id FK
    int unidades
    numeric descuento_pct
  }
  conceptos_escala {
    uuid id PK
    text nombre
  }
  tienda_envios {
    uuid id PK
    uuid empresa_id FK
  }
  limite_pedidos_publicos {
    text visitante PK
    timestamptz ventana PK
    int pedidos
  }
  cupo_publico_ip {
    text ambito PK "alterada: el check admite los ambitos cuenta-tienda-*"
    text clave PK
    timestamptz ventana PK
    int usos
  }
  banderas_plataforma {
    text clave PK "dos filas nuevas"
    boolean activa
  }
  registro_actividad {
    uuid id PK
    text tipo
  }
  tipos_evento_actividad {
    text tipo PK "fila nueva: cuenta.creada_desde_pedido"
    boolean sensible
  }
  tiendas {
    uuid empresa_id PK
    text dominio
  }
  users {
    uuid id PK
  }
  empresas { uuid id PK }
```

Coherencia: las tres tablas nuevas apuntan a `empresas (id, organizacion_id)`; `pedido_ofertas_cuenta.consulta_id` es una **clave foránea compuesta** `(consulta_id, organizacion_id, empresa_id)` sobre `dominio.consultas`, que la respalda con el índice único `consultas_id_org_empresa_uq` (`supabase/migrations/20270321100000_consulta_items.sql:53`), así una oferta no puede apuntar a una consulta de otra tienda u organización. `pedido_ofertas_cuenta` es único por `(empresa_id, clave_envio)`, por `consulta_id` y por `token_hash`, con **política `denegar_todo using (false)`** (ídem `pedido_cuentas_cupo_correo`; `seguridad_global_higiene_base.test.sql:124-129` exige una por tabla con RLS), con **índices que cubren cada FK** (`seguridad_global_higiene_base.test.sql:161-177`): `(empresa_id, organizacion_id)` en las tres tablas y `(consulta_id, organizacion_id, empresa_id)` en `pedido_ofertas_cuenta`, y con `check (vence_en > creada_en)` y `check (token_hash is null or token_vence_en is not null)`. `pedido_cuentas_cupo_correo` tiene **clave primaria sustituta `id`** y `unique (empresa_id, correo_hash)` (para que el keyset de la exportación no lleve el HMAC del correo, D28). `cuentas_cliente.origen` lleva `check (origen in ('panel','pedido'))` y `privacidad_aceptada_en` es obligatoria si `origen = 'pedido'` (`check`). **Exportación total (D28):** no se redefine `private.conjuntos_exportacion_total()`; cada migración inserta filas en `private.exportacion_total_columnas` para **todas** las columnas nuevas de las tres tablas y de `cuentas_cliente`, con `exportar = true`, salvo `pedido_ofertas_cuenta.token_hash` y `pedido_cuentas_cupo_correo.correo_hash` (`exportar = false` con su motivo: son un secreto operativo y un dato personal derivado, no datos de negocio). Las tres tablas llevan `grant … to service_role` (trampa T1), RLS y, por tener `organizacion_id`, entran en la exportación (trampa T4). Las ofertas sin confirmar vencidas hace más de una hora se podan al registrar otra; los topes por correo se podan a las 24 horas, cada retención por separado. `cupo_publico_ip` no tiene `empresa_id`: su clave es un HMAC (los ámbitos por tienda usan la empresa resuelta en la base dentro del HMAC); `limite_pedidos_publicos` tiene clave `(visitante, ventana)`.

## User Scenarios & Testing *(mandatory)*

### US1 · Ficha con descuentos por cantidad y elección de unidades (F-TDA-29) — P1

Quien abre una ficha ve debajo del precio el cuadro «Comprá surtido y pagá menos» con las escalas del producto (p. ej. «Pack · desde 5 u. · −5 % · $ 4.750 c/u») y resalta la que alcanza con la cantidad elegida. Con «−» y «+» elige cuántas unidades; el precio por unidad y el total del botón «Agregar al pedido · $ …» cambian; al tocarlo suma esa cantidad a su lista. El Administrador enciende o apaga el cuadro (y la barra de F-TDA-30) en la tarjeta «Descuentos a la vista» de «Catálogo visible».

### US2 · Barra de próximo descuento y descuentos en «Mi lista» (F-TDA-30) — P1

En «Mi lista» cada línea muestra el precio sin descuento y el final, con la etiqueta de lo que rigió («Caja −10 %» o «Por monto −5 %») y, si el tope del producto frenó el descuento, «Este producto admite hasta N % de descuento»; un producto con máximo 0 % dice «Producto en oferta: no suma descuento». Arriba, una barra dice «Te faltan $ X para el N % de descuento» (o «¡Alcanzaste el descuento máximo!») y cuánto se ganó; el resumen suma Subtotal, Descuentos y Total. Lo mismo rige en la consulta que se guarda y en el presupuesto de quien tiene cuenta.

### US3 · Un solo botón «Enviar pedido» (F-TDA-31) — P1

La persona toca «Enviar pedido»; si es visitante, antes completa su nombre y un correo o teléfono. Se abre «¿Enviamos tu pedido? N productos · total $ X. No se cobra nada.» con «Volver a mi lista» y «Sí, enviar». El visitante manda una consulta; quien tiene cuenta activa crea un presupuesto que queda en «Mi cuenta». Ya no hay «Pedir presupuesto».

### US4 · Crear la cuenta después de enviar el pedido (F-CLI-22) — P2

Tras «Recibimos tu pedido», a quien dejó un correo se le ofrece «¿Querés crear tu cuenta? Vas a ver tus precios y tus pedidos. Al crearla aceptás la política de privacidad.» Con «Crear mi cuenta» recibe un **correo para confirmar su dirección**; al abrir el enlace se le muestra qué se va a crear y, si toca «Es mío, crear mi cuenta», se crea su cuenta (con «No fui yo» se descarta la oferta y no se crea nada) y recibe el correo de siempre para elegir su contraseña. Con «No, gracias» sigue como visitante. **Hasta que confirma no existe cuenta, cliente ni usuario con ese correo.**

## Requirements *(mandatory)*

**Ficha (F-TDA-29)**
- **RF-TDA-29-1** DEBE mostrar a todo visitante, con la bandera y el interruptor «por cantidad» encendidos y al menos una escala, el cuadro «Comprá surtido y pagá menos» con una fila por escala (concepto, «desde N u.», −P %, precio c/u con el IVA que la tienda muestra), de menor a mayor cantidad y con la fila alcanzada resaltada. En el celular las filas dicen «· N u.» y no llevan la frase de abajo. Sin escalas o con algo apagado, la ficha es idéntica a la de hoy.
- **RF-TDA-29-2** En F-TDA-29 `hay_monto` es **siempre `false`** y la frase «Cuanto más suma tu pedido, menos pagás. Además, llevando varias unidades:» **no aparece**; el criterio (tramos activos: bandera `descuento_total` + interruptor de la tienda + al menos un tramo, sin revelar montos) y la recreación de la RPC los entrega F-TDA-30 (RF-TDA-30-8, CA-TDA-30-11).
- **RF-TDA-29-3** DEBE permitir elegir de 1 a 9.999 unidades con «−» y «+» (mínimo 1), mostrar el precio por unidad de la fila alcanzada (o el normal) y el total en «Agregar al pedido · $ …», y sumar **esa cantidad** a la lista respetando los topes y avisos vigentes (`TEXTO_TOPE_UNIDADES`, `TEXTO_TOPE_LINEAS`) y el aviso «Agregamos … a tu lista». `useListaPedido.agregar(productoId, cantidad)` **ya existe** (`apps/web/src/hooks/useListaPedido.ts:23,43`, `agregarALista` en `:118`): lo que cambia es el **selector de unidades de la ficha** y el texto del botón, no el hook. **Con más de 12 escalas** el precio de una cantidad posterior a la 12.ª sale del `para_cantidad` que calcula el servidor (D46), no de una fila que el cuadro no muestra. Mientras se calcula, y ante `limite` o `error`, el botón dice «Agregar al pedido» **sin monto** (no inventa un total); `para_cantidad` no se cachea y se pide con debounce de 400 ms (D31). El total mostrado es informativo: la lista lo revalida en el servidor.
- **RF-TDA-29-4** `publico.descuentos_ficha_por_dominio(host, producto, p_cantidad integer default 1)` DEBE ser `security definer` con `search_path = ''`, ejecutable por `anon` y `authenticated` (`revoke … from public, anon` y `grant … to anon, authenticated` explícitos: la ficha es pública, D22), sin parámetros de cuenta, cliente, empresa ni precio (la cuenta sale de `private.cuenta_de_tienda(host)`) y responder **solo** uno de tres estados (D30): `{estado:'ok', mostrar:true, hay_monto, mas_escalas, escalas:[{concepto, unidades, descuento_pct, precio_unitario}], para_cantidad:{cantidad, unidades_escala, precio_unitario, total}}` (la cantidad se acota a 1…9.999 y `para_cantidad` se calcula en el servidor, D46; firma completa `publico.descuentos_ficha_por_dominio(text, uuid, integer)`), `{estado:'limite', espera_segundos}` o `{estado:'error'}`. **Host desconocido, tienda pausada o desactivada, bandera apagada, producto no visible o ajeno, interruptor «por cantidad» apagado y producto sin escalas responden el mismo `{estado:'error'}`**; `mostrar` solo existe dentro de `ok` y vale `true`. **Escalas (D39):** un producto puede tener hasta 50 (RF-DQ-8, `20270619000300_producto_escalas_rpc.sql:16`); se devuelven **las 12 primeras por unidades ascendente** (el cuadro agrega «y más escalas» si `mas_escalas`), y el `descuento_pct` de cada fila es el % **realmente aplicable** (topado por MSF-1087), nunca mayor que el del precio. Cupo propio por visitante **antes** de leer nada (60 por minuto) con el patrón M-3 (D22) y sin salida temprana.
- **RF-TDA-29-5** El precio de cada fila DEBE salir de `private.precio_tienda_linea` (D3) con la cantidad de la escala y el cliente de la cuenta activa si existe; no devuelve costos, cotización, listas ni máximo del producto.
- **RF-TDA-29-6** DEBE reemplazar la tabla «Tus precios por cantidad» del mayorista por el cuadro cuando este se muestra (D7); «Tu precio» del minorista y todo lo demás quedan como hoy. La caché del navegador de la ficha (`lib/tiendaDescuentos.ts`) se clasifica por **sesión** y se vacía al iniciar o cerrar sesión (D31).
- **RF-TDA-29-7** DEBE mostrar en «Catálogo visible» la tarjeta «Descuentos a la vista» con los dos interruptores del prototipo (la etiqueta del primero es «Barra «te falta tanto para el próximo descuento»»), guardar con «Guardar y publicar» y descartar con «Descartar», dentro del área `catalogo` del borrador (D5, D32). Los ve y cambia quien hoy edita esa pestaña. Sin fila en `tienda_descuentos_vista` los dos están encendidos. La clave `descuentos` **ausente** en un guardado del área `catalogo` significa «sin cambio»; restaurar una versión no la toca.
- **RF-TDA-29-8** `dominio.tienda_descuentos_vista` DEBE tener RLS por organización y tienda accesible, escritura solo por el ciclo de publicación (sin políticas ni `grant` de escritura para `authenticated`), `grant … to service_role` y filas de `exportacion_total_columnas` (D28). Publicar registra el evento existente de la tienda **sin datos personales** (solo empresa, número de versión y el nombre del área).
- **RF-TDA-29-9** DEBE crear la bandera `tienda_descuentos_a_la_vista` (apagada, `on conflict do nothing`); ninguna migración la enciende y `docs/deployment.md` documenta cómo encenderla y apagarla por SQL.

**Mi lista (F-TDA-30)**
- **RF-TDA-30-1** El precio de cada línea de la tienda (lista, consulta, cotización y alta del presupuesto) DEBE salir de `private.precio_tienda_linea(producto, empresa, tipo, cantidad, cliente, total_base_tramos)`: con `total_base_tramos` nulo o sin tramo es **idéntico** a `private.precio_referencia_pedido` (lista, consulta) o al motor de MSF-1078 (presupuesto). Con tramo rige lo de MSF-1078 (D4, D6, D7), sin excepciones propias: el borde de un tramo **entra** (`>=`), el IVA se redondea **por línea**, **en un empate exacto rige el orden normal → escala → total** (con el origen y la etiqueta del que rige, «Por monto» solo si rige el tramo) y **la promoción solo gana si es ESTRICTAMENTE menor que el mejor de los tres**.
- **RF-TDA-30-2** DEBE haber **dos totales con dos nombres y una sola definición de «Subtotal»** (D29): `private.total_base_tramos_tienda(empresa, ítems)` = la magnitud de MSF-1078 (D4) que **elige el tramo** y mide «Te faltan $ X» (siempre con IVA; **no** se muestra como «Subtotal»), con **la misma primitiva por línea** que `private.total_referencia_comprobante` (CE-1: la deja 1078); y `total_referencia` = lo que paga la persona. **Subtotal** = Σ `precio_lista_unitario × cantidad` tal como lo muestra la tienda (con o sin IVA según la tienda), **Descuentos** = Subtotal − Total y **Total** = `total_referencia`. **Las líneas «precio a confirmar» no cuentan** en Subtotal, Descuentos, `total_base_tramos` ni barra (D40; 1078 D5): si ninguna tiene precio, el resumen muestra «—» y no hay barra, y se conserva «Total de referencia (sin los productos con precio a confirmar)». Ninguno viene del navegador (D4). Un total base fuera de `0 … 999.999.999.999,99` responde `invalido`.
- **RF-TDA-30-3** `lista_pedido_por_dominio` DEBE devolver las claves de D9, **siempre presentes**: apagada la bandera (o el interruptor correspondiente) van en `null` y el precio no cambia. `tope_pct` solo si el tope frenó el descuento (se detecta comparando el % **nominal** de `private.escala_por_cantidad` —`20270619000400:34`, sin tope— con el % **aplicable** de `private.descuento_escala_aplicable` —`:53`, con tope—, y del tramo con `private.descuento_total_aplicable`); un máximo de 0 % sobre una escala que existe marca `sin_descuento_por_tope` y **no** es lo mismo que «producto sin escala» (no marca nada). `marcas` (hasta 20 tramos) solo con el interruptor de la barra encendido; nunca costos, cotización, organización ni datos de otros clientes.
- **RF-TDA-30-4** La pantalla DEBE mostrar, solo con lo que devolvió el servidor: el encabezado «Mi lista de pedido» y «Resumen y envío»; por línea el precio c/u, el bruto y el neto, la etiqueta («Caja −10 %», «Por monto −5 %») y las notas del tope; la barra con «Te faltan $ X para el N % de descuento» o «¡Alcanzaste el descuento máximo!», «Ya tenés N % por monto» o «Todavía sin descuento por monto», las marcas «$ desde · N %» (alcanzadas resaltadas) y el resumen «Subtotal», «Descuentos» y «Total». Los textos de cantidad se ocultan con el interruptor «por cantidad» apagado y la barra con el de la barra; la etiqueta de monto y el resumen no se ocultan (D5).
- **RF-TDA-30-5** `enviar_lista_pedido` / `crear_consulta_pedido` DEBEN guardar en `consulta_items.precio_referencia` el precio con descuento con el mismo total (D3). **Quién se recrea:** solo `private.crear_consulta_pedido` (`20270507110000`); `publico.enviar_lista_pedido` (`20270507300300`) **no** cambia en F-TDA-30 (ya llama a `crear_consulta_pedido`; en F-CLI-22 se recrea por otra razón). La respuesta `{estado: 'ok'}` y las firmas no cambian.
- **RF-TDA-30-6** `private.motor_presupuesto_tienda` DEBE calcular el total y pasarlo al motor de MSF-1078, y `crear_presupuesto_tienda` guardar el snapshot de MSF-1078 de cada línea y del encabezado; `cotizar` y `crear` conservan sus claves de respuesta. Con la bandera `descuento_total` apagada el resultado es idéntico al de hoy. **El motor de línea `private.precio_linea_venta(_calculo)` lo recrea MSF-1078 (F-PRE-23), no esta épica** (CE-1): F-TDA-30 parte de la versión que esa épica deje y de `motor_presupuesto_tienda` tal como ella lo adaptó; no hay dos `drop`/recreación en paralelo.
- **RF-TDA-30-7** Las funciones `private` nuevas o recreadas DEBEN llevar `revoke execute … from public, anon, authenticated, service_role` por firma; `p_total_referencia` (y `p_total_base_tramos`) vive solo en funciones `private` (test de catálogo).
- **RF-TDA-30-8** `publico.descuentos_ficha_por_dominio` DEBE **recrearse en F-TDA-30** (`create or replace`, misma firma y mismos `grant`) para que `hay_monto` refleje los tramos activos (bandera `descuento_total` + interruptor de la tienda + al menos un tramo, sin revelar montos) y la frase de RF-TDA-29-2 aparezca solo entonces; con MSF-1078 sin tramos, `hay_monto` sigue en `false` (D41).

**Pedido simple (F-TDA-31)**
- **RF-TDA-31-1** DEBE haber un solo botón «Enviar pedido» en el resumen; el visitante valida nombre y contacto (mensajes vigentes de `MENSAJES_PEDIDO`) bajo el texto «Tu nombre y un correo o teléfono» y con cuenta no se piden datos. Desaparecen «Pedir presupuesto» y «Mandamos tu lista como consulta, con precios de referencia.».
- **RF-TDA-31-2** DEBE abrir «¿Enviamos tu pedido?» con «N productos · total $ X. No se cobra nada.», «Volver a mi lista» (cierra sin enviar) y «Sí, enviar». Con cuenta muestra además el detalle de la cotización del servidor y el total con IVA del presupuesto; sin cuenta, el total es el de la lista.
- **RF-TDA-31-3** DEBE mostrar bajo el botón **dos notas**, una por estado y nunca las dos: «No se cobra nada. El equipo confirma precios y disponibilidad.» (visitante) o «Antes de confirmar ves tus precios con IVA. Queda como presupuesto en «Mi cuenta».» (cuenta).
- **RF-TDA-31-4** «Sí, enviar» del visitante DEBE enviar la consulta con la `clave_envio` vigente (idempotente, una sola petición en vuelo) y llevar a «Recibimos tu pedido»; con cuenta DEBE crear el presupuesto y llevar a «Pedimos tu presupuesto Nº …». Ante cualquier error la lista se conserva.
- **RF-TDA-31-5** Con `limite_cuenta` el diálogo DEBE ofrecer «Enviar como consulta» (adición declarada, D12); no existe en ningún otro estado.

**Cuenta tras el pedido (F-CLI-22)**
- **RF-CLI-22-1** La confirmación «Recibimos tu pedido» DEBE ofrecer «¿Querés crear tu cuenta?» con «Crear mi cuenta» y «No, gracias» **solo** si la bandera `tienda_cuenta_desde_pedido` está encendida (lo informa `publico.capacidades_pedido_por_dominio`), el envío fue de visitante y el contacto es un correo; después de solicitarla muestra «Te mandamos un correo para confirmar tu dirección y elegir tu contraseña.» y «Cerrar» (diferencia anotada, D16). **La solicitud no registra consentimiento** (D14).
- **RF-CLI-22-2** `enviar_lista_pedido` DEBE registrar la oferta (`pedido_ofertas_cuenta`) solo en esas condiciones y **sin cambiar su respuesta**; la oferta vence a los 30 minutos y no guarda el correo (sale de la consulta).
- **RF-CLI-22-3 (solicitar)** La Edge Function `crear-cuenta-tienda`, acción `solicitar`, DEBE recibir solo `{accion:'solicitar', host, clave_envio, acepta_privacidad: true}` (un campo de más se ignora; 400 ante entrada malformada o cuerpo de más de 2 KB), consumir los topes de D27 **antes de leer nada** y responder siempre `{ok: true}`. NO DEBE crear **ningún** cliente, usuario de Auth, cuenta ni vínculo: solo reclama el tope de 24 h del correo normalizado, genera el token (D25), guarda su hash y envía por SMTP el correo de confirmación al correo **de la consulta** con la **plantilla fija de D33** (solo el nombre de la tienda escapado con `lineaSegura` y el enlace con el **dominio canónico** de la tienda; nunca nombre, teléfono ni texto del pedido). Si el correo ya es de un cliente de la organización o de un usuario de Auth (D26) no envía la confirmación; si es de un cliente con cuenta activa **en esa tienda** envía el correo de recuperación de siempre, **con el mismo tope de 24 h**. Si el envío falla antes de salir, libera el tope de 24 h (D27).
- **RF-CLI-22-4 (ver, confirmar y descartar)** La Edge Function tiene además tres acciones con `{host, token}`. **`ver`** devuelve «tienda, cantidad de productos y nombre del pedido» **sin consumir** el token (solo el cupo propio de D34). **`descartar`** («No fui yo») invalida el token y marca la oferta `descartada_en` **sin liberar** el tope de 24 h (D43). **`confirmar`** (`{accion:'confirmar', host, token, nombre?}`; `nombre` opcional, 1 a 120 caracteres, el único dato que aporta el navegador) DEBE consumir el token con el reclamo atómico de D25 **antes de cualquier efecto**, crear el usuario de Auth (`email_confirm: true`), registrar su id **de inmediato** (`registrar_auth_user_oferta`, D36), crear en **una transacción** (`public.crear_cuenta_desde_oferta`) el cliente minorista habilitado solo en esa tienda, la cuenta `origen = 'pedido'` con `privacidad_aceptada_en` = fecha de la **confirmación**, el vínculo de la consulta y los eventos de D38, y enviar el correo de Auth para elegir la contraseña. Los estados de fallo y lo que ve la persona son los de la tabla «Camino de fallos de `confirmar`». **No consume los topes de solicitar** (D34): sin cupo propio responde `{ok:false, reintentar:true, espera_segundos}` (429), nunca `{ok:true}`. Un token inexistente, vencido, usado o descartado responde `{ok:false}` sin distinguirlos. La página `/confirmar-cuenta` (adición declarada, D24, D43) muestra «Tu cuenta en <tienda> con el pedido de N productos a nombre de <nombre>», el nombre editable, el botón «Es mío, crear mi cuenta», el enlace «No fui yo», el enlace a la política y el aviso de aceptación; borra `#t=` con `history.replaceState`, no envía `Referer`, no usa scripts de terceros y se sirve con `Cache-Control: no-store` (D37); **abrir el enlace no consume el token ni crea nada**; un enlace inválido o vencido siempre ofrece «Olvidé mi contraseña».

**Camino de fallos de `confirmar`** (qué queda, qué se libera y qué ve la persona; cada fila es un caso de `handler.test.ts` y, del lado base, de pgTAP):

| Punto de fallo | Qué queda | Qué se libera | Respuesta y lo que ve la persona |
|---|---|---|---|
| Falla el reclamo (error de base) | Nada; el token intacto | — | `{ok:false, reintentar:true}`; «Probá de nuevo en unos minutos» |
| Reclamo sin fila (token inválido, vencido, usado, descartado) | Nada | — | `{ok:false}`; página con «Olvidé mi contraseña» |
| `createUser` «ya existe» y el usuario **no** es el de esta oferta | Nada creado | El token queda consumido | `{ok:false}`; página con «Olvidé mi contraseña» |
| `createUser` «ya existe» y es el de esta oferta (reparación) | Se reutiliza ese usuario | — | Continúa el camino normal |
| `createUser` error real (no «ya existe») | Nada | `liberar_oferta_cuenta` (por reclamo) | `{ok:false, reintentar:true}`; el mismo enlace sirve hasta vencer |
| **Muere el proceso entre `createUser` y `registrar_auth_user_oferta`** | Usuario de Auth **sin id registrado** (residual declarado) | Nada (el reclamo queda tomado) | Sin respuesta; al reintentar `{ok:false}` con «Olvidé mi contraseña»; barrera: consulta de limpieza de `docs/acceso-ingreso.md` |
| Falla `registrar_auth_user_oferta` | Usuario sin id registrado **si `deleteUser` también falla** | `deleteUser` por id y `liberar_oferta_cuenta` | `{ok:false, reintentar:true}` |
| Falla `deleteUser` tras un error de base | Usuario **con id registrado** (reparable) | `liberar_oferta_cuenta` | `{ok:false, reintentar:true}`; el siguiente intento lo reutiliza |
| Falla `crear_cuenta_desde_oferta` | Nada en la base (una transacción) | `deleteUser` por id y `liberar_oferta_cuenta` | `{ok:false, reintentar:true}` |
| Muere tras crear la cuenta y **antes** de `resetPasswordForEmail` | Cuenta completa; token consumido | Nada | Sin respuesta; al reintentar `{ok:false}` con «Olvidé mi contraseña» (la cuenta existe) |
| Falla `resetPasswordForEmail` (proceso vivo; siempre se llama con el `correo` de `reclamar_token_oferta`) | Cuenta completa; token consumido | Nada | `{ok:true, correo_enviado:false}`; «Te enviaremos otro correo…» con enlace a la recuperación |
- **RF-CLI-22-5** `publico.capacidades_pedido_por_dominio(host)` DEBE informar solo `{estado, cuenta_desde_pedido}` (patrón de `capacidades_reportar_error_por_dominio`, `20270618000100`), ejecutable por `anon` y `authenticated`, con la misma respuesta ante host desconocido que ante bandera apagada.
- **RF-CLI-22-6** La cuenta creada NO DEBE tener lista de precios, descuento personal ni acceso a otra tienda. Sus opiniones siguen moderándose con **como mucho 5 opiniones `pendiente` por cuenta y 50 por tienda sumando las cuentas de origen `pedido`** (D18); al superar cualquiera, `publico.guardar_opinion_por_dominio` (`20270419000000`) rechaza con un mensaje genérico y las cuentas de origen `panel` no se ven afectadas.
- **RF-CLI-22-7 (topes y normalización)** Los topes de D27 (incluido el global de plataforma de 1.000/h), el cupo propio de `confirmar` de D34 y la normalización de D26 DEBEN estar en la base (`public.consumir_cupo_cuenta_tienda`, `public.liberar_cupo_correo_cuenta`, `private.normalizar_correo`, `dominio.pedido_cuentas_cupo_correo`), usar la **empresa resuelta** (un host inexistente no crea filas de cupo), sobrevivir a un fallo posterior y no guardar ni registrar la IP ni el correo en claro. La función lee `CUENTA_TIENDA_PROXY_SALTOS` (0 por defecto; D27). El `check` de ámbitos de `private.cupo_publico_ip` se reemplaza (D42). La búsqueda de «ya es cliente» usa un índice funcional (D35).
- **RF-CLI-22-8 (CI y documentación de la función)** La Edge Function nueva DEBE quedar en `package.json` (`test:edge:crear-cuenta-tienda`, que corre también `_shared/clasificar-error-smtp.test.ts` (D44), y la cadena de `test:web`), en `.github/workflows/validate.yml:596` (lista escrita a mano de `test:edge:*`), en `scripts/tests-afectados.mjs:29` (grupo `edge`), en `supabase/functions/.env.example:106-109` (su comentario de `ALLOW_HTTP_REDIRECT` nombra las funciones que arman enlaces) y en `docs/acceso-ingreso.md`, `docs/tecnico/cuenta-web-cliente.md`, `docs/tecnico/api.md`, `docs/funciones-edge-endurecimiento.md` y `docs/deployment.md` (variable `CUENTA_TIENDA_PROXY_SALTOS`, **prerrequisito de encender la bandera**, CE-4). **Permisos (D45):** las **once** RPC de servicio de la lista de D45 llevan `revoke execute … from public, anon, authenticated` y `grant execute … to service_role` **por firma**; un pgTAP (`has_function_privilege`) comprueba que `anon` y `authenticated` **no** ejecutan ninguna y `service_role` sí.

## Correspondencia con el ticket

| Objetivo o supuesto del ticket | Cubierto por |
|---|---|
| La tienda muestra los descuentos (ficha, «Mi lista») | RF-TDA-29-1…3, RF-TDA-30-3, 30-4 |
| Avisa cuánto falta para el próximo | RF-TDA-30-3, 30-4 |
| Envía su pedido con un solo botón | RF-TDA-31-1…5 |
| Puede crear su cuenta | RF-CLI-22-1…8 |
| Los descuentos los ven todos; rige el mayor entre cantidad y monto, limitado por el tope | RF-TDA-29-4, RF-TDA-30-1 (D2, D3) |
| A revisar: registro propio y opiniones (MSF-1091); registro y botón únicos son ideas de Nicolás | D14, D18; interruptores y banderas que apagan sin migrar |

## Criterios de aceptación

**Estado de banderas**: salvo indicación, F-TDA-29 y F-TDA-30 se prueban con `tienda_pedidos` y `tienda_descuentos_a_la_vista` **encendidas**; los de monto, además con `descuento_total` encendida (y tramos cargados); F-CLI-22, con `tienda_cuenta_desde_pedido` encendida. Los CA «apagada» lo dicen. Cada pgTAP fija las banderas en ambos sentidos; el E2E las fija con `fijarBandera` (service-role solo en el setup, restaurada en el `finally`; precedente `apps/web/e2e/precios-masivos.e2e.ts:13-23`). Permisos: visitante = `anon`; «cuenta» = `authenticated` con cuenta activa en esa tienda; el panel, Administrador con `empresas` = edición. **Números de referencia**: precios de la tienda con IVA visible; salvo que se diga otra cosa, un producto cuesta **neto $ 10.000 + IVA 21 % = $ 12.100**; tramos de MSF-1078 «desde $ 100.000,00 → 3 %» y «desde $ 250.000,00 → 5 %».

| ID | Criterio | Historia |
|---|---|---|
| CA-TDA-29-1 | Producto con Pack 5 u./5 % y Caja 10 u./10 % sobre $ 5.000: el visitante ve las dos filas con $ 4.750 y $ 4.500 c/u; con 7 unidades resalta Pack y el botón dice «· $ 33.250» | US1 |
| CA-TDA-29-2 | Con el interruptor «por cantidad» apagado, la bandera apagada, sin escalas o con producto no visible la ficha es idéntica a la actual (se prueba cada caso) y la RPC responde el **mismo** `{estado:'error'}` sin distinguir host, producto, interruptor ni bandera; el consumo del cupo es el mismo en todos los casos; no hay respuesta `ok` con `mostrar` falso | US1 |
| CA-TDA-29-3 | «−» no baja de 1, «+» no pasa de 9.999, escribir otra cosa no rompe; «Agregar al pedido» con 6 suma 6 a la lista (la llamada a `agregar(productoId, 6)`) y anuncia el resultado | US1 |
| CA-TDA-29-4 | Cuenta mayorista con lista −20 %: las filas muestran sus precios; el visitante ve los públicos; la tabla «Tus precios por cantidad» no aparece con el cuadro y sí con el interruptor apagado | US1 |
| CA-TDA-29-5 | La respuesta trae solo las claves del contrato (sin costo, lista, máximo ni cotización); un `producto` de otra organización o de otra tienda responde igual que uno inexistente; 61 llamadas por minuto del mismo visitante dan `limite` y un fallo forzado **después** del cupo no lo devuelve (el cupo sobrevive) | US1 |
| CA-TDA-29-6 | Tarjeta: apagar un interruptor y «Guardar y publicar» oculta lo correspondiente en la tienda; «Descartar» lo vuelve; sin publicar, el público no ve el cambio; un usuario sin edición en Empresas no puede cambiarlos; el borrador de otra tienda no se toca; la etiqueta del primer interruptor es «Barra «te falta tanto para el próximo descuento»» y la del segundo la del prototipo; un guardado de categorías o productos **sin** la clave `descuentos` no cambia los interruptores; restaurar una versión no los cambia | US1 |
| CA-TDA-29-7 | `tienda_descuentos_vista` no admite `insert`/`update` directo como `authenticated`, no es visible para `anon`, tiene todas sus columnas decididas en `exportacion_total_columnas` (`exportacion_total.test.sql:216,224` en verde) y está aislada por organización | US1 |
| CA-TDA-29-8 | Cambiar la empresa activa en el panel con la pestaña abierta y cambios sin guardar avisa, recarga los interruptores de la nueva tienda y no guarda nada de la anterior | US1 |
| CA-TDA-29-9 | **Más de 12 escalas y tope**: con un producto de 15 escalas la RPC devuelve las 12 primeras por unidades ascendente con `mas_escalas = true` y el cuadro muestra «y más escalas»; **con una cantidad que cae en la 13.ª escala**, `para_cantidad` trae el precio unitario y el total de esa escala calculados en el servidor y el botón los muestra; con máximo del producto de 6 % una escala nominal de 10 % se muestra como 6 % (y su precio es el del 6 %); ninguna fila trae un % mayor al que produce su precio; el cupo y la respuesta uniforme `error` no cambian. En F-TDA-29 `hay_monto` es `false` y no aparece la frase «Cuanto más suma tu pedido…» | US1 |
| CA-TDA-29-10 | Publicar con los interruptores cambiados registra el evento existente de publicación con empresa, número de versión y área, **sin** correo, nombre ni importes | US1 |
| CA-TDA-29-11 | La caché de la ficha: una sesión con lista −20 % y luego cerrar sesión (o entrar otra cuenta) **no** sirve los precios de la primera; el cuadro se recarga al iniciar o cerrar sesión | US1 |
| CA-TDA-29-12 | **Cantidad y estados**: cambiar la cantidad pide `para_cantidad` una sola vez tras 400 ms y solo si pasa de la fila 12; una respuesta tardía de una cantidad anterior se descarta; mientras calcula y ante `limite` o `error` el botón muestra «Agregar al pedido» sin monto y agregar igual revalida la lista en el servidor; el cuadro se cachea por sesión + host + producto y `para_cantidad` no | US1 |
| CA-TDA-30-1 | **Cantidad contra monto**: visitante con 30 u. de un producto de $ 12.100: total base $ 363.000,00 ≥ 250.000 → 5 % → c/u $ 11.495, Total $ 344.850,00, Descuentos $ 18.150,00. Con escala 10 %/10 u. y total base $ 121.000 (3 %) rige la escala (10 %); con escala 10 % y **máximo 8 %** rige 8 %; nunca se suman | US2 |
| CA-TDA-30-2 | **Barra**: con total base $ 210.000,00 dice «Te faltan $ 40.000,00 para el 5 % de descuento» y «Ya tenés 3 % por monto»; en el último tramo, «¡Alcanzaste el descuento máximo!»; sin tramo alcanzado, «Todavía sin descuento por monto» | US2 |
| CA-TDA-30-3 | **Tope**: cuando el descuento calculado (escala o tramo) es 8 % y el máximo del producto es 3 %, la línea muestra «Este producto admite hasta 3 % de descuento»; con máximo 0 % sobre una escala que existe, muestra «Producto en oferta: no suma descuento»; un producto **sin escala** con máximo 0 % **no** muestra nota; si el tope no frenó nada, `tope_pct` es nulo | US2 |
| CA-TDA-30-4 | **Los dos totales**: cuenta mayorista con **lista −20 %**, producto A 5 u. (normal $ 9.680 c/u con IVA) y producto B 10 u. con escala −25 %/10 u. ($ 9.075 c/u). **Tienda con IVA**: Subtotal $ 181.500,00 (15 × 12.100), Total $ 139.150,00 (5 × 9.680 + 10 × 9.075), Descuentos $ 42.350,00. **Tienda sin IVA (mismos productos)**: Subtotal $ 150.000,00 (15 × 10.000), Total $ 115.000,00 (5 × 8.000 + 10 × 7.500), Descuentos $ 35.000,00, con «(con IVA)» en la barra. En ambos **Subtotal − Descuentos = Total** y Total = `total_referencia`. El tramo se mide sobre el `total_base_tramos` con IVA $ 181.500,00 (3 %), pero como el 3 % ($ 9.700 neto) no baja el menor de cada línea (lista $ 8.000, escala $ 7.500) rige lista y escala; la barra dice «Te faltan $ 68.500,00 para el 5 % de descuento». La consulta guarda en `consulta_items.precio_referencia` el mismo precio que ve la lista y la cotización y el presupuesto creado usan el mismo tramo y guardan el snapshot de MSF-1078 | US2 |
| CA-TDA-30-5 | Bandera `tienda_descuentos_a_la_vista` apagada: las claves nuevas van en `null` y la pantalla es la de hoy; `descuento_total` apagada o tienda apagada o sin tramos: precios idénticos a los de antes (paridad pgTAP bit a bit) | US2 |
| CA-TDA-30-6 | Interruptor de la barra apagado: no hay barra ni marcas, el precio y la etiqueta «Por monto» siguen; interruptor «por cantidad» apagado: no hay etiqueta de cantidad, el precio sigue | US2 |
| CA-TDA-30-7 | Un total, % o tramo en el `jsonb` de ítems se ignora y ninguna firma pública lo recibe; ninguna función con `p_total_referencia` o `p_total_base_tramos` la ejecuta un rol de la API (test de catálogo); el visitante no ve costo, cotización ni la lista de precios de nadie | US2 |
| CA-TDA-30-8 | Agregar, quitar o cambiar la cantidad hasta cruzar de tramo recalcula todas las líneas al revalidar; con 50 líneas y 9.999 unidades no hay desborde y un total base **mayor que $ 999.999.999.999,99** responde `invalido` | US2 |
| CA-TDA-30-9 | El encabezado dice «Mi lista de pedido» y el resumen «Resumen y envío»; el indicador «Mi lista (N)» del encabezado cuenta productos distintos (no unidades) y se actualiza al agregar o quitar | US2 |
| CA-TDA-30-10 | **Bordes numéricos**: con IVA redondeado por línea, un neto de $ 206.611,57 da $ 250.000,00 (entra al 5 %) y $ 206.611,56 da $ 249.999,99 (no entra, sigue en 3 %); con escala de 5 u., 4 u. no tiene escala y 5 u. sí; **en un empate exacto** rige el orden normal → escala → total: tramo contra escala → escala; tramo contra promoción → **tramo** (origen «Por monto»); la promoción rige solo si es **estrictamente menor** que el mejor de los tres | US2 |
| CA-TDA-30-11 | **`hay_monto` y frase** (RF-TDA-30-8): con la bandera `descuento_total`, el interruptor de la tienda y ≥ 1 tramo, `descuentos_ficha_por_dominio` devuelve `hay_monto = true` y la ficha muestra «Cuanto más suma tu pedido, menos pagás. Además, llevando varias unidades:» (no en el celular, sin revelar montos); con cualquiera apagado o sin tramos, `false` y sin frase; la RPC recreada conserva su contrato de F-TDA-29 (pgTAP de ambos sentidos) | US2 |
| CA-TDA-30-12 | **«Precio a confirmar»**: una línea sin precio no suma a Subtotal, Descuentos, total base ni barra; con una lista donde **ninguna** línea tiene precio el resumen muestra «—», no hay barra y el texto sigue diciendo «Total de referencia (sin los productos con precio a confirmar)» | US2 |
| CA-TDA-31-1 | El resumen tiene un solo botón «Enviar pedido»; no existen «Pedir presupuesto» ni la línea de consulta; el visitante ve «Tu nombre y un correo o teléfono», y sin nombre o contacto el error vigente con el foco en el primer campo | US3 |
| CA-TDA-31-2 | Visitante: «Enviar pedido» abre «¿Enviamos tu pedido? 2 productos · total $ … No se cobra nada.»; «Volver a mi lista» cierra sin enviar; «Sí, enviar» crea **una** consulta (doble clic y reintento con la misma clave no duplican) y muestra «Recibimos tu pedido» | US3 |
| CA-TDA-31-3 | Cuenta: «Enviar pedido» cotiza, muestra el detalle, «Sí, enviar» crea el presupuesto y muestra «Pedimos tu presupuesto Nº …» con «Ver en Mi cuenta»; con el tope de la cuenta aparece «Enviar como consulta» y envía la consulta | US3 |
| CA-TDA-31-4 | Lista vacía: «Enviar pedido» no abre nada y avisa «Tu lista está vacía.»; un producto que deja de estar disponible se saca y avisa antes de confirmar | US3 |
| CA-TDA-31-5 | Cambiar de empresa no aplica (la tienda es una por dominio); recargar la página conserva la lista y no reenvía | US3 |
| CA-TDA-31-6 | Bajo el botón hay **una** nota según el estado: visitante «No se cobra nada. El equipo confirma precios y disponibilidad.»; cuenta «Antes de confirmar ves tus precios con IVA. Queda como presupuesto en «Mi cuenta».»; nunca las dos ni ninguna | US3 |
| CA-CLI-22-1 | Visitante con correo y bandera encendida: tras el envío aparece la oferta; con teléfono, con cuenta, con la bandera apagada o sin envío, no aparece | US4 |
| CA-CLI-22-2 | **Solicitar**: «Crear mi cuenta» con un correo nuevo **no crea** cliente, usuario de Auth, cuenta ni vínculo (se comprueba en la base y en Auth) y **no registra consentimiento**; solo guarda el hash del token y manda el correo de confirmación al correo de la consulta. **Plantilla fija (D33)**: asunto y cuerpo contienen solo el nombre de la tienda (escapado) y el enlace con el dominio canónico de la tienda, **aunque el `host` del cuerpo sea otro**; un test busca en asunto y cuerpo que no aparece el nombre, el teléfono ni el texto del pedido | US4 |
| CA-CLI-22-3 | **Ver y confirmar**: abrir el enlace no consume el token ni crea nada y la página muestra «Tu cuenta en <tienda> con el pedido de N productos a nombre de <nombre>» (acción `ver`); «Es mío, crear mi cuenta» (con el nombre editado) lo consume una vez y crea, de forma atómica, usuario (confirmado), cliente minorista habilitado solo en esa tienda, cuenta `origen = 'pedido'` con `privacidad_aceptada_en` = hora de la confirmación y vínculo de la consulta, con los eventos `creada` y `cuenta.creada_desde_pedido` (D38); dos confirmaciones simultáneas crean **una** sola cuenta; un token vencido, usado, descartado o inexistente responde lo mismo `{ok:false}` y la página ofrece «Olvidé mi contraseña»; **`ver` y `descartar` responden el mismo `{ok:false}`** sin nombre ni conteo ante una oferta inexistente, vencida, usada, descartada o de otra tienda (D48), y **`descartar` sobre una oferta ya confirmada o con cuenta creada no tiene efecto** ni marca `descartada_en`; **«No fui yo»** invalida el token, no libera el tope de 24 h y no envía más correos | US4 |
| CA-CLI-22-4 | **Correo existente**: un correo que ya es de un cliente, de un usuario del panel o de otra organización, o una variante con `+alias` (y con puntos en Gmail): misma respuesta `{ok: true}` y no se crea nada; con cuenta activa en esa tienda sale el correo de recuperación, **contado en el mismo tope de 24 h**; un tercero no puede dejar un usuario de Auth sin `invited_at` que bloquee `invitar-miembro` (probado: tras «solicitar» sin confirmar, `invitar-miembro` al mismo correo funciona). **Tiempo:** que el tiempo no delate el caso **no es medible en pgTAP** (límite declarado, como D30); el mecanismo es responder de inmediato y hacer la consulta y el envío en segundo plano (`EdgeRuntime.waitUntil`, como `recuperar-clave-cliente/index.ts:30-36`), y `handler.test.ts` comprueba que la respuesta se resuelve **sin esperar** el envío (la promesa del envío queda pendiente) | US4 |
| CA-CLI-22-5 | **Token**: 256 bits generados en la función (no la `clave_envio`), solo su hash en la base, vence a los 30 minutos, no aparece en ninguna respuesta, log ni evento (se busca en las salidas del test); una `clave_envio` ajena, inventada o de otra tienda da la misma respuesta sin crear nada | US4 |
| CA-CLI-22-6 | **Fallos y huérfanos**: cada fila de la tabla «Camino de fallos de `confirmar`» tiene su caso en `handler.test.ts` y, del lado base, en pgTAP (incluida **la caída entre `createUser` y `registrar_auth_user_oferta`**, que deja un usuario **sin id registrado**: el test comprueba que no se reutiliza como propio y queda detectable por la consulta de limpieza); compensación **por id**; `createUser` «ya existe» solo se reutiliza si el id está registrado en **esta** oferta; un error de Auth que no es «ya existe» se registra (solo código) y no se traga | US4 |
| CA-CLI-22-7 | **Topes**: la 6.ª solicitud de un visitante en una hora, la 31.ª de una red, la 201.ª de una tienda y la 1.001.ª de la plataforma no envían correo y responden igual `{ok:true}`; un segundo correo a la misma dirección normalizada y tienda en 24 h no sale; el tope de 24 h **se libera** si el envío falló antes de salir (`correoNoSalio` estricto, D44: solo configuración o corte de la fase de conexión, por nombre de Deno `ConnectionRefused`/`NotFound` o código de Node `ECONNREFUSED`/`ENOTFOUND`/`EHOSTUNREACH`; no ante `ConnectionReset`, `BrokenPipe`, `ConnectionAborted`, `TimedOut`, `ECONNRESET`, `EPIPE`, `ECONNABORTED`, timeouts posteriores ni error desconocido) y **no** si salió; los topes **sobreviven** a un fallo posterior; **orden angosto → ancho**: si un ámbito angosto rechaza, **no se consumen los anchos** (pgTAP sobre `consumir_cupo_cuenta_tienda`); los **cinco topes** (5/h visitante, 30/h red, 200/h tienda, 1.000/h plataforma y 1 por correo y tienda cada 24 h) se prueban uno por uno, incluida la solicitud 1.001.ª; un host inexistente responde igual, consume solo una fila por visitante y por red (`cuenta-tienda-visitante|sin-tienda|…`) y **no crea filas por host crudo**; con `CUENTA_TIENDA_PROXY_SALTOS` en 0 o en 1 se toma la IP esperada. **`confirmar` no gasta** los topes de solicitar: con los topes de solicitar agotados (global, plataforma y 24 h) un token válido confirma; agotado **su propio** cupo responde `{ok:false, reintentar:true}` (429), nunca `{ok:true}`, y la página dice «Probá de nuevo en unos minutos»; a las 24 h se podan las filas del tope y a 1 h de vencida la oferta sin confirmar, cada poda por separado | US4 |
| CA-CLI-22-8 | El navegador no puede elegir el correo (un campo extra se ignora en `solicitar`) ni ejecutar las funciones de servicio (`service_role` solo); en `confirmar` solo aporta `nombre` (1 a 120 caracteres); ningún registro del servidor ni la Actividad lleva correo, nombre, IP ni token | US4 |
| CA-CLI-22-9 | «No, gracias» y «Cerrar» terminan la oferta sin efectos; con la bandera apagada la función responde lo mismo sin tocar datos; la cuenta creada no tiene lista ni descuento; una cuenta de origen `pedido` con 5 opiniones pendientes recibe el rechazo genérico en la sexta, y con 50 pendientes sumadas de cuentas `pedido` de la tienda recibe el mismo rechazo en la siguiente, sin decir cuál tope fue; una cuenta de origen `panel` sigue opinando con la cola llena; las opiniones quedan pendientes de moderación | US4 |
| CA-CLI-22-10 | `publico.capacidades_pedido_por_dominio(host)` devuelve solo `{estado, cuenta_desde_pedido}`, idéntica ante host desconocido y bandera apagada, ejecutable por `anon` y `authenticated` y en las dos listas cerradas de `anon`; la oferta de la pantalla depende de ella | US4 |
| CA-CLI-22-11 | La función nueva está en `package.json`, `validate.yml`, `tests-afectados.mjs` y `.env.example`, y su documentación en `docs/acceso-ingreso.md` y `docs/tecnico/cuenta-web-cliente.md` está actualizada (`pnpm docs:check` y los tests de `scripts/` en verde) | US4 |
| CA-CLI-22-12 | **Página `/confirmar-cuenta`**: borra `#t=` de la URL tras leerlo (`history.replaceState`), declara `no-referrer`, no carga scripts de terceros, se sirve con `Cache-Control: no-store`, muestra el enlace a la política y el aviso de aceptación; test de Vitest de cada punto | US4 |
| CA-CLI-22-13 | **Infraestructura de cupo, RLS, índice y exportación**: el `check cupo_publico_ip_ambito_valido` (mismo nombre) admite los seis ámbitos nuevos y rechaza uno inválido (`23514`), sin cambiar `newsletter_cupo_por_ip.test.sql:49-75,168-170` salvo sumar ese caso; insertar y actualizar `dominio.clientes` como `service_role` y como `authenticated` (vía política) **sigue funcionando con el índice funcional presente**; el volcado de exportación **no contiene** `correo_hash` ni `token_hash` (ni en `siguiente`); las dos tablas `pedido_*` tienen política `denegar_todo` y índices que cubren cada FK compuesta (`seguridad_global_higiene_base.test.sql:124-129,161-177` en verde); el índice funcional de `clientes` se usa (`analyze` + `set local enable_seqscan = off` + `explain` con 10.000 filas); las columnas no exportables pasan de tres a cinco en `exportacion_total.test.sql:187-192` | US4 |
| CA-CLI-22-14 | **Permisos de las once RPC de servicio** (D45): `has_function_privilege` devuelve falso para `anon` y `authenticated` y verdadero para `service_role` en cada firma; `liberar_cupo_correo_cuenta(oferta, reclamo)` borra solo el reclamo de ESE intento y es idempotente: una liberación tardía con un `reclamo_id` viejo **no** borra un reclamo posterior; **`oferta_cuenta_para_reparar.reutilizable`** (D47) en los **ocho** motivos: `propio` → `true`; `sin_registro`, `sin_usuario`, `correo_distinto`, `registrado_en_otra_oferta` (con el índice único parcial de `pedido_ofertas_cuenta(auth_user_id)` disparado en dos ofertas activas), `con_cuenta`, `con_organizacion` y `con_ingreso` → `false`; **`crear_cuenta_desde_oferta` revalida en su transacción** (D49): un `p_auth_user` distinto del registrado, inexistente en `auth.users`, con correo de otro dueño o presente en dos ofertas se rechaza sin efectos y, con dos confirmaciones concurrentes sobre la misma oferta, una sola gana; **`crear_cuenta_desde_oferta` normaliza el nombre** (recorta, descarta caracteres de control y saltos de línea, 1 a 120) | US4 |
| CA-DT-1 | Todas las tablas nuevas tienen RLS y `grant … to service_role`; `anon` no ejecuta nada nuevo salvo `descuentos_ficha_por_dominio` y `capacidades_pedido_por_dominio`; las funciones `private` nuevas y recreadas no son ejecutables por ningún rol de la API y las RPC nuevas llevan `search_path = ''`. **Reemplazo del test de MSF-1078 (CE-2): test de igualdad de conjuntos** que falla si una RPC pública devuelve una clave de descuento por total fuera de D9 **o** si le falta una de D9 | todas |
| CA-DT-2 | Aislamiento entre organizaciones y tiendas en todas las funciones; el DER (`pnpm der:check`) y la exportación total reflejan las tablas y columnas nuevas (D28), sin haber redefinido `conjuntos_exportacion_total()` | todas |

## Verificación por requisito

pgTAP para tablas, RPC, precio de línea, contrato de respuestas, paridad, catálogo de privilegios y exportación; Vitest para la ficha, la lista, el diálogo, la oferta, la tarjeta y la Edge Function (`handler.test.ts`); un E2E por historia. Detalle en `plan.md` y `tasks.md`.

## Matriz pantalla↔criterios

`pnpm prototipo:inventario` sobre las seis pantallas (inventarios versionados). El inventario **no recoge** lo que las maquetas arman por código (cuadro de escalas, barra, resumen, diálogos, tarjeta de interruptores, mensajes, encabezados y notas); se suma a mano.

| Ítem del prototipo | Dueño | Nota |
|---|---|---|
| `TiendaProducto` y `TiendaProductoM` · botón (`TiendaProducto.inventory.json:20`, `TiendaProductoM.inventory.json:8`) «Agregar al pedido · ·» (total) | CA-TDA-29-1, CA-TDA-29-3 | Reemplaza «Agregar a la lista» en la ficha |
| `TiendaProducto` y `TiendaProductoM` · «−», cantidad y «+» (a mano) | CA-TDA-29-3 | Nuevo en la ficha |
| `TiendaProducto` y `TiendaProductoM` · cuadro «Comprá surtido y pagá menos» con sus filas (a mano) | CA-TDA-29-1, CA-TDA-29-2, CA-TDA-29-4, CA-TDA-29-11 | El celular sin la frase y con «· N u.» |
| `TiendaProducto` · frase «Cuanto más suma tu pedido…» (a mano) | CA-TDA-30-11 | Solo con `hay_monto` (RF-TDA-29-2, RF-TDA-30-8) |
| `TiendaProducto`, `TiendaProductoM` y `TiendaMiLista` · botón «Mi lista (·)» (`TiendaMiLista.inventory.json`, botones) | CA-TDA-30-9 | Ya existe (`IndicadorLista`); se prueba que cuenta productos distintos también en la pantalla de la lista |
| `TiendaProducto`, `TiendaMiLista` · barra superior (`MundoJC`, buscador, «Ver todos los resultados →», «Inicio», «Contacto», categorías) | — | **Fuera de alcance**: sin cambios |
| `TiendaProducto` · foto, «CÓD.», «En stock», «c/u», descripción | — | **Fuera de alcance**: sin cambios |
| `TiendaMiLista` y `TiendaMiListaM` · encabezado «Mi lista de pedido» y «Resumen y envío» (a mano) | CA-TDA-30-9 | Textos de la maqueta |
| `TiendaMiLista` y `TiendaMiListaM` · líneas: nombre, «$ c/u», «Quitar», «−», cantidad, «+», bruto, neto | CA-TDA-30-1, CA-TDA-30-4 | El bruto/neto y el precio sale del servidor; `MiniaturaProducto` con zoom en la línea (regla del repo) |
| Etiqueta de la línea («Caja −10 %», «Por monto −5 %») y notas del tope | CA-TDA-30-1, CA-TDA-30-3, CA-TDA-30-6 | A mano |
| Barra de progreso, mensaje, «Ya tenés…», marcas de tramos | CA-TDA-30-2, CA-TDA-30-6, CA-TDA-30-10 | A mano; oculta con el interruptor de la barra |
| Resumen «Subtotal», «Descuentos», «Total» | CA-TDA-30-4, CA-TDA-30-12 | Reemplaza «Total de referencia» de la tienda (`total-referencia`); el panel conserva el suyo (ver plan) |
| «Tu lista está vacía.» | CA-TDA-31-4 | Existente |
| Campos «Nombre» y «Correo o teléfono» y el texto «Tu nombre y un correo o teléfono» | CA-TDA-31-1 | **Diferencia anotada**: se conservan los textos de error vigentes (`MENSAJES_PEDIDO`), que el servidor ya usa, en vez de los más cortos de la maqueta |
| «Enviar pedido» (resumen) | CA-TDA-31-1 | Un solo botón |
| Nota «No se cobra nada. El equipo confirma precios y disponibilidad.» (visitante) | CA-TDA-31-6 | Bajo el botón |
| Nota «Antes de confirmar ves tus precios con IVA. Queda como presupuesto en «Mi cuenta».» (cuenta) | CA-TDA-31-6 | Bajo el botón |
| Diálogo «¿Enviamos tu pedido?», «Volver a mi lista», «Sí, enviar» (visitante) | CA-TDA-31-2 | |
| Diálogo «¿Enviamos tu pedido?» con cuenta (detalle de la cotización) y «Enviar como consulta» ante el tope | CA-TDA-31-3 | Adiciones declaradas |
| «Recibimos tu pedido», «Te vamos a contactar. No se cobró nada.» | CA-TDA-31-2 | Se conserva el texto vigente de `ConfirmacionPedido` |
| «¿Querés crear tu cuenta?», política de privacidad, «Crear mi cuenta», «No, gracias» | CA-CLI-22-1, CA-CLI-22-2 | Enlace a la política vigente de la tienda (`tiendaLegal`) |
| «Te mandamos un correo para elegir tu contraseña.» y «Cerrar» | CA-CLI-22-2, CA-CLI-22-9 | **Diferencia anotada**: «…para confirmar tu dirección y elegir tu contraseña.» (D16) |
| Página `/confirmar-cuenta`: «Tu cuenta en … con el pedido de N productos a nombre de …», nombre editable, «Es mío, crear mi cuenta» y «No fui yo» | CA-CLI-22-3, CA-CLI-22-12 | **Adición declarada** (no está en el prototipo; D24, D43) |
| «Viendo: visitante sin cuenta / cliente con cuenta» | — | **Fuera de alcance**: control de la maqueta que la guía dice no implementar |
| `StoreCatalogo` y `SJ_StoreCatalogo` · tarjeta «Descuentos a la vista» y sus dos interruptores (a mano) | CA-TDA-29-6 | Una maqueta por tienda: el contenido es el mismo |
| `StoreCatalogo` y `SJ_StoreCatalogo` · etiqueta «Barra «te falta tanto para el próximo descuento»» y la del otro interruptor | CA-TDA-29-6 | Textos exactos |
| `StoreCatalogo` / `SJ_StoreCatalogo` · «Descartar», «Guardar y publicar», diálogos «Publicar cambios» y «Descartar cambios» con «Cancelar» y «Publicar» | CA-TDA-29-6, CA-TDA-29-10 | Ya existen; ahora incluyen los interruptores |
| `StoreCatalogo` / `SJ_StoreCatalogo` · tabla Producto/Precio/Stock/Visible/Destacado, «Categorías visibles», pestañas, «Empresas», «Cambiar a … ↔», «Ver tienda» | — | **Fuera de alcance**: sin cambios |
| **Empresa activa** | D19 | **Tienda pública**: no aplica, cada dominio es una tienda y no hay selector de empresa; el test cambia de dominio/tienda y comprueba que no se mezclan precios ni interruptores (CA-TDA-29-5). **Panel (tarjeta)**: opera sobre la empresa activa de la barra superior, sin «Todas mis empresas»; al cambiar la empresa se avisa por cambios sin guardar, se recarga el borrador de la nueva tienda y se descartan selecciones sin guardar (CA-TDA-29-8) |

No se absorbe en otra pantalla: la tarjeta vive en la pestaña «Catálogo visible» de cada tienda y el resto son pantallas de la tienda pública. **Carga infinita**: no aplica (la lista de pedido tiene hasta 50 líneas y el cuadro hasta 12 filas; sin listados nuevos). **Ayuda y manual**: entrada de ayuda de la tarjeta y del pedido de la tienda (`apps/web/src/ayuda/contenidos/…`, que avisa que **el correo puede no llegar** y que el nombre de cada escala lo ve todo el mundo), mapeo en `apps/web/src/ayuda/manualPorDestino.ts` y capturas (`pnpm docs:capturas`).

## Flujos

1. **Configurar** (panel): «Catálogo visible» → tarjeta «Descuentos a la vista» → interruptores → «Guardar y publicar».
2. **Mirar y elegir** (ficha): ver el cuadro → elegir unidades → «Agregar al pedido».
3. **Armar el pedido** (Mi lista): ver etiquetas, barra y resumen; el servidor revalida cada cambio.
4. **Enviar**: «Enviar pedido» → «¿Enviamos tu pedido?» → «Sí, enviar» → «Recibimos tu pedido» (o «Pedimos tu presupuesto Nº …»).
5. **Crear la cuenta**: «Crear mi cuenta» → correo de confirmación → enlace `/confirmar-cuenta#t=…` → «Es mío, crear mi cuenta» (o «No fui yo», que descarta la oferta y no crea nada; con el primero se crea la cuenta) → correo de Auth → elegir la contraseña en `/definir-contrasena`.

## Alcance y límites

- **Vigencia del monto**: el tramo rige en la tienda solo cuando el equipo técnico enciende `descuento_total` (MSF-1078); hasta entonces la barra no aparece (sin tramos activos) y los precios no cambian.
- **Precio de la lista de pedido**: sigue siendo de **referencia** y sin el descuento personal de la ficha del cliente (como hoy); el presupuesto de quien tiene cuenta usa el motor completo, por eso puede ser menor. El **panel** (`BloquePedido.tsx:73-74`, `DetallePedido.test.tsx:67`) conserva su texto «Total de referencia» y su `data-testid="total-referencia-pedido"`: no cambia.
- **Escalas**: el cuadro muestra las escalas del producto tal cual (nombre incluido) a todo el mundo; el Administrador debe saberlo al nombrar un concepto (lo dice la ayuda).
- **Cuenta por pedido**: solo correos nuevos; un cliente existente se gestiona desde el panel («Crear cuenta web»). **El buzón se confirma antes de crear nada** (D14). El correo puede no llegar y la ayuda lo avisa. **Efectos reales declarados (D33):** cualquier visitante con **su propio pedido** puede disparar **un** correo de confirmación hacia un tercero por correo y tienda cada 24 h, sin conocer ninguna `clave_envio` ajena; consecuencias: (1) bombardeo acotado a 1 por correo y tienda cada 24 h y a los topes de D27; (2) bloqueo de 24 h de la víctima para crear **su** cuenta por pedido (aceptado: el correo sin confirmar no crea nada; **la víctima sin cuenta previa, lo típico con `enable_signup` apagado, no puede «entrar» ni «recuperar clave» y el atacante puede repetir el bloqueo cada 24 h por correo y tienda sin que la víctima vea error**; camino de salida comprobable: el comercio le crea la cuenta desde el panel con «Crear cuenta web»); (3) agotar el tope de 200/h de una tienda para cortar altas por una hora (acotado por los topes por visitante, red y plataforma de 1.000/h). La plantilla fija de D33 impide que el correo lleve texto del atacante. (4) **Suplantación de contenido**: la víctima ve el pedido que eligió el atacante hasta que toca «No fui yo» o corrige el nombre (D43). (5) **Plataforma**: con unas 34 redes a 30/h se agota el tope de 1.000/h y no salen confirmaciones de alta durante una hora en **todas** las tiendas; barrera: topes por visitante y por red y bandera apagable; **aceptado expresamente**.
- **Huérfano de Auth sin id registrado**: si el proceso muere entre `createUser` y `registrar_auth_user_oferta` (o falla el registro y también `deleteUser`) queda un usuario que hace que `invitar-miembro` responda 409 a ese correo; barrera comprobable: un log de solo código y la **consulta de limpieza de `docs/acceso-ingreso.md`**; se acepta porque exige una caída en una ventana de milisegundos.
- **Opiniones (D18)**: unas 10 cuentas de origen `pedido` pueden llenar la cola de 50 pendientes y frenar las opiniones de cuentas nuevas de origen `pedido` de esa tienda hasta que el moderador la vacíe; barreras en D18; aceptado expresamente.
- **Vista previa** de la tienda: no muestra descuentos (precios en vivo).

## Riesgos y desvíos declarados

- **Superficie pública nueva** (ficha, oferta, Edge Function): cupo en la base, respuestas uniformes y datos mínimos (D15, D22, D27, D30); revisión de seguridad obligatoria en cada PR.
- **Dos calculadoras de precio** (lista de referencia y motor del panel) ya existían; esta épica las alinea con una sola función de línea y dos totales con nombres distintos (D29), y lo prueba con paridad.
- **Ramas en paralelo**: MSF-1078 redefine `precio_linea_venta_calculo` y adapta `motor_presupuesto_tienda`, y MSF-1096 toca la lista; cada migración parte de la última versión vigente en `origin/dokploy` y se renumera al integrar (CE-1 ordena 1078 antes de F-TDA-30).
- **Migraciones aditivas**; reversión en `plan.md`.

## Fuera de alcance

Pagos y reserva de stock · descuentos en tarjetas del catálogo y el buscador · editar los tramos (MSF-1078) o el tope (MSF-1087) · tramos por cliente · registro libre antes del pedido · reutilizar clientes existentes al crear una cuenta · notificaciones nuevas · cualquier pantalla no dibujada · CAPTCHA.
