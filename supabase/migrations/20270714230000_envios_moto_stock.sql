-- F-VTA-49 (MSF-1124, épica MSF-1122): el Cambio descuenta stock al registrarse.
--
-- Esquema (Principio VII): `dominio.movimientos_stock` (libro de stock, ya en `dominio`) suma `envio_moto_id` y el origen `envio_moto`;
-- no hay tablas nuevas. `envios_moto_items` ya existe (MSF-1123).
--
-- · `movimientos_stock`: `origen` admite `envio_moto`; columna `envio_moto_id` (FK compuesta `(envio_moto_id, organizacion_id)` a
--   `dominio.envios_moto`); el check de origen se generaliza (Service exige reparación; envío en moto exige envío y referencia) y un
--   índice único parcial por `(organizacion_id, referencia)` impide duplicar un movimiento del mismo renglón (idempotencia, D6).
-- · `private.mover_stock_envio_moto`: salida o entrada de un renglón, patrón de `private.mover_stock_reparacion`. Usa
--   `private.aplicar_movimiento_deposito` (serializa por producto; «No hay stock suficiente» `23514`) con los motivos de sistema
--   «Envío en moto» y «Devolución de envío en moto», en el depósito por defecto. Sin permisos de ejecución para `public`, `anon` ni
--   `authenticated`. La barrera de stock es la del libro, no el permiso de Stock (S8, D10).
-- · `public.registrar_envio_moto`: el motivo Cambio se habilita. Exige de 1 a 20 productos (cantidad 1 a 999, de la organización, activos y
--   sin variantes) en `p_items = [{"producto_id": uuid, "cantidad": n}]`, y los descuenta todos o ninguno. Mismas firma, permisos y grants.
--
-- Migración aditiva. Reversión SOLO hacia adelante (el libro es de solo agregado): se deja el check ampliado y se apaga la función
-- volviendo a rechazar el Cambio en `registrar_envio_moto` (definición de 20270714100200); lo ya movido se corrige con un movimiento de ajuste:
--   drop function private.mover_stock_envio_moto(uuid, uuid, uuid, uuid, integer, text);

-- ── El libro ──
alter table dominio.movimientos_stock
  add column if not exists envio_moto_id uuid;

alter table dominio.movimientos_stock
  drop constraint if exists movimientos_stock_origen_check,
  drop constraint if exists movimientos_stock_service_check,
  drop constraint if exists movimientos_stock_origen_ref_check,
  drop constraint if exists movimientos_stock_envio_moto_fk;

alter table dominio.movimientos_stock
  add constraint movimientos_stock_origen_check check (origen in ('service', 'envio_moto')),
  -- Cada origen exige su propia referencia y ninguna de las otras (el nombre `…_service_check` se reemplaza por uno que dice lo que hace).
  add constraint movimientos_stock_origen_ref_check check (
    origen is null
    or (origen = 'service' and reparacion_id is not null and envio_moto_id is null and referencia is not null)
    or (origen = 'envio_moto' and envio_moto_id is not null and reparacion_id is null and referencia is not null)
  ),
  add constraint movimientos_stock_envio_moto_fk foreign key (envio_moto_id, organizacion_id)
    references dominio.envios_moto (id, organizacion_id);

create unique index if not exists movimientos_stock_envio_moto_referencia_uq
  on dominio.movimientos_stock (organizacion_id, referencia)
  where origen = 'envio_moto';

create index if not exists movimientos_stock_envio_moto_idx
  on dominio.movimientos_stock (envio_moto_id, organizacion_id);

comment on column dominio.movimientos_stock.envio_moto_id is
  'MSF-1124: envío en moto que originó el movimiento (solo con origen `envio_moto`).';

insert into private.exportacion_total_columnas (esquema, tabla, columna, exportar, motivo)
select 'dominio', 'movimientos_stock', a.attname::text, true, null
  from pg_catalog.pg_attribute a
 where a.attrelid = 'dominio.movimientos_stock'::regclass
   and a.attnum > 0
   and not a.attisdropped
   and a.attname::text = 'envio_moto_id'
on conflict do nothing;

-- ── El movimiento de un renglón ──
create or replace function private.mover_stock_envio_moto(
  p_organizacion uuid,
  p_envio uuid,
  p_item uuid,
  p_producto uuid,
  p_cantidad integer,
  p_sentido text
)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := (select auth.uid());
  v_referencia text;
  v_salida boolean := p_sentido = 'salida';
  v_deposito uuid;
  v_motivo uuid;
  v_saldo integer;
