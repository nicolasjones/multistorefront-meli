---
owner: tecnico
sources:
  - specs/MSF-1070-cotizacion-por-proveedor
  - apps/web/src/pages/cotizacion
  - apps/web/src/lib/cotizacionProveedor.ts
revisada: 2026-12-31
---

# Cotización por proveedor (F-PRE-16 y F-PRE-17)

Historias F-PRE-16 (MSF-1071) y F-PRE-17 (MSF-1072) de la épica MSF-1070 (`specs/MSF-1070-cotizacion-por-proveedor/`).
F-PRE-16: tipos de dólar y moneda y dólar de cada proveedor. F-PRE-17: carga de los valores de los tipos con vista previa,
vista previa del dólar de un proveedor e historial por tipo. **Todavía no se aplica a los precios**: el dólar efectivo
por producto llega con F-PRE-18 (el rótulo «Todavía no se aplica a los precios» se retira en T030).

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
  (más «General» y «Propio» con `Valor propio (pesos por dólar)`), los avisos de la maqueta y el rótulo «Todavía no se
  aplica a los precios». Debajo, la **vista previa** «así cambian costos y precios de venta» (F-PRE-17): hasta 8 productos en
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

## Capturas del manual

Pendiente: `pnpm docs:capturas` necesita el stack local con el dataset demo y las RPC migradas (ver
`docs/dataset-demo.md`); no se pudo correr en esta entrega (no hay Docker en el nodo). Se rehacen las de `docs/producto/img/precios-dolar/` en
T030 (fase 3 de la spec MSF-1070).
