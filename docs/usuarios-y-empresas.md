---
owner: producto
sources:
  - specs/20261016-140000-permisos-por-empresa
  - supabase/migrations/20261016160100_asignar_empresas_usuario.sql
  - supabase/migrations/20261017130000_cambiar_rol_miembro_lock_asignaciones.sql
  - supabase/migrations/20270202202000_tecnico_invitable_y_por_empresa.sql
  - apps/web/src/pages/usuarios/list.tsx
  - apps/web/src/lib/asignacionesEmpresas.ts
  - apps/web/src/lib/rolesUsuarios.ts
  - supabase/functions/invitar-miembro/handler.ts
---

# Usuarios y empresas (F-ROL-07)

Un Administrador define, desde **Usuarios**, en qué empresas trabaja una persona y con qué rol en cada
una. Spec: `specs/20261016-140000-permisos-por-empresa/` (épica MSF-121, historia F-ROL-07). La
resolución de permisos por empresa está en `docs/permisos-por-rol.md`; el selector, en `docs/empresa-activa.md`;
la construcción interna, en [Permisos por empresa](tecnico/permisos-por-empresa.md).

## Qué resuelve y para quién

Una organización con varias tiendas necesita que una misma persona pueda trabajar en más de una con un
rol distinto en cada una (por ejemplo, Operador en una y Consulta en otra), sin crear cuentas duplicadas.
Desde Usuarios, el Administrador asigna esas tiendas y su rol; la persona ve y opera cada tienda con el
permiso que le corresponde, y la base de datos lo hace cumplir.

**Límites:** la persona sigue perteneciendo a **una sola organización**; el Administrador de la
organización accede siempre a todas las empresas y no lleva asignaciones; no existe un Administrador
limitado a una tienda. La matriz editable de roles es de MSF-125 y no se administra acá.

## Qué se ve

- **Lista de Usuarios**: columna **Empresas** con una etiqueta «Tienda: Rol» por asignación. Un
  Administrador figura como «Todas las empresas»; quien no tiene asignaciones, «Sin asignar» (rige su
  rol de organización).
- **Editar usuario**: el selector de **Rol** ofrece los siete roles (Administrador, los cinco por empresa y Técnico).
  Debajo, un casillero por empresa con su selector «Rol en <empresa>». Elegir **Administrador** reemplaza
  la lista por el aviso «accede a todas las empresas» y, al guardar, quita sus asignaciones previas.
- **Invitar usuario**: la misma lista de empresas y roles; con rol Administrador no se pide ni se envía.
  Si no se pueden cargar las empresas se avisa y se puede invitar igual (se asignan después desde Editar).
- Guardar con el rol sin cambios y solo asignaciones distintas llama únicamente a la asignación.

## Cómo funciona

1. `public.asignar_empresas_usuario(p_target_user_id, p_asignaciones jsonb)`: solo quien gestiona
   membresías (Administrador) de la organización activa. **Reemplazo atómico** de las filas de
   `public.usuarios_empresas` del usuario (`[{"empresa_id": uuid, "rol_id": text}]`); si algo falla no
   cambia nada. Errores: `42501` sin permiso o empresa de otra organización; `22023` formato, rol
   (`administrador`/`miembro` no valen por empresa), empresa repetida o destino Administrador; `PT404` (antes `P0002`)
   usuario fuera de la organización. Si el usuario no tiene empresa activa válida, la primera (por
   nombre) queda como activa. Quitar todas devuelve al usuario a su rol de organización. Registra
   `usuario.empresas_asignadas` (`docs/actividad.md`).
2. **Invitación**: la edge function `invitar-miembro` acepta `asignaciones` y llama
   `public.guardar_asignaciones_invitacion` tras `registrar_invitacion` (valida igual; si falla compensa
   la invitación). Se guardan en `invitaciones_organizacion.asignaciones` y `aceptar_invitacion()` las
   aplica al crear la membresía.
3. `public.listar_empresas_usuarios()` alimenta la columna de la lista; solo para quien gestiona membresías.

Robustez (devolución PR #101): el lote admite hasta 200 asignaciones y la invitación guarda el jsonb
normalizado `{empresa_id, rol_id}`; `asignar_empresas_usuario` toma el lock antes de leer el rol destino;
`aceptar_invitacion()` ignora las empresas borradas o movidas entre invitar y aceptar; en la pantalla,
«Editar» queda deshabilitado (y la columna avisa) si las asignaciones no cargaron, para no reemplazar a ciegas.

Segunda devolución PR #101: `cambiar_rol_miembro` toma el mismo advisory lock por usuario que
`asignar_empresas_usuario` (migración `20261017130000`, reversión: reaplicar la función de
`20261014120000`); si el usuario queda sin asignaciones se borra su empresa activa; el diálogo Editar
descarta la respuesta de una apertura anterior, muestra «Cargando empresas…» y deja visibles (para
desmarcarlas) las empresas asignadas que no vinieron en la lista.

`usuarios_empresas` no tiene escritura directa para `authenticated`: estas RPC son el único camino.
Todas: `revoke … from public, anon` + `grant … to authenticated` (los helpers `private.*` no se exponen).

## Esquemas y reversión

Sin tablas nuevas (Principio VII): `usuarios_empresas` y `usuario_empresa_activa` siguen en `public`,
`dominio.empresas` solo se lee; la migración `20261016160100_asignar_empresas_usuario.sql` (renombrada desde `20261016160000` al integrar la épica de clientes) agrega la
columna `invitaciones_organizacion.asignaciones` (aditiva). Reversión documentada en el encabezado de la migración.

> Los rechazos de negocio de las funciones de este flujo llegan al cliente con códigos que PostgREST traduce a 404, 409 o 412; el cliente acepta también los históricos. Criterio, inventario y cierre de la serie: [errores de negocio y su respuesta HTTP](errores-negocio-postgrest.md).
