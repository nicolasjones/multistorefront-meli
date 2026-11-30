---
owner: tecnico
sources:
  - specs/20261024-130000-stock-carga-exportacion-y-avisos
  - infra/kestra/flows/avisos-faltantes.yml
  - scripts/verificar-migraciones.mjs
  - supabase/functions/_shared/token.ts
  - supabase/functions/enviar-aviso-faltante/handler.ts
  - design/pantallas/VentasFaltantes.dc.html
  - supabase/migrations/20261213100200_faltantes_avisos.sql
  - supabase/migrations/20261213100300_faltantes_listado.sql
  - supabase/migrations/20261213100400_avisar_faltantes.sql
---

# Stock · Faltantes con aviso de reposición (F-STK-17)

Pestaña **Faltantes** de Stock (`/stock/faltantes`): las líneas «A pedido» de facturas confirmadas que
esperan mercadería, con un aviso por correo al cliente cuando el producto vuelve a tener stock. Spec:
`specs/20261024-130000-stock-carga-exportacion-y-avisos/` (US4, FR-301…FR-311, SC-301…SC-303). Prototipo:
`design/pantallas/VentasFaltantes.dc.html`.

Migraciones de la historia (aditivas, con reversión en el encabezado): `20261213100200_faltantes_avisos.sql`
(tabla y RPC de la cola), `20261213100300_faltantes_listado.sql` (vista) y
`20261213100400_avisar_faltantes.sql` (RPC de aviso). Usan una versión **nueva y mayor** a propósito: con
los números que nombra `tasks.md` (`2026120612…`) la migración quedaba por debajo de la cola ya aplicada
en dokploy y no se aplicaba nunca (guard `scripts/verificar-migraciones.mjs`: «versión REUSADA»). El orden
de dependencia se mantiene: tabla → vista → RPC.

## Qué es un faltante

Una línea de una **factura confirmada** cuyo producto es «A pedido» (`a_pedido = true`) y cuya **reserva
sigue activa** (`dominio.reservas_stock`, referencia `comprobante:<id>:linea:<orden>`). Lo calcula la vista
`public.faltantes_listado` (`security_invoker`, migración `20261213100300`):

- Borradores, presupuestos y líneas con stock **no** aparecen.
- **No hay cierre manual.** Una línea sale sola cuando su reserva deja de estar activa: al **descontarse**
  (entrega, MSF-135: `descontar_reserva`) o al **liberarse** (`liberar_reserva`). Nota MSF-135: esta pantalla
  no entrega ni descuenta; solo lee el estado de la reserva, así que cuando la entrega exista el faltante se
  cierra sin tocar nada acá.
- Solo se ven las **tiendas con `ventas` en lectura o edición** para la persona
  (`private.nivel_ventas_en_empresa`) y con la sección Stock visible. Otra organización nunca ve filas.
- Columnas: Tienda, Cliente, Producto (nombre y SKU), Pedido, Comprobante (enlace), Desde (fecha de
  confirmación), Stock hoy (estado de `stock_estados`: Sin stock / Stock bajo / Disponible) y Aviso
  (Sin avisar / Avisado). Orden por «Desde» descendente, 25 por página. Las líneas **sin fecha de
  confirmación** van al final (`nullsFirst: false`): en Postgres un `desc` las pondría primero y taparían
  las que sí tienen fecha.

## La pantalla

Tabla con casilla por fila y «seleccionar todo», filtro de tienda (`FiltroEmpresa`) y pie «N seleccionados de
M faltantes». El «seleccionar todo» va **en el encabezado de la columna de casillas**, como en el prototipo
(`VentasFaltantes.dc.html`): esa columna no lleva texto visible y la casilla se nombra con `aria-label`
(«Seleccionar todos»). Por debajo de 900 px la tabla se condensa en tarjetas (componente compartido) y la
casilla por fila **se mantiene**: es el control para elegir faltantes y tiene que quedar accesible también a
320 px; ahí el «seleccionar todo» se dibuja una sola vez arriba de las tarjetas, para que no se pierda.
Cada casilla se nombra con el producto, el cliente y el **comprobante** («Seleccionar {producto} de {cliente}
del comprobante {número}»): el mismo producto puede estar pedido por el mismo cliente en más de un
comprobante y, sin el comprobante, las casillas quedan con el mismo nombre accesible.

