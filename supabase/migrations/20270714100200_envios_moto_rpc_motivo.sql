-- MSF-1122 · F-VTA-48 (MSF-1123): las RPC de envíos en moto conocen el motivo (Venta, Cambio, Devolución) y la mercadería.
--
-- Esquema (Principio VII), verificado objeto por objeto (todas son RPC de plataforma de la pantalla, en `public`, como sus
-- versiones anteriores; las tablas que leen y escriben son de `dominio`):
--   public.registrar_envio_moto        se REEMPLAZA (firma nueva: se suman `p_motivo`, `p_cliente`, `p_empresa` y `p_items` AL FINAL,
--                                      así las llamadas posicionales de seis argumentos siguen válidas). Antes `drop function` de la vieja.
--   public.listar_envios_moto          se RECREA (suma motivo, cliente libre, empresa propia y la etiqueta de mercadería; el comprobante
--                                      puede ser nulo). Cambia el tipo de retorno: `drop function` + `create`.
--   public.listar_items_envio_moto     nueva: la mercadería de un envío (solo lectura).
--   public.actualizar_envio_moto       se reemplaza desde su última definición en `dokploy` (20270507440000): permiso y evento por la
--                                      empresa propia del envío; el comprobante es opcional.
--   public.rendir_envios_moto          ídem desde 20270507450000: un Cambio o una Devolución se rinden (el efectivo cuenta) SIN asiento
--                                      en el libro de cobros (caen en `sin_cobro`, como un abono 0).
--   public.resumen_motos_sin_rendir    ídem desde 20270228110000: cuenta también Cambio y Devolución.
--   private.puede_rendir_envio_moto_en_empresa / puede_registrar_envio_moto_en_empresa: sin cambio; ahora reciben `envios_moto.empresa_id`.
--
-- Reglas (decisiones.md D2, D13, D15, D16, D19, D20):
-- · Venta como hoy; copia los renglones del comprobante como mercadería «lleva» (producto, cantidad sumada por producto, tope 999).
-- · Cambio y Devolución: cliente libre y mensajero obligatorios, empresa accesible con `ventas` en edición y rol Operador o
--   Administrador. El Cambio se rechaza hasta que entre F-VTA-49 (22023, FR-008): ningún Cambio se registra sin descontar stock.
--   La Devolución no admite productos.
-- · El cliente libre es dato personal: NO se copia a `registro_actividad` (los eventos llevan motivo y mensajero).
-- · `security definer`, `search_path = ''`, `revoke ... from public, anon`, `grant ... to authenticated`. La organización y el actor
--   salen de la sesión.
--
-- Reversión (migración posterior): volver a crear las seis funciones con sus definiciones anteriores (registrar y listar en
-- 20270228110000; actualizar en 20270507440000; rendir en 20270507450000; resumen en 20270228110000) previo `drop function` de las
-- firmas nuevas de registrar y listar, y `drop function public.listar_items_envio_moto(uuid)`; solo si no hay envíos con motivo distinto de
-- `venta` (ver 20270714100000).

-- ============================================================================
-- public.registrar_envio_moto
-- ============================================================================

drop function if exists public.registrar_envio_moto(uuid, text, text, numeric, numeric, boolean);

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

  -- La mercadería de un Cambio llega con F-VTA-49 (con su descuento de stock): hasta entonces no se registra (FR-008, D20).
  if v_motivo = 'cambio' then
    raise exception 'Los envíos por cambio todavía no están habilitados' using errcode = '22023', hint = 'motivo';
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
    -- ── Devolución: cliente escrito, sin comprobante ni productos que lleva ──
    if p_comprobante_id is not null then
      raise exception 'Una devolución no lleva comprobante' using errcode = '22023', hint = 'comprobante_id';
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
    if p_items is not null and jsonb_typeof(p_items) = 'array' and jsonb_array_length(p_items) > 0 then
      raise exception 'Una devolución no lleva productos' using errcode = '22023', hint = 'items';
    end if;

    -- El permiso por la empresa indicada; una empresa ajena, inexistente o sin permiso da el mismo `42501`.
    if p_empresa not in (select private.empresas_accesibles())
       or not (select private.puede_registrar_envio_moto_en_empresa(p_empresa)) then
      raise exception 'Tu rol no puede registrar envíos en moto en esta tienda' using errcode = '42501';
    end if;
    v_empresa := p_empresa;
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

  -- ── El evento (FR-006): misma transacción. El cliente libre NO se copia (dato personal) ──
  perform private.registrar_actividad(
    'envio_moto.registrado',
    left(format('Registró el envío en moto %s con el mensajero %s (guía %s, costo %s, abona %s, %s)',
      case v_e.motivo when 'venta' then 'de la factura ' || v_c.numero else 'por devolución' end,
      v_e.mensajero, coalesce(v_e.guia, 'sin guía'), v_e.costo_envio, v_e.abono,
      case when v_e.enviado then 'enviado' else 'por enviar' end), 500),
    v_e.empresa_id
  );

  return v_e;
