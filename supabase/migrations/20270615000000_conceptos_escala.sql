-- F-PRE-26 (MSF-1133, épica MSF-1132, spec descuentos-por-cantidad): catálogo de conceptos de escala de la organización.
--
-- Un concepto es un descuento por cantidad general con nombre (Pack, Caja, Bulto…), unidades (2 o más) y % general (de 0 a menos de
-- 100). Esta fase crea el catálogo y la tabla que dice qué conceptos usa cada producto (`producto_escalas`, sin RPC de escritura
-- hasta F-PRE-27: el uso de un concepto necesita la tabla, D19). Esta migración NO cambia ningún precio: el motor no lee todavía
-- ninguna de las dos tablas.
--
-- Esquema (Principio VII), objeto por objeto:
--   dominio.conceptos_escala       dominio  (NUEVA) dato de negocio del producto. Del catálogo de la ORGANIZACIÓN (sin empresa_id:
--                                  compartido por las tiendas, D1). RLS por organización; `select` con `productos` ≥ lectura; sin
--                                  insert/update/delete para `authenticated`: escriben solo las RPC. `anon` sin privilegios.
--   dominio.producto_escalas       dominio  (NUEVA) escala de un producto: concepto elegido y valores propios (nulos = general, D2).
--                                  FK compuestas a producto y concepto de la MISMA organización; el concepto no se borra si está en
--                                  uso (`on delete restrict`).
--   public.guardar_concepto_escala / eliminar_concepto_escala / listar_conceptos_escala
--                                  public   RPC (no almacenan datos). Las dos de escritura son SECURITY DEFINER: verifican `edicion`
--                                  en `productos` y toman organización y persona de la SESIÓN. `listar_…` es SECURITY INVOKER.
--   private.validar_unidades_producto_escalas / validar_unidades_concepto
--                                  private  disparadores de respaldo de la unicidad de unidades efectivas por producto (D4/D20).
--
-- Reglas: D3 (nombre único sin distinguir mayúsculas ni espacios sobrantes; unidades de 2 a 100000; % de 0 a menos de 100 con
-- hasta 9 decimales), D4 (dos escalas de un producto no repiten unidades efectivas: propias o generales) y D19 (mientras no exista
-- el aviso de F-PRE-28, un concepto en uso solo admite cambiar el nombre).
--
-- Códigos de error: 42501 sin `edicion` en productos (o sin lectura al listar); 22023 regla de negocio con `hint` (nombre_vacio,
-- nombre_largo, nombre_repetido, unidades_invalidas, descuento_invalido, concepto_en_uso); PT404 el concepto no existe o es de otra
-- organización (mismo error para «ajeno» e «inexistente»); 23505 unidades efectivas repetidas en un producto.
--
-- Exportación total (MSF-817): decisión por columna en `private.exportacion_total_columnas`; son datos de la organización sin secretos.
--
-- Migración aditiva. Reversión (migración posterior; exportar antes los datos):
--   delete from public.tipos_evento_actividad where tipo in ('concepto_escala.creado', 'concepto_escala.editado', 'concepto_escala.eliminado');
--   delete from private.exportacion_total_columnas where esquema = 'dominio' and tabla in ('conceptos_escala', 'producto_escalas');
--   drop function public.listar_conceptos_escala();
--   drop function public.eliminar_concepto_escala(uuid);
--   drop function public.guardar_concepto_escala(uuid, text, integer, numeric);
--   drop table dominio.producto_escalas;
--   drop table dominio.conceptos_escala;
--   drop function private.validar_unidades_producto_escalas();
--   drop function private.validar_unidades_concepto();

create table if not exists dominio.conceptos_escala (
  id uuid primary key default gen_random_uuid(),
  organizacion_id uuid not null references public.organizaciones (id) on delete cascade,
  nombre text not null
    constraint conceptos_escala_nombre_valido check (nombre = btrim(nombre) and nombre <> '' and char_length(nombre) <= 60),
  nombre_normalizado text generated always as (lower(btrim(nombre))) stored,
  unidades integer not null
    constraint conceptos_escala_unidades_rango check (unidades between 2 and 100000),
  descuento_pct numeric(13, 9) not null
    constraint conceptos_escala_descuento_rango check (descuento_pct >= 0 and descuento_pct < 100),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint conceptos_escala_id_organizacion_uq unique (id, organizacion_id),
  constraint conceptos_escala_nombre_uq unique (organizacion_id, nombre_normalizado)
);

