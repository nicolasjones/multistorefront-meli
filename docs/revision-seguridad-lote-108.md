---
owner: tecnico
sources:
  - supabase/migrations/20270507150000_activar_version_documento_valida_organizacion.sql
  - supabase/migrations/20270507150100_registrar_interes_whatsapp_solo_interna.sql
  - supabase/migrations/20270507000300_rls_empresas_rma_comprobantes.sql
  - supabase/migrations/20270507270000_ventas_lectura_por_empresa_una_vez.sql
  - supabase/migrations/20270304100000_endurecer_privilegios_anon_y_plataforma_ia.sql
  - supabase/migrations/20270507600000_acl_por_defecto_authenticated_sin_truncate_references_trigger.sql
  - supabase/migrations/20270522000000_extension_vector_sin_execute_anon.sql
  - supabase/tests/database/lote108_vector_sin_execute_anon.test.sql
  - supabase/verificacion/lab_vector_supabase_admin.sh
  - supabase/tests/database/lote42_superficie_global_seguridad.test.sql
  - supabase/tests/database/seguridad_global_higiene_base.test.sql
  - infra/superset/asegurar_cuenta_admin.py
  - infra/superset/crear_cuenta_servicio_guest_token.py
  - infra/superset/asegurar_cuentas.test.py
  - infra/superset/verificar-csv-superset.mjs
  - infra/superset/compose.yaml
  - apps/web/src/components/ReporteEmbebido.tsx
  - .github/workflows/deploy-infraestructura-vps.yml
---

# Revisión de seguridad integral del lote 108 (MSF-865, MSF-866, MSF-872, MSF-653, MSF-649, MSF-705)

Alcance: RLS y superficie de `anon`/`authenticated` (lote L01, MSF-865), credenciales por defecto (lote L02, MSF-866, MSF-649, MSF-705, MSF-653) y Superset (lote L08, MSF-872). Metodología: para cada ítem se buscó primero en `origin/dokploy` qué ya estaba resuelto (con la migración y el test que lo prueban) y se implementó solo lo que faltaba. Los ítems de infraestructura de servidor (firewall, rotación de secretos, SMTP real) son ejecución sobre servidores y quedan como código, runbook y chequeo en #1250 (lote 99, rama `feat/lote-99-infra-y-endurecimiento-v3`, sin mergear; sustituye a #1238, cerrado), que este lote **no duplica**.

## Resultado

**Nada de lo de infraestructura ni de pgvector está aplicado en ningún entorno.** En el código no hay hallazgos bloqueantes abiertos tras la revisión de QA y Código+Seguridad de este PR (corregidos en esta rama); quedan pasos que solo puede ejecutar una persona con acceso a los servidores (sección «Pasos que no se ejecutaron»).

## Estado por ítem

