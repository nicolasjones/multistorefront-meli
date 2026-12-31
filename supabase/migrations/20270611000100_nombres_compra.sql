-- MSF-1106 (F-STK-20, MSF-1108): «Compra a nombre de» ampliado. Nombres que NO son empresas (Todas las empresas, Mercado Libre y los
-- que agrega el equipo). Son solo un nombre: no crean empresas, no facturan ni separan stock.
--
-- Esquema (Principio VII): negocio del stock -> `dominio`. Las RPC viven en `public`.
-- Privilegios: `authenticated` solo lee (RLS: organización + Stock en lectura o edición); escribe únicamente `crear_nombre_compra`
-- (security definer). `anon` sin acceso; `service_role` opera como las demás tablas de `dominio`.
-- Los dos nombres de sistema (`todas`, `mercado_libre`) los siembra la rutina de alta de organización y son inmutables: un disparador
-- rechaza su UPDATE y su DELETE salvo el borrado en cascada de la baja de la organización (cuando la organización ya no existe).
-- Exportación total: sale entera (lista blanca por columna, MSF-817).
--
-- Migración aditiva. Reversión (migración posterior, solo si ningún ingreso referencia un nombre; ver 20270611000200):
--   drop function public.listar_opciones_compra(text); drop function public.crear_nombre_compra(text);
--   drop trigger organizaciones_sembrar_nombres_compra on public.organizaciones;
--   drop function private.sembrar_nombres_compra_trigger(); drop function private.sembrar_nombres_compra(uuid);
--   delete from private.exportacion_total_columnas where esquema = 'dominio' and tabla = 'nombres_compra';
--   delete from public.tipos_evento_actividad where tipo = 'nombre_compra.creado';
--   drop table dominio.nombres_compra;

create table dominio.nombres_compra (
  id uuid primary key default gen_random_uuid(),
  organizacion_id uuid not null references public.organizaciones (id) on delete cascade,
  nombre text not null check (btrim(nombre) <> '' and nombre = btrim(nombre) and length(nombre) <= 100),
  tipo text not null check (tipo in ('todas', 'mercado_libre', 'agregado')),
  creado_por uuid,
  creado_en timestamptz not null default now(),
  unique (id, organizacion_id)
);

comment on table dominio.nombres_compra is
  'F-STK-20: nombres para «Compra a nombre de» que no son empresas. Solo un nombre: no crea empresas, no factura ni separa stock. Escritura solo por public.crear_nombre_compra.';
comment on column dominio.nombres_compra.tipo is
  'todas | mercado_libre (de sistema, inmutables) | agregado (los que suma el equipo).';

create unique index if not exists nombres_compra_nombre_uq on dominio.nombres_compra (organizacion_id, lower(btrim(nombre)));
create unique index if not exists nombres_compra_sistema_uq on dominio.nombres_compra (organizacion_id, tipo) where tipo <> 'agregado';

alter table dominio.nombres_compra enable row level security;

create policy nombres_compra_select on dominio.nombres_compra
  for select to authenticated
  using (
    organizacion_id = (select private.organizacion_id())
    and (select private.nivel_seccion('stock')) in ('lectura', 'edicion')
  );

grant usage on schema dominio to authenticated;
revoke all on dominio.nombres_compra from public, anon, authenticated;
grant select on dominio.nombres_compra to authenticated;
grant select, insert, update, delete on dominio.nombres_compra to service_role;

-- Los de sistema no se editan ni se borran (salvo la baja de la organización).
create or replace function private.proteger_nombres_compra()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if old.tipo = 'agregado' then
    return case when tg_op = 'DELETE' then old else new end;
  end if;
  if tg_op = 'DELETE' and not exists (select 1 from public.organizaciones o where o.id = old.organizacion_id) then
    return old;
  end if;
  raise exception 'Los nombres de sistema de «Compra a nombre de» no se pueden modificar ni borrar' using errcode = '42501';
end;
$$;
revoke execute on function private.proteger_nombres_compra() from public, anon, authenticated;

create trigger nombres_compra_proteger
  before update or delete on dominio.nombres_compra
  for each row execute function private.proteger_nombres_compra();

-- Siembra: rutina de alta + organizaciones existentes.
create or replace function private.sembrar_nombres_compra(p_organizacion_id uuid)
returns void
language sql
security definer
set search_path = ''
as $$
  insert into dominio.nombres_compra (organizacion_id, nombre, tipo)
  values
    (p_organizacion_id, 'Todas las empresas', 'todas'),
    (p_organizacion_id, 'Mercado Libre', 'mercado_libre')
  on conflict do nothing;
$$;
revoke execute on function private.sembrar_nombres_compra(uuid) from public, anon, authenticated;

create or replace function private.sembrar_nombres_compra_trigger()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform private.sembrar_nombres_compra(new.id);
  return new;
end;
$$;
revoke execute on function private.sembrar_nombres_compra_trigger() from public, anon, authenticated;

create trigger organizaciones_sembrar_nombres_compra
  after insert on public.organizaciones
  for each row execute function private.sembrar_nombres_compra_trigger();

select private.sembrar_nombres_compra(o.id) from public.organizaciones o;