end;
$$;

revoke execute on function public.registrar_envio_moto(uuid, text, text, numeric, numeric, boolean, text, text, uuid, jsonb) from public, anon;
grant execute on function public.registrar_envio_moto(uuid, text, text, numeric, numeric, boolean, text, text, uuid, jsonb) to authenticated;

comment on function public.registrar_envio_moto(uuid, text, text, numeric, numeric, boolean, text, text, uuid, jsonb) is
  'Registra un envío en moto (F-VTA-24 y MSF-1122): Venta (factura emitida con forma de envío moto; copia sus productos como mercadería), Cambio (deshabilitado hasta F-VTA-49) o Devolución (cliente escrito, sin comprobante ni productos). Exige ventas en edición y rol operador o administrador en la empresa. Nunca escribe rendido ni rendido_en. El cliente libre no va al evento envio_moto.registrado.';

-- ============================================================================
-- public.listar_envios_moto
-- ============================================================================

drop function if exists public.listar_envios_moto(uuid, integer, integer);

create or replace function public.listar_envios_moto(
  p_empresa_id uuid default null,
  p_pagina integer default 1,
  p_tamano integer default 25
)
returns table (
  id uuid,
  motivo text,
  comprobante_id uuid,
  comprobante_numero text,
  empresa_id uuid,
  empresa text,
  fecha date,
  cliente text,
  mensajero text,
  guia text,
  costo_envio numeric,
  abono numeric,
  enviado boolean,
  rendido boolean,
  rendido_en timestamptz,
  actualizado_en timestamptz,
  puede_editar boolean,
  puede_rendir boolean,
  bloqueado_motivo text,
  mercaderia text,
  filas bigint
)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_org uuid := (select private.organizacion_id());
  v_tamano integer := least(greatest(coalesce(p_tamano, 25), 1), 100);
  v_pagina integer := least(greatest(coalesce(p_pagina, 1), 1), 100000);
