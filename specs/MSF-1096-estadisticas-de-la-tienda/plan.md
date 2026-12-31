# Plan: Estadísticas de la tienda (MSF-1096)

**Spec**: [`spec.md`](./spec.md) · **Decisiones**: [`decisiones.md`](./decisiones.md) · **Orden**: H1 → (puerta de viabilidad) → H2 → H3 → H4. H2 y H3 pueden ir en paralelo tras la puerta; H4 necesita las dos.

## Estructura

| Pieza | Dónde |
|---|---|
| Producto Matomo | `infra/matomo/` (`compose.yaml`, `compose.vps.yaml`, `compose.estricto.yaml`, `.env.example`, archivado por cron, lista de plugins permitidos) |
| Script de dev | `dev:matomo` en `package.json`; despliegue propio en el workflow de infraestructura del VPS (mismo patrón que Superset) |
| Medición | `apps/web/src/lib/matomoTienda.ts` (+ test), catálogo `lib/tiendaAccionesMedidas.ts`, montaje en `layout/MedicionTienda.tsx`; llamadas en los componentes que hoy llaman `registrarEventoTienda` y en `lista/*`, `rutas/*` |
| Pasos del pedido | `lib/pasosPedido.ts` (`PASOS_PEDIDO`) usado por la medición y por la pantalla |
| Acceso | `supabase/functions/emitir-acceso-estadisticas/` (`handler.ts` sin Deno, como `emitir-acceso-reporte`) |
| Pantalla | `apps/web/src/pages/reportes/EstadisticasTienda.tsx` + `components/InformeMatomoEmbebido.tsx`; ruta/recurso en `App.tsx`; `manualPorDestino.ts`; ayuda |
| Datos | **Migración 1 (fase 2)** `…_tienda_analitica_matomo.sql`: columna, `analitica_por_dominio` ampliada, RPC de escritura. **Migración 2 (fase 3)** `…_resolver_sitio_estadisticas.sql`: RPC de resolución empresa→sitio |
| Infra | proxy de Matomo (único con puertos), copias de seguridad de MariaDB, tareas de privacidad y `exclude_unknown_urls` |

## Decisiones técnicas

1. **Tracker.** No existe tracker alguno hasta que la persona acepta: la carga del JS oficial de Matomo (`_paq`) depende del consentimiento (D4), por eso no se usa `requireCookieConsent`. IP anonimizada (2 bytes), «No rastrear» y purga de registros crudos se **configuran en el servidor** y se verifican en el test de infraestructura; `setDoNotTrack(true)` en el cliente es solo un refuerzo. Cada vista usa `setCustomUrl` con la ruta normalizada (sin query ni fragmento) y un título de catálogo. Revocar: se borran las cookies `_pk_*` y se descarga el script (igual que GA).
2. **Eventos.** Vistas de página por cambio de ruta (`trackPageView`), búsqueda interna como evento sin texto, acciones como `trackEvent(categoría, acción, nombre)` con nombre de catálogo. Comercio electrónico: `setEcommerceView` en la ficha (producto y categoría), `trackEcommerceCartUpdate(total)` con `addEcommerceItem` en cada cambio de la lista, `trackEcommerceOrder` al confirmarse el pedido (con un id de pedido opaco que no sea dato del cliente). El paso se envía como evento «Pedido › paso › {nombre}».
3. **Guardián de cobertura.** Un test lee las rutas de `rutas/` y las llamadas a `registrarAccionTienda` y compara con `ACCIONES_MEDIDAS`; el motivo «sin medición» es un campo obligatorio del catálogo.
4. **Acceso a la pantalla — plan A (preferido).** La función, con un usuario de Matomo `lector-<idSite>` (vista solo de ese sitio, sin contraseña utilizable), emite un `token_auth` de aplicación con vencimiento corto y arma la URL del informe incrustado (módulo de widgets). El navegador solo recibe el token del sitio de la empresa activa. Iframe con `sandbox="allow-scripts allow-same-origin"`, `referrerpolicy="no-referrer"`; el proxy de Matomo no registra la query string y envía `Referrer-Policy: no-referrer`; `frame-ancestors` de Matomo = origen del panel; el CSP del panel (`nginx.conf`, hoy en modo reporte) suma `frame-src` de Matomo en el mismo cambio. **Secretos:** la credencial de superusuario solo vive en el script de aprovisionamiento (corrido a mano por el equipo técnico); la emisión usa una credencial que **no** es superusuario: `createAppSpecificTokenAuth` pide la contraseña del propio lector, por eso H1(d) prueba si existe un camino sin superusuario (p. ej. contraseña del lector guardada solo como secreto de la función, rotada). Si el único camino exige superusuario o el token no se puede acotar a un sitio con vencimiento, se pasa a:
5. **Plan B (proxy/API).** La función usa un usuario `lector-servidor` de Matomo (vista de los sitios, **sin** administración ni superusuario) y consulta la API del lado servidor (token nunca al navegador; el sitio sale solo de la RPC de resolución) y el panel dibuja tablas y gráficos propios con los componentes del template (`Live.getLastVisitsDetails` segmentado por carrito abandonado, `Actions`, `Transitions`, `Events`). Es más trabajo y rompe «se incrustan tal como vienen»: solo se activa si la puerta lo exige, con aviso al dueño. La spec de H3/H4 se actualiza en el mismo PR de la puerta.
6. **Carritos abandonados.** Plan A: informe/registro de visitas con el segmento de «carrito abandonado» del núcleo de Matomo, mostrando productos y acciones (incluido el evento de paso). Plan B: tabla propia con carga por tandas. Ambos muestran el mismo contrato (Historia 4). **Excepción a la carga por tandas (plan A):** el registro de visitas incrustado lo pagina Matomo y no puede reemplazarse por `IntersectionObserver` del panel; se acepta porque es un informe de terceros incrustado «tal como viene» (pedido del ticket). En el plan B sí se carga por tandas y el texto de Matomo se dibuja solo como texto.
7. **Aprovisionamiento del sitio.** Función de servidor (solo `service_role`, disparada por el equipo técnico, sin pantalla) que crea el sitio (URL = dominio de la tienda, moneda, zona horaria de la empresa), el lector y guarda `matomo_site_id`. Idempotente: repetirla no duplica.
8. **Sin datos del cliente.** Ni `userId` ni dimensiones personalizadas con datos de la persona; el id de pedido es aleatorio local.
9. **Consumo.** El informe de H1 mide; el archivado por cron (no desde el navegador) y la retención de 180 días acotan el disco. Si el consumo proyectado excede el VPS, se avisa al dueño (no se escala solo).

