-- MSF-1111 (F-VTA-40/41, spec MSF-1111-venta-de-mostrador, D5/D6/D7b): piezas privadas que comparten las dos RPC de
-- lectura de la venta de mostrador (`buscar_productos_mostrador` y `stock_de_venta_mostrador`).
--
-- Esquemas (Principio VII): no se crea ni altera ninguna tabla. Las dos funciones son de apoyo (`private`), sin
-- privilegios para `authenticated` ni `anon`: solo las ejecutan las RPC de `public` (security definer) que las llaman.
--
-- · `private.deposito_mostrador(org, empresa)`: el depósito que `guardar_lineas_comprobante` asigna a una línea sin
--   depósito (el por defecto de la organización, activo y con venta para la empresa). No toca esa función.
-- · `private.stock_mostrador(org, empresa, producto, deposito)`: disponible del depósito (`cantidad - reservado`,
--   nunca negativo) y estado con la regla de `estado_stock` del listado. «A pedido» (`disponibilidad_manual`) no se frena
--   por stock. El mínimo del producto no sale de la función.
--
-- Migración aditiva. Reversión (migración posterior, no en este PR):
--   drop function private.stock_mostrador(uuid, uuid, uuid, uuid);
--   drop function private.deposito_mostrador(uuid, uuid);

create or replace function private.deposito_mostrador(p_org uuid, p_empresa uuid)
returns uuid
language sql
stable
set search_path = ''
as $$
  select d.id
    from dominio.depositos d
    join dominio.depositos_empresas de on de.deposito_id = d.id and de.empresa_id = p_empresa
   where d.organizacion_id = p_org and d.por_defecto and d.activo;
$$;

create or replace function private.stock_mostrador(p_org uuid, p_empresa uuid, p_producto uuid, p_deposito uuid)
returns table (disponible integer, estado text)
language sql
stable
set search_path = ''
as $$
  -- Sin fila de existencias el disponible es 0. `p_empresa` se exige: un depósito desde el que la empresa no vende
  -- no devuelve stock (no se sondean depósitos ajenos).
  select x.disponible,
         case
           when p.disponibilidad_manual is not distinct from 'a_pedido' then 'a_pedido'
           when x.disponible <= 0 then 'sin_stock'
           when x.disponible <= coalesce(e.minimo, 0) then 'stock_bajo'
           else 'disponible'
         end
    from dominio.productos p
    left join dominio.existencias e on e.producto_id = p.id and e.organizacion_id = p.organizacion_id
    cross join lateral (
      select coalesce((
        select greatest(ed.cantidad - ed.reservado, 0)
          from dominio.existencias_deposito ed
          join dominio.depositos_empresas de on de.deposito_id = ed.deposito_id and de.empresa_id = p_empresa
         where ed.producto_id = p.id and ed.deposito_id = p_deposito and ed.organizacion_id = p_org
      ), 0)::integer as disponible
    ) x
   where p.id = p_producto and p.organizacion_id = p_org;
$$;

revoke execute on function private.deposito_mostrador(uuid, uuid) from public, anon, authenticated;
revoke execute on function private.stock_mostrador(uuid, uuid, uuid, uuid) from public, anon, authenticated;

comment on function private.deposito_mostrador(uuid, uuid) is
  'MSF-1111: depósito que la venta asigna a una línea sin depósito en la empresa (el por defecto de la organización, activo y con venta para ella). Sin acceso para authenticated/anon.';
comment on function private.stock_mostrador(uuid, uuid, uuid, uuid) is
  'MSF-1111: disponible (cantidad - reservado, mínimo 0) del depósito y estado (sin_stock, stock_bajo, disponible, a_pedido) de un producto. No devuelve el mínimo. Sin acceso para authenticated/anon.';