| Ítem | Estado en el repo | Evidencia |
|---|---|---|
| MSF-652 `activar_version_documento` sin validar organización | Ya resuelto antes del lote | `20270507150000_activar_version_documento_valida_organizacion.sql` |
| MSF-653 `crear_consulta_publica` ejecutable por anon en DEV | **Pendiente de #1250** (rama `feat/lote-99-infra-y-endurecimiento-v3`, sin mergear; sustituye a #1238, cerrado): migración de reafirmación de ACL, función reaplicable y pgTAP. Este lote **no** repite la migración y hoy el DEV sigue con el síntoma | `lote42_superficie_global_seguridad.test.sql` ya falla si anon ejecuta una RPC fuera de la lista cerrada |
| MSF-657 `registrar_interes_whatsapp` abierta a anon | Ya resuelto: solo interna | `20270507150100_registrar_interes_whatsapp_solo_interna.sql` |
| MSF-669 pruebas globales (superficie de anon, `search_path`, `rollback`) | Ya resuelto | `seguridad_global_higiene_base.test.sql` (superficie, `search_path` de los SECURITY DEFINER) y `precios_cotizacion_conversion.test.sql` ya cierra con `rollback` |
| MSF-670 TRUNCATE/TRIGGER/REFERENCES y pgvector en `public` | Los privilegios de tablas ya estaban resueltos; **este lote** deja la parte de pgvector lista, pero **PARCIAL**: solo la puede aplicar `supabase_admin` (ver abajo) | `20270304100000` (anon sin nada), `20270507600000` (default ACL de `authenticated`), `20270522000000` + `lote108_vector_sin_execute_anon.test.sql` (118 rutinas de `vector`, medidas antes de la migración) |
| MSF-737 RLS de comprobantes/RMA por nivel de Ventas en cada empresa | Ya resuelto | `20270507270000_ventas_lectura_por_empresa_una_vez.sql`, `lote42_rls_ventas_nivel_por_empresa.test.sql` |
| MSF-649 JWT y contraseña por defecto | **Pendiente de #1250** (generador de secretos, detector de valores por defecto en el preflight, runbook de rotación): esos archivos no existen en este SHA. Rotar en DEV/STG/PRD es del servidor | `docs/endurecimiento-infra.md` (solo en #1250) |
| MSF-705 Kestra/Superset/Nango con credenciales por defecto | **Pendiente de #1250** (guard `verificar-compose-credenciales` y credenciales de Kestra/Nango en el overlay estricto). El overlay estricto de Superset ya existía en este SHA | `infra/superset/compose.estricto.yaml` |
| MSF-648 / MSF-650 puertos e Inbucket públicos | **Pendiente de #1250** (firewall `DOCKER-USER`, guard de puertos) | `docs/endurecimiento-infra.md` (solo en #1250) |
| MSF-678 guest token estático | Ya renovaba el token; **este lote** arregla el intervalo colgado | `ReporteEmbebido.tsx`, prueba «no deja un intervalo de re-chequeo colgado» |
| MSF-713 importador y rotación de credenciales de Superset | El importador ya fallaba sin variables; **este lote** cierra el resto (ver abajo) | `asegurar_cuentas.test.py`, `deploy-infraestructura-vps.yml` |
| MSF-761 verificación del CSV de Superset | El verificador de código ya está en dokploy (`verificar-csv-superset.mjs`, commit cdeee3d2f); **este lote** solo agrega el diagnóstico del CI | más abajo |

## Cambios de este lote

### Superficie de `vector` en `public` (MSF-670)

`anon` ejecutaba 118 rutinas de la extensión `vector` como `/rpc/...` por el EXECUTE de PUBLIC. La migración `20270522000000` revoca EXECUTE a PUBLIC y `anon` sobre cada rutina que pertenece a la extensión y lo concede a `authenticated` y `service_role`; se aplicó dos veces sobre una base con la extensión y en un laboratorio (`supabase/verificacion/lab_vector_supabase_admin.sh`, que reproduce `supabase_admin` dueño y `postgres` no superusuario) el recuento de rutinas ejecutables por anon pasó de 118 a 0 al aplicar con `supabase_admin`; **en ningún entorno real está aplicado todavía**. Es reaplicable.

**Límite descubierto en el CI:** en la imagen de Supabase las 118 rutinas pertenecen a `supabase_admin` y `postgres` (el rol que migra) no es miembro de ese rol; un `REVOKE` sin ser dueño no falla, solo avisa y no cambia nada. Por eso la migración detecta a qué rutinas no llega y emite un `WARNING` en vez de fingir, y el pgTAP salta (con la razón) las dos pruebas de revocación cuando el rol que corre no alcanza al dueño; las exige completas donde sí alcanza (superusuario o `supabase_admin`). Aplicarlo de verdad es un paso de servidor: ver «Pasos que no se ejecutaron».

**Decisión tomada (delegada):** no mover `vector` al esquema `extensions`. Alternativa descartada: hay columnas e índices HNSW de `vector` en tablas de la app y funciones con `search_path = ''` que escriben `public.vector` y `OPERATOR(public.<=>)`; mover el esquema obliga a reescribirlas y un error rompe la búsqueda documental. El efecto de seguridad (anon sin la superficie) es el mismo. Reabrir solo con una ventana de migración.

