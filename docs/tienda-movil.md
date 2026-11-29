---
owner: tecnico
sources:
  - specs/20261024-120000-tienda-inicio-busqueda-movil
  - apps/web/src/pages/tienda-publica/EnrutadorTienda.tsx
  - apps/web/src/pages/tienda-publica/catalogo/prioridadImagen.ts
  - apps/web/src/pages/tienda-publica/ficha/Galeria.tsx
  - scripts/medir-tienda-lighthouse.mjs
---

# Tienda pública · versión móvil (F-TDA-17)

Spec: `specs/20261024-120000-tienda-inicio-busqueda-movil/` (US3, FR-040…FR-048, SC-007…SC-009).

## Tamaños verificados

360, 390, 412 y 430 px (celular) y 768 y 1024 px (tableta). El corte entre «móvil» y «escritorio» es `md` (900 px,
`useCelular` en `pages/tienda-publica/useAnchoCelular.ts`): por debajo rigen el menú y el panel de filtros móviles;
desde ahí, el menú horizontal y la columna lateral de MSF-167. En tableta no hay diseño nuevo (contradicción 3 de la spec).
Verificación: `apps/web/e2e/tienda-movil.e2e.ts` (sin scroll horizontal en home, catálogo, categoría, resultados, ficha,
404 y «Volvemos pronto», sobre las dos tiendas del seed).

## Componentes móviles

| Componente | Qué hace |
|---|---|
| `layout/MenuMovil.tsx` (carga diferida) | Botón de menú + `Drawer` con «Inicio» y «Categorías» (actual con `aria-current`). Cierra con botón, Esc, fuera o navegar. Foco atrapado y devuelto. |
| `catalogo/PanelFiltrosMovil.tsx` (carga diferida) | Botón «Filtrar · N» y panel «Filtros» (Limpiar, Categoría, Solo con stock, Precio máximo, Ordenar, «Ver N productos»). Mismo estado en la URL que escritorio; vive fuera de la rama «lista» para no desmontarse al recargar. |
| `ErrorConReintento.tsx` | Error de red con «Reintentar»; repite el pedido sin tocar URL ni filtros. Lo usan home, catálogo, categoría, resultados, ficha y menús. |
| Ficha | Una columna, enlace «← Todos los productos» arriba, miniaturas táctiles, ampliación a pantalla completa bajo 600 px. Sin WhatsApp (MSF-212). |

## Contacto

La página de Contacto (MSF-212) todavía no existe: el menú móvil **no** incluye la entrada (D10) y no se construye acá.
La comprobación móvil de Contacto queda como verificación pendiente de esa épica.

## Rendimiento (SC-009, FR-047)

Hecho: menú y panel móviles con carga diferida, `loading="lazy"` en tarjetas y miniaturas (la imagen principal de la
ficha no, es el LCP), sin pedidos extra por pantalla.

**LCP: el catálogo y la ficha están medidos y NO cumplen el objetivo; la home sigue sin medir.** Medición del
24/11/2026 en el CI (job `medir` del nightly, run `45476405495`): stack local de Supabase con el seed y 500
productos por tienda, Lighthouse 13.6 en perfil móvil (390×844, CPU ×4, «4G lento», `throttlingMethod: devtools`),
3 corridas por ruta, objetivo LCP < 3 s.

| Pantalla | LCP (mediana) | Nota |
|---|---|---|
| Home | sin medir | No entra en la medición del job `medir` |
| Catálogo | 10.866 ms (Mundo JC) · 10.903 ms (San Javucho) | No cumple el objetivo de 3 s |
| Ficha | 10.503 ms (Mundo JC) · 10.500 ms (San Javucho) | No cumple el objetivo de 3 s |

**Cambios de MSF-1002 (lote 101), sin medición de LCP todavía.** El entorno de desarrollo no tiene el stack con el seed ni
Lighthouse, así que lo que sigue son cambios de código con la causa que explican, no una mejora medida:

- **Cascada de red.** El chunk de la pantalla (catálogo, ficha…) recién se pedía cuando terminaba de resolverse la tienda y se
  montaba el layout: JS de entrada → tienda → chunk de la ruta → datos. `precargarRutaActual` (`EnrutadorTienda.tsx`, llamada
  desde `main.tsx`) lo pide desde el arranque, en paralelo con la resolución de la tienda; el módulo queda cacheado y `lazy` lo
  encuentra descargado. Quita un viaje de red completo del camino crítico (en «4G lento» un viaje son ~150 ms de latencia más
  la descarga del chunk).
- **Imagen candidata a LCP.** Todas las imágenes de tarjeta eran `loading="lazy"`, también las de la primera fila: el navegador
  espera al layout para pedirlas. Las dos primeras tarjetas (`prioridadDeTarjeta`, `TARJETAS_CON_PRIORIDAD = 2`, la primera fila
  en celular) cargan sin diferir y la primera con `fetchpriority="high"`; la imagen principal de la ficha también
  (`ficha/Galeria.tsx`). Las miniaturas y el resto de la grilla siguen diferidas.
- **Bytes críticos medidos en local** (`vite build`, `index.html` + sus `modulepreload`, mismo comando antes y después):
  710.839 B (232.452 B gzip) antes y 711.231 B (232.599 B gzip) después (+392 B del emparejador de rutas). **No se redujo el
  JavaScript**: el cuello de 10,8 s de render delay con CPU ×4 sigue siendo ejecutar ~830 KB de JS (el chunk `supabase` pesa
  213 KB y el de entrada 179 KB, más MUI). Reducirlo es el trabajo grande que queda (sacar `@supabase/supabase-js` de la ruta
  crítica con un cliente PostgREST mínimo para las RPC públicas, partir el entorno de MUI que usa la tienda).

