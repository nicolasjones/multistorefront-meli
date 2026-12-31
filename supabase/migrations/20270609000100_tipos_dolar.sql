-- F-PRE-16 (MSF-1071, épica MSF-1070, spec cotizacion-por-proveedor): tipos de dólar de la organización.
--
-- El administrador crea los tipos de dólar que necesite («Blue», «Oficial», …) y, en la migración siguiente, el historial
-- guarda sus cargas. «General» NO es una fila de esta tabla: es la cotización que ya existe (`cotizacion_aplicada` /
-- `cotizacion_inicial`, decisión D1). Esta migración no cambia ningún precio: nadie usa todavía el dólar de un tipo.
--
-- Esquema (Principio VII), objeto por objeto:
--   dominio.tipos_dolar                   dominio  (NUEVA) dato de negocio del producto (política de precios): nombre único por
--                                         organización (sin distinguir mayúsculas; «General» y «Propio» están reservados),
--                                         valor vigente (1 a 1.000.000) y estado. RLS por organización; `select` con
--                                         `cotizacion_dolar` ≥ lectura; SIN insert/update/delete para `authenticated`: escriben
--                                         solo las RPC de abajo. `anon` sin privilegios; `service_role` con grant explícito.
--   public.guardar_tipo_dolar / cambiar_estado_tipo_dolar / eliminar_tipo_dolar / listar_tipos_dolar
--                                         public   RPC (no almacenan datos). Las tres de escritura son SECURITY DEFINER (la tabla
--                                         no tiene escritura para `authenticated` y el evento de Actividad `private.insertar_actividad`
--                                         tampoco es invocable por la app): verifican `edicion` en `cotizacion_dolar` y toman la
--                                         organización y la persona de la SESIÓN, nunca de un parámetro. `listar_tipos_dolar` es
--                                         SECURITY INVOKER: rige la RLS de quien consulta.
--
-- Reglas: R4 (nombre no vacío, no repetido, ni «General» ni «Propio»; valor de 1 a 1.000.000 con hasta 4 decimales) y D9 (un tipo
-- que usan proveedores no se desactiva ni se elimina; uno con historial solo se desactiva). Crear un tipo NO escribe el historial
-- (`dominio.cotizaciones`): el historial de un tipo empieza con la primera carga de su valor (F-PRE-17); así un tipo recién creado
-- y todavía sin cargas se puede eliminar (US1·5). Editar un tipo existente cambia solo su nombre: el valor se carga con
-- «Guardar cotizaciones» (F-PRE-17) para que cada cambio de valor quede en el historial con su variación.
-- Carrera tipo↔asignación: desactivar y eliminar toman `select … for update` sobre la fila del tipo; `asignar_dolar_proveedor`
-- (20270609000300) toma el mismo bloqueo y verifica `activo` en su transacción.
--
-- Códigos de error: 42501 sin edición (o sin lectura al listar); 22023 regla de negocio, con `hint` (nombre_vacio, nombre_largo,
-- nombre_reservado, nombre_repetido, valor_invalido, valor_no_editable, estado_obligatorio, tipo_en_uso, tipo_con_historial);
-- PT404 el tipo no existe o es de otra organización (HTTP 404).
--
-- Dependencias de ejecución: las RPC de esta migración leen `dominio.cotizaciones.tipo_dolar_id` (20270609000200) y
-- `dominio.proveedor_moneda_dolar` (20270609000300) al EJECUTARSE (plpgsql resuelve nombres en ejecución, no al crearlas); las tres
-- migraciones van juntas y no se llaman entre una y otra.
--
-- Exportación total (MSF-817): una tabla de dominio sin decisión por columna en `private.exportacion_total_columnas` no sale en el
-- volcado y la prueba de completitud falla. Es dato de la organización, sin secretos: todas las columnas se exportan.
--
-- Migración aditiva. Reversión (migración posterior; exportar antes los datos):
--   delete from public.tipos_evento_actividad where tipo in ('tipo_dolar.creado', 'tipo_dolar.desactivado', 'tipo_dolar.reactivado', 'tipo_dolar.eliminado');
--   delete from private.exportacion_total_columnas where esquema = 'dominio' and tabla = 'tipos_dolar';
--   drop function public.listar_tipos_dolar();
--   drop function public.eliminar_tipo_dolar(uuid);
--   drop function public.cambiar_estado_tipo_dolar(uuid, boolean);
--   drop function public.guardar_tipo_dolar(uuid, text, numeric);
--   drop table dominio.tipos_dolar;   -- solo si 20270609000200 y 20270609000300 ya se revirtieron (sus claves apuntan acá)