## Modelo de datos y permisos

Migración aditiva `ALTER TABLE dominio.tienda_analitica ADD COLUMN matomo_site_id integer unique check (matomo_site_id > 0)`; sin tablas nuevas; RLS vigente. `publico.analitica_por_dominio` pasa a devolver tres claves (se redefine desde su única definición, `20270212200002`, conservando `security definer`, `search_path = ''`, el filtro `e.activa` y el mismo `null`; `revoke … from public, anon` + `grant … to anon, authenticated` como hoy). La RPC que escribe el id lleva `revoke … from public, anon, authenticated` y `grant … to service_role`. Reversión: función con la versión anterior y `drop column` en una migración posterior. Esquema (Principio VII): la RPC de resolución es de plataforma → `public` (la llama la función como la persona), `revoke … from public, anon` y `grant execute … to authenticated`; la lectura de `dominio.tienda_analitica` ya tiene `select` y política para `authenticated` (verificar en el pgTAP). Errores: 403 sin `reportes` (se evalúa primero), 404 único para lo ajeno e inexistente. Aislamiento: la resolución empresa→sitio es una RPC `security invoker` que filtra por organización y por empresa accesible (`private.empresas_accesibles()`) y exige lectura de `reportes`; «no existe» y «ajena» devuelven lo mismo.

## Pruebas por riesgo

- **Tests existentes a actualizar**: `supabase/tests/database/tienda_analitica.test.sql` (claves exactas de `analitica_por_dominio`) y `apps/web/src/lib/analiticaTienda.test.ts` (espera «solo los dos IDs»).
- **pgTAP** (TDD primero): columna única/check, `anon` solo lee por host, no escribe; RPC de resolución con otra organización/empresa/sin sección; `guardar_analitica_tienda` no pisa el id.
- **Vitest**: `matomoTienda` (consentimiento, revocar, payloads sin datos personales, sin id), guardián del catálogo, `PASOS_PEDIDO`, `handler.ts` de la función (casos 403/404/503, vencimiento, sin tokens en logs), pantalla (estados, permisos, cambio de empresa, axe a 320/768/1440).
- **Infra**: test de la lista de plugins; `pnpm infra:config` valida el Compose.
- **E2E Playwright**: aceptar cookies → recorrer → agregar a la lista → cortar → ver el carrito en el panel (SC-EST-16), con Matomo del stack de pruebas y sitios sintéticos.
- **Prueba de viabilidad (H1)**: script con datos sintéticos, resultado en `docs/estadisticas-tienda.md`.

## Riesgos

El tracker es público (alguien puede enviar visitas falsas a un sitio): se acota con la lista de URL del sitio y límite de frecuencia; queda documentado. Matomo no es multiusuario por tienda de fábrica: el aislamiento depende de una credencial por sitio, por eso H1 lo prueba antes. Ajuste de texto legal de cookies (P1): mientras esté abierto no se aprovisiona ningún sitio en producción.
