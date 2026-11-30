---
owner: producto
sources:
  - specs/20261012-140000-acceso-y-organizacion
  - apps/web/src/pages/login.tsx
  - apps/web/src/providers/authProvider.ts
  - apps/web/src/lib/passwordPolicy.ts
  - apps/web/src/lib/vencimientoSesion.ts
  - apps/web/src/lib/supabase.ts
  - apps/web/src/lib/tiendaCuenta.ts
  - supabase/config.toml
  - supabase/migrations/20261014100000_bloqueo_acceso_en_servidor.sql
  - supabase/migrations/20261012140200_intentos_acceso.sql
  - supabase/migrations/20261012140100_usuarios_organizacion_estado.sql
  - supabase/migrations/20270201200101_cortar_sesiones_miembro_removido.sql
  - scripts/verificar-hook-bloqueo.e2e.mjs
  - scripts/e2e-acceso.e2e.mjs
---

# Acceso: ingreso, recuperación y sesión (MSF-119)

Épica **MSF-119 · Acceso, organización y permisos · Acceso y organización**. Spec:
`specs/20261012-140000-acceso-y-organizacion/`. Historias: F-ACC-01 (ingreso), F-ACC-02 (recuperar y definir
contraseña), F-ACC-03 (cierre y vencimiento de sesión) y F-ORG-01 (aislamiento por organización).

Detalle técnico (modelo, contratos, pruebas y operación): [Acceso y organización (técnico)](tecnico/acceso.md).

## Qué resuelve

Que una persona invitada **entre al panel, recupere su contraseña, cierre sesión y solo vea los datos de su
organización**. Sin esto, el equipo no puede usar el panel: no hay registro propio (toda cuenta llega por
invitación) y no hay forma de recuperar el acceso sin intervención de un administrador.

Es **adecuación sobre el template**, no construcción: el login, las rutas protegidas, la invitación, definir y
recuperar contraseña y el aislamiento por RLS ya venían del template (specs 003 y 006). Esta épica ajusta textos,
reglas y el menú de cuenta, y agrega lo que faltaba: estado de la membresía, «Mantener la sesión iniciada», bloqueo
por intentos fallidos, vencimiento de sesión por inactividad, las reglas de contraseña del producto y la prueba
que exige RLS en toda tabla nueva.

## Supuestos vigentes (a confirmar con el cliente)

| Supuesto | Valor | Dónde se aplica |
|---|---|---|
| S1 · Bloqueo por intentos | 5 fallos por correo → 15 min de espera | `public.intentos_acceso` + Auth Hook |
| S2 · Contraseña | 12+ caracteres, mayúscula, minúscula, número y símbolo | `apps/web/src/lib/passwordPolicy.ts` |
| S3 · Enlaces de recuperación | de un solo uso, vencen a la hora | `supabase/config.toml` (`otp_expiry = 3600`) |
| S4 · Sesión | 12 h de inactividad; 30 días con «Mantener la sesión iniciada» | `apps/web/src/lib/vencimientoSesion.ts` + `[auth.sessions] timebox = "720h"` |
| S5 · Membresía | una persona pertenece a una sola organización | `user_id` es clave primaria de `usuarios_organizacion` |

Todos son **supuestos a confirmar con el cliente**: viven como configuración, no como código disperso.

## Ingreso con correo y contraseña (F-ACC-01)

**Pantalla**: «Ingresar» con correo electrónico, contraseña, la casilla «Mantener la sesión iniciada», el enlace
«¿Olvidaste tu contraseña?» y el botón «Ingresando...» mientras espera. No hay registro propio: toda cuenta llega
invitada.

**Qué ve la persona si algo sale mal** (los mensajes son idénticos a propósito, para no revelar si un correo
existe):

| Situación | Qué ve |
|---|---|
| Correo o contraseña incorrectos | «Revisá el correo y la contraseña e intentá de nuevo.» |
| Cuenta suspendida | Lo mismo que arriba, y su sesión se cierra: no entra ni conserva acceso. |
| 5 intentos fallidos desde la pantalla | «Demasiados intentos. Esperá unos minutos antes de volver a intentar.» No puede entrar ni con la contraseña correcta hasta que pasan los 15 minutos. Si el bloqueo lo aplicó solo el servidor (intentos directos a la API de Auth), la pantalla muestra el mensaje genérico de credenciales: no distingue «bloqueado» de «no existe». |
| Problema del servicio (red caída, saturación) | «No pudimos verificar tu ingreso por un problema del servicio. Intentá de nuevo en unos minutos.» No cuenta como fallo. |

El aviso aparece como notificación de la pantalla, no como un bloque de error dentro del formulario.

**«Mantener la sesión iniciada»**: sin la casilla, la sesión muere al cerrar la pestaña; con la casilla, sobrevive
al cierre del navegador y dura hasta 30 días.

**Rutas protegidas**: quien abre una pantalla del panel sin sesión es llevado al ingreso; al volver a atrás no ve
datos.