Límite conocido: una actualización de la extensión (`alter extension vector update`) puede recrear funciones con el EXECUTE por defecto; `lote108_vector_sin_execute_anon.test.sql` falla en ese caso y obliga a repetir la migración.

### Superset: credenciales y rotación (MSF-713)

- `asegurar_cuenta_admin.py` reemplaza `superset fab create-admin ... || true`: crea la cuenta o, si existe, **alinea la contraseña** con `SUPERSET_ADMIN_PASSWORD`; si Superset no puede crearla, el init falla (antes el `|| true` lo ocultaba). Rotar el secret ahora tiene efecto.
- `crear_cuenta_servicio_guest_token.py` también alinea la contraseña de la cuenta de servicio. **Decisión tomada (delegada):** se pisa siempre, porque la alternativa anterior (no pisar) dejaba sin efecto la rotación y hacía caer todos los tableros con 503. Consecuencia operativa: `SUPERSET_GUEST_TOKEN_PASSWORD` de Superset y el de la Edge Function `emitir-acceso-reporte` se rotan **juntos**.
- El deploy de staging ya no omite en verde la importación de dashboards ni el segundo `superset-init` si falta `SUPERSET_URL`: falla, igual que producción.
- `allowed_domains` vacío al crear un embebido: no se hizo fallar al importador. **Decisión tomada (delegada):** lo cierra el `superset-init` posterior a la importación (`configurar_embebido.py` agrega los orígenes de la web), que ahora no se puede omitir. Alternativa descartada: exigir `SUPERSET_EMBED_ALLOWED_DOMAINS` como secret nuevo, que rompería el primer deploy de cada entorno sin aportar más que ese paso.

No verificado contra un Superset real: que `sys.exit(1)` dentro de `superset shell` propague el código de salida y corte el `&&` del compose. Las pruebas usan un Superset simulado (`asegurar_cuentas.test.py`).

### Tablero embebido (MSF-678)

La renovación del guest token ya existía. Faltaba que, si el componente se desmontaba mientras se esperaba al SDK, el `setInterval` de re-chequeo del alto se creaba igual después del cleanup y quedaba colgado: ahora se comprueba `cancelled` antes de crearlo (la prueba nueva falla sin el arreglo).

### CSV de Superset (MSF-761)

El verificador de código (`node infra/superset/verificar-csv-superset.mjs <archivo.csv> --celda "=1+1"`: BOM `EF BB BF` y escape de fórmulas) y el hook del BOM probado por condición ya estaban en dokploy; este lote no los duplica (se había escrito uno equivalente y se descartó al integrar). Lo que sigue pendiente es solo descargar un CSV de un Superset real (`docs/operar-superset.md`).

**Diagnóstico del CI del PR #648 (punto 3 de MSF-761):** GitHub no dispara los workflows de `pull_request` mientras el PR tiene conflicto de fusión con su base, porque el evento corre sobre el commit de fusión provisional y, si no existe, no hay nada que construir. El commit `8691c02e` fue empujado con el PR en conflicto con `dokploy`, de ahí que no tenga corrida; no es un defecto de los workflows (sus disparadores no filtran rutas). Qué hacer: integrar la base en la rama del PR y empujar de nuevo. No es reproducible desde el repo; es el comportamiento documentado de GitHub.

### Corrección tras la revisión de QA y Código+Seguridad