La columna «Desde» muestra «—» si la factura confirmada viniera sin fecha de confirmación
(`confirmado_en` es nullable en la base): la pantalla no se rompe nunca al dibujar la fila.

**Qué mide «Stock hoy»:** es el `disponible` de `stock_estados` (cantidad − reservado) y la reserva del
propio faltante cuenta (una línea «A pedido» reserva lo pedido sin descontarlo). Por eso un producto cuya
mercadería está reservada para ese mismo pedido sigue en «Sin stock» hasta que la mercadería cargada exceda lo
reservado, y recién entonces la línea se puede avisar. Es la misma medida que muestran Inicio y Depósitos:
cambiarla es decisión de la épica, no de esta pantalla.

## Ciclo de vida del aviso

1. La persona con **`ventas` en edición** en la tienda selecciona faltantes y toca «Avisar a los
   seleccionados (N)» → diálogo «Avisar a los clientes» → «Enviar avisos».
2. `avisar_faltantes(p_lineas uuid[])` (migración `20261213100400`) **omite** y cuenta: ya avisadas, producto
   **sin stock disponible hoy**, cliente **sin correo** y líneas **sin permiso** (solo lectura). Con el resto
   registra una fila por línea en `dominio.faltantes_avisos` (`pendiente`). Es idempotente por línea. Entre 1 y
   200 líneas por llamada (`22023` si no).
3. El aviso emergente dice «Avisos enviados» y, si corresponde, cuántos se omitieron y por qué. El diálogo
   cuenta **clientes** («Se envía un correo a N clientes»), que es lo que sale: la base encola **un correo por
   cliente** (FR-307), aunque las líneas elegidas sean más de una del mismo cliente. Si la base **no encoló
   ningún correo** (todo lo elegido se omitió), el aviso dice «No se enviaron avisos» y explica por qué, con
   color de advertencia: no puede cantar un éxito que no pasó.
4. El flow de Kestra `avisos-faltantes` (cada minuto) llama a la Edge Function `enviar-aviso-faltante`
   (`{"barrer": true}`): toma los avisos pendientes **por cliente**, manda **un correo por cliente** con el
   detalle de todos sus productos y cierra los avisos como `enviado`. La base solo encola y registra; no hace
   HTTP (`docs/adoptar-ciclo-ejecuciones.md` §3.1).
5. **Reintentos:** la toma reserva el aviso 2 minutos (dos barridos no mandan el mismo correo; es también la
   espera del reintento). Un envío fallido queda `pendiente` con el error sanitizado (máx. 300 caracteres, una
   línea, **sin direcciones de correo**). Al llegar a **5 intentos** el aviso pasa a `agotado`: la línea
   **vuelve a «Sin avisar»**, el error queda en `ultimo_error` y se puede avisar de nuevo. Un fallo de envío
   nunca toca la venta ni el stock.
6. **Un correo por cliente:** mientras hay un envío en vuelo de un cliente (su tanda reservada hace menos de
   2 minutos) no se abre otra tanda para ese cliente. Así el cliente recibe un solo correo con todos sus
   faltantes y el cierre —que es por cliente— no pisa otra tanda. La línea que entra en cola durante el envío
   espera a que venza la reserva y sale en el barrido siguiente.
7. **Solo se avisa de faltantes abiertos:** si la reserva se liberó o descontó antes de salir el correo (el
   faltante se cierra solo), la línea en cola **vuelve a «Sin avisar»** con el motivo y **no se manda ningún
   correo** de un faltante que ya no existe. Lo decide `private.faltante_abierta`, el mismo criterio que la
   vista del listado.
8. Garantía **al menos una vez**: si el correo sale pero la base no logra cerrar el aviso, el próximo barrido
   lo reenvía (se prefiere un duplicado a perder el aviso).

El destinatario sale siempre de la base (correo del cliente), nunca del pedido HTTP: la función no es un relay.

## Seguridad