begin
  if v_org is null or (select private.nivel_seccion('ventas')) not in ('lectura', 'edicion') then
    raise exception 'Necesitás acceso a Ventas para ver los envíos en moto' using errcode = '42501';
  end if;

  return query
  select e.id,
         e.motivo,
         e.comprobante_id,
         c.numero,
         e.empresa_id,
         em.nombre,
         coalesce(c.fecha, (e.created_at at time zone 'America/Argentina/Buenos_Aires')::date),
         -- Venta: el cliente de la factura; Cambio y Devolución: el escrito a mano.
         coalesce(cl.nombre, e.cliente_nombre),
         e.mensajero,
         e.guia,
         e.costo_envio,
         e.abono,
         e.enviado,
         e.rendido,
         e.rendido_en,
         e.updated_at,
         -- Un envío rendido o de una factura anulada es de solo lectura: no se ofrece «Editar».
         (not e.rendido and c.estado is distinct from 'anulada'
           and (select private.puede_registrar_envio_moto_en_empresa(e.empresa_id))),
         -- Solo se rinde lo enviado y no rendido (de una factura no anulada), y solo el Administrador.
         (e.enviado and not e.rendido and c.estado is distinct from 'anulada'
           and (c.estado is distinct from 'borrador' or e.abono = 0)
           and (select private.puede_rendir_envio_moto_en_empresa(e.empresa_id))),
         -- El motivo del bloqueo, para que la pantalla lo muestre en castellano.
         case when c.estado = 'anulada' and not e.rendido
              then format('La factura %s fue anulada: el envío no se puede editar ni rendir.', c.numero)
              when c.estado = 'borrador' and e.abono > 0 and not e.rendido
              then 'Confirmá la factura antes de rendir' end,
         -- Etiqueta mínima de mercadería de F-VTA-48; el cierre por producto llega con F-VTA-50.
         case when e.motivo = 'devolucion' then 'A retirar' else 'Cerrado' end,
         count(*) over () as filas
    from dominio.envios_moto e
    join dominio.empresas em on em.id = e.empresa_id and em.organizacion_id = e.organizacion_id
    left join dominio.comprobantes_venta c on c.id = e.comprobante_id and c.organizacion_id = e.organizacion_id
    -- `left join`: un cliente que no se pueda leer no hace perder la fila del envío.
    left join dominio.clientes cl on cl.id = c.cliente_id and cl.organizacion_id = c.organizacion_id
   where e.organizacion_id = v_org
     and e.empresa_id in (select private.empresas_accesibles())
     and (select private.nivel_ventas_en_empresa(e.empresa_id)) in ('lectura', 'edicion')
     and (p_empresa_id is null or e.empresa_id = p_empresa_id)
   order by coalesce(c.fecha, (e.created_at at time zone 'America/Argentina/Buenos_Aires')::date) desc, e.created_at desc, e.id
   limit v_tamano
  offset (v_pagina - 1) * v_tamano;
end;
$$;

revoke execute on function public.listar_envios_moto(uuid, integer, integer) from public, anon;
grant execute on function public.listar_envios_moto(uuid, integer, integer) to authenticated;

comment on function public.listar_envios_moto(uuid, integer, integer) is
  'Envíos en moto de la organización (F-VTA-24 y MSF-1122): más reciente primero, de las empresas accesibles y, si viene, de p_empresa_id. Trae motivo, comprobante (nulo en Cambio y Devolución), el cliente (de la factura o el escrito), puede_editar, puede_rendir, bloqueado_motivo, la etiqueta de mercadería y el total de filas para la carga por tandas.';

-- ============================================================================
-- public.listar_items_envio_moto
-- ============================================================================

create or replace function public.listar_items_envio_moto(p_envio_id uuid)
returns table (
  id uuid,
  sentido text,
  producto_id uuid,
  producto text,
  sku text,
  cantidad integer,
  resultado text,
  cerrado_en timestamptz
)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_org uuid := (select private.organizacion_id());
begin
  if v_org is null or (select private.nivel_seccion('ventas')) not in ('lectura', 'edicion') then
    raise exception 'Necesitás acceso a Ventas para ver la mercadería de los envíos en moto' using errcode = '42501';
  end if;

  -- Un envío ajeno o inexistente devuelve cero filas: no se distingue de uno sin mercadería.
  return query
  select i.id, i.sentido, i.producto_id, p.nombre, p.sku, i.cantidad, i.resultado, i.cerrado_en
    from dominio.envios_moto_items i
    join dominio.envios_moto e on e.id = i.envio_id and e.organizacion_id = i.organizacion_id
    join dominio.productos p on p.id = i.producto_id and p.organizacion_id = i.organizacion_id
   where i.envio_id = p_envio_id
     and i.organizacion_id = v_org
     and e.empresa_id in (select private.empresas_accesibles())
     and (select private.nivel_ventas_en_empresa(e.empresa_id)) in ('lectura', 'edicion')
   order by i.sentido, i.created_at, i.id;
end;
$$;

revoke execute on function public.listar_items_envio_moto(uuid) from public, anon;
grant execute on function public.listar_items_envio_moto(uuid) to authenticated;

comment on function public.listar_items_envio_moto(uuid) is
  'Mercadería de un envío en moto (MSF-1122): lo que lleva y lo que trae, con su resultado. Solo lectura, acotada a la empresa del envío.';

-- ============================================================================
-- public.actualizar_envio_moto (desde 20270507440000)
-- ============================================================================

