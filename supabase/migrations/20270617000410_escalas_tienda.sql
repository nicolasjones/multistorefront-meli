-- F-PRE-27 (MSF-1134, épica MSF-1132), tienda: el precio por cantidad rige también en la tienda pública (RF-DQ-1, CA-DQ-9, D17).
-- Mismo despliegue que 20270617000400 (motor) y 20270617000500 (conversión).
--
-- Esquemas (Principio VII): sin tablas nuevas; funciones en `private` y `publico` (la RPC pública ya existía).
-- Cuerpos de partida (última versión vigente de cada una):
--   private.precio_referencia_pedido   20270507110000 (lista de pedido y su alta: ya no depende del tipo de cliente)
--   publico.precios_cliente_por_dominio 20270510000200 (la tabla de tramos pasa a «desde cuántas unidades» y precio por unidad)
--   private.precio_final_publico_escala  se conserva sin cambios para los listados de la tienda, que piden siempre cantidad 1 (x1)
--   private.precio_final_publico_cantidad  NUEVA: misma cadena que `precio_final_publico_escala` x1 más la escala por cantidad
-- La validación de ítems del pedido y el presupuesto de la tienda ya usan el motor de línea (20270617000400), sin cambios.
--
-- Migración aditiva en datos. Reversión (migración posterior): `drop function private.precio_final_publico_cantidad` y restaurar los
-- cuerpos de 20270507110000 y 20270510000200.

-- ============================================================================
-- 1. Precio final público por cantidad
-- ============================================================================
create or replace function private.precio_final_publico_cantidad(p_producto uuid, p_empresa uuid, p_cantidad integer, p_cliente uuid default null)
returns numeric
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_normal numeric;
  v_e record;
  v_neto numeric;
  v_escala numeric;
begin
  -- Precio normal (precio propio, lista del cliente o regla de la tienda): el de siempre para una unidad.
  v_normal := private.precio_final_publico_escala(p_producto, p_empresa, 'x1', p_cliente);
  if v_normal is null then
    return null;
  end if;

  select e.concepto, e.unidades, e.descuento_pct into v_e from private.descuento_escala_aplicable(p_producto, p_cantidad) e;
  if not found then
    return v_normal;
  end if;

  -- Misma cadena que el motor de línea (D6): lista × (1 − %) → pesos → regla de la tienda → IVA según el interruptor. Piso de $ 0,01.
  v_neto := round(private.neto_escala(p_producto, p_empresa, v_e.descuento_pct), 2);
  if v_neto is null or v_neto < 0.01 then
    return v_normal;
  end if;

  select case
           when coalesce(r.mostrar_con_iva, false)
             then private.aplicar_iva(v_neto, al.porcentaje, coalesce(al.exento, false))
           else v_neto
         end
    into v_escala
    from dominio.productos p
    join dominio.empresas e on e.id = p_empresa and e.organizacion_id = p.organizacion_id
    left join dominio.precios_empresa r on r.empresa_id = e.id and r.organizacion_id = e.organizacion_id
    left join dominio.categorias c on c.id = p.categoria_id and c.organizacion_id = p.organizacion_id
    left join dominio.alicuotas_iva al
      on al.id = coalesce(p.alicuota_iva_id, c.alicuota_iva_id) and al.organizacion_id = p.organizacion_id
   where p.id = p_producto;

  -- La escala nunca encarece (D7): rige solo si es estrictamente menor.
  return least(v_normal, coalesce(v_escala, v_normal));
end;
$$;

revoke execute on function private.precio_final_publico_cantidad(uuid, uuid, integer, uuid) from public, anon, authenticated, service_role;

comment on function private.precio_final_publico_cantidad(uuid, uuid, integer, uuid) is
  'F-PRE-27: precio final en pesos de un producto para una empresa, una cantidad y (opcional) un cliente: el menor entre el precio normal de una unidad (private.precio_final_publico_escala x1) y el de la escala por cantidad que rige (private.descuento_escala_aplicable), con la misma cadena que el motor de línea. Sin execute para la API.';

