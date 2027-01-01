# Feature Specification: Descuentos a la vista y pedido simple (F-TDA-29, F-TDA-30, F-TDA-31, F-CLI-22)

**Épica**: MSF-1083 (Cliente · Tienda · Descuentos a la vista y pedido simple) · **Spec**: `descuentos-en-la-tienda` · **Historias**: `F-TDA-29` Ficha con descuentos por cantidad y elección de unidades (P1, M) · `F-TDA-30` Barra de próximo descuento y descuentos en «Mi lista» (P1, M) · `F-TDA-31` Un solo botón «Enviar pedido» (P1, M) · `F-CLI-22` Crear la cuenta después de enviar el pedido (P2, M)
**Alcance de entrega**: `refine`, `supabase` y una Edge Function de `supabase/functions` (sin `kestra`, `superset` ni `workers`).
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
| Borrador y publicación de la tienda (`dominio.tienda_borrador`, área `catalogo`; pestaña «Catálogo visible» `pestanas/catalogo.tsx`) | **Existen y se extienden** con la tarjeta (F-TDA-29) |
| Cuenta web (`public.cuentas_cliente`, Edge Functions `invitar-cliente` y `recuperar-clave-cliente`): «no hay registro libre», `enable_signup = false` | **Existen**; el alta desde un pedido es nueva (F-CLI-22) |
| Tramos por total y motor con `p_total_referencia` (MSF-1078), bandera `descuento_total` | **No existen todavía** (`grep` en `supabase/` y `apps/web/src` sin resultados): solo la spec. Ver CE-1 |
| Tarjeta «Descuentos a la vista», cuadro «Comprá surtido y pagá menos», barra de progreso, resumen Subtotal/Descuentos/Total, diálogo «¿Enviamos tu pedido?», oferta «¿Querés crear tu cuenta?» | **No existen**: todo nuevo |

Las cuatro historias están **por hacer**.

## Condiciones de entrada

- **CE-1 (F-TDA-30)** MSF-1078 implementada al menos en F-PRE-22 y F-PRE-23 **y mergeada en `dokploy`**: tablas de tramos, `private.tramo_descuento_total`, `private.descuento_total_aplicable`, `private.total_referencia_comprobante`, motor `precio_linea_venta_calculo(… p_total_referencia)` y la bandera `descuento_total` (apagada). Hasta entonces F-TDA-30 no arranca (F-TDA-29, F-TDA-31 y F-CLI-22 no dependen de ella). Al arrancar se verifica con `grep` que cada función citada existe con esa firma; si cambió, el plan se ajusta, no el alcance.
- **CE-2 (F-TDA-30)** MSF-1078 **no** mezcla el descuento por total en la tienda (D16 de MSF-1078 queda superado por esta épica): su test genérico «ninguna RPC pública devuelve datos del descuento por total» se reemplaza por uno que permite **solo** las claves de D9 de esta épica.
- **CE-3** MSF-1132 (escalas, F-PRE-26…28) y MSF-1087 (tope) mergeados: **cumplida** (`20270615…20270619`, `20270617`).
- **CE-4 (F-CLI-22)** Antes de encender `tienda_cuenta_desde_pedido` en un entorno, el dueño confirma D14 y D16 y el texto de la política de privacidad que la tienda enlaza (`tiendaLegal`).

## Decisiones delegadas y supuestos a confirmar

Detalle en `decisiones.md`. Los marcados **(confirmar)** los resuelve el dueño; si no responde, rige lo escrito.

| # | Decisión | Estado |
|---|---|---|
| S1 | Los descuentos los ve todo el mundo; rige el precio menor sin sumar; el tope frena cantidad y monto (D2, D3) | Decidido (ticket) |
| S2 | Dos interruptores por tienda en el borrador; apagar solo oculta el aviso (D5) | Decidido (prototipo) |
| S3 | Bandera `tienda_descuentos_a_la_vista` apagada al crearse; el equipo técnico la enciende por SQL (D6) | Decidido (regla del repo) |
| S4 | Los tramos se miden con IVA; con precios sin IVA la barra lo aclara (D10) | **(confirmar)** |
| S5 | Un botón: visitante = consulta, cuenta = presupuesto; «Enviar como consulta» solo en el tope de la cuenta (D12) | **(confirmar)** |
| S6 | Registro propio mínimo: solo tras un pedido, solo correos nuevos, bandera apagada (D14, D16, D17) | **(confirmar)** |
| S7 | La cuenta creada por pedido puede opinar, con moderación (D18) | **(confirmar)** |

## Modelo de datos (DER)

Dos tablas nuevas en `dominio` (datos de negocio de la tienda; Principio VII verificado objeto por objeto: las banderas son filas de la tabla de plataforma existente, y `cuentas_cliente` ya vive en `public`, donde se le suman dos columnas nulables/con valor por defecto, aditivas). Las RPC públicas viven en `publico`, las de gestión en `public` y el cálculo en `private`.

