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
| Datos | migración aditiva `…_tienda_analitica_matomo.sql` (columna, RPC de lectura ampliada, RPC de servidor para escribir el id) |

## Decisiones técnicas

1. **Tracker.** Se carga el JS oficial de Matomo desde su dominio con `_paq` y `requireCookieConsent` no se usa: la carga misma depende del consentimiento (D4). `setDoNotTrack(true)`, `anonymizeIp` en el servidor (privacidad de Matomo: 2 bytes), `disableCookies` mientras no haya consentimiento (nunca se carga). Revocar: se borran las cookies `_pk_*` y se descarga el script (igual que GA).
2. **Eventos.** Vistas de página por cambio de ruta (`trackPageView`), búsqueda interna como evento sin texto, acciones como `trackEvent(categoría, acción, nombre)` con nombre de catálogo. Comercio electrónico: `setEcommerceView` en la ficha (producto y categoría), `trackEcommerceCartUpdate(total)` con `addEcommerceItem` en cada cambio de la lista, `trackEcommerceOrder` al confirmarse el pedido (con un id de pedido opaco que no sea dato del cliente). El paso se envía como evento «Pedido › paso › {nombre}».
3. **Guardián de cobertura.** Un test lee las rutas de `rutas/` y las llamadas a `registrarAccionTienda` y compara con `ACCIONES_MEDIDAS`; el motivo «sin medición» es un campo obligatorio del catálogo.
4. **Acceso a la pantalla — plan A (preferido).** La función, con un usuario de Matomo `lector-<idSite>` (vista solo de ese sitio, sin contraseña utilizable), emite un `token_auth` de aplicación con vencimiento corto y arma la URL del informe incrustado (módulo de widgets). El navegador solo recibe el token del sitio de la empresa activa. La credencial de **administración** de Matomo (para dar de alta sitios y lectores) vive solo como secreto de la función de aprovisionamiento; la función de emisión usa una credencial separada con el mínimo privilegio que permita Matomo. Si la prueba de H1 muestra que no hay token con vencimiento y alcance de un sitio, se pasa a:
5. **Plan B (proxy/API).** La función consulta la API de Matomo del lado servidor (token nunca al navegador) y el panel dibuja tablas y gráficos propios con los componentes del template (`Live.getLastVisitsDetails` segmentado por carrito abandonado, `Actions`, `Transitions`, `Events`). Es más trabajo y rompe «se incrustan tal como vienen»: solo se activa si la puerta lo exige, con aviso al dueño. La spec de H3/H4 se actualiza en el mismo PR de la puerta.
6. **Carritos abandonados.** Plan A: informe/registro de visitas con el segmento de «carrito abandonado» del núcleo de Matomo, mostrando productos y acciones (incluido el evento de paso). Plan B: tabla propia con carga por tandas. Ambos muestran el mismo contrato (Historia 4).
7. **Aprovisionamiento del sitio.** Función de servidor (solo `service_role`, disparada por el equipo técnico, sin pantalla) que crea el sitio (URL = dominio de la tienda, moneda, zona horaria de la empresa), el lector y guarda `matomo_site_id`. Idempotente: repetirla no duplica.
8. **Sin datos del cliente.** Ni `userId` ni dimensiones personalizadas con datos de la persona; el id de pedido es aleatorio local.
9. **Consumo.** El informe de H1 mide; el archivado por cron (no desde el navegador) y la retención de 180 días acotan el disco. Si el consumo proyectado excede el VPS, se avisa al dueño (no se escala solo).

## Modelo de datos y permisos

Migración aditiva `ALTER TABLE dominio.tienda_analitica ADD COLUMN matomo_site_id integer unique check (matomo_site_id > 0)`; sin tablas nuevas; RLS vigente. `publico.analitica_por_dominio` pasa a devolver tres claves (se redefine desde la última migración que la define; `revoke … from public, anon` + `grant … to anon, authenticated` como hoy). La RPC que escribe el id lleva `revoke … from public, anon, authenticated` y `grant … to service_role`. Reversión: función con la versión anterior y `drop column` en una migración posterior. Aislamiento: la resolución empresa→sitio es una RPC `security invoker` que filtra por organización y por empresa accesible (`private.empresas_accesibles()`) y exige lectura de `reportes`; «no existe» y «ajena» devuelven lo mismo.

## Pruebas por riesgo

- **pgTAP** (TDD primero): columna única/check, `anon` solo lee por host, no escribe; RPC de resolución con otra organización/empresa/sin sección; `guardar_analitica_tienda` no pisa el id.
- **Vitest**: `matomoTienda` (consentimiento, revocar, payloads sin datos personales, sin id), guardián del catálogo, `PASOS_PEDIDO`, `handler.ts` de la función (casos 403/404/503, vencimiento, sin tokens en logs), pantalla (estados, permisos, cambio de empresa, axe a 320/768/1440).
- **Infra**: test de la lista de plugins; `pnpm infra:config` valida el Compose.
- **E2E Playwright**: aceptar cookies → recorrer → agregar a la lista → cortar → ver el carrito en el panel (SC-EST-16), con Matomo del stack de pruebas y sitios sintéticos.
- **Prueba de viabilidad (H1)**: script con datos sintéticos, resultado en `docs/estadisticas-tienda.md`.

## Riesgos

El tracker es público (alguien puede enviar visitas falsas a un sitio): se acota con la lista de URL del sitio y límite de frecuencia; queda documentado. Matomo no es multiusuario por tienda de fábrica: el aislamiento depende de una credencial por sitio, por eso H1 lo prueba antes. Ajuste de texto legal de cookies (P1).
