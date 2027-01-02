---
owner: tecnico
sources:
  - specs/20261024-130000-ventas-motos
  - supabase/migrations/20270222200100_envios_moto.sql
  - supabase/migrations/20270715010000_envios_moto_stock.sql
  - supabase/migrations/20270717010000_envios_moto_cierre.sql
  - supabase/migrations/20270718010000_resumen_mercaderia_motos.sql
  - supabase/migrations/20270222200200_envios_moto_rpc.sql
  - supabase/migrations/20270222300100_rendir_envios_moto.sql
  - supabase/migrations/20270222300200_exportacion_total_envios_moto.sql
  - supabase/migrations/20270223100000_envios_moto_lectura_por_empresa.sql
  - supabase/migrations/20270228110000_envios_moto_factura_anulada_y_borrador.sql
  - supabase/migrations/20270228110100_rendir_envios_moto_registra_cobro.sql
  - specs/MSF-1122-mercaderia-en-moto
  - supabase/migrations/20270714100000_envios_moto_motivo.sql
  - supabase/migrations/20270714100100_envios_moto_items.sql
  - supabase/migrations/20270714100200_envios_moto_rpc_motivo.sql
---

# Ventas · Motos: registro y rendición de envíos (F-VTA-24 y F-VTA-25)

> **Guía de referencia de ingeniería.** Existe una versión reorganizada: [versión técnica](tecnico/ventas-motos.md) · [guía de uso](producto/ventas-motos.md). Esta página conserva el detalle de contratos, RPC, migraciones y decisiones que las otras versiones pueden no repetir; ante una diferencia, verificá contra el código y la spec.

Épica MSF-145 (spec `specs/20261024-130000-ventas-motos/`). Los envíos con mensajería propia (motos) se registran con mensajero, guía, costo de envío y abono, y se rinden por fila o en lote.

## Modelo (esquema `dominio`, Principio VII)

- `dominio.envios_moto`: un envío por comprobante de venta (único por organización), con FK compuesta a `dominio.comprobantes_venta`. Columnas: `mensajero` (texto libre, obligatorio, normalizado: sin espacios sobrantes y comparado sin distinguir mayúsculas), `guia` (opcional), `costo_envio` y `abono` (`>= 0`), `enviado`, `rendido` y `rendido_en`.
- Solo se registran **facturas emitidas** (no presupuestos, ni borradores ni anuladas) cuya forma de envío es de tipo `moto` y de la misma empresa. El comprobante y su forma de envío no cambian.
- Sin migración de histórico: la tabla nace vacía.
- Migraciones: `20270222200100_envios_moto` (tabla y RLS), `20270222200200_envios_moto_rpc` (registro, edición, elegibles y listado), `20270222300100_rendir_envios_moto` (rendición y resumen), `20270222300200_exportacion_total_envios_moto` (la tabla entra en la exportación total de la organización) y `20270223100000_envios_moto_lectura_por_empresa` (RLS por tienda y `puedo_registrar_envios_moto`), y las decisiones del 2026-11-12: `20270228110000_envios_moto_factura_anulada_y_borrador` (anulada bloquea, borrador no elegible), `20270228110100_rendir_envios_moto_registra_cobro` (columna `cobro_id` y rendir cobra) y `20270228110200_notas_credito_ajustan_abono_envios_moto` (la nota de crédito baja el abono pendiente).
- Una factura que se **anula después** de registrar su envío (decisión del 2026-11-12): el envío no se borra ni se modifica pero queda **bloqueado**: editarlo falla con un error de negocio (ver [errores de negocio](./errores-negocio-postgrest.md); «La factura X fue anulada: el envío en moto ya no se puede editar»), rendirlo también (aborta todo el lote) y la pantalla lo muestra con la etiqueta «Factura anulada» y el motivo. No cuenta en la tarjeta «Motos sin rendir». Un envío ya rendido no cambia.
- **Borrador no elegible** (decisión del 2026-11-12): el selector no ofrece borradores y registrar sobre uno falla con `22023` («confirmala antes de registrar»). Los envíos que ya estaban cargados sobre un borrador siguen ahí; rendirlos con abono mayor que 0 exige confirmar la factura (error de negocio).

## Motivo y mercadería (MSF-1122, F-VTA-48)

Spec `specs/MSF-1122-mercaderia-en-moto/`. Un envío en moto tiene un **motivo**: `venta` (como siempre), `cambio` o `devolucion`.