comment on table dominio.conceptos_escala is
  'F-PRE-26: concepto de descuento por cantidad de la organización (nombre único sin distinguir mayúsculas ni espacios, unidades de 2 o más y % general de 0 a menos de 100). Escritura solo por RPC.';

create table if not exists dominio.producto_escalas (
  producto_id uuid not null,
  concepto_id uuid not null,
  organizacion_id uuid not null references public.organizaciones (id) on delete cascade,
  unidades integer
    constraint producto_escalas_unidades_rango check (unidades is null or unidades between 2 and 100000),
  descuento_pct numeric(13, 9)
    constraint producto_escalas_descuento_rango check (descuento_pct is null or (descuento_pct >= 0 and descuento_pct < 100)),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (producto_id, concepto_id),
  constraint producto_escalas_producto_fk foreign key (producto_id, organizacion_id)
    references dominio.productos (id, organizacion_id) on delete cascade,
  constraint producto_escalas_concepto_fk foreign key (concepto_id, organizacion_id)
    references dominio.conceptos_escala (id, organizacion_id) on delete restrict
);

comment on table dominio.producto_escalas is
  'F-PRE-26: escala de un producto = concepto elegido más valores propios; unidades y descuento_pct nulos usan el general del concepto (D2). Escritura solo por RPC.';

-- Conteo de uso por concepto (impacto, eliminar) y escalas de un producto; también cubre la clave foránea hacia `organizaciones`.
create index if not exists producto_escalas_org_concepto_idx on dominio.producto_escalas (organizacion_id, concepto_id);
create index if not exists producto_escalas_concepto_fk_idx on dominio.producto_escalas (concepto_id, organizacion_id);
create index if not exists producto_escalas_producto_fk_idx on dominio.producto_escalas (producto_id, organizacion_id);

alter table dominio.conceptos_escala enable row level security;
alter table dominio.producto_escalas enable row level security;

drop policy if exists conceptos_escala_select on dominio.conceptos_escala;
create policy conceptos_escala_select on dominio.conceptos_escala
  for select to authenticated
  using (
    organizacion_id = (select private.organizacion_id())
    and (select private.nivel_seccion('productos')) in ('lectura', 'edicion')
  );

drop policy if exists producto_escalas_select on dominio.producto_escalas;
create policy producto_escalas_select on dominio.producto_escalas
  for select to authenticated
  using (
    organizacion_id = (select private.organizacion_id())
    and (select private.nivel_seccion('productos')) in ('lectura', 'edicion')
  );

grant usage on schema dominio to authenticated;

revoke all on dominio.conceptos_escala from public, anon, authenticated;
revoke all on dominio.producto_escalas from public, anon, authenticated;
grant select on dominio.conceptos_escala to authenticated;
grant select on dominio.producto_escalas to authenticated;
-- service_role (API admin) opera las tablas como toda tabla operativa de dominio (pgTAP `service_role_privilegios`).
grant select, insert, update, delete on dominio.conceptos_escala to service_role;
grant select, insert, update, delete on dominio.producto_escalas to service_role;

-- Exportación total de la organización (MSF-817): decisión por columna. `nombre_normalizado` es generada: se recalcula de `nombre`.
insert into private.exportacion_total_columnas (esquema, tabla, columna, exportar, motivo)
select 'dominio', c.relname::text, a.attname::text,
       not (c.relname = 'conceptos_escala' and a.attname = 'nombre_normalizado'),
       case when c.relname = 'conceptos_escala' and a.attname = 'nombre_normalizado' then 'Columna generada: se recalcula desde nombre' end
  from pg_catalog.pg_class c
  join pg_catalog.pg_attribute a on a.attrelid = c.oid and a.attnum > 0 and not a.attisdropped
 where c.relnamespace = 'dominio'::regnamespace
   and c.relname in ('conceptos_escala', 'producto_escalas')
on conflict do nothing;

