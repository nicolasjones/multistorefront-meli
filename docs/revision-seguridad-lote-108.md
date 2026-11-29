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
  - supabase/tests/database/lote42_superficie_global_seguridad.test.sql
  - supabase/tests/database/seguridad_global_higiene_base.test.sql
  - infra/superset/asegurar_cuenta_admin.py
  - infra/superset/crear_cuenta_servicio_guest_token.py
  - infra/superset/asegurar_cuentas.test.py
  - infra/superset/verificar-csv-exportado.mjs
  - infra/superset/compose.yaml
  - apps/web/src/components/ReporteEmbebido.tsx
  - .github/workflows/deploy-infraestructura-vps.yml
---

# Revisión de seguridad integral del lote 108 (MSF-865, MSF-866, MSF-872, MSF-653, MSF-649, MSF-705)

Alcance: RLS y superficie de `anon`/`authenticated` (lote L01, MSF-865), credenciales por defecto (lote L02, MSF-866, MSF-649, MSF-705, MSF-653) y Superset (lote L08, MSF-872). Metodología: para cada ítem se buscó primero en `origin/dokploy` qué ya estaba resuelto (con la migración y el test que lo prueban) y se implementó solo lo que faltaba. Los ítems de infraestructura de servidor (firewall, rotación de secretos, SMTP real) son ejecución sobre servidores y quedan como código, runbook y chequeo en el PR #1238 (lote 99), que este lote **no duplica**.

## Resultado

Sin hallazgos bloqueantes abiertos en el código. Quedan pasos que solo puede ejecutar una persona con acceso a los servidores (sección «Pasos que no se ejecutaron»).

## Estado por ítem

| Ítem | Estado en el repo | Evidencia |
|---|---|---|
| MSF-652 `activar_version_documento` sin validar organización | Ya resuelto antes del lote | `20270507150000_activar_version_documento_valida_organizacion.sql` |
| MSF-653 `crear_consulta_publica` ejecutable por anon en DEV | Cubierto por #1238 (migración `20270517000000`, función reaplicable y pgTAP). Este lote **no** repite la migración | `lote42_superficie_global_seguridad.test.sql` ya falla si anon ejecuta una RPC fuera de la lista cerrada |
| MSF-657 `registrar_interes_whatsapp` abierta a anon | Ya resuelto: solo interna | `20270507150100_registrar_interes_whatsapp_solo_interna.sql` |
| MSF-669 pruebas globales (superficie de anon, `search_path`, `rollback`) | Ya resuelto | `seguridad_global_higiene_base.test.sql` (superficie, `search_path` de los SECURITY DEFINER) y `precios_cotizacion_conversion.test.sql` ya cierra con `rollback` |
| MSF-670 TRUNCATE/TRIGGER/REFERENCES y pgvector en `public` | Los privilegios de tablas ya estaban resueltos; **este lote** cierra la parte de pgvector | `20270304100000` (anon sin nada), `20270507600000` (default ACL de `authenticated`), `20270522000000` + `lote108_vector_sin_execute_anon.test.sql` (118 rutinas de `vector`, medidas antes de la migración) |
| MSF-737 RLS de comprobantes/RMA por nivel de Ventas en cada empresa | Ya resuelto | `20270507270000_ventas_lectura_por_empresa_una_vez.sql`, `lote42_rls_ventas_nivel_por_empresa.test.sql` |
| MSF-649 JWT y contraseña por defecto | Cubierto por #1238 (generador de secretos, detector de valores por defecto en el preflight, runbook de rotación). Rotar en DEV/STG/PRD es del servidor | `docs/endurecimiento-infra.md` (en #1238) |
| MSF-705 Kestra/Superset/Nango con credenciales por defecto | Cubierto por #1238 (`${VAR:?}` en el overlay estricto y guard `verificar-compose-credenciales`). El overlay de Superset ya existía | `infra/superset/compose.estricto.yaml` |
| MSF-648 / MSF-650 puertos e Inbucket públicos | Cubierto por #1238 (firewall `DOCKER-USER`, guard de puertos) | `docs/endurecimiento-infra.md` (en #1238) |
| MSF-678 guest token estático | Ya renovaba el token; **este lote** arregla el intervalo colgado | `ReporteEmbebido.tsx`, prueba «no deja un intervalo de re-chequeo colgado» |
| MSF-713 importador y rotación de credenciales de Superset | El importador ya fallaba sin variables; **este lote** cierra el resto (ver abajo) | `asegurar_cuentas.test.py`, `deploy-infraestructura-vps.yml` |
| MSF-761 verificación del CSV de Superset | **Este lote** reemplaza el paso manual por un chequeo de código y diagnostica el CI | `verificar-csv-exportado.mjs`, más abajo |