| Tabla | Estado | Cambio |
|---|---|---|
| `dominio.tienda_descuentos_vista` | nueva | Los dos interruptores de «Descuentos a la vista» de cada tienda |
| `dominio.pedido_ofertas_cuenta` | nueva | Oferta de un solo uso para crear la cuenta tras un pedido |
| `public.cuentas_cliente` | alterada | Origen de la cuenta y fecha de aceptación de la política de privacidad |
| `dominio.tienda_borrador` | existente | El valor jsonb de `catalogo` gana la clave `descuentos` (sin cambio de esquema) |
| `dominio.consultas` | existente | La consulta del pedido se vincula al cliente recién creado |
| `dominio.empresas` | existente | Tienda dueña de los interruptores y de las ofertas |
| `dominio.clientes` | existente | Fila nueva por cada cuenta creada desde un pedido (minorista) |

```mermaid
erDiagram
  empresas ||--o| tienda_descuentos_vista : "configura"
  empresas ||--o{ pedido_ofertas_cuenta : "ofrece en"
  consultas ||--o| pedido_ofertas_cuenta : "origina"
  empresas ||--o| tienda_borrador : "prepara"
  clientes ||--o{ cuentas_cliente : "tiene"
  empresas ||--o{ cuentas_cliente : "en la tienda"
  clientes ||--o{ consultas : "envía"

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
    uuid empresa_id FK "nueva: FK compuesta (empresa_id, organizacion_id)"
    uuid consulta_id FK "nueva: unique"
    uuid clave_envio "nueva: unique con empresa_id"
    timestamptz vence_en "nueva: creada + 30 minutos"
    timestamptz usada_en "nueva: nulo hasta usarse"
    timestamptz creada_en "nueva"
  }
  cuentas_cliente {
    uuid id PK
    uuid cliente_id FK
    uuid empresa_id FK
    text estado
    text origen "nueva: panel o pedido, default panel"
    timestamptz privacidad_aceptada_en "nueva: nulo si la creó el panel"
  }
  tienda_borrador {
    uuid empresa_id PK
    jsonb catalogo "alterada: el valor gana la clave descuentos (barra, cantidad)"
  }
  consultas {
    uuid id PK
    uuid empresa_id FK
    uuid cliente_id FK
    text contacto
  }
  clientes { uuid id PK }
  empresas { uuid id PK }
```

Coherencia: las dos tablas nuevas apuntan a `empresas (id, organizacion_id)`; `pedido_ofertas_cuenta` es único por `(empresa_id, clave_envio)` y por `consulta_id`, tiene `check (vence_en > creada_en)`. `cuentas_cliente.origen` lleva `check (origen in ('panel','pedido'))` y `privacidad_aceptada_en` es obligatoria si `origen = 'pedido'` (`check`). Ambas tablas nuevas entran en la exportación total (`private.exportacion_total_columnas` y `conjuntos_exportacion_total()`), con `grant … to service_role` y RLS (D21 del plan). Las ofertas vencidas o usadas se podan al crear otra (patrón de `tienda_envios`).

## User Scenarios & Testing *(mandatory)*

### US1 · Ficha con descuentos por cantidad y elección de unidades (F-TDA-29) — P1

Quien abre una ficha ve debajo del precio el cuadro «Comprá surtido y pagá menos» con las escalas del producto (p. ej. «Pack · desde 5 u. · −5 % · $ 4.750 c/u») y resalta la que alcanza con la cantidad elegida. Con «−» y «+» elige cuántas unidades; el precio por unidad y el total del botón «Agregar al pedido · $ …» cambian; al tocarlo suma esa cantidad a su lista. El Administrador enciende o apaga el cuadro (y la barra de F-TDA-30) en la tarjeta «Descuentos a la vista» de «Catálogo visible».

### US2 · Barra de próximo descuento y descuentos en «Mi lista» (F-TDA-30) — P1

En «Mi lista» cada línea muestra el precio sin descuento y el final, con la etiqueta de lo que rigió («Caja −10 %» o «Por monto −5 %») y, si el tope del producto frenó el descuento, «Este producto admite hasta N % de descuento»; un producto con máximo 0 % dice «Producto en oferta: no suma descuento». Arriba, una barra dice «Te faltan $ X para el N % de descuento» (o «¡Alcanzaste el descuento máximo!») y cuánto se ganó; el resumen suma Subtotal, Descuentos y Total. Lo mismo rige en la consulta que se guarda y en el presupuesto de quien tiene cuenta.

### US3 · Un solo botón «Enviar pedido» (F-TDA-31) — P1