-- Eventos de Actividad (FR-010): no sensibles; el detalle lleva solo conteos, nunca nombres de concepto ni importes.
insert into public.tipos_evento_actividad (tipo, sensible, descripcion) values
  ('concepto_escala.creado', false, 'Concepto de escala creado'),
  ('concepto_escala.editado', false, 'Concepto de escala editado'),
  ('concepto_escala.eliminado', false, 'Concepto de escala eliminado')
on conflict (tipo) do nothing;

-- ============================================================================
-- Unicidad de unidades efectivas por producto (D4/D20): respaldo de las RPC
-- ============================================================================

-- Unidades efectivas = propias o, si son nulas, las generales del concepto. Dos escalas de un producto no pueden repetirlas.
create or replace function private.validar_unidades_producto_escalas()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_efectivas integer;
begin
  -- Serializa las escrituras de un mismo producto para que dos sesiones no se crucen en la comprobación.
  perform pg_advisory_xact_lock(hashtextextended(new.producto_id::text, 0));

  select coalesce(new.unidades, c.unidades) into v_efectivas
    from dominio.conceptos_escala c
   where c.id = new.concepto_id and c.organizacion_id = new.organizacion_id;

  if v_efectivas is not null and exists (
    select 1
      from dominio.producto_escalas pe
      join dominio.conceptos_escala c on c.id = pe.concepto_id and c.organizacion_id = pe.organizacion_id
     where pe.producto_id = new.producto_id
       and pe.concepto_id <> new.concepto_id
       and coalesce(pe.unidades, c.unidades) = v_efectivas
  ) then
    raise exception 'El producto ya tiene una escala desde % unidades.', v_efectivas
      using errcode = '23505', hint = 'unidades_repetidas';
  end if;
  return new;
end;
$$;

revoke execute on function private.validar_unidades_producto_escalas() from public, anon, authenticated;

drop trigger if exists producto_escalas_unidades_unicas on dominio.producto_escalas;
create trigger producto_escalas_unidades_unicas
  before insert or update of unidades, concepto_id, producto_id on dominio.producto_escalas
  for each row execute function private.validar_unidades_producto_escalas();

-- Cambiar las unidades generales de un concepto no puede dejar a ningún producto con unidades repetidas.
create or replace function private.validar_unidades_concepto()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_productos integer;
begin
  -- Mismo candado por producto que el disparador de `producto_escalas` (en orden, sin interbloqueo): una escala que se inserta en
  -- paralelo no se cruza con este cambio de unidades.
  perform pg_advisory_xact_lock(hashtextextended(x.producto_id::text, 0))
    from (select distinct pe.producto_id from dominio.producto_escalas pe where pe.concepto_id = new.id order by 1) x;

  select count(distinct a.producto_id)::integer into v_productos
    from dominio.producto_escalas a
    join dominio.conceptos_escala ca on ca.id = a.concepto_id and ca.organizacion_id = a.organizacion_id
    join dominio.producto_escalas b on b.producto_id = a.producto_id and b.concepto_id <> a.concepto_id
    join dominio.conceptos_escala cb on cb.id = b.concepto_id and cb.organizacion_id = b.organizacion_id
   where (a.concepto_id = new.id or b.concepto_id = new.id)
     and coalesce(a.unidades, ca.unidades) = coalesce(b.unidades, cb.unidades);

  if v_productos > 0 then
    raise exception 'Cambiar las unidades dejaría % producto(s) con dos escalas desde las mismas unidades.', v_productos
      using errcode = '23505', hint = 'unidades_repetidas';
  end if;
  return new;
end;
$$;

revoke execute on function private.validar_unidades_concepto() from public, anon, authenticated;

drop trigger if exists conceptos_escala_unidades_unicas on dominio.conceptos_escala;
create trigger conceptos_escala_unidades_unicas
  after update of unidades on dominio.conceptos_escala
  for each row when (old.unidades is distinct from new.unidades)
  execute function private.validar_unidades_concepto();

-- ============================================================================
-- RPC
-- ============================================================================

-- p_id nulo crea; con id edita. Un concepto en uso solo admite cambiar el nombre (D19) hasta que exista el aviso de F-PRE-28.
create or replace function public.guardar_concepto_escala(p_id uuid, p_nombre text, p_unidades integer, p_descuento_pct numeric)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_organizacion uuid := (select private.organizacion_id());
  v_usuario uuid := (select auth.uid());
  v_nombre text := btrim(coalesce(p_nombre, ''));
  v_actual dominio.conceptos_escala;
  v_id uuid;
  v_usan integer;
  v_total integer;