- `dominio.envios_moto` suma `motivo` (por defecto `venta`), `cliente_nombre` (texto libre hasta 120, **dato personal: no viaja a `registro_actividad`**) y `empresa_id` (la tienda del envío; se completa desde el comprobante en los envíos existentes y un disparador la completa y la valida en cada alta). `comprobante_id` admite nulo: una Venta lleva comprobante y no cliente; un Cambio o una Devolución, cliente y ningún comprobante (`check`). La política de lectura usa `envios_moto.empresa_id`.
- `dominio.envios_moto_items` (tabla nueva): la mercadería, una fila por producto y sentido (`lleva` o `trae`), con cantidad de 1 a 999 y `resultado` (nulo = abierto). Solo lectura por RLS (empresa del envío y `ventas`); escriben las RPC. Al registrar una **Venta** se copian los renglones de la factura (solo los de producto: una línea de Service no es mercadería y se omite) como mercadería «lleva» (una fila por producto, cantidades sumadas, tope 999).
- `registrar_envio_moto` gana `p_motivo`, `p_cliente`, `p_empresa` y `p_items` **al final** de la firma (las llamadas posicionales de seis argumentos siguen válidas; la firma vieja se eliminó). **Devolución**: cliente y mensajero obligatorios, tienda accesible con rol Operador o Administrador, sin productos. **Cambio** (F-VTA-49, MSF-1124): cliente, mensajero, tienda y de 1 a 20 productos en `p_items = [{"producto_id", "cantidad"}]` (cantidad entera de 1 a 999; productos activos de la organización y sin variantes, `22023`). Cada producto **sale del stock en la misma transacción**, todo o nada, con `private.mover_stock_envio_moto`: un movimiento de salida con el motivo de sistema «Envío en moto» en el depósito por defecto, cuyo id queda en el renglón (`movimiento_salida_id`). Sin stock suficiente responde `23514` y no deja envío, renglones, movimientos ni eventos. No exige permiso de Stock: alcanza con poder registrar envíos en la tienda. Editar un envío no toca el stock ni la mercadería.
- `listar_envios_moto` suma `motivo`, el cliente (el de la factura o el escrito), `empresa_id` propia, comprobante nulo en Cambio y Devolución y la etiqueta de mercadería por prioridad (unidades «N en la calle», «N sin aparecer», «Trajo: revisar», «A retirar» para una Devolución sin nada traído y «Cerrado»). `listar_items_envio_moto(envio)` devuelve la mercadería (vacío si el envío es ajeno).
- `actualizar_envio_moto`, `rendir_envios_moto` y `resumen_motos_sin_rendir` se reemplazan para usar `empresa_id` y un `left join` al comprobante: un Cambio o una Devolución se **edita**, se **rinde** (el efectivo cuenta, **sin asiento en el libro de cobros**: caen en `sin_cobro`) y cuenta en la tarjeta «Motos sin rendir». La nota de crédito no los toca (solo busca envíos por comprobante).
- Pantalla (pestaña Motos): la tabla pasa a *Fecha (casilla y tienda) · Comprobante y cliente · Mensajero (y guía) · Mercadería · Costo · Abona · Enviado · Rendido (y «Editar»)*; la etiqueta de mercadería abre «Mercadería del envío», con los botones de cierre por producto para quien puede registrar envíos (Operador o Administrador con `ventas` en edición en la tienda) y sin botones para el resto. En «Registrar envío», Cambio y Devolución usan la tienda del filtro; con «Todas las tiendas» y más de una accesible se deshabilitan («Elegí una tienda para registrar un cambio o una devolución»). Al cambiar la empresa activa se cierran con aviso el alta, la edición y la mercadería.
- Reversión de las migraciones `20270714100000`–`20270714100200`: ver el encabezado de cada una (solo si no hay envíos con motivo distinto de `venta`).

## Permisos

- Lectura: sección `ventas` en `lectura` o `edicion` **en la tienda del envío** (RLS por organización y por tienda, con `private.nivel_ventas_en_empresa`; la migración `20270223100000` corrigió una política que usaba el nivel global y dejaba leer por la API los envíos de una tienda sin `ventas`).
- Registrar, editar y marcar «Enviado»: `ventas` en `edicion` **y** rol Operador o Administrador en la empresa.
- Cerrar la mercadería (`cerrar_item_envio_moto`, `agregar_item_trae_envio_moto`): los mismos permisos que registrar; además «En buen estado» (suma al stock lo que trajo el cliente) exige `stock` en `edicion`. El permiso se comprueba antes de tomar cualquier bloqueo.
- Rendir: solo Administrador. La tabla no tiene políticas de escritura ni `delete`: todo se escribe por RPC `security definer`; `anon` no tiene privilegios.
- `rendido` y `rendido_en` solo los escribe `rendir_envios_moto`.