begin
  if p_sentido is null or p_sentido not in ('salida', 'entrada') then
    raise exception 'El sentido debe ser salida o entrada' using errcode = '22023';
  end if;
  if p_cantidad is null or p_cantidad < 1 then
    raise exception 'La cantidad debe ser un entero mayor a cero' using errcode = '22023';
  end if;

  v_referencia := format('envio_moto:%s:item:%s:%s', p_envio, p_item, p_sentido);
  if exists (select 1 from dominio.movimientos_stock m
              where m.organizacion_id = p_organizacion and m.origen = 'envio_moto' and m.referencia = v_referencia) then
    return false;
  end if;

  -- El depósito por defecto; `for share` impide desactivarlo mientras se mueve mercadería. Primero las existencias del producto
  -- (mismo orden que `registrar_movimiento_stock`).
  perform 1 from dominio.existencias e
   where e.producto_id = p_producto and e.organizacion_id = p_organizacion
   for update;
  select d.id into v_deposito
    from dominio.depositos d
   where d.organizacion_id = p_organizacion and d.por_defecto and d.activo
   for share;
  if v_deposito is null then
    raise exception 'No hay un depósito por defecto activo para mover el stock' using errcode = '22023';
  end if;

  v_motivo := private.motivo_sistema_movimiento(p_organizacion,
    case when v_salida then 'Envío en moto' else 'Devolución de envío en moto' end, p_sentido);

  v_saldo := private.aplicar_movimiento_deposito(p_organizacion, p_producto, v_deposito,
    case when v_salida then -p_cantidad else p_cantidad end, 0, true);

  insert into dominio.movimientos_stock
    (organizacion_id, producto_id, tipo, cantidad, diferencia, saldo, motivo_id, nota, fecha,
     actor_id, actor_nombre, deposito_id, origen, envio_moto_id, referencia)
  values
    (p_organizacion, p_producto, p_sentido, p_cantidad, case when v_salida then -p_cantidad else p_cantidad end,
     v_saldo, v_motivo, left('Envío en moto ' || left(p_envio::text, 8), 500),
     (now() at time zone 'America/Argentina/Buenos_Aires')::date,
     v_actor, private.nombre_actor_stock(v_actor), v_deposito, 'envio_moto', p_envio, v_referencia);

  -- El id del movimiento queda en el renglón.
  if v_salida then
    update dominio.envios_moto_items i
       set movimiento_salida_id = (select m.id from dominio.movimientos_stock m
                                    where m.organizacion_id = p_organizacion and m.origen = 'envio_moto' and m.referencia = v_referencia)
     where i.id = p_item and i.organizacion_id = p_organizacion;
  else
    update dominio.envios_moto_items i
       set movimiento_entrada_id = (select m.id from dominio.movimientos_stock m
                                     where m.organizacion_id = p_organizacion and m.origen = 'envio_moto' and m.referencia = v_referencia)
     where i.id = p_item and i.organizacion_id = p_organizacion;
  end if;

  return true;
end;
$$;

revoke execute on function private.mover_stock_envio_moto(uuid, uuid, uuid, uuid, integer, text)
  from public, anon, authenticated;

comment on function private.mover_stock_envio_moto(uuid, uuid, uuid, uuid, integer, text) is
  'MSF-1124: salida (o entrada) de stock de un renglón de un envío en moto, idempotente por referencia. Solo la llaman las RPC de envíos.';

-- ── registrar_envio_moto con el Cambio habilitado ──
create or replace function public.registrar_envio_moto(
  p_comprobante_id uuid default null,
  p_mensajero text default null,
  p_guia text default null,
  p_costo_envio numeric default 0,
  p_abono numeric default 0,
  p_enviado boolean default false,
  p_motivo text default 'venta',
  p_cliente text default null,
  p_empresa uuid default null,
  p_items jsonb default null
)
returns dominio.envios_moto
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_org uuid := (select private.organizacion_id());
  v_actor uuid := (select auth.uid());
  v_motivo text := coalesce(nullif(btrim(coalesce(p_motivo, '')), ''), 'venta');
  v_mensajero text := private.normalizar_mensajero(p_mensajero);
  v_guia text := nullif(btrim(coalesce(p_guia, '')), '');
  v_cliente text := nullif(btrim(regexp_replace(coalesce(p_cliente, ''), '\s+', ' ', 'g')), '');
  v_c dominio.comprobantes_venta;
  v_tipo_envio text;
  v_empresa uuid;
  v_e dominio.envios_moto;
  v_it jsonb;
  v_r record;
  v_item uuid;
  v_productos text;
