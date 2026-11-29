-- MSF-975 (cierre, lote 110): margen por lista de precios.
-- El lote 93 dejó el margen fuera por creer que la línea de venta no guardaba el costo. Sí lo guarda: `costo_unitario` (pesos por unidad)
-- y `cotizacion` se fijan al confirmar la factura (20270202201005/6) y la nota de crédito de devolución de productos copia el costo de su factura (las demás notas de crédito no lo copian: sus líneas van a «sin costo»). Con ese snapshot el
-- margen por lista no cambia con el tiempo (no depende del costo vigente).
--
-- Decisión tomada (delegada): función APARTE de `ventas_por_lista_precios` (que no cambia de firma ni de permisos), porque el costo es
-- secreto de la sección `rentabilidad`: exige Ventas Y Rentabilidad en lectura o edición (`42501` si falta una). Alternativa descartada:
-- sumar columnas de margen a la función existente (obligaba a ocultarlas por rol dentro de la misma función y a cambiar su tipo de retorno).
-- Margen % es nulo cuando las ventas con costo no son positivas (lista con todas sus líneas sin costo, o neto cero).
-- Cálculo: sobre las líneas CON costo guardado (igual que `analitica.rentabilidad_ventas_real`: no se inventa costo), margen bruto =
-- ventas netas sin IVA - cantidad x costo_unitario; no resta costos adicionales de la tienda (esos son los vigentes al consultar, no un
-- snapshot). Las líneas sin costo (ventas anteriores a F-REN-09, producto sin costo) se informan aparte (`lineas_sin_costo`, `ventas_sin_costo`)
-- para que el margen no se lea como el de toda la lista. Facturas suman y notas de crédito restan; criterio de fecha, tienda y fila sin
-- lista (`lista_id` nulo) iguales a `ventas_por_lista_precios`.
--
-- Esquemas (Principio VII): sin tablas nuevas; función de lectura en `public`. Errores: `42501` sin permiso, `22023` período inválido.
-- Migración aditiva e idempotente. Reversión (migración posterior): drop function public.margen_por_lista_precios(date, date, uuid);

create or replace function public.margen_por_lista_precios(
  p_desde date,
  p_hasta date,
  p_empresa_id uuid default null
)
returns table (
  lista_id uuid,
  lista_nombre text,
  ventas_con_costo numeric,
  costo numeric,
  margen numeric,
  margen_pct numeric,
  lineas_sin_costo bigint,
  ventas_sin_costo numeric
)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_org uuid := (select private.organizacion_id());
begin
  if (select auth.uid()) is null or v_org is null
     or (select private.nivel_seccion('ventas')) not in ('lectura', 'edicion')
     or (select private.nivel_seccion('rentabilidad')) not in ('lectura', 'edicion') then
    raise exception 'Sin permiso para ver el margen por lista de precios.' using errcode = '42501';
  end if;
  if p_desde is null or p_hasta is null then
    raise exception 'Indicá las fechas Desde y Hasta.' using errcode = '22023';
  end if;
  if p_desde > p_hasta then
    raise exception 'Hasta no puede ser anterior a Desde.' using errcode = '22023';
  end if;
  -- `date + interval` pasa por timestamp: con fechas en el límite del tipo `date` desborda (22008). Se valida sin desbordar: un desborde
  -- significa que la fecha no es representable y se rechaza igual con 22023.
  begin
    if p_hasta > (p_desde + interval '5 years')::date then
      raise exception 'El rango máximo es de 5 años.' using errcode = '22023';
    end if;
  exception when datetime_field_overflow then
    raise exception 'Las fechas están fuera del rango admitido.' using errcode = '22023';
  end;

  return query
  with lineas as (
    select l.lista_precio_id as lid,
           case when v.tipo = 'nota_credito' then -1 else 1 end as signo,
           l.cantidad,
           l.subtotal_sin_iva as subtotal,
           l.costo_unitario as costo_u
      from dominio.comprobantes_venta_lineas l
      join dominio.comprobantes_venta v
        on v.id = l.comprobante_id and v.organizacion_id = l.organizacion_id
     where l.organizacion_id = v_org
       and v.fecha between p_desde and p_hasta
       and private.comprobante_cuenta_como_facturado(v.tipo, v.estado)
       and (p_empresa_id is null or v.empresa_id = p_empresa_id)
       and (select private.nivel_ventas_en_empresa(v.empresa_id)) in ('lectura', 'edicion')
  ),
  agrupado as (
    select x.lid,
           coalesce(sum(x.signo * x.subtotal) filter (where x.costo_u is not null), 0) as vcc,
           coalesce(sum(x.signo * x.cantidad * x.costo_u) filter (where x.costo_u is not null), 0) as cst,
           count(*) filter (where x.costo_u is null) as sin_costo,
           coalesce(sum(x.signo * x.subtotal) filter (where x.costo_u is null), 0) as vsc
      from lineas x
     group by x.lid
  )
  select a.lid,
         ls.nombre,
         round(a.vcc, 2),
         round(a.cst, 2),
         round(a.vcc - a.cst, 2),
         case when a.vcc > 0 then round((a.vcc - a.cst) / a.vcc * 100, 2) end,
         a.sin_costo,
         round(a.vsc, 2)
    from agrupado a
    left join dominio.listas_precios ls on ls.id = a.lid and ls.organizacion_id = v_org
   order by (a.lid is null), (a.vcc + a.vsc) desc, ls.nombre;
end;
$$;

comment on function public.margen_por_lista_precios(date, date, uuid) is
  'MSF-975: margen bruto por lista de precios en un período, con el costo_unitario guardado en cada línea al confirmar (facturas suman, notas de crédito restan; solo líneas con costo; las sin costo se informan aparte). Exige Ventas y Rentabilidad en lectura o edición; por tienda según nivel_ventas_en_empresa.';

revoke execute on function public.margen_por_lista_precios(date, date, uuid) from public, anon;
grant execute on function public.margen_por_lista_precios(date, date, uuid) to authenticated;
