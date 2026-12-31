---
owner: tecnico
sources:
  - specs/MSF-1070-cotizacion-por-proveedor
  - apps/web/src/pages/cotizacion
  - apps/web/src/lib/cotizacionProveedor.ts
revisada: 2026-12-31
---

# Cotización por proveedor (F-PRE-16, F-PRE-17 y F-PRE-18a)

Historias F-PRE-16 (MSF-1071) y F-PRE-17 (MSF-1072) de la épica MSF-1070 (`specs/MSF-1070-cotizacion-por-proveedor/`).
F-PRE-16: tipos de dólar y moneda y dólar de cada proveedor. F-PRE-17: carga de los valores de los tipos con vista previa,
vista previa del dólar de un proveedor e historial por tipo. F-PRE-18a: **la base ya calcula con el dólar efectivo** (tienda, listados de
costo y margen, presupuestos, comprobantes y analítica). F-PRE-18b (T026–T030): las superficies del panel muestran lo que calcula
la base con el dólar efectivo (ver «Superficies del panel»), y se retiró el rótulo «Todavía no se aplica a los precios».

## Qué se ve

- En `/cotizacion` un selector **General | Por proveedor** (`CotizacionPage`). «General» es la pantalla de siempre, sin
  cambios. «Por proveedor» (`pages/cotizacion/PorProveedor.tsx`) se carga recién al elegirla.
- **Tipos de dólar** (`TarjetaTiposDolar`): «General» siempre primero (su valor se carga en la otra vista), después los
  tipos de la organización con «N proveedor(es) lo usan». `+ Nuevo tipo de dólar` abre `Nombre` y `Cotización` con
  `Crear` y `Cancelar`; cada tipo tiene `Desactivar`/`Reactivar` y `Eliminar`. El valor de cada tipo activo se edita en su campo (F-PRE-17): el
  texto «N cambio(s) sin guardar», `Descartar` y `Guardar cotizaciones`; «General» y un tipo desactivado no se editan.
- **Proveedores** (`TablaProveedoresDolar`): `Proveedor`, `Moneda de costo`, `Usa`, `Cotización`, `Productos` y `Cambiar`.
  Sin CUIT ni contacto. El servidor entrega todos los proveedores de una vez, sin paginación ni tandas.
- **Diálogo «Moneda y dólar de …»** (`DialogoDolarProveedor`): `Dólares`/`Pesos`, los dólares activos con su valor
  (más «General» y «Propio» con `Valor propio (pesos por dólar)`), los avisos de la maqueta. Debajo, la **vista previa** «así cambian costos y precios de venta» (F-PRE-17): hasta 8 productos en
  USD del proveedor con `Producto`, `Costo USD`, `Costo hoy`, `Costo nuevo`, `Venta hoy` y `Venta nueva` (sin escribir
  nada); se recalcula al cambiar la moneda, el dólar o el valor propio, y sin la sección Rentabilidad el servidor manda
  los costos nulos y la tabla solo muestra la venta.
- **Guardar cotizaciones** (`DialogoGuardarCotizaciones`, F-PRE-17): primero la vista previa del impacto por tipo (valor
  actual, nuevo, variación, proveedores y productos en USD alcanzados); recién al confirmar se guarda todo en una
  transacción. Si algún tipo varía más que `confirmacion_pct` del General (15 % de fábrica) aparece la alerta de
  «Variación inusual» y el botón pasa a «Confirmar variación y guardar» (el servidor lo exige con `p_confirmar`). Si otra
  persona cambió el tipo entre medio, el servidor rechaza con el aviso de conflicto y la pantalla relee los valores.
