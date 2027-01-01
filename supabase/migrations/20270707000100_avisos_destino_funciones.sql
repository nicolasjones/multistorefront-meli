-- MSF-1142 · F-NOT-03 (RF-NOT-03-2, RF-NOT-03-3): funciones de avisos con destino y empresa del contenido.
--
-- Esquema (Principio VII): no crea tablas. Redefine funciones de plataforma (`public`/`private`) a partir de sus cuerpos VIGENTES:
--   * `private.emitir_aviso` (20261210130300): suma `p_destino` (5.º argumento opcional) y guarda `destino` y `empresa_id`.
--     Se hace `drop` de la firma anterior y `create` de la nueva: un `create or replace` dejaría dos sobrecargas ambiguas.
--     Todo lo demás (destinatarios con correo, preferencias, agrupación, alcance por empresa) se conserva tal cual.
--   * `private.emitir_aviso_consulta` (20270618000000) y `private.emitir_aviso_presupuesto_tienda` (20270507130100): pasan su destino.
--   * `public.listar_notificaciones` y `public.contar_notificaciones_sin_leer` (20270217300002 / 20270217300005): devuelven `destino`
--     (el propio o el base del tipo) y `empresa_id`, y excluyen los avisos de una empresa a la que la persona ya no accede.
-- `marcar_notificaciones_leidas` no cambia. Mismos privilegios que las versiones vigentes.
--
-- Migración aditiva.
-- Reversión: en una migración posterior, recrear `private.emitir_aviso(text, uuid, jsonb, uuid)` con el cuerpo de
-- 20261210130300, las dos funciones de emisión con los cuerpos de 20270618000000 y 20270507130100 y las dos de la campana con los de
-- 20270217300002 y 20270217300005.

drop function if exists private.emitir_aviso(text, uuid, jsonb, uuid);

create function private.emitir_aviso(
  p_tipo text,
  p_organizacion uuid,
  p_datos jsonb,
  p_empresa uuid default null,
  p_destino text default null
)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_seccion text;
  v_destinatario uuid;
  v_encolados integer := 0;
  v_grupo uuid;
  v_vence timestamptz;
begin
  select t.seccion into v_seccion from public.tipos_aviso t where t.clave = p_tipo;
  if not found then
    raise exception 'Tipo de aviso desconocido' using errcode = '22023';
  end if;

  -- Nunca se amplía el alcance por error: una empresa de otra organización no emite.
  if p_empresa is not null and not exists (
    select 1 from dominio.empresas e
    where e.id = p_empresa and e.organizacion_id = p_organizacion
  ) then
    raise exception 'La empresa no pertenece a la organización' using errcode = '22023';
  end if;

  for v_destinatario in
    select u.user_id
    from public.usuarios_organizacion u
    join auth.users a on a.id = u.user_id
    where u.organizacion_id = p_organizacion
      and u.estado = 'activo'
      and btrim(coalesce(a.email, '')) <> ''
      and private.nivel_seccion_de_usuario(u.user_id, v_seccion) <> 'ninguno'
      and (
        p_empresa is null
        or exists (
          select 1 from private.empresas_accesibles_de_usuario(u.user_id) ea(id)
          where ea.id = p_empresa
        )
      )
      and coalesce(
        (select p.activo from public.preferencias_aviso p
          where p.user_id = u.user_id and p.tipo_aviso = p_tipo),
        true
      )
  loop
    -- Evita que dos emisiones simultáneas abran dos grupos para lo mismo.
    perform pg_advisory_xact_lock(hashtextextended(v_destinatario::text || ':' || p_tipo, 0));

    v_grupo := null;
    select a.grupo_id, a.ventana_vence_en into v_grupo, v_vence
    from public.avisos_pendientes a
    where a.user_id = v_destinatario
      and a.tipo_aviso = p_tipo
      and a.organizacion_id = p_organizacion
      and a.estado = 'pendiente'
      and a.ventana_vence_en > now()
    order by a.ventana_vence_en desc
    limit 1;

    if v_grupo is null then
      v_grupo := gen_random_uuid();
      v_vence := now() + (select private.ventana_agrupacion_aviso());
    end if;

    insert into public.avisos_pendientes
      (organizacion_id, user_id, tipo_aviso, grupo_id, datos, ventana_vence_en, creado_en, destino, empresa_id)
    values
      -- clock_timestamp(): el orden de llegada del detalle no se pierde entre avisos de una misma transacción.
      (p_organizacion, v_destinatario, p_tipo, v_grupo, coalesce(p_datos, '{}'::jsonb), v_vence, clock_timestamp(), p_destino, p_empresa);
    v_encolados := v_encolados + 1;
  end loop;

  return v_encolados;