create table if not exists dominio.tipos_dolar (
  id uuid primary key default gen_random_uuid(),
  organizacion_id uuid not null references public.organizaciones (id) on delete cascade,
  nombre text not null
    constraint tipos_dolar_nombre_valido check (nombre = btrim(nombre) and nombre <> '' and char_length(nombre) <= 60)
    constraint tipos_dolar_nombre_reservado check (lower(nombre) not in ('general', 'propio')),
  valor numeric(14, 4) not null
    constraint tipos_dolar_valor_rango check (valor between 1 and 1000000),
  activo boolean not null default true,
  creado_por uuid references auth.users (id) on delete set null,
  creado_en timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  -- Habilita las claves compuestas de `proveedor_moneda_dolar` y del historial: un proveedor o una carga no pueden apuntar a un tipo
  -- de otra organización.
  constraint tipos_dolar_id_organizacion_uq unique (id, organizacion_id)
);

comment on table dominio.tipos_dolar is
  'F-PRE-16: tipos de dólar de la organización (nombre único sin distinguir mayúsculas; «General» y «Propio» reservados) con su valor vigente. El General no es una fila: es la cotización existente. Escritura solo por RPC.';
comment on column dominio.tipos_dolar.valor is
  'Pesos por dólar vigentes del tipo (1 a 1.000.000, hasta 4 decimales). Cada cambio de valor queda en dominio.cotizaciones (F-PRE-17).';

-- Nombre único por organización sin distinguir mayúsculas; también cubre la clave foránea hacia `organizaciones`.
create unique index if not exists tipos_dolar_org_nombre_uidx on dominio.tipos_dolar (organizacion_id, lower(nombre));

alter table dominio.tipos_dolar enable row level security;

drop policy if exists tipos_dolar_select on dominio.tipos_dolar;
create policy tipos_dolar_select on dominio.tipos_dolar
  for select to authenticated
  using (
    organizacion_id = (select private.organizacion_id())
    and (select private.nivel_seccion('cotizacion_dolar')) in ('lectura', 'edicion')
  );

grant usage on schema dominio to authenticated;

revoke all on dominio.tipos_dolar from public, anon, authenticated;
grant select on dominio.tipos_dolar to authenticated;
-- service_role (API admin) opera las tablas como toda tabla operativa de dominio (pgTAP `service_role_privilegios`).
grant select, insert, update, delete on dominio.tipos_dolar to service_role;

-- Exportación total de la organización (MSF-817): decisión por columna.
insert into private.exportacion_total_columnas (esquema, tabla, columna, exportar, motivo)
select 'dominio', c.relname::text, a.attname::text, true, null
  from pg_catalog.pg_class c
  join pg_catalog.pg_attribute a on a.attrelid = c.oid and a.attnum > 0 and not a.attisdropped
 where c.relnamespace = 'dominio'::regnamespace
   and c.relname in ('tipos_dolar')
on conflict do nothing;

-- Eventos de Actividad (FR-010): no sensibles; el detalle lleva el nombre y el valor del tipo, nunca costos ni datos de proveedores.
insert into public.tipos_evento_actividad (tipo, sensible, descripcion) values
  ('tipo_dolar.creado', false, 'Tipo de dólar creado'),
  ('tipo_dolar.desactivado', false, 'Tipo de dólar desactivado'),
  ('tipo_dolar.reactivado', false, 'Tipo de dólar reactivado'),
  ('tipo_dolar.eliminado', false, 'Tipo de dólar eliminado')
on conflict (tipo) do nothing;

-- ============================================================================
-- RPC
-- ============================================================================

-- p_id nulo crea (con su valor inicial); con id edita SOLO el nombre (el valor, si llega, tiene que ser el vigente).
create or replace function public.guardar_tipo_dolar(p_id uuid, p_nombre text, p_valor numeric)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_organizacion uuid := (select private.organizacion_id());
  v_usuario uuid := (select auth.uid());
  v_nombre text := btrim(coalesce(p_nombre, ''));
  v_actual dominio.tipos_dolar;
  v_id uuid;