La persona toca «Enviar pedido»; si es visitante, antes completa su nombre y un correo o teléfono. Se abre «¿Enviamos tu pedido? N productos · total $ X. No se cobra nada.» con «Volver a mi lista» y «Sí, enviar». El visitante manda una consulta; quien tiene cuenta activa crea un presupuesto que queda en «Mi cuenta». Ya no hay «Pedir presupuesto».

### US4 · Crear la cuenta después de enviar el pedido (F-CLI-22) — P2

Tras «Recibimos tu pedido», a quien dejó un correo se le ofrece «¿Querés crear tu cuenta? Vas a ver tus precios y tus pedidos. Al crearla aceptás la política de privacidad.» Con «Crear mi cuenta» recibe un correo para elegir su contraseña; con «No, gracias» sigue como visitante.

## Requirements *(mandatory)*

**Ficha (F-TDA-29)**
- **RF-TDA-29-1** DEBE mostrar a todo visitante, con la bandera y el interruptor «por cantidad» encendidos y al menos una escala, el cuadro «Comprá surtido y pagá menos» con una fila por escala (concepto, «desde N u.», −P %, precio c/u con el IVA que la tienda muestra), de menor a mayor cantidad y con la fila alcanzada resaltada. En el celular las filas dicen «· N u.» y no llevan la frase de abajo. Sin escalas o con algo apagado, la ficha es idéntica a la de hoy.
- **RF-TDA-29-2** DEBE mostrar «Cuanto más suma tu pedido, menos pagás. Además, llevando varias unidades:» (escritorio) solo si la tienda tiene tramos por total activos (bandera `descuento_total` + interruptor de la tienda + al menos un tramo; sin revelar montos); si no, omite la frase.
- **RF-TDA-29-3** DEBE permitir elegir de 1 a 9.999 unidades con «−» y «+» (mínimo 1), mostrar el precio por unidad de la fila alcanzada (o el normal) y el total en «Agregar al pedido · $ …», y sumar **esa cantidad** a la lista respetando los topes y avisos vigentes (`TEXTO_TOPE_UNIDADES`, `TEXTO_TOPE_LINEAS`) y el aviso «Agregamos … a tu lista». El total mostrado es informativo: la lista lo revalida en el servidor.
- **RF-TDA-29-4** `publico.descuentos_ficha_por_dominio(host, producto)` DEBE ser `security definer` con `search_path = ''`, ejecutable por `anon` y `authenticated` (`revoke … from public, anon` y `grant … to anon, authenticated` explícitos: la ficha es pública, D22), sin parámetros de cuenta, cliente, empresa ni precio (la cuenta sale de `private.cuenta_de_tienda(host)`), y devolver solo `{estado, mostrar, hay_monto, escalas:[{concepto, unidades, descuento_pct, precio_unitario}]}` (hasta 12 escalas). Host desconocido, tienda pausada o desactivada, bandera apagada y producto no visible responden el mismo `{estado: 'error'}`. Cupo propio por visitante **antes** de leer nada (60 por minuto).
- **RF-TDA-29-5** El precio de cada fila DEBE salir de `private.precio_tienda_linea` (D3) con la cantidad de la escala y el cliente de la cuenta activa si existe; no devuelve costos, cotización, listas ni máximo del producto.
- **RF-TDA-29-6** DEBE reemplazar la tabla «Tus precios por cantidad» del mayorista por el cuadro cuando este se muestra (D7); «Tu precio» del minorista y todo lo demás quedan como hoy.
- **RF-TDA-29-7** DEBE mostrar en «Catálogo visible» la tarjeta «Descuentos a la vista» con los dos interruptores del prototipo, guardar con «Guardar y publicar» y descartar con «Descartar», dentro del área `catalogo` del borrador (D5). Los ve y cambia quien hoy edita esa pestaña. Sin fila en `tienda_descuentos_vista` los dos están encendidos.
- **RF-TDA-29-8** `dominio.tienda_descuentos_vista` DEBE tener RLS por organización y tienda accesible, escritura solo por el ciclo de publicación (sin políticas ni `grant` de escritura para `authenticated`), `grant … to service_role` y filas en la exportación total. Publicar registra el evento existente de la tienda sin datos personales.
- **RF-TDA-29-9** DEBE crear la bandera `tienda_descuentos_a_la_vista` (apagada, `on conflict do nothing`); ninguna migración la enciende y `docs/deployment.md` documenta cómo encenderla y apagarla por SQL.

