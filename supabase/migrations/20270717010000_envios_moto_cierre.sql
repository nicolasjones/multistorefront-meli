-- MSF-1122 · F-VTA-50 (MSF-1125): cierre por producto de la mercadería de un envío en moto.
--
-- · `public.cerrar_item_envio_moto(item, resultado)`: cierra un renglón abierto. «Lleva»: `entregado` (sin stock), `volvio` (entrada
--   de stock si el envío es un Cambio; sin stock en una Venta, que se repone con nota de crédito) y `no_aparecio` (sin stock: queda
--   descontado y pendiente a nombre del mensajero). «Trae»: `buen_estado` (entrada; exige además `stock` en edición, porque la entrada
--   de lo que trae el cliente no tiene un descuento previo que la limite) y `fallado` (sin entrada). Un renglón cerrado no se reabre:
--   repetir el mismo resultado es idempotente (sin movimiento ni evento) y uno distinto responde `55000`. El renglón se bloquea
--   (`for update`) antes de decidir, así que dos cierres simultáneos no duplican el movimiento (y la referencia es única).
-- · `public.agregar_item_trae_envio_moto(envio, producto)`: suma un renglón «trae» de una unidad (hasta 20 por envío) en cualquier
--   motivo y con el envío rendido; no mueve stock.
-- · `public.listar_envios_moto`: misma firma; la etiqueta de mercadería se calcula con la prioridad de FR-023.
-- · Seguridad: `security definer`, `search_path = ''`, `revoke ... from public, anon`, `grant ... to authenticated`; permisos como registrar
--   un envío (operador o administrador con `ventas` en edición en la empresa del envío); un renglón o envío ajeno, de otra empresa o
--   inexistente responde igual (no encontrado, `P0002`); el cliente libre nunca entra al evento (dato personal).
-- · Esquema (Principio VII): sin tablas ni columnas nuevas. Las dos RPC y `listar_envios_moto` viven en `public` (API para la
--   app); leen y escriben `dominio.envios_moto_items` y `dominio.envios_moto` (dominio del producto) y mueven stock solo a través de
--   `private.mover_stock_envio_moto` (MSF-1124).
-- · Reversión: `drop function` de las dos RPC nuevas y restaurar `listar_envios_moto` de `20270714100200_envios_moto_rpc_motivo.sql`.
--   Los cierres y movimientos ya hechos no se deshacen con la función: son historial de stock.

-- ============================================================================
-- public.listar_envios_moto (misma firma; etiqueta de mercadería de FR-023)
-- ============================================================================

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
         -- Etiqueta de mercadería (FR-023), por prioridad: unidades en la calle, unidades que no aparecieron, lo traído sin revisar,
         -- «A retirar» (una Devolución sin nada traído todavía) y «Cerrado».
         (select case
                   when m.abiertas > 0 then m.abiertas || ' en la calle'
                   when m.sin_aparecer > 0 then m.sin_aparecer || ' sin aparecer'
                   when m.trae_abiertas > 0 then 'Trajo: revisar'
                   when e.motivo = 'devolucion' and m.trae_total = 0 then 'A retirar'
                   else 'Cerrado'
                 end
            from (select coalesce(sum(i.cantidad) filter (where i.sentido = 'lleva' and i.resultado is null), 0)::integer as abiertas,
                         coalesce(sum(i.cantidad) filter (where i.sentido = 'lleva' and i.resultado = 'no_aparecio'), 0)::integer as sin_aparecer,
                         count(*) filter (where i.sentido = 'trae' and i.resultado is null) as trae_abiertas,
                         count(*) filter (where i.sentido = 'trae') as trae_total
                    from dominio.envios_moto_items i
                   where i.envio_id = e.id and i.organizacion_id = e.organizacion_id) m),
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

-- ============================================================================
-- public.cerrar_item_envio_moto
-- ============================================================================

create or replace function public.cerrar_item_envio_moto(p_item_id uuid, p_resultado text)
returns table (item_id uuid, resultado text, movio_stock boolean)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_org uuid := (select private.organizacion_id());
  v_actor uuid := (select auth.uid());
  v_i dominio.envios_moto_items%rowtype;
  v_e dominio.envios_moto%rowtype;
  v_producto text;
  v_movio boolean := false;