begin
  if v_organizacion is null or v_usuario is null
     or (select private.nivel_seccion('productos')) <> 'edicion' then
    raise exception 'Tu rol no puede cambiar los conceptos de escala' using errcode = '42501';
  end if;

  if v_nombre = '' then
    raise exception 'Escribí un nombre para el concepto.' using errcode = '22023', hint = 'nombre_vacio';
  end if;
  if char_length(v_nombre) > 60 then
    raise exception 'El nombre del concepto admite hasta 60 caracteres.' using errcode = '22023', hint = 'nombre_largo';
  end if;
  if p_unidades is null or p_unidades < 2 or p_unidades > 100000 then
    raise exception 'Las unidades deben ser 2 o más (hasta 100.000).' using errcode = '22023', hint = 'unidades_invalidas';
  end if;
  if p_descuento_pct is null or p_descuento_pct::text in ('NaN', 'Infinity', '-Infinity')
     or p_descuento_pct < 0 or p_descuento_pct >= 100 or p_descuento_pct <> round(p_descuento_pct, 9) then
    raise exception 'El descuento debe ser de 0 a menos de 100 %%, con hasta 9 decimales.' using errcode = '22023', hint = 'descuento_invalido';
  end if;

  if p_id is null then
    if exists (
      select 1 from dominio.conceptos_escala c
       where c.organizacion_id = v_organizacion and c.nombre_normalizado = lower(v_nombre)
    ) then
      raise exception 'Ya existe un concepto con ese nombre.' using errcode = '22023', hint = 'nombre_repetido';
    end if;

    begin
      insert into dominio.conceptos_escala (organizacion_id, nombre, unidades, descuento_pct)
      values (v_organizacion, v_nombre, p_unidades, p_descuento_pct)
      returning id into v_id;
    exception when unique_violation then
      -- Otra sesión creó el mismo nombre entre la comprobación y el insert.
      raise exception 'Ya existe un concepto con ese nombre.' using errcode = '22023', hint = 'nombre_repetido';
    end;

    select count(*)::integer into v_total from dominio.conceptos_escala c where c.organizacion_id = v_organizacion;
    perform private.insertar_actividad(
      v_organizacion, v_usuario, 'concepto_escala.creado',
      format('Creó un concepto de escala (la organización tiene %s)', v_total), null
    );
    return v_id;
  end if;

  -- Edición: bloquea la fila (serializa con eliminar y con la asignación a productos); la organización de la sesión acota la búsqueda.
  select * into v_actual
    from dominio.conceptos_escala c
   where c.id = p_id and c.organizacion_id = v_organizacion
   for update;
  if not found then
    raise exception 'El concepto no existe' using errcode = 'PT404';
  end if;

  if exists (
    select 1 from dominio.conceptos_escala c
     where c.organizacion_id = v_organizacion and c.nombre_normalizado = lower(v_nombre) and c.id <> p_id
  ) then
    raise exception 'Ya existe un concepto con ese nombre.' using errcode = '22023', hint = 'nombre_repetido';
  end if;

  if v_actual.nombre = v_nombre and v_actual.unidades = p_unidades and v_actual.descuento_pct = p_descuento_pct then
    return p_id;
  end if;

  select count(*)::integer into v_usan
    from dominio.producto_escalas pe
   where pe.concepto_id = p_id and pe.organizacion_id = v_organizacion;
  if v_usan > 0 and (v_actual.unidades <> p_unidades or v_actual.descuento_pct <> p_descuento_pct) then
    raise exception 'Este concepto lo usan % producto(s): por ahora solo se puede cambiar su nombre.', v_usan
      using errcode = '22023', hint = 'concepto_en_uso';
  end if;

  begin
    update dominio.conceptos_escala
       set nombre = v_nombre, unidades = p_unidades, descuento_pct = p_descuento_pct, updated_at = now()
     where id = p_id;
  exception when unique_violation then
    -- Otra sesión tomó el nombre entre la comprobación y el update.
    raise exception 'Ya existe un concepto con ese nombre.' using errcode = '22023', hint = 'nombre_repetido';
  end;

  perform private.insertar_actividad(
    v_organizacion, v_usuario, 'concepto_escala.editado',
    format('Editó un concepto de escala (lo usan %s productos)', v_usan), null
  );
  return p_id;