**Mi lista (F-TDA-30)**
- **RF-TDA-30-1** El precio de cada línea de la tienda (lista, consulta, cotización y alta del presupuesto) DEBE salir de `private.precio_tienda_linea(producto, empresa, tipo, cantidad, cliente, total)`: con `total` nulo o sin tramo es **idéntico** a `private.precio_referencia_pedido` (lista, consulta) o al motor de MSF-1078 (presupuesto); con tramo, rige el menor y la promoción solo gana si es estrictamente menor (D3). Un empate exacto entre promoción y tramo muestra la promoción (mismo precio; el rótulo difiere del panel, se anota).
- **RF-TDA-30-2** `private.total_referencia_tienda(empresa, ítems)` DEBE sumar el precio de lista con IVA antes de descuentos de las líneas visibles y con precio, con **la misma primitiva por línea** que `private.total_referencia_comprobante` de MSF-1078, y ser la única fuente del total para la lista, la consulta, la cotización y el alta; el total nunca viene del navegador (D4).
- **RF-TDA-30-3** `lista_pedido_por_dominio` DEBE devolver las claves de D9, **siempre presentes**: apagada la bandera (o el interruptor correspondiente) van en `null` y el precio no cambia. `tope_pct` solo si el tope frenó el descuento; `marcas` (hasta 20 tramos) solo con el interruptor de la barra encendido; nunca costos, cotización, organización ni datos de otros clientes.
- **RF-TDA-30-4** La pantalla DEBE mostrar, solo con lo que devolvió el servidor: por línea el precio c/u, el bruto y el neto, la etiqueta («Caja −10 %», «Por monto −5 %») y las notas del tope; la barra con «Te faltan $ X para el N % de descuento» o «¡Alcanzaste el descuento máximo!», «Ya tenés N % por monto» o «Todavía sin descuento por monto», las marcas «$ desde · N %» (alcanzadas resaltadas) y el resumen «Subtotal», «Descuentos» y «Total». Los textos de cantidad se ocultan con el interruptor «por cantidad» apagado y la barra con el de la barra; la etiqueta de monto y el resumen no se ocultan (D5).
- **RF-TDA-30-5** `enviar_lista_pedido` / `crear_consulta_pedido` DEBEN guardar en `consulta_items.precio_referencia` el precio con descuento con el mismo total (D3), sin cambiar la respuesta `{estado: 'ok'}` ni las firmas.
- **RF-TDA-30-6** `private.motor_presupuesto_tienda` DEBE pasar el total al motor de MSF-1078 y `crear_presupuesto_tienda` guardar el snapshot de MSF-1078 de cada línea y del encabezado; `cotizar` y `crear` conservan sus claves de respuesta. Con la bandera `descuento_total` apagada el resultado es idéntico al de hoy.
- **RF-TDA-30-7** Las funciones `private` nuevas o recreadas DEBEN llevar `revoke execute … from public, anon, authenticated, service_role` por firma; `p_total_referencia` vive solo en funciones `private` (test de catálogo).

**Pedido simple (F-TDA-31)**
- **RF-TDA-31-1** DEBE haber un solo botón «Enviar pedido» en el resumen; el visitante valida nombre y contacto (mensajes vigentes de `MENSAJES_PEDIDO`) y con cuenta no se piden datos. Desaparecen «Pedir presupuesto» y «Mandamos tu lista como consulta, con precios de referencia.».
- **RF-TDA-31-2** DEBE abrir «¿Enviamos tu pedido?» con «N productos · total $ X. No se cobra nada.», «Volver a mi lista» (cierra sin enviar) y «Sí, enviar». Con cuenta muestra además el detalle de la cotización del servidor y el total con IVA del presupuesto; sin cuenta, el total es el de la lista.
- **RF-TDA-31-3** DEBE mostrar bajo el botón «No se cobra nada. El equipo confirma precios y disponibilidad.» (visitante) o «Antes de confirmar ves tus precios con IVA. Queda como presupuesto en «Mi cuenta».» (cuenta).
- **RF-TDA-31-4** «Sí, enviar» del visitante DEBE enviar la consulta con la `clave_envio` vigente (idempotente, una sola petición en vuelo) y llevar a «Recibimos tu pedido»; con cuenta DEBE crear el presupuesto y llevar a «Pedimos tu presupuesto Nº …». Ante cualquier error la lista se conserva.
- **RF-TDA-31-5** Con `limite_cuenta` el diálogo DEBE ofrecer «Enviar como consulta» (adición declarada, D12); no existe en ningún otro estado.

