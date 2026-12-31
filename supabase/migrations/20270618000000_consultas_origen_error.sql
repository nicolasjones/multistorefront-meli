-- MSF-1091 · F-TDA-28 (MSF-1092) · Reportar un error desde la tienda: el reporte es una consulta (D1, D4 de decisiones.md).
--
-- Esquema (Principio VII, re-verificado): `dominio.consultas` es dominio y se ALTERA (no se crea tabla); la fila de la bandera
-- `tienda_reportar_error` es configuración de plataforma (`public.banderas_plataforma`, solo datos).
--
--   * `origen` suma `error` (consultas_origen_check). `consultas_mensaje_requerido` no cambia: la exención sigue siendo
--     ('whatsapp', 'pedido'), así que un reporte exige descripción.
--   * `nombre` y `contacto` pasan a admitir NULL, y solo con `origen = 'error'`: los `check` en línea (`consultas_nombre_check`,
--     `consultas_contacto_check`) se reemplazan por `consultas_nombre_ck` y `consultas_contacto_ck`, que conservan las reglas de
--     longitud y no vacío para cualquier valor no nulo. Un `insert` de otro origen con nulos sigue fallando.
--   * Columna nueva `pagina` ('ficha' | 'carrito'), nulable, desde dónde se reportó el error.
--   * Índice `(empresa_id, origen, created_at)` para contar los reportes de las últimas 24 h por tienda (tope diario).
--   * `private.anonimizar_consultas_antiguas` y `private.suprimir_titular_tienda` se redefinen partiendo de su versión vigente
--     (20270507220300 y 20270527000000): `error` conserva `mensaje = '[anonimizado]'` (como `formulario`, porque la base exige
--     mensaje), un nombre o contacto nulo se queda nulo y las comparaciones usan `is not distinct from` / `coalesce` para que una
--     fila con nulos no aborte ni se salte el lote. Mismos grants (`create or replace` los conserva).
--   * Decisión de exportación total para la columna `pagina` (exportable).
--   * Fila `tienda_reportar_error` en `public.banderas_plataforma`, APAGADA (D5).
--
--   * `private.emitir_aviso_consulta` (vigente en 20270321100300) rotula el origen `error` como «Error reportado» (igual que la bandeja); con nombre y
--     contacto nulos el aviso los omite (`jsonb_strip_nulls`). Mismos grants.
--
-- Migración aditiva. Reversión funcional: apagar la bandera (los datos se conservan). Reversión de esquema (migración posterior;
-- exportar y borrar ANTES las filas `origen = 'error'`, decisión del dueño):
--   delete from dominio.consultas where origen = 'error';
--   drop index dominio.consultas_empresa_origen_creada_idx;
--   alter table dominio.consultas drop constraint consultas_pagina_ck, drop column pagina,
--     drop constraint consultas_nombre_ck, drop constraint consultas_contacto_ck, drop constraint consultas_origen_check;
--   alter table dominio.consultas alter column nombre set not null, alter column contacto set not null,
--     add constraint consultas_origen_check check (origen in ('formulario', 'whatsapp', 'pedido')),
--     add constraint consultas_nombre_check check (btrim(nombre) <> '' and length(nombre) <= 120),
--     add constraint consultas_contacto_check check (btrim(contacto) <> '' and length(contacto) <= 200);
--   y recrear las dos funciones con las definiciones de 20270507220300 y 20270527000000.

alter table dominio.consultas drop constraint if exists consultas_origen_check;
alter table dominio.consultas
  add constraint consultas_origen_check check (origen in ('formulario', 'whatsapp', 'pedido', 'error'));

alter table dominio.consultas drop constraint if exists consultas_nombre_check;
alter table dominio.consultas drop constraint if exists consultas_contacto_check;
alter table dominio.consultas alter column nombre drop not null;
alter table dominio.consultas alter column contacto drop not null;
alter table dominio.consultas
  add constraint consultas_nombre_ck check (
    (nombre is null and origen = 'error')
    or (nombre is not null and btrim(nombre) <> '' and length(nombre) <= 120)),
  add constraint consultas_contacto_ck check (
    (contacto is null and origen = 'error')
    or (contacto is not null and btrim(contacto) <> '' and length(contacto) <= 200));

alter table dominio.consultas add column if not exists pagina text;
alter table dominio.consultas
  add constraint consultas_pagina_ck check (pagina is null or pagina in ('ficha', 'carrito'));
comment on column dominio.consultas.pagina is
  'MSF-1092: pantalla de la tienda desde la que se reportó el error (ficha o carrito). Solo lo llena la RPC de reportes (origen = error).';
comment on column dominio.consultas.nombre is
  'Nombre de quien escribió (dato personal). Nulo solo en reportes de error (origen = error), donde es opcional.';