## Cambios de este lote

### Superficie de `vector` en `public` (MSF-670)

`anon` ejecutaba 118 rutinas de la extensión `vector` como `/rpc/...` por el EXECUTE de PUBLIC. La migración `20270522000000` revoca EXECUTE a PUBLIC y `anon` sobre cada rutina que pertenece a la extensión y lo concede a `authenticated` y `service_role`; se aplicó dos veces sobre una base con la extensión y el recuento de rutinas ejecutables por anon pasó de 118 a 0. Es reaplicable y omite con un aviso una rutina de la que el rol no sea dueño.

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

`pnpm superset:verificar-csv <archivo.csv> [--control "=1+1"]` comprueba los bytes `EF BB BF` y que una celda de control con `=`, `+`, `-` o `@` salga con `'` delante; falla si la celda de control no aparece (no se afirma nada sin ella). La persona solo descarga el CSV de un tablero embebido de un Superset real que muestre un cliente llamado `=1+1`: ver `docs/operar-superset.md`. El chequeo automático se probó con CSV sintéticos, no contra `apache/superset:6.1.0`.

**Diagnóstico del CI del PR #648 (punto 3 de MSF-761):** GitHub no dispara los workflows de `pull_request` mientras el PR tiene conflicto de fusión con su base, porque el evento corre sobre el commit de fusión provisional y, si no existe, no hay nada que construir. El commit `8691c02e` fue empujado con el PR en conflicto con `dokploy`, de ahí que no tenga corrida; no es un defecto de los workflows (sus disparadores no filtran rutas). Qué hacer: integrar la base en la rama del PR y empujar de nuevo. No es reproducible desde el repo; es el comportamiento documentado de GitHub.

## Pasos que no se ejecutaron (solo en el repo)

Nada de lo siguiente se ejecutó desde el repo; requiere a una persona con acceso:

1. Mergear #1238 y seguir su runbook (aplicar la migración de ACL en el DEV, firewall, rotación de secretos, variables de `VPS_DEPLOY_ENV`).
2. Tras desplegar este lote, rotar `SUPERSET_ADMIN_PASSWORD` y `SUPERSET_GUEST_TOKEN_PASSWORD` **junto con** el valor de la Edge Function y correr `superset-init` (el compose ya alinea las contraseñas).
3. Descargar un CSV desde un Superset real y correr `pnpm superset:verificar-csv` (MSF-761, punto 1 y 2).
4. En el DEV, comprobar que la migración `20270522000000` quedó aplicada de verdad (la deriva «aplicada-manual» de MSF-653 ya ocurrió una vez): `select count(*) from pg_proc p join pg_depend d on d.objid = p.oid and d.deptype = 'e' where has_function_privilege('anon', p.oid, 'execute') and d.refobjid = (select oid from pg_extension where extname = 'vector')` debe dar 0.

## Revisión de superficies

| Superficie | Control | Verificación |
|---|---|---|
| Rutinas de `vector` en `public` | Sin EXECUTE para PUBLIC ni `anon`; `authenticated` y `service_role` conservan | `lote108_vector_sin_execute_anon.test.sql` |
| Cuenta administradora y de servicio de Superset | Contraseña alineada con el entorno en cada init; falla cerrada si no se puede crear | `asegurar_cuentas.test.py` |
| Deploy de infraestructura | Sin `SUPERSET_URL` el deploy falla; no omite en verde | `deploy-infraestructura-vps.yml` |
| Guest token del tablero | Renovación pidiendo un token nuevo a `emitir-acceso-reporte` (que revalida el acceso); sin intervalo huérfano | `ReporteEmbebido.test.tsx` |
