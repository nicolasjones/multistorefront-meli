-- MSF-1074 · F-PRE-19 · Margen de rentabilidad por categoría (D5).
--
-- Esquemas (Principio VII): `dominio.categoria_margenes` es dato de negocio (`dominio`); las RPC van en `public`.
-- Guardar un margen de categoría NO cambia ningún precio (R4): los productos calculados alcanzados quedan «desactualizados».
--
-- Migración aditiva. Reversión: `drop function public.guardar_margen_categoria(uuid, numeric), public.listar_margenes_categoria();`,
-- `delete from private.exportacion_total_columnas where tabla = 'categoria_margenes'; drop table dominio.categoria_margenes;`
-- (antes, quitar la migración 20270709000200 que la usa); los tipos de evento se retiran solo si no tienen filas (registro inalterable).

create table if not exists dominio.categoria_margenes (
  categoria_id uuid primary key,
  organizacion_id uuid not null references public.organizaciones (id) on delete cascade,
  margen_pct numeric(7,2) not null check (margen_pct >= 0 and margen_pct <= 1000),
  updated_at timestamptz not null default now(),
  foreign key (categoria_id, organizacion_id) references dominio.categorias (id, organizacion_id) on delete cascade
);
comment on table dominio.categoria_margenes is
  'MSF-1074: margen de rentabilidad de una categoría (una fila solo si tiene margen cargado). Lo hereda la rama hasta tres niveles.';

alter table dominio.categoria_margenes enable row level security;
create policy categoria_margenes_select on dominio.categoria_margenes
  for select to authenticated
  using (organizacion_id = (select private.organizacion_id())
         and (select private.nivel_seccion('rentabilidad')) in ('lectura', 'edicion'));
revoke all on dominio.categoria_margenes from public, anon, authenticated;
create index if not exists categoria_margenes_categoria_org_idx on dominio.categoria_margenes (categoria_id, organizacion_id);
create index if not exists categoria_margenes_org_idx on dominio.categoria_margenes (organizacion_id);
grant select on dominio.categoria_margenes to authenticated;
grant select, insert, update, delete on dominio.categoria_margenes to service_role;

insert into private.exportacion_total_columnas (esquema, tabla, columna, exportar, motivo)
select 'dominio', 'categoria_margenes', c, true, null
  from unnest(array['categoria_id', 'organizacion_id', 'margen_pct', 'updated_at']) c
on conflict do nothing;

insert into public.tipos_evento_actividad (tipo, sensible, descripcion) values
  ('precio.calculo_guardado', false, 'Se guardó el cálculo de precio de un producto (sin importes)'),
  ('categoria.margen_guardado', false, 'Se cambió el margen de rentabilidad de una categoría (sin importes)')
on conflict (tipo) do nothing;

create function public.guardar_margen_categoria(p_categoria uuid, p_margen numeric)
returns jsonb
language plpgsql security definer
set search_path = ''
as $$
declare
  v_org uuid := (select private.organizacion_id());
  v_actor uuid := (select auth.uid());
  v_nombre text;
begin
  if v_actor is null or v_org is null or (select private.nivel_seccion('rentabilidad')) <> 'edicion' then
    raise exception 'Tu rol no puede cargar márgenes' using errcode = '42501';
  end if;
  if p_margen is not null and (p_margen = 'NaN'::numeric or p_margen < 0 or p_margen > 1000 or p_margen <> round(p_margen, 2)) then
    raise exception 'El margen debe estar entre 0 y 1000, con hasta 2 decimales' using errcode = '22023';
  end if;
  select c.nombre into v_nombre from dominio.categorias c where c.id = p_categoria and c.organizacion_id = v_org for update;
  if not found then
    raise exception 'La categoría no existe' using errcode = 'PT404';
  end if;
  if p_margen is null then
    delete from dominio.categoria_margenes where categoria_id = p_categoria and organizacion_id = v_org;
  else
    insert into dominio.categoria_margenes as m (categoria_id, organizacion_id, margen_pct)
    values (p_categoria, v_org, p_margen)
    on conflict (categoria_id) do update set margen_pct = excluded.margen_pct, updated_at = now();
  end if;
  perform private.insertar_actividad(v_org, v_actor, 'categoria.margen_guardado',
    case when p_margen is null then format('Se quitó el margen de la categoría %s', v_nombre)
         else format('Se cargó un margen para la categoría %s', v_nombre) end, null);
  return jsonb_build_object('categoria_id', p_categoria, 'margen_pct', p_margen);
end;
$$;

create function public.listar_margenes_categoria()
returns table (categoria_id uuid, nombre text, padre_id uuid, margen_pct numeric, productos_calculados bigint)
language plpgsql stable security definer
set search_path = ''
as $$
declare
  v_org uuid := (select private.organizacion_id());
begin
  if (select auth.uid()) is null or v_org is null or (select private.nivel_seccion('rentabilidad')) not in ('lectura', 'edicion') then
    raise exception 'Tu rol no puede ver los márgenes' using errcode = '42501';
  end if;
  return query
    select c.id, c.nombre, c.padre_id, m.margen_pct,
           (select count(*) from dominio.productos p
              join dominio.producto_precio_calculo k on k.producto_id = p.id and k.organizacion_id = p.organizacion_id and k.modo = 'calculado'
             where p.categoria_id = c.id and p.organizacion_id = v_org and p.activo)
      from dominio.categorias c
      left join dominio.categoria_margenes m on m.categoria_id = c.id and m.organizacion_id = c.organizacion_id
     where c.organizacion_id = v_org
     order by c.posicion, c.nombre;
end;
$$;

revoke execute on function public.guardar_margen_categoria(uuid, numeric) from public, anon;
revoke execute on function public.listar_margenes_categoria() from public, anon;
grant execute on function public.guardar_margen_categoria(uuid, numeric) to authenticated;
grant execute on function public.listar_margenes_categoria() to authenticated;
