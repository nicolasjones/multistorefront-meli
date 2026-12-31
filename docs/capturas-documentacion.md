---
owner: plataforma
sources:
  - apps/web/playwright.capturas.config.ts
  - apps/web/e2e/capturas/lib.ts
  - apps/web/package.json
  - apps/web/scripts/capturar-pantallas.mjs
revisada: 2026-11-29
---

# Capturas del manual de usuario

Las imágenes de `docs/producto/img/<página>/` se generan con specs de Playwright, no a mano.

## Comando

```bash
pnpm docs:capturas              # todos los specs de apps/web/e2e/capturas
pnpm docs:capturas 20-ventas    # solo uno
```

La raíz delega en `pnpm --filter @platform/web docs:capturas`, que corre
`playwright test -c playwright.capturas.config.ts` (`package.json` raíz y `apps/web/package.json`). La config es aparte de
`playwright.config.ts` a propósito: estos specs escriben PNG y no corren con `pnpm test:e2e` ni en el CI público.

## Requisitos

- Stack local de Supabase con el dataset demo: `pnpm demo:dataset -- --reset` (ver [Dataset demo](dataset-demo.md)).
- La web servida (`E2E_BASE_URL`) o el build para `vite preview`.
- Variables `SUPABASE_URL` y `SUPABASE_ANON_KEY`; opcionales `CAPTURAS_DESTINO` (por defecto `docs/producto/img`) y
  `DEMO_SUFIJO` (`apps/web/e2e/capturas/lib.ts`).
- Las capturas son de solo lectura: abren y completan formularios y diálogos, pero nunca los confirman.

## Regla de proceso (MSF-644)