## Recuperar y definir contraseña (F-ACC-02)

- **Pedir el enlace**: la respuesta es siempre la misma, exista o no la cuenta: «Si existe una cuenta para ese
  correo, enviamos un enlace para continuar.» Un enlace vencido o ya usado avisa «El enlace vencio o ya se uso.
  Solicita uno nuevo para continuar.» y permite pedir otro.
- **Definir la contraseña**: la pantalla muestra cada regla con su estado (cumple o falta) y pide confirmación:
  12+ caracteres, una mayúscula, una minúscula, un número y un símbolo. Si las contraseñas no coinciden, avisa
  «Las contraseñas no coinciden.» y no cambia nada.
- **El mismo flujo sirve para una invitación**: a quien fue invitado le aparece además el rol con el que entra.
  Detalle: [Invitar usuarios](invitar-usuarios.md).
- **Caducidad**: el enlace dura una hora y sirve una sola vez.

## Cierre y vencimiento de sesión (F-ACC-03)

- **«Cerrar sesión»** está en el menú de cuenta de la barra superior, junto a Perfil, Cambiar contraseña y Cambiar
  correo electrónico. Cierra la sesión y vuelve al ingreso.
- **Vencimiento por inactividad**: sin «Mantener la sesión iniciada», la sesión se cierra a las 12 horas sin
  actividad y hay que ingresar de nuevo. Con la casilla, la sesión dura hasta 30 días.
- **Suspensión**: al pasar la cuenta de una persona a «suspendido», su sesión abierta se corta y no puede seguir
  leyendo datos.

## Aislamiento por organización (F-ORG-01)

Cada persona ve **únicamente los datos de su organización**. No es una convención: una prueba automática recorre
todas las tablas expuestas y **falla si alguna queda sin protección**, así que no se puede entregar una tabla
nueva expuesta sin RLS. Un usuario sin membresía o suspendido no ve ninguna fila.

La regla para escribir una tabla nueva está en [Aislamiento por organización](aislamiento-por-organizacion.md).

## Límites y fuera de alcance

- **Empresa activa: no aplica.** Las pantallas de esta épica (ingreso, recuperación, definición de contraseña y
  menú de cuenta) son previas a la sesión: no leen ni escriben datos de empresa, y por eso no muestran selector de
  empresa. La empresa activa es un concepto de la sesión del panel (MSF-121 · F-ROL-06) y se documenta en
  [Empresa activa](empresa-activa.md).
- Un usuario pertenece a **una sola** organización (`user_id` es clave primaria). En el lanzamiento hay una
  organización con dos empresas.
- **Administrar el estado (activo/suspendido) desde pantalla** es de la épica MSF-125 (F-USR-02), no de esta.
- **Alta de organizaciones nuevas** es de la épica MSF-162 (F-ORG-02), no de esta.
- **La cuenta web del cliente** es otra épica (MSF-237) y tiene su propio ingreso: [Cuenta web del cliente
  (producto)](producto/cuenta-web-cliente.md).
- El bloqueo por intentos se aplica por correo: cualquiera puede pedir el bloqueo del correo de otra persona
  durante 15 minutos. Es un riesgo aceptado y documentado.
- El mensaje de bloqueo **no** dice cuántos intentos faltan: la cifra daría información al atacante.

## Pendientes

