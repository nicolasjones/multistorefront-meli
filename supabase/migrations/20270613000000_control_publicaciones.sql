-- F-MLP-08 (MSF-1128, épica MSF-1127, spec control-de-publicaciones): registro de publicaciones de Mercado Libre.
--
-- Esquema (Principio VII), verificado tabla por tabla:
--   dominio.cuentas_control_publicaciones   dominio (nueva)     cuenta de Mercado Libre de una empresa: dato de negocio.
--   dominio.publicaciones_control           dominio (nueva)     una publicación subida o vinculada: dato de negocio.
--   dominio.bitacora_control_publicaciones dominio (nueva)     eventos inmutables de cada publicación.
--   dominio.empresas / dominio.productos    dominio (existentes) se referencian con FK compuesta.
--   public.organizaciones                   public (existente)  dueña multi-tenant.
--   auth.users                              auth (existente)    quien cargó y quien actuó (la FK es a auth.users, no a perfiles).
--
-- Acceso: RLS por organización, empresa accesible y sección `mercado_libre` (`select` con lectura o edición). SIN políticas
-- de insert/update/delete y sin esos privilegios para `authenticated`: escriben solo las RPC `security definer` de la migración
-- siguiente. `anon` sin privilegios. `service_role` opera las tablas como el resto de `dominio` (pgTAP `service_role_privilegios`);
-- el historial y las publicaciones no se pueden modificar ni borrar ni siquiera con ese rol (triggers).
--
-- Garantías técnicas (RF-MLP-19):
--  · Historial inmutable: trigger `before update or delete` que lanza excepción también para el dueño de las funciones; solo deja
--    pasar el borrado en cascada cuando la organización ya no existe (mismo criterio que `movimientos_stock`). `truncate` también se rechaza.
--  · `publicaciones_control` no admite `DELETE` (D9) salvo esa misma cascada de la organización.
--  · `id`, `organizacion_id`, `empresa_id`, `cargado_por`, `fecha` y `created_at` no cambian nunca (trigger): mover una fila de empresa no existe.
--  · `cargado_por` e `historial.persona_id` referencian `auth.users` con `on delete restrict`: una persona se da de baja suspendiéndola
--    (`usuarios_organizacion`), nunca borrándola.
--  · Desvío declarado de la spec: las claves foráneas (empresa, cuenta, producto y `historial.publicacion_id`) llevan `on delete cascade`.
--    Los triggers rechazan igualmente todo borrado mientras la organización exista, así que el efecto es el de la spec (nadie borra
--    una publicación, una cuenta, un producto o una empresa con registros); sin el cascade, dar de baja una organización fallaría
--    según el orden en que PostgreSQL recorra las claves foráneas (el chequeo `no action` corre al final de cada borrado en cascada).
--
-- Migración aditiva. Reversión (migración posterior; exportar antes los datos):
--   delete from private.exportacion_total_columnas where esquema = 'dominio' and tabla in
--     ('cuentas_control_publicaciones', 'publicaciones_control', 'bitacora_control_publicaciones');
--   drop table dominio.bitacora_control_publicaciones;
--   drop table dominio.publicaciones_control;
--   drop table dominio.cuentas_control_publicaciones;
--   drop function private.rechazar_cambio_control_publicaciones(); drop function private.proteger_publicacion_control();

create table if not exists dominio.cuentas_control_publicaciones (
  id uuid primary key default gen_random_uuid(),
  organizacion_id uuid not null references public.organizaciones (id) on delete cascade,
  empresa_id uuid not null,
  nombre text not null check (nombre = btrim(nombre) and char_length(nombre) between 1 and 60),
  -- Evita «M1», «m1» y « M1 » como tres cuentas distintas; la integración futura agrega `cuenta_ml_id` sin tocar el registro.
  nombre_normalizado text generated always as (lower(btrim(nombre))) stored,
  created_at timestamptz not null default now(),
  constraint cuentas_control_publicaciones_empresa_fk foreign key (empresa_id, organizacion_id)
    references dominio.empresas (id, organizacion_id) on delete cascade,
  -- Habilita la FK compuesta de la publicación: la cuenta tiene que ser de la misma empresa.
  constraint cuentas_control_publicaciones_empresa_id_uk unique (empresa_id, id),
  constraint cuentas_control_publicaciones_nombre_uk unique (empresa_id, nombre_normalizado)
);

