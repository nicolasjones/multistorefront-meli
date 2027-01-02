-- F-PRV-10 (MSF-1102, épica MSF-1101, spec specs/MSF-1101-compras-y-reposicion): orden de compra rápida.
--
-- Una orden se arma en segundos aunque todavía no se sepa el proveedor:
--   * `proveedor_id` pasa a ser opcional («Sin definir») y se puede definir después (`definir_proveedor_orden_compra`).
--   * Cada orden lleva un número correlativo por organización (`numero`), asignado en el servidor bajo un candado.
--   * «Pedido por» (`pedido_por`): la persona a quien pertenece el pedido; es quien recibirá el aviso en MSF-1104.
--   * Cualquier producto activo de la organización se puede pedir, con o sin proveedor y esté o no en alerta.
--   * El listado carga por tandas con total (carga infinita): `p_desde`/`p_limite` reemplazan a `p_pagina`/`p_tamano`.
--
-- Esquemas (Principio VII), verificado tabla por tabla:
--   dominio.ordenes_compra        dominio (ALTERADA)   negocio: `proveedor_id` opcional, `numero` y `pedido_por` nuevos.
--   dominio.ordenes_compra_items  dominio (existente)  sin cambios.
--   dominio.proveedores, dominio.productos, dominio.existencias, dominio.empresas  existentes, solo lectura.
--   public.usuarios_organizacion, public.perfiles_usuario  plataforma, solo lectura (nombre y rol de «Pedido por», sin correo).
-- Las funciones son de plataforma/API: RPC en `public`, ayudas en `private`. Ninguna tabla nueva.
--
-- Decisiones de esta migración que se apartan en detalle del plan (ver la nota de desvío en tasks):
--   * `numero` lo asigna un disparador BEFORE INSERT (`private.asignar_numero_orden_compra`) y no `crear_orden_compra`: así
--     también lo reciben las filas que un seed o un test insertan directo (la columna es NOT NULL) y el candado es uno solo.
--   * `listar_personas_orden_compra` acepta `p_empresa` opcional: la lista ofrece solo a quien puede ver esa empresa.
--   * Sin `p_pedido_por`, «Pedido por» es quien crea; si quien crea no es miembro con acceso (p. ej. el superadmin de la
--     plataforma) la orden queda sin «Pedido por» en vez de rechazarse. Un `p_pedido_por` explícito se valida siempre.
--
-- Seguridad: cada RPC usa la organización y la persona de la sesión (nunca un argumento), exige Stock en `edicion` para
-- escribir y para las lecturas que alimentan el alta, y filtra por las empresas accesibles. `anon` no ejecuta nada.
-- Las firmas reemplazadas se quitan con `drop function` (si no, `crear_orden_compra(...)` quedaría ambiguo) y las nuevas repiten
-- `revoke ... from public, anon` y `grant execute ... to authenticated`.
--
-- Migración aditiva en datos: las columnas nuevas no borran nada. Reversión (migración posterior documentada):
--   * Firmas: restaurar `crear_orden_compra(uuid, uuid, date, text, jsonb)`, `listar_ordenes_compra(text, uuid, uuid, integer, integer)`,
--     `detalle_orden_compra(uuid)` y `productos_en_reposicion_de_proveedor(uuid)` desde `20270334000001_ordenes_compra_rpc.sql` y
--     `20270347000100_ordenes_compra_alcance_por_empresa.sql` (con `drop function` de las nuevas antes);
--     `drop function public.definir_proveedor_orden_compra(uuid, uuid)`, `public.listar_personas_orden_compra(uuid)`,
--     `public.buscar_productos_orden_compra(text)`, `private.nombre_miembro_orden(uuid)`.
--   * `drop trigger ordenes_compra_asignar_numero on dominio.ordenes_compra; drop function private.asignar_numero_orden_compra();`
--   * `delete from private.exportacion_total_columnas where tabla = 'ordenes_compra' and columna in ('numero', 'pedido_por');`
--   * `delete from public.tipos_evento_actividad where tipo = 'orden_compra.proveedor_definido'` solo si no tiene filas (Actividad es inalterable).
--   * Las columnas `numero` y `pedido_por` se pueden dejar sin uso. Volver a `proveedor_id not null` exige reasignar antes las
--     órdenes sin proveedor (migración posterior), por eso no se destruye nada aquí.