**Cuenta tras el pedido (F-CLI-22)**
- **RF-CLI-22-1** La confirmación «Recibimos tu pedido» DEBE ofrecer «¿Querés crear tu cuenta?» con «Crear mi cuenta» y «No, gracias» **solo** si la bandera `tienda_cuenta_desde_pedido` está encendida, el envío fue de visitante y el contacto es un correo; después de crearla muestra «Te mandamos un correo para elegir tu contraseña.» y «Cerrar».
- **RF-CLI-22-2** `enviar_lista_pedido` DEBE registrar la oferta (`pedido_ofertas_cuenta`) solo en esas condiciones y **sin cambiar su respuesta**; la oferta vence a los 30 minutos y se usa una vez.
- **RF-CLI-22-3** La Edge Function `crear-cuenta-tienda` DEBE recibir solo `{host, clave_envio, acepta_privacidad: true}`; el correo y el nombre salen de la consulta y nunca del navegador; responder siempre `{ok: true}` (400 ante entrada malformada); crear, en una transacción y con `service_role`, el cliente minorista habilitado solo en esa tienda, la cuenta `origen = 'pedido'` con `privacidad_aceptada_en`, el vínculo de la consulta, la marca de oferta usada y un evento de Actividad sin datos personales (D14–D17).
- **RF-CLI-22-4** NO DEBE crear nada si el correo ya es de un cliente de la organización o de un usuario de Auth; si es de un cliente con cuenta activa en esa tienda envía el correo de recuperación; como mucho un correo de creación por correo y tienda cada 24 horas, contado en la base.
- **RF-CLI-22-5** `publico.capacidades_pedido_por_dominio(host)` DEBE informar solo `{estado, cuenta_desde_pedido}` (patrón de `capacidades_reportar_error_por_dominio`), ejecutable por `anon` y `authenticated`.
- **RF-CLI-22-6** La cuenta creada NO DEBE tener lista de precios, descuento personal ni acceso a otra tienda, y sus opiniones siguen moderándose (D18).

## Correspondencia con el ticket

| Objetivo o supuesto del ticket | Cubierto por |
|---|---|
| La tienda muestra los descuentos (ficha, «Mi lista») | RF-TDA-29-1…3, RF-TDA-30-3, 30-4 |
| Avisa cuánto falta para el próximo | RF-TDA-30-3, 30-4 |
| Envía su pedido con un solo botón | RF-TDA-31-1…5 |
| Puede crear su cuenta | RF-CLI-22-1…6 |
| Los descuentos los ven todos; rige el mayor entre cantidad y monto, limitado por el tope | RF-TDA-29-4, RF-TDA-30-1 (D2, D3) |
| A revisar: registro propio y opiniones (MSF-1091); registro y botón únicos son ideas de Nicolás | D14, D18; interruptores y banderas que apagan sin migrar |

## Criterios de aceptación

**Estado de banderas**: salvo indicación, F-TDA-29 y F-TDA-30 se prueban con `tienda_pedidos` y `tienda_descuentos_a_la_vista` **encendidas**; los de monto, además con `descuento_total` encendida (y tramos cargados); F-CLI-22, con `tienda_cuenta_desde_pedido` encendida. Los CA «apagada» lo dicen. Cada pgTAP fija las banderas en ambos sentidos; el E2E las fija con `fijarBandera` (service-role solo en el setup, restaurada en el `finally`; precedente `apps/web/e2e/precios-masivos.e2e.ts:13-23`). Permisos: visitante = `anon`; «cuenta» = `authenticated` con cuenta activa en esa tienda; el panel, Administrador con `empresas` = edición.