- **Historial de cargas** (`HistorialCargasTipos`, F-PRE-17; no tiene exportación, el historial de cotizaciones nunca la tuvo): `Fecha`, `Tipo de dólar`, `Valor`, `Variación`, `Cargó`,
  `Precios` y `Mercado Libre` («—»). Filtro `Todos`, `General` (con «Todas mis empresas» y alcance por empresa se deshabilita: «Elegí una empresa»), un tipo o `Propio` y campo `Buscar` por nombre del tipo o del
  proveedor. Carga por tandas de 20 con «Cargar más» (`IntersectionObserver`), sin paginación numerada; el contador es
  el de las filas mostradas porque el servidor pagina por cursor y no cuenta el total. La `Variación` la mide el servidor
  contra la carga anterior de la misma serie (General, cada tipo, cada valor propio).
- Con solo lectura (`cotizacion_dolar` = `lectura`) no hay botones de escritura.

## Reglas que espeja la pantalla

La base manda; la pantalla solo adelanta el mensaje (`lib/cotizacionProveedor.ts`):

- Nombre: no vacío, distinto de los existentes (sin distinguir mayúsculas) y distinto de «General» y «Propio».
- Valor: mayor que cero, de 1 a 1.000.000 (formato argentino, `1.495,5`).
- Un tipo con proveedores no se desactiva ni se elimina; uno con historial se desactiva pero no se elimina.
- Los errores del servidor llegan en castellano y se muestran tal cual.
- Si `asignar_dolar_proveedor` responde `22023` con detalle (variación del dólar efectivo mayor al umbral o cambio de
  moneda con productos en USD), el diálogo muestra la alerta y «Aplicar» pasa a «Confirmar y aplicar», que reintenta con
  `p_confirmar = true`.
- Moneda en pesos: se envía `p_modo = 'general'` sin tipo ni valor propio (no se usa ningún dólar).

## Empresa activa

Tipos y asignaciones son de la organización y no se filtran por empresa. Con alcance «una por empresa», la columna
`Cotización` de quien usa el General sigue a la empresa activa (`listar_proveedores_dolar(p_empresa)`); en «Todas mis
empresas» muestra «Varía por empresa». Al cambiarla se recargan tipos, proveedores y General, y un diálogo abierto se
cierra con aviso sin guardar; lo mismo la revisión de «Guardar cotizaciones». El historial se pide con la empresa activa para las
cargas del General; las de tipos y valores propios son de la organización. Tests: `pages/cotizacion/PorProveedor.test.tsx`.

## Contrato de RPC usado (`public`)

`guardar_tipo_dolar`, `cambiar_estado_tipo_dolar`, `eliminar_tipo_dolar`, `listar_tipos_dolar`, `asignar_dolar_proveedor`,
`listar_proveedores_dolar` (F-PRE-16) y, en F-PRE-17, `previsualizar_cotizaciones_tipos`, `guardar_cotizaciones_tipos`,
`previsualizar_dolar_proveedor` y `listar_cotizaciones` con `p_tipo` y `p_buscar` (migración
`20270614000400_guardar_cotizaciones_tipos.sql`). No están en los tipos generados: se tipan a mano en
`lib/cotizacionProveedor.ts` y `lib/cotizacionHistorial.ts`.

- `guardar_cotizaciones_tipos(p_cambios, p_confirmar)`: `p_cambios` es `[{tipo_dolar_id, valor, valor_esperado}]`. Atómica
  (hasta 50 tipos); `valor_esperado` es obligatorio (bloqueo optimista: si el valor vigente es otro, `22023` con hint
  `conflicto`); un tipo desactivado no se edita; exige `p_confirmar` si la variación supera `confirmacion_pct` (hint
  `variacion_inusual`); sin cambio de valor no escribe. Por cada tipo cambiado deja una fila en el historial con
  `cargada_por` (lo fija la base) y `productos_alcanzados` (calculado en el servidor) y el evento
  `tipo_dolar.valor_actualizado`, que lleva nombre y valores pero nunca costos ni datos de proveedores.