begin
  if v_organizacion is null or v_usuario is null
     or (select private.nivel_seccion('cotizacion_dolar')) <> 'edicion' then
    raise exception 'Tu rol no puede cambiar los tipos de dólar' using errcode = '42501';
  end if;

  if v_nombre = '' then
    raise exception 'Escribí un nombre para el tipo de dólar.' using errcode = '22023', hint = 'nombre_vacio';
  end if;
  if char_length(v_nombre) > 60 then
    raise exception 'El nombre del tipo de dólar admite hasta 60 caracteres.' using errcode = '22023', hint = 'nombre_largo';
  end if;
  if lower(v_nombre) in ('general', 'propio') then
    raise exception 'Los nombres «General» y «Propio» están reservados: elegí otro.' using errcode = '22023', hint = 'nombre_reservado';
  end if;

  if p_id is null then
    if p_valor is null or p_valor::text in ('NaN', 'Infinity', '-Infinity') or p_valor < 1 or p_valor > 1000000 then
      raise exception 'La cotización debe estar entre 1 y 1.000.000.' using errcode = '22023', hint = 'valor_invalido';
    end if;
    if p_valor <> round(p_valor, 4) then
      raise exception 'La cotización admite hasta 4 decimales.' using errcode = '22023', hint = 'valor_invalido';
    end if;
    if exists (
      select 1 from dominio.tipos_dolar t
       where t.organizacion_id = v_organizacion and lower(t.nombre) = lower(v_nombre)
    ) then
      raise exception 'Ya existe un tipo de dólar con ese nombre.' using errcode = '22023', hint = 'nombre_repetido';
    end if;

    begin
      insert into dominio.tipos_dolar (organizacion_id, nombre, valor, creado_por)
      values (v_organizacion, v_nombre, p_valor, v_usuario)
      returning id into v_id;
    exception when unique_violation then
      -- Otra sesión creó el mismo nombre entre la comprobación y el insert.
      raise exception 'Ya existe un tipo de dólar con ese nombre.' using errcode = '22023', hint = 'nombre_repetido';
    end;

    perform private.insertar_actividad(
      v_organizacion, v_usuario, 'tipo_dolar.creado',
      format('Creó el tipo de dólar %s a $ %s', v_nombre, trim_scale(p_valor)::text), null
    );
    return v_id;
  end if;

  -- Edición: bloquea la fila (serializa con desactivar, eliminar y asignar); la organización de la sesión acota la búsqueda.
  select * into v_actual
    from dominio.tipos_dolar t
   where t.id = p_id and t.organizacion_id = v_organizacion
   for update;
  if not found then
    raise exception 'El tipo de dólar no existe' using errcode = 'PT404';
  end if;
  if p_valor is not null and p_valor is distinct from v_actual.valor then
    raise exception 'El valor de un tipo existente se carga desde «Guardar cotizaciones».' using errcode = '22023', hint = 'valor_no_editable';
  end if;
  if exists (
    select 1 from dominio.tipos_dolar t
     where t.organizacion_id = v_organizacion and lower(t.nombre) = lower(v_nombre) and t.id <> p_id
  ) then
    raise exception 'Ya existe un tipo de dólar con ese nombre.' using errcode = '22023', hint = 'nombre_repetido';
  end if;

  if v_actual.nombre <> v_nombre then
    update dominio.tipos_dolar set nombre = v_nombre, updated_at = now() where id = p_id;
  end if;
  return p_id;
end;
$$;

comment on function public.guardar_tipo_dolar(uuid, text, numeric) is
  'F-PRE-16: crea (p_id nulo, con su valor inicial) o renombra (con p_id) un tipo de dólar; el valor de uno existente no se cambia acá. Solo con edición en cotizacion_dolar; organización de la sesión. 22023 nombre vacío, repetido, reservado o valor fuera de 1–1.000.000; PT404 si no existe.';

revoke execute on function public.guardar_tipo_dolar(uuid, text, numeric) from public, anon;
grant execute on function public.guardar_tipo_dolar(uuid, text, numeric) to authenticated;

create or replace function public.cambiar_estado_tipo_dolar(p_id uuid, p_activo boolean)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_organizacion uuid := (select private.organizacion_id());
  v_usuario uuid := (select auth.uid());
  v_actual dominio.tipos_dolar;
  v_usan integer;
begin
  if v_organizacion is null or v_usuario is null
     or (select private.nivel_seccion('cotizacion_dolar')) <> 'edicion' then
    raise exception 'Tu rol no puede cambiar los tipos de dólar' using errcode = '42501';
  end if;
  if p_activo is null then
    raise exception 'El estado es obligatorio.' using errcode = '22023', hint = 'estado_obligatorio';
  end if;

  select * into v_actual
    from dominio.tipos_dolar t
   where t.id = p_id and t.organizacion_id = v_organizacion
   for update;
  if not found then
    raise exception 'El tipo de dólar no existe' using errcode = 'PT404';
  end if;
  if v_actual.activo = p_activo then
    return;
  end if;

  if not p_activo then
    select count(*)::integer into v_usan
      from dominio.proveedor_moneda_dolar a
     where a.tipo_dolar_id = p_id and a.organizacion_id = v_organizacion;
    if v_usan > 0 then
      raise exception 'No se puede desactivar «%»: % proveedor(es) lo usan. Primero cambiales el dólar.', v_actual.nombre, v_usan
        using errcode = '22023', hint = 'tipo_en_uso';
    end if;
  end if;

  update dominio.tipos_dolar set activo = p_activo, updated_at = now() where id = p_id;
  perform private.insertar_actividad(
    v_organizacion, v_usuario,
    case when p_activo then 'tipo_dolar.reactivado' else 'tipo_dolar.desactivado' end,
    format('%s el tipo de dólar %s', case when p_activo then 'Reactivó' else 'Desactivó' end, v_actual.nombre), null
  );