| ID | Criterio | Historia |
|---|---|---|
| CA-TDA-29-1 | Producto con Pack 5 u./5 % y Caja 10 u./10 % sobre $ 5.000: el visitante ve las dos filas con $ 4.750 y $ 4.500 c/u; con 7 unidades resalta Pack y el botón dice «· $ 33.250» | US1 |
| CA-TDA-29-2 | Con el interruptor «por cantidad» apagado, la bandera apagada, sin escalas o con producto no visible la ficha es idéntica a la actual (se prueba cada caso) y la RPC responde `error` sin distinguir host, producto ni bandera | US1 |
| CA-TDA-29-3 | «−» no baja de 1, «+» no pasa de 9.999, escribir otra cosa no rompe; «Agregar al pedido» con 6 suma 6 a la lista y anuncia el resultado | US1 |
| CA-TDA-29-4 | Cuenta mayorista con lista −20 %: las filas muestran sus precios; el visitante ve los públicos; la tabla «Tus precios por cantidad» no aparece con el cuadro y sí con el interruptor apagado | US1 |
| CA-TDA-29-5 | La respuesta trae solo las claves del contrato (sin costo, lista, máximo ni cotización); un `producto` de otra organización o de otra tienda responde igual que uno inexistente; 61 llamadas por minuto del mismo visitante dan `limite` | US1 |
| CA-TDA-29-6 | Tarjeta: apagar un interruptor y «Guardar y publicar» oculta lo correspondiente en la tienda; «Descartar» lo vuelve; sin publicar, el público no ve el cambio; un usuario sin edición en Empresas no puede cambiarlos; el borrador de otra tienda no se toca | US1 |
| CA-TDA-29-7 | `tienda_descuentos_vista` no admite `insert`/`update` directo como `authenticated`, no es visible para `anon`, está en la exportación total y aislada por organización | US1 |
| CA-TDA-29-8 | Cambiar la empresa activa en el panel con la pestaña abierta y cambios sin guardar avisa, recarga los interruptores de la nueva tienda y no guarda nada de la anterior | US1 |
| CA-TDA-30-1 | Con tramos 100 000/3 % y 250 000/5 % y una lista de $ 260 000: cada línea rige el mayor entre cantidad y 5 %; con escala 10 % y total 5 % rige 10 %; con escala 10 % y tope 8 % rige 8 %; nunca se suman | US2 |
| CA-TDA-30-2 | La barra dice «Te faltan $ 40.000 para el 5 % de descuento» con $ 210 000, «Ya tenés 3 % por monto» y, en el último tramo, «¡Alcanzaste el descuento máximo!»; sin tramo alcanzado, «Todavía sin descuento por monto» | US2 |
| CA-TDA-30-3 | Una línea con máximo 3 % cuando rige 8 % muestra «Este producto admite hasta 3 % de descuento»; con máximo 0 % muestra «Producto en oferta: no suma descuento» y no suma al total; sin tope que frene, `tope_pct` es nulo | US2 |
| CA-TDA-30-4 | Subtotal − Descuentos = Total y coincide con `total_referencia`; la consulta guarda en `consulta_items.precio_referencia` el mismo precio que ve la lista; la cotización y el presupuesto creado de quien tiene cuenta usan el mismo tramo y guardan el snapshot de MSF-1078 | US2 |
| CA-TDA-30-5 | Bandera `tienda_descuentos_a_la_vista` apagada: las claves nuevas van en `null` y la pantalla es la de hoy; `descuento_total` apagada o tienda apagada o sin tramos: precios idénticos a los de antes (paridad pgTAP bit a bit) | US2 |
| CA-TDA-30-6 | Interruptor de la barra apagado: no hay barra ni marcas, el precio y la etiqueta «Por monto» siguen; interruptor «por cantidad» apagado: no hay etiqueta de cantidad, el precio sigue | US2 |
| CA-TDA-30-7 | Un total, % o tramo en el `jsonb` de ítems se ignora y ninguna firma pública lo recibe; ninguna función con `p_total_referencia` la ejecuta un rol de la API (test de catálogo); el visitante no ve costo, cotización ni la lista de precios de nadie | US2 |
| CA-TDA-30-8 | Agregar, quitar o cambiar la cantidad hasta cruzar de tramo recalcula todas las líneas al revalidar; con 50 líneas y 9.999 unidades no hay desborde y el total fuera de rango responde `invalido` | US2 |
| CA-TDA-31-1 | El resumen tiene un solo botón «Enviar pedido»; no existen «Pedir presupuesto» ni la línea de consulta; el visitante sin nombre o contacto ve el error vigente y el foco va al primer campo | US3 |
| CA-TDA-31-2 | Visitante: «Enviar pedido» abre «¿Enviamos tu pedido? 2 productos · total $ … No se cobra nada.»; «Volver a mi lista» cierra sin enviar; «Sí, enviar» crea **una** consulta (doble clic y reintento con la misma clave no duplican) y muestra «Recibimos tu pedido» | US3 |
| CA-TDA-31-3 | Cuenta: «Enviar pedido» cotiza, muestra el detalle, «Sí, enviar» crea el presupuesto y muestra «Pedimos tu presupuesto Nº …» con «Ver en Mi cuenta»; con el tope de la cuenta aparece «Enviar como consulta» y envía la consulta | US3 |
| CA-TDA-31-4 | Lista vacía: «Enviar pedido» no abre nada y avisa; un producto que deja de estar disponible se saca y avisa antes de confirmar | US3 |
| CA-TDA-31-5 | Cambiar de empresa no aplica (la tienda es una por dominio); recargar la página conserva la lista y no reenvía | US3 |
| CA-CLI-22-1 | Visitante con correo y bandera encendida: tras el envío aparece la oferta; con teléfono, con cuenta, con la bandera apagada o sin envío, no aparece | US4 |
| CA-CLI-22-2 | «Crear mi cuenta» con un correo nuevo crea un cliente minorista habilitado solo en esa tienda, su cuenta de origen `pedido` con la aceptación fechada, vincula la consulta y manda el correo para elegir la contraseña; el nombre y el correo son los del pedido | US4 |
| CA-CLI-22-3 | Un correo que ya es de un cliente, de un usuario del panel o de otra organización: misma respuesta `{ok: true}`, no se crea nada y el tiempo no lo delata; con cuenta activa en esa tienda sale el correo de recuperación | US4 |
| CA-CLI-22-4 | Una oferta sirve una vez y vence a los 30 minutos; una `clave_envio` ajena, inventada o de otra tienda da la misma respuesta sin crear nada; un segundo correo para el mismo correo y tienda dentro de 24 horas no se envía | US4 |
| CA-CLI-22-5 | El navegador no puede elegir el correo ni el nombre (un campo extra se ignora) ni ejecutar las funciones de servicio (`service_role` solo); ningún registro del servidor ni la Actividad lleva correo o nombre | US4 |
| CA-CLI-22-6 | «No, gracias» y «Cerrar» terminan la oferta sin efectos; con la bandera apagada la función responde lo mismo sin tocar datos; la cuenta creada no tiene lista ni descuento y sus opiniones quedan pendientes de moderación | US4 |
| CA-DT-1 | Todas las tablas nuevas tienen RLS y `grant … to service_role`; `anon` no ejecuta nada nuevo salvo `descuentos_ficha_por_dominio` y `capacidades_pedido_por_dominio`; las funciones `private` nuevas y recreadas no son ejecutables por ningún rol de la API y las RPC nuevas llevan `search_path = ''` | todas |
| CA-DT-2 | Aislamiento entre organizaciones y tiendas en todas las funciones; el DER (`pnpm der:check`) y la exportación total reflejan las tablas y columnas nuevas | todas |

