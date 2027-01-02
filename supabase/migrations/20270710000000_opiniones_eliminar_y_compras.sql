-- MSF-1091 · F-OPI-23 (MSF-1095) · Aprobar con los datos de compra y eliminar (D10, D11, D12, D15 de decisiones.md).
--
-- Esquemas (Principio VII, re-verificado objeto por objeto):
--   * public.eliminar_opinion -> `public`: superficie del panel, igual que `moderar_opinion` y `listar_opiniones`.
--   * public.listar_opiniones (existente) -> `create or replace` con la MISMA firma (sin `drop`: conserva `revoke`/`grant`); parte de la
--     versión vigente (20270341000200, con `dominio.clientes` desde 20270418000401) y agrega `fotos`, `compras` y los datos del cliente.
--   * private.compras_de_opinion -> `private`: helper sin `execute` para la API; lo llama solo `listar_opiniones` (security definer).
--   * tipo de evento `opinion.eliminada` -> fila de `public.tipos_evento_actividad` (catálogo de plataforma; sin cambio de esquema).
--   No se crea ni altera ninguna tabla.
--
-- Seguridad:
--   * Solo el Administrador de la organización lista y elimina (`private.es_administrador_de`): otro rol -> 42501, dentro de la función.
--   * Ninguna respuesta lleva rutas de archivos: `fotos` devuelve solo `foto_id` y `orden` de las fotos CONFIRMADAS; la reserva sin
--     confirmar no aparece. El panel las lee con la política `select` de `storage.objects` (Administrador de la organización).
--   * Compras (D11): líneas de comprobantes `factura` con `anulado_en is null` del MISMO cliente y producto y de la MISMA organización
--     (cualquier tienda) y no en borrador. No cuentan presupuestos. Las notas de crédito no se listan pero restan su cantidad del total. Los datos de
--     compra, el nombre y el correo nunca llegan a la tienda ni a Actividad.
--   * `eliminar_opinion` borra la fila y, por la cascada de la FK, sus fotos; NO devuelve rutas: los archivos quedan huérfanos y los
--     borra el barrido de la Edge Function `opinion-foto` (D15), que dispara la pantalla al confirmar.
--   * El evento `opinion.eliminada` no es sensible y su detalle lleva producto y puntuación, NUNCA el comentario ni el motivo.
--
-- Migración aditiva. Reversión (migración posterior; no se ejecuta en el mismo PR):
--   restaurar `public.listar_opiniones` a la definición de 20270341000200 (con `dominio.clientes`) con `create or replace`;
--   drop function if exists public.eliminar_opinion(uuid, timestamptz);
--   drop function if exists private.compras_de_opinion(uuid, uuid, uuid);
--   delete from public.tipos_evento_actividad where tipo = 'opinion.eliminada';

insert into public.tipos_evento_actividad (tipo, sensible, descripcion) values
  ('opinion.eliminada', false, 'Opinión de un producto eliminada por un administrador, con sus fotos')
on conflict (tipo) do nothing;