## RPC (`public`, `security definer`, `search_path = ''`)

| RPC | Qué hace |
|---|---|
| `registrar_envio_moto` | Alta del envío (Venta con comprobante, Devolución con cliente escrito, o Cambio con cliente y productos que descuentan stock). |
| `resumen_mercaderia_motos` | Resumen por mensajero (agrupado sin mayúsculas ni espacios) de las unidades «lleva» en la calle y las que no aparecieron; respeta la tienda y los permisos de Ventas. |
| `listar_items_envio_moto` | Mercadería de un envío (lo que lleva y lo que trae), acotada por tienda. |
| `cerrar_item_envio_moto` | Cierra un producto: `entregado`, `volvio` (suma stock solo en un Cambio), `no_aparecio`, y para lo traído `buen_estado` (suma stock; exige `stock` en edición) o `fallado`. Definitivo: el mismo resultado es idempotente y otro responde `55000`; el renglón se bloquea `for update` y el movimiento es único por referencia. Eventos `envio_moto.item_cerrado` (sin el cliente). |
| `agregar_item_trae_envio_moto` | Suma un producto traído por el cliente (una unidad, hasta 20 por envío, cualquier motivo y también con el envío rendido); no mueve stock. Evento `envio_moto.item_agregado`. |
| `actualizar_envio_moto` | Edición con bloqueo optimista; un envío rendido o de una factura anulada es de solo lectura (error de negocio: ver [errores de negocio](./errores-negocio-postgrest.md)). |
| `comprobantes_para_envio_moto` | Facturas emitidas elegibles sin envío (búsqueda por número o cliente, máx. 50). |
| `listar_envios_moto` | Listado más reciente primero, con `puede_editar`, `puede_rendir` y `bloqueado_motivo` por fila (factura anulada, o borrador con abono). |
| `rendir_envios_moto` | Lote todo o nada, idempotente, solo enviados y no rendidos, **un solo mensajero**, tope de 500 ids. **Registra el cobro en el libro** (ver Rendición) y rechaza las facturas anuladas. Devuelve cantidad, mensajero, total del abono, total del costo, neto, `total_cobrado` y `sin_cobro`. |
| `resumen_motos_sin_rendir` | Monto (suma del abono) y cantidad de entregas sin rendir. |
| `puedo_registrar_envios_moto` | Solo lectura: `true` si la persona puede registrar en la tienda (o en alguna accesible si es nulo): la misma regla que `registrar_envio_moto`. La pantalla la usa para mostrar «Registrar envío» (Mostrador tiene `ventas` en edición y no puede registrar). |

Eventos de actividad: `envio_moto.registrado`, `envio_moto.actualizado`, `envio_moto.item_cerrado` y `envio_moto.item_agregado` (producto, cantidad, mensajero y resultado; nunca el cliente), `envio_moto.rendido` (con lo cobrado en el libro) y `envio_moto.abono_ajustado` (una nota de crédito bajó el abono; actor nulo).

## Rendición

El **total de la rendición es la suma del abono**; el costo se muestra aparte y el neto (`abono − costo`) es informativo. **La reversión de una rendición está fuera de alcance** (ver el contra-asiento más abajo).

**Rendir cobra (decisión del 2026-11-12).** Por cada envío que se rinde, en la misma transacción, se registra un cobro en el libro de cobros de su factura (`dominio.cobros_comprobante`) por **`least(abono, saldo neto)`**, llamando al mecanismo único de cobros (`private.registrar_cobro_interno`, ver `docs/cobros-por-comprobante.md`): él valida el tope, pasa la factura a Cobrado (o Deuda) y deja el evento `comprobante.cobro_registrado`.

