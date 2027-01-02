# Feature Specification: Mercadería en moto (MSF-1122)

**Feature Branch**: `sdlc/msf-1122-cliente-mercaderia-en-moto` · **Created**: 2026-12-31 · **Status**: Draft (spec para aprobación del dueño)

**Delivery scope**: `refine` (apps/web) y `supabase` (migraciones, RPC, pgTAP). Sin `kestra`, `superset` ni `workers`.

**Pedido del cliente (16-dic)**: «Un registro de lo que se le da a la moto en cambios y devoluciones, que descuente el stock al entregarlo.» Historias: F-VTA-48 (MSF-1123) envíos por cambio o devolución · F-VTA-49 (MSF-1124) descuento de stock · F-VTA-50 (MSF-1125) cierre por producto · F-VTA-51 (MSF-1126) resumen por mensajero. **Las dos últimas son propuesta propia, a confirmar con el cliente** (la guía `design/GUIA-pedidos-cliente.md` lo dice); el cliente pidió solo F-VTA-48 y F-VTA-49.

**Dependencias**: ninguna sin mergear. Se apoya en lo ya entregado por MSF-145 (`envios_moto`, PR #825), el motor de stock (`registrar_movimiento_stock`) y el prototipo `design/pantallas/VentasTransportes.dc.html` (PR #1368). Decisiones y descartes: [`decisiones.md`](./decisiones.md) (D1–D20).

**Regla de fuentes**: la UI la manda el prototipo (`VentasTransportes`, pestaña Motos); el comportamiento, esta spec. Se transforma la pantalla: **no se quita nada**. Donde el prototipo no dibuja algo que hace falta, se anota como *diferencia declarada*.

## Qué ya existe (verificado en `dokploy`, 3dbdef7d7)

- **Hecho, no se rehace**: tabla `dominio.envios_moto` (`20270222200100`), RPC `registrar_envio_moto`, `actualizar_envio_moto`, `comprobantes_para_envio_moto`, `listar_envios_moto` (`20270222200200`), `rendir_envios_moto` con cobro en el libro (`20270222300100`, `20270228110100`), `resumen_motos_sin_rendir`, ajuste del abono por nota de crédito (`20270228110200`), pestaña `TransportesMotos`, `EnvioMotoDialog`, `RendicionMotosDialog`, tests pgTAP `ventas_motos_*` y spec `20261024-130000-ventas-motos`.
- **Parcial**: el envío exige hoy un comprobante de venta (`comprobante_id not null`) y no sabe de motivo, cliente libre ni mercadería.
- **Por hacer**: motivo, cliente libre, mercadería con su descuento de stock, cierre por producto y resumen por mensajero.
- El stock se mueve con `private.aplicar_movimiento_deposito` (bloquea por producto; «No hay stock suficiente» = 23514); la RPC pública `registrar_movimiento_stock` exige `stock` en edición. Precedente: `private.mover_stock_reparacion` (`20270201200106`), que además usa `movimientos_stock.origen = 'service'` (`20270201200104`). Las RPC `rendir_envios_moto`, `actualizar_envio_moto`, `resumen_motos_sin_rendir` y `listar_envios_moto` hoy hacen join a `comprobantes_venta`: hay que reemplazarlas (FR-007).

## Decisiones delegadas y supuestos a confirmar

Ninguno es una decisión del dueño: son recomendaciones. Detalle en `decisiones.md`.

| # | Pregunta del ticket / hueco | Recomendación (supuesto) |
|---|---|---|
| S1 | **Qué pasa con lo que vuelve** | Cambio: «Volvió» y «En buen estado» suman al stock. Venta: «Volvió» no mueve stock y avisa de hacer la nota de crédito. «Fallado» se aparta y no entra al stock vendible (D5) |
| S2 | **Qué pasa con lo que no vuelve** | «No apareció»: el stock queda descontado y la unidad queda pendiente a nombre del mensajero, visible en el resumen; sin reposición ni cobro automáticos. El cierre no se reabre (D5) |
| S3 | «Al entregarlo» | Se descuenta al **registrar el Cambio** (se le entrega a la moto), no al marcar «Enviado» (D4) |
| S4 | Cliente de Cambio y Devolución | Texto libre, sin comprobante (D2) |
| S5 | Depósito | El depósito por defecto de la organización (D7) |
| S6 | Sin stock suficiente | No se registra el Cambio (D8) |
| S7 | Rendición de Cambio y Devolución | Cuenta el efectivo; no asienta cobro en el libro porque no hay factura (D12) |
| S8 | Quién puede sacar stock con un Cambio | Operador o Administrador con `ventas` en edición, sin exigir `stock` (el código no comprueba ese permiso; el rol Operador por defecto ya lo tiene en edición): es como una venta de mostrador, acotado por stock disponible, tope de renglones y evento con actor (D10) |

## Modelo de datos (DER)

Esquema (Principio VII, verificado objeto por objeto): la tabla nueva es dominio del despacho de ventas, igual que `envios_moto` y `comprobantes_venta`: **`dominio`**. Nada de plataforma. Migraciones **aditivas** con reversión en su encabezado; las excepciones declaradas: se amplía el `check` de `movimientos_stock.origen` (reversión solo hacia adelante: el libro no se edita, ver D6) y es que `comprobante_id` pasa a admitir nulo (se revierte solo si no hay filas sin comprobante; ver plan).

| Tabla | Estado | Cambio |
|---|---|---|
| `dominio.envios_moto` | alterada | Suma `motivo`, `cliente_nombre` y `empresa_id`; `comprobante_id` admite nulo según el motivo |
| `dominio.envios_moto_items` | nueva | Mercadería del envío: lo que lleva y lo que trae, con su resultado y el movimiento de stock que generó |
| `dominio.comprobantes_venta` | existente | Su empresa y sus renglones alimentan los envíos de Venta |
| `dominio.comprobantes_venta_lineas` | existente | Se copian como mercadería «lleva» al registrar una Venta |
| `dominio.productos` | existente | Producto de cada renglón |
| `dominio.movimientos_stock` | alterada | Libro de stock: `origen` admite `envio_moto` y suma `envio_moto_id`; recibe la salida y la entrada |
| `public.organizaciones` | existente | Organización dueña de los datos |

```mermaid
erDiagram
  organizaciones ||--o{ envios_moto : "tiene"
  comprobantes_venta ||--o| envios_moto : "se envía en (solo Venta)"
  comprobantes_venta ||--o{ comprobantes_venta_lineas : "tiene"
  envios_moto ||--o{ envios_moto_items : "lleva o trae"
  productos ||--o{ envios_moto_items : "es"
  envios_moto_items }o--o| movimientos_stock : "salida o entrada"
  productos ||--o{ movimientos_stock : "se mueve en"
  envios_moto ||--o{ movimientos_stock : "origina (origen envio_moto)"

  envios_moto {
    uuid id PK
    uuid organizacion_id FK
    uuid comprobante_id FK "alterada: ahora admite nulo; obligatorio solo si motivo = venta"
    text motivo "nueva: venta, cambio o devolucion; por defecto venta"
    text cliente_nombre "nueva: texto libre hasta 120; obligatorio si no es venta"
    uuid empresa_id FK "nueva: empresa del envío; se completa desde el comprobante en los existentes"
    text mensajero
    numeric costo_envio
    numeric abono
    boolean enviado
    boolean rendido
    timestamptz updated_at
  }
  envios_moto_items {
    uuid id PK "nueva"
    uuid organizacion_id FK "nueva"
    uuid envio_id FK "nueva: FK compuesta (envio_id, organizacion_id)"
    text sentido "nueva: lleva o trae"
    uuid producto_id FK "nueva: FK compuesta (producto_id, organizacion_id)"
    integer cantidad "nueva: 1 a 999"
    text resultado "nueva: nulo = abierto; lleva: entregado, volvio, no_aparecio; trae: buen_estado, fallado"
    timestamptz cerrado_en "nueva"
    uuid cerrado_por "nueva: sin FK, como el resto del historial"
    uuid movimiento_salida_id FK "nueva: salida al registrar un Cambio"
    uuid movimiento_entrada_id FK "nueva: entrada al volver o venir en buen estado"
    timestamptz created_at "nueva"
  }
  comprobantes_venta {
    uuid id PK
    uuid empresa_id FK
  }
  comprobantes_venta_lineas {
    uuid id PK
    uuid comprobante_id FK
    uuid producto_id FK
    integer cantidad
  }
  productos {
    uuid id PK
  }
  movimientos_stock {
    uuid id PK
    uuid producto_id FK
    text tipo
    integer diferencia
    text origen "alterada: admite envio_moto"
    uuid envio_moto_id FK "nueva: FK compuesta (envio_moto_id, organizacion_id)"
    text referencia "existente: clave de idempotencia"
  }
  organizaciones {
    uuid id PK
  }
```

## User Scenarios & Testing

### US1 · F-VTA-48 Envíos por cambio o devolución (MSF-1123, P1)
Quien despacha registra un envío con **motivo** Venta, Cambio o Devolución. Venta se comporta como hoy. Cambio y Devolución llevan un cliente escrito a mano y no un comprobante; el Cambio además lista los productos que lleva.
1. **Dado** «Registrar envío» con motivo Cambio, cliente, mensajero y al menos un producto, **cuando** se guarda (**desde F-VTA-49**: hasta entonces el motivo Cambio se ve deshabilitado y el servidor lo rechaza, FR-008), **entonces** aparece en la tabla con la etiqueta «Cambio» en lugar del número de comprobante y el cliente escrito.
2. **Dado** motivo Devolución, **cuando** se guarda con cliente y mensajero, **entonces** queda registrado sin productos y la mercadería muestra «A retirar».
3. **Dado** motivo Venta, **cuando** se elige un comprobante, **entonces** nada cambia respecto de hoy y la mercadería se copia de sus renglones.
4. **Dado** un Cambio sin productos, o sin cliente, o sin mensajero, **cuando** se intenta guardar, **entonces** el diálogo muestra el error en el campo (el patrón del alta de motos, sin viajar a la base) y, si igual llegara, la RPC responde `22023`.
5. **Dado** «Todas las tiendas» con más de una empresa accesible, **cuando** se abre el diálogo, **entonces** Cambio y Devolución están deshabilitados con un aviso; al elegir una tienda se habilitan.
6. **Dado** un usuario de solo lectura, **cuando** abre la pestaña, **entonces** ve todo sin «Registrar envío» ni «Editar» (la base responde `42501`).
7. **Dado** que cambia la empresa activa con un diálogo abierto, **entonces** se cierra con aviso y la tabla, la tarjeta y el resumen recargan sin filas de la empresa anterior.

### US2 · F-VTA-49 Descuento de stock (MSF-1124, P1)
1. **Dado** un Cambio con 2 unidades del producto A y stock suficiente, **cuando** se guarda, **entonces** el stock de A baja 2, queda un movimiento de salida con motivo «Envío en moto» y el aviso es «Envío registrado · descontado del stock».
2. **Dado** stock insuficiente, **cuando** se guarda, **entonces** se rechaza con «No hay stock suficiente», sin envío ni movimientos.
3. **Dado** un Cambio con dos productos donde el segundo no alcanza, **entonces** no se descuenta ninguno (todo o nada).
4. **Dado** un envío de Venta o Devolución, **cuando** se registra, **entonces** no se mueve stock.
5. **Dado** un envío ya registrado, **cuando** se edita (mensajero, guía, costo, abono, «Enviado»), **entonces** el stock no cambia y la lista de productos se ve de solo lectura.

### US3 · F-VTA-50 Cierre por producto (MSF-1125, P2, propuesta propia)
En «Mercadería del envío» cada producto que lleva se cierra como **Entregado**, **Volvió** o **No apareció**; lo que trajo el cliente como **En buen estado** o **Fallado**.
1. **Dado** un producto abierto de un Cambio, **cuando** se toca «Volvió», **entonces** se suma al stock y la etiqueta pasa a «Volvió» («Volvió: sumado al stock»).
2. **Dado** un producto abierto de una Venta, **cuando** se toca «Volvió», **entonces** no se mueve stock y se avisa «Volvió: hacé la nota de crédito para sumarlo al stock».
3. **Dado** «Entregado», **entonces** solo se cierra («Entregado al cliente»). **Dado** «No apareció», **entonces** el stock queda descontado y avisa «Queda pendiente a nombre de <mensajero>».
4. **Dado** «+ Trajo un producto del cliente», **cuando** se elige un producto, **entonces** aparece una fila «Trajo del cliente: …» abierta; «En buen estado» lo suma al stock («Sumado al stock», solo con `stock` en edición) y «Fallado» lo aparta («Apartado: no se vende»).
5. **Dado** un producto ya cerrado, **entonces** no se reabre; repetir el mismo cierre no duplica el movimiento (idempotente) y uno distinto responde `55000`.
6. **Dado** la columna Mercadería, **entonces** muestra «N en la calle», «N sin aparecer», «Trajo: revisar», «A retirar» o «Cerrado» según el estado, en ese orden de prioridad.

### US4 · F-VTA-51 Resumen por mensajero (MSF-1126, P3, propuesta propia)
1. **Dado** envíos de varios mensajeros, **entonces** el resumen lista cada mensajero (sin distinguir mayúsculas ni espacios) con **Unidades en la calle** y **No aparecieron**.
2. **Dado** que se cierra un producto, **entonces** el resumen y el texto «N unidades en la calle» de la barra se recalculan.
3. **Dado** el filtro Tienda, **entonces** el resumen solo cuenta esa tienda.

## Requirements

### F-VTA-48 · Envíos por cambio o devolución (US1)
- **FR-001**: `dominio.envios_moto` gana `motivo` (`venta` por defecto; `cambio`; `devolucion`), `cliente_nombre` (≤ 120, sin espacios sobrantes) y `empresa_id`; `comprobante_id` admite nulo. `check`: venta ⇔ hay comprobante, y cliente obligatorio si no es venta y nulo si lo es. Los envíos existentes quedan `venta` con su `empresa_id` tomada del comprobante. RLS de lectura sobre `empresa_id` (empresa accesible y `ventas` en ella). **Verificación**: pgTAP `ventas_motos_mercaderia.test.sql` y los `ventas_motos_*` vigentes en verde.
- **FR-002**: `registrar_envio_moto` acepta `p_motivo`, `p_cliente`, `p_empresa` y `p_items`. Venta: como hoy (comprobante elegible, empresa del comprobante). Cambio y Devolución: cliente y mensajero obligatorios, empresa accesible con `ventas` en edición y rol Operador o Administrador; Cambio exige entre 1 y 20 productos de cantidad 1 a 999; Devolución no admite productos «lleva». Rechaza con mensajes en castellano y sin crear nada ante cualquier otra combinación (`22023`; `42501` sin permiso). **Verificación**: pgTAP (cada motivo válido; cada rechazo).
- **FR-003**: El diálogo «Registrar envío» suma los botones de motivo (Venta, Cambio, Devolución), el campo **Cliente** (en Cambio y Devolución, en lugar de Comprobante) y **Productos que lleva** (buscador por SKU o nombre y Enter —repetir un producto suma una unidad—, «✕» para quitar) solo en Cambio. Valida lo de FR-002 y refleja los errores del servidor. **Verificación**: Vitest `EnvioMotoDialog.test.tsx`.
- **FR-004**: La tabla se reordena **sin quitar datos** como el prototipo: Fecha con casilla y etiqueta de tienda; **Comprobante y cliente** (número en enlace si es Venta; etiqueta del motivo si no, más el cliente); Mensajero con su guía; **Mercadería** (etiqueta que abre el diálogo); Costo; Abona; Enviado; Rendido con «Editar». Conserva carga infinita, filtro Tienda, casillas, «Rendir seleccionados» y la tarjeta «Motos sin rendir». **Verificación**: Vitest `TransportesMotos.test.tsx` y captura `pnpm --filter @platform/web pantallas:capturar` a 320, 768 y 1440 px.
- **FR-005**: **Empresa activa (Principio VIII).** Ver *Matriz pantalla↔criterios*. Cambio y Devolución usan la tienda del filtro; con «Todas las tiendas» y más de una empresa accesible se deshabilitan con el aviso de D14. **Verificación**: Vitest con test «cambio de empresa activa» y `pnpm ui:empresas:check`.
- **FR-006**: Cada alta deja `envio_moto.registrado` con envío, motivo, mensajero y productos, en la misma transacción. **El cliente libre es dato personal y no se copia al evento** (registro inalterable); tests, ayuda y capturas usan nombres inventados. **Verificación**: pgTAP.
- **FR-007**: Las RPC `listar_envios_moto`, `actualizar_envio_moto`, `rendir_envios_moto` y `resumen_motos_sin_rendir` se reemplazan (desde su última definición en `dokploy`) para usar `envios_moto.empresa_id` y `left join` al comprobante: un Cambio o una Devolución se **lista**, se **edita**, se **rinde** (el efectivo cuenta, sin asiento en el libro de cobros) y **cuenta en la tarjeta «Motos sin rendir»**; la nota de crédito sobre una factura no los toca. Una restricción exige que `empresa_id` sea la del comprobante cuando hay uno. **Verificación**: pgTAP (`ventas_motos_rendicion`, `ventas_motos_mercaderia`): rendir, editar y contar un Cambio y una Devolución; Venta sin cambios.
- **FR-008**: Mientras F-VTA-49 no esté entregada, el servidor rechaza el motivo Cambio (`22023`) y la UI lo deshabilita; hasta F-VTA-50 el diálogo de mercadería es de solo lectura (D20). **Verificación**: pgTAP y Vitest del PR de F-VTA-48.

### F-VTA-49 · Descuento de stock (US2)
- **FR-010**: Al registrar un Cambio se descuenta cada renglón con `private.mover_stock_envio_moto` (D6: `aplicar_movimiento_deposito` y un movimiento de origen `envio_moto`, motivo de sistema «Envío en moto», depósito por defecto, nota con el envío; solo productos simples). Se habilita el motivo Cambio en servidor y UI. La salida no exige `stock` (S8, D10), en la misma transacción y **todo o nada**. El id del movimiento queda en la fila de mercadería y la referencia garantiza que no se duplique. Stock insuficiente responde `23514` y no deja envío, movimientos ni eventos. Venta y Devolución no mueven stock. **Verificación**: pgTAP (descuento exacto; atomicidad con dos productos; sin stock; Venta y Devolución sin movimientos).
- **FR-011**: Editar un envío no toca el stock ni la mercadería; el diálogo de edición muestra los productos de solo lectura. **Verificación**: pgTAP y Vitest.
- **FR-012**: El aviso de éxito de un Cambio es «Envío registrado · descontado del stock»; el de los otros motivos, «Envío registrado». **Verificación**: Vitest.

### F-VTA-50 · Cierre por producto (US3)
- **FR-020**: `cerrar_item_envio_moto(item, resultado)` cierra un renglón abierto. «Lleva»: `entregado` (sin stock), `volvio` (entrada si el motivo es Cambio; sin stock si es Venta), `no_aparecio` (sin stock). «Trae»: `buen_estado` (entrada) o `fallado` (sin entrada). La entrada usa el motivo de sistema «Devolución de envío en moto» y guarda su movimiento. Un renglón cerrado no se reabre: el mismo resultado es idempotente (sin movimiento ni evento nuevo) y otro distinto responde `55000`. Mismos permisos que registrar, **y `buen_estado` exige además `stock` en edición** (la entrada de lo que trae el cliente no tiene descuento previo que la limite); sin ese permiso responde `42501` y no cierra nada; en la UI el botón «En buen estado» se deshabilita con su explicación (diferencia declarada). Item o envío ajeno o inexistente responde igual (no encontrado). **Verificación**: pgTAP (cada resultado y cada motivo; idempotencia; `55000`; el doble cierre simultáneo no se puede probar en una sola sesión y lo garantizan el bloqueo `for update` del renglón y la referencia única del movimiento; `42501`; **un Operador sin `stock` no puede sumar stock**; item ajeno).
- **FR-021**: `agregar_item_trae_envio_moto(envio, producto)` suma un renglón «trae» de una unidad. Permitido en cualquier motivo y con el envío rendido, hasta 20 renglones «trae» por envío; solo agrega el renglón, no mueve stock. **Verificación**: pgTAP.
- **FR-022**: El diálogo **Mercadería del envío** muestra el subtítulo «<mensajero> · <cliente> · <motivo>», cada producto «× cantidad» con sus tres botones o su etiqueta de resultado, las filas «Trajo del cliente», «+ Trajo un producto del cliente» y «Listo». Los avisos son los de US3. Sin permiso de edición se ve sin botones. **Verificación**: Vitest `MercaderiaEnvioMotoDialog.test.tsx`.
- **FR-023**: La etiqueta de la columna Mercadería se calcula en el servidor con la prioridad de US3.6 (las unidades abiertas, luego las que no aparecieron, luego lo traído sin revisar, «A retirar» para una Devolución sin nada traído, «Cerrado»). **Verificación**: pgTAP y Vitest.
- **FR-024**: Cada cierre y cada alta de «trae» deja `envio_moto.item_cerrado` / `envio_moto.item_agregado` con actor, producto, cantidad y resultado. **Verificación**: pgTAP.

### F-VTA-51 · Resumen por mensajero (US4)
- **FR-030**: `resumen_mercaderia_motos(empresa)` devuelve por mensajero (agrupado sin mayúsculas ni espacios) las unidades «lleva» abiertas y las `no_aparecio`, filtradas por la tienda; la UI las muestra en la tabla **Mensajero · Unidades en la calle · No aparecieron** debajo de la lista y el total en «N unidades en la calle» de la barra. **Verificación**: pgTAP (agrupado, filtro, recálculo) y Vitest.

### Transversales
- **FR-009**: Copiar los renglones de una Venta: al registrar una Venta, su mercadería «lleva» son los productos del comprobante (sin servicios ni cantidades ≤ 0). **Verificación**: pgTAP.
- **FR-040**: Seguridad como en D15: RLS, sin escritura directa ni `delete`, `anon` sin privilegios, `grant` a `service_role`, exportación total, `security definer` con `search_path = ''`, cantidades acotadas, producto de la organización, errores sin enumerar, el cliente fuera de los eventos y la rendición de Cambio y Devolución con el efectivo en su evento. **Verificación**: pgTAP, `rls_en_toda_tabla`, `verificar-trampas-conocidas`.
- **FR-041**: Documentación en el mismo cambio: `docs/ventas-motos.md`, `docs/producto/ventas-motos.md`, ayuda de la pantalla y capturas del manual (`pnpm docs:capturas 20-ventas`). **Verificación**: `pnpm docs:check`.

## Matriz pantalla↔criterios

`pnpm prototipo:inventario` se corre sobre `VentasTransportes` al implementar: el inventario commiteado quedó anterior al prototipo nuevo (no recoge la columna «Mercadería», el resumen ni los diálogos de motivo y mercadería), así que acá se mapeó a mano desde el `.dc.html` y la tarea T001 regenera el inventario.

| Ítem del prototipo (pestaña Motos) | Dueño | Nota |
|---|---|---|
| Botón «Registrar envío», «Rendir seleccionados» y texto «N unidades en la calle» | FR-003, FR-004, FR-030 | Los dos botones ya existen |
| Tabla: Fecha + casilla + etiqueta de tienda; Comprobante y cliente; Mensajero + Guía; Mercadería; Costo; Abona; Enviado; Rendido + «Editar» | FR-004 | Reordena columnas de MSF-145: no se pierde ningún dato |
| Etiqueta de motivo («Cambio», «Devolución») en lugar del número | US1.1, FR-004 | |
| Etiquetas de Mercadería («N en la calle», «N sin aparecer», «Trajo: revisar», «A retirar», «Cerrado») | FR-023 | |
| Resumen: Mensajero · Unidades en la calle · No aparecieron | FR-030 | |
| Diálogo «Registrar envío»: botones Venta, Cambio, Devolución | FR-003 | |
| Campos Comprobante (Venta) / Cliente (Cambio, Devolución) | FR-002, FR-003 | |
| «Productos que lleva»: buscador, «× cantidad», «✕ Quitar», «Enter agrega» | FR-003 | Repetir un producto suma una unidad, como el prototipo |
| Mensajero, Guía, Costo de envío, Abona al recibir, interruptor Enviado, Cancelar, Guardar | FR-003 | Ya existen |
| Avisos «Envío registrado», «Envío registrado · descontado del stock», «Envío actualizado» | FR-012 | |
| Diálogo «Mercadería del envío»: subtítulo, Entregado / Volvió / No apareció, «Trajo del cliente», En buen estado / Fallado, «+ Trajo un producto del cliente», «Listo» | FR-020, FR-021, FR-022 | |
| Etiquetas de resultado de «Lleva»: «Entregado», «Volvió», «No apareció» (con sus tonos) y de «Trajo»: «Vuelve al stock», «Apartado como fallado» | FR-020, FR-022 | Textos exactos verificados por Vitest |
| Etiquetas «Enviado» y «Por enviar» | FR-004 | Ya existen |
| Avisos de cierre («Entregado al cliente», «Volvió: …», «Queda pendiente a nombre de …», «Sumado al stock», «Apartado: no se vende») | FR-020 | |
| Llave «Rendido», casillas, tarjeta «Motos sin rendir», diálogo de rendición | sin cambios | De MSF-145 |
| Filtro Tienda y texto de ayuda | FR-005 | |
| **Empresa activa** | FR-005, D14 | Una empresa: filtra tabla, tarjeta y resumen; la columna es la etiqueta de tienda. «Todas las tiendas» (el prototipo la ofrece): muestra todas y deshabilita Cambio y Devolución. Al cambiar de empresa: se invalidan y recargan todas las consultas (lista, tarjeta, resumen, selector de comprobantes), se reencuadra la carga infinita, se descarta la selección del lote y se cierran con aviso el alta, la edición y la mercadería. Test que cambia de empresa |
| Fuera de alcance: «Contrarreembolsos», «Terminales de retiro», «Nueva empresa», «Exportar» | — | Otras épicas |
| **Diferencias declaradas**: (a) edición con productos de solo lectura; (b) «+ Trajo un producto» usa el buscador del alta; (c) Cambio/Devolución deshabilitados con «Todas las tiendas» y el texto «Elegí una tienda para registrar un cambio o una devolución»; (d) el aviso «descontado del stock» solo si hubo descuento; (e) «En buen estado» deshabilitado sin `stock` en edición | FR-003, FR-011, FR-022 | El prototipo no las dibuja |

## Criterios de aceptación

CA-48: US1.1–7 (US1.1 se cumple en el PR de F-VTA-49; en el de F-VTA-48 se verifica el Cambio deshabilitado y rechazado) · CA-49: US2.1–5 · CA-50: US3.1–6 · CA-51: US4.1–3. Cada uno se verifica con el pgTAP y el Vitest de su FR; más un E2E por historia (T-E2E) sobre el flujo visible.

## Riesgos y desvíos declarados

- **Variantes y lotes**: fuera de alcance; el buscador no distingue los productos con variantes y la RPC los rechaza con un mensaje claro (D6).
- **Contrato**: reemplazar `registrar_envio_moto` y `listar_envios_moto` es un cambio de contrato (D16): gate humano y revisión de seguridad reforzada.
- **Concurrencia**: dos cierres del mismo renglón se serializan con `for update`; dos cambios sobre el mismo producto, con el bloqueo de `aplicar_movimiento_deposito`.
- **«No apareció» es definitivo** hasta que el cliente diga cómo resolverlo (S2).

## Fuera de alcance

Reposición o cobro automático de lo que no aparece; reabrir un cierre; depósito de fallados; elegir depósito; comprobante o remito del Cambio; nota de crédito automática en la Venta; backfill de mercadería de envíos anteriores; reversión de rendiciones; tablero de Despacho (MSF-135).