- **Valores de bloqueo, caducidad de enlaces y duración de sesión**: a confirmar con el cliente. Dueño: Producto.
- **Plan de Supabase**: confirmar que el plan contratado admite el tope de sesión de 30 días antes de producción.
  Dueño: responsable de plataforma. Detalle y checklist: [Acceso y organización (técnico)](tecnico/acceso.md#operacion-limites-y-pendientes).
- **Activación del bloqueo por intentos en cada entorno**: el hook se habilita en la configuración del entorno, no
  por migración; checklist en
  [Acceso y organización (técnico)](tecnico/acceso.md#activacion-por-entorno-checklist) y en
  [Entornos y despliegue](deployment.md).
- **Pantallas públicas sin prototipo**: las pantallas de ingreso, recuperación y definición de contraseña se
  construyeron con el sistema de diseño; falta que Producto las valide contra el prototipo. Dueño: Producto.
- **Recorridos E2E con sesión**: los recorridos críticos quedan en la suite de E2E de la app (MSF-499). Dueño:
  responsable de plataforma.

## Detalle técnico vigente (integración de dokploy)

- **Pantalla**: `apps/web/src/pages/login.tsx` (correo, contraseña, «Mantener la sesión iniciada», «¿Olvidaste tu contraseña?»). La lógica vive en `providers/authProvider.ts`.
- **Mensaje genérico**: correo inexistente y contraseña incorrecta devuelven el mismo texto; un suspendido recibe ese mismo texto y su sesión se cierra. Si la consulta de membresía falla, el ingreso también se rechaza (falla cerrado) y se cierra la sesión. Si `bloqueo_acceso_cliente` da error no se puede descartar el bloqueo: se rechaza con el mensaje de servicio, sin contactar a Auth. Si `registrar_fallo_acceso` da error se rechaza con el mensaje genérico. Si Auth responde con red caída, 429 o 5xx se muestra un mensaje de servicio distinto («No pudimos verificar tu ingreso…»), sin contar fallo ni revelar si el correo existe. La preferencia «Mantener la sesión» se fija antes de autenticar (Auth guarda la sesión al responder) y se revierte si el ingreso no prospera.
- **Bloqueo**: 5 fallos por correo bloquean 15 minutos (`public.intentos_acceso`, correo en hash HMAC-SHA256, RLS sin policies; acceso solo por `bloqueo_acceso_cliente`, `registrar_fallo_acceso`, `limpiar_intentos_acceso` y el hook `verificar_intento_acceso`; `bloqueo_acceso_hasta` quedó cerrada a `anon`). El límite nativo de Supabase Auth es por IP y no sirve para esto.
  - **Servidor (MSF-470, T022)**: el Auth Hook `password_verification_attempt` (`supabase/config.toml` → `public.verificar_intento_acceso`, migración `20261014100000`) corre en cada verificación de contraseña de un usuario existente, también en un llamado directo a `/auth/v1/token`. Si el hook falla, GoTrue rechaza el ingreso (falla cerrado). Solo `supabase_auth_admin` puede ejecutarlo.
    - **Decisión**: con el correo bloqueado rechaza SIEMPRE con el mismo mensaje (desde `20270606000000`, el de credenciales inválidas de GoTrue, no uno propio), sea la contraseña válida o no (la respuesta no depende de la contraseña: frena la fuerza bruta y no delata la correcta; los intentos rechazados no suman fallos). Sin bloqueo, una contraseña inválida cuenta el fallo y una válida limpia el contador.
    - **Concurrencia**: el hook toma `pg_advisory_xact_lock` sobre el hash del correo antes de mirar el bloqueo, así que los intentos concurrentes del mismo correo se serializan y no eluden el tope de 5.
    - **Cliente**: `authProvider` consulta `bloqueo_acceso_cliente` antes de contactar a Auth (contador del cliente) y cuenta el fallo con `registrar_fallo_acceso` ante `invalid_credentials`. Ya no consulta ningún bloqueo del hook: el rechazo del servidor llega con el mensaje genérico de credenciales inválidas y la pantalla muestra «Demasiados intentos» solo con el contador del cliente (mismos 5 intentos de la pantalla, así que en el uso normal ambos bloquean a la vez).
    - **Pruebas**: el chequeo estático `pnpm test:auth:hook-bloqueo` ya corre vía `pnpm test`; un paso explícito `- run: pnpm test:auth:hook-bloqueo` en `validate.yml` (T022c) que ya está presente. La prueba de punta a punta (llamados reales a `/auth/v1/token`, incluida la concurrencia de 10 intentos y el reinicio del contador) es `scripts/verificar-hook-bloqueo.e2e.mjs` (`pnpm test:auth:hook-bloqueo:e2e`; NO forma parte de `pnpm test`, requiere el stack local y no corre en el CI, cuyo stack excluye `kong`; un stack local ya levantado debe reiniciarse con `supabase stop && supabase start` para tomar el hook de `config.toml`, o el 6.º intento devuelve token y el e2e falla). `verificar-hook-bloqueo.test.mjs` es solo un chequeo estático de que el URI apunta a una función existente.
    - **Limitaciones**: un usuario sin correo (o con más de 254 caracteres) no tiene contador. El hook solo corre para usuarios existentes, así que un llamado directo a `/token` con un correo inexistente no se bloquea (el cliente sí lo cuenta por RPC).
    - **Enumeración de correos (MSF-478 / MSF-473, migración `20270606000000`; estado PARCIAL)**: antes, tras 5 llamados directos a `/auth/v1/token`, `bloqueo_acceso_hasta(correo)` (ejecutable por `anon`) y `registrar_fallo_acceso(correo)` devolvían un bloqueo solo si el correo existía (el hook cuenta solo usuarios existentes y compartía la fila de contador con el cliente). Ahora: (1) hay DOS contadores en `intentos_acceso`: el del hook (HMAC del correo, solo lo ve el servidor) y el del cliente (HMAC de `cliente` + `chr(1)` + correo); lo que ve `anon` (`bloqueo_acceso_cliente`, `registrar_fallo_acceso`) depende solo de los llamados del propio `anon`; (2) `bloqueo_acceso_hasta` ya no la ejecuta `anon`, `authenticated` ni PUBLIC; (3) el rechazo del hook usa el mensaje de GoTrue para credenciales inválidas. **Cerrado para `anon` por RPC (verificado con pgTAP).** **El camino por `/auth/v1/token` se cerró en el hook y se sostiene por lectura del código de GoTrue v2.196.0 (STG/PRD) y v2.197.0 (DEV), `internal/api/token.go`: el rechazo del hook (`output.Decision == HookRejection`, líneas 165-174) y el usuario inexistente (líneas 110-111) devuelven ambos `NewBadRequestError(ErrorCodeInvalidCredentials, …)`, es decir mismo status 400, mismo `error_code` y mismo `msg` («Invalid login credentials» con el mensaje del hook). PENDIENTE de verificación en vivo** (MSF-1006): `pnpm test:auth:hook-bloqueo:e2e` en DEV antes de promover a STG (crea y borra usuarios con la admin API; lo decide y ejecuta Nicolás). El comentario anterior de `authProvider` y `.specify/bugs/msf-477/test.md` decían que GoTrue respondía con otro código: era una suposición sin evidencia (el propio test.md la deja pendiente de correr el e2e), no un hecho de una versión concreta; en las dos versiones desplegadas el código dice lo contrario. **Decisión tomada (delegada)**: separar contadores en la base; alternativa descartada: un gateway o Edge Function delante de `/token` (infraestructura aparte).
    - **Límites que quedan (MSF-1006)**: (a) el TIEMPO de `/auth/v1/token`: en `token.go` el usuario inexistente sale en la línea 110-111, antes de `user.Authenticate` (verificación del hash), así que un correo inexistente responde más rápido; no se corrige desde el repo. (b) Otras diferencias de GoTrue por existencia: un usuario baneado responde `user_banned` y uno con correo sin confirmar `email_not_confirmed` (solo con contraseña correcta). (c) `/auth/v1/otp` con `create_user: false` responde 422 `otp_disabled` para un correo inexistente y 200 para uno existente (`otp.go`, `shouldCreateUser`; verificado en GoTrue v2.196.0 y v2.197.0): oráculo propio de GoTrue, ajeno a este cambio y no cerrable desde el repo (MSF-1006). (d) Verificación en vivo pendiente (arriba): hasta correr el e2e en DEV, MSF-478 y MSF-473 NO pasan a Finalizada (siguen PARCIAL).
    - **Soporte: titular bloqueado solo por el hook**: quien recibe 5 intentos directos a la API ve «credenciales incorrectas» 15 minutos, aun con la contraseña correcta, y la pantalla no lo explica (no hay «Demasiados intentos» para ese caso). No existe una función de administración para levantar el bloqueo; con acceso al motor, como `postgres`, hay DOS contadores por correo y cada uno se borra por separado: el del hook (bloquea el ingreso real; basta con este si el titular solo recibió intentos directos a la API) con `delete from public.intentos_acceso where correo_hash = private.hash_correo_acceso('<correo en minúsculas>');`, y el del cliente (el «Demasiados intentos» de la pantalla; hace falta además si el titular también falló en la pantalla) con `delete from public.intentos_acceso where correo_hash = private.hash_correo_acceso_cliente('<correo en minúsculas>');`. Si se borra solo el del hook, `bloqueo_acceso_cliente` puede seguir devolviendo fecha y la pantalla seguirá mostrando el bloqueo. Se propone una función de soporte en MSF-1006. El bloqueo vence solo a los 15 minutos.
    - **Despliegue**: desplegar la web y la migración juntas. Un bundle web viejo que llame `bloqueo_acceso_hasta` falla cerrado (permiso denegado, mensaje técnico) hasta recargar la página.
  - **Activación por entorno (checklist)**: `config.toml` solo rige en local. En los entornos self-hosted (STG y PROD; la constitución descarta Supabase Cloud) la migración NO activa el hook: hay que habilitarlo en la configuración de GoTrue del entorno (`GOTRUE_HOOK_PASSWORD_VERIFICATION_ATTEMPT_ENABLED=true`, `GOTRUE_HOOK_PASSWORD_VERIFICATION_ATTEMPT_URI=pg-functions://postgres/public/verificar_intento_acceso`) y reiniciar auth, o por Studio → Authentication → Hooks si el despliegue lo expone. Verificación tras cada deploy: (1) `select decrypted_secret is not null from vault.decrypted_secrets where name = 'acceso_hmac'` devuelve `true`; (2) `select has_function_privilege('supabase_auth_admin', 'public.verificar_intento_acceso(jsonb)', 'execute')` devuelve `true`; (3) con un usuario de prueba, 5 llamados a `POST /auth/v1/token?grant_type=password` con contraseña incorrecta y un 6.º con la correcta deben responder un rechazo (no un token; desde `20270606000000` con el cuerpo de credenciales inválidas, idéntico al de un correo inexistente). Si el 6.º devuelve sesión, el hook no está activo. **Paso previo a promover de DEV a STG (migración `20270606000000`)**: correr `pnpm test:auth:hook-bloqueo:e2e` contra el DEV (compara status, `error_code` y cuerpo del rechazo del hook con los de un correo inexistente; crea y borra usuarios con la admin API, así que lo ejecuta quien administra DEV) y pegar la salida en MSF-1006. Ver también `docs/deployment.md`. **Estado (2026-10-15): activado y verificado en STG y PROD** (GoTrue con `GOTRUE_HOOK_PASSWORD_VERIFICATION_ATTEMPT_*`; checklist 1-3 OK; el 6.º intento correcto tras 5 fallos devuelve «Demasiados intentos…»). La activación se persiste en el `supabase/config.toml` del workdir del Supabase CLI de cada entorno (`/root/supabase-{stg,prd}`).
  - **Contadores separados (antes «doble conteo»)**: el cliente cuenta en su propio contador (`registrar_fallo_acceso`, también para correos inexistentes) y el hook en el suyo, así que ya no hay ventana de 10 s ni riesgo de contar dos veces el mismo intento (`ultimo_fallo_servidor` queda sin uso para el cliente). Si el hook está apagado (Cloud sin activar) rige solo el contador del cliente.
  - **HMAC**: el hash usa la clave `acceso_hmac` de Vault, generada al azar por la migración en cada entorno (nunca en Git). Si falta, la función falla en vez de volver a un hash sin clave. Al restaurar un backup o clonar un entorno hay que verificar que `acceso_hmac` exista en Vault (si falta, el hook y el login fallan cerrados). **Rotación**: rotar `acceso_hmac` equivale a poner todos los contadores a cero (los hashes viejos quedan huérfanos y se purgan solos): crear el secreto nuevo con `vault.update_secret` y, si se quiere limpiar de inmediato, `delete from public.intentos_acceso`. Tras un restore sin Vault, recrear el secreto con `vault.create_secret(encode(extensions.gen_random_bytes(32), 'hex'), 'acceso_hmac')`. **Costo**: cada llamada descifra la clave de Vault (también las RPC abiertas a `anon`); es una lectura puntual y no se cachea por transacción para no dejar la clave en un setting de sesión. **Rol de migración**: `scripts/migrar-supabase-cloud.mjs` debe correr con el rol `postgres` (o uno con acceso a `vault.secrets`) y Vault habilitado; si no, la migración aborta de entrada con un mensaje claro (la verificación de Vault va antes de cualquier cambio de esquema o datos). Los contadores previos (sha256) no se pueden pasar a HMAC (el hash no se revierte) y se pierden: efecto conocido, un correo bloqueado al momento del deploy recupera el acceso de inmediato y el conteo parte de cero.
  - **Purga**: `private.purgar_intentos_acceso` corre en cada fallo y en cada intento del hook (válido o no), así que no depende de que alguien falle un ingreso. Hasta 100 filas por llamada, con `skip locked`.
  - **Limitaciones**: `registrar_fallo_acceso` sigue abierta a `anon`: cualquiera puede llevar a 5 el contador del CLIENTE de otro correo y bloquearle 15 minutos el ingreso desde la pantalla (riesgo aceptado, FR-003; ya no bloquea el ingreso real, que lo decide el contador del hook). `bloqueo_acceso_cliente` y `registrar_fallo_acceso` (plpgsql, con return temprano) ignoran, sin hashear, correos nulos, vacíos o de más de 254 caracteres.
- **Estado de membresía**: `usuarios_organizacion.estado` (`activo` | `suspendido`). `private.organizacion_id()` y `private.puede_escribir()` (migración `20261012140100`) y `private.puede_gestionar_membresias()`, `private.es_administrador_de()`, `private.rol_id()` y `private.puede_gestionar_reportes()` (migración `20261012140300`) excluyen a los suspendidos, así que pierden acceso a datos y privilegios de administración aunque conserven un token. Reversión: restaurar cada función a su definición original (indicadas en el encabezado de cada migración) y eliminar la columna en un PR posterior.
- **Mantener la sesión iniciada**: con la casilla, la sesión se guarda en `localStorage`; sin ella, en `sessionStorage` (`lib/supabase.ts`). El vencimiento por inactividad de 12 h lo aplica el cliente (`lib/vencimientoSesion.ts`, F-ACC-03) y el tope duro de 30 días el servidor (`[auth.sessions] timebox` en `supabase/config.toml`); en el panel el cierre lleva a `/login`. En la tienda pública la casilla no existe (el ingreso es `/ingresar`, sin la opción) y la regla de inactividad tampoco se aplica: su sesión termina por salida explícita o por el tope de 30 días (MSF-740). Limitación de diseño: hay una sola clave de storage compartida por todas las pestañas del navegador, así que un ingreso nuevo con otra preferencia (p. ej. sin casilla) reemplaza la sesión guardada por otra pestaña; la marca solo decide dónde se guardan los ingresos nuevos.
- **Superficie de `anon`**: el `USAGE` sobre `public` de `anon` existe solo para las RPC de acceso. La migración `20261013120001` revoca EXECUTE a `public` y `anon` sobre el resto de las funciones de `public` (conservando el acceso de los demás roles) y un test pgTAP falla si `anon` ejecuta cualquier otra función. Una función nueva que deba ser anónima tiene que sumarse de forma explícita a ese test. La migración `20261013130000` además quita a `anon` los privilegios por defecto de las tablas, secuencias y funciones que `postgres` y `supabase_admin` creen después en `public`. No revoca EXECUTE a `PUBLIC` en los privilegios por defecto: eso no admite `in schema`, rige en todos los esquemas y rompería funciones de extensiones, `private` o `dominio`. Por eso una función nueva en `public` puede nacer ejecutable por `anon` vía `PUBLIC`: toda función nueva debe llevar `revoke execute ... from public, anon` y el test pgTAP falla si `anon` ejecuta algo fuera de las RPC de acceso. Si el rol que migra no es miembro de `supabase_admin`, esas sentencias se omiten con un `raise notice` y local y producción pueden diferir: en ese caso hay que aplicarlas a mano con ese rol.
- **Privilegios de tabla de `anon` y `authenticated` (endurecimiento de 2026-11-13)**: la migración `20270304100000_endurecer_privilegios_anon_y_plataforma_ia` quita a `anon` TODO privilegio sobre las tablas y secuencias de `public` y `dominio` (las tablas anteriores a `20261013130000` conservaban `TRUNCATE`, `REFERENCES` y `TRIGGER`, que Supabase otorga por defecto y las migraciones posteriores no habían retirado: no se explotan por la API, pero `TRUNCATE` no pasa por RLS), deja los privilegios por defecto del rol de las migraciones sin nada para `anon`, y quita a `authenticated` `TRUNCATE`, `REFERENCES` y `TRIGGER` y la escritura directa de `fuentes_chat_ia`, `fuentes_mcp`, `capacidades_mcp` y `acciones_mcp` (las pantallas solo las leen; las escriben las RPC `security definer` y el service_role). El pgTAP `privilegios_anon_endurecidos` falla si reaparece algo. La migración `20270507600000` cierra el hueco de las tablas NUEVAS: quita `TRUNCATE`, `REFERENCES` y `TRIGGER` (y `MAINTAIN` en PG 17+) de los privilegios por defecto de `postgres` en `public` para `authenticated` (no toca los DML por defecto ni a `service_role`); el pgTAP `acl_por_defecto_authenticated` crea una tabla nueva y lo comprueba. La lista cerrada de funciones de `anon` en `publico` y el `search_path` fijo de toda función `security definer` los vigila `lote42_superficie_global_seguridad`.
- **Grants de `20261013120001`**: se limitan a `authenticated`, `service_role` y los roles administrativos de Supabase (`supabase_auth_admin`, `supabase_storage_admin`, `supabase_functions_admin`, `dashboard_user`); un rol de login propio de la instalación que dependiera de `PUBLIC` necesita un grant explícito. Regla para el equipo: toda RPC nueva lleva `grant execute ... to authenticated` explícito (ver `CLAUDE.md`).
- **Sesión previa al deploy**: `migrarSesionLegacy` (`lib/supabase.ts`) fija la marca «mantener sesión» si hay una sesión de Supabase en `localStorage` sin marca, para que el refresh no la mueva a `sessionStorage`.
- **RPC del interés por WhatsApp (MSF-226, F-CON-02; interna desde MSF-657)**: `publico.registrar_interes_whatsapp(host, producto_id)` fue ejecutable por `anon` y `authenticated`; **desde `20270507150100` (MSF-657) solo la ejecuta `service_role`**, porque insertaba sin cuota ni idempotencia y la app no la usa (la tienda llama `registrar_consulta_whatsapp`). Vive en el esquema `publico` (no en `public`), así que **no** entra a la lista de RPC de `public` permitidas a `anon` de arriba: esa lista sigue siendo `bloqueo_acceso_cliente` y `registrar_fallo_acceso`. La empresa sale solo del dominio (`dominio.tiendas`), no guarda datos personales y responde el mismo `P0002` para dominio desconocido y empresa desactivada. `anon` no tiene privilegios sobre `dominio.intereses_whatsapp` ni sobre la vista `public.interes_whatsapp_por_producto` (RLS por organización y empresa accesible, sección `consultas` ≥ lectura; sin insert, update ni delete desde la app). Reversión: migración posterior que elimine la vista, la función y la tabla, en ese orden (exportar antes los datos). Contrato completo en `specs/20261024-140000-consultas-seguimiento-y-whatsapp/contracts/consultas-seguimiento.md`; la guía `docs/consultas.md` documenta el interés por WhatsApp. La migración `20261214100000` es re-aplicable: `create table if not exists` y `drop policy if exists` antes de `create policy`.
- **E2E de acceso (MSF-119, T020)**: `scripts/e2e-acceso.e2e.mjs` (`pnpm test:acceso:e2e`) maneja la web real con Playwright (`playwright-core` 1.61.0, misma versión que el servidor de `infra/playwright`) contra el stack local: ingreso con contraseña errónea (no entra), ingreso correcto, «Cerrar sesión» (vuelve a `/login` y una ruta protegida redirige), recuperación (aviso neutro, enlace de recuperación generado por la Admin API para no depender de un correo real, redefinición de contraseña, la anterior deja de servir y el enlace no se reutiliza). Requiere `pnpm dev:supabase`, `pnpm dev:refine` y `pnpm dev:playwright` (o `PLAYWRIGHT_WS_ENDPOINT=local` para un Chromium propio); falla si algo no responde y NO forma parte de `pnpm test` ni corre en el CI.

## Cuenta web del cliente en la tienda (F-CLI-06, MSF-428)

El cliente con cuenta web (F-CLI-05) ingresa y recupera su contraseña **en el dominio de su tienda**, no en el panel. Es un usuario de Auth sin fila en `usuarios_organizacion`; usa el mismo Auth, las mismas plantillas de correo y el mismo bloqueo por intentos que el panel.

- **Rutas de la tienda** (`apps/web/src/pages/tienda-publica/rutas/`): `/ingresar`, `/definir-contrasena` y `/recuperar-contrasena`; el encabezado muestra «Ingresar» o «Salir» (`layout/AccesoCliente.tsx`, `hooks/useSesionCliente.ts`). Lógica en `apps/web/src/lib/tiendaCuenta.ts`.
- **Quién entra**: tras `signInWithPassword` se consulta `publico.acceso_cliente_por_dominio(host)`; solo `activa` entra. Credenciales incorrectas, cuenta suspendida, sin cuenta en esa tienda o no habilitada muestran el **mismo** mensaje («Correo o contraseña incorrectos.») y cierran cualquier sesión abierta. La suspensión rige al instante: el estado se consulta en cada carga de la tienda y una sesión que ya no es `activa` se cierra.
- **Bloqueo por intentos (FR-025)**: `ingresarCliente` usa el mismo flujo que el panel (`bloqueo_acceso_cliente` antes de contactar a Auth, `registrar_fallo_acceso` ante `invalid_credentials`, falla cerrado) y el Auth Hook `password_verification_attempt` rige por el correo de `auth.users`, así que alcanza a la cuenta web sin cambios. `scripts/verificar-hook-bloqueo.test.mjs` falla si el hook se condiciona a membresía o a cuenta web.
- **Recuperación (FR-023)**: Edge Function anónima `recuperar-clave-cliente` (`{ host, correo }`). Responde **siempre** `{ ok: true }`; solo envía el correo de Auth si `public.cuenta_cliente_para_recuperar(host, correo)` (solo `service_role`) encuentra una cuenta **activa** del cliente, habilitado y no archivado, en la tienda de ese host. La redirección usa el dominio guardado de la tienda, nunca el `host` recibido. Fallos de consulta o envío solo se registran en el log. La consulta y el envío corren en segundo plano (`EdgeRuntime.waitUntil`): se responde al instante exista o no la cuenta, sin filtrar por tiempo. Límite propio de mejor esfuerzo (por instancia): 3 envíos por correo y tienda cada 10 minutos (la clave usa el dominio y el correo guardados, no el `host` recibido, así que variar el puerto no lo esquiva; al llenarse el mapa se podan las entradas vencidas y la más antigua, sin reiniciar los contadores), el exceso se descarta con la misma respuesta y queda una línea en el log (sin mensajes crudos); el tope global de correos lo sigue poniendo Auth (`[auth.rate_limit]`), sin límite por IP. **Límite conocido (MSF-731, decisión consciente):** quien conoce el correo de un cliente puede gastar los 3 envíos y el cuarto pedido legítimo se descarta hasta 10 minutos; contar también por IP no lo evita (otra IP, cabecera falsificable, contador por instancia) y subir el tope reabriría la inundación de correos, así que no se cambió el comportamiento (ver pendientes en `funciones-edge-endurecimiento.md`).
- **Definir contraseña (FR-022)**: solo se habilita si la página se abrió desde un enlace de Auth (`lib/enlaceAuth.ts` lo detecta al cargar —`access_token`, `type=recovery|invite`, `code` o `token_hash`— y lo recuerda en `sessionStorage`; se olvida al definir la contraseña, en un ingreso exitoso y al cerrar sesión); una sesión abierta sin enlace muestra «El enlace venció…» y no permite cambiar la contraseña. Los cierres de sesión del ingreso usan `signOut({ scope: 'local' })` para no cerrar sesiones de la misma cuenta en el panel u otra tienda.
- **Redirecciones permitidas (FR-024)**: el correo vuelve a `<protocolo>://<dominio-de-la-tienda>/definir-contrasena`, y Auth solo redirige a URLs de su lista exacta.
  - Local: `supabase/config.toml` → `additional_redirect_urls` incluye `mundojc.localhost` y `sanjavucho.localhost` (con y sin `:4300`); `apps/web/src/lib/configAuth.test.ts` lo verifica contra el seed.
  - STG/PROD self-hosted (no se usa `config.toml`): al **dar de alta el dominio de una tienda** hay que sumar `https://<dominio>/definir-contrasena` a `GOTRUE_URI_ALLOW_LIST` del servicio Auth (lista separada por comas; admite comodines, p. ej. `https://*.ejemplo.com/definir-contrasena`) y reiniciar Auth. Sin ese paso el enlace cae en `site_url` (el panel) y el cliente no puede definir su contraseña.
- **Vencimiento en la tienda (MSF-740)**: las 12 h de inactividad son una regla del **panel** y la tienda pública **no** las hereda: el control no se instala en un host de tienda (`lib/arranqueSesion.ts`). La sesión de un cliente con cuenta web termina solo por salida explícita («Salir» de la tienda, cierre local: `salirCliente`, scope local; no revoca en otros dispositivos) o por el tope de 30 días del servidor (`[auth.sessions] timebox`). El visitante anónimo no ve cierre de sesión ni redirección, y la tienda nunca manda a `/login` (no lo tiene: su ingreso es `/ingresar`). Antes (MSF-673, MSF-700) la tienda heredaba la ventana de 12 h: el primer clic del visitante que volvía tras 12 h cerraba su sesión local y lo mandaba a `/`.
- **Pruebas**: Vitest (`tiendaCuenta.test.ts`, `rutas/{ingresar,definir-contrasena,recuperar-contrasena}.test.tsx` con axe), `pnpm test:edge:recuperar-clave-cliente`, pgTAP `cuenta_cliente_para_recuperar.test.sql` y E2E `apps/web/e2e/cuenta-web-cliente.e2e.ts` (ver `docs/e2e-app.md`).
- **Cuentas web fuera del panel (F-CLI-05, MSF-237)**: la cuenta web nace de `invitar-cliente` (Edge Function) y **nunca** recibe fila en `usuarios_organizacion`; si ese correo ya es de un usuario del panel la invitación se rechaza con un mensaje genérico (D5). El panel sigue exigiendo membresía, así que un cliente que entre por el login del panel queda sin organización y sin acceso (pgTAP `cuentas_cliente.test.sql`). `enable_signup = false` se conserva: no hay auto-registro (D2).
- **STG/PROD**: además de `GOTRUE_URI_ALLOW_LIST` por cada dominio de tienda (arriba), la Edge Function `invitar-cliente` envía el enlace con la redirección al dominio guardado de la tienda; sin esa entrada el cliente cae en el panel.
  - **Esquema del enlace (MSF-726)**: el enlace sale siempre en `https://`. `http://` solo si la función tiene `ALLOW_HTTP_REDIRECT=true`, que se define **únicamente en desarrollo local** (`supabase/functions/.env`; la plantilla `supabase/functions/.env.example` la trae en `true`). **No definir `ALLOW_HTTP_REDIRECT` en STG/PRD.** El host de `SUPABASE_URL` no decide el esquema: en esos entornos vale `http://kong:8000` (el gateway interno de Docker) y antes se tomaba por «local», así que los enlaces salían en claro. La regla vive en `supabase/functions/_shared/protocolo.ts` y la usan `invitar-cliente` y `recuperar-clave-cliente` por igual.

## Removidos y cuentas sin membresía (MSF-692)

- Al remover a un miembro, el trigger `cortar_sesiones_miembro_removido` (migración `20270201200101`) borra sus `auth.sessions`, igual que suspender.
- `authProvider.login` y `check` exigen membresía no suspendida o ser superadmin; si no, cierran la sesión y rechazan (mensaje genérico). `login` falla cerrado ante un error de consulta; `check` no expulsa por una caída y reutiliza un veredicto «permitido» 60 s.
- Una cuenta de cliente de la tienda sin membresía tampoco entra al panel. La contención de datos sigue siendo RLS.

## Cupo por cuenta del acceso a la tienda (MSF-1001)

`publico.acceso_cliente_por_dominio` toma un cupo de 240 llamadas por minuto y cuenta de Auth; superado responde `{estado: limite}` y `consultarAcceso` lo trata como un fallo reintentable: al ingresar se cierra la sesión recién abierta (como ante cualquier fallo de verificación) y se muestra «No pudimos verificar tu acceso»; una sesión ya activa en la tienda NO se cierra. Detalle en [Revisión de seguridad de la tienda](seguridad-tienda-compra-y-cuentas.md).

> **Lote 106 (MSF-1002):** los módulos de la tienda que este documento describe usan ahora `lib/supabaseTienda.ts` en lugar de `lib/supabase.ts`: un visitante sin sesión resuelve las RPC anónimas y la firma de imágenes con `fetch` directo, y el cliente real de supabase-js se carga solo con sesión o enlace de Auth. El comportamiento y los contratos no cambian; ver [Tienda en celular](tienda-movil.md).