- Tope: el saldo neto (`private.saldo_comprobante`: total − cobros − notas de crédito). Si el abono lo supera (o ya había un cobro previo) se cobra lo que falta; con abono 0 o saldo 0 el envío se rinde sin cobro. `total_cobrado` (lo registrado) puede ser menor que `total_abono` (el efectivo rendido).
- Origen `contrarreembolso` (es el cobro que hace y rinde la mensajería; el `check` del libro no cambia), sin cuenta de cobro. Forma de pago: la de la factura; si no tiene, la forma activa «Contrarreembolso» de la tienda; sin ninguna de las dos, la rendición falla (`22023`) y no rinde ninguno.
- El envío guarda el `cobro_id` (trazabilidad). La rendición es todo o nada: si un cobro falla no se rinde ninguno.
- Una factura que **ya está en estado Cobrado** (p. ej. pagada en mostrador, antes del libro de cobros) no recibe cobro: el envío se rinde, cuenta en `sin_cobro` y el estado queda intacto (con una forma que genera deuda, el cobro la haría retroceder a Deuda).
- Un envío sobre una **factura en borrador con abono** aparece con `puede_rendir = false` y el motivo «Confirmá la factura antes de rendir» (sigue editable; con abono 0 sigue rendible); rendirlo igual falla con un error de negocio.
- Si la forma de pago del cobro genera deuda (la de la factura o la «Contrarreembolso» de la tienda) y queda saldo, la factura puede pasar a **Deuda**, igual que con un contrarreembolso.
- Un superadmin con organización activa pero sin membresía no puede rendir con abono: se le avisa antes de empezar con un `42501` claro («tenés que ser miembro de la organización…»). Las facturas en borrador con abono se listan todas en el mensaje del error de negocio.
- **Revertir una rendición exige un contra-asiento**: el libro de cobros no se borra ni se edita, así que deshacer una rendición tendría que registrar un asiento de signo contrario (hoy no existe ese camino) y el estado de la factura no retrocede solo; `cobro_id` es la única traza de qué envío originó cada cobro.
- **Nota de crédito posterior**: el disparador de notas (`20270228110200`, mismo patrón que los contrarreembolsos de `20270227150000`) baja el `abono` de los envíos **sin rendir** hasta el saldo neto (puede quedar en 0), con `skip locked` y el evento `envio_moto.abono_ajustado`. No toca los envíos ya rendidos. Si se anula la nota el abono no vuelve a subir.
- La pantalla avisa «cobro registrado» con el monto y el diálogo de lote lo explica.

## Pantalla

`/ventas/transportes`, pestaña **Motos** (`?pestana=motos`): tarjeta «Motos sin rendir», tabla con filtro Tienda, resumen por mensajero debajo de la tabla y «N unidades en la calle» en la barra, «Registrar envío», «Editar», llave Rendido por fila y «Rendir seleccionados» con confirmación. Contrarreembolsos se conserva como pestaña por defecto (decisión confirmada por Nicolás el 2026-11-12).

## Límites conocidos

- **Paginación por desplazamiento:** el listado (`listar_envios_moto`) pide tandas de 25 con `offset`, ordenadas por fecha del comprobante y luego `created_at`. Si otra persona registra un envío entre dos tandas, puede repetirse o saltearse una fila. Con el volumen de una tienda (decenas de envíos por semana) es raro; si crece, se pasa a paginación por cursor.
- **Costo por fila:** `listar_envios_moto` y `resumen_motos_sin_rendir` resuelven el permiso de cada fila y cuentan el total del conjunto. No pesa con los volúmenes actuales; si hiciera falta, se resuelve la lista de tiendas permitidas una sola vez.
- **Anulación de una nota de crédito:** el abono ajustado no se restituye.

## Errores

`42501` sin permiso, **también** cuando el envío, la factura o la tienda no existe o no es de tu organización (registrar, editar y rendir comprueban el permiso antes de cualquier bloqueo y devuelven el mismo error exista o no, para no revelar la existencia entre tiendas ni organizaciones); `22023` dato inválido (mensajeros mezclados en una rendición, guía de más de 100 caracteres, importes fuera de rango, borrador en el registro, sin forma de pago para el cobro); `23505` el comprobante ya tiene envío; el conflicto de edición (otra persona lo modificó) y los errores de estado (el envío ya está rendido, su factura fue anulada o, al rendir con abono, está en borrador) usan códigos de error de negocio; el código de cada función está en [errores de negocio](errores-negocio-postgrest.md).

## Pruebas