- `dominio.faltantes_avisos` (esquema `dominio`: dato del producto) con **RLS** por organización y tienda
  (`ventas` en lectura/edición). Sin insert/update/delete para `authenticated`; `anon` sin privilegios.
- **FK compuestas:** el aviso no puede apuntar a una empresa ni a un cliente de otra organización
  (`(empresa_id, organizacion_id)` y `(cliente_id, organizacion_id)`).
- `faltantes_avisos_pendientes`, `tomar_aviso_faltante` y `cerrar_aviso_faltante` son **solo `service_role`**
  (la clave de servicio vive únicamente en la Edge Function, nunca en el navegador).
- `avisar_faltantes`: `revoke … from public, anon` y `grant execute … to authenticated`; la organización sale
  de la sesión, nunca del pedido.
- Del error de envío **no se guarda ni se imprime el texto**: a `ultimo_error` va solo un código de clasificación
  (`codigoDeError`) y al log de la función, el nombre y un código corto del error (`_shared/log-seguro.ts`). El SMTP
  puede devolver direcciones de correo en su mensaje, y `ultimo_error` lo lee el panel, así que el correo del cliente
  no es un dato que deba quedar ahí.
- La migración `20261213100200` da `execute` a `authenticated` sobre `private.nivel_ventas_en_empresa` (la
  usan la política y la vista; es `security definer` y solo informa el nivel de quien la llama).
- `private.faltante_abierta` (la usan solo las RPC de la cola, que son de `service_role`) decide si el
  faltante de una línea sigue abierto.

## Empresa activa (Principio VIII)

La lista sigue a la empresa activa de la barra superior y al filtro «Tienda» (`FiltroEmpresa`). Al cambiar:

- se **reencuadra en el mismo render**: la paginación vuelve a la página 1, la consulta de la nueva
  empresa sale una sola vez (no se pide una página que ya no corresponde) y el diálogo abierto se cierra
  con aviso («Cambiaste de empresa: se cerró el aviso a los clientes»). Así no se dibuja ni un cuadro con
  los datos de la empresa anterior;
- la **selección se descarta** y no vuelve a armarse sola al regresar a la empresa anterior (si
  reapareciera, el botón «Avisar» se activaría con filas que la persona ya no eligió);
- una **respuesta tardía** de la empresa anterior no pisa la lista nueva (la petición vigente es la
  última).

Nunca se muestran filas ni totales de la empresa anterior. La recarga que sigue a un aviso usa los filtros
**vigentes** (página y empresa de ahora): si la persona cambió de página o de empresa mientras el aviso
viajaba, lo que se recarga es lo que está a la vista, nunca la página anterior.

## Variables y operación

| Dónde | Variable |
|---|---|
| `infra/kestra/.env` (ejemplo en `infra/kestra/.env.example`) | `AVISOS_FALTANTES_URL`, `AVISOS_FALTANTES_APIKEY` (clave pública anon), `SECRET_AVISOS_FALTANTES_TOKEN` (**base64**) |
| Secretos de la función (`supabase/functions/.env.example`) | `AVISOS_FALTANTES_TOKEN` (decodificado, igual al de Kestra), `SMTP_*` |

Generar el token de Kestra: `printf '%s' '<token>' | base64 -w0`. Sin `AVISOS_FALTANTES_TOKEN` la función
responde 503 y rechaza todo. El token tiene que tener **al menos 32 caracteres** y no ser `change-me…`: uno más corto o de ese
estilo se descarta y la función responde 503 «no configurada» (salvo en local, con `AVISOS_PERMITIR_TOKEN_DEBIL=true` y `ENTORNO_LOCAL=1`). El header
`x-aviso-token` se compara en **tiempo constante sobre los SHA-256** de ambos valores (`tokenValido`,
`supabase/functions/_shared/token.ts`), sin cortar por longitud; si no coincide, 403.

El flow `infra/kestra/flows/avisos-faltantes.yml` corre **una sola ejecución a la vez** (`concurrency: limit 1, behavior CANCEL`: la nueva
se descarta si la anterior sigue) y, si falla, avisa al soporte con el subflow `aviso-fallo-flujo` (con el nombre de la tarea que falló,
sin el mensaje del error).

