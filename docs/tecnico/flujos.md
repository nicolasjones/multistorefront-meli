---
owner: tecnico
sources:
  - specs
revisada: 2026-11-29
---

# Flujos

Los flujos importantes se documentan con **Mermaid** (inline) y, cuando aporta, con un **artefacto Archify** interactivo.

## Importación del historial (MSF-275)

- **[Dataflow interactivo](../diagrams/msf-275-dataflow.html)** — export del panel → Storage → worker → `historial_*` → consulta.
- **[Estados de la ejecución](../diagrams/msf-275-lifecycle.html)** — solicitada → en curso → exitosa/fallida, con la regla todo-o-nada.

```mermaid
flowchart LR
  A[Export CSV/Excel] --> B[Storage] --> C[Worker] --> D[historial_*] --> E[Pantalla /historial]
```

## Cambio de estado y entrega (MSF-303)

- **[Secuencia interactiva](../diagrams/msf-303-sequence.html)** — técnico → UI → RPC → `reparaciones` + `reparacion_historial` + evento.

- **Alta y edición (MSF-283)**: `crear_reparacion` valida tienda, cliente, modelo activo y técnico, asigna el próximo número de la empresa, el primer estado activo por `orden` y el ingreso de hoy (hora de Argentina), y escribe el evento `alta` y la actividad `reparacion.creada`. Edición con bloqueo optimista por `updated_at`.
- **Reglas**: cualquier estado activo se puede elegir desde otro (también hacia atrás); un estado que `cierra` solo con la entrega (diálogo de fecha y quién entregó); tras entregar o anular no hay más cambios.

## Service técnico: listado, ítems e impresión (MSF-199)

El listado pagina en el servidor y la tienda sale de la empresa activa. Agregar o quitar un ítem bloquea la
reparación (`for update`), recalcula `total_mano_obra`/`total_repuestos` en la misma transacción y devuelve el
documento completo. Los documentos imprimibles leen `obtener_reparacion` y los datos de la tienda o del técnico;
no incluyen costos internos.

```mermaid
flowchart TD
  A["Reparaciones: empresa activa + período + serie + técnico"] --> B["RPC listar_reparaciones (paginada)"]
  B --> C{"¿Hay filas?"}
  C -- "No" --> D["«No hay reparaciones en este período»"]
  C -- "Sí" --> E["Tabla/tarjetas + contador"]
  E --> F["Detalle de la reparación"]
  F --> G["Agregar mano de obra o repuesto"]
  G --> H["RPC agregar_item_reparacion"]
  H --> I["Bloqueo for update + recálculo de totales"]
  I --> J["Detalle y listado con Total al cliente"]
  F --> K["Imprimir orden de ingreso (siempre)"]
  J --> L{"¿Entregada?"}
  L -- "Sí" --> M["Imprimir remito (sin costos internos)"]
```

La compuerta de ítems rechaza reparaciones anuladas, entregadas o con estado que cierra (rechazo por estado; código en [`errores-negocio-postgrest.md`](../errores-negocio-postgrest.md)); el remito
solo está disponible para reparaciones entregadas y no anuladas. Detalle:
[Service técnico: listado, ítems e impresión](service-listado-items-impresion.md).

## Service técnico: repuestos y stock (MSF-217)

- **[Modelo de datos interactivo](../diagrams/msf-217-erd.html)** — el repuesto, su depósito y el libro de
  movimientos con `origen = 'service'`.

El descuento del repuesto ocurre **al agregar el ítem**, en la misma transacción que lo inserta: si el disponible
del depósito no alcanza, la operación se revierte entera y no queda ítem ni movimiento. Quitar un ítem o anular la
reparación devuelve las unidades al depósito original, una sola vez (la `referencia` del libro es única). Detalle:
[Service técnico: repuestos y stock](service-repuestos-y-stock.md).

```mermaid
flowchart TD
  A["Agregar repuesto (MSF-199)"] --> B{"¿Producto del catálogo?"}
  B -- "No (repuesto libre)" --> L["Ítem sin movimiento de stock"]
  B -- "Sí" --> C{"¿Producto «a pedido»?"}
  C -- "Sí" --> L
  C -- "No" --> D["Elegir depósito y ver disponible"]
  D --> E{"¿Hay stock suficiente?"}
  E -- "Sí" --> F["Ítem + salida del depósito + recálculo de totales (una transacción)"]
  F --> G["Ítem «descontado» + movimiento origen service"]
  E -- "No" --> H["Error «No hay stock suficiente»"]
  H --> I{"¿Dejar pendiente?"}
  I -- "No" --> J["Nada se guarda"]
  I -- "Sí" --> K["Ítem «pendiente de stock», sin movimiento"]
  K --> M["Indicador en el listado"]
  G --> N["Quitar o anular"]
  N --> O["Entrada al depósito original (referencia única)"]
  O --> P["Ítem «devuelto»"]
```

```mermaid
sequenceDiagram
  actor T as Técnico
  participant UI as Detalle de la reparación
  participant DB as RPC agregar_item_reparacion
  participant S as existencias_deposito + libro
  T->>UI: Agregar repuesto (producto, cantidad, depósito)
  UI->>DB: agregar_item_reparacion(..., p_deposito_id, p_dejar_pendiente)
  DB->>S: for update de existencias del producto
  DB->>S: salida por el disponible del depósito
  alt alcanza
    DB->>S: movimiento origen service con referencia única
    DB-->>UI: reparación con el ítem «descontado»
  else no alcanza y p_dejar_pendiente
    DB-->>UI: reparación con el ítem «pendiente» (sin movimiento)
  else no alcanza
    DB-->>UI: 23514 «No hay stock suficiente» (se revierte todo)
  end
```

## Service técnico: cobro, avisos y ficha del cliente (MSF-232)

El **cobro** sale de la reparación hacia un comprobante de Ventas; el **aviso** sale de un cambio de estado hacia el
correo del cliente. Los dos flujos comparten la regla de que la operación de Service **no bloquea** a la de Ventas
ni al revés: las líneas del comprobante son `sin_stock` y el aviso nunca revierte el estado.

```mermaid
flowchart TD
  A["Reparación con ítems (MSF-199)"] --> B["Generar comprobante (F-SVC-13)"]
  B --> C{"¿Comprobante vigente?"}
  C -- "Sí" --> D["Devuelve el existente (idempotente)"]
  C -- "No" --> E["Factura en borrador con origen reparacion y líneas sin_stock"]
  E --> F["Se confirma y se cobra en Ventas (MSF-159)"]
  F --> G["El detalle muestra el comprobante y su estado"]
  A --> H["Cambia el estado (MSF-182)"]
  H --> I{"¿Avisar al cliente tildada?"}
  I -- "No" --> J["Solo cambia el estado"]
  I -- "Sí" --> K{"¿El cliente tiene correo?"}
  K -- "No" --> L["«El cliente no tiene correo»; el estado queda (FR-023)"]
  K -- "Sí" --> M["Aviso pendiente + orden de despacho (una transacción)"]
  M --> N["Flow de Kestra: correo con 3 reintentos"]
  N --> O{"¿Envío correcto?"}
  O -- "Sí" --> P["Cierra «enviado»"]
  O -- "No" --> Q["Cierra «fallido» con motivo fijo"]
  P --> R["Historial de avisos con «Reenviar»"]
  A --> S["Pestaña «Reparaciones» de la ficha del cliente (F-SVC-15)"]
```

