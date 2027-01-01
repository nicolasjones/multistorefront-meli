---
owner: plataforma
sources:
  - .specify/memory/constitution.md
  - supabase/migrations/20270418000401_clientes_a_dominio.sql
  - supabase/migrations/20270516000400_resumen_semanal_a_dominio.sql
  - docs/tecnico/datos.md
---

# Inventario de tablas en `public` frente al Principio VII (MSF-921)

Auditoría H23 (2026-11-13): «11 tablas de negocio siguen en `public`; la deuda es 10× la de MSF-505». Este
documento la dimensiona con el esquema **vigente** (repetición ordenada de `supabase/migrations`, al 2026-12-30:
**91 tablas en `public`, 120 en `dominio`**; `clientes`, `resumen_semanal_config` y `resumen_semanal_envios` ya se
movieron). No mueve ninguna tabla: cada traslado es su propio cambio con migración y reversión.

## Conclusión

El Principio VII manda a `public` lo **plataforma/transversal** («organizaciones, perfiles, membresías, feature
flags, backups, autenticación, orquestación e integraciones genéricas») y a `dominio` el negocio del producto.
Aplicado tabla por tabla, la lista del hallazgo se parte así:

| Grupo | Tablas | Veredicto |
|---|---|---|
| A. Deuda real (negocio en `public`) | 3 | Mover a `dominio` |
| B. Zona gris (decisión del dueño) | 8 | Quedan en `public` salvo decisión contraria |
| C. Plataforma legítima | el resto (80) | Sin deuda |

La deuda real es de **3 tablas**, no 1 (MSF-505, ya cerrada por MSF-882) ni 11. De la lista del hallazgo, `alertas`,
`alertas_monitoreo`, `api_*`, `capacidades_ejecucion`, `cola_eventos`, `conexiones`,
`conexiones_oauth` y `conversaciones_chat_ia` son **plataforma** (observabilidad, API pública, orquestación,
integraciones, IA transversal) y **no** son deuda; sólo `clientes_empresas` lo es, y la lista «sigue» con otras dos (`clientes_identificadores_externos` y `cuentas_cliente`).

## A. Deuda real: mover a `dominio`

Referencias contadas sobre migraciones (`mig`), pruebas pgTAP (`test`), código de `apps`, `workers`, `supabase/functions`
e `infra` (`cod`); `pol` = políticas RLS.

| Tabla | Por qué es negocio | mig / test / cod / pol | Costo |
|---|---|---|---|
| `clientes_empresas` | Relación cliente↔tienda; su FK ya apunta a `dominio.clientes` | 46 / 33 / 5 / 1 | Medio-alto: muchas migraciones y tests la nombran, y las RPC de Clientes la leen |
| `clientes_identificadores_externos` | Identificadores del cliente en sistemas externos | 12 / 5 / 2 / 3 | Bajo |
| `cuentas_cliente` | Cuentas web de la tienda online | 53 / 30 / 4 / 2 | Alto en pgTAP y funciones (`publico`, tienda); código casi no la toca |

Receta (la de `20270418000401_clientes_a_dominio.sql`, probada con `clientes`, con sus detalles):

1. `alter table public.<t> set schema dominio`: arrastra políticas, disparadores, índices, constraints y privilegios
   (viven en el OID), sin reescribir RLS. Toma `ACCESS EXCLUSIVE` el tiempo de la migración.
2. Recrear las funciones cuyo **cuerpo** nombra `public.<t>` (el cuerpo es texto: si no, falla en runtime, no en la
   migración). El barrido usa `pg_proc` y se autocomprueba.
3. Si la tabla tiene `organizacion_id`, actualizar `private.conjuntos_exportacion_total()` (`('dominio','<t>')`) rebasando
   sobre la última migración que la define, y declarar antes de la función `-- exportacion-total: se quita public.<t> (motivo)`;
   sin esa línea el check T6 de `CLAUDE.md` falla.
4. Los privilegios de `public` viajan con la tabla: `revoke all on table dominio.<t> from service_role;` y
   `grant select, insert, update, delete on table dominio.<t> to service_role;` (convención del test
   `service_role_privilegios`, trampa T1). `anon` y `authenticated` no se tocan: la migración de `clientes` no los modifica.