create or replace function public.actualizar_envio_moto(
  p_id uuid,
  p_mensajero text,
  p_guia text,
  p_costo_envio numeric,
  p_abono numeric,
  p_enviado boolean,
  p_actualizado_en timestamptz
)
returns dominio.envios_moto
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_org uuid := (select private.organizacion_id());
  v_actor uuid := (select auth.uid());
  v_mensajero text := private.normalizar_mensajero(p_mensajero);
  v_guia text := nullif(btrim(coalesce(p_guia, '')), '');
  v_ant dominio.envios_moto;
  v_c dominio.comprobantes_venta;
  v_e dominio.envios_moto;
  v_cambios text[] := array[]::text[];
begin
  if v_org is null or v_actor is null then
    raise exception 'Necesitás una sesión con organización para editar envíos en moto' using errcode = '42501';
  end if;

  -- ── Validaciones del pedido (FR-005) ──────────────────────────────────────
  if p_id is null then
    raise exception 'El envío es obligatorio' using errcode = '22023';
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
  if p_enviado is null then
    raise exception 'Indicá si el envío está enviado' using errcode = '22023', hint = 'enviado';
  end if;

  -- ── El envío: primero se lee sin bloquear y se comprueba el permiso (ver abajo) ──
  select * into v_ant
    from dominio.envios_moto e
   where e.id = p_id
     and e.organizacion_id = v_org;

  -- ── El permiso es el de la EMPRESA del envío (FR-008, MSF-1122), ANTES de cualquier bloqueo ──
  -- Un envío que no existe, de otra organización o de una tienda sin permiso da el MISMO `42501` (no revela existencia).
  if not found or not (select private.puede_registrar_envio_moto_en_empresa(v_ant.empresa_id)) then
    raise exception 'Tu rol no puede editar envíos en moto en esta tienda' using errcode = '42501';
  end if;

  -- Con permiso se bloquea la fila: serializa dos ediciones y la rendición.
  select * into v_ant
    from dominio.envios_moto e
   where e.id = p_id
     and e.organizacion_id = v_org
     for update;
  -- Solo una Venta tiene comprobante; un Cambio o una Devolución no.
  if v_ant.comprobante_id is not null then
    select * into v_c
      from dominio.comprobantes_venta c
     where c.id = v_ant.comprobante_id
       and c.organizacion_id = v_org;
  end if;

  -- ── Un envío rendido es de solo lectura (FR-005) ──────────────────────────
  if v_ant.rendido then
    raise exception 'El envío ya está rendido: no se puede editar' using errcode = 'PT409';
  end if;

  -- ── Una factura anulada después de cargar el envío lo bloquea (decisión de Nicolás, 2026-11-12) ──
  if v_ant.comprobante_id is not null and v_c.estado = 'anulada' then
    raise exception 'La factura % fue anulada: el envío en moto ya no se puede editar', v_c.numero
      using errcode = 'PT409';
  end if;

  -- ── Bloqueo optimista (FR-005): la versión leída en pantalla tiene que ser la vigente ──
  if p_actualizado_en is null or v_ant.updated_at <> p_actualizado_en then
    raise exception 'El envío fue modificado por otra persona' using errcode = 'PT412';
  end if;

  -- ── Qué cambió (para el evento) ───────────────────────────────────────────
  if v_ant.mensajero is distinct from v_mensajero then
    v_cambios := v_cambios || format('mensajero %s → %s', v_ant.mensajero, v_mensajero);
  end if;
  if v_ant.guia is distinct from v_guia then
    v_cambios := v_cambios || format('guía %s → %s', coalesce(v_ant.guia, 'sin guía'), coalesce(v_guia, 'sin guía'));
  end if;
  if v_ant.costo_envio is distinct from p_costo_envio then
    v_cambios := v_cambios || format('costo %s → %s', v_ant.costo_envio, p_costo_envio);
  end if;
  if v_ant.abono is distinct from p_abono then
    v_cambios := v_cambios || format('abona %s → %s', v_ant.abono, p_abono);
  end if;
  if v_ant.enviado is distinct from p_enviado then
    v_cambios := v_cambios || format('enviado %s → %s',
      case when v_ant.enviado then 'sí' else 'no' end, case when p_enviado then 'sí' else 'no' end);
  end if;

  -- ── La edición: no toca `rendido` ni `rendido_en` ─────────────────────────
  update dominio.envios_moto e
     set mensajero = v_mensajero,
         guia = v_guia,
         costo_envio = p_costo_envio,
         abono = p_abono,
         enviado = p_enviado,
         -- now() es constante en la transacción: sin esto dos cambios en la misma transacción
         -- repetirían updated_at y no avanzaría el bloqueo.
         updated_at = greatest(clock_timestamp(), v_ant.updated_at + interval '1 microsecond')
   where e.id = v_ant.id
  returning * into v_e;

  -- ── El evento (FR-009): misma transacción, con actor, comprobante, mensajero y cambios ──
  perform private.registrar_actividad(
    'envio_moto.actualizado',
    left(format('Editó el envío en moto %s (mensajero %s): %s',
      case v_e.motivo when 'venta' then 'de la factura ' || v_c.numero when 'cambio' then 'por cambio' else 'por devolución' end,
      v_e.mensajero,
      case when cardinality(v_cambios) = 0 then 'sin cambios' else array_to_string(v_cambios, '; ') end), 500),
    v_e.empresa_id
  );

  return v_e;