En el stack local y de dev el runtime solo recibe los secretos que `supabase/config.toml` declara en
`[edge_runtime.secrets]`: `SMTP_*`, `PANEL_URL` y los tokens `AVISOS_*` / `ALERTAS_INICIO_TOKEN` están declarados
ahí y sus valores salen de `supabase/.env`. Si falta el valor, la variable queda vacía y la función falla cerrada.
Tras agregar o cambiar valores hay que recrear el stack para que el runtime los tome.

## Reversión

Migraciones aditivas. Para deshacer (en una migración posterior, exportando antes `dominio.faltantes_avisos`):

```sql
drop function public.avisar_faltantes(uuid[]);
drop view public.faltantes_listado;
drop function public.faltantes_avisos_pendientes(integer, integer);
drop function public.tomar_aviso_faltante(uuid, integer);
drop function public.cerrar_aviso_faltante(uuid, boolean, text, integer);
drop function private.faltante_abierta(uuid);
drop table dominio.faltantes_avisos;
revoke execute on function private.nivel_ventas_en_empresa(uuid) from authenticated;
```

Además: desactivar el flow `avisos-faltantes` en Kestra y quitar la pestaña/ruta `/stock/faltantes`.

## Pruebas

pgTAP `faltantes_listado.test.sql` (la vista: solo facturas confirmadas «A pedido» con reserva activa, se
cierra al descontar o liberar, borrador/presupuesto no aparecen, tienda sin `ventas` no ve filas, otra
organización aislada y `anon` sin acceso) y `faltantes_avisos.test.sql` (`avisar_faltantes` marca y encola
un correo por cliente, no repite, omite sin stock/sin correo/sin permiso; toma, cierre y agotado; un faltante
que se cerró antes del correo no se avisa; con un envío en vuelo no se abre una segunda tanda del mismo
cliente; un fallo de envío no toca la venta ni el stock; las RPC de la función de envío no las ejecuta
`authenticated` ni `anon`); `node --test
supabase/functions/enviar-aviso-faltante/handler.test.ts` (el error que se registra no lleva el correo del
cliente); `node --test
infra/kestra/validar-avisos-faltantes.test.mjs`; Vitest `lib/faltantes.test.ts` (la capa de datos: consulta
con tienda y paginación, llamada a `avisar_faltantes`, respuesta con la forma del contrato y texto del aviso
emergente, con el singular de «1 ya avisado»), `pages/stock/faltantes.test.tsx`
(columnas, selección, contadores, diálogo, resultado con omitidos, rol sin `edicion`, orden por «Desde»
descendente, paginación, estados de carga/vacío/error, nombre accesible propio de cada casilla, el «seleccionar
todo» en el encabezado de la columna de casillas como en el prototipo (también en la vista angosta), una fila
sin fecha de confirmación, el doble clic en «Enviar avisos» y recarga con los filtros vigentes después de
avisar) y `faltantes.empresa.test.tsx` (empresa activa:
reencuadre de la paginación, descarte de la selección, cierre del diálogo y respuesta tardía de la empresa
anterior).

Nota MSF-161: la pantalla `/ventas/faltantes` (faltantes de despacho, `dominio.faltantes_venta`) también avisa a los clientes y marca «Para avisar», reutilizando la misma cola y el mismo correo. Ver [ventas-faltantes-avisos.md](ventas-faltantes-avisos.md).

## Dos pantallas «Faltantes» con nombres distintos (lote 34, MSF-664)

Se **mantienen las dos pantallas** porque leen datos distintos: **«Faltantes de stock (A pedido)»** (`/stock/faltantes`, esta página: líneas «A pedido» de facturas confirmadas con reserva activa) y **«Faltantes de despacho»** (`/ventas/faltantes`: lo que quedó sin armar en el despacho, con los avisos de MSF-161). Para que no se confundan, el menú, las pestañas de Stock y los títulos usan esos nombres, y cada pantalla trae un enlace a la otra. Los nombres también están en el prototipo (`AdminSider`, pestañas de Stock y Ventas, `VentasFaltantes`).