```mermaid
sequenceDiagram
  actor U as Persona del taller
  participant UI as Detalle de la reparación
  participant E as RPC cambiar_estado_reparacion (MSF-182)
  participant A as RPC avisar_cliente_reparacion
  participant Q as Outbox + reparacion_avisos
  participant K as Flow Kestra reparaciones-aviso-correo
  participant C as Cliente
  U->>UI: Cambia el estado con «Avisar al cliente»
  UI->>E: cambiar estado
  E-->>UI: estado cambiado (no se revierte nunca)
  UI->>A: avisar_cliente_reparacion (si la casilla está tildada)
  alt cliente sin correo
    A-->>UI: sin_correo, no encola
    UI-->>U: «El cliente no tiene correo»
  else con correo
    A->>Q: aviso pendiente + orden de despacho (misma transacción)
    A-->>UI: encolado
    UI-->>U: «Aviso enviado al cliente»
    K->>Q: reclama la orden
    K->>C: correo con tienda, R-000N, equipo, estado y descripción
    alt envío correcto
      K->>Q: cierra «enviado»
    else falla tras los reintentos
      K->>Q: cierra «fallido» con motivo corto
    end
  end
```

Detalle del modelo, del flow y de las RPC: [Service técnico: cobro, avisos y ficha del cliente
(técnico)](service-cobro-y-avisos.md).

## Ingreso de mercadería por proveedor (MSF-219)

El formulario envía empresa, proveedor, fecha, comprobante y N líneas a
`public.registrar_ingreso_mercaderia`. La RPC valida permisos, entidades activas y líneas, y por cada una llama a
`public.registrar_movimiento_stock` con tipo `entrada` y motivo «Compra a proveedor». Todo ocurre en una
transacción: cabecera, líneas, movimientos, costo opcional y evento `ingreso.registrado`. Anular recorre las
líneas ordenadas por producto, crea una `salida` por línea y, si falta stock, revierte la anulación completa.
Detalle: [Ingreso de mercadería](ingreso-de-mercaderia.md).

```mermaid
sequenceDiagram
  actor Op as Operador
  participant UI as /stock/ingresos
  participant RPC as registrar_ingreso_mercaderia
  participant STK as registrar_movimiento_stock
  Op->>UI: Empresa, proveedor, fecha, comprobante y líneas
  UI->>RPC: p_lineas + clave de idempotencia
  RPC->>RPC: Valida sesión, permisos, activos, líneas y fecha
  loop Por cada línea
    RPC->>STK: Entrada · "Compra a proveedor"
  end
  opt Con permiso de Rentabilidad
    RPC->>RPC: Actualiza producto_costos
  end
  RPC-->>UI: Ingreso creado (todo o nada)
```

```mermaid
stateDiagram-v2
  [*] --> registrado: Registrar ingreso
  registrado --> anulado: Anular con motivo (3 a 500)
  anulado --> [*]
  note right of anulado
    Una salida por línea.
    Si falta stock, no se anula nada.
  end note
```

## Consultas (MSF-122)

Alta pública → consulta `nueva` + aviso encolado → barrido de Kestra → correo → bandeja → atención manual.
Los tres estados de base son fijos y el Administrador puede sumar otros (una consulta puede quedar en cualquier estado activo de su organización, MSF-595); las transiciones son manuales; asignar o anotar no cambia el estado.

```mermaid
stateDiagram-v2
  [*] --> Nueva : crear_consulta_publica (formulario o WhatsApp)
  Nueva --> EnCurso : una persona la marca «En curso»
  EnCurso --> Resuelta : una persona la marca «Resuelta»
  Nueva --> Resuelta : una persona la marca «Resuelta»
  Resuelta --> Nueva : reabrir
  Resuelta --> EnCurso : reabrir
  EnCurso --> Nueva : volver a «Nueva»
```

```mermaid
flowchart LR
  T["Tienda (MSF-212)"] --> RPC["publico.crear_consulta_publica"]
  RPC --> C["dominio.consultas"]
  C --> E["private.emitir_aviso('consulta_nueva', …, empresa)"]
  E --> Q["public.avisos_pendientes (grupo)"]
  Q --> K["Kestra enviar-avisos (cada minuto)"]
  K --> M["SMTP / Mailpit"]
  C --> P["Bandeja /consultas"]
```

Desde MSF-189 el aviso respeta la preferencia de cada persona, la agrupación de 15 minutos y el acceso a la
empresa de la consulta. `dominio.consultas_avisos` y el flow `avisos-consultas` quedan solo para drenar lo
que ya estaba encolado por el camino anterior. La lista `dominio.estados_consulta` se administra, pero la
bandeja y el detalle usan esa lista (MSF-595): `consultas.estado` guarda la clave del estado.

Detalle: [Consultas: modelo, RPC y aviso](consultas.md) y [Avisos y listas](avisos-y-listas.md). Dueños:
FR-002 (alta), FR-003 (edición y actividad), FR-005…FR-008 (bandeja y empresa activa), FR-011…FR-013 (cola,
envío y enlace).

## Avisos por correo (MSF-189)

Un componente llama a `private.emitir_aviso`; la base resuelve destinatarios, agrupa y una función
`security definer` reclama los grupos vencidos cada minuto. Kestra envía un correo por grupo y registra el
resultado. Si el correo falla, el grupo se reprograma con espera creciente; si Kestra se cae a mitad de un
envío, el reclamo vence a los 10 minutos y el grupo vuelve a estar disponible.

```mermaid
sequenceDiagram
  autonumber
  participant C as Componente
  participant DB as Supabase
  participant K as Kestra (enviar-avisos)
  participant S as SMTP
  participant U as Usuario
  C->>DB: emitir_aviso(tipo, organización, datos, empresa?)
  DB->>DB: destinatarios con acceso y preferencia; agrupa 15 min
  K->>DB: reclamar_avisos_listos(50)
  DB-->>K: grupos vencidos (re-verifica preferencia y acceso)
  K->>S: un correo por grupo
  S-->>U: correo con cantidad y detalle
  K->>DB: marcar_aviso_enviado / registrar_fallo_aviso
```