Todo PR que cambia una pantalla rehace las capturas del manual que esa pantalla ilustra, o declara en su descripción por
qué no corresponde. La regla y el estado (MSF-877) están en
[Documentación y control de cambios](documentacion-cambios.md#capturas-del-manual-regla-de-proceso-y-estado-msf-644-msf-877).

## Pantallas de las épicas MSF-1127, MSF-1106 y MSF-1070

El spec `apps/web/e2e/capturas/60-pantallas-nuevas.capturas.ts` (`pnpm docs:capturas 60-pantallas`) guarda, sin confirmar nada:
Control de publicaciones de Mercado Libre (`mercado-libre-control-de-publicaciones/01…05`: Registro, botón y diálogo «Registrar
publicación», Historial y Productividad); Productos «Por categoría» con la columna «Código web» y los accesos «Inactivos» y
«Stock bajo» (`catalogo-productos/16…19`); Stock «Por categorías» (`stock/02` y `03`); la lista de «Compra a nombre de»
(`ingreso-de-mercaderia/10`) y la Cotización «Por proveedor» con el alta en línea de un tipo de dólar y el cuadro «Cambiar» de un
proveedor (`precios-dolar/06…10`). Los datos de estas pantallas salen del módulo 09 del dataset demo (publicaciones de Mercado Libre, códigos web, inactivos y tipos de
dólar con proveedores asignados; ver [Dataset demo](dataset-demo.md)). Se rehacen contra el stack con la organización demo con su nombre
habitual: `pnpm demo:dataset -- --reset` y `pnpm docs:capturas`. Si ya hay otra organización con ese nombre en el stack compartido, se usa un
stack efímero (`scripts/supabase-ci.mjs`, ver [E2E de la app](e2e-app.md)) para no tocar la carga existente.

## Revisión visual de «Rentabilidad · Comparativo» (MSF-570)

La pestaña Comparativo no existe en el prototipo (`design/pantallas/*.dc.html`), así que no se compara contra un diseño sino
contra el sistema de diseño. El spec `apps/web/e2e/capturas/40-catalogo-tiendas.capturas.ts` guarda su captura a 320, 768 y
1440 px en `docs/producto/img/rentabilidad/09-comparativo-<ancho>.png`; el manual no las enlaza, son solo para la revisión.
`pnpm docs:capturas 40-catalogo-tiendas` las genera con el stack y el dataset demo levantados.
Para una captura suelta de cualquier ruta a varios anchos: `PANTALLAS_APP_URL=<url> PANTALLAS_ESTADO=<estado.json> PANTALLAS_RUTAS=rentabilidad PANTALLAS_VIEWPORTS=320,768,1440 pnpm pantallas:capturar`.

## Inicio en modo claro y oscuro (MSF-849)

El spec `apps/web/e2e/capturas/15-inicio.capturas.ts` guarda el tablero de Inicio en modo claro y oscuro a 320, 768 y 1440 px en
`docs/producto/img/inicio-y-alertas/01-tablero-modo-<claro|oscuro>-<ancho>.png`. Fija el modo con la clave de localStorage
`msf-inicio-modo-oscuro` (la que escribe el interruptor «Modo oscuro»). `pnpm docs:capturas 15-inicio`.

### Límites conocidos de estas capturas

- **Comparativo (MSF-570):** se capturó solo para la revisión visual, no para el manual. El panel embebido carga sus filtros aparte, así que el spec espera 15 s y a 320 px el selector de empresa de la barra superior queda truncado («Todas mis e…»): es el comportamiento real de la app. Los hallazgos visuales de MSF-1005 se corrigieron en parte (lote 127): la tabla a 768 px se desplaza dentro de su propio recuadro y las celdas de «Margen % por empresa» llevan «Empresa:» antes del valor. El panel de filtros **sigue en inglés** («Filters and controls» / «1000 options»; pendiente en MSF-1007, ver `docs/operar-superset.md`). Las imágenes `09-comparativo-<ancho>.png` se rehicieron en el PR #1345 con la recaptura completa (`pnpm docs:capturas 40-catalogo-tiendas`).
- **Inicio a 320 y 768 px (lote 127):** hasta el lote 127 el tablero se veía recortado en el borde derecho (la grilla de tarjetas no se podía encoger); las capturas `01-tablero-modo-<claro|oscuro>-320.png` y `-768.png` se rehicieron con el arreglo y ya muestran las tarjetas, el filtro «Tienda» y el selector «Depósito» enteros. A 1440 px no cambiaron.
- **Inicio (MSF-849):** las capturas se toman con una ventana de 2000 px de alto para que entren los filtros «Período», «Tienda» y «Depósito», pero siguen siendo de la ventana y no de la página completa: el gráfico «Ventas y stock en el tiempo» y lo que sigue quedan cortados al pie.
- **Datos:** el usuario que aparece («Valeria Quiroga», correo `admin@demo.msf.test`) es una persona ficticia del dataset demo (`scripts/demo-dataset/datos/base.mjs`); los datos son los del dataset demo cargado en el DEV.

## Capturas de Inicio, catálogo y ventas contra el dataset vigente

- `15-inicio.capturas.ts` rehace también las nueve capturas de `docs/producto/img/inicio/` (bloques del tablero y diálogo «Cargar dólar del día»): antes no tenían un spec que las generara y mostraban un dataset viejo.
- `20-ventas.capturas.ts`, `40-catalogo-tiendas.capturas.ts` y `pantallas.capturas.ts` guardan en `DESTINO` (ya no en `/destino`), buscan los comprobantes por estado y no por número, toman el puerto de `E2E_BASE_URL` para las tiendas y esperan solo 1,5 s a un texto opcional. Si el dataset no trae un borrador con faltante o una devolución abierta, esas capturas se conservan en vez de inventar datos.
- Las capturas de «Cargar dólar» usan 1600 (sin aviso) y 1850 (variación inusual) sobre el dólar vigente de 1570, para que el aviso aparezca solo en la segunda.
- Las capturas de detalle de reparación se toman a 1920 px para que la cabecera (título, estado y siete botones) quede en una línea; «Agregar repuesto» y el detalle de una consulta se corrigieron en el panel (botones de depósito con alto automático y mensaje en bloque propio) para que las capturas no salgan cortadas ni superpuestas. La captura de precio manual de Ventas usa un borrador sin faltante de stock; la de aviso de faltante, uno con faltante.