- `previsualizar_cotizaciones_tipos(p_cambios)`: lo mismo sin escribir; marca `inusual` y `conflicto` por tipo. Los proveedores y productos en USD alcanzados salen de `private.alcance_tipo_dolar` (definer), la misma cuenta que usa el guardado: quien edita la cotización pero no lee productos ve el mismo número que después se registra.
- `previsualizar_dolar_proveedor(...)`: invoker; exige edición en `cotizacion_dolar` y lectura en `proveedores`; los costos
  salen `null` sin `rentabilidad`.
- `listar_cotizaciones(p_limite, p_cursor, p_empresa, p_tipo, p_buscar)`: sin `p_tipo` es el historial del General de
  siempre; `todos`, `propio` o el id de un tipo suman las demás series. La búsqueda escapa los comodines. Con alcance
  «una por empresa» y sin empresa elegida, `todos` deja afuera al General (es de una empresa).

## El dólar efectivo en el motor de precios (F-PRE-18a, SQL)

Desde la fase 3 el precio, el costo y el margen de un producto salen de su **dólar efectivo** (regla R1), en todos los lugares que antes
convertían con el General:

- Producto en USD con proveedor en dólares: el dólar de ese proveedor (un tipo de dólar o su valor propio). Cualquier otro caso (sin
  proveedor, proveedor en pesos, sin asignación o asignado a «General»): el General de la empresa según el alcance. Un producto en pesos no
  usa dólar. Costo, margen y precio de venta de un producto usan el mismo dólar (R2) y todo se calcula al leer (R3).
- **Punto único**: `private.cotizacion_producto(producto, empresa[, general])` (definer) y `private.a_pesos_producto(importe, moneda,
  producto, empresa)`. Deducen la organización de la fila del producto; no dependen del permiso `cotizacion_dolar` de quien consulta (el
  precio no puede cambiar según el rol); no comparan con la sesión porque la tienda pública calcula con cualquier sesión. Los listados
  (`productos_precio_costo`, `precios_empresa_neto`, las vistas de Superset) unen una vez `private.dolares_proveedores()` /
  `analitica.dolares_proveedores()` en lugar de llamar a una función por fila.
- **Familias cambiadas**, una migración por familia (`20270616000100` a `…000900`): costo y margen, precio central y neto por empresa, precio
  propio en USD, precio final de la tienda (con y sin escala, con cliente), motor de presupuesto y listas de cliente, promociones (aviso
  bajo el costo), comprobantes, analítica de margen y margen histórico, simulador de precios, impacto del dólar y del cambio de alcance.
  En las vistas previas con un General hipotético, «Nuevo» mueve solo lo que depende del General, y los conteos de «precios que cambian»
  (vista previa de la cotización y del cambio de alcance, `precios_recalculados` de `confirmar_cotizacion` y `precios_afectados` de
  `cambiar_alcance_cotizacion`) son exactos: no cuentan a los productos en USD cuyo proveedor tiene su propio dólar, porque su precio no
  cambia con el General (`private.precios_usd_por_empresa`).
- **Comprobantes**: `confirmar_comprobante` guarda en cada línea el dólar efectivo (`cotizacion`) y el costo en pesos con él; los calcula el
  servidor (el cliente no puede enviarlos: ninguna RPC los lee y `authenticated` no tiene `INSERT` ni `UPDATE` sobre esas columnas) y un
  comprobante confirmado no cambia al mover cualquier dólar.
- **Catálogo** (`cotizacion_producto_catalogo.test.sql`): recorre `pg_proc` y las vistas en vivo y falla si una función o vista nueva
  convierte con el General (`a_pesos(`, `cotizacion_para(`, `cotizacion_vigente(`, `cotizacion_vigente_para(`) sin estar en la lista
  explícita y justificada de excepciones. Pruebas: `cotizacion_producto.test.sql` (R1, perfiles de seguridad),
  `cotizacion_producto_familias.test.sql` (cada familia) y `confirmar_comprobante_dolar_producto.test.sql`.