end;
$$;

comment on function public.cambiar_estado_tipo_dolar(uuid, boolean) is
  'F-PRE-16: desactiva o reactiva un tipo de dólar (idempotente). No desactiva uno que usan proveedores (D9). Solo con edición en cotizacion_dolar. 22023 en uso; PT404 si no existe.';

revoke execute on function public.cambiar_estado_tipo_dolar(uuid, boolean) from public, anon;
grant execute on function public.cambiar_estado_tipo_dolar(uuid, boolean) to authenticated;

create or replace function public.eliminar_tipo_dolar(p_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_organizacion uuid := (select private.organizacion_id());
  v_usuario uuid := (select auth.uid());
  v_actual dominio.tipos_dolar;
  v_usan integer;
begin
  if v_organizacion is null or v_usuario is null
     or (select private.nivel_seccion('cotizacion_dolar')) <> 'edicion' then
    raise exception 'Tu rol no puede cambiar los tipos de dólar' using errcode = '42501';
  end if;

  select * into v_actual
    from dominio.tipos_dolar t
   where t.id = p_id and t.organizacion_id = v_organizacion
   for update;
  if not found then
    raise exception 'El tipo de dólar no existe' using errcode = 'PT404';
  end if;

  select count(*)::integer into v_usan
    from dominio.proveedor_moneda_dolar a
   where a.tipo_dolar_id = p_id and a.organizacion_id = v_organizacion;
  if v_usan > 0 then
    raise exception 'No se puede eliminar «%»: % proveedor(es) lo usan.', v_actual.nombre, v_usan
      using errcode = '22023', hint = 'tipo_en_uso';
  end if;
  if exists (select 1 from dominio.cotizaciones c where c.tipo_dolar_id = p_id and c.organizacion_id = v_organizacion) then
    raise exception '«%» tiene historial: se puede desactivar, no eliminar.', v_actual.nombre
      using errcode = '22023', hint = 'tipo_con_historial';
  end if;

  delete from dominio.tipos_dolar where id = p_id;
  perform private.insertar_actividad(
    v_organizacion, v_usuario, 'tipo_dolar.eliminado',
    format('Eliminó el tipo de dólar %s', v_actual.nombre), null
  );
end;
$$;

comment on function public.eliminar_tipo_dolar(uuid) is
  'F-PRE-16: elimina un tipo de dólar sin proveedores ni historial (D9); uno con historial solo se desactiva. Solo con edición en cotizacion_dolar. 22023 en uso o con historial; PT404 si no existe.';

revoke execute on function public.eliminar_tipo_dolar(uuid) from public, anon;
grant execute on function public.eliminar_tipo_dolar(uuid) to authenticated;

-- Invoker: rige la RLS de quien consulta (organización y cotizacion_dolar ≥ lectura); los conteos también.
create or replace function public.listar_tipos_dolar()
returns table (id uuid, nombre text, valor numeric, activo boolean, proveedores_usan integer, tiene_historial boolean)
language plpgsql
stable
security invoker
set search_path = ''
as $$
begin
  if (select private.organizacion_id()) is null
     or (select private.nivel_seccion('cotizacion_dolar')) not in ('lectura', 'edicion') then
    raise exception 'Tu rol no puede ver la cotización del dólar' using errcode = '42501';
  end if;

  return query
  select t.id, t.nombre, t.valor, t.activo,
         (select count(*)::integer from dominio.proveedor_moneda_dolar a
           where a.tipo_dolar_id = t.id and a.organizacion_id = t.organizacion_id),
         exists (select 1 from dominio.cotizaciones c
                  where c.tipo_dolar_id = t.id and c.organizacion_id = t.organizacion_id)
    from dominio.tipos_dolar t
   where t.organizacion_id = (select private.organizacion_id())
   order by lower(t.nombre), t.id;
end;
$$;

comment on function public.listar_tipos_dolar() is
  'F-PRE-16: tipos de dólar de la organización con su valor, estado, cuántos proveedores lo usan y si tienen historial. 42501 sin acceso a cotizacion_dolar.';

revoke execute on function public.listar_tipos_dolar() from public, anon;
grant execute on function public.listar_tipos_dolar() to authenticated;