## Verificación por requisito

pgTAP para tablas, RPC, precio de línea, contrato de respuestas, paridad, catálogo de privilegios y exportación; Vitest para la ficha, la lista, el diálogo, la oferta, la tarjeta y la Edge Function (`handler.test.ts`); un E2E por historia. Detalle en `plan.md` y `tasks.md`.

## Matriz pantalla↔criterios

`pnpm prototipo:inventario` sobre las seis pantallas (inventarios versionados). El inventario **no recoge** lo que las maquetas arman por código (cuadro de escalas, barra, resumen, diálogos, tarjeta de interruptores, mensajes); se suma a mano.

| Ítem del prototipo | Dueño | Nota |
|---|---|---|
| `TiendaProducto` · botón «Agregar al pedido · ·» (total) | CA-TDA-29-1, CA-TDA-29-3 | Reemplaza «Agregar a la lista» en la ficha |
| `TiendaProducto` y `TiendaProductoM` · «−», cantidad y «+» (a mano) | CA-TDA-29-3 | Nuevo en la ficha |
| `TiendaProducto` y `TiendaProductoM` · cuadro «Comprá surtido y pagá menos» con sus filas (a mano) | CA-TDA-29-1, CA-TDA-29-2, CA-TDA-29-4 | El celular sin la frase y con «· N u.» |
| `TiendaProducto` · frase «Cuanto más suma tu pedido…» (a mano) | CA-TDA-29-1 | Solo con tramos activos (RF-TDA-29-2) |
| `TiendaProducto` y `TiendaProductoM` · «Mi lista (·)» | CA-TDA-30-4 | Ya existe (`IndicadorLista`); sin cambios |
| `TiendaProducto`, `TiendaMiLista` · barra superior (`MundoJC`, buscador, «Ver todos los resultados →», «Inicio», «Contacto», categorías) | — | **Fuera de alcance**: sin cambios |
| `TiendaProducto` · foto, «CÓD.», «En stock», «c/u», descripción | — | **Fuera de alcance**: sin cambios |
| `TiendaMiLista` y `TiendaMiListaM` · líneas: nombre, «$ c/u», «Quitar», «−», cantidad, «+», bruto, neto | CA-TDA-30-1, CA-TDA-30-4 | El bruto/neto y el precio sale del servidor; `MiniaturaProducto` con zoom en la línea (regla del repo) |
| Etiqueta de la línea («Caja −10 %», «Por monto −5 %») y notas del tope | CA-TDA-30-1, CA-TDA-30-3, CA-TDA-30-6 | A mano |
| Barra de progreso, mensaje, «Ya tenés…», marcas de tramos | CA-TDA-30-2, CA-TDA-30-6 | A mano; oculta con el interruptor de la barra |
| Resumen «Subtotal», «Descuentos», «Total» | CA-TDA-30-4 | Reemplaza «Total de referencia»; se conservan la leyenda de precios de referencia y «Reportar un error» (existentes) |
| «Tu lista está vacía.» | CA-TDA-31-4 | Existente |
| Campos «Nombre» y «Correo o teléfono» | CA-TDA-31-1 | **Diferencia anotada**: se conservan los textos de error vigentes (`MENSAJES_PEDIDO`), que el servidor ya usa, en vez de los más cortos de la maqueta |
| «Enviar pedido» (resumen) y su nota bajo el botón | CA-TDA-31-1, CA-TDA-31-2 | Un solo botón |
| Diálogo «¿Enviamos tu pedido?», «Volver a mi lista», «Sí, enviar» | CA-TDA-31-2, CA-TDA-31-3 | Con cuenta suma el detalle de la cotización (adición declarada) y «Enviar como consulta» ante el tope |
| «Recibimos tu pedido», «Te vamos a contactar. No se cobró nada.» | CA-TDA-31-2 | Se conserva el texto vigente de `ConfirmacionPedido` |
| «¿Querés crear tu cuenta?», política de privacidad, «Crear mi cuenta» | CA-CLI-22-1, CA-CLI-22-2 | Enlace a la política vigente de la tienda (`tiendaLegal`) |
| «Te mandamos un correo para elegir tu contraseña.», «No, gracias» / «Cerrar» | CA-CLI-22-1, CA-CLI-22-6 | |
| «Viendo: visitante sin cuenta / cliente con cuenta» | — | **Fuera de alcance**: control de la maqueta que la guía dice no implementar |
| `StoreCatalogo` y `SJ_StoreCatalogo` · tarjeta «Descuentos a la vista» y sus dos interruptores (a mano) | CA-TDA-29-6 | Una maqueta por tienda: el contenido es el mismo |
| `StoreCatalogo` / `SJ_StoreCatalogo` · «Descartar», «Guardar y publicar», diálogos «Publicar cambios» y «Descartar cambios» con «Cancelar» y «Publicar» | CA-TDA-29-6 | Ya existen; ahora incluyen los interruptores |
| `StoreCatalogo` / `SJ_StoreCatalogo` · tabla Producto/Precio/Stock/Visible/Destacado, «Categorías visibles», pestañas, «Empresas», «Cambiar a … ↔», «Ver tienda» | — | **Fuera de alcance**: sin cambios |
| **Empresa activa** | D19 | **Tienda pública**: no aplica, cada dominio es una tienda y no hay selector de empresa; el test cambia de dominio/tienda y comprueba que no se mezclan precios ni interruptores (CA-TDA-29-5). **Panel (tarjeta)**: opera sobre la empresa activa de la barra superior, sin «Todas mis empresas»; al cambiarla se avisa por cambios sin guardar, se recarga el borrador de la nueva tienda y se descartan selecciones sin guardar (CA-TDA-29-8) |