pgTAP: `ventas_motos_mercaderia.test.sql` (motivo, cliente, mercadería, permisos), `ventas_motos_stock.test.sql` (descuento del Cambio), `ventas_motos_cierre.test.sql` (cierre por producto, etiqueta, permisos), `ventas_motos_resumen.test.sql` (resumen por mensajero), Vitest `MercaderiaEnvioMotoDialog.test.tsx`, E2E `ventas-motos-mercaderia.e2e.ts`, `ventas_motos_registro.test.sql`, `ventas_motos_rendicion.test.sql`, `ventas_motos_rls_por_empresa.test.sql` (lectura directa por tienda y `puedo_registrar_envios_moto`) y `ventas_motos_decisiones.test.sql` (anulada bloquea, borrador no elegible, rendir cobra con tope neto, la nota ajusta el abono pendiente y no el rendido, aislamiento y permisos). Vitest: `TransportesMotos.test.tsx`, `EnvioMotoDialog.test.tsx`, `RendicionMotosDialog.test.tsx` (con axe a 320/768/1440 px).

## Cómo probarlo

**Prerrequisitos**: una organización con al menos dos tiendas; una forma de envío de tipo `moto` en cada tienda (Ventas › Configuración › Formas de envío); una factura emitida (confirmada; no borrador ni anulada) con esa forma de envío y una forma de pago «Contrarreembolso» activa en la tienda (o la factura con forma de pago); una persona Operador o Administrador con `ventas` en edición y otra Administrador para rendir; una persona con `ventas` solo en lectura o Consulta.

**Pasos**:

1. Entrá a `/ventas/transportes?pestana=motos` como Operador. Tocá **Registrar envío**, elegí la factura, escribí el mensajero, costo de envío y «Abona al recibir», marcá **Enviado** y guardá.
2. Verificá la fila (Mensajero, costo, abono, chip «Enviado») y que la tarjeta «Motos sin rendir» suma el abono y «N entregas». Probá **Editar** y registrar de nuevo la misma factura (debe rechazarse).
3. Con el Administrador, activá la llave **Rendido** de la fila, o tildá varias del mismo mensajero y usá **Rendir seleccionados**; revisá el diálogo de totales (efectivo cobrado, costo, neto) y confirmá. Abrí la factura: tiene un cobro por el abono (hasta su saldo) y, si ya no debe nada, quedó Cobrada.
4. Con la persona de solo lectura, comprobá que no ve «Registrar envío», «Editar» ni la llave activa; con el Operador, que la llave Rendido está deshabilitada.
5. Cambiá la empresa activa en la barra superior: la tabla y la tarjeta se recargan y cualquier diálogo abierto se cierra con aviso.

**Resultado esperado**: el envío queda registrado y editable hasta rendirse; al rendir, la fila queda «Rendido» y de solo lectura, la tarjeta se recalcula, no se puede mezclar mensajeros en un lote y no hay forma de revertir la rendición (fuera de alcance). La tabla solo muestra las tiendas donde la persona tiene `ventas`.

**Cómo automatizarlo**: la base con `pnpm test:db` (pgTAP `ventas_motos_registro`, `ventas_motos_rendicion`, `ventas_motos_rls_por_empresa`); la pantalla con `pnpm --filter @platform/web test -- TransportesMotos EnvioMotoDialog RendicionMotosDialog` (Vitest con axe); y la vista a 320/768/1440 px con `pnpm --filter @platform/web pantallas:capturar`.

## Hallazgos de la revisión final

La revisión final del PR #825 encontró que la lectura directa de `dominio.envios_moto` por la API usaba el nivel global de `ventas` y dejaba ver los envíos de una tienda sin permiso. Se cerró con el commit e1d50985 y la migración `20270223100000_envios_moto_lectura_por_empresa.sql` (política por tienda con `private.nivel_ventas_en_empresa`, y `puedo_registrar_envios_moto` para la pantalla), con el pgTAP `ventas_motos_rls_por_empresa.test.sql`.

## Puntos a decidir

Las decisiones 4, 5 y 6 de `notas.md` (anulada, borrador y vínculo con cobros) se tomaron el 2026-11-12 y están implementadas arriba. Sigue abierta la reversión de la rendición (fuera de alcance): ahora debería deshacer también el cobro del libro con un contra-asiento. Ver `specs/20261024-130000-ventas-motos/notas.md`.

## Revisión de seguridad integral

Tabla con RLS por organización y por tienda (`ventas` en lectura o edición en la tienda del envío), sin escritura directa ni `delete`; `anon` sin privilegios; RPC `security definer` con `search_path` vacío, `revoke` a `public`/`anon`; actor y organización salen de la sesión; ver la revisión técnica + seguridad del PR.