end;
$$;

comment on function private.emitir_aviso(text, uuid, jsonb, uuid, text) is
  'Encola un aviso para cada destinatario con acceso a la sección del tipo y preferencia encendida, agrupando por destinatario + tipo en la ventana de private.ventana_agrupacion_aviso(). Con p_empresa, solo destinatarios con acceso a esa empresa (y el aviso la guarda). Con p_destino, el aviso lleva a esa ruta interna (formato cerrado, lo verifica un check). Devuelve la cantidad de destinatarios. Solo para funciones security definer de otros componentes.';

revoke execute on function private.emitir_aviso(text, uuid, jsonb, uuid, text) from public, anon, authenticated;

create or replace function private.emitir_aviso_consulta(p_consulta_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  c_max_lineas constant integer := 10;
  v_c dominio.consultas%rowtype;
  v_empresa text;
  v_producto text;
  v_resumen text;
  v_total integer;
  v_cliente text;
begin
  select * into v_c from dominio.consultas c where c.id = p_consulta_id;
  if not found then
    return;
  end if;

  select e.nombre into v_empresa
    from dominio.empresas e
   where e.id = v_c.empresa_id and e.organizacion_id = v_c.organizacion_id;

  if v_c.producto_id is not null then
    select p.nombre into v_producto
      from dominio.productos p
     where p.id = v_c.producto_id and p.organizacion_id = v_c.organizacion_id;
  end if;

  if v_c.origen = 'pedido' then
    select count(*)::integer into v_total from dominio.consulta_items i where i.consulta_id = v_c.id;
    select string_agg(l.cantidad::text || ' × ' || l.descripcion || coalesce(' (' || l.sku || ')', ''), ' · ' order by l.orden)
      into v_resumen
      from (select i.orden, i.cantidad, i.descripcion, i.sku
              from dominio.consulta_items i
             where i.consulta_id = v_c.id
             order by i.orden
             limit c_max_lineas) l;
    if v_total > c_max_lineas then
      v_resumen := v_resumen || ' · y ' || (v_total - c_max_lineas)::text || ' más';
    end if;
    if v_c.cliente_id is not null then
      select 'Nº ' || cl.numero::text || ' · ' || cl.nombre into v_cliente
        from dominio.clientes cl
       where cl.id = v_c.cliente_id and cl.organizacion_id = v_c.organizacion_id;
    end if;
  end if;

  begin
    perform private.emitir_aviso(
      'consulta_nueva',
      v_c.organizacion_id,
      jsonb_strip_nulls(jsonb_build_object(
        'Empresa', v_empresa,
        'Origen', case v_c.origen when 'whatsapp' then 'WhatsApp' when 'pedido' then 'Pedido de la tienda' when 'error' then 'Error reportado' else 'Formulario de contacto' end,
        'Nombre', v_c.nombre,
        'Contacto', v_c.contacto,
        'Producto', v_producto,
        'Pedido', v_resumen,
        'Cliente', v_cliente,
        'Mensaje', left(nullif(btrim(coalesce(v_c.mensaje, '')), ''), 300)
      )),
      v_c.empresa_id,
      -- MSF-1142: el aviso lleva a la consulta (Consultas abre el detalle con ?consulta=).
      '/consultas?consulta=' || v_c.id::text
    );
  exception when others then
    -- Solo sqlstate: sqlerrm puede traer datos del visitante.
    raise warning 'No se pudo emitir el aviso de la consulta %: %', v_c.id, sqlstate;
  end;
end;
$$;

create or replace function private.emitir_aviso_presupuesto_tienda(p_comprobante_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  -- Mismo conjunto que usa el evento de Actividad: controles, separadores de línea y marcas de dirección fuera de los valores del correo.
  c_prohibidos constant text := '[\u0001-\u001f\u007f-\u009f؜​-‏  ‪-‮⁠⁦-⁩﻿]';
  v_c record;
  v_empresa text;
  v_cliente text;
begin
  begin
    -- Solo un presupuesto con el vínculo real de la tienda (nunca un comprobante de panel), y la organización sale de él.
    select c.id, c.organizacion_id, c.empresa_id, c.cliente_id, c.numero, c.total_con_iva into v_c
      from dominio.comprobantes_venta c
      join dominio.presupuestos_tienda pt on pt.comprobante_id = c.id and pt.organizacion_id = c.organizacion_id
     where c.id = p_comprobante_id and c.tipo = 'presupuesto';
    if not found then
      return;
    end if;

    select e.nombre into v_empresa
      from dominio.empresas e
     where e.id = v_c.empresa_id and e.organizacion_id = v_c.organizacion_id;

    select 'Nº ' || cl.numero::text || ' · ' || btrim(regexp_replace(coalesce(cl.nombre, ''), c_prohibidos, ' ', 'g')) into v_cliente
      from dominio.clientes cl
     where cl.id = v_c.cliente_id and cl.organizacion_id = v_c.organizacion_id;

    perform private.emitir_aviso(
      'presupuesto_tienda_nuevo',
      v_c.organizacion_id,
      jsonb_strip_nulls(jsonb_build_object(
        'Empresa', left(v_empresa, 120),
        'Presupuesto', v_c.numero,
        'Cliente', left(v_cliente, 160),
        'Total', round(v_c.total_con_iva, 2)::text
      )),
      v_c.empresa_id,
      -- MSF-1142: el aviso lleva al presupuesto.
      '/ventas/comprobantes/' || v_c.id::text
    );
  exception when others then
    -- Solo sqlstate: sqlerrm puede traer datos del cliente. El alta del presupuesto sigue.
    raise warning 'No se pudo emitir el aviso del presupuesto %: %', p_comprobante_id, sqlstate;
  end;
end;
$$;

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
  ),
  empresas as materialized (
    select ea.id from private.empresas_accesibles_de_usuario(v_user) ea(id)
  )
  select
    (select count(*)::int
       from public.avisos_pendientes a
      where a.user_id = v_user and a.organizacion_id = v_org and a.estado <> 'descartado'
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
        where a.user_id = v_user and a.organizacion_id = v_org and a.estado <> 'descartado'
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
  ),
  empresas as materialized (
    select ea.id from private.empresas_accesibles_de_usuario(auth.uid()) ea(id)
  )
  select count(*)::int
  from public.avisos_pendientes a
  where auth.uid() is not null
    and a.user_id = auth.uid()
    and a.organizacion_id = private.organizacion_id()
    and a.estado <> 'descartado'
    and a.leido_en is null
    and a.tipo_aviso in (select clave from visibles)
    and (a.empresa_id is null or a.empresa_id in (select id from empresas));
$$;

comment on function public.listar_notificaciones(integer, timestamptz, uuid) is
  'Avisos propios de la sesión (sin descartados, sin tipos sin acceso vigente ni avisos de una empresa a la que ya no accede), del más nuevo al más viejo, por tandas (cursor compuesto p_antes_de + p_antes_id = (creado_en, id) del último ítem; límite máx. 50) + total. Cada ítem trae destino (el propio o el base del tipo) y empresa_id.';
comment on function public.contar_notificaciones_sin_leer() is
  'Cantidad de avisos propios sin leer (mismos filtros que listar_notificaciones: sección por tipo y empresa accesible).';