5. Cliente: `.schema('dominio')` en supabase-js / `Accept-Profile` y `Content-Profile`; PostgREST no usa
   `extra_search_path`. Sin esto la API responde 404.
6. pgTAP de aislamiento: recorre ambos esquemas, no cambia; ajustar los tests que nombran `public.<t>`.

**Reversión** (migración posterior, nunca en el mismo PR): `alter table dominio.<t> set schema public`, recrear las
funciones con `public.<t>`, volver la fila de exportación a `('public','<t>')` y el cliente a `.schema('public')`.
Es simétrica y sin pérdida de datos.

**Orden sugerido:** `clientes_identificadores_externos` y `clientes_empresas` juntas (cierran Clientes) y `cuentas_cliente` al final por su costo.

## B. Zona gris: quedan en `public` salvo decisión del dueño

Naturaleza ambigua entre plataforma y producto; se dejan en `public` por defecto (el principio no las manda a `dominio`
y moverlas tiene costo sin beneficio de aislamiento):

- `tipos_aviso`, `preferencias_aviso`, `avisos_pendientes`: avisos de la plataforma (el negocio los consume).
- `procesos_masivos`, `procesos_masivos_errores`, `procesos_masivos_errores_claves`, `migracion_cargas`,
  `migracion_filas`: motor genérico de procesos e importaciones (la plataforma ya lo documenta como tal en `datos.md`).

Los contadores de abuso `limite_pedidos_publicos` y `consultas_publicas_intentos` se evaluaron y **no son deuda**: sus
migraciones (`20261203110000`, `20270219160300`) declaran, con el Principio VII, que son control transversal de un
endpoint público y se quedan en `public`.

## C. Plataforma legítima en `public` (sin deuda)

Organizaciones y acceso (`organizaciones`, `perfiles_usuario`, `usuarios_organizacion`, `usuarios_empresas`,
`usuario_empresa_activa`, `roles_organizacion`, `permisos_rol*`, `superadmin*`, `invitaciones_organizacion`,
`solicitudes_acceso`, `intentos_acceso`), flags (`features`, `organizaciones_features`, `banderas_plataforma`,
`eventos_features`), actividad y monitoreo (`registro_actividad`, `tipos_evento_actividad`, `alertas`,
`alertas_monitoreo`, `eventos_monitoreo`), orquestación e integraciones (`conexiones`, `conexiones_oauth`,
`integraciones_oauth`, `sistemas_externos`, `capacidades_*`, `despachos_ejecucion`, `ejecuciones_worker`,
`cola_eventos`, `programacion_ejecucion`, `proveedor_capacidad_*`, `excepciones_flow_generico`, `servidores_organizacion`),
API pública (`api_claves`, `api_llamadas`, `api_entregas`, `api_suscripciones`), IA y MCP (`ia_*`, `*_chat_ia`, `*_mcp`,
`documentos`, `fragmentos_indexados`, `versiones_documento`), reportes (`reportes*`), respaldos (`respaldos*`,
`verificaciones_restauracion`) y adopción del template (`adopciones_template`, `tienda_dns_plataforma`).

## Superficie expuesta

Toda tabla de `public` es alcanzable por PostgREST, pero todas tienen RLS activada (con políticas por organización donde corresponde; p. ej. `limite_pedidos_publicos` sólo tiene una política que deniega todo y sus privilegios están revocados para `anon`/`authenticated`) y la prueba de aislamiento
(pgTAP) recorre `public` y `dominio`: mover a `dominio` no cierra una brecha, ordena la propiedad. Los grants a `anon` ya
están cerrados (migración `20261013130000`).

## Método y límites

La base DEV no estaba accesible desde esta corrida; el inventario sale de repetir las migraciones en orden (crear, borrar,
renombrar y `set schema`) con un script de análisis de texto descartable, sin ejecutarlas. No ve tablas creadas por SQL dinámico. Antes de abrir cada traslado se contrasta con
`select table_schema, count(*) from information_schema.tables where table_type='BASE TABLE' group by 1`.