comment on column dominio.consultas.contacto is
  'Correo o teléfono del visitante (dato personal). Nulo solo en reportes de error (origen = error), donde es opcional.';

-- Exportación total de la organización: decisión por columna (la prueba de completitud falla si falta). `pagina` no es dato personal.
insert into private.exportacion_total_columnas (esquema, tabla, columna, exportar, motivo)
values ('dominio', 'consultas', 'pagina', true, null)
on conflict do nothing;

create index if not exists consultas_empresa_origen_creada_idx on dominio.consultas (empresa_id, origen, created_at desc);

insert into public.banderas_plataforma (clave, activa, descripcion) values
  ('tienda_reportar_error', false, 'Reportar un error desde la ficha y el carrito de la tienda (MSF-1092): el reporte llega a Consultas. Apagada por defecto; solo se enciende en dev.')
on conflict (clave) do nothing;

create or replace function private.anonimizar_consultas_antiguas(p_meses integer default 24)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_corte timestamptz;
  v_total integer := 0;
  r record;
begin
  if p_meses is null or p_meses < 12 then
    raise exception 'El plazo de retención de consultas no puede ser menor a 12 meses' using errcode = '22023', hint = 'p_meses';
  end if;
  v_corte := pg_catalog.now() - pg_catalog.make_interval(months => p_meses);

  for r in
    with anonimizadas as (
      update dominio.consultas c
         set nombre = case when c.nombre is null then null else '[anonimizado]' end,
             contacto = case when c.contacto is null then null else '[anonimizado]' end,
             mensaje = case when c.origen in ('formulario', 'error') then '[anonimizado]' else null end,
             nota_interna = null,
             cliente_id = null,
             contacto_id = null
       where c.updated_at < v_corte
         and not (c.nombre is not distinct from case when c.nombre is null then null else '[anonimizado]' end
                  and c.contacto is not distinct from case when c.contacto is null then null else '[anonimizado]' end
                  and c.mensaje is not distinct from case when c.origen in ('formulario', 'error') then '[anonimizado]' else null end
                  and c.nota_interna is null and c.cliente_id is null and c.contacto_id is null)
      returning c.organizacion_id
    )
    select a.organizacion_id, count(*)::integer as cantidad
      from anonimizadas a
     group by a.organizacion_id
  loop
    v_total := v_total + r.cantidad;
    perform private.insertar_actividad(
      r.organizacion_id,
      null,
      'sistema.consultas_anonimizadas',
      format('Anonimizó %s %s sin actividad en los últimos %s meses', r.cantidad,
             case when r.cantidad = 1 then 'consulta' else 'consultas' end, p_meses)
    );
  end loop;
  return v_total;
end;
$$;

create or replace function private.suprimir_titular_tienda(p_organizacion uuid, p_contacto text, p_simular boolean default false)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_contacto text := lower(btrim(coalesce(p_contacto, '')));
  v_contactos text[] := '{}'::text[];
  v_clientes uuid[] := '{}'::uuid[];
  v_consultas uuid[] := '{}'::uuid[];
  v_presupuestos integer := 0;
  v_total integer := 0;
  v_items integer := 0;
  v_av_borrados integer := 0;
  v_av_limpiados integer := 0;
  v_simular boolean := coalesce(p_simular, false);