-- ============================================================================
-- 2. Precio de referencia de la lista de pedido: escala por cantidad para todos
-- ============================================================================
create or replace function private.precio_referencia_pedido(p_producto uuid, p_empresa uuid, p_tipo text, p_cantidad integer, p_cliente uuid default null)
returns table (precio numeric, precio_anterior numeric, escala text)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_vigente_precio numeric;
  v_vigente_anterior numeric;
  v_escalado numeric;
  v_con_lista boolean := false;
begin
  select pv.precio, pv.precio_anterior into v_vigente_precio, v_vigente_anterior
    from private.precio_vigente_empresa(p_producto, p_empresa, now()) pv;

  if p_cliente is not null then
    select exists (
             select 1
               from dominio.empresas e
               cross join lateral private.lista_precios_cliente(p_cliente, e.organizacion_id) lp
              where e.id = p_empresa)
      into v_con_lista;
  end if;

  if not v_con_lista and not exists (select 1 from private.descuento_escala_aplicable(p_producto, p_cantidad)) then
    -- Sin lista ni escala que alcance: el precio de la ficha.
    return query select v_vigente_precio, v_vigente_anterior, 'x1'::text;
    return;
  end if;

  -- Escala por cantidad o precio normal con la lista del cliente (mismo número que «Tu precio»); el tipo de cliente ya no interviene.
  v_escalado := private.precio_final_publico_cantidad(p_producto, p_empresa, p_cantidad, case when v_con_lista then p_cliente end);
  if v_escalado is null then
    return query select null::numeric, null::numeric, 'x1'::text;
  elsif v_vigente_anterior is not null and v_vigente_precio is not null and v_vigente_precio < v_escalado then
    return query select v_vigente_precio, v_escalado, 'x1'::text;
  else
    return query select v_escalado, null::numeric, 'x1'::text;
  end if;
end;
$$;

comment on function private.precio_referencia_pedido(uuid, uuid, text, integer, uuid) is
  'MSF-176 (B1, D-28) + MSF-969 + F-PRE-27: precio de referencia de una línea de la lista de pedido = el que la persona ve en la tienda (ficha con promoción vigente y precio_anterior; con la escala por cantidad que rige para la cantidad de la línea, para todos los clientes, y con la lista del cliente cuando la bandera está encendida). `p_tipo` ya no interviene. Sin execute para la API.';

revoke execute on function private.precio_referencia_pedido(uuid, uuid, text, integer, uuid) from public, anon, authenticated, service_role;

-- ============================================================================
-- 3. Tramos de la ficha para quien los ve hoy (cuenta activa y tipo mayorista)
-- ============================================================================
create or replace function publico.precios_cliente_por_dominio(host text, productos uuid[])
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
#variable_conflict use_variable
declare
  v_max constant int := 50;
  v_acceso jsonb;
  v_uid uuid := (select auth.uid());
  v_cupo jsonb;
  v_tipo text;
  v_empresa uuid;
  v_cliente uuid;
  v_resultado jsonb;
  v_ahora timestamptz := now();
