-- MSF-1143 (F-NOT-04, épica MSF-1141): la campana lista lo de los últimos 90 días y «Avisos por correo» no ofrece los
-- tipos que no tienen correo.
--
-- Esquema (Principio VII): sin tablas nuevas; se redefinen tres funciones desde su cuerpo vigente:
--   · public.listar_notificaciones y public.contar_notificaciones_sin_leer (20270707000100): suman la ventana de 90 días
--     (el barrido de cada organización borra lo más viejo; esto evita listar lo que todavía no se barrió). El episodio abierto
--     de una alerta viva (`clave_episodio like 'alerta:%'`) queda fuera de la ventana: si no, una alerta persistente
--     desaparecería de la campana y volvería como nueva. El dólar sin cargar solo se lista y cuenta con edición de la cotización.
--   · public.listar_preferencias_aviso (20261210120200): excluye los tipos de canal `solo_campana` (no hay correo que apagar).
--     La escritura (`guardar_preferencia_aviso`) no se endurece (decisión 20).
--
-- Migración aditiva. Reversión (migración posterior): recrear las tres funciones con los cuerpos de las migraciones citadas.

create or replace function public.listar_notificaciones(
  p_limite integer default 20,
  p_antes_de timestamptz default null,
  p_antes_id uuid default null
)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_user uuid := auth.uid();
  v_org uuid := private.organizacion_id();
  v_limite integer := least(greatest(coalesce(p_limite, 20), 1), 50);
  v_total integer;
  v_items jsonb;
begin
  if v_user is null or v_org is null then
    return jsonb_build_object('total', 0, 'items', '[]'::jsonb);
  end if;

  -- Evalúa el acceso una vez por tipo y una vez por persona (empresas), no por fila.
  with visibles as (
    select t.clave
    from public.tipos_aviso t
    where private.nivel_seccion_de_usuario(v_user, t.seccion) <> 'ninguno'
      -- El dólar sin cargar solo lo ve quien edita la cotización (igual que en Inicio), también si le bajaron el permiso después.
      and (t.clave <> 'alerta_dolar_sin_cargar' or private.nivel_seccion_de_usuario(v_user, t.seccion) = 'edicion')
  ),
  empresas as materialized (
    select ea.id from private.empresas_accesibles_de_usuario(v_user) ea(id)
  )
  select
    (select count(*)::int
       from public.avisos_pendientes a
      where a.user_id = v_user and a.organizacion_id = v_org and a.estado <> 'descartado' and (a.creado_en > now() - interval '90 days' or a.clave_episodio like 'alerta:%')
        and a.tipo_aviso in (select clave from visibles)
        and (a.empresa_id is null or a.empresa_id in (select id from empresas))),
    coalesce((
      select jsonb_agg(
        jsonb_build_object(
          'id', x.id, 'tipo_nombre', x.nombre, 'datos', x.datos,
          'creado_en', x.creado_en, 'leido_en', x.leido_en,
          'destino', x.destino, 'empresa_id', x.empresa_id
        ) order by x.creado_en desc, x.id desc)
      from (
        select a.id, t.nombre, a.datos, a.creado_en, a.leido_en,
               coalesce(a.destino, t.destino_base) as destino, a.empresa_id
        from public.avisos_pendientes a
        join public.tipos_aviso t on t.clave = a.tipo_aviso
        where a.user_id = v_user and a.organizacion_id = v_org and a.estado <> 'descartado' and (a.creado_en > now() - interval '90 days' or a.clave_episodio like 'alerta:%')
          and a.tipo_aviso in (select clave from visibles)
          and (a.empresa_id is null or a.empresa_id in (select id from empresas))
          and (p_antes_de is null or (a.creado_en, a.id) < (p_antes_de, coalesce(p_antes_id, 'ffffffff-ffff-ffff-ffff-ffffffffffff'::uuid)))
        order by a.creado_en desc, a.id desc
        limit v_limite
      ) x
    ), '[]'::jsonb)
  into v_total, v_items;

  return jsonb_build_object('total', v_total, 'items', v_items);
end;
$$;

create or replace function public.contar_notificaciones_sin_leer()
returns integer
language sql
stable
security definer
set search_path = ''
as $$
  -- Mismo criterio que `listar_notificaciones`: sección por tipo y empresa accesible, evaluados una vez y no por fila.
  with visibles as (
    select t.clave
    from public.tipos_aviso t
    where auth.uid() is not null
      and private.nivel_seccion_de_usuario(auth.uid(), t.seccion) <> 'ninguno'
      and (t.clave <> 'alerta_dolar_sin_cargar' or private.nivel_seccion_de_usuario(auth.uid(), t.seccion) = 'edicion')
  ),
  empresas as materialized (
    select ea.id from private.empresas_accesibles_de_usuario(auth.uid()) ea(id)
  )
  select count(*)::int
  from public.avisos_pendientes a
  where auth.uid() is not null
    and a.user_id = auth.uid()
    and a.organizacion_id = private.organizacion_id()
    and a.estado <> 'descartado' and (a.creado_en > now() - interval '90 days' or a.clave_episodio like 'alerta:%')
    and a.leido_en is null
    and a.tipo_aviso in (select clave from visibles)
    and (a.empresa_id is null or a.empresa_id in (select id from empresas));
$$;

comment on function public.listar_notificaciones(integer, timestamptz, uuid) is
  'Avisos propios de la sesión de los últimos 90 días, más los episodios abiertos de alertas vivas (sin descartados, sin el dólar sin cargar para quien no edita la cotización, sin tipos sin acceso vigente ni avisos de una empresa a la que ya no accede), del más nuevo al más viejo, por tandas (cursor compuesto p_antes_de + p_antes_id = (creado_en, id) del último ítem; límite máx. 50) + total. Cada ítem trae destino (el propio o el base del tipo) y empresa_id.';
comment on function public.contar_notificaciones_sin_leer() is
  'Cantidad de avisos propios sin leer (mismos filtros que listar_notificaciones: últimos 90 días más los episodios de alertas vivas, sección por tipo, edición para el dólar sin cargar y empresa accesible). Cuenta todo tipo de aviso que la lista muestra.';

create or replace function public.listar_preferencias_aviso()
returns table (tipo text, nombre text, activo boolean)
language sql
stable
security invoker
set search_path = ''
as $$
  select t.clave, t.nombre, coalesce(p.activo, true)
  from public.tipos_aviso t
  left join public.preferencias_aviso p
    on p.tipo_aviso = t.clave and p.user_id = (select auth.uid())
  where (select private.nivel_seccion(t.seccion)) in ('lectura', 'edicion')
    -- MSF-1143: un tipo solo de campana no tiene correo que apagar.
    and t.canal <> 'solo_campana'
  order by t.nombre, t.clave;
$$;

comment on function public.listar_preferencias_aviso() is
  'Tipos de aviso por correo de las secciones que el usuario actual puede ver (nivel >= lectura), con su preferencia; sin fila = encendido. No incluye los tipos de canal solo_campana.';