-- ============================================================================
-- Columnas de dominio.ordenes_compra
-- ============================================================================

alter table dominio.ordenes_compra alter column proveedor_id drop not null;

alter table dominio.ordenes_compra
  add column if not exists numero integer,
  add column if not exists pedido_por uuid references auth.users (id) on delete set null;

comment on column dominio.ordenes_compra.proveedor_id is
  'Proveedor de la orden; opcional («Sin definir»): se puede definir después con definir_proveedor_orden_compra (F-PRV-10).';
comment on column dominio.ordenes_compra.numero is
  'Número correlativo de la orden dentro de la organización (F-PRV-10); lo asigna el disparador bajo un candado por organización.';
comment on column dominio.ordenes_compra.pedido_por is
  'Persona a quien pertenece el pedido (F-PRV-10): la que recibe el aviso «llegó tu pedido». Nulo en las órdenes anteriores.';

-- Las órdenes existentes se numeran por fecha de creación dentro de cada organización.
update dominio.ordenes_compra o
   set numero = n.rn
  from (
    select x.id, row_number() over (partition by x.organizacion_id order by x.creado_en, x.id)::integer as rn
      from dominio.ordenes_compra x
  ) n
 where o.id = n.id
   and o.numero is null;

alter table dominio.ordenes_compra alter column numero set not null;

alter table dominio.ordenes_compra
  add constraint ordenes_compra_numero_org_uq unique (organizacion_id, numero);

-- Número correlativo por organización. Security definer para leer el máximo sin importar quién inserta (las RPC, un seed o
-- un test); el candado de transacción serializa las altas de una misma organización y el `unique` es la red.
create or replace function private.asignar_numero_orden_compra()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.numero is null then
    perform pg_advisory_xact_lock(hashtextextended('orden_compra:' || new.organizacion_id::text, 0));
    select coalesce(max(o.numero), 0) + 1
      into new.numero
      from dominio.ordenes_compra o
     where o.organizacion_id = new.organizacion_id;
  end if;
  return new;
end;
$$;

revoke execute on function private.asignar_numero_orden_compra() from public, anon, authenticated;

drop trigger if exists ordenes_compra_asignar_numero on dominio.ordenes_compra;
create trigger ordenes_compra_asignar_numero
  before insert on dominio.ordenes_compra
  for each row execute function private.asignar_numero_orden_compra();

-- ============================================================================
-- Exportación total y Actividad
-- ============================================================================

insert into private.exportacion_total_columnas (esquema, tabla, columna, exportar, motivo)
values
  ('dominio', 'ordenes_compra', 'numero', true, null),
  ('dominio', 'ordenes_compra', 'pedido_por', true, null)
on conflict do nothing;

-- No sensible: el detalle lleva solo el número de la orden, sin proveedor ni texto libre.
insert into public.tipos_evento_actividad (tipo, sensible, descripcion) values
  ('orden_compra.proveedor_definido', false, 'Se definió el proveedor de una orden de compra que no lo tenía')
on conflict (tipo) do nothing;

-- ============================================================================
-- Nombre visible de una persona de la organización (sin correo)
-- ============================================================================
-- El perfil es «solo el titular» por RLS: para mostrar «Pedido por» en el listado (security invoker) se lee con esta función, que
-- solo responde por miembros de la organización de la sesión y nunca devuelve el correo.

create or replace function private.nombre_miembro_orden(p_user uuid)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(nullif(btrim(concat_ws(' ', p.nombre, p.apellido)), ''), 'Sin nombre')
    from public.usuarios_organizacion u
    left join public.perfiles_usuario p on p.user_id = u.user_id
   where u.user_id = p_user
     and u.organizacion_id = (select private.organizacion_id());
