-- MSF-1090 (F-PRE-32, épica MSF-1087): el núcleo `private.margen_calculo` (F-PRE-31, 20270706000100) evalúa un producto suelto sin recorrer el catálogo.
-- Parte 0 de 4. Esquemas (Principio VII): cálculo → `private`; sin tablas ni columnas.
-- Mismo cuerpo y mismo resultado; cambian dos cosas. (1) `emp` pasa a `materialized`: sin eso el planificador fusiona la CTE con la consulta y evalúa
-- `private.cotizacion_para` una vez por producto (medido en el CI: 22 s por 50.000 productos y 2 empresas), igual que la vista de `analitica` con `offset 0`.
-- (2) el `where` de `fuente`: la condición `(p_productos is null and p.activo) or p.id = any(p_productos)` pasa a dos
-- ramas con `union all`. Medido en el CI: con 50.000 productos una llamada por producto tardaba ~8 ms (plan con recorrido completo) y el listado y la alerta
-- del reporte dependen de ese costo. Las demás funciones de F-PRE-31 (`evaluar_margen`, `margen_de_sesion`…) lo heredan sin cambios.
-- Migración aditiva. Reversión (migración posterior): `create or replace` con el cuerpo de 20270706000100.

create or replace function private.margen_calculo(
  p_organizacion uuid,
  p_empresa uuid,
  p_productos uuid[] default null,
  p_supuestos jsonb default null,
  p_regla jsonb default null
)
returns table (
  producto_id uuid,
  minimo numeric,
  neto_ars numeric,
  costo_ars numeric,
  ganancia_pct numeric,
  bajo_minimo boolean
)
language sql
stable
security definer
set search_path = ''
as $$
  with emp as materialized (
    select e.id,
           e.organizacion_id,
           private.cotizacion_para(e.organizacion_id, e.id) as general,
           coalesce(p_regla ->> 'base', r.base, 'central') as base,
           coalesce((p_regla ->> 'ajuste_pct')::numeric, r.ajuste_pct, 0) as ajuste,
           coalesce(r.redondeo_pesos, 10) as redondeo,
           case when p_regla ? 'margen_minimo' then (p_regla ->> 'margen_minimo')::numeric else r.margen_minimo end as minimo_empresa
      from dominio.empresas e
      left join dominio.precios_empresa r on r.empresa_id = e.id and r.organizacion_id = e.organizacion_id
     where e.id = p_empresa and e.organizacion_id = p_organizacion
  ),
  sup as (
    select s.producto_id, s.precio_lista, s.costo, s.moneda, s.cambiar_minimo, s.margen_minimo, s.pp_moneda, s.pp_importe
      from jsonb_to_recordset(coalesce(p_supuestos, '[]'::jsonb))
        as s(producto_id uuid, precio_lista numeric, costo numeric, moneda text, cambiar_minimo boolean, margen_minimo numeric,
             pp_moneda text, pp_importe numeric)
  ),
  fuente as (
    select p.id as producto_id,
           p.proveedor_id,
           coalesce(s.moneda, p.moneda) as moneda,
           coalesce(s.precio_lista, p.precio_lista) as precio_lista,
           coalesce(s.costo, k.costo) as costo,
           case when coalesce(s.cambiar_minimo, false) then s.margen_minimo else p.margen_minimo end as minimo_producto,
           s.pp_moneda as sup_pp_moneda,
           s.pp_importe as sup_pp_importe
      from dominio.productos p
      left join dominio.producto_costos k on k.producto_id = p.id and k.organizacion_id = p.organizacion_id
      left join sup s on s.producto_id = p.id
     where p.organizacion_id = p_organizacion
       and p_productos is null and p.activo
    union all
    -- (Las dos ramas de productos repiten el select a propósito: unirlas con un `or` o una CTE común pierde el plan por rama medido en
    -- el CI, de 3 min a más por llamada; lo único que difiere es el `where`.)
    -- Lista explícita en una rama aparte: una sola condición `or` obliga a un plan que recorre todo el catálogo por cada llamada (la función
    -- SQL se planifica sin conocer el parámetro) y un producto suelto costaría lo mismo que todos (MSF-1090, listado y alerta).
    select p.id as producto_id,
           p.proveedor_id,
           coalesce(s.moneda, p.moneda) as moneda,
           coalesce(s.precio_lista, p.precio_lista) as precio_lista,
           coalesce(s.costo, k.costo) as costo,
           case when coalesce(s.cambiar_minimo, false) then s.margen_minimo else p.margen_minimo end as minimo_producto,
           s.pp_moneda as sup_pp_moneda,
           s.pp_importe as sup_pp_importe
      from dominio.productos p
      left join dominio.producto_costos k on k.producto_id = p.id and k.organizacion_id = p.organizacion_id
      left join sup s on s.producto_id = p.id
     where p.organizacion_id = p_organizacion
       and p_productos is not null and p.id = any (p_productos)
    union all
    -- Producto hipotético (alta): sin fila en `dominio.productos`; su dólar es el General.
    select null::uuid, null::uuid, s.moneda, s.precio_lista, s.costo,
           case when coalesce(s.cambiar_minimo, false) then s.margen_minimo else null end,
           s.pp_moneda, s.pp_importe
      from sup s
     where s.producto_id is null
  ),
  base as (
    select f.producto_id,
           coalesce(f.minimo_producto, emp.minimo_empresa) as minimo,
           f.moneda,
           f.precio_lista,
           f.costo,
           case when f.moneda = 'USD' then coalesce(dp.tasa, emp.general) else emp.general end as tasa,
           -- Precio propio propuesto (vista previa de `fijar_precio_propio`): si el supuesto lo trae, pisa al guardado.
           coalesce(f.sup_pp_moneda, pp.moneda) as pp_moneda,
           case when f.sup_pp_moneda is not null then f.sup_pp_importe else pp.importe end as pp_importe,
           emp.base,
           emp.ajuste,
           emp.redondeo
      from fuente f
      cross join emp
      left join lateral (
        select case a.dolar_modo when 'propio' then a.valor_propio when 'tipo' then t.valor end as tasa
          from dominio.proveedor_moneda_dolar a
          left join dominio.tipos_dolar t on t.id = a.tipo_dolar_id and t.organizacion_id = a.organizacion_id
         where a.proveedor_id = f.proveedor_id
           and a.organizacion_id = p_organizacion
           and a.moneda_costo = 'USD'
           and a.dolar_modo in ('tipo', 'propio')
      ) dp on f.moneda = 'USD'
      left join dominio.precios_propios_empresa pp
        on pp.producto_id = f.producto_id and pp.empresa_id = emp.id and pp.organizacion_id = p_organizacion
     where coalesce(f.minimo_producto, emp.minimo_empresa) is not null
       and f.costo is not null and f.costo > 0
  ),
  neta as (
    select b.producto_id,
           b.minimo,
           b.costo,
           case when b.pp_moneda is not null
                then case b.pp_moneda when 'ARS' then b.pp_importe else round(b.pp_importe * b.tasa, 2) end
                else private.aplicar_regla_precio(private.a_pesos_con_tasa(b.precio_lista, b.moneda, b.tasa), b.base, b.ajuste, b.redondeo)
           end as neto,
           private.a_pesos_con_tasa(b.costo, b.moneda, b.tasa) as costo_ars
      from base b
  )
  select n.producto_id,
         n.minimo,
         n.neto,
         n.costo_ars,
         round((n.neto - n.costo_ars) / n.costo_ars * 100, 2),
         n.neto < round(n.costo_ars * (1 + n.minimo / 100), 2)
    from neta n
   where n.neto is not null and n.costo_ars is not null and n.costo_ars > 0;
$$;

comment on function private.margen_calculo(uuid, uuid, uuid[], jsonb, jsonb) is
  'MSF-1089 (D13/D16): margen mínimo por conjuntos. Una fila por producto evaluable (con costo > 0 y mínimo efectivo = coalesce(producto, empresa)): mínimo, neto sin IVA de la empresa, costo en pesos con el mismo dólar, ganancia sobre el costo y si queda bajo el mínimo (neto < round(costo × (1 + mínimo/100), 2)). Filtra por p_organizacion en cada tabla. p_supuestos (jsonb array: producto_id, precio_lista, costo, moneda, cambiar_minimo, margen_minimo y, opcionales, pp_moneda y pp_importe = precio propio propuesto de la empresa) y p_regla (base, ajuste_pct, margen_minimo) evalúan valores sin guardar; un supuesto sin producto_id es un alta. Sin p_productos evalúa los productos activos; con p_productos evalúa los de la lista. Solo service_role.';

revoke execute on function private.margen_calculo(uuid, uuid, uuid[], jsonb, jsonb) from public, anon, authenticated;
grant execute on function private.margen_calculo(uuid, uuid, uuid[], jsonb, jsonb) to service_role;