end;
$$;

revoke execute on function public.actualizar_envio_moto(uuid, text, text, numeric, numeric, boolean, timestamptz) from public, anon;
grant execute on function public.actualizar_envio_moto(uuid, text, text, numeric, numeric, boolean, timestamptz) to authenticated;

comment on function public.actualizar_envio_moto(uuid, text, text, numeric, numeric, boolean, timestamptz) is
  'Edita mensajero, guía, costo, abono y Enviado de un envío en moto (F-VTA-24 y MSF-1122): bloqueo optimista por updated_at (PT412), rechaza un envío rendido o de una factura anulada (PT409) y nunca escribe rendido ni rendido_en. Permiso por la empresa del envío (ventas en edición y rol operador o administrador). No toca la mercadería ni el stock. Deja el evento envio_moto.actualizado.';

-- ============================================================================
-- public.rendir_envios_moto (desde 20270507450000)
-- ============================================================================

create or replace function public.rendir_envios_moto(p_ids uuid[])
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_org uuid := (select private.organizacion_id());
  v_actor uuid := (select auth.uid());
  v_ids uuid[];
  v_encontrados integer;
  v_pendientes integer;
  v_no_enviados integer;
  v_mensajeros integer;
  v_mensajero text;
  v_total_abono numeric(14, 2);
  v_total_costo numeric(14, 2);
  v_total_cobrado numeric(14, 2) := 0;
  v_sin_cobro integer := 0;
  v_empresas uuid[] := array[]::uuid[];
  v_empresa uuid;
  v_numeros text[] := array[]::text[];
  v_comprobantes text;
  v_detalle text;
  v_anulada text;
  v_borradores text;
  v_e dominio.envios_moto;
  v_c dominio.comprobantes_venta;
  v_saldo record;
  v_importe numeric(14, 2);
  v_forma_pago_id uuid;
  v_cobro_id uuid;
