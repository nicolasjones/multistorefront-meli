-- MSF-1113 (F-VTA-41, spec MSF-1111-venta-de-mostrador, D2/D2b/D3/D4/D7b): `public.stock_de_venta_mostrador`, el stock de
-- las líneas de una venta de mostrador para mostrar las marcas y frenar «Cobrar» cuando falta stock.
--
-- · Lectura pura: no escribe, no registra actividad y no toca `guardar_lineas_comprobante` ni `confirmar_comprobante`.
-- · `security definer` + `set search_path = ''`: el aislamiento lo hacen el filtro por la organización de la sesión y el
--   nivel `ventas` = `edicion` en la empresa del comprobante (`private.nivel_ventas_en_empresa`).
-- · Toma las líneas del comprobante en la base (D4): el navegador no pide stock de depósitos ni productos arbitrarios; el
--   depósito es el que la base guardó en cada línea.
-- · Un único `42501` para sesión sin organización, comprobante ajeno, inexistente, sin permiso de edición o que ya no es un
--   borrador de factura (desvío deliberado de `PT404`/`PT409`: no se revela si el comprobante existe).
-- · Devuelve solo el disponible y el estado (D3): ni el mínimo, ni costos, ni otros depósitos. Las líneas `sin_stock` (de
--   Service) no se incluyen (D7b).
--
-- Esquemas (Principio VII): no se crea ni altera ninguna tabla.
-- Migración aditiva. Reversión (migración posterior, no en este PR):
--   drop function public.stock_de_venta_mostrador(uuid);

create or replace function public.stock_de_venta_mostrador(p_comprobante_id uuid)
returns table (linea_id uuid, producto_id uuid, deposito_id uuid, disponible integer, estado_stock text)
language plpgsql
stable
security definer
set search_path = ''
as $$
#variable_conflict use_column
declare
  v_org uuid := (select private.organizacion_id());
  v_empresa uuid;
  v_tipo text;
  v_estado text;
begin
  if v_org is null or (select auth.uid()) is null then
    raise exception 'No se puede consultar el stock de esta venta' using errcode = '42501';
  end if;

  select c.empresa_id, c.tipo, c.estado into v_empresa, v_tipo, v_estado
    from dominio.comprobantes_venta c
   where c.id = p_comprobante_id and c.organizacion_id = v_org;

  if v_empresa is null
     or (select private.nivel_ventas_en_empresa(v_empresa)) <> 'edicion'
     or v_tipo is distinct from 'factura' or v_estado is distinct from 'borrador' then
    raise exception 'No se puede consultar el stock de esta venta' using errcode = '42501';
  end if;

  return query
  select l.id, l.producto_id, l.deposito_id, s.disponible, s.estado
    from dominio.comprobantes_venta_lineas l
    cross join lateral private.stock_mostrador(v_org, v_empresa, l.producto_id, l.deposito_id) s
   where l.comprobante_id = p_comprobante_id and l.organizacion_id = v_org
     and not l.sin_stock and l.producto_id is not null
   order by l.orden, l.id;
end;
$$;

revoke execute on function public.stock_de_venta_mostrador(uuid) from public, anon;
grant execute on function public.stock_de_venta_mostrador(uuid) to authenticated;

comment on function public.stock_de_venta_mostrador(uuid) is
  'MSF-1113 (F-VTA-41): disponible del depósito de cada línea de una venta de mostrador y su estado (sin_stock, stock_bajo, disponible, a_pedido). Exige ventas en edición en la empresa del comprobante y que sea un borrador de factura; un único 42501 para ajeno, inexistente o cerrado. No devuelve el mínimo ni costos.';