Método para medir antes/después (cuando haya stack): `pnpm medir:tienda` (Lighthouse 13.6 móvil, CPU ×4, «4G lento», 3
corridas por ruta, mediana) sobre la rama y sobre `dokploy` con el mismo seed; comparar LCP y, en el reporte, los desgloses
«Retraso de carga del recurso» y «Retraso de renderizado» del LCP: la precarga de la ruta mueve lo primero, la prioridad de
imagen mueve lo segundo solo si el LCP es una imagen. Hasta tener esas cifras el objetivo de 3 s sigue sin cumplirse y la línea
base de regresión (`LCP_BASE_MS`) no cambia.

Antes de cargar el panel de forma diferida el LCP era de 15,6 a 16,0 s (run `45474509678`). El detalle (cifras
por ruta, FCP, CLS, TBT, entorno y fuente) está en
[Rendimiento en celular (T071, SC-010)](./tiendas-online.md#rendimiento-en-celular-t071-sc-010). La causa no es la
base: el servidor responde en 8 ms y el tiempo se va en descargar y ejecutar JavaScript. Bajar el resto es un
cambio de front que necesita su propia medición.

### supabase-js fuera del camino crítico (MSF-1002, lote 106)

`lib/supabaseTienda.ts` es ahora el `supabaseClient` de todos los módulos de la tienda (`lib/tienda*.ts`, `imagenProducto`, `useSesionCliente`…).
Para un visitante SIN sesión guardada resuelve con `fetch` directo a PostgREST/Storage, con la misma forma de respuesta (`{ data, error }`,
`createSignedUrls`) y las mismas cabeceras (clave pública, `Content-Profile`): las RPC anónimas del catálogo, la ficha y las categorías, la firma de
imágenes y `getSession()` sin sesión (responde «sin sesión» sin ir a ningún lado). Con una sesión guardada (`sb-*-auth-token`), con un enlace de Auth
en la URL, o para cualquier otra llamada (`from(...)`, `functions`, `auth.signIn…`, `rpc(...).single()`), `import('./supabase')` carga el cliente
real y reproduce la llamada tal cual; `main.tsx` lo pide ya, en paralelo, si hay sesión o enlace. Además `main.tsx` ya no importa de forma estática
`destinoActividad` (solo del panel), `arranqueSesion` importa `authProvider` de forma diferida y el texto `mensajeIngresoBloqueado` vive en
`lib/mensajesIngreso.ts`: sin esos tres imports estáticos el chunk `supabase` y `authProvider` salen del `index.html`. Guardas: `main.guard.test.ts` y, sobre el build real, `pnpm tienda:camino-critico:check` (`scripts/verificar-camino-critico-tienda.mjs`, cableado al job `application` de CI): falla si el `index.html` o un chunk crítico vuelve a traer el chunk `supabase` o `authProvider`.

Medido en local (`vite build`, `index.html` + sus `modulepreload`, mismo comando antes y después, sin red ni CPU simulada):
**709.826 B (232.152 B gzip) en `dokploy` (f6c6f959f, con el lote 101) → 500.757 B (179.303 B gzip)**, -29,5 % de JavaScript crítico (-53 KB gzip). Reproducible: `pnpm --filter @platform/web exec vite build --outDir /tmp/dist` y `node scripts/verificar-camino-critico-tienda.mjs /tmp/dist` (imprime chunks, bytes y gzip del `index.html` + `modulepreload`) sobre cada rama. El chunk `supabase` (213 KB) y
`authProvider` ya no se descargan ni ejecutan en la carga de un visitante anónimo. **Esto NO es una medición de LCP:** Lighthouse móvil sobre el stack
con seed no se pudo ejecutar en este entorno, así que el objetivo de 3 s sigue sin darse por cumplido y la línea base `LCP_BASE_MS` (14.000 ms) no
cambia. Se espera una baja del render delay proporcional al JavaScript que ya no se ejecuta (con CPU ×4); falta confirmarla con `pnpm medir:tienda`
(nightly) antes y después. Sigue pendiente el resto del camino crítico (MUI y el chunk de entrada de 179 KB).

Detalles de comportamiento (revisión del PR): (1) una vez cargado el cliente real, el atajo anónimo deja de aplicarse, porque con el almacenamiento bloqueado o lleno supabase-js guarda la sesión solo en memoria y las claves guardadas no la reflejan; (2) los errores del `fetch` directo tienen la forma de postgrest-js (el cuerpo JSON del servidor tal cual, `{ message }` si no es JSON, `«Nombre: mensaje»` con `details`/`hint`/`code` para una caída de red o una respuesta 200 que no es JSON); (3) el nombre de la RPC y el bucket se codifican en la URL y un nombre que no sea un identificador simple va por el cliente real; (4) el evento `storage` de la clave de Auth (otra pestaña inicia o cierra sesión) carga el cliente real para que el visitante reciba el aviso; (5) los eventos `empresa.*` emitidos antes de que llegue el chunk de `destinoActividad` se encolan (tope 50) y salen al instalarlo, y el `import()` tiene `catch`; (6) si falla el `import()` de `authProvider` al vencer la inactividad del panel, se borran los tokens locales y se vuelve a `/login`.

**Decisión tomada (delegada):** `fetch` propio de las RPC anónimas en vez de un cliente PostgREST mínimo con API propia. Alternativa descartada:
obligaba a reescribir los 63 sitios de llamada y sus pruebas y a duplicar el manejo de sesión; el cliente real sigue siendo el único camino con sesión.

## Notas de contradicciones para el PR

- El prototipo móvil no dibuja «Precio máximo» en el panel: se incluye igual (D5), el comportamiento manda.
- Tableta sin artboard: se reutiliza el layout existente.