begin
  if v_org is null or v_actor is null then
    raise exception 'Necesitás una sesión con organización para rendir envíos en moto' using errcode = '42501';
  end if;

  -- ── Validaciones del pedido (FR-021) ──────────────────────────────────────
  if p_ids is null or cardinality(p_ids) = 0 then
    raise exception 'Elegí al menos un envío para rendir' using errcode = '22023';
  end if;
  if exists (select 1 from unnest(p_ids) as x(id) where x.id is null) then
    raise exception 'Alguno de los envíos no es válido' using errcode = '22023';
  end if;
  if cardinality(p_ids) > 500 then
    raise exception 'No se pueden rendir más de 500 envíos a la vez' using errcode = '22023';
  end if;

  select coalesce(array_agg(distinct x.id), array[]::uuid[]) into v_ids from unnest(p_ids) as x(id);

  -- ── El permiso ANTES de cualquier bloqueo y sin revelar la existencia (revisión de seguridad del 2026-11-12) ──
  -- Se resuelven los envíos SIN lock, con el permiso de la EMPRESA de cada uno (FR-020): solo el Administrador. Un id que no
  -- existe, es de otra organización o de una tienda donde no se puede rendir da el MISMO `42501`: no se sabe si existe, y quien
  -- no puede rendir no toma ningún lock.
  if (select private.nivel_seccion('ventas')) not in ('lectura', 'edicion') then
    raise exception 'Tu rol no puede rendir envíos en moto en esta tienda' using errcode = '42501';
  end if;

  select count(*) into v_encontrados
    from dominio.envios_moto e
   where e.id = any (v_ids)
     and e.organizacion_id = v_org
     and (select private.puede_rendir_envio_moto_en_empresa(e.empresa_id));
  if v_encontrados <> cardinality(v_ids) then
    raise exception 'Tu rol no puede rendir envíos en moto en esta tienda' using errcode = '42501';
  end if;

  -- ── Los envíos, con bloqueo de fila (en orden fijo, sin interbloqueos): serializa dos rendiciones ──
  -- Un reintento concurrente espera acá y después ve los envíos ya rendidos: no hay doble evento ni doble cobro.
  perform 1
    from dominio.envios_moto e
   where e.id = any (v_ids)
     and e.organizacion_id = v_org
   order by e.id
     for update;

  -- ── Lo pendiente: los ya rendidos se ignoran (idempotencia, FR-020) ───────
  select count(*),
         count(*) filter (where not e.enviado),
         count(distinct lower(e.mensajero)),
         min(e.mensajero),
         coalesce(sum(e.abono), 0),
         coalesce(sum(e.costo_envio), 0)
    into v_pendientes, v_no_enviados, v_mensajeros, v_mensajero, v_total_abono, v_total_costo
    from dominio.envios_moto e
   where e.id = any (v_ids)
     and e.organizacion_id = v_org
     and not e.rendido;

  if v_pendientes = 0 then
    return jsonb_build_object(
      'cantidad', 0, 'mensajero', null, 'total_abono', 0, 'total_costo', 0, 'neto', 0,
      'total_cobrado', 0, 'sin_cobro', 0);
  end if;

  -- ── Factura anulada después de cargar el envío: no se rinde (decisión de Nicolás, 2026-11-12) ──
  select string_agg(c.numero, ', ' order by c.numero) into v_anulada
    from dominio.envios_moto e
    join dominio.comprobantes_venta c on c.id = e.comprobante_id and c.organizacion_id = e.organizacion_id
   where e.id = any (v_ids)
     and e.organizacion_id = v_org
     and not e.rendido
     and c.estado = 'anulada';
  if v_anulada is not null then
    raise exception 'La factura % fue anulada: su envío en moto no se puede rendir, no se rindió ninguno', v_anulada
      using errcode = 'PT409';
  end if;

  -- ── Facturas en borrador con abono: se listan todas, como las anuladas ────
  select string_agg(c.numero, ', ' order by c.numero) into v_borradores
    from dominio.envios_moto e
    join dominio.comprobantes_venta c on c.id = e.comprobante_id and c.organizacion_id = e.organizacion_id
   where e.id = any (v_ids)
     and e.organizacion_id = v_org
     and not e.rendido
     and e.abono > 0
     and c.estado = 'borrador';
  if v_borradores is not null then
    raise exception 'La factura % está en borrador: confirmala antes de rendir su envío en moto, no se rindió ninguno', v_borradores
      using errcode = 'PT409';
  end if;

  -- ── El cobro lo escribe `registrar_cobro_interno`, que exige que el actor sea miembro con acceso a la tienda ──
  -- (un superadmin con organización activa pero sin membresía pasa el permiso de rendir y no puede cobrar): se avisa antes
  -- de empezar, con un mensaje claro.
  if exists (
    select 1
      from dominio.envios_moto e
      join dominio.comprobantes_venta c on c.id = e.comprobante_id and c.organizacion_id = e.organizacion_id
     where e.id = any (v_ids)
       and e.organizacion_id = v_org
       and not e.rendido
       and e.abono > 0
       and c.estado <> 'cobrado'
       and not exists (
         select 1 from public.usuarios_organizacion u
          where u.user_id = v_actor
            and u.organizacion_id = v_org
            and u.estado = 'activo'
            and (u.rol_id = 'administrador' or exists (
              select 1 from public.usuarios_empresas ue
               where ue.user_id = u.user_id and ue.empresa_id = c.empresa_id)))
  ) then
    raise exception 'Para rendir y registrar el cobro tenés que ser miembro de la organización con acceso a la tienda de la factura: un superadmin sin membresía no puede rendir'
      using errcode = '42501';
  end if;

  -- ── Solo se rinde lo enviado (FR-020) ─────────────────────────────────────
  if v_no_enviados > 0 then
    raise exception 'Solo se rinden los envíos ya enviados: hay % sin marcar como enviado, no se rindió ninguno', v_no_enviados
      using errcode = '22023';
  end if;

  -- ── Un solo mensajero por rendición, sin distinguir mayúsculas (FR-021) ───
  if v_mensajeros > 1 then
    raise exception 'La selección mezcla mensajeros: rendí un mensajero por vez, no se rindió ninguno'
      using errcode = '22023';
  end if;

  -- ── La rendición y el cobro de cada envío, en orden de id ─────────────────
  for v_e in
    select e.*
      from dominio.envios_moto e
     where e.id = any (v_ids)
       and e.organizacion_id = v_org
       and not e.rendido
     order by e.id
  loop
    -- La factura, con bloqueo de fila (el orden de bloqueo es envío → factura, como en los contrarreembolsos).
    -- Un Cambio o una Devolución no tienen factura: rinden el efectivo sin asiento en el libro de cobros (MSF-1122).
    v_c := null;
    if v_e.comprobante_id is not null then
      select * into v_c
        from dominio.comprobantes_venta c
       where c.id = v_e.comprobante_id
         and c.organizacion_id = v_org
         for update;
    end if;

    -- Una anulación que llegó entre la lectura de arriba y este bloqueo también frena la rendición.
    if v_e.comprobante_id is not null and v_c.estado = 'anulada' then
      raise exception 'La factura % fue anulada: su envío en moto no se puede rendir, no se rindió ninguno', v_c.numero
        using errcode = 'PT409';
    end if;

    v_cobro_id := null;
    v_importe := 0;

    -- Una factura que ya está en Cobrado (p. ej. pagada en mostrador, antes del libro de cobros) no recibe cobro: el envío se
    -- rinde y el estado queda intacto (con una forma que genera deuda, un cobro la haría retroceder a Deuda).
    if v_e.comprobante_id is not null and v_e.abono > 0 and v_c.estado <> 'cobrado' then
      select * into v_saldo from private.saldo_comprobante(v_c.id);
      -- El tope del cobro es el saldo neto (total − cobros − notas de crédito): nunca se cobra de más.
      v_importe := least(v_e.abono, v_saldo.saldo);
    end if;

    if v_importe > 0 then
      if v_c.estado = 'borrador' then
        raise exception 'La factura % está en borrador: confirmala antes de rendir su envío en moto, no se rindió ninguno', v_c.numero
          using errcode = 'PT409';
      end if;

      -- La forma de pago: la de la factura si la tiene; si no, la forma «Contrarreembolso» de la tienda.
      v_forma_pago_id := v_c.forma_pago_id;
      if v_forma_pago_id is null then
        select f.id into v_forma_pago_id
          from dominio.formas_pago f
         where f.organizacion_id = v_org
           and f.empresa_id = v_c.empresa_id
           and f.tipo = 'contrarreembolso'
           and f.activo
         order by f.orden, f.nombre
         limit 1;
      end if;
      if v_forma_pago_id is null then
        raise exception 'La factura % no tiene forma de pago y la tienda no tiene una forma «Contrarreembolso»: no se puede registrar el cobro, no se rindió ninguno', v_c.numero
          using errcode = '22023';
      end if;

      -- El único camino al libro de cobros: valida el tope, pasa la factura a Cobrado o Deuda y deja su evento.
      v_cobro_id := private.registrar_cobro_interno(
        v_c.id, v_importe, v_forma_pago_id, null, 'contrarreembolso', v_actor);
      v_total_cobrado := v_total_cobrado + v_importe;
    else
      v_sin_cobro := v_sin_cobro + 1;
    end if;

    -- Escribe solo `rendido`, `rendido_en` y `cobro_id` (no toca `updated_at`: la rendición no cambia los datos del envío).
    update dominio.envios_moto e
       set rendido = true,
           rendido_en = now(),
           cobro_id = v_cobro_id
     where e.id = v_e.id;

    v_numeros := v_numeros || case v_e.motivo when 'venta' then v_c.numero when 'cambio' then 'cambio' else 'devolución' end;
    v_empresas := v_empresas || v_e.empresa_id;
  end loop;

  -- ── El evento (FR-024): uno por rendición, en la misma transacción ────────
  -- La empresa del evento es la de los envíos si todos son de una sola; si no, queda sin empresa.
  select array_agg(distinct x) into v_empresas from unnest(v_empresas) as x;
  v_empresa := case when cardinality(v_empresas) = 1 then v_empresas[1] else null end;

  select string_agg(n, ', ' order by n) into v_comprobantes from unnest(v_numeros) as n;

  v_detalle := format('Rindió %s envío(s) en moto del mensajero %s: total a rendir %s, costo %s, neto %s, cobrado en el libro %s. Facturas: ',
    v_pendientes, v_mensajero, v_total_abono, v_total_costo, v_total_abono - v_total_costo, v_total_cobrado);
  if length(v_detalle) + length(v_comprobantes) > 500 then
    v_detalle := v_detalle || left(v_comprobantes, greatest(500 - length(v_detalle) - 1, 0)) || '…';
  else
    v_detalle := v_detalle || v_comprobantes;
  end if;

  perform private.registrar_actividad('envio_moto.rendido', v_detalle, v_empresa);

  return jsonb_build_object(
    'cantidad', v_pendientes,
    'mensajero', v_mensajero,
    'total_abono', v_total_abono,
    'total_costo', v_total_costo,
    'neto', v_total_abono - v_total_costo,
    'total_cobrado', v_total_cobrado,
    'sin_cobro', v_sin_cobro);