- **Bloqueante (QA):** la primera versión de la migración, aplicada con `supabase_admin`, rompía la búsqueda documental (`permission denied for function cosine_distance` y `... for function vector` para authenticated y service_role), porque `postgres`, dueño de las SECURITY DEFINER, tenía EXECUTE solo vía PUBLIC. Ahora, tras revocar a PUBLIC y anon, concede EXECUTE explícito al dueño de cada rutina, a `postgres`, `authenticated`, `service_role`, los roles de Auth/Storage/orquestación y `worker_*` que existan y a los dueños de funciones de la app (nunca a anon). Prueba: el laboratorio reproducible y las pruebas 6 a 9 del pgTAP (SECURITY DEFINER con `<=>` y `cosine_distance` e insert con cast `::vector(3)` como authenticated y service_role, que corren siempre, también en el CI donde la migración no revoca).
- **Superset falla cerrado:** `superset shell` sale con 0 ante una excepción no capturada, así que los dos scripts van dentro de un `try` que convierte cualquier excepción en `sys.exit(1)` e imprime solo el tipo de una excepción ajena (nunca su texto). Tras crear o alinear la cuenta se inicia sesión con la contraseña del entorno y, si no entra, el init falla.
- **Contraseña vacía o de ejemplo:** vacía corta; la de ejemplo (`change-me*`, `*-local`, `postgres`…) permite crear la cuenta en un Superset local pero no se usa para pisar la contraseña de una cuenta existente. **Decisión tomada (delegada):** no se rechaza la de ejemplo también al crear, para no romper el desarrollo local; en staging y producción el overlay estricto ya exige las variables.
- **Colisión de nombres:** si `SUPERSET_ADMIN_USERNAME` o `SUPERSET_GUEST_TOKEN_USERNAME` coinciden con una cuenta ajena (la marca de las cuentas del script es su nombre «Local Admin» / «Guest Token Service»), el init falla y no se le toca clave ni roles. `add_user` se comprueba en las dos cuentas.
- La migración restaura el rol previo (no el `session_user`) tras actuar como dueño. Una actualización de la extensión recrea funciones con EXECUTE para PUBLIC; se detecta con la prueba 3 del pgTAP donde el rol alcanza al dueño y con la consulta del paso 4.

## Pasos que no se ejecutaron (solo en el repo)

Nada de lo siguiente se ejecutó desde el repo; requiere a una persona con acceso:

1. Mergear #1250 (sustituye a #1238, cerrado) y seguir su runbook (aplicar la migración de ACL en el DEV, firewall, rotación de secretos, variables de `VPS_DEPLOY_ENV`).
2. Tras desplegar este lote, rotar `SUPERSET_ADMIN_PASSWORD` y `SUPERSET_GUEST_TOKEN_PASSWORD` **junto con** el valor de la Edge Function y correr `superset-init` (el compose ya alinea las contraseñas).
3. Descargar un CSV desde un Superset real y correr `node infra/superset/verificar-csv-superset.mjs <archivo.csv> --celda "=1+1"` (MSF-761, punto 1 y 2).
4. **MSF-670 (pgvector)**: correr el mismo archivo de la migración con el rol dueño, en cada entorno (DEV, STG, PRD): `docker exec -i <contenedor-db> psql -U supabase_admin -d postgres -v ON_ERROR_STOP=1 -1 < supabase/migrations/20270522000000_extension_vector_sin_execute_anon.sql` (idempotente). Después comprobar (la deriva «aplicada-manual» de MSF-653 ya ocurrió una vez): `select count(*) from pg_proc p join pg_depend d on d.objid = p.oid and d.deptype = 'e' where has_function_privilege('anon', p.oid, 'execute') and d.refobjid = (select oid from pg_extension where extname = 'vector')` debe dar 0.

## Revisión de superficies

| Superficie | Control | Verificación |
|---|---|---|
| Rutinas de `vector` en `public` | Sin EXECUTE para PUBLIC ni `anon` donde se aplique con el rol dueño; en el pgTAP del CI se salta si el rol no alcanza al dueño; `authenticated` y `service_role` conservan | `lote108_vector_sin_execute_anon.test.sql` |
| Cuenta administradora y de servicio de Superset | Contraseña alineada con el entorno en cada init; falla cerrada si no se puede crear | `asegurar_cuentas.test.py` |
| Deploy de infraestructura | Sin `SUPERSET_URL` el deploy falla; no omite en verde | `deploy-infraestructura-vps.yml` |
| Guest token del tablero | Renovación pidiendo un token nuevo a `emitir-acceso-reporte` (que revalida el acceso); sin intervalo huérfano | `ReporteEmbebido.test.tsx` |