begin
  if v_org is null or v_actor is null then
    raise exception 'Necesitás una sesión con organización para registrar envíos en moto' using errcode = '42501';
  end if;

  -- ── Validaciones del pedido (FR-002): la base es la autoridad, el `hint` marca el campo ──
  if v_motivo not in ('venta', 'cambio', 'devolucion') then
    raise exception 'El motivo del envío tiene que ser venta, cambio o devolución' using errcode = '22023', hint = 'motivo';
  end if;
  if v_mensajero = '' then
    raise exception 'El mensajero es obligatorio' using errcode = '22023', hint = 'mensajero';
  end if;
  if length(v_mensajero) > 100 then
    raise exception 'El mensajero no puede tener más de 100 caracteres' using errcode = '22023', hint = 'mensajero';
  end if;
  if v_guia is not null and length(v_guia) > 100 then
    raise exception 'La guía no puede tener más de 100 caracteres' using errcode = '22023', hint = 'guia';
  end if;
  if p_costo_envio is null or p_costo_envio < 0 then
    raise exception 'El costo de envío tiene que ser cero o mayor' using errcode = '22023', hint = 'costo_envio';
  end if;
  if round(p_costo_envio, 2) <> p_costo_envio then
    raise exception 'El costo de envío puede tener hasta dos decimales' using errcode = '22023', hint = 'costo_envio';
  end if;
  if p_costo_envio > 999999999999.99 then
    raise exception 'El costo de envío no puede ser mayor a 999999999999.99' using errcode = '22023', hint = 'costo_envio';
  end if;
  if p_abono is null or p_abono < 0 then
    raise exception 'El importe que abona al recibir tiene que ser cero o mayor' using errcode = '22023', hint = 'abono';
  end if;
  if round(p_abono, 2) <> p_abono then
    raise exception 'El importe que abona al recibir puede tener hasta dos decimales' using errcode = '22023', hint = 'abono';
  end if;
  if p_abono > 999999999999.99 then
    raise exception 'El importe que abona al recibir no puede ser mayor a 999999999999.99' using errcode = '22023', hint = 'abono';
  end if;

  if v_motivo = 'venta' then
    if p_comprobante_id is null then
      raise exception 'El comprobante es obligatorio' using errcode = '22023', hint = 'comprobante_id';
    end if;
    if v_cliente is not null then
      raise exception 'Una venta no lleva cliente escrito: el cliente es el de la factura' using errcode = '22023', hint = 'cliente';
    end if;
    if p_items is not null and jsonb_typeof(p_items) = 'array' and jsonb_array_length(p_items) > 0 then
      raise exception 'Una venta toma sus productos de la factura' using errcode = '22023', hint = 'items';
    end if;

    -- ── El comprobante: primero se lee sin bloquear y se comprueba el permiso (ver abajo) ──
    select * into v_c
      from dominio.comprobantes_venta c
     where c.id = p_comprobante_id
       and c.organizacion_id = v_org;

    -- ── El permiso ANTES de cualquier bloqueo y sin revelar la existencia (revisión de seguridad del 2026-11-12) ──
    if not found or not (select private.puede_registrar_envio_moto_en_empresa(v_c.empresa_id)) then
      raise exception 'Tu rol no puede registrar envíos en moto en esta tienda' using errcode = '42501';
    end if;

    -- Con permiso, recién ahora se bloquea la fila: serializa dos altas del mismo comprobante.
    select * into v_c
      from dominio.comprobantes_venta c
     where c.id = p_comprobante_id
       and c.organizacion_id = v_org
       for update;

    -- ── Elegibilidad: factura emitida (ni borrador ni anulada) con forma de envío «moto» de la misma empresa ──
    if v_c.tipo <> 'factura' then
      raise exception 'Solo las facturas admiten un envío en moto' using errcode = '22023', hint = 'comprobante_id';
    end if;
    if v_c.estado = 'anulada' then
      raise exception 'La factura % está anulada: no admite un envío en moto', v_c.numero
        using errcode = '22023', hint = 'comprobante_id';
    end if;
    if v_c.estado = 'borrador' then
      raise exception 'La factura % está en borrador: confirmala antes de registrar un envío en moto', v_c.numero
        using errcode = '22023', hint = 'comprobante_id';
    end if;

    select f.tipo into v_tipo_envio
      from dominio.formas_envio f
     where f.id = v_c.envio_id
       and f.organizacion_id = v_c.organizacion_id
       and f.empresa_id = v_c.empresa_id;
    if v_tipo_envio is distinct from 'moto' then
      raise exception 'La forma de envío de la factura % no es «moto»', v_c.numero
        using errcode = '22023', hint = 'comprobante_id';
    end if;

    -- ── Un envío por comprobante ──
    if exists (select 1 from dominio.envios_moto e where e.comprobante_id = v_c.id) then
      raise exception 'La factura % ya tiene un envío en moto registrado', v_c.numero
        using errcode = '23505', hint = 'comprobante_id';
    end if;

    v_empresa := v_c.empresa_id;
  else
    -- ── Cambio o Devolución: cliente escrito y sin comprobante; el Cambio lleva productos y la Devolución no ──
    if p_comprobante_id is not null then
      raise exception 'Un cambio o una devolución no lleva comprobante' using errcode = '22023', hint = 'comprobante_id';
    end if;
    if v_cliente is null then
      raise exception 'El cliente es obligatorio' using errcode = '22023', hint = 'cliente';
    end if;
    if length(v_cliente) > 120 then
      raise exception 'El cliente no puede tener más de 120 caracteres' using errcode = '22023', hint = 'cliente';
    end if;
    if p_empresa is null then
      raise exception 'Elegí la tienda del envío' using errcode = '22023', hint = 'empresa';
    end if;

    -- El permiso ANTES de mirar los productos: quien no puede registrar en la tienda no averigua nada de ellos.
    -- Una empresa ajena, inexistente o sin permiso da el mismo `42501`.
    if p_empresa not in (select private.empresas_accesibles())
       or not (select private.puede_registrar_envio_moto_en_empresa(p_empresa)) then
      raise exception 'Tu rol no puede registrar envíos en moto en esta tienda' using errcode = '42501';
    end if;
    v_empresa := p_empresa;
    if v_motivo = 'devolucion' and p_items is not null and jsonb_typeof(p_items) = 'array' and jsonb_array_length(p_items) > 0 then
      raise exception 'Una devolución no lleva productos' using errcode = '22023', hint = 'items';
    end if;
    if v_motivo = 'cambio' then
      -- Los productos que lleva el mensajero (FR-010): entre 1 y 20 renglones, cantidad entera de 1 a 999, solo productos simples.
      if p_items is null or jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 then
        raise exception 'Elegí al menos un producto que lleva' using errcode = '22023', hint = 'items';
      end if;
      if jsonb_array_length(p_items) > 20 then
        raise exception 'Un cambio admite hasta 20 productos' using errcode = '22023', hint = 'items';
      end if;
      for v_it in select value from jsonb_array_elements(p_items) loop
        if jsonb_typeof(v_it) <> 'object'
           or coalesce(v_it ->> 'producto_id', '') !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
           or coalesce(v_it ->> 'cantidad', '') !~ '^[0-9]{1,3}$'
           or (v_it ->> 'cantidad')::integer < 1 then
          raise exception 'Cada producto necesita su identificador y una cantidad entera de 1 a 999' using errcode = '22023', hint = 'items';
        end if;
      end loop;
      if exists (select 1 from jsonb_array_elements(p_items) e(value)
                  group by (e.value ->> 'producto_id')::uuid having sum((e.value ->> 'cantidad')::integer) > 999) then
        raise exception 'La cantidad de un producto no puede pasar de 999' using errcode = '22023', hint = 'items';
      end if;
      if exists (select 1 from jsonb_array_elements(p_items) e(value)
                  where not exists (select 1 from dominio.productos p
                                     where p.id = (e.value ->> 'producto_id')::uuid and p.organizacion_id = v_org and p.activo)) then
        raise exception 'Alguno de los productos no existe o está inactivo' using errcode = '22023', hint = 'items';
      end if;
      if exists (select 1 from jsonb_array_elements(p_items) e(value)
                  join dominio.producto_variantes v on v.producto_id = (e.value ->> 'producto_id')::uuid and v.organizacion_id = v_org) then
        raise exception 'Los productos con variantes todavía no se pueden enviar por cambio' using errcode = '22023', hint = 'items';
      end if;
    end if;

  end if;

  -- ── El envío: nunca escribe `rendido` ni `rendido_en` (quedan en sus defaults) ──
  insert into dominio.envios_moto (
    organizacion_id, motivo, comprobante_id, cliente_nombre, empresa_id, mensajero, guia, costo_envio, abono, enviado
  )
  values (
    v_org, v_motivo, v_c.id, case when v_motivo = 'venta' then null else v_cliente end, v_empresa,
    v_mensajero, v_guia, p_costo_envio, p_abono, coalesce(p_enviado, false)
  )
  returning * into v_e;

  -- ── La mercadería de una Venta: los productos de la factura, una fila por producto (FR-009) ──
  if v_motivo = 'venta' then
    insert into dominio.envios_moto_items (organizacion_id, envio_id, sentido, producto_id, cantidad)
    select v_org, v_e.id, 'lleva', l.producto_id, least(sum(l.cantidad), 999)
      from dominio.comprobantes_venta_lineas l
     where l.comprobante_id = v_c.id
       and l.organizacion_id = v_org
       and l.cantidad > 0
       and l.producto_id is not null   -- las líneas de Service no llevan producto: no son mercadería
     group by l.producto_id;
  end if;

  -- ── La mercadería de un Cambio: cada producto sale del stock en esta misma transacción (todo o nada, FR-010) ──
  if v_motivo = 'cambio' then
    for v_r in
      select (e.value ->> 'producto_id')::uuid as producto_id, sum((e.value ->> 'cantidad')::integer)::integer as cantidad
        from jsonb_array_elements(p_items) e(value)
       group by 1
       order by 1
    loop
      insert into dominio.envios_moto_items (organizacion_id, envio_id, sentido, producto_id, cantidad)
      values (v_org, v_e.id, 'lleva', v_r.producto_id, v_r.cantidad)
      returning id into v_item;
      -- Sin el `detail` del libro («Hay N unidades…»): un Operador sin Stock no debe poder leer el saldo de cualquier producto.
      begin
        perform private.mover_stock_envio_moto(v_org, v_e.id, v_item, v_r.producto_id, v_r.cantidad, 'salida');
      exception when sqlstate '23514' then
        -- Solo la falta de stock se reescribe; cualquier otra violación de un check se relanza tal cual para no taparla.
        if sqlerrm ~* 'stock' then
          raise exception 'No hay stock suficiente' using errcode = '23514', hint = 'items';
        end if;
        raise;
      end;
    end loop;
  end if;

  -- Los productos que salieron, para el rastro en Actividad (nombres de catálogo, no datos personales).
  if v_motivo = 'cambio' then
    select string_agg(p.nombre || ' ×' || i.cantidad, ', ' order by p.nombre) into v_productos
      from dominio.envios_moto_items i
      join dominio.productos p on p.id = i.producto_id and p.organizacion_id = i.organizacion_id
     where i.envio_id = v_e.id and i.organizacion_id = v_org and i.sentido = 'lleva';
  end if;

  -- ── El evento (FR-006): misma transacción. El cliente libre NO se copia (dato personal) ──
  perform private.registrar_actividad(
    'envio_moto.registrado',
    left(format('Registró el envío en moto %s con el mensajero %s (guía %s, costo %s, abona %s, %s)',
      case v_e.motivo when 'venta' then 'de la factura ' || v_c.numero when 'cambio' then 'por cambio (' || coalesce(v_productos, 'sin productos') || ')' else 'por devolución' end,
      v_e.mensajero, coalesce(v_e.guia, 'sin guía'), v_e.costo_envio, v_e.abono,
      case when v_e.enviado then 'enviado' else 'por enviar' end), 500),
    v_e.empresa_id
  );

  return v_e;
end;
$$;

comment on function public.registrar_envio_moto(uuid, text, text, numeric, numeric, boolean, text, text, uuid, jsonb) is
  'Registra un envío en moto (F-VTA-24 y MSF-1122): Venta (factura emitida con forma de envío moto; copia sus productos como mercadería), Cambio (descuenta del stock cada producto que lleva, todo o nada) o Devolución (cliente escrito, sin comprobante ni productos). Exige ventas en edición y rol operador o administrador en la empresa. Nunca escribe rendido ni rendido_en. El cliente libre no va al evento envio_moto.registrado.';