-- Evento de actividad (no sensible).
insert into public.tipos_evento_actividad (tipo, sensible, descripcion) values
  ('nombre_compra.creado', false, 'Nombre agregado para «Compra a nombre de»')
on conflict (tipo) do nothing;

-- Alta de un nombre: normaliza, rechaza vacío, largo, nombre de empresa y tope; un duplicado devuelve el existente.
create or replace function public.crear_nombre_compra(p_nombre text)
returns dominio.nombres_compra
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_organizacion uuid := (select private.organizacion_id());
  v_actor uuid := (select auth.uid());
  v_nombre text := btrim(coalesce(p_nombre, ''));
  v_fila dominio.nombres_compra;
begin
  if v_actor is null or v_organizacion is null
     or (select private.nivel_seccion('stock')) <> 'edicion' then
    raise exception 'Tu rol no puede agregar nombres de compra' using errcode = '42501';
  end if;
  if v_nombre = '' then
    raise exception 'El nombre no puede estar vacío' using errcode = '22023';
  end if;
  if length(v_nombre) > 100 then
    raise exception 'El nombre admite hasta 100 caracteres' using errcode = '22023';
  end if;
  if exists (
    select 1 from dominio.empresas e
     where e.organizacion_id = v_organizacion and lower(btrim(e.nombre)) = lower(v_nombre)
  ) then
    raise exception 'Ese nombre ya es el de una empresa: elegila de la lista' using errcode = '22023';
  end if;

  -- Serializa las altas de la organización para que el tope y el duplicado no se pisen.
  perform pg_advisory_xact_lock(hashtextextended('nombres_compra:' || v_organizacion::text, 0));

  select * into v_fila
    from dominio.nombres_compra n
   where n.organizacion_id = v_organizacion and lower(btrim(n.nombre)) = lower(v_nombre);
  if found then
    return v_fila;
  end if;

  if (select count(*) from dominio.nombres_compra n
       where n.organizacion_id = v_organizacion and n.tipo = 'agregado') >= 200 then
    raise exception 'Llegaste al máximo de 200 nombres agregados' using errcode = '22023';
  end if;

  insert into dominio.nombres_compra (organizacion_id, nombre, tipo, creado_por)
  values (v_organizacion, v_nombre, 'agregado', v_actor)
  returning * into v_fila;

  perform private.registrar_actividad('nombre_compra.creado', format('Se agregó el nombre de compra «%s»', v_nombre), null);
  return v_fila;
end;
$$;

comment on function public.crear_nombre_compra(text) is
  'F-STK-20: agrega un nombre para «Compra a nombre de» (sin duplicados, sin repetir una empresa, hasta 200 por organización). Exige edición en Stock. Un duplicado devuelve el existente.';
revoke execute on function public.crear_nombre_compra(text) from public, anon;
grant execute on function public.crear_nombre_compra(text) to authenticated;

-- Opciones de «Compra a nombre de»: empresas accesibles + nombres de la organización (hasta 50, con búsqueda).
create or replace function public.listar_opciones_compra(p_buscar text default null)
returns table (id uuid, tipo text, nombre text)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_organizacion uuid := (select private.organizacion_id());
  v_buscar text := btrim(coalesce(p_buscar, ''));
  v_patron text;
begin
  if (select auth.uid()) is null or v_organizacion is null
     or (select private.nivel_seccion('stock')) not in ('lectura', 'edicion') then
    raise exception 'Tu rol no puede ver las opciones de compra' using errcode = '42501';
  end if;
  if length(v_buscar) > 100 then
    raise exception 'La búsqueda admite hasta 100 caracteres' using errcode = '22023';
  end if;
  v_patron := '%' || replace(replace(replace(v_buscar, '\', '\\'), '%', '\%'), '_', '\_') || '%';

  return query
  select o.id, o.tipo, o.nombre
    from (
      select e.id, 'empresa'::text as tipo, e.nombre, 1 as orden
        from dominio.empresas e
       where e.organizacion_id = v_organizacion
         and e.id in (select private.empresas_accesibles())
      union all
      select n.id, n.tipo, n.nombre,
             case n.tipo when 'todas' then 2 when 'mercado_libre' then 3 else 4 end
        from dominio.nombres_compra n
       where n.organizacion_id = v_organizacion
    ) o
   where v_buscar = '' or o.nombre ilike v_patron escape '\'
   order by o.orden, lower(o.nombre), o.id
   limit 50;
end;
$$;

comment on function public.listar_opciones_compra(text) is
  'F-STK-20: opciones de «Compra a nombre de» (empresas accesibles y nombres), hasta 50, con búsqueda por texto. Exige lectura o edición en Stock.';
revoke execute on function public.listar_opciones_compra(text) from public, anon;
grant execute on function public.listar_opciones_compra(text) to authenticated;

-- Exportación total (MSF-817): datos de negocio de la organización; cada columna con su decisión.
insert into private.exportacion_total_columnas (esquema, tabla, columna, exportar, motivo)
select 'dominio', c.relname::text, a.attname::text, true, null
  from pg_catalog.pg_class c
  join pg_catalog.pg_attribute a on a.attrelid = c.oid and a.attnum > 0 and not a.attisdropped
 where c.relnamespace = 'dominio'::regnamespace
   and c.relname in ('nombres_compra')
on conflict do nothing;