No se absorbe en otra pantalla: la tarjeta vive en la pestaña «Catálogo visible» de cada tienda y el resto son pantallas de la tienda pública. **Carga infinita**: no aplica (la lista de pedido tiene hasta 50 líneas y el cuadro hasta 12 filas; sin listados nuevos). **Ayuda y manual**: entrada de ayuda de la tarjeta y del pedido de la tienda, mapeo en `manualPorDestino.ts` y capturas (`pnpm docs:capturas`).

## Flujos

1. **Configurar** (panel): «Catálogo visible» → tarjeta «Descuentos a la vista» → interruptores → «Guardar y publicar».
2. **Mirar y elegir** (ficha): ver el cuadro → elegir unidades → «Agregar al pedido».
3. **Armar el pedido** (Mi lista): ver etiquetas, barra y resumen; el servidor revalida cada cambio.
4. **Enviar**: «Enviar pedido» → «¿Enviamos tu pedido?» → «Sí, enviar» → «Recibimos tu pedido» (o «Pedimos tu presupuesto Nº …»).
5. **Crear la cuenta**: «Crear mi cuenta» → correo de Auth → elegir la contraseña en `/definir-contrasena`.

## Alcance y límites

- **Vigencia del monto**: el tramo rige en la tienda solo cuando el equipo técnico enciende `descuento_total` (MSF-1078); hasta entonces la barra no aparece (sin tramos activos) y los precios no cambian.
- **Precio de la lista de pedido**: sigue siendo de **referencia** y sin el descuento personal de la ficha del cliente (como hoy); el presupuesto de quien tiene cuenta usa el motor completo, por eso puede ser menor.
- **Escalas**: el cuadro muestra las escalas del producto tal cual (nombre incluido) a todo el mundo; el Administrador debe saberlo al nombrar un concepto (lo dice la ayuda).
- **Cuenta por pedido**: solo correos nuevos; un cliente existente se gestiona desde el panel («Crear cuenta web»). El correo puede no llegar (el dueño del buzón es quien decide); no se verifica el buzón antes de crear el cliente (D17 acota el abuso).
- **Vista previa** de la tienda: no muestra descuentos (precios en vivo).

## Riesgos y desvíos declarados

- **Superficie pública nueva** (ficha, oferta, Edge Function): cupo, respuestas uniformes y datos mínimos (D15, D17, D22); revisión de seguridad obligatoria en cada PR.
- **Dos calculadoras de precio** (lista de referencia y motor del panel) ya existían; esta épica las alinea con una sola función de línea y un total compartido, y lo prueba con paridad.
- **Ramas en paralelo**: MSF-1078 redefine `precio_linea_venta_calculo` y MSF-1096 toca la lista; cada migración parte de la última versión vigente en `origin/dokploy` y se renumera al integrar.
- **Migraciones aditivas**; reversión en `plan.md`.

## Fuera de alcance

Pagos y reserva de stock · descuentos en tarjetas del catálogo y el buscador · editar los tramos (MSF-1078) o el tope (MSF-1087) · tramos por cliente · registro libre antes del pedido · reutilizar clientes existentes al crear una cuenta · notificaciones nuevas · cualquier pantalla no dibujada.