begin
  if v_org is null or (select private.nivel_seccion('ventas')) <> 'edicion' then
    raise exception 'Necesitás permiso de edición en Ventas para cerrar la mercadería de un envío' using errcode = '42501';
  end if;
  if p_item_id is null or p_resultado is null
     or p_resultado not in ('entregado', 'volvio', 'no_aparecio', 'buen_estado', 'fallado') then
    raise exception 'El resultado no es válido' using errcode = '22023';
  end if;

  -- Se lee sin bloquear y se comprueba el permiso ANTES de tomar ningún lock (como el resto de las RPC de envíos): una persona
  -- sin rol de operador o administrador no puede frenar los cierres ajenos.
  select i.* into v_i
    from dominio.envios_moto_items i
    join dominio.envios_moto e on e.id = i.envio_id and e.organizacion_id = i.organizacion_id
   where i.id = p_item_id and i.organizacion_id = v_org
     and e.empresa_id in (select private.empresas_accesibles());
  if not found then
    raise exception 'No se encontró el producto del envío' using errcode = 'P0002';
  end if;
  select * into v_e from dominio.envios_moto e where e.id = v_i.envio_id and e.organizacion_id = v_org;

  if not (select private.puede_registrar_envio_moto_en_empresa(v_e.empresa_id)) then
    raise exception 'No tenés permiso para cerrar la mercadería de este envío' using errcode = '42501';
  end if;
  if (v_i.sentido = 'lleva' and p_resultado not in ('entregado', 'volvio', 'no_aparecio'))
     or (v_i.sentido = 'trae' and p_resultado not in ('buen_estado', 'fallado')) then
    raise exception 'Ese resultado no corresponde a este producto' using errcode = '22023';
  end if;
  -- La entrada de lo que trae el cliente no está respaldada por un descuento previo: exige el permiso de Stock.
  if p_resultado = 'buen_estado' and (select private.nivel_seccion('stock')) <> 'edicion' then
    raise exception 'Sumar al stock lo que trajo el cliente necesita permiso de edición en Stock' using errcode = '42501';
  end if;

  -- El renglón se bloquea antes de decidir: un segundo cierre simultáneo espera y ve el resultado ya guardado.
  select i.* into v_i from dominio.envios_moto_items i
   where i.id = p_item_id and i.organizacion_id = v_org
   for update;

  if v_i.resultado is not null then
    if v_i.resultado = p_resultado then
      return query select v_i.id, v_i.resultado, false;
      return;
    end if;
    raise exception 'El producto ya estaba cerrado como %: no se reabre', v_i.resultado using errcode = '55000';
  end if;

  if p_resultado = 'buen_estado' or (p_resultado = 'volvio' and v_e.motivo = 'cambio') then
    v_movio := private.mover_stock_envio_moto(v_org, v_e.id, v_i.id, v_i.producto_id, v_i.cantidad, 'entrada');
  end if;

  update dominio.envios_moto_items i
     set resultado = p_resultado, cerrado_en = now(), cerrado_por = v_actor
   where i.id = v_i.id and i.organizacion_id = v_org;

  select p.nombre into v_producto from dominio.productos p where p.id = v_i.producto_id and p.organizacion_id = v_org;
  -- El cliente libre NO se copia al evento (dato personal).
  perform private.registrar_actividad(
    'envio_moto.item_cerrado',
    left(format('Cerró %s × %s del envío en moto del mensajero %s como «%s»%s',
      coalesce(v_producto, 'un producto'), v_i.cantidad, v_e.mensajero,
      case p_resultado when 'entregado' then 'Entregado' when 'volvio' then 'Volvió' when 'no_aparecio' then 'No apareció'
                       when 'buen_estado' then 'En buen estado' else 'Fallado' end,
      case when v_movio then ' (sumado al stock)' else '' end), 500),
    v_e.empresa_id
  );

  return query select v_i.id, p_resultado, v_movio;
