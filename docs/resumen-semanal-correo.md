---
owner: tecnico
sources:
  - specs/20261114-100000-analitica-avanzada-y-resumen-por-correo
  - supabase/migrations/20270324100200_resumen_semanal.sql
  - supabase/functions/enviar-resumen-semanal/handler.ts
  - supabase/functions/enviar-resumen-semanal/index.ts
  - supabase/functions/_shared/token.ts
  - infra/kestra/flows/resumen-semanal.yml
  - apps/web/src/pages/organizacion/ResumenSemanal.tsx
---

# Resumen semanal por correo (F-REP-08)

Épica MSF-265 · historia F-REP-08. Spec: `specs/20261114-100000-analitica-avanzada-y-resumen-por-correo/` (RF-REP-08-1…9, SC-002, SC-003). Contrato: `contracts/resumen-semanal.md` de esa spec.

Cada **lunes a las 08:00 (hora de Buenos Aires)** los administradores de cada organización reciben **un correo** con la semana que terminó: ventas, margen, stock en alerta y faltantes pendientes. Cada organización puede **pausarlo** y cada persona puede **darse de baja**.

## Cómo funciona

1. **Kestra** (`infra/kestra/flows/resumen-semanal.yml`): dos disparadores en la zona `America/Argentina/Buenos_Aires` —`lunes_0800` (`0 8 * * 1`) y `reintentos` (`*/15 * * * *`)— que hacen `POST {"barrer": true}` a la Edge Function con el secreto compartido. Es solo el «disparo»: el repo no dispara HTTP desde SQL (`docs/adoptar-ciclo-ejecuciones.md` §3.1).
2. **Edge Function** `enviar-resumen-semanal` (patrón de `enviar-resumen-reposicion`): para cada organización pendiente llama a `generar_resumen_semanal`, arma el texto en castellano y lo envía por el SMTP del proyecto (`SMTP_*`), y cierra el resumen con `cerrar_resumen_semanal`.
3. **Base** (`supabase/migrations/20270324100200_resumen_semanal.sql`): calcula y registra. `dominio.resumen_semanal_envios` guarda un resumen **por organización y semana** (`unique`), con el contenido congelado, el estado, los intentos y el error.

### Ventana y semana cubierta

La generación solo ocurre **de lunes 08:00 a martes** (hora de Buenos Aires) y cubre la semana lunes a domingo anterior. Si Kestra estuvo caído el lunes, el barrido del martes todavía lo genera; pasado el martes no se genera uno atrasado. Los pendientes y fallidos se reintentan a cualquier hora, hasta 5 intentos.

### Estados

`pendiente` (reservado 2 minutos para que dos barridos no manden lo mismo) → `enviado` o `fallido` (se reintenta con el **mismo contenido**) · `sin_destinatario` (no había administradores con correo; se reevalúa dentro de la ventana) · `pausado` (la organización lo pausó antes de que saliera) · `vencido` (quedó sin enviar de una semana anterior: se cierra en el próximo barrido de la organización y nunca se manda atrasado).

Una pausa **no toca** un resumen en vuelo (reservado hace menos de 2 minutos). Si la pausa lo alcanza con la reserva vencida y el correo salió igual, `cerrar_resumen_semanal(…, true)` lo registra como `enviado` (queda constancia); un cierre con fallo no pisa un `pausado`.

Garantía de entrega: **al menos una vez**. Si el correo salió pero la base no pudo cerrar el resumen, el reintento lo reenvía (se prefiere un duplicado a perder el resumen) y queda en los registros de la función.

## Destinatarios

Miembros **activos** con rol `administrador`, con correo y con la preferencia `resumen_semanal` encendida (sin fila = encendida). Un solo correo con todos los destinatarios en «Para»: **todos los administradores de la misma organización van juntos en un único mensaje y cada uno ve las direcciones de los demás** (no hay un correo por persona). No se excluye a usuarios baneados ni con el correo sin confirmar: es el mismo criterio que el resumen de reposición, y alcanza con ser administrador activo con correo. La función **nunca** toma destinatarios del pedido, rechaza con `403` (no `401`) un pedido sin el token y con `413` un cuerpo de más de 64 KB.

## Contenido

| Sección | Fuente | Cuándo aparece |
|---|---|---|
| Ventas | `analitica.ventas_periodo_canal` (MSF-192) | Si la vista existe: facturado con IVA, contra la semana anterior, comprobantes, unidades y las 5 tiendas que más facturaron; sin ventas dice «No hubo ventas en la semana» |
| Margen y rentabilidad | `analitica.rentabilidad_ventas_real` y `analitica.margen_producto_canal` (MSF-120) | Si la vista existe: margen real de lo vendido y productos con margen bajo o negativo hoy |
| Stock en alerta | `public.stock_estados` (MSF-231/140) | Si existe y hay productos activos sin stock o bajo el mínimo (hasta 5 nombres) |
| Faltantes pendientes | `dominio.faltantes_venta` (MSF-161) | Si existe y hay faltantes abiertos (cantidad, unidades y días del más antiguo, contados con la fecha de Buenos Aires) |

Las secciones cuya fuente no existe se omiten sin error. Solo hay **agregados** de la organización: ni clientes, ni comprobantes individuales, ni correos. El correo es texto plano en castellano de Argentina, con enlaces al panel, a los tableros, a la pausa (Mi organización) y a la baja personal (Avisos por correo).

## Pausa y baja