Detalle de tablas, RPC, flow y operación: [Avisos y listas: modelo, RPC y flujos](avisos-y-listas.md).
Dueños: FR-001…FR-012 (MSF-189).

## Precios e IVA (MSF-114)

Del precio de lista al precio que ve el cliente, **todo al leer**: no hay columna de precio en pesos y no
hay worker. La cotización es de la organización; la regla y el interruptor de IVA, de la empresa.

```mermaid
flowchart TD
  A["Producto: moneda + precio de lista sin IVA<br/>(o el precio de la escala pedida)"] --> B{"¿Moneda USD?"}
  B -- "Sí" --> C["× cotización vigente<br/>(cotización inicial hasta MSF-116)"]
  B -- "No (ARS)" --> D["Precio central en pesos"]
  C --> D
  D --> E{"Regla de la empresa"}
  E -- "Igual al central" --> G["Neto = central"]
  E -- "Central con ajuste" --> F["Neto = central × (1 + ajuste %)<br/>redondeado al $ 10 más cercano"]
  F --> G
  G --> H["Alícuota: del producto, si no, de la categoría"]
  H --> I["Final = neto × (1 + alícuota)"]
  I --> J{"Interruptor de la empresa"}
  J -- "Sin IVA" --> K["Precio que ve el cliente = neto"]
  J -- "Con IVA incluido" --> L["Precio que ve el cliente = final"]
  G --> M["Margen = (neto − costo en pesos) / neto"]
```

La regla de precio y el interruptor se guardan por separado en la misma pestaña, con bloqueo optimista por
`updated_at`:

```mermaid
stateDiagram-v2
  [*] --> IgualAlCentral : empresa sin regla guardada
  IgualAlCentral --> CentralConAjuste : elegir base «Central con ajuste» y guardar
  CentralConAjuste --> IgualAlCentral : elegir base «Igual al central» y guardar
  CentralConAjuste --> CentralConAjuste : cambiar el ajuste % y guardar
  state "Precios que ve el cliente" as IVA {
    [*] --> SinIVA
    SinIVA --> ConIVAIncluido : elegir «Con IVA incluido» y guardar
    ConIVAIncluido --> SinIVA : elegir «Sin IVA» y guardar
  }
```

El margen **no** cambia con el interruptor: se calcula siempre sobre el neto. Detalle:
[Precios e IVA (técnico)](precios-e-iva.md). Dueños: FR-001…FR-006 (precio, costo y margen),
FR-008…FR-014 (regla por empresa), FR-015…FR-022 (IVA y precio final), FR-024…FR-027 (escalas).

## Dólar y recálculo (MSF-116)

Cargar → pendiente (24 h) → vista previa por empresa → confirmar (recalcula si la variación llega al 1 %)
o descartar. No hay worker: el vencimiento se resuelve al consultar y el recálculo es una transacción.

```mermaid
stateDiagram-v2
  [*] --> Pendiente : cargar_cotizacion (edición)
  Pendiente --> Pendiente : volver a cargar (reemplaza)
  Pendiente --> Descartada : descartar_cotizacion (Cancelar)
  Pendiente --> Vencida : pasan 24 h (se resuelve al consultar)
  Pendiente --> ConfirmadaConRecalculo : variación >= 1 %
  Pendiente --> ConfirmadaSinRecalculo : variación < 1 %
  ConfirmadaConRecalculo --> [*] : historial inmutable
  ConfirmadaSinRecalculo --> [*] : historial inmutable
  Descartada --> [*]
  Vencida --> [*]
```

```mermaid
sequenceDiagram
  actor Adm as Administrador
  participant UI as Diálogo «Cargar dólar del día»
  participant DB as Postgres (RPC)
  Adm->>UI: escribe 1050 (vigente 1000)
  UI->>DB: cargar_cotizacion(1050)
  DB-->>UI: pendiente + anterior + variación (+5 %)
  UI->>DB: previsualizar_cotizacion()
  DB-->>UI: empresas + muestra (hoy / nuevo)
  alt confirma
    Adm->>UI: Aplicar y recalcular
    UI->>DB: confirmar_cotizacion()
    Note over DB: una transacción: historial + aplicada + eventos
    DB-->>UI: N precios recalculados
  else cancela
    Adm->>UI: Cancelar
    UI->>DB: descartar_cotizacion()
  end
```

El aviso «Todavía no se cargó el dólar de hoy» (`cotizacion_del_dia`) se monta en `/cotizacion` y en la
portada; «Cargar ahora» reutiliza el mismo diálogo. Detalle: [Dólar y recálculo](dolar-y-recalculo.md).
Dueños: FR-001…FR-003 (carga y vencimiento), FR-009…FR-015 (vista previa, confirmación y descarte),
FR-016…FR-018 (historial), FR-019…FR-022 (aviso).

## Ventas comprobantes (MSF-159)

La factura nace en `borrador`, se edita y al confirmar pasa a `confirmada` descontando stock por depósito.
El presupuesto nace `pendiente`, se puede aceptar o copiar y **nunca** mueve stock.

```mermaid
stateDiagram-v2
  [*] --> borrador : crear_comprobante(factura)
  borrador --> borrador : guardar_comprobante / guardar_lineas
  borrador --> confirmada : confirmar_comprobante (salida o reserva, todo o nada)
  confirmada --> [*]
```

```mermaid
sequenceDiagram
  actor Op as Operador
  participant UI as Comprobante (web)
  participant RPC as confirmar_comprobante
  participant ST as Stock por depósito (MSF-292)
  Op->>UI: Confirmar factura
  UI->>RPC: id del comprobante
  RPC->>RPC: valida factura, borrador y ≥ 1 línea
  loop cada línea
    alt línea de stock
      RPC->>ST: salida del depósito de la línea
    else línea «A pedido»
      RPC->>ST: reserva sin descontar
    end
  end
  alt falta stock
    RPC-->>UI: P0001 (producto y depósito), sin cambios parciales
  else todo disponible
    RPC->>RPC: estado confirmada + actividad
    RPC-->>UI: comprobante confirmado
  end
```