begin
  if productos is not null and cardinality(productos) > v_max then
    raise exception 'Se pueden pedir hasta % productos por llamada', v_max using errcode = '22023';
  end if;

  -- MSF-1001: cupo por cuenta, ANTES de resolver el acceso y calcular precios. Se pide en cada carga de la tienda, por eso es más
  -- holgado que el de «Mi cuenta». Superado: `{estado: limite, espera_segundos}` (la tienda cae al precio público).
  if v_uid is not null then
    v_cupo := private.registrar_pedido_publico('precios|' || v_uid::text, private.limite_precios_cliente_por_minuto());
    if (v_cupo ->> 'limitado')::boolean then
      return jsonb_build_object('estado', 'limite', 'espera_segundos', (v_cupo ->> 'espera_segundos')::integer);
    end if;
  end if;

  v_acceso := private.acceso_cliente_resuelto(host);
  if v_acceso is null or v_acceso ->> 'estado' is distinct from 'activa' then
    return null;
  end if;
  v_tipo := v_acceso ->> 'tipo';
  if v_tipo is null or v_tipo not in ('minorista', 'mayorista') then
    return null;
  end if;

  select e.id into v_empresa
    from dominio.tiendas ti
    join dominio.empresas e on e.id = ti.empresa_id and e.organizacion_id = ti.organizacion_id
   where ti.dominio = private.normalizar_host(host) and e.activa;
  if v_empresa is null then
    return null;
  end if;

  -- F-CLI-21 (D14): el cliente de la cuenta activa (la misma identidad que usa el presupuesto de la tienda); la lista rige solo con la bandera encendida.
  select ca.cliente_id into v_cliente from private.cuenta_de_tienda(host) ca;

  select jsonb_build_object(
           'tipo', v_tipo,
           'precios', coalesce(jsonb_agg(
             jsonb_build_object(
               'producto_id', x.producto_id,
               'escalas', (
                 select jsonb_agg(
                          jsonb_build_object('desde', t.desde, 'hasta', t.hasta, 'final', case when p.gana then p.promocion else p.normal end)
                          || case when p.gana then jsonb_build_object('precio_anterior', p.normal) else '{}'::jsonb end
                          order by t.desde)
                   -- F-PRE-27: los tramos son «desde cuántas unidades» de las escalas del producto (sin concepto ni %), con el precio por unidad.
                   -- Acotado a 12 tramos por producto (el costo por llamada crece con los tramos: hasta 50 productos × 51 tramos sin tope);
                   -- `hasta` se calcula antes del corte, así que los tramos mostrados siguen siendo correctos.
                   from (select d.desde, lead(d.desde) over (order by d.desde) - 1 as hasta
                           from (select 1 as desde
                                 union
                                 select coalesce(pe.unidades, c.unidades)
                                   from dominio.producto_escalas pe
                                   join dominio.conceptos_escala c on c.id = pe.concepto_id and c.organizacion_id = pe.organizacion_id
                                  where pe.producto_id = x.producto_id) d
                          order by d.desde limit 12) t
                  -- Gana el más bajo, sin acumular (igual que el local y que `private.precio_referencia_pedido`): la
                  -- promoción reemplaza al precio de la escala (o de la lista del cliente) SOLO si, visto como lo ve el
                  -- cliente (alícuota e interruptor de IVA), es estrictamente menor.
                  cross join lateral (
                    select n.v as normal,
                           case when pr.precio is null then null
                                else private.precio_con_iva_visible(x.producto_id, v_empresa, pr.precio) end as promocion,
                           coalesce(private.precio_con_iva_visible(x.producto_id, v_empresa, pr.precio) < n.v, false) as gana
                      from (select private.precio_final_publico_cantidad(x.producto_id, v_empresa, t.desde, v_cliente) as v) n
                  ) p
                  where t.desde = 1 or v_tipo = 'mayorista'
               )
             ) order by x.producto_id), '[]'::jsonb)
         )
    into v_resultado
    from private.catalogo_tienda_efectivo(v_empresa) x
    -- MSF-932 (S1): la promoción vigente de la tienda (ya null con la bandera `promociones_precio` apagada).
    cross join lateral (select private.promocion_vigente(x.producto_id, v_empresa, v_ahora) as precio) pr
   where x.efectivo and x.producto_id = any (coalesce(productos, '{}'::uuid[]));

  return v_resultado;
end;
$$;

revoke execute on function publico.precios_cliente_por_dominio(text, uuid[]) from public, anon;
grant execute on function publico.precios_cliente_por_dominio(text, uuid[]) to authenticated;

comment on function publico.precios_cliente_por_dominio(text, uuid[]) is
  'F-CLI-07 + F-PRE-27: precio final por tramo de los productos visibles pedidos, según el tipo del cliente con cuenta activa y habilitada en la tienda del host (minorista: solo el tramo desde 1 unidad; mayorista: un tramo por escala del producto, con desde cuántas unidades, hasta y el precio por unidad; sin concepto ni %). Lista blanca; null idéntico para visitante, cuenta suspendida, no habilitada o sin cuenta.';