- **Pausa por organización**: «Mi organización» → «Resumen semanal por correo» (interruptor). Solo administradores (`configurar_resumen_semanal` exige `private.puede_escribir()`); un cambio real deja el evento `resumen_semanal.pausado` o `resumen_semanal.reanudado` en [Actividad](actividad.md).
- **Interruptor y refresco**: el interruptor refleja de inmediato lo guardado; si el cambio se guardó pero el refresco posterior falla, la pantalla dice «Se guardó, pero no pudimos actualizar el estado» con «Reintentar», en lugar de «no se guardó» (`apps/web/src/pages/organizacion/ResumenSemanal.tsx:18`, `:95`).
- **Endurecimiento de la función**: `enviar-resumen-semanal` es solo para Kestra: sin `Access-Control-Allow-Origin: *`, valida el destinatario como una única dirección y exige el token compartido. Fortaleza: `index.ts:27` pasa `RESUMEN_SEMANAL_TOKEN` por `tokenDeEntorno` (`_shared/token.ts`), que descarta un token de menos de 32 caracteres o que empiece con `change-me` (salvo `AVISOS_PERMITIR_TOKEN_DEBIL=true` con `ENTORNO_LOCAL=1`, solo local) y la función responde 503 sin procesar nada (`handler.ts:147-150`). Comparación de la petición: `tokenValido` (SHA-256 de ambos valores + `timingSafeEqual`, sin cortar por longitud) y 403 uniforme si falta o no coincide (`handler.ts:151`) (`supabase/functions/enviar-resumen-semanal/handler.ts`; ver [Endurecimiento de funciones Edge](funciones-edge-endurecimiento.md)).
- **Baja personal**: «Avisos por correo» (`/cuenta/avisos`) lista «Resumen semanal de la organización» para quien tiene la sección `usuarios_permisos` (por defecto, el administrador).

## Secretos y variables (solo por entorno)

| Dónde | Variable | Nota |
|---|---|---|
| Función (`supabase secrets set`) | `RESUMEN_SEMANAL_TOKEN` | Secreto compartido con Kestra (`x-aviso-token`); sin él, o con uno de menos de 32 caracteres o `change-me*`, la función rechaza todo (503). Se compara en tiempo constante sobre los SHA-256 de ambos valores, sin cortar por longitud (helper `_shared/token.ts`) |
| Función | `PANEL_URL`, `SMTP_*` | Los mismos de los demás correos |
| `supabase/config.toml` (`[edge_runtime.secrets]`) | `RESUMEN_SEMANAL_TOKEN = "env(…)"` | Para el runtime de dev |
| Kestra (`infra/kestra/.env`) | `RESUMEN_SEMANAL_URL`, `RESUMEN_SEMANAL_APIKEY`, `SECRET_RESUMEN_SEMANAL_TOKEN` | El token va **en base64** (`printf '%s' '<token>' | base64 -w0`); decodificado debe igualar al de la función |

Ningún valor real está en Git (solo `.env.example`).

## Operación

- Registro de una semana: `select estado, intentos, ultimo_error from dominio.resumen_semanal_envios where semana_desde = '<lunes>' order by organizacion_id;` (como superusuario).
- Un resumen `fallido` conserva un motivo fijo y sin datos de conexión; el detalle del SMTP está en los registros de la función.
- Reenviar a mano una organización: `POST {"organizacion_id": "<uuid>"}` a la función con el token (solo dentro de la ventana y si no está `enviado`).
- Despliegue: migraciones `20270324*` → secretos de la función → Edge Function `enviar-resumen-semanal` → variables y flow `resumen-semanal` de Kestra. Una función nueva con la base sin migrar falla en el barrido (502) sin enviar nada.

## Lo que NO se validó contra sistemas reales (MSF-949)

Se probó con pgTAP, handlers con mocks y el contrato estático del flow, pero **no** en un Kestra real (el cron con `timezone` y el secreto en base64), **ni con un SMTP real**, ni el recorrido de punta a punta. Además, **la Edge Function `enviar-resumen-semanal` no queda registrada en el runtime de dev hasta recrear el stack** (una función nueva responde «Function not found»; reiniciar solo el runtime no alcanza). Seguimiento: **MSF-949**.

## También en la campana (MSF-1143)

Al cerrar el resumen como enviado (`cerrar_resumen_semanal`) cada administrador que no apagó el resumen recibe una notificación en la campana («Resumen semanal de la organización · Semana: 01/06 al 07/06») que lleva a Inicio. Es idempotente por resumen (`resumen:<id>`): un reintento del cierre no duplica. Si notificar falla, el resumen se cierra igual. Ver [`notificaciones-en-panel.md`](notificaciones-en-panel.md).

## Reversión

Desactivar el flow `resumen-semanal` y la función; migración posterior que borre las RPC (`estado_resumen_semanal`, `configurar_resumen_semanal`, `cerrar_resumen_semanal`, `generar_resumen_semanal`, `organizaciones_con_resumen_semanal_pendiente` y las `private.*`), las dos tablas, la fila de `tipos_aviso` y las dos filas de `private.exclusiones_exportacion_total()`.

## Verificación

pgTAP `supabase/tests/database/resumen_semanal.test.sql`; `pnpm test:edge:enviar-resumen-semanal`; `pnpm test:kestra:resumen-semanal`; Vitest `ResumenSemanal.test.tsx`. Revisión de seguridad: [revision-seguridad-analitica-avanzada.md](revision-seguridad-analitica-avanzada.md).