end;
$$;

comment on function public.guardar_concepto_escala(uuid, text, integer, numeric) is
  'F-PRE-26: crea (p_id nulo) o edita un concepto de escala. Unidades de 2 a 100000, % de 0 a menos de 100 (9 decimales), nombre único sin distinguir mayúsculas ni espacios. Uno en uso solo cambia de nombre. Solo con edición en productos; organización de la sesión. 22023 regla de negocio; PT404 si no existe.';

revoke execute on function public.guardar_concepto_escala(uuid, text, integer, numeric) from public, anon;
grant execute on function public.guardar_concepto_escala(uuid, text, integer, numeric) to authenticated;

create or replace function public.eliminar_concepto_escala(p_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_organizacion uuid := (select private.organizacion_id());
  v_usuario uuid := (select auth.uid());
  v_actual dominio.conceptos_escala;
  v_usan integer;
  v_total integer;
begin
  if v_organizacion is null or v_usuario is null
     or (select private.nivel_seccion('productos')) <> 'edicion' then
    raise exception 'Tu rol no puede cambiar los conceptos de escala' using errcode = '42501';
  end if;

  select * into v_actual
    from dominio.conceptos_escala c
   where c.id = p_id and c.organizacion_id = v_organizacion
   for update;
  if not found then
    raise exception 'El concepto no existe' using errcode = 'PT404';
  end if;

  select count(*)::integer into v_usan
    from dominio.producto_escalas pe
   where pe.concepto_id = p_id and pe.organizacion_id = v_organizacion;
  if v_usan > 0 then
    raise exception 'No se puede eliminar el concepto: lo usan % producto(s).', v_usan
      using errcode = '22023', hint = 'concepto_en_uso';
  end if;

  begin
    delete from dominio.conceptos_escala where id = p_id;
  exception when foreign_key_violation then
    -- Un producto lo tomó entre el conteo y el borrado.
    raise exception 'No se puede eliminar el concepto: está en uso.' using errcode = '22023', hint = 'concepto_en_uso';
  end;

  select count(*)::integer into v_total from dominio.conceptos_escala c where c.organizacion_id = v_organizacion;
  perform private.insertar_actividad(
    v_organizacion, v_usuario, 'concepto_escala.eliminado',
    format('Eliminó un concepto de escala (quedan %s)', v_total), null
  );
end;
$$;

comment on function public.eliminar_concepto_escala(uuid) is
  'F-PRE-26: elimina un concepto de escala que ningún producto usa (RF-PRE-26-3). Solo con edición en productos. 22023 si está en uso; PT404 si no existe o es de otra organización.';

revoke execute on function public.eliminar_concepto_escala(uuid) from public, anon;
grant execute on function public.eliminar_concepto_escala(uuid) to authenticated;

-- Invoker: rige la RLS de quien consulta (organización y productos ≥ lectura); el conteo de uso también.
create or replace function public.listar_conceptos_escala()
returns table (id uuid, nombre text, unidades integer, descuento_pct numeric, en_uso integer)
language plpgsql
stable
security invoker
set search_path = ''
as $$
begin
  if (select private.organizacion_id()) is null
     or (select private.nivel_seccion('productos')) not in ('lectura', 'edicion') then
    raise exception 'Tu rol no puede ver los productos' using errcode = '42501';
  end if;

  return query
  select c.id, c.nombre, c.unidades, c.descuento_pct,
         (select count(*)::integer from dominio.producto_escalas pe
           where pe.concepto_id = c.id and pe.organizacion_id = c.organizacion_id)
    from dominio.conceptos_escala c
   where c.organizacion_id = (select private.organizacion_id())
   order by c.unidades, c.nombre_normalizado, c.id;
end;
$$;

comment on function public.listar_conceptos_escala() is
  'F-PRE-26: conceptos de escala de la organización con su valor general y cuántos productos los usan. 42501 sin acceso a productos.';

revoke execute on function public.listar_conceptos_escala() from public, anon;
grant execute on function public.listar_conceptos_escala() to authenticated;
