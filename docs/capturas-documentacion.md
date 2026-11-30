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

- **Comparativo (MSF-570):** se capturó solo para la revisión visual, no para el manual. El panel embebido carga sus filtros aparte, así que el spec espera 15 s y a 320 px el selector de empresa de la barra superior queda truncado («Todas mis e…»): es el comportamiento real de la app. Los hallazgos visuales de MSF-1005 (filtro en inglés «Filters and controls» / «1000 options» y tabla cortada a 768 px) se corrigieron en el código (lote 127: Superset en castellano y recuadro con desplazamiento propio), pero las imágenes `09-comparativo-<ancho>.png` **no se regeneraron**: siguen mostrando el estado anterior hasta que se reconstruya el Superset del DEV con el idioma `es` y se reimporte el dataset (ver `docs/operar-superset.md`, «Idioma de la interfaz»); después se rehacen con `pnpm docs:capturas 40-catalogo-tiendas`.
- **Inicio a 320 y 768 px (lote 127):** hasta el lote 127 el tablero se veía recortado en el borde derecho (la grilla de tarjetas no se podía encoger); las capturas `01-tablero-modo-<claro|oscuro>-320.png` y `-768.png` se rehicieron con el arreglo y ya muestran las tarjetas, el filtro «Tienda» y el selector «Depósito» enteros. A 1440 px no cambiaron.
- **Inicio (MSF-849):** las capturas se toman con una ventana de 2000 px de alto para que entren los filtros «Período», «Tienda» y «Depósito», pero siguen siendo de la ventana y no de la página completa: el gráfico «Ventas y stock en el tiempo» y lo que sigue quedan cortados al pie.
- **Datos:** el usuario que aparece («Valeria Quiroga», correo `admin@demo.msf.test`) es una persona ficticia del dataset demo (`scripts/demo-dataset/datos/base.mjs`); los datos son los del dataset demo cargado en el DEV.
