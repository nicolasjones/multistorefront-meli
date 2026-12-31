-- F-PRE-18a (MSF-1073, épica MSF-1070, spec cotizacion-por-proveedor): margen histórico por producto y canal (analítica) con el dólar del proveedor.
--
-- Familia «analítica del margen histórico». Cada objeto de abajo pasa de convertir con el General (`private.a_pesos`, `private.cotizacion_para`) a usar el
-- dólar efectivo del producto (R1, `private.cotizacion_producto` y `private.a_pesos_producto`, migración 20270614000500). Cada uno parte
-- de su definición VIGENTE (la última migración que lo define) y solo cambia la conversión: firma, columnas, volatilidad, `security` y
-- `search_path` no cambian, así que `create or replace` conserva sus privilegios. Sin asignaciones de dólar (sin fila en
-- proveedor_moneda_dolar) el resultado es idéntico al anterior.
-- Esquema (Principio VII): ninguna tabla nueva ni alterada.
-- Función nueva: analitica.cotizacion_cercana_producto(uuid, timestamptz, uuid, uuid) (definer, solo `superset_analitica`).
-- Reversión de la función nueva: drop function analitica.cotizacion_cercana_producto(uuid, timestamptz, uuid, uuid) (después de restaurar la vista).
--
-- Migración aditiva. Reversión: volver a aplicar la definición anterior de cada objeto:
--   analitica.margen_historico_producto_canal: 20270614000200_cotizaciones_tipo_dolar.sql

create or replace function analitica.cotizacion_cercana_producto(p_organizacion uuid, p_fecha timestamptz, p_empresa uuid, p_producto uuid)
returns numeric
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_proveedor uuid;
  v_moneda text;
  v_asignacion dominio.proveedor_moneda_dolar;
  v_valor numeric;
begin
  select p.proveedor_id, p.moneda into v_proveedor, v_moneda
    from dominio.productos p
   where p.id = p_producto and p.organizacion_id = p_organizacion;

  if v_moneda = 'USD' and v_proveedor is not null then
    select * into v_asignacion
      from dominio.proveedor_moneda_dolar a
     where a.proveedor_id = v_proveedor and a.organizacion_id = p_organizacion
       and a.moneda_costo = 'USD' and a.dolar_modo in ('tipo', 'propio');
    if found then
      -- La carga del tipo (o del valor propio) más cercana a la fecha; si todavía no tiene ninguna, su valor vigente (crear un tipo no
      -- escribe historial). No hay historia de asignaciones: se usa la asignación actual del proveedor.
      select c.valor into v_valor
        from dominio.cotizaciones c
       where c.organizacion_id = p_organizacion
         and ((v_asignacion.dolar_modo = 'tipo' and c.tipo_dolar_id = v_asignacion.tipo_dolar_id and c.proveedor_id is null)
           or (v_asignacion.dolar_modo = 'propio' and c.proveedor_id = v_proveedor and c.tipo_dolar_id is null))
       order by abs(extract(epoch from (c.cargada_en - p_fecha))), c.cargada_en, c.id
       limit 1;
      if v_valor is null then
        v_valor := case v_asignacion.dolar_modo
                     when 'propio' then v_asignacion.valor_propio
                     else (select t.valor from dominio.tipos_dolar t
                            where t.id = v_asignacion.tipo_dolar_id and t.organizacion_id = p_organizacion)
                   end;
      end if;
      return v_valor;
    end if;
  end if;

  return analitica.cotizacion_cercana(p_organizacion, p_fecha, p_empresa);
end;
$$;

comment on function analitica.cotizacion_cercana_producto(uuid, timestamptz, uuid, uuid) is
  'F-PRE-18: cotización más cercana a una fecha para un producto: la del tipo o del valor propio de su proveedor (si el producto está en USD y el proveedor trabaja en dólares); si no, la del General (analitica.cotizacion_cercana). Para la historia de márgenes de Superset.';

revoke execute on function analitica.cotizacion_cercana_producto(uuid, timestamptz, uuid, uuid) from public, anon, authenticated;
grant execute on function analitica.cotizacion_cercana_producto(uuid, timestamptz, uuid, uuid) to superset_analitica;

create or replace view analitica.margen_historico_producto_canal as
select f.organizacion_id, e.id as empresa_id, e.nombre as empresa_nombre, p.id as producto_id, p.nombre as producto_nombre, p.sku,
  f.fecha, x.cotizacion, x.precio_neto, x.costo,
  x.precio_neto - x.costo as margen,
  (x.precio_neto - x.costo) / x.precio_neto as margen_pct
from (
  select h.organizacion_id, h.producto_id, h.vigente_desde as fecha, null::uuid as empresa_carga
    from dominio.producto_costos_historial h
  union
  select p2.organizacion_id, p2.id, c.cargada_en, c.empresa_id
    from dominio.productos p2 join dominio.cotizaciones c on c.organizacion_id = p2.organizacion_id and c.recalculo_aplicado
      and c.tipo_dolar_id is null and c.proveedor_id is null
) f
join dominio.productos p on p.id = f.producto_id and p.organizacion_id = f.organizacion_id
join dominio.empresas e on e.organizacion_id = p.organizacion_id and (f.empresa_carga is null or f.empresa_carga = e.id)
left join dominio.precios_empresa r on r.empresa_id = e.id and r.organizacion_id = e.organizacion_id
-- F-PRE-18: con el dólar de un tipo o de un valor propio del proveedor del producto, el valor de ese tipo más cercano a la fecha.
cross join lateral (select analitica.cotizacion_cercana_producto(f.organizacion_id, f.fecha, e.id, p.id) as cotizacion) q
cross join lateral (
  select case when p.moneda = 'ARS' then p.precio_lista when p.moneda = 'USD' then round(p.precio_lista * q.cotizacion, 2) else null end as lista
) l
cross join lateral (
  -- Regla de precio de la tienda escrita acá (igual a `private.aplicar_regla_precio`): el rol de solo lectura de Superset no
  -- puede ejecutar funciones de `private` y el permiso de ejecutar se comprueba contra quien consulta, no contra el dueño de la vista.
  select q.cotizacion,
         case when l.lista is null then null
              when coalesce(r.base, 'central') = 'central_ajuste'
                then round(l.lista * (1 + coalesce(r.ajuste_pct, 0) / 100) / coalesce(r.redondeo_pesos, 10)) * coalesce(r.redondeo_pesos, 10)
              else l.lista end as precio_neto,
         case when p.moneda = 'ARS' then analitica.costo_en_fecha(p.id, p.organizacion_id, f.fecha)
              when p.moneda = 'USD' then round(analitica.costo_en_fecha(p.id, p.organizacion_id, f.fecha) * q.cotizacion, 2)
              else null end as costo
) x
where p.activo and e.activa and (p.moneda = 'ARS' or q.cotizacion is not null) and x.precio_neto > 0 and x.costo is not null;

comment on view analitica.margen_historico_producto_canal is
  'F-REN-02/F-PRE-18: margen histórico por producto y canal con la cotización cercana a cada fecha: la del tipo o del valor propio del proveedor del producto (asignación actual) o la del General.';