end;
$$;

revoke execute on function public.rendir_envios_moto(uuid[]) from public, anon;
grant execute on function public.rendir_envios_moto(uuid[]) to authenticated;

comment on function public.rendir_envios_moto(uuid[]) is
  'Rinde envíos en moto de un mismo mensajero (F-VTA-25 y MSF-1122): solo el Administrador. La Venta registra el cobro en el libro; un Cambio o una Devolución rinden el efectivo sin asiento (cuentan en sin_cobro). Idempotente; todo o nada.';

-- ============================================================================
-- public.resumen_motos_sin_rendir (desde 20270228110000)
-- ============================================================================

create or replace function public.resumen_motos_sin_rendir(
  p_empresa_id uuid default null
)
returns table (
  monto numeric,
  entregas integer
)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_org uuid := (select private.organizacion_id());
begin
  if v_org is null or (select private.nivel_seccion('ventas')) not in ('lectura', 'edicion') then
    raise exception 'Necesitás acceso a Ventas para ver los envíos en moto' using errcode = '42501';
  end if;

  return query
  select coalesce(sum(e.abono), 0)::numeric,
         count(*)::integer
    from dominio.envios_moto e
    left join dominio.comprobantes_venta c on c.id = e.comprobante_id and c.organizacion_id = e.organizacion_id
   where e.organizacion_id = v_org
     and not e.rendido
     and e.abono > 0
     -- Un envío de una factura anulada no se puede rendir: no cuenta como pendiente (decisión del 2026-11-12).
     and c.estado is distinct from 'anulada'
     and e.empresa_id in (select private.empresas_accesibles())
     and (select private.nivel_ventas_en_empresa(e.empresa_id)) in ('lectura', 'edicion')
     and (p_empresa_id is null or e.empresa_id = p_empresa_id);
end;
$$;

revoke execute on function public.resumen_motos_sin_rendir(uuid) from public, anon;
grant execute on function public.resumen_motos_sin_rendir(uuid) to authenticated;

comment on function public.resumen_motos_sin_rendir(uuid) is
  'Tarjeta «Motos sin rendir» (F-VTA-25 y MSF-1122): suma del abono y cantidad de los envíos en moto sin rendir (Venta de factura no anulada, Cambio o Devolución) con abono mayor a 0, sobre las empresas accesibles y el filtro opcional de tienda.';