Detalle: [Ventas · comprobantes (técnico)](ventas-comprobantes.md#confirmacion-y-stock-f-vta-07).

## Ventas listado, estados y anulación (MSF-177)

Estados del comprobante y de cobro (F-VTA-10): la matriz de transiciones vive **por datos** en
`dominio.transiciones_estado_comprobante` y la aplica `public.cambiar_estado_comprobante` según el rol del
actor en la empresa del comprobante. Cobrado y Deuda los fija solo el sistema (`sistema` en la matriz): es
`private.marcar_estado_cobro_comprobante`, que dispara el cobro de MSF-195.

```mermaid
stateDiagram-v2
  [*] --> borrador : alta de factura (MSF-159)
  borrador --> confirmada : confirmar (MSF-159)
  confirmada --> aceptado : Mostrador / Administración
  confirmada --> en_proceso : Mostrador / Administración
  aceptado --> en_proceso : Mostrador / Administración
  aceptado --> armando : Depósito / Administración
  en_proceso --> armando : Depósito / Administración
  armando --> incompleto : Depósito / Administración
  incompleto --> armando : Depósito / Administración
  confirmada --> cobrado : lo dispara cobros (MSF-195)
  aceptado --> cobrado : ídem
  en_proceso --> cobrado : ídem
  armando --> cobrado : ídem
  cobrado --> deuda : ídem
  deuda --> cobrado : ídem
  confirmada --> anulada : anular (F-VTA-11)
  aceptado --> anulada : anular
  en_proceso --> anulada : anular
  armando --> anulada : anular
  incompleto --> anulada : anular
  deuda --> anulada : anular
  anulada --> [*]
  note right of armando
    «Entregado» es de MSF-135 (fuera).
    Las transiciones son datos sembrados: ajustables en Etapa 2.
    Una factura Cobrada NO se anula: se corrige con nota de crédito.
  end note
```

Exportación (F-VTA-09): el conteo `filas` del listado decide la vía.

```mermaid
flowchart TD
  A[Operador filtra y busca] --> B[Exportar]
  B --> C{¿Filas que coinciden ≤ 10.000?}
  C -- sí --> D[exportar_comprobantes devuelve las filas]
  D --> E[El navegador arma el CSV con todos los resultados]
  E --> F[Descarga + aviso de éxito]
  C -- no --> G[solicitar_exportacion_comprobantes]
  G --> H[Kestra consume el outbox y lanza el worker]
  H --> I[Worker genera el CSV en el bucket privado]
  I --> J[Ejecución exitosa: la pantalla ofrece Descargar]
  I --> K[Ejecución fallida: error útil]
```

Anulación (F-VTA-11): todo o nada, con la factura tomada `for update`.

```mermaid
sequenceDiagram
  actor Op as Administración
  participant UI as Comprobante (web)
  participant RPC as anular_comprobante
  participant ST as Stock por depósito
  Op->>UI: Anular (motivo obligatorio)
  UI->>RPC: id, motivo, actualizado_en
  RPC->>RPC: valida permiso, motivo, factura no anulada, sin nota de crédito, no cobrada
  loop cada línea de la venta
    RPC->>ST: entrada inversa al mismo depósito (o liberación de la reserva «A pedido»)
  end
  alt algo falla
    RPC-->>UI: error claro, nada cambia
  else todo bien
    RPC->>RPC: estado=anulada, motivo, quién y cuándo, evento comprobante.anulado
    RPC-->>UI: comprobante anulado, solo lectura
  end
```

Nota de crédito (F-VTA-11): documento propio, numerado y asociado a la factura; solo «Devolución de productos»
devuelve mercadería al depósito de origen.

```mermaid
flowchart TD
  A[Factura confirmada] --> B[Nota de crédito]
  B --> C{Motivo}
  C -- Devolución de productos --> D[Líneas y cantidades a devolver]
  C -- Devolución de importe --> E[Importe sin mercadería]
  C -- Descuento o bonificación --> F[Ajuste de precio sin mercadería]
  D --> G[Entrada de stock al depósito de origen]
  E --> H[Sin cambio de stock]
  F --> H
  G --> I[Nota asociada, numerada, importes que restan de lo facturado]
  H --> I
  I --> J[Tarjeta de la nota en la factura]
```

Detalle: [Ventas · listado, estados y anulación (técnico)](ventas-listado-estados-y-anulacion.md).

## Ventas cobros y conciliación (MSF-195)

Cobro (F-VTA-12), conciliación (F-VTA-13) y contrarreembolso (F-VTA-14) del libro de cobros
`dominio.cobros_comprobante`. El único camino al libro es `private.registrar_cobro_interno`: por eso
Cobrado y Deuda los aplica él (con `private.marcar_estado_cobro_comprobante` de MSF-177) y nadie los
cambia a mano.

Del cobro al estado del comprobante:

```mermaid
flowchart TD
  A[Factura confirmada con saldo] --> B[Mostrador / Administración: Registrar cobro<br/>forma de pago, cuenta de cobro, importe]
  B --> C{¿Importe válido?<br/>mayor a 0 y no mayor al saldo}
  C -- no --> X[Error en el campo, no se guarda nada]
  C -- sí --> D[Se guarda el cobro con actor y tienda<br/>+ evento comprobante.cobro_registrado]
  D --> E{¿Saldo = 0?}
  E -- sí --> F[marcar_estado_cobro_comprobante → Cobrado]
  E -- no --> G{¿La forma de pago genera deuda?}
  G -- sí --> H[marcar_estado_cobro_comprobante → Deuda]
  G -- no --> I[El estado no cambia, queda con saldo]
  H --> J[Otro cobro: vuelve a B]
  I --> J
```

Conciliación (F-VTA-13): no es un estado del comprobante, es la **aprobación** del cobro.

```mermaid
stateDiagram-v2
  [*] --> por_conciliar : cobro con cuenta de cobro registrado (F-VTA-12)
  por_conciliar --> conciliado : Administración / Administrador aprueba contra el extracto (FR-021)
  conciliado --> por_conciliar : revertir la conciliación (FR-021)
  note right of por_conciliar
    Conciliar o revertir no cambia el estado del comprobante (FR-022).
    El estado repetido es un no-op (idempotente).
  end note
```

Contrarreembolso (F-VTA-14): lo cobra Administración. **MSF-135 no lo abre todavía**: el aviso de contrarreembolso
del prototipo quedó fuera de alcance de la épica de despacho, así que `private.abrir_contrarreembolso` (MSF-195)
**no tiene llamador en producción** — hoy solo lo invoca el *seed* local.

```mermaid
sequenceDiagram
  participant A as Administración
  participant DB as Base (RPC)
  A->>DB: marcar_contrarreembolso_cobrado(id)
  DB-->>DB: registra el cobro con origen contrarreembolso (FR-042)
  DB-->>DB: marcar_estado_cobro_comprobante → Cobrado si el saldo llega a 0 (FR-004)
  DB-->>A: contrarreembolso «Cobrado» + evento contrarreembolso.cobrado (FR-043)
```

Empresa activa (Principio VIII): las tres pantallas invalidan y recargan **todas** sus consultas al
cambiarla, reencuadran la carga por tandas y descartan el filtro de cuenta que ya no existe; el detalle del
comprobante además cierra con aviso el diálogo «Registrar cobro» abierto.

Detalle: [Ventas · cobros y conciliación (técnico)](ventas-cobros-y-conciliacion.md).

## Ventas mejoras (MSF-193)

Venta de mostrador (F-VTA-31 / MSF-329), precio especial por cliente (F-VTA-32 / MSF-340) y cierre de
caja diario (F-VTA-33 / MSF-349). Las tres historias **reutilizan** el comprobante, las líneas y el
libro de cobros ya construidos: ninguna recrea el comprobante ni el cobro.

Venta de mostrador (F-VTA-31): el borrador **nace en el primer escaneo**, no al abrir la pantalla. Los
códigos que llegan mientras otro se resuelve **se encolan** y se procesan en orden.

```mermaid
flowchart TD
  A[Abrir Venta de mostrador<br/>empresa activa concreta] --> B{Escanear EAN-13}
  B --> C[buscar_producto_por_codigo_barras]
  C --> D{¿Existe y está activo?}
  D -- no --> X[«Producto no encontrado»]
  X --> B
  D -- sí --> E{¿Es el primer escaneo?}
  E -- sí --> F[crear_comprobante: factura borrador,<br/>canal Mostrador, Consumidor final]
  E -- no --> G[Venta en curso]
  F --> G
  G --> H[guardar_lineas_comprobante: cantidad 1<br/>o incrementa la línea]
  H --> I{¿Seguir escaneando?}
  I -- sí --> B
  I -- no --> J[Cobrar: confirmar_comprobante<br/>+ registrar_cobro por el total]
  J --> K[Venta confirmada y cobrada]
```

Precio especial (F-VTA-32): el descuento lo pone el **Administrador** en la ficha del cliente y lo
aplica la **base** sobre el neto de escala, antes del IVA. El cliente nunca manda el descuento.

```mermaid
sequenceDiagram
  participant AD as Administrador
  participant DB as Base
  participant V as Vendedor
  AD->>DB: UPDATE clientes SET descuento = 5
  DB-->>DB: comprueba que el actor es Administrador (42501 si no)
  DB-->>DB: evento cliente.descuento_editado
  V->>DB: guardar_lineas_comprobante(lineas)
  DB->>DB: lee clientes.descuento (nunca el payload)
  DB-->>DB: precio = round(neto de escala × (1 − 5/100), 2)
  DB-->>V: línea con descuento_pct = 5
```

Cierre de caja (F-VTA-33): es una **máquina de estados** sobre (empresa, fecha). «Abierta» es la
ausencia de fila: solo existe cuando alguien cerró.

```mermaid
stateDiagram-v2
  [*] --> abierta: día sin cierre (cobros registrables)
  abierta --> cerrada: cerrar_caja (resume por forma de pago y cuenta)
  cerrada --> reabierta: reabrir_caja (habilita los cobros del día)
  reabierta --> cerrada: cerrar_caja de nuevo (rehace el resumen)
  note right of cerrada
    Toda escritura sobre los cobros de ese día se rechaza
    con 55000: el disparador cobros_comprobante_caja_cerrada
    (disparador de la épica MSF-193; todavía no está en el árbol principal).
  end note
```

Cerrar y registrar un cobro del mismo día toman el **mismo candado transaccional**
(`private.candado_caja`), así que ningún cobro se cuela entre el resumen y el cierre. El «día» se
calcula en la **zona horaria de la organización** (`private.dia_caja` / `private.hoy_caja`), no en la de
la sesión de la base.

Empresa activa (Principio VIII): el mostrador es de **una sola tienda** (con «Todas mis empresas» pide
elegir una) y al cambiarla **descarta la venta en curso con aviso**; el cierre de caja recarga la
lista, vuelve a la página 1 y **descarta el diálogo abierto**.

Detalle: [Venta de mostrador (técnico)](ventas-mostrador.md),
[Precios especiales por cliente (técnico)](ventas-precios-especiales.md) y
[Cierre de caja (técnico)](ventas-cierre-caja.md).

## Ventas reportes básicos (MSF-338)

Cálculo de los dos reportes (F-VTA-22 «Más vendidos» y F-VTA-23 «Ranking de clientes»). El criterio de qué
cuenta como venta **no se reimplementa**: las vistas de `analitica` llaman a
`private.comprobante_cuenta_como_facturado` (factura o nota de crédito; no borrador, anulada ni presupuesto)
y a `private.signo_comprobante` (nota de crédito = −1), a través de envoltorios `security definer` de
`analitica`.

```mermaid
flowchart TD
  A["Comprobantes del rango<br/>dominio.comprobantes_venta (+ líneas)"] --> B{"¿Cuenta como facturado?<br/>private.comprobante_cuenta_como_facturado"}
  B -- "No (presupuesto, borrador, anulada)" --> X["Se ignora: no suma unidades, importe ni comprobantes"]
  B -- "Sí (factura / nota de crédito)" --> C["Signo: factura = +1, nota de crédito = −1<br/>private.signo_comprobante"]
  C --> D["Unidades / importe / comprobantes con signo<br/>(importe con IVA: total_con_iva)"]
  D --> E{"¿Qué reporte?"}
  E -- "Más vendidos" --> F["analitica.ventas_producto_mas_vendido<br/>empresa × producto × depósito × fecha"]
  E -- "Ranking" --> G["analitica.ventas_ranking_clientes<br/>empresa × cliente × fecha"]
  F --> H["Tablero de Superset (guest token con rls por organización y empresa)"]
  G --> H
  G --> I["public.leer_ranking_ventas → .xlsx (misma vista, mismos totales)"]
```

Acceso al tablero (F-VTA-22): la pantalla pide el guest token y el filtro por empresa viaja en la
cláusula `rls`.

```mermaid
sequenceDiagram
  actor U as Administración
  participant R as Refine (Reportes de ventas)
  participant E as emitir-acceso-reporte
  participant S as Superset
  U->>R: Abre /ventas/reportes y elige período y tienda
  R->>R: ¿nivel_seccion('reportes') ≥ lectura?
  alt Sin sección
    R-->>U: Acceso restringido (sin pedir token)
  else Con sección
    R->>E: Pide token del tablero (+ empresa activa)
    E->>E: resolver_organizacion_reporte (org) + empresas accesibles del usuario
    alt Rechazo por permisos
      E-->>R: 403
      R-->>U: Acceso restringido
    else No se pudo resolver el alcance
      E-->>R: 503 alcance_no_resuelto
      R-->>U: Error de carga + Reintentar
    else OK
      E->>S: guest_token con rls organizacion_id (+ empresa_id IN …)
      S-->>R: token
      R->>S: Monta el tablero con los filtros nativos preseleccionados
      S-->>U: Datos solo de la organización y las empresas accesibles
    end
  end
```

Exportación del ranking (F-VTA-23): **la base autoriza, no el botón**.

```mermaid
sequenceDiagram
  actor U as Administración
  participant R as Refine (Ranking de clientes)
  participant B as public.leer_ranking_ventas
  participant X as exportarRankingVentas (write-excel-file)
  U->>R: Pulsa «Exportar a Excel»
  R->>B: Lee el ranking por lotes (filtros vigentes)
  alt Sin la sección reportes
    B-->>R: 42501
    R-->>U: Error + Reintentar
  else Con permiso
    B-->>R: Filas y totales (misma vista que el tablero)
    R->>X: Arma el .xlsx por lotes (texto neutralizado)
    X-->>U: Descarga ranking-clientes-ventas-<desde>_<hasta>.xlsx
  end
```

Empresa activa (Principio VIII): al cambiarla se invalidan y recargan **todas** las consultas de la pantalla
(el conteo, el tablero y la exportación en curso), y no queda ninguna fila de la empresa anterior.

Detalle: [Ventas · reportes básicos (técnico)](ventas-reportes.md).

## Ventas despacho y faltantes (MSF-135)

Estado de despacho de una factura (F-VTA-15), envío con transporte y guía (F-VTA-16), tablero (F-VTA-17) y
faltantes (F-VTA-18). La máquina de estados vive en `dominio.comprobantes_venta.estado_despacho`, **separada** del
estado documental de MSF-177.

```mermaid
stateDiagram-v2
    [*] --> sin_armar: Factura confirmada (forma de envío sin estado inicial)
    [*] --> armando: Factura confirmada (forma de envío «armando»)
    [*] --> listo_para_despachar: Factura confirmada (forma de envío «listo»)
    sin_armar --> armando: Empezar a armar (registra «Armó»)
    armando --> incompleto: Registrar faltantes
    incompleto --> armando: Reanudar armado (resuelve los faltantes)
    armando --> listo_para_despachar: Controlar (registra «Controló»)
    listo_para_despachar --> entregado: Entregar (registra «Entregó» y descuenta reservas «A pedido»)
    entregado --> [*]
```

El armado, el control y la entrega:

```mermaid
sequenceDiagram
  actor D as Depósito (arma)
  actor C as Depósito (controla)
  actor E as Entrega (despachar)
  participant UI as Comprobante
  participant RPC as cambiar_estado_despacho
  participant ST as Reservas «A pedido»
  D->>UI: «Empezar a armar» + responsable
  UI->>RPC: estado=armando, responsable
  C->>UI: «Controlar» + responsable
  UI->>RPC: estado=listo_para_despachar, responsable
  RPC-->>UI: rechaza si Controló = Armó y no es Administrador
  E->>UI: «Entregar» + responsable
  UI->>RPC: estado=entregado, responsable
  RPC->>ST: descuenta_reservas_entrega (misma transacción, todo o nada)
  RPC->>RPC: exige transporte y guía si la forma de envío los pide
  RPC-->>UI: comprobante entregado + actividad despacho.estado_cambiado
```

El faltante:

```mermaid
flowchart TD
  A[Pedido en Armando] --> B{¿Alcanza el stock para armar la línea?}
  B -- sí --> Z[Sigue el armado]
  B -- no --> C["Elegir línea y cantidad faltante"]
  C --> D{¿Cantidad entre 1 y lo pedido?}
  D -- no --> E[Se rechaza con un mensaje claro, sin cambios]
  D -- sí --> F["Guarda el faltante abierto, uno por línea"]
  F --> G[La factura pasa a Incompleto + actividad]
  G --> H["Aparece en Ventas · Faltantes"]
  H --> I["Reanudar el armado → los faltantes quedan resueltos"]
```

Empresa activa (Principio VIII): el tablero y la pantalla de Faltantes recarga todas sus consultas y reencuadra
la carga por tandas al cambiarla; en la factura, la tarjeta de responsables y el bloque de envío sueltan lo elegido y
releen; el diálogo «Registrar faltantes» se cierra con aviso.

Detalle: [Ventas · despacho y faltantes (técnico)](ventas-despacho-y-faltantes.md).

## Catálogo (MSF-160)

- **[Arquitectura](../diagrams/msf-160-architecture.html)** y **[ERD](../diagrams/msf-160-erd.html)**. Detalle: [Catálogo: listado, empresas y categorías](catalogo-listado-y-categorias.md).

## Catálogo: disponibilidad y escaneo (MSF-179)

Disponibilidad del producto (F-CAT-17): la etiqueta se resuelve en la base
(`private.disponibilidad_producto(uuid)`); la elección manual `a_pedido` / `stock_entrante` manda sobre la
derivada (`stock` / `sin_stock` según `dominio.existencias.cantidad`) y se puede quitar para volver a la
derivada. Rama de la épica `epic/MSF-179-…`, pendiente de merge a `main`. Detalle:
[Catálogo: costo y disponibilidad](catalogo-costo-y-disponibilidad.md).

```mermaid
stateDiagram-v2
    [*] --> Derivada: producto sin elección manual
    state Derivada {
        [*] --> SinStock: disponible = 0
        SinStock --> Stock: entra mercadería (disponible > 0)
        Stock --> SinStock: se agota (disponible = 0)
    }
    Derivada --> APedido: elegir «A pedido»
    Derivada --> StockEntrante: elegir «Stock entrante en breve»
    APedido --> StockEntrante: cambiar
    StockEntrante --> APedido: cambiar
    APedido --> Derivada: quitar la elección
    StockEntrante --> Derivada: quitar la elección
```

Búsqueda por código de barras con lector (F-CAT-14): un texto de exactamente 13 dígitos se resuelve por
coincidencia exacta sobre `codigo_barras`; cualquier otro texto sigue por nombre o SKU (MSF-160).

```mermaid
sequenceDiagram
    actor U as Persona con lector
    participant L as Listado de Productos
    participant V as v_productos_listado
    U->>L: Escanea el código (el lector teclea 13 dígitos + Enter)
    L->>L: ¿texto de exactamente 13 dígitos?
    alt código de barras válido
        L->>V: coincidencia exacta por codigo_barras (misma organización)
        V-->>L: 0 o 1 producto
        L-->>U: muestra el producto (o «No hay productos que coincidan»)
    else texto libre
        L->>V: búsqueda por nombre o SKU (MSF-160)
        V-->>L: resultados
    end
```

## Acceso y sesión (MSF-119)

Ingreso → `bloqueo_acceso_cliente` → Auth (hook `verificar_intento_acceso` cuenta fallos) → consulta de `estado` (suspendido: rechazo y cierre) → sesión (`localStorage` con «Mantener», `sessionStorage` sin ella) → vence a 12 h de inactividad o por `timebox` de 30 días. Recuperación: aviso neutro → enlace de 1 h y un solo uso → definir contraseña. Dueño: spec `20261012-140000-acceso-y-organizacion`; tests: Vitest, pgTAP (`estado_usuario`, `bloqueo_servidor`, `rls_en_toda_tabla`, `aislamiento_organizaciones`, `cortar_sesiones_suspendido`) y `scripts/e2e-acceso.e2e.mjs`.

```mermaid
stateDiagram-v2
  [*] --> SinSesion
  SinSesion --> SesionDePestana: ingreso sin «Mantener»
  SinSesion --> SesionMantenida: ingreso con «Mantener»
  SesionDePestana --> SinSesion: 12 h de inactividad
  SesionDePestana --> SinSesion: «Cerrar sesión»
  SesionMantenida --> SinSesion: 30 días (timebox)
  SesionMantenida --> SinSesion: «Cerrar sesión»
  SesionDePestana --> SinSesion: cuenta suspendida (trigger corta auth.sessions)
  SesionMantenida --> SinSesion: cuenta suspendida (trigger corta auth.sessions)
  SinSesion --> Bloqueado: 5 intentos fallidos por correo
  Bloqueado --> SinSesion: pasan 15 min
  Bloqueado --> Bloqueado: nuevo intento rechazado
```

Detalle: [Acceso y organización (técnico)](acceso.md) · resumen de producto: [Acceso](../acceso-ingreso.md).

## Rentabilidad (MSF-120)

Cálculo al leer + tablero embebido + restricción por sección. El neto sale de `public.precios_empresa_neto`,
el costo de `dominio.producto_costos` convertido con `private.a_pesos` y el umbral de
`dominio.rentabilidad_config`; las tres vistas de `analitica` se derivan de la vista base. El guest token
lleva `rls` por `organizacion_id` y `emitir-acceso-reporte` solo lo emite si la persona tiene la sección del
reporte (`reportes.seccion`).

```mermaid
flowchart LR
  P["Producto × tienda<br/>precio neto y costo"] --> M["analitica.margen_producto_canal<br/>(margen, %, estado)"]
  U["Umbral de la organización"] --> M
  M --> R["Resumen por empresa"]
  M --> C["Consolidado ponderado"]
  C --> Q["rentabilidad_conteo_margen()"]
  Q --> A["Aviso «Ver detalle»"]
  A --> T["Por producto con filtro bajo/negativo"]
  M --> S["Tableros Superset embebidos"]
```

- Sin costo, sin neto positivo o sin cotización → **no hay fila**; no se inventa el margen.
- Guardar el umbral deja `rentabilidad.umbral_actualizado` en Actividad y recarga tablero y aviso.
- El aviso navega a `/rentabilidad/productos?estado=bajo_o_negativo`; el parámetro se traduce a un filtro
  nativo de Superset con valores de una lista cerrada.
- Detalle: [Rentabilidad](rentabilidad.md). Dueños: F-REN-01 (cálculo, umbral y token), F-REN-02 (resumen,
  aviso y estados), F-REN-03 (tabla y filtros).
## Migración inicial de datos (MSF-142)

Archivo CSV en el navegador → previsualización → lotes atómicos por RPC → conciliación contra el
origen. Sin worker ni Kestra: el navegador del Administrador es el único ejecutor y la organización
sale de la sesión. El detalle de tablas, contrato CSV y RPC está en
[Migración inicial de datos](migracion-inicial-de-datos.md).

```mermaid
stateDiagram-v2
  [*] --> Subido: subir CSV UTF-8
  Subido --> Mapeado: mapear columnas
  Mapeado --> VistaPrevia: validar filas
  VistaPrevia --> Aplicando: Importar N
  Aplicando --> Aplicada: lotes completos
  Aplicando --> Fallida: error de lote o carga incompleta
  Fallida --> Aplicando: reintento idempotente
  Subido --> Cancelada: Cancelar
  Mapeado --> Cancelada: Cancelar
  VistaPrevia --> Cancelada: Cancelar
```

```mermaid
flowchart LR
  C["CSV UTF-8"] --> P["Previsualizar lote (nueva / actualizada / error)"]
  P --> A["Aplicar lote (upsert por identificador externo)"]
  A --> F["migracion_filas (resultado por fila)"]
  F --> R["Cerrar carga"]
  R --> I["Informe de conciliación"]
  I -->|diferencia 0| OK["Conciliado"]
  I -->|diferencia distinta de 0| X["Revisar errores u omitidos"]
```

Orden del corte: clientes → proveedores → vínculos proveedor ↔ producto → archivo de ingresos. El
archivo no mueve stock y el stock inicial entra por F-STK-07 (Stock). Plan y criterios de negocio:
[Migración inicial de datos (producto)](../producto/migracion-inicial-de-datos.md).
## Stock · lotes e inventario (MSF-131)

- **Carga en lote (F-STK-10)**: el formulario envía las líneas y una clave de idempotencia a `registrar_lote_stock`;
  la RPC bloquea por organización, asigna el número y llama a `registrar_movimiento_stock` una vez por línea con
  `p_lote`. Cualquier error revierte el lote, los movimientos y el stock.

```mermaid
sequenceDiagram
  actor U as Depósito
  participant UI as Carga en lote
  participant RPC as registrar_lote_stock
  participant MOV as registrar_movimiento_stock
  U->>UI: Proveedor, fecha, motivo y líneas
  U->>UI: Confirmar
  UI->>RPC: líneas + motivo + clave de idempotencia
  RPC->>RPC: valida permiso, líneas, fecha y clave
  RPC->>RPC: bloquea por organización y asigna número
  loop cada línea
    RPC->>MOV: entrada con p_lote
    MOV-->>RPC: movimiento con saldo
  end
  alt todo bien
    RPC-->>UI: lote + movimientos
    UI-->>U: «Lote N registrado» e historial
  else cualquier línea falla
    RPC-->>UI: error (nada se guarda)
    UI-->>U: mensaje claro y reintento con la misma clave
  end
```

- **Toma de inventario (F-STK-11)**: se elige categoría, se cargan los contados y `confirmar_toma_inventario` crea un
  ajuste por producto con diferencia contra el stock del depósito por defecto. La toma no se persiste: repetir la
  confirmación no crea movimientos porque la diferencia ya es cero.

```mermaid
flowchart LR
  A[Elegir categoría] --> B[Productos activos + stock del depósito por defecto]
  B --> C[Ingresar contado y ver diferencia]
  C -->|campo vacío| D[Producto no se toca]
  C -->|Confirmar| E[confirmar_toma_inventario]
  E --> F{¿Diferencia?}
  F -->|sí| G[Movimiento ajuste, motivo Toma de inventario]
  F -->|no| H[Sin movimiento]
  G --> I[Resultado: producto, diferencia y saldo]
  H --> I
  I --> J[Historial de Movimientos]
```

Detalle técnico y reversión: [Stock · lotes e inventario](stock-lotes-e-inventario.md).
## Cuenta web del cliente (MSF-237)

Invitación desde el panel → enlace de Auth al dominio de la tienda → el cliente define su contraseña →
ingresa y consulta su estado en cada carga → ve los precios de su escala. La cuenta no es miembro del
panel y no hay auto-registro (D2). Detalle: [Cuenta web del cliente](cuenta-web-cliente.md).

```mermaid
stateDiagram-v2
  [*] --> NoHabilitado
  NoHabilitado --> SinCuenta: Habilitar en la tienda
  SinCuenta --> Activa: Crear cuenta web / invitación
  Activa --> Activa: Restablecer clave
  Activa --> Suspendida: Suspender acceso
  Suspendida --> Activa: Reactivar acceso
  SinCuenta --> NoHabilitado: Deshabilitar tienda
  Activa --> NoHabilitado: Deshabilitar tienda
  Suspendida --> NoHabilitado: Deshabilitar tienda
  NoHabilitado --> Activa: Rehabilitar (conserva la cuenta activa)
  NoHabilitado --> Suspendida: Rehabilitar (conserva la cuenta suspendida)
```

```mermaid
sequenceDiagram
  actor Op as Operador (panel)
  participant EF as Edge invitar-cliente
  participant DB as Postgres (cuentas_cliente)
  participant Auth as Supabase Auth
  actor Cli as Cliente (tienda)
  Op->>EF: Crear cuenta web (JWT del operador)
  EF->>DB: preparar_cuenta_cliente
  EF->>Auth: createUser / reutilizar
  EF->>DB: vincular_cuenta_cliente (activa + actividad)
  EF->>Auth: enlace para definir contraseña
  Auth-->>Cli: correo con enlace a /definir-contrasena
  Cli->>Auth: define la contraseña
  Cli->>DB: acceso_cliente_por_dominio(host)
  DB-->>Cli: solo activa deja la sesión
```

El precio sigue el tipo y el estado del cliente en cada carga: visitante o cuenta no activa, precio
público; minorista, x1; mayorista, x1/x5/x10/x50 en la ficha (tarjetas en x1, D3). La recuperación
responde siempre igual y solo envía el enlace con una cuenta activa en esa tienda.

## Mejoras de clientes y proveedores (MSF-445)

Detalle: [Mejoras de clientes y proveedores](mejoras-de-clientes-y-proveedores.md). Los cuatro flujos
transcriben los requisitos de la spec (`specs/20261029-100000-mejoras-de-clientes-y-proveedores/`).

```mermaid
flowchart TD
  A["Ficha: Imprimir etiqueta de envío<br/>o Listado: clientes marcados"] --> B{"¿Tiene dirección?"}
  B -- "No (ninguno apto)" --> C["Aviso: qué dato falta<br/>no se genera etiqueta"]
  B -- "Sí / algunos" --> D["Hoja con una etiqueta por cliente apto<br/>(los sin dirección se nombran en el aviso)"]
  D --> E["Diálogo de impresión / guardar como PDF"]
  E --> F["Etiqueta enviada a imprimir"]
```

```mermaid
sequenceDiagram
  actor Adm as Administrador
  participant UI as Ficha / diálogo Fusionar
  participant DB as RPC fusionar_clientes
  Adm->>UI: Fusionar con otro cliente…
  UI->>DB: vista previa (conservar, descartar)
  DB-->>UI: compras y cuentas web de cada uno
  alt ambos con cuenta web activa
    UI->>Adm: elegir cuál cuenta web se mantiene
  end
  Adm->>UI: Confirmar
  UI->>DB: fusionar_clientes(conservar, descartar, cuenta_web_de)
  alt no es Administrador / datos inválidos / dos activas sin resolver
    DB-->>UI: rechazo sin cambios
  else
    DB->>DB: reasigna ventas, cuenta web y campañas
    DB->>DB: archiva al descartado
    DB->>DB: registra cliente.fusionado
    DB-->>UI: resumen
    UI->>Adm: ficha del conservado con la suma de compras
  end
```

```mermaid
flowchart TD
  A["Registrar ingreso de mercadería"] --> B{"¿La línea trae costo?"}
  B -- "Sí" --> C["Se guarda el costo unitario"]
  B -- "No" --> D["Se guarda sin costo<br/>(no es cero)"]
  C --> E["Evolución del costo por producto"]
  D --> E
  E --> F["Serie por proveedor: solo líneas con costo<br/>de ingresos no anulados, con su fecha"]
```

```mermaid
stateDiagram-v2
  [*] --> Secundario: agregar contacto
  Secundario --> Principal: marcar como principal
  Principal --> Secundario: se marca otro como principal
  note right of Principal
    A lo sumo uno por proveedor.
    Alimenta persona de contacto,
    correo y teléfono de la ficha.
  end note
```

## Newsletter de la tienda (MSF-468)

Dos flujos distintos sobre el **mismo motor de envío** (el del correo masivo a clientes): el de
**confirmaciones** (una suscripción por tienda) y el de **envíos** (una campaña del newsletter). El
cupo diario por organización, el reclamo con vencimiento y la baja por hash son los del correo masivo: el
newsletter no tiene un segundo motor ni un segundo proveedor.

```mermaid
sequenceDiagram
  autonumber
  participant V as Visitante
  participant DB as Supabase
  participant K as Kestra (newsletter-confirmaciones)
  participant S as SMTP
  participant A as Administrador
  V->>DB: suscribirse_newsletter (correo, consentimiento, clave, trampa)
  DB-->>V: ok (idéntico exista o no la dirección)
  DB->>DB: límite 5/h por visitante + 3 por dirección + 200 por tienda y hora
  K->>DB: reclamar_confirmaciones_newsletter(lote, 900)
  DB-->>K: token nuevo (solo su SHA-256), vence en 48 h
  K->>S: correo de confirmación con el enlace
  V->>DB: confirmar_newsletter(host, token)
  DB-->>V: confirmado
  A->>DB: enviar_newsletter(id, version, clave)
  DB->>DB: foto del contenido + confirmados de la tienda
  DB->>DB: campaña tipo newsletter (cupo diario compartido)
  K->>DB: reclamar_lote_correo_masivo
  DB-->>K: cuerpo_html, remitente, tienda, token de baja
  K->>S: correo con el pie y el enlace de baja
  V->>DB: dar de baja (un clic) → baja, conserva el correo
```

Los envíos salen **al menos una vez**: si Kestra se corta entre enviar y cerrar, el reclamo vence y el
correo puede salir de nuevo. La función está **apagada por defecto** (bandera `newsletter` + interruptor
por tienda): apagada, no sale ningún correo. Detalle de tablas, RPC, flags y pruebas:
[Newsletter de la tienda](newsletter.md). Dueños: RF-NL-1…RF-NL-27 (MSF-468).

## Convención

- **Mermaid** para lo que se lee en GitHub y en esta wiki.
- **Archify** para lo que se explora (zoom, foco, fuentes), validado con `finalize`.
- Todo flujo tiene un **dueño** (spec/FR) y un **test** (Vitest/pgTAP/e2e) que lo respalda.