$$;

comment on function private.nombre_miembro_orden(uuid) is
  'F-PRV-10: nombre (y apellido) de una persona de la organización de la sesión, «Sin nombre» si no completó el perfil; null si no es miembro. Nunca el correo.';

revoke execute on function private.nombre_miembro_orden(uuid) from public, anon;
grant execute on function private.nombre_miembro_orden(uuid) to authenticated;

-- ============================================================================
-- Alta de la orden (proveedor opcional, cualquier producto, «pedido por»)
-- ============================================================================

drop function if exists public.crear_orden_compra(uuid, uuid, date, text, jsonb);

create function public.crear_orden_compra(
  p_empresa uuid,
  p_proveedor uuid,
  p_fecha date,
  p_observaciones text default null,
  p_items jsonb default null,
  p_pedido_por uuid default null
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_organizacion uuid := (select private.organizacion_id());
  v_actor uuid := (select auth.uid());
  v_fecha date := coalesce(p_fecha, current_date);
  v_observaciones text := nullif(btrim(coalesce(p_observaciones, '')), '');
  v_orden uuid := gen_random_uuid();
  v_pedido_por uuid := coalesce(p_pedido_por, v_actor);
  v_pedido_valido boolean;
  v_item jsonb;
  v_producto_texto text;
  v_producto uuid;
  v_cantidad_texto text;
  v_cantidad integer;
  v_vistos uuid[] := '{}';
begin
  if v_actor is null or v_organizacion is null
     or (select private.nivel_seccion('stock')) <> 'edicion' then
    raise exception 'Tu rol no puede crear órdenes de compra' using errcode = '42501';
  end if;

  if p_empresa is null
     or p_empresa not in (select private.empresas_accesibles())
     or not exists (
       select 1 from dominio.empresas e
        where e.id = p_empresa
          and e.organizacion_id = v_organizacion
          and e.activa
     ) then
    raise exception 'Elegí una empresa activa a la que tengas acceso' using errcode = '22023';
  end if;

  -- El proveedor es opcional; si viene, tiene que ser activo y de la organización.
  if p_proveedor is not null and not exists (
    select 1 from dominio.proveedores p
     where p.id = p_proveedor
       and p.organizacion_id = v_organizacion
       and p.activo
  ) then
    raise exception 'Elegí un proveedor activo de la organización' using errcode = '22023';
  end if;

  if v_fecha > current_date then
    raise exception 'La fecha de la orden no puede ser futura' using errcode = '22023';
  end if;

  if v_observaciones is not null and length(v_observaciones) > 1000 then
    raise exception 'Las observaciones admiten hasta 1000 caracteres' using errcode = '22023';
  end if;

  if p_items is null or jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 then
    raise exception 'Agregá al menos un producto para la orden' using errcode = '22023';
  end if;
  if jsonb_array_length(p_items) > 200 then
    raise exception 'Una orden admite hasta 200 productos' using errcode = '22023';
  end if;

  -- «Pedido por»: miembro activo de la organización con Stock (lectura o edición) y con acceso a la empresa de la orden
  -- (si no, no podría ver el aviso). Explícito e inválido = error; por omisión (quien crea) e inválido = sin «Pedido por».
  v_pedido_valido := v_pedido_por is not null
    and exists (
      select 1 from public.usuarios_organizacion u
       where u.user_id = v_pedido_por
         and u.organizacion_id = v_organizacion
         and u.estado = 'activo'
    )
    and (select private.nivel_seccion_de_usuario(v_pedido_por, 'stock')) in ('lectura', 'edicion')
    and exists (
      select 1 from private.empresas_accesibles_de_usuario(v_pedido_por) ea(id)
       where ea.id = p_empresa
    );
  if not v_pedido_valido then
    if p_pedido_por is not null then
      raise exception 'Elegí una persona de la organización con acceso a Stock y a la empresa de la compra'
        using errcode = '22023';
    end if;
    v_pedido_por := null;
  end if;

  insert into dominio.ordenes_compra (
    id, organizacion_id, empresa_id, proveedor_id, fecha, observaciones, pedido_por, creado_por
  ) values (
    v_orden, v_organizacion, p_empresa, p_proveedor, v_fecha, v_observaciones, v_pedido_por, v_actor
  );

  for v_item in select * from jsonb_array_elements(p_items) loop
    v_producto_texto := nullif(btrim(coalesce(v_item ->> 'producto_id', '')), '');
    v_cantidad_texto := nullif(btrim(coalesce(v_item ->> 'cantidad', '')), '');
    if v_producto_texto is null
       or v_producto_texto !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
       or v_cantidad_texto is null
       or v_cantidad_texto !~ '^[0-9]{1,7}$' then
      raise exception 'Revisá los productos: alguno no es válido' using errcode = '22023';
    end if;
    v_producto := v_producto_texto::uuid;
    v_cantidad := v_cantidad_texto::integer;
    if v_cantidad <= 0 then
      raise exception 'La cantidad debe ser un entero mayor a cero' using errcode = '22023';
    end if;
    if v_producto = any(v_vistos) then
      raise exception 'No repitas el mismo producto en una orden' using errcode = '22023';
    end if;
    -- Cualquier producto activo de la organización: con o sin proveedor y esté o no en alerta de reposición.
    if not exists (
      select 1 from dominio.productos pr
       where pr.id = v_producto
         and pr.organizacion_id = v_organizacion
         and pr.activo
    ) then
      raise exception 'Revisá los productos: alguno no existe o está inactivo' using errcode = '22023';
    end if;

    v_vistos := v_vistos || v_producto;
    insert into dominio.ordenes_compra_items (orden_id, organizacion_id, producto_id, cantidad)
    values (v_orden, v_organizacion, v_producto, v_cantidad);
  end loop;

  return v_orden;
end;
$$;

comment on function public.crear_orden_compra(uuid, uuid, date, text, jsonb, uuid) is
  'F-PRV-10: crea una orden de compra (emitida) con número correlativo. El proveedor es opcional; cualquier producto activo de la organización se puede pedir; «pedido por» (por omisión quien crea) debe ser miembro con Stock y acceso a la empresa. Exige edición en Stock; la organización sale de la sesión.';

revoke execute on function public.crear_orden_compra(uuid, uuid, date, text, jsonb, uuid) from public, anon;
grant execute on function public.crear_orden_compra(uuid, uuid, date, text, jsonb, uuid) to authenticated;

-- ============================================================================
-- Definir el proveedor de una orden emitida que no lo tenía
-- ============================================================================

create function public.definir_proveedor_orden_compra(p_orden uuid, p_proveedor uuid)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_organizacion uuid := (select private.organizacion_id());
  v_actor uuid := (select auth.uid());
  v_orden dominio.ordenes_compra;
begin
  if v_actor is null or v_organizacion is null
     or (select private.nivel_seccion('stock')) <> 'edicion' then
    raise exception 'Tu rol no puede cambiar órdenes de compra' using errcode = '42501';
  end if;

  -- La fila se bloquea: dos personas que definen a la vez no se pisan.
  select * into v_orden
    from dominio.ordenes_compra
   where id = p_orden
     and organizacion_id = v_organizacion
     and empresa_id in (select private.empresas_accesibles())
   for update;
  if not found then
    raise exception 'La orden no existe' using errcode = '22023';
  end if;

  if p_proveedor is null or not exists (
    select 1 from dominio.proveedores p
     where p.id = p_proveedor
       and p.organizacion_id = v_organizacion
       and p.activo
  ) then
    raise exception 'Elegí un proveedor activo de la organización' using errcode = '22023';
  end if;

  -- Idempotente con el mismo valor (un reintento no falla ni duplica la actividad).
  if v_orden.proveedor_id is not distinct from p_proveedor then
    return v_orden.id;
  end if;
  if v_orden.proveedor_id is not null then
    raise exception 'La orden ya tiene proveedor' using errcode = '22023';
  end if;
  if v_orden.estado <> 'emitida' then
    raise exception 'Solo se define el proveedor de una orden emitida' using errcode = '22023';
  end if;

  update dominio.ordenes_compra
     set proveedor_id = p_proveedor
   where id = v_orden.id;

  perform private.registrar_actividad(
    'orden_compra.proveedor_definido',
    format('Definió el proveedor de la orden %s', v_orden.numero),
    v_orden.empresa_id
  );

  return v_orden.id;
end;
$$;

comment on function public.definir_proveedor_orden_compra(uuid, uuid) is
  'F-PRV-10: define el proveedor de una orden emitida que no lo tenía (proveedor activo de la organización, empresa accesible). Idempotente con el mismo valor; una orden con otro proveedor, recibida o anulada no lo admite. Exige edición en Stock.';

revoke execute on function public.definir_proveedor_orden_compra(uuid, uuid) from public, anon;
grant execute on function public.definir_proveedor_orden_compra(uuid, uuid) to authenticated;

-- ============================================================================
-- «Pedido por»: personas de la organización con acceso a Stock (nombre y rol, sin correo)
-- ============================================================================

create function public.listar_personas_orden_compra(p_empresa uuid default null)
returns table (
  user_id uuid,
  nombre text,
  rol text,
  es_actual boolean
)
language sql
stable
security definer
set search_path = ''
as $$
  select
    u.user_id,
    coalesce(nullif(btrim(concat_ws(' ', p.nombre, p.apellido)), ''), 'Sin nombre'),
    private.etiqueta_rol(u.rol_id),
    u.user_id = (select auth.uid())
  from public.usuarios_organizacion u
  left join public.perfiles_usuario p on p.user_id = u.user_id
  where u.organizacion_id = (select private.organizacion_id())
    and u.estado = 'activo'
    and (select private.nivel_seccion('stock')) = 'edicion'
    and private.nivel_seccion_de_usuario(u.user_id, 'stock') in ('lectura', 'edicion')
    and (
      p_empresa is null
      or (
        p_empresa in (select private.empresas_accesibles())
        and exists (
          select 1 from private.empresas_accesibles_de_usuario(u.user_id) ea(id)
           where ea.id = p_empresa
        )
      )
    )
  order by 2, u.user_id;
$$;

comment on function public.listar_personas_orden_compra(uuid) is
  'F-PRV-10: personas activas de la organización con Stock en lectura o edición (y, si se indica, con acceso a la empresa): user_id, nombre, rol y si es quien consulta. Sin correo. Exige edición en Stock (alimenta el alta).';

revoke execute on function public.listar_personas_orden_compra(uuid) from public, anon;
grant execute on function public.listar_personas_orden_compra(uuid) to authenticated;

-- ============================================================================
-- Buscador de productos del alta (SKU o nombre)
-- ============================================================================

create function public.buscar_productos_orden_compra(p_texto text)
returns table (
  producto_id uuid,
  nombre text,
  sku text,
  disponible integer
)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_texto text := btrim(coalesce(p_texto, ''));
  v_patron text;
begin
  if (select private.nivel_seccion('stock')) <> 'edicion' then
    return;
  end if;
  if v_texto = '' then
    return;
  end if;
  if length(v_texto) > 100 then
    raise exception 'La búsqueda admite hasta 100 caracteres' using errcode = '22023';
  end if;

  -- `\`, `%` y `_` se escapan: el texto de la persona nunca es un patrón.
  v_patron := '%' || replace(replace(replace(v_texto, '\', '\\'), '%', '\%'), '_', '\_') || '%';

  return query
  select
    pr.id,
    pr.nombre,
    pr.sku,
    coalesce(e.cantidad - e.reservado, 0)::integer
  from dominio.productos pr
  left join dominio.existencias e
    on e.producto_id = pr.id and e.organizacion_id = pr.organizacion_id
  where pr.organizacion_id = (select private.organizacion_id())
    and pr.activo
    and (pr.nombre ilike v_patron escape '\' or pr.sku ilike v_patron escape '\')
  order by (lower(pr.sku) = lower(v_texto)) desc, pr.nombre, pr.id
  limit 20;
end;
$$;

comment on function public.buscar_productos_orden_compra(text) is
  'F-PRV-10: hasta 20 productos activos de la organización por SKU o nombre (texto escapado, máximo 100 caracteres), con lo disponible y sin costos. Exige edición en Stock.';

revoke execute on function public.buscar_productos_orden_compra(text) from public, anon;
grant execute on function public.buscar_productos_orden_compra(text) to authenticated;

-- ============================================================================
-- Productos en reposición: con proveedor, los de ese proveedor; sin proveedor, todos
-- ============================================================================
-- Misma firma que 20270334000001: cambia el cuerpo para admitir `null` y se acota a 200 (el tope de una orden).

create or replace function public.productos_en_reposicion_de_proveedor(p_proveedor uuid)
returns table (
  producto_id uuid,
  nombre text,
  sku text,
  disponible integer,
  minimo integer,
  estado text,
  cantidad_sugerida integer
)
language sql
stable
security definer
set search_path = ''
as $$
  select
    pr.id,
    pr.nombre,
    pr.sku,
    e.cantidad - e.reservado,
    e.minimo,
    case when e.cantidad - e.reservado <= 0 then 'sin_stock' else 'stock_bajo' end,
    greatest(e.minimo - (e.cantidad - e.reservado), 1)
  from dominio.productos pr
  join dominio.existencias e
    on e.producto_id = pr.id and e.organizacion_id = pr.organizacion_id
  where pr.organizacion_id = (select private.organizacion_id())
    and (p_proveedor is null or pr.proveedor_id = p_proveedor)
    and pr.activo
    and e.cantidad - e.reservado <= e.minimo
    and (select private.nivel_seccion('stock')) in ('lectura', 'edicion')
  order by pr.nombre, pr.id
  limit 200;
$$;

comment on function public.productos_en_reposicion_de_proveedor(uuid) is
  'F-PRV-10: productos en alerta de reposición (disponible <= mínimo) con la cantidad sugerida (máximo 1): los del proveedor, o todos si no se indica proveedor; hasta 200. Expone solo datos de reposición, sin costos.';

revoke execute on function public.productos_en_reposicion_de_proveedor(uuid) from public, anon;
grant execute on function public.productos_en_reposicion_de_proveedor(uuid) to authenticated;

-- ============================================================================
-- Listado por tandas (carga infinita) y detalle
-- ============================================================================

drop function if exists public.listar_ordenes_compra(text, uuid, uuid, integer, integer);

create function public.listar_ordenes_compra(
  p_estado text default null,
  p_empresa uuid default null,
  p_proveedor uuid default null,
  p_desde integer default 0,
  p_limite integer default 25
)
returns table (
  orden_id uuid,
  numero integer,
  fecha date,
  estado text,
  proveedor text,
  empresa text,
  pedido_por_nombre text,
  unidades integer,
  fecha_recepcion date,
  motivo_anulacion text,
  total bigint
)
language sql
stable
security invoker
set search_path = ''
as $$
  with cabeceras as (
    select
      o.id as orden_id,
      o.numero,
      o.fecha,
      o.estado,
      -- Sin proveedor = null («Sin definir» lo dibuja la pantalla); con proveedor que ya no se ve, un texto neutro.
      case when o.proveedor_id is null then null
           else coalesce(pb.razon_social, 'Proveedor no disponible') end as proveedor,
      coalesce(e.nombre, 'Empresa no disponible') as empresa,
      private.nombre_miembro_orden(o.pedido_por) as pedido_por_nombre,
      coalesce((
        select sum(i.cantidad)
          from dominio.ordenes_compra_items i
         where i.orden_id = o.id
      ), 0)::integer as unidades,
      o.fecha_recepcion,
      o.motivo_anulacion
    from dominio.ordenes_compra o
    left join public.proveedores_basico pb on pb.id = o.proveedor_id
    left join dominio.empresas e on e.id = o.empresa_id
    where (p_estado is null or o.estado = p_estado)
      and (p_empresa is null or o.empresa_id = p_empresa)
      and (p_proveedor is null or o.proveedor_id = p_proveedor)
  )
  select
    c.orden_id, c.numero, c.fecha, c.estado, c.proveedor, c.empresa, c.pedido_por_nombre, c.unidades,
    c.fecha_recepcion, c.motivo_anulacion,
    count(*) over () as total
  from cabeceras c
  order by c.fecha desc, c.numero desc, c.orden_id
  limit greatest(1, least(coalesce(p_limite, 25), 200))
  offset greatest(coalesce(p_desde, 0), 0);
$$;

comment on function public.listar_ordenes_compra(text, uuid, uuid, integer, integer) is
  'F-PRV-10: listado por tandas (p_desde >= 0, p_limite de 1 a 200) de órdenes de compra con número, proveedor (null = sin definir), «pedido por» y el total de filas; filtros por estado, empresa y proveedor. RLS del llamador.';

revoke execute on function public.listar_ordenes_compra(text, uuid, uuid, integer, integer) from public, anon;
grant execute on function public.listar_ordenes_compra(text, uuid, uuid, integer, integer) to authenticated;

-- Mismo cuerpo y firma que 20270347000100 con número, «pedido por» y proveedor nulo.
create or replace function public.detalle_orden_compra(p_orden uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'id', o.id,
    'numero', o.numero,
    'fecha', o.fecha,
    'estado', o.estado,
    'observaciones', o.observaciones,
    'fecha_recepcion', o.fecha_recepcion,
    'motivo_anulacion', o.motivo_anulacion,
    'empresa', e.nombre,
    'proveedor_id', o.proveedor_id,
    'proveedor', case when o.proveedor_id is null then null
                      else coalesce(pb.razon_social, 'Proveedor no disponible') end,
    'pedido_por', o.pedido_por,
    'pedido_por_nombre', private.nombre_miembro_orden(o.pedido_por),
    'lineas', coalesce(
      jsonb_agg(
        jsonb_build_object(
          'producto_id', i.producto_id,
          'producto_nombre', coalesce(pr.nombre, 'Producto no disponible'),
          'producto_sku', pr.sku,
          'cantidad', i.cantidad
        )
        order by pr.nombre, i.producto_id
      ),
      '[]'::jsonb
    )
  )
  from dominio.ordenes_compra o
  join dominio.ordenes_compra_items i on i.orden_id = o.id
  left join dominio.productos pr on pr.id = i.producto_id
  left join dominio.empresas e on e.id = o.empresa_id
  left join public.proveedores_basico pb on pb.id = o.proveedor_id
  where o.id = p_orden
    and o.organizacion_id = (select private.organizacion_id())
    and o.empresa_id in (select private.empresas_accesibles())
    and (select private.nivel_seccion('stock')) in ('lectura', 'edicion')
  group by o.id, e.nombre, pb.razon_social;
$$;

comment on function public.detalle_orden_compra(uuid) is
  'F-PRV-10: detalle de una orden de compra con número, proveedor (null = sin definir), «pedido por» y sus líneas. Es security definer para que el nombre del producto salga con permiso solo de Stock: filtra por la organización de la sesión y por las empresas accesibles y exige lectura de Stock; null si no existe o está fuera del alcance.';

revoke execute on function public.detalle_orden_compra(uuid) from public, anon;
grant execute on function public.detalle_orden_compra(uuid) to authenticated;