end;
$$;

revoke execute on function public.cerrar_item_envio_moto(uuid, text) from public, anon;
grant execute on function public.cerrar_item_envio_moto(uuid, text) to authenticated;

comment on function public.cerrar_item_envio_moto(uuid, text) is
  'Cierra un producto de la mercadería de un envío en moto (MSF-1122, F-VTA-50): entregado, volvio (suma stock solo en un Cambio), no_aparecio, buen_estado (suma stock; exige stock en edición) o fallado. Definitivo: el mismo resultado es idempotente y otro responde 55000. Exige ventas en edición y rol operador o administrador en la empresa del envío.';

-- ============================================================================
-- public.agregar_item_trae_envio_moto
-- ============================================================================

create or replace function public.agregar_item_trae_envio_moto(p_envio_id uuid, p_producto_id uuid)
returns dominio.envios_moto_items
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_org uuid := (select private.organizacion_id());
  v_e dominio.envios_moto%rowtype;
  v_producto text;
  v_i dominio.envios_moto_items%rowtype;
begin
  if v_org is null or (select private.nivel_seccion('ventas')) <> 'edicion' then
    raise exception 'Necesitás permiso de edición en Ventas para sumar mercadería a un envío' using errcode = '42501';
  end if;
  if p_envio_id is null or p_producto_id is null then
    raise exception 'Elegí el envío y el producto' using errcode = '22023';
  end if;

  -- Se lee sin bloquear y se comprueba el permiso antes de tomar el lock.
  select e.* into v_e
    from dominio.envios_moto e
   where e.id = p_envio_id and e.organizacion_id = v_org
     and e.empresa_id in (select private.empresas_accesibles());
  if not found then
    raise exception 'No se encontró el envío' using errcode = 'P0002';
  end if;
  if not (select private.puede_registrar_envio_moto_en_empresa(v_e.empresa_id)) then
    raise exception 'No tenés permiso para sumar mercadería a este envío' using errcode = '42501';
  end if;
  -- Recién ahora se bloquea el envío: el tope de renglones se cuenta sin carreras.
  perform 1 from dominio.envios_moto e where e.id = v_e.id and e.organizacion_id = v_org for update;

  select p.nombre into v_producto from dominio.productos p
   where p.id = p_producto_id and p.organizacion_id = v_org and p.activo;
  if v_producto is null then
    raise exception 'El producto no existe o está inactivo' using errcode = '22023', hint = 'items';
  end if;
  if exists (select 1 from dominio.producto_variantes v where v.producto_id = p_producto_id and v.organizacion_id = v_org) then
    raise exception 'Los productos con variantes todavía no se pueden registrar acá' using errcode = '22023', hint = 'items';
  end if;
  if (select count(*) from dominio.envios_moto_items i
       where i.envio_id = v_e.id and i.organizacion_id = v_org and i.sentido = 'trae') >= 20 then
    raise exception 'Un envío admite hasta 20 productos traídos del cliente' using errcode = '22023', hint = 'items';
  end if;

  insert into dominio.envios_moto_items (organizacion_id, envio_id, sentido, producto_id, cantidad)
  values (v_org, v_e.id, 'trae', p_producto_id, 1)
  returning * into v_i;

  perform private.registrar_actividad(
    'envio_moto.item_agregado',
    left(format('Anotó que el envío en moto del mensajero %s trajo 1 × %s', v_e.mensajero, v_producto), 500),
    v_e.empresa_id
  );

  return v_i;
end;
$$;

revoke execute on function public.agregar_item_trae_envio_moto(uuid, uuid) from public, anon;
grant execute on function public.agregar_item_trae_envio_moto(uuid, uuid) to authenticated;

comment on function public.agregar_item_trae_envio_moto(uuid, uuid) is
  'Suma un producto que trajo el cliente (una unidad, hasta 20 por envío) a un envío en moto (MSF-1122, F-VTA-50). Permitido en cualquier motivo y con el envío rendido; no mueve stock. Exige ventas en edición y rol operador o administrador en la empresa.';
