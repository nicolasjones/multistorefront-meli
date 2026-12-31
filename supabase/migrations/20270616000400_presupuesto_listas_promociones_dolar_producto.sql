-- F-PRE-18a (MSF-1073, épica MSF-1070, spec cotizacion-por-proveedor): motor de presupuesto, listas de cliente y promociones con el dólar efectivo.
--
-- Familia «motor de presupuesto, listas de cliente y promociones». Cada objeto de abajo pasa de convertir con el General (`private.a_pesos`, `private.cotizacion_para`) a usar el
-- dólar efectivo del producto (R1, `private.cotizacion_producto` y `private.a_pesos_producto`, migración 20270616000000). Cada uno parte
-- de su definición VIGENTE (la última migración que lo define) y solo cambia la conversión: firma, columnas, volatilidad, `security` y
-- `search_path` no cambian, así que `create or replace` conserva sus privilegios. Sin asignaciones de dólar (sin fila en
-- proveedor_moneda_dolar) el resultado es idéntico al anterior.
-- Esquema (Principio VII): ninguna tabla nueva ni alterada.
-- Además se retira private.neto_precio_propio (ver abajo): su reversión es recrearla con el cuerpo de la migración citada.
--
-- Migración aditiva. Reversión: volver a aplicar la definición anterior de cada objeto:
--   private.precio_para_calculo(uuid, uuid, text, uuid): 20270348000100_motor_precio_lista_cliente.sql
--   private.promocion_con_aviso(jsonb, uuid, uuid, numeric): 20270507120000_promocion_aviso_bajo_el_costo.sql
--   private.neto_precio_propio(text, numeric, uuid, uuid) (se retira): 20270213200002_precio_propio_tienda_y_lineas.sql

create or replace function private.precio_para_calculo(
  p_producto uuid,
  p_empresa uuid,
  p_escala text default 'x1',
  p_cliente uuid default null
)
returns table (
  escala_usada text,
  neto numeric,
  alicuota_id uuid,
  alicuota_nombre text,
  alicuota_porcentaje numeric,
  alicuota_exenta boolean,
  final numeric,
  lista_precio_id uuid,
  lista_ajuste_pct numeric
)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if p_escala is null or p_escala not in ('x1', 'x5', 'x10', 'x50') then
    raise exception 'La escala % no existe: usá x1, x5, x10 o x50', coalesce(p_escala, '(vacía)')
      using errcode = '22023';
  end if;

  return query
  select
    x.usada,
    x.neto,
    al.id,
    al.nombre,
    al.porcentaje,
    coalesce(al.exento, false),
    private.aplicar_iva(x.neto, al.porcentaje, coalesce(al.exento, false)),
    case when x.por_lista and x.neto is not null then lp.lista_id end,
    case when x.por_lista and x.neto is not null then lp.ajuste_pct end
  from dominio.productos p
  join dominio.empresas e on e.id = p_empresa and e.organizacion_id = p.organizacion_id
  left join dominio.precios_empresa r on r.empresa_id = e.id and r.organizacion_id = e.organizacion_id
  left join dominio.producto_precios_escala s
    on s.producto_id = p.id and s.organizacion_id = p.organizacion_id and s.escala = p_escala
  left join dominio.precios_propios_empresa pp
    on pp.producto_id = p.id and pp.empresa_id = e.id and pp.organizacion_id = p.organizacion_id
  left join dominio.categorias c on c.id = p.categoria_id and c.organizacion_id = p.organizacion_id
  left join dominio.alicuotas_iva al
    on al.id = coalesce(p.alicuota_iva_id, c.alicuota_iva_id) and al.organizacion_id = p.organizacion_id
  left join lateral private.lista_precios_cliente(p_cliente, p.organizacion_id) lp on true
  cross join lateral (
    select
      case when s.precio is not null and p_escala <> 'x1' then p_escala else 'x1' end as usada,
      -- La lista rige solo si no hay escala cargada (paso 2) ni precio propio (paso 3): D5.
      (lp.lista_id is not null
        and not (pp.moneda is not null and (p_escala = 'x1' or s.precio is null))
        and not (s.precio is not null and p_escala <> 'x1')) as por_lista,
      case
        when pp.moneda is not null and (p_escala = 'x1' or s.precio is null)
          then private.neto_precio_propio_producto(pp.moneda, pp.importe, p.id, e.id)
        when lp.lista_id is not null and not (s.precio is not null and p_escala <> 'x1')
          then private.aplicar_regla_precio(
                 private.a_pesos_producto(coalesce(s.precio, p.precio_lista), p.moneda, p.id, e.id),
                 'central_ajuste', lp.ajuste_pct, coalesce(r.redondeo_pesos, 10))
        else private.aplicar_regla_precio(
               private.a_pesos_producto(coalesce(s.precio, p.precio_lista), p.moneda, p.id, e.id),
               coalesce(r.base, 'central'), coalesce(r.ajuste_pct, 0), coalesce(r.redondeo_pesos, 10))
      end as neto
  ) x
  where p.id = p_producto;
end;
$$;

create or replace function private.promocion_con_aviso(p_promocion jsonb, p_empresa uuid, p_producto uuid, p_precio numeric)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_resultado jsonb := p_promocion;
  v_organizacion uuid := (select private.organizacion_id());
  v_costo numeric;
begin
  -- MSF-936: el precio promocional (visto como el cliente) no es menor al precio normal de la tienda.
  if private.precio_con_iva_visible(p_producto, p_empresa, p_precio)
     >= private.precio_final_publico(p_producto, p_empresa) then
    v_resultado := v_resultado || jsonb_build_object(
      'aviso_codigo', 'promocion_no_menor_al_normal',
      'aviso', 'El precio promocional no es menor al precio normal de la tienda: se guardó, pero no se aplicará mientras no lo baje.');
  end if;

  -- MSF-958: precio por debajo del costo, solo para quien puede ver el costo (misma condición que la RLS de producto_costos).
  if v_organizacion is not null
     and (select private.nivel_seccion('rentabilidad')) in ('lectura', 'edicion') then
    select private.a_pesos_producto(k.costo, p.moneda, p.id, p_empresa) into v_costo
      from dominio.productos p
      join dominio.producto_costos k on k.producto_id = p.id and k.organizacion_id = p.organizacion_id
     where p.id = p_producto and p.organizacion_id = v_organizacion;
    if v_costo is not null and p_precio < v_costo then
      v_resultado := v_resultado || jsonb_build_object(
        'aviso_costo_codigo', 'promocion_bajo_el_costo',
        'aviso_costo', 'El precio promocional está por debajo del costo del producto: se guardó igual (no se bloquea).');
    end if;
  end if;

  return v_resultado;
end;
$$;

-- Ya no quedan llamadores de `private.neto_precio_propio(text, numeric, uuid, uuid)` (su reemplazo recibe el producto): precio_final_publico y
-- precio_final_publico_escala en la migración anterior y precio_para_calculo arriba. La función vieja convertía con la cotización General de
-- la organización (revoke a todos los roles desde 20270213200002); se retira para que no quede un camino que ignore el dólar del proveedor.
drop function if exists private.neto_precio_propio(text, numeric, uuid, uuid);