- **Margen histórico** (`analitica.margen_historico_producto_canal`): usa la asignación **actual** del proveedor (no hay historia de
  asignaciones) y la carga del tipo (o del valor propio) más cercana a cada fecha; los puntos de fecha siguen saliendo del historial de
  costos y de las cargas del General, no de las cargas de los tipos. La asignación se une como tabla, sin una función por fila.
- **«Precios que cambian»** de las vistas previas del General (`private.precios_usd_por_empresa`) no cuenta los productos cuyo proveedor usa
  un tipo o un valor propio: el General no los mueve.
- **`productos_precio_costo.cotizacion`** sigue siendo el General de la organización (referencia de la fila); el costo y el margen de la
  misma fila sí usan el dólar efectivo del producto.
- Sin asignaciones (sin fila en `proveedor_moneda_dolar`) todo da lo mismo que antes: borrar las asignaciones es la reversión funcional.

## Superficies del panel (F-PRE-18b)

- **Guardián** (`apps/web/src/guardianConversionDolar.test.ts`): ningún archivo del panel multiplica un importe por una cotización por su
  cuenta; la única excepción es `lib/precios.ts`, que espeja la multiplicación para la vista previa del formulario con el dólar que
  entrega el servidor.
- **Listado de productos**: `Precio` y `Margen` salen de `productos_precio_costo` (`precio_central_ars` y `margen`, calculados por la base con el
  dólar efectivo); el cliente ya no deduce una tasa ni recalcula el margen.
- **Ficha de producto («Precio y costo»)**: el precio en pesos, el costo y el margen de la vista previa usan el dólar del proveedor elegido
  (`public.dolar_de_proveedor`, migración `20270617000200`: devuelve solo el dólar del proveedor, acotado a la organización de la sesión y sin exigir
  `cotizacion_dolar`, porque el precio no puede depender del rol) o el General; el texto lo aclara («Con el dólar de <proveedor> …»). Si la lectura
  falla, el campo «Precio en pesos» queda en «—» con el aviso «No pudimos leer el dólar del proveedor» y un botón «Reintentar» (no se muestra el General, porque el servidor guarda con el dólar del proveedor); mientras lee, dice «Leyendo la cotización…».
- **Simulador de precios, impacto del dólar y «Guardar cotizaciones»** ya muestran el cálculo del servidor (fase 3): la vista previa coincide con lo que se
  ve después de guardar.
- **Reportes de margen y rentabilidad**: leen las vistas de analítica y las RPC de la fase 3; el panel no recalcula.
- **Publicaciones**: la pantalla de control de publicaciones de Mercado Libre no calcula ni muestra un precio a publicar, y esta épica no envía nada a Mercado
  Libre (D14); cuando exista un precio a publicar debe salir del precio de venta que calcula el servidor (`private.precio_neto_empresa`), y el guardián y el
  catálogo SQL fallan si alguien lo convierte por su cuenta.
- **E2E** `apps/web/e2e/cotizacion-por-proveedor.e2e.ts`: crear un tipo → asignarlo a un proveedor → el precio del listado cambia → vender (la línea guarda la
  cotización y el costo con ese dólar) → mover el tipo → el precio se mueve y la línea vendida no.

## Capturas del manual

Esta épica cambió la ficha de producto («Precio y costo») y la vista «Por proveedor»; sus capturas del manual no se rehacen en este PR (`pnpm docs:capturas` necesita
el stack local con el dataset demo, ver `docs/dataset-demo.md`, y el nodo de esta entrega no tiene Docker). Las rehace el PR #1345 (rama `docs/capturas-manual-pantallas-nuevas`), que ya trae las de `docs/producto/img/precios-dolar/`
(01 a 10) y las de catálogo y stock, y se rehace sobre `dokploy` **después** de mergear el PR #1350 para que no muestren el rótulo retirado ni un precio con el General.
Hasta entonces las capturas vigentes de `precios-dolar` y `cotizacion` ilustran la vista «General».