begin
  if p_organizacion is null then
    raise exception 'Falta la organización' using errcode = '22023';
  end if;
  if v_contacto = '' then
    raise exception 'Falta el contacto del titular' using errcode = '22023';
  end if;
  if position('@' in v_contacto) = 0 and pg_catalog.length(pg_catalog.regexp_replace(v_contacto, '\D', '', 'g')) < 8 then
    raise exception 'El contacto debe ser un correo o un teléfono de al menos 8 dígitos' using errcode = '22023';
  end if;

  -- El titular puede tener cuenta web o ficha de cliente (de ahí salen sus consultas y presupuestos) o ninguna.
  select coalesce(array_agg(distinct c.id), '{}'::uuid[])
    into v_clientes
    from (
      select cc.cliente_id as id
        from public.cuentas_cliente cc
        join auth.users au on au.id = cc.auth_user_id
       where cc.organizacion_id = p_organizacion
         and (private.coincide_contacto(au.email, v_contacto)
              or private.coincide_contacto(au.phone, v_contacto))
      union
      select cl.id
        from dominio.clientes cl
       where cl.organizacion_id = p_organizacion
         and (private.coincide_contacto(cl.correo, v_contacto)
              or private.coincide_contacto(cl.telefono, v_contacto)
              or private.coincide_contacto(cl.celular, v_contacto))
    ) c;

  -- Todos los contactos del titular: el pasado, más los de su ficha y su cuenta web (quien escribió por teléfono y por correo
  -- es la misma persona).
  select coalesce(array_agg(distinct x.contacto) filter (where x.contacto is not null), '{}'::text[])
    into v_contactos
    from (
      select v_contacto as contacto
      union all select cl.correo from dominio.clientes cl where cl.id = any(v_clientes)
      union all select cl.telefono from dominio.clientes cl where cl.id = any(v_clientes)
      union all select cl.celular from dominio.clientes cl where cl.id = any(v_clientes)
      union all
      select au.email from public.cuentas_cliente cc join auth.users au on au.id = cc.auth_user_id
       where cc.organizacion_id = p_organizacion and cc.cliente_id = any(v_clientes)
      union all
      select au.phone from public.cuentas_cliente cc join auth.users au on au.id = cc.auth_user_id
       where cc.organizacion_id = p_organizacion and cc.cliente_id = any(v_clientes)
    ) x;

  select coalesce(array_agg(c.id), '{}'::uuid[])
    into v_consultas
    from dominio.consultas c
   where c.organizacion_id = p_organizacion
     and not (coalesce(c.nombre, '[anonimizado]') = '[anonimizado]' and coalesce(c.contacto, '[anonimizado]') = '[anonimizado]')
     and (
       exists (select 1 from unnest(v_contactos) v(contacto) where private.coincide_contacto(c.contacto, v.contacto))
       or (c.cliente_id is not null and c.cliente_id = any(v_clientes))
     );

  v_total := pg_catalog.cardinality(v_consultas);
  select count(*)::integer into v_items from dominio.consulta_items i where i.consulta_id = any(v_consultas);
  select count(*)::integer into v_av_borrados from public.avisos_pendientes a
   where a.organizacion_id = p_organizacion and a.estado in ('pendiente', 'fallido')
     and exists (select 1 from unnest(v_contactos) v(contacto) where private.coincide_contacto(a.datos ->> 'Contacto', v.contacto));
  select count(*)::integer into v_av_limpiados from public.avisos_pendientes a
   where a.organizacion_id = p_organizacion and a.estado not in ('pendiente', 'fallido')
     and exists (select 1 from unnest(v_contactos) v(contacto) where private.coincide_contacto(a.datos ->> 'Contacto', v.contacto));
  select count(*)::integer into v_presupuestos from dominio.presupuestos_tienda p
   where p.organizacion_id = p_organizacion and p.nota is not null and p.cliente_id = any(v_clientes);

  if not v_simular then
    update dominio.consultas c
       set nombre = case when c.nombre is null then null else '[anonimizado]' end,
           contacto = case when c.contacto is null then null else '[anonimizado]' end,
           mensaje = case when c.origen in ('formulario', 'error') then '[anonimizado]' else null end,
           nota_interna = null,
           cliente_id = null,
           contacto_id = null
     where c.id = any(v_consultas);

    delete from dominio.consulta_items i where i.consulta_id = any(v_consultas);

    -- Cola de avisos: SIEMPRE filtrada por organización (la misma persona puede ser cliente de dos organizaciones).
    delete from public.avisos_pendientes a
     where a.organizacion_id = p_organizacion
       and a.estado in ('pendiente', 'fallido')
       and exists (select 1 from unnest(v_contactos) v(contacto) where private.coincide_contacto(a.datos ->> 'Contacto', v.contacto));

    update public.avisos_pendientes a
       set datos = a.datos - 'Nombre' - 'Contacto' - 'Mensaje' - 'Pedido' - 'Cliente'
     where a.organizacion_id = p_organizacion
       and exists (select 1 from unnest(v_contactos) v(contacto) where private.coincide_contacto(a.datos ->> 'Contacto', v.contacto));

    -- La nota del presupuesto es dato personal; el comprobante de venta no se toca.
    update dominio.presupuestos_tienda p
       set nota = null
     where p.organizacion_id = p_organizacion
       and p.nota is not null
       and p.cliente_id = any(v_clientes);

    if v_total > 0 or v_presupuestos > 0 or v_av_borrados > 0 or v_av_limpiados > 0 then
      perform private.insertar_actividad(
        p_organizacion, null, 'tienda.titular_suprimido',
        format('Suprimió los datos personales de %s consulta(s), %s presupuesto(s) y %s aviso(s) de la tienda a pedido del titular',
               v_total, v_presupuestos, v_av_borrados + v_av_limpiados)
      );
    end if;
  end if;

  return pg_catalog.jsonb_build_object(
    'consultas', v_total, 'items', v_items, 'presupuestos', v_presupuestos,
    'avisos_borrados', v_av_borrados, 'avisos_limpiados', v_av_limpiados,
    'clientes_alcanzados', pg_catalog.cardinality(v_clientes), 'simulacion', v_simular);
end;
$$;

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
      v_c.empresa_id
    );
  exception when others then
    -- Solo sqlstate: sqlerrm puede traer datos del visitante.
    raise warning 'No se pudo emitir el aviso de la consulta %: %', v_c.id, sqlstate;
  end;
end;
$$;