comment on table dominio.cuentas_control_publicaciones is
  'Cuentas de Mercado Libre de una empresa para el control de publicaciones (F-MLP-08). Se alimenta al escribir un nombre nuevo; tope de 200 por empresa en la RPC. Sin escritura directa.';

create index if not exists cuentas_control_publicaciones_org_empresa_idx
  on dominio.cuentas_control_publicaciones (organizacion_id, empresa_id);

create table if not exists dominio.publicaciones_control (
  id uuid primary key default gen_random_uuid(),
  organizacion_id uuid not null references public.organizaciones (id) on delete cascade,
  empresa_id uuid not null,
  cuenta_id uuid not null,
  producto_id uuid not null,
  -- Catálogos cerrados (RF-MLP-3): cambiarlos es cambiar este check y la lista del panel, no el modelo (S2).
  accion text not null check (accion in ('Subida', 'Vinculada')),
  cantidad integer not null check (cantidad between 1 and 100000),
  -- Solo una marca: ninguna RPC de esta épica lee ni escribe tablas de stock (RF-MLP-6).
  suma_stock boolean not null default false,
  estado text not null default 'Revisar' check (estado in ('Revisar', 'Analizar', 'Publicar', 'Sumar')),
  -- Número `MLA…` o enlace normalizado (sin credenciales ni query): lo calcula `private.normalizar_referencia_control`.
  referencia text check (referencia is null or (btrim(referencia) <> '' and char_length(referencia) <= 300)),
  -- Día de Buenos Aires del alta (o el del Excel al importar).
  fecha date not null,
  cargado_por uuid not null references auth.users (id) on delete restrict,
  created_at timestamptz not null default now(),
  -- Bloqueo optimista: la RPC lo compara con el que viaja desde el panel y lo renueva al guardar.
  updated_at timestamptz not null default now(),
  constraint publicaciones_control_empresa_fk foreign key (empresa_id, organizacion_id)
    references dominio.empresas (id, organizacion_id) on delete cascade,
  constraint publicaciones_control_cuenta_fk foreign key (empresa_id, cuenta_id)
    references dominio.cuentas_control_publicaciones (empresa_id, id) on delete cascade,
  constraint publicaciones_control_producto_fk foreign key (producto_id, organizacion_id)
    references dominio.productos (id, organizacion_id) on delete cascade,
  -- Habilita la FK compuesta del historial.
  constraint publicaciones_control_id_empresa_uk unique (id, empresa_id)
);

comment on table dominio.publicaciones_control is
  'Publicación de Mercado Libre subida o vinculada (F-MLP-08). Se escribe solo con guardar_publicacion_control (y la importación); no se borra ni se mueve de empresa.';
comment on column dominio.publicaciones_control.suma_stock is 'Marca informativa: no modifica el stock (S1, RF-MLP-6).';
comment on column dominio.publicaciones_control.referencia is 'N.º MLA o enlace normalizado; único por (empresa, cuenta) si existe (RF-MLP-4).';
comment on column dominio.publicaciones_control.fecha is 'Día de Buenos Aires del alta, fijado por el servidor (RF-MLP-2).';
comment on column dominio.publicaciones_control.cargado_por is 'Responsable de la fila, fijado por el servidor; la baja de una persona es suspensión, nunca borrado.';
comment on column dominio.publicaciones_control.updated_at is 'Bloqueo optimista.';

-- Listado del Registro: empresa, fecha y momento de carga descendentes con desempate por id (cursor): lo recién cargado queda arriba.
create index if not exists publicaciones_control_org_empresa_fecha_idx
  on dominio.publicaciones_control (organizacion_id, empresa_id, fecha desc, created_at desc, id desc);
-- Una publicación por referencia y cuenta (RF-MLP-4, RF-MLP-8a).
create unique index if not exists publicaciones_control_referencia_uidx
  on dominio.publicaciones_control (empresa_id, cuenta_id, referencia) where referencia is not null;