-- ============================================================================
-- private.compras_de_opinion
-- ============================================================================
-- Compras de un producto por un cliente dentro de una organización: el total neto de unidades, la cantidad de compras y una fila por
-- compra. Devuelve `{ unidades, compras, omitidas, filas: [{ fecha, cantidad, comprobante_id, comprobante_numero, canal }] }`.
create or replace function private.compras_de_opinion(p_organizacion_id uuid, p_cliente_id uuid, p_producto_id uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  with facturas as (
    select c.id, c.fecha, c.numero, c.canal, c.creado_en, sum(l.cantidad)::integer as cantidad
    from dominio.comprobantes_venta c
    join dominio.comprobantes_venta_lineas l
      on l.comprobante_id = c.id and l.organizacion_id = c.organizacion_id and l.producto_id = p_producto_id
    where c.organizacion_id = p_organizacion_id
      and c.cliente_id = p_cliente_id
      and c.tipo = 'factura'
      and c.anulado_en is null
      and c.estado <> 'borrador'
    group by c.id, c.fecha, c.numero, c.canal, c.creado_en
  ), devuelto as (
    select coalesce(sum(l.cantidad), 0)::integer as cantidad
    from dominio.comprobantes_venta c
    join dominio.comprobantes_venta_lineas l
      on l.comprobante_id = c.id and l.organizacion_id = c.organizacion_id and l.producto_id = p_producto_id
    where c.organizacion_id = p_organizacion_id
      and c.cliente_id = p_cliente_id
      and c.tipo = 'nota_credito'
      and c.anulado_en is null
      and c.estado <> 'borrador'
  )
  select jsonb_build_object(
    'unidades', greatest(coalesce((select sum(f.cantidad) from facturas f), 0) - (select d.cantidad from devuelto d), 0),
    'compras', (select count(*) from facturas),
    -- Hasta las 20 compras más recientes (acota la respuesta de una tanda de 50 opiniones); `unidades` y `compras` son exactos y
    -- `omitidas` dice cuántas compras quedaron fuera de la lista.
    'omitidas', greatest((select count(*) from facturas) - 20, 0),
    'filas', coalesce((
      select jsonb_agg(x.fila order by x.fecha desc, x.creado_en desc, x.id desc)
      from (
        select f.fecha, f.creado_en, f.id,
          jsonb_build_object(
            'fecha', f.fecha,
            'cantidad', f.cantidad,
            'comprobante_id', f.id,
            'comprobante_numero', f.numero,
            'canal', f.canal
          ) as fila
        from facturas f
        order by f.fecha desc, f.creado_en desc, f.id desc
        limit 20
      ) x
    ), '[]'::jsonb)
  );
$$;

comment on function private.compras_de_opinion(uuid, uuid, uuid) is
  'MSF-1095 (D11): compras de un producto por un cliente en una organización (facturas no anuladas de cualquier tienda; los presupuestos no cuentan; las notas de crédito restan). Solo la llama listar_opiniones.';

revoke execute on function private.compras_de_opinion(uuid, uuid, uuid) from public, anon, authenticated;

-- ============================================================================
-- public.listar_opiniones (misma firma)
-- ============================================================================
create or replace function public.listar_opiniones(
  p_estado text default 'pendiente',
  p_empresa_id uuid default null,
  p_desde_creada timestamptz default null,
  p_desde_id uuid default null,
  p_limite integer default 20
)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_org uuid := (select private.organizacion_id());
  v_limite integer := least(greatest(coalesce(p_limite, 20), 1), 50);
  v_estado text := coalesce(p_estado, 'pendiente');
  v_contadores jsonb;
  v_filas jsonb;
  v_siguiente jsonb := null;
  v_hay_mas boolean;
begin
  if v_org is null or not (select private.es_administrador_de(v_org)) then
    raise exception 'Solo un administrador puede ver las opiniones' using errcode = '42501';
  end if;
  if v_estado not in ('pendiente', 'aceptada', 'rechazada', 'todas') then
    raise exception 'Estado de opinión inválido' using errcode = '22023';
  end if;
  if p_empresa_id is not null and not exists (
    select 1 from dominio.empresas e where e.id = p_empresa_id and e.organizacion_id = v_org
  ) then
    raise exception 'La tienda no pertenece a tu organización' using errcode = '42501';
  end if;

  select jsonb_build_object(
    'pendientes', count(*) filter (where o.estado = 'pendiente'),
    'aceptadas', count(*) filter (where o.estado = 'aceptada'),
    'rechazadas', count(*) filter (where o.estado = 'rechazada')
  )
  into v_contadores
  from dominio.opiniones_producto o
  where o.organizacion_id = v_org
    and (p_empresa_id is null or o.empresa_id = p_empresa_id);

  -- Se piden solo `limite + 1` filas ya ordenadas (sin ventana sobre toda la organización); la fila extra solo indica que hay más.
  with tanda as (
    select o.*
    from dominio.opiniones_producto o
    where o.organizacion_id = v_org
      and (p_empresa_id is null or o.empresa_id = p_empresa_id)
      and (v_estado = 'todas' or o.estado = v_estado)
      and (
        p_desde_creada is null or p_desde_id is null
        or (o.creada_en, o.id) < (p_desde_creada, p_desde_id)
      )
    order by o.creada_en desc, o.id desc
    limit v_limite + 1
  ), pagina as (
    select t.*, row_number() over (order by t.creada_en desc, t.id desc) as rn from tanda t
  )
  select
    coalesce(jsonb_agg(
      jsonb_build_object(
        'id', g.id,
        'empresa_id', g.empresa_id,
        'empresa_nombre', e.nombre,
        'cliente_id', cc.cliente_id,
        'cliente_nombre', cl.nombre,
        'cliente_correo', cl.correo,
        'cliente_numero', cl.numero,
        'producto_id', g.producto_id,
        'producto_nombre', pr.nombre,
        'puntuacion', g.puntuacion,
        'comentario', g.comentario,
        'estado', g.estado,
        'motivo_rechazo', g.motivo_rechazo,
        'creada_en', g.creada_en,
        'actualizada_en', g.actualizada_en,
        -- Solo `foto_id` y `orden` de las fotos confirmadas (nunca la ruta, CA-304).
        'fotos', coalesce((
          select jsonb_agg(jsonb_build_object('foto_id', f.id, 'orden', f.orden) order by f.orden)
          from dominio.opiniones_fotos f
          where f.opinion_id = g.id and f.organizacion_id = g.organizacion_id and f.confirmada_en is not null
        ), '[]'::jsonb),
        'compras', private.compras_de_opinion(g.organizacion_id, cc.cliente_id, g.producto_id)
      ) order by g.creada_en desc, g.id desc
    ) filter (where g.rn <= v_limite), '[]'::jsonb),
    coalesce(bool_or(g.rn > v_limite), false)
  into v_filas, v_hay_mas
  from pagina g
  join dominio.empresas e on e.id = g.empresa_id and e.organizacion_id = g.organizacion_id
  join public.cuentas_cliente cc on cc.id = g.cuenta_cliente_id
  join dominio.clientes cl on cl.id = cc.cliente_id
  join dominio.productos pr on pr.id = g.producto_id and pr.organizacion_id = g.organizacion_id;

  if v_hay_mas then
    select jsonb_build_object('creada', f->>'creada_en', 'id', f->>'id')
    into v_siguiente
    from jsonb_array_elements(v_filas) with ordinality as t (f, n)
    order by n desc
    limit 1;
  end if;

  return jsonb_build_object('contadores', v_contadores, 'filas', v_filas, 'siguiente', v_siguiente);
end;
$$;

comment on function public.listar_opiniones(text, uuid, timestamptz, uuid, integer) is
  'MSF-467 (RF-OPI-13) y MSF-1095: opiniones de la organización por tandas (cursor creada_en, id) con contadores Pendientes/Aceptadas/Rechazadas del ámbito de la tienda. Cada fila trae nombre, correo y N.º del cliente, las fotos confirmadas (foto_id y orden, sin ruta) y las compras del producto por ese cliente. Solo Administrador (42501).';

revoke execute on function public.listar_opiniones(text, uuid, timestamptz, uuid, integer) from public, anon;
grant execute on function public.listar_opiniones(text, uuid, timestamptz, uuid, integer) to authenticated;

-- ============================================================================
-- public.eliminar_opinion
-- ============================================================================
create or replace function public.eliminar_opinion(
  p_id uuid,
  p_actualizada_en_esperada timestamptz default null
)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_org uuid := (select private.organizacion_id());
  v_op dominio.opiniones_producto;
  v_producto text;
begin
  if v_org is null or not (select private.es_administrador_de(v_org)) then
    raise exception 'Solo un administrador puede eliminar opiniones' using errcode = '42501';
  end if;
  if p_id is null or p_actualizada_en_esperada is null then
    raise exception 'Falta la opinión o la fecha que viste' using errcode = '22023';
  end if;

  select * into v_op
  from dominio.opiniones_producto o
  where o.id = p_id and o.organizacion_id = v_org
  for update;
  -- Idempotente: una opinión que ya no existe (o de otra organización) responde igual, sin error ni evento.
  if not found then
    return jsonb_build_object('estado', 'no_encontrada');
  end if;

  -- Bloqueo optimista: si la fila cambió desde la pantalla (p. ej. la clienta la editó), no se pisa.
  if v_op.actualizada_en <> p_actualizada_en_esperada then
    raise exception 'conflicto' using errcode = 'PT412';
  end if;

  select left(p.nombre, 150) into v_producto from dominio.productos p
  where p.id = v_op.producto_id and p.organizacion_id = v_op.organizacion_id;

  -- Las fotos caen por la cascada de la FK compuesta; los archivos huérfanos los borra el barrido (D15). No se devuelve ninguna ruta.
  delete from dominio.opiniones_producto where id = v_op.id;

  perform private.registrar_actividad(
    'opinion.eliminada',
    format('Opinión de %s %s sobre «%s» eliminada', v_op.puntuacion, case when v_op.puntuacion = 1 then 'estrella' else 'estrellas' end,
      coalesce(v_producto, 'producto')),
    v_op.empresa_id
  );

  return jsonb_build_object('estado', 'ok');
end;
$$;

comment on function public.eliminar_opinion(uuid, timestamptz) is
  'MSF-1095 (D10, D15): elimina una opinión y, en cascada, sus fotos (los archivos los borra el barrido de opinion-foto; no se devuelve ninguna ruta). Solo Administrador (42501); bloqueo optimista (PT412); idempotente (no_encontrada). Registra opinion.eliminada en Actividad sin el texto.';

revoke execute on function public.eliminar_opinion(uuid, timestamptz) from public, anon;
grant execute on function public.eliminar_opinion(uuid, timestamptz) to authenticated;