-- Un índice por clave foránea (prueba de higiene MSF-918).
create index if not exists publicaciones_control_cuenta_idx on dominio.publicaciones_control (empresa_id, cuenta_id);
create index if not exists publicaciones_control_producto_idx on dominio.publicaciones_control (producto_id, organizacion_id);
create index if not exists publicaciones_control_cargado_por_idx on dominio.publicaciones_control (cargado_por);

create table if not exists dominio.bitacora_control_publicaciones (
  id uuid primary key default gen_random_uuid(),
  organizacion_id uuid not null references public.organizaciones (id) on delete cascade,
  empresa_id uuid not null,
  publicacion_id uuid not null,
  -- Quien actuó (en una importación, quien importó; el responsable de la fila queda en `publicaciones_control.cargado_por`).
  persona_id uuid not null references auth.users (id) on delete restrict,
  tipo text not null check (tipo in ('registro', 'vinculo', 'edicion', 'cambio_estado', 'importacion')),
  estado_nuevo text check (estado_nuevo is null or estado_nuevo in ('Revisar', 'Analizar', 'Publicar', 'Sumar')),
  -- Campo a {antes, despues}, solo de la lista cerrada y con tope de tamaño; nunca datos personales.
  cambios jsonb not null default '{}'::jsonb check (
    jsonb_typeof(cambios) = 'object'
    and octet_length(cambios::text) <= 4000
    and (cambios - array['accion', 'cantidad', 'suma_stock', 'estado', 'referencia', 'cuenta', 'producto']) = '{}'::jsonb
  ),
  created_at timestamptz not null default now(),
  constraint bitacora_control_publicaciones_empresa_fk foreign key (empresa_id, organizacion_id)
    references dominio.empresas (id, organizacion_id) on delete cascade,
  -- Ver «Desvío declarado» del encabezado: cascade + trigger de inmutabilidad.
  constraint bitacora_control_publicaciones_publicacion_fk foreign key (publicacion_id, empresa_id)
    references dominio.publicaciones_control (id, empresa_id) on delete cascade,
  constraint bitacora_control_publicaciones_estado_nuevo_ck check ((tipo = 'cambio_estado') = (estado_nuevo is not null))
);

comment on table dominio.bitacora_control_publicaciones is
  'Eventos inmutables de cada publicación (F-MLP-08/09). Sin UPDATE ni DELETE para ningún rol; se escribe solo dentro de las RPC.';

create index if not exists bitacora_control_publicaciones_org_empresa_fecha_idx
  on dominio.bitacora_control_publicaciones (organizacion_id, empresa_id, created_at desc, id);
-- Sostiene los topes por persona calculados sobre el propio historial (RF-MLP-13, RF-MLP-18).
create index if not exists bitacora_control_publicaciones_persona_tipo_idx
  on dominio.bitacora_control_publicaciones (persona_id, tipo, created_at desc);
create index if not exists bitacora_control_publicaciones_publicacion_idx
  on dominio.bitacora_control_publicaciones (publicacion_id, empresa_id);

-- ============================================================================
-- Triggers de inmutabilidad
-- ============================================================================

-- Historial: nunca se modifica ni se borra. El borrado en cascada de una organización que se da de baja deja pasar
-- (a esa altura la organización ya no existe); un `delete` directo mientras exista sigue rechazado. La función es definer
-- para que el chequeo no dependa de la RLS de quien borra.
create or replace function private.rechazar_cambio_control_publicaciones()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_op = 'DELETE' and tg_level = 'ROW'
     and not exists (select 1 from public.organizaciones o where o.id = old.organizacion_id) then
    return old;
  end if;
  raise exception 'El registro de publicaciones y su historial no se pueden borrar ni modificar' using errcode = '42501';
end;
$$;

revoke execute on function private.rechazar_cambio_control_publicaciones() from public, anon, authenticated;

drop trigger if exists bitacora_control_publicaciones_inmutable_fila on dominio.bitacora_control_publicaciones;
create trigger bitacora_control_publicaciones_inmutable_fila
  before update or delete on dominio.bitacora_control_publicaciones
  for each row execute function private.rechazar_cambio_control_publicaciones();

drop trigger if exists bitacora_control_publicaciones_inmutable_truncate on dominio.bitacora_control_publicaciones;
create trigger bitacora_control_publicaciones_inmutable_truncate
  before truncate on dominio.bitacora_control_publicaciones
  for each statement execute function private.rechazar_cambio_control_publicaciones();

-- Publicaciones: sin DELETE (D9) ni TRUNCATE.
drop trigger if exists publicaciones_control_sin_borrado on dominio.publicaciones_control;
create trigger publicaciones_control_sin_borrado
  before delete on dominio.publicaciones_control
  for each row execute function private.rechazar_cambio_control_publicaciones();

drop trigger if exists publicaciones_control_sin_truncate on dominio.publicaciones_control;
create trigger publicaciones_control_sin_truncate
  before truncate on dominio.publicaciones_control
  for each statement execute function private.rechazar_cambio_control_publicaciones();

-- Publicaciones: columnas que no cambian en una edición (RF-MLP-19).
create or replace function private.proteger_publicacion_control()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.id is distinct from old.id
     or new.organizacion_id is distinct from old.organizacion_id
     or new.empresa_id is distinct from old.empresa_id
     or new.cargado_por is distinct from old.cargado_por
     or new.fecha is distinct from old.fecha
     or new.created_at is distinct from old.created_at then
    raise exception 'La organización, la empresa, el responsable, la fecha y el alta de una publicación no se pueden cambiar' using errcode = '42501';
  end if;
  return new;
end;
$$;

revoke execute on function private.proteger_publicacion_control() from public, anon, authenticated;

drop trigger if exists publicaciones_control_columnas_protegidas on dominio.publicaciones_control;
create trigger publicaciones_control_columnas_protegidas
  before update on dominio.publicaciones_control
  for each row execute function private.proteger_publicacion_control();

-- ============================================================================
-- RLS (RF-MLP-15): lectura por organización, empresa accesible y sección `mercado_libre`; sin escritura directa
-- ============================================================================

alter table dominio.cuentas_control_publicaciones enable row level security;
alter table dominio.publicaciones_control enable row level security;
alter table dominio.bitacora_control_publicaciones enable row level security;

drop policy if exists cuentas_control_publicaciones_select on dominio.cuentas_control_publicaciones;
create policy cuentas_control_publicaciones_select on dominio.cuentas_control_publicaciones
  for select to authenticated
  using (
    organizacion_id = (select private.organizacion_id())
    and empresa_id in (select private.empresas_accesibles())
    and (select private.nivel_seccion('mercado_libre')) in ('lectura', 'edicion')
  );

drop policy if exists publicaciones_control_select on dominio.publicaciones_control;
create policy publicaciones_control_select on dominio.publicaciones_control
  for select to authenticated
  using (
    organizacion_id = (select private.organizacion_id())
    and empresa_id in (select private.empresas_accesibles())
    and (select private.nivel_seccion('mercado_libre')) in ('lectura', 'edicion')
  );

drop policy if exists bitacora_control_publicaciones_select on dominio.bitacora_control_publicaciones;
create policy bitacora_control_publicaciones_select on dominio.bitacora_control_publicaciones
  for select to authenticated
  using (
    organizacion_id = (select private.organizacion_id())
    and empresa_id in (select private.empresas_accesibles())
    and (select private.nivel_seccion('mercado_libre')) in ('lectura', 'edicion')
  );

grant usage on schema dominio to authenticated;

revoke all on dominio.cuentas_control_publicaciones from public, anon, authenticated;
revoke all on dominio.publicaciones_control from public, anon, authenticated;
revoke all on dominio.bitacora_control_publicaciones from public, anon, authenticated;
grant select on dominio.cuentas_control_publicaciones to authenticated;
grant select on dominio.publicaciones_control to authenticated;
grant select on dominio.bitacora_control_publicaciones to authenticated;

-- service_role (API admin, siembra de E2E, workers) opera las tablas como toda tabla operativa de dominio (pgTAP
-- `service_role_privilegios`). Sigue sin acceso para `anon`; el historial y las publicaciones no se modifican ni se borran
-- ni con este rol: lo impiden los triggers de arriba.
grant select, insert, update, delete on dominio.cuentas_control_publicaciones to service_role;
grant select, insert, update, delete on dominio.publicaciones_control to service_role;
grant select, insert, update, delete on dominio.bitacora_control_publicaciones to service_role;
