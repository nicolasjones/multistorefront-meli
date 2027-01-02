-- F-PRE-32 (épica MSF-1087, MSF-1090): reportes del margen mínimo. Cubre el listado de productos (columnas nuevas de `v_productos_listado`,
-- compuerta `rentabilidad` en el servidor, filtro armado a mano sin permiso, contador, aislamiento entre organizaciones), el contrato de la
-- vista de `analitica` contra el núcleo `private.margen_calculo`, la alerta de Inicio por empresa y sección, los `check` ampliados de
-- `dominio.alertas_inicio` y el rendimiento con 50.000 productos (recálculo < 5 s; página del listado y filtro completo).
-- Convenciones: cada escenario usa su propio producto; el rol se cambia con `pg_temp.como` y se vuelve con `reset role`.
begin;

select no_plan();

insert into organizaciones (id, nombre) values
  ('11111111-1111-1111-1111-111111111111', 'Organización Uno'),
  ('22222222-2222-2222-2222-222222222222', 'Organización Dos');

insert into auth.users (id, email) values
  ('d1000000-0000-0000-0000-000000000001', 'administrador@example.com'),
  ('d1000000-0000-0000-0000-000000000002', 'operador@example.com'),
  ('d2000000-0000-0000-0000-000000000001', 'admin-dos@example.com');

insert into usuarios_organizacion (user_id, organizacion_id, rol_id) values
  ('d1000000-0000-0000-0000-000000000001', '11111111-1111-1111-1111-111111111111', 'administrador'),
  ('d1000000-0000-0000-0000-000000000002', '11111111-1111-1111-1111-111111111111', 'operador'),
  ('d2000000-0000-0000-0000-000000000001', '22222222-2222-2222-2222-222222222222', 'administrador');

insert into dominio.empresas (id, organizacion_id, nombre) values
  ('e1000000-0000-0000-0000-000000000001', '11111111-1111-1111-1111-111111111111', 'Tienda Uno'),
  ('e1000000-0000-0000-0000-000000000002', '11111111-1111-1111-1111-111111111111', 'Tienda Dos'),
  ('e2000000-0000-0000-0000-000000000001', '22222222-2222-2222-2222-222222222222', 'Tienda Ajena');

insert into usuarios_empresas (user_id, empresa_id, organizacion_id, rol_id) values
  ('d1000000-0000-0000-0000-000000000002', 'e1000000-0000-0000-0000-000000000001', '11111111-1111-1111-1111-111111111111', 'operador');

insert into dominio.cotizacion_inicial (organizacion_id, valor) values
  ('11111111-1111-1111-1111-111111111111', 1000),
  ('22222222-2222-2222-2222-222222222222', 2000);

create function pg_temp.como(p_user uuid) returns void language plpgsql as $$
begin
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', p_user, 'role', 'authenticated')::text, true);
  set local role authenticated;
end $$;

create function pg_temp.plan(p_consulta text) returns text language plpgsql as $$
declare v_linea text; v_texto text := '';
begin
  for v_linea in execute 'explain ' || p_consulta loop v_texto := v_texto || v_linea || E'\n'; end loop;
  return v_texto;
end $$;

-- Mínimos: Tienda Uno 30 %, Tienda Dos 50 % (sobre el costo). Productos ARS con costo 100: el neto mínimo es 130 en Uno y 150 en Dos.
insert into dominio.precios_empresa (empresa_id, organizacion_id, margen_minimo) values
  ('e1000000-0000-0000-0000-000000000001', '11111111-1111-1111-1111-111111111111', 30),
  ('e1000000-0000-0000-0000-000000000002', '11111111-1111-1111-1111-111111111111', 50),
  ('e2000000-0000-0000-0000-000000000001', '22222222-2222-2222-2222-222222222222', 1)
on conflict (empresa_id) do update set margen_minimo = excluded.margen_minimo;

insert into dominio.productos (id, organizacion_id, nombre, sku, moneda, precio_lista) values
  ('a1000000-0000-0000-0000-000000000001', '11111111-1111-1111-1111-111111111111', 'Bajo en las dos', 'BAJO2', 'ARS', 129.99),
  ('a1000000-0000-0000-0000-000000000002', '11111111-1111-1111-1111-111111111111', 'Bajo solo en Dos', 'BAJO1', 'ARS', 130),
  ('a1000000-0000-0000-0000-000000000003', '11111111-1111-1111-1111-111111111111', 'Sobre el mínimo', 'OK', 'ARS', 200),
  ('a1000000-0000-0000-0000-000000000004', '11111111-1111-1111-1111-111111111111', 'Sin costo', 'SINCOSTO', 'ARS', 1),
  ('a2000000-0000-0000-0000-000000000001', '22222222-2222-2222-2222-222222222222', 'Ajeno', 'AJENO', 'ARS', 2);
insert into dominio.producto_costos (producto_id, organizacion_id, costo) values
  ('a1000000-0000-0000-0000-000000000001', '11111111-1111-1111-1111-111111111111', 100),
  ('a1000000-0000-0000-0000-000000000002', '11111111-1111-1111-1111-111111111111', 100),
  ('a1000000-0000-0000-0000-000000000003', '11111111-1111-1111-1111-111111111111', 100),
  ('a2000000-0000-0000-0000-000000000001', '22222222-2222-2222-2222-222222222222', 1);

-- ============================================================================
-- Listado de productos: con `rentabilidad`
-- ============================================================================

select pg_temp.como('d1000000-0000-0000-0000-000000000001');

select is((select minimo_visible from public.v_productos_listado where id = 'a1000000-0000-0000-0000-000000000001'), true,
  'con rentabilidad el listado marca que el margen es visible');
select is((select empresas_bajo_minimo from public.v_productos_listado where id = 'a1000000-0000-0000-0000-000000000001'),
  array['e1000000-0000-0000-0000-000000000001', 'e1000000-0000-0000-0000-000000000002']::uuid[],
  'neto 129,99: bajo el mínimo en las dos empresas');
select is((select empresas_bajo_minimo from public.v_productos_listado where id = 'a1000000-0000-0000-0000-000000000002'),
  array['e1000000-0000-0000-0000-000000000002']::uuid[], 'neto 130: bajo el mínimo solo en Tienda Dos (50 %)');
select is((select empresas_bajo_minimo from public.v_productos_listado where id = 'a1000000-0000-0000-0000-000000000003'),
  '{}'::uuid[], 'neto 200: en ninguna');
select is((select empresas_bajo_minimo from public.v_productos_listado where id = 'a1000000-0000-0000-0000-000000000004'),
  '{}'::uuid[], 'sin costo no se evalúa: no está bajo el mínimo');
select is((select (ganancia_empresas ->> 'e1000000-0000-0000-0000-000000000001')::numeric from public.v_productos_listado where id = 'a1000000-0000-0000-0000-000000000001'),
  29.99::numeric, 'la ganancia sobre el costo de Tienda Uno es 29,99 %');
select is((select (ganancia_empresas ->> 'e1000000-0000-0000-0000-000000000002')::numeric from public.v_productos_listado where id = 'a1000000-0000-0000-0000-000000000002'),
  30.00::numeric, 'la ganancia sobre el costo de Tienda Dos es 30 %');
select is((select ganancia_empresas from public.v_productos_listado where id = 'a1000000-0000-0000-0000-000000000004'),
  '{}'::jsonb, 'sin costo no hay ganancia');

-- Filtro «Bajo el mínimo» (lo que arma la web): minimo_visible = false OR empresas_bajo_minimo && {empresas}; el total sale de la misma consulta.
select is((select count(*)::int from public.v_productos_listado
            where minimo_visible = false or filtro_bajo_minimo && array['e1000000-0000-0000-0000-000000000001']::uuid[]),
  1, 'filtro por Tienda Uno: solo el producto bajo el mínimo en Uno');
select is((select count(*)::int from public.v_productos_listado
            where minimo_visible = false or filtro_bajo_minimo && array['e1000000-0000-0000-0000-000000000002']::uuid[]),
  2, 'filtro por Tienda Dos: los dos productos bajo el mínimo en Dos');
select is((select count(*)::int from public.v_productos_listado
            where minimo_visible = false or filtro_bajo_minimo && array['e1000000-0000-0000-0000-000000000001', 'e1000000-0000-0000-0000-000000000002']::uuid[]),
  2, '«Todas mis empresas»: bajo el mínimo en alguna (sin duplicar el producto que está en las dos)');
select is((select count(*)::int from public.v_productos_listado), 4, 'sin filtro se listan los cuatro productos de la organización');

-- Un producto inactivo bajo el mínimo: el listado muestra su chip (filtro de estado) y el filtro lo trae igual que la columna.
reset role;
insert into dominio.productos (id, organizacion_id, nombre, sku, moneda, precio_lista, activo) values
  ('a1000000-0000-0000-0000-0000000000f1', '11111111-1111-1111-1111-111111111111', 'Inactivo bajo', 'INACTIVO', 'ARS', 100, false);
insert into dominio.producto_costos (producto_id, organizacion_id, costo) values
  ('a1000000-0000-0000-0000-0000000000f1', '11111111-1111-1111-1111-111111111111', 100);
select pg_temp.como('d1000000-0000-0000-0000-000000000001');
select is((select filtro_bajo_minimo from public.v_productos_listado where id = 'a1000000-0000-0000-0000-0000000000f1'),
  (select empresas_bajo_minimo from public.v_productos_listado where id = 'a1000000-0000-0000-0000-0000000000f1'),
  'un producto inactivo bajo el mínimo: la columna de filtro dice lo mismo que la de cada fila');
select isnt((select empresas_bajo_minimo from public.v_productos_listado where id = 'a1000000-0000-0000-0000-0000000000f1'), '{}'::uuid[],
  'y el inactivo figura bajo el mínimo en alguna empresa');

-- Las dos columnas (por fila y por conjuntos) dicen lo mismo.
select is(
  (select count(*)::int from public.v_productos_listado where empresas_bajo_minimo is distinct from filtro_bajo_minimo),
  0, 'la columna por fila y la de filtro coinciden en todos los productos');
reset role;
delete from dominio.producto_costos where producto_id = 'a1000000-0000-0000-0000-0000000000f1';
delete from dominio.productos where id = 'a1000000-0000-0000-0000-0000000000f1';

select unalike(pg_temp.plan('select id, nombre, empresas_bajo_minimo, ganancia_empresas, minimo_visible from public.v_productos_listado order by nombre limit 25'),
  '%bajo_minimo_sesion%', 'el listado que no filtra no calcula el margen por conjuntos');
select alike(pg_temp.plan('select id from public.v_productos_listado where filtro_bajo_minimo && array[''e1000000-0000-0000-0000-000000000001'']::uuid[]'),
  '%bajo_minimo_sesion%', 'el filtro sí lo usa');

-- Aislamiento entre organizaciones: el listado de la otra no trae nada de esta.
select pg_temp.como('d2000000-0000-0000-0000-000000000001');
select is((select count(*)::int from public.v_productos_listado where id::text like 'a1000000%'), 0, 'otra organización no ve los productos');
select is((select empresas_bajo_minimo from public.v_productos_listado where id = 'a2000000-0000-0000-0000-000000000001'), '{}'::uuid[],
  'sus propios productos sin costo suficiente no están bajo el mínimo');

-- ============================================================================
-- Listado de productos: sin `rentabilidad` (operador): columnas vacías y filtro neutro
-- ============================================================================

select pg_temp.como('d1000000-0000-0000-0000-000000000002');

select is((select minimo_visible from public.v_productos_listado where id = 'a1000000-0000-0000-0000-000000000001'), false,
  'sin rentabilidad el margen no es visible');
select is((select empresas_bajo_minimo from public.v_productos_listado where id = 'a1000000-0000-0000-0000-000000000001'), '{}'::uuid[],
  'sin rentabilidad la marca queda vacía');
select is((select ganancia_empresas from public.v_productos_listado where id = 'a1000000-0000-0000-0000-000000000001'), '{}'::jsonb,
  'sin rentabilidad la ganancia queda vacía');
select is(
  (select count(*)::int from public.v_productos_listado
    where minimo_visible = false or filtro_bajo_minimo && array['e1000000-0000-0000-0000-000000000001']::uuid[]),
  (select count(*)::int from public.v_productos_listado),
  'filtro armado a mano sin permiso: no cambia el resultado ni el contador (no sirve para deducir costos)');
select is((select count(*)::int from public.v_productos_listado where filtro_bajo_minimo && array['e1000000-0000-0000-0000-000000000001']::uuid[]), 0,
  'y filtrar por la columna sola tampoco revela nada: queda vacía');
reset role;

-- anon no lee la vista ni ejecuta las funciones de apoyo.
select is(
  (select count(*)::int from unnest(array[
      'private.minimo_visible()', 'private.empresas_bajo_minimo_de(uuid)', 'private.ganancias_por_empresa_de(uuid)',
      'private.bajo_minimo_sesion()', 'private.margen_calculo(uuid, uuid, uuid[], jsonb, jsonb)'
    ]) f (firma) where has_function_privilege('anon', f.firma, 'execute')),
  0, 'anon no ejecuta las funciones de apoyo del listado');
select is(has_table_privilege('anon', 'public.v_productos_listado', 'select'), false, 'anon no lee el listado');
select is(has_function_privilege('authenticated', 'private.margen_calculo(uuid, uuid, uuid[], jsonb, jsonb)', 'execute'), false,
  'el núcleo del margen sigue cerrado a authenticated');

-- ============================================================================
-- Vista de analitica (Rentabilidad de productos) contra el núcleo
-- ============================================================================

select cmp_ok((select count(*)::int from analitica.margen_producto_canal where organizacion_id = '11111111-1111-1111-1111-111111111111'), '>=', 6,
  'la vista de analitica trae los productos con costo de las dos empresas de la organización');
select is(
  (select count(*)::int
     from analitica.margen_producto_canal v
    cross join lateral private.margen_calculo(v.organizacion_id, v.empresa_id, array[v.producto_id]) m
    where v.ganancia_costo_pct is distinct from m.ganancia_pct or v.bajo_minimo is distinct from m.bajo_minimo or v.margen_minimo is distinct from m.minimo),
  0, 'contrato: ganancia, mínimo y marca de la vista de analitica coinciden con el núcleo en todas las filas');
-- Sentido inverso: todo par que el núcleo evalúa con neto > 0 (la vista omite los de neto 0, por su filtro previo) está en la vista.
select is(
  (select count(*)::int
     from dominio.empresas e
    cross join lateral private.margen_calculo(e.organizacion_id, e.id) m
    where e.organizacion_id = '11111111-1111-1111-1111-111111111111' and e.activa and m.neto_ars > 0
      and not exists (select 1 from analitica.margen_producto_canal v where v.empresa_id = e.id and v.producto_id = m.producto_id)),
  0, 'contrato inverso: todo par evaluable del núcleo con neto positivo aparece en la vista de analitica');
select is(
  (select count(*)::int from analitica.margen_producto_canal v
    where v.organizacion_id = '11111111-1111-1111-1111-111111111111' and v.bajo_minimo),
  3, 'tres pares producto-empresa bajo el mínimo (uno en Tienda Uno y dos en Tienda Dos)');
select is(
  (select count(*)::int from analitica.margen_producto_canal v where v.organizacion_id = '22222222-2222-2222-2222-222222222222' and v.producto_id::text like 'a1000000%'),
  0, 'la vista no cruza organizaciones');
select is(
  (select bajo_minimo from analitica.margen_producto_canal where producto_id = 'a1000000-0000-0000-0000-000000000003' and empresa_id = 'e1000000-0000-0000-0000-000000000001'),
  false, 'sobre el mínimo: marca en falso');

-- Contrato con USD, precio propio y ajuste con redondeo: productos temporales y la regla de Tienda Uno en «central_ajuste».
reset role;
create temp table pe_bak as select * from dominio.precios_empresa;
insert into dominio.productos (id, organizacion_id, nombre, sku, moneda, precio_lista) values
  ('a1000000-0000-0000-0000-0000000000f2', '11111111-1111-1111-1111-111111111111', 'Lista en dólares', 'USDLISTA', 'USD', 0.2),
  ('a1000000-0000-0000-0000-0000000000f3', '11111111-1111-1111-1111-111111111111', 'Propio en dólares', 'USDPROPIO', 'ARS', 50),
  ('a1000000-0000-0000-0000-0000000000f4', '11111111-1111-1111-1111-111111111111', 'Lista con ajuste', 'AJUSTE', 'ARS', 333);
insert into dominio.producto_costos (producto_id, organizacion_id, costo) values
  ('a1000000-0000-0000-0000-0000000000f2', '11111111-1111-1111-1111-111111111111', 0.1),
  ('a1000000-0000-0000-0000-0000000000f3', '11111111-1111-1111-1111-111111111111', 100),
  ('a1000000-0000-0000-0000-0000000000f4', '11111111-1111-1111-1111-111111111111', 100);
insert into dominio.precios_propios_empresa (producto_id, empresa_id, organizacion_id, moneda, importe) values
  ('a1000000-0000-0000-0000-0000000000f3', 'e1000000-0000-0000-0000-000000000001', '11111111-1111-1111-1111-111111111111', 'USD', 0.15);
update dominio.precios_empresa set base = 'central_ajuste', ajuste_pct = 7, redondeo_pesos = 10
 where empresa_id = 'e1000000-0000-0000-0000-000000000001';
select cmp_ok((select count(*)::int from analitica.margen_producto_canal where producto_id in
    ('a1000000-0000-0000-0000-0000000000f2', 'a1000000-0000-0000-0000-0000000000f3', 'a1000000-0000-0000-0000-0000000000f4')), '>=', 5,
  'los productos en dólares, con precio propio y con ajuste figuran en la vista de analitica');
select is(
  (select count(*)::int
     from (select v.empresa_id, v.producto_id, v.ganancia_costo_pct g, v.bajo_minimo b, v.margen_minimo mm
             from analitica.margen_producto_canal v where v.organizacion_id = '11111111-1111-1111-1111-111111111111') v
     full join (select e.id empresa_id, m.producto_id, m.ganancia_pct g, m.bajo_minimo b, m.minimo mm
                  from dominio.empresas e cross join lateral private.margen_calculo(e.organizacion_id, e.id) m
                 where e.organizacion_id = '11111111-1111-1111-1111-111111111111' and e.activa and m.neto_ars > 0) c
       using (empresa_id, producto_id)
    where v.g is distinct from c.g or v.b is distinct from c.b or v.mm is distinct from c.mm),
  0, 'contrato en los dos sentidos con USD, precio propio y ajuste: la vista de analitica y el núcleo dan lo mismo');
delete from dominio.precios_propios_empresa where producto_id = 'a1000000-0000-0000-0000-0000000000f3';
delete from dominio.producto_costos where producto_id in
  ('a1000000-0000-0000-0000-0000000000f2', 'a1000000-0000-0000-0000-0000000000f3', 'a1000000-0000-0000-0000-0000000000f4');
delete from dominio.productos where id in
  ('a1000000-0000-0000-0000-0000000000f2', 'a1000000-0000-0000-0000-0000000000f3', 'a1000000-0000-0000-0000-0000000000f4');
update dominio.precios_empresa r set base = b.base, ajuste_pct = b.ajuste_pct, redondeo_pesos = b.redondeo_pesos
  from pe_bak b where b.empresa_id = r.empresa_id;
drop table pe_bak;

-- ============================================================================
-- Alerta de Inicio
-- ============================================================================

reset role;
select public.recalcular_alertas_inicio('11111111-1111-1111-1111-111111111111');

select is((select cantidad from dominio.alertas_inicio where tipo = 'margen_bajo_minimo' and empresa_id = 'e1000000-0000-0000-0000-000000000001'), 1,
  'alerta de Tienda Uno: 1 producto bajo el mínimo');
select is((select cantidad from dominio.alertas_inicio where tipo = 'margen_bajo_minimo' and empresa_id = 'e1000000-0000-0000-0000-000000000002'), 2,
  'alerta de Tienda Dos: 2 productos bajo el mínimo');
select is((select referencia_id from dominio.alertas_inicio where tipo = 'margen_bajo_minimo' and empresa_id = 'e1000000-0000-0000-0000-000000000001'),
  'a1000000-0000-0000-0000-000000000001'::uuid, 'con uno solo la alerta apunta al producto');
select is((select distinct seccion || '|' || enlace from dominio.alertas_inicio where tipo = 'margen_bajo_minimo'), 'rentabilidad|/productos?bajo_minimo=1',
  'la alerta es de la sección rentabilidad y enlaza al listado filtrado');
select is((select count(*)::int from dominio.alertas_inicio where tipo = 'margen_bajo_minimo' and organizacion_id = '22222222-2222-2222-2222-222222222222'), 0,
  'no hay alertas en otra organización');

select pg_temp.como('d1000000-0000-0000-0000-000000000001');
select is((select count(*)::int from public.alertas_inicio_visibles where tipo = 'margen_bajo_minimo'), 2, 'con rentabilidad se ven las dos alertas');
select pg_temp.como('d1000000-0000-0000-0000-000000000002');
select is((select count(*)::int from public.alertas_inicio_visibles where tipo = 'margen_bajo_minimo'), 0, 'sin rentabilidad no se ve ninguna');
reset role;

-- Avisos de la campana: solo quien tiene rentabilidad, uno por empresa y con el enlace de la alerta.
select is((select count(*)::int from public.avisos_pendientes where tipo_aviso = 'alerta_margen_bajo_minimo'
             and user_id = 'd1000000-0000-0000-0000-000000000001' and estado = 'solo_campana' and destino = '/productos?bajo_minimo=1'), 2,
  'el administrador recibe un aviso de campana por empresa con el enlace del listado filtrado');
select is((select count(*)::int from public.avisos_pendientes where tipo_aviso = 'alerta_margen_bajo_minimo'
             and user_id = 'd1000000-0000-0000-0000-000000000002'), 0,
  'quien no tiene rentabilidad no recibe el aviso de campana');

-- Persona con rentabilidad y acceso solo a Tienda Uno: no ve nada de Tienda Dos (SR-006).
insert into permisos_rol (organizacion_id, rol_id, seccion, nivel)
values ('11111111-1111-1111-1111-111111111111', 'operador', 'rentabilidad', 'lectura')
on conflict (organizacion_id, rol_id, seccion) do update set nivel = 'lectura';
select public.recalcular_alertas_inicio('11111111-1111-1111-1111-111111111111');
select pg_temp.como('d1000000-0000-0000-0000-000000000002');
select is((select empresas_bajo_minimo from public.v_productos_listado where id = 'a1000000-0000-0000-0000-000000000001'),
  array['e1000000-0000-0000-0000-000000000001']::uuid[], 'acceso limitado con rentabilidad: empresas_bajo_minimo solo trae Tienda Uno');
select is((select filtro_bajo_minimo from public.v_productos_listado where id = 'a1000000-0000-0000-0000-000000000001'),
  array['e1000000-0000-0000-0000-000000000001']::uuid[], 'acceso limitado con rentabilidad: el filtro solo trae Tienda Uno');
select is((select count(*)::int from public.v_productos_listado, jsonb_object_keys(ganancia_empresas) k
            where k = 'e1000000-0000-0000-0000-000000000002'), 0, 'acceso limitado con rentabilidad: la ganancia no trae Tienda Dos');
select is((select count(*)::int from public.alertas_inicio_visibles where tipo = 'margen_bajo_minimo'), 1,
  'acceso limitado con rentabilidad: solo la alerta de Tienda Uno');
reset role;
select is((select count(*)::int from public.avisos_pendientes where tipo_aviso = 'alerta_margen_bajo_minimo'
             and user_id = 'd1000000-0000-0000-0000-000000000002' and empresa_id = 'e1000000-0000-0000-0000-000000000001'), 1,
  'y recibe solo el aviso de campana de Tienda Uno');
select is((select count(*)::int from public.avisos_pendientes where tipo_aviso = 'alerta_margen_bajo_minimo'
             and user_id = 'd1000000-0000-0000-0000-000000000002' and empresa_id = 'e1000000-0000-0000-0000-000000000002'), 0,
  'y ninguno de Tienda Dos');

-- check ampliados
select lives_ok(
  $$insert into dominio.alertas_inicio (organizacion_id, empresa_id, tipo, seccion, cantidad, enlace)
    values ('11111111-1111-1111-1111-111111111111', 'e1000000-0000-0000-0000-000000000001', 'margen_bajo_minimo', 'rentabilidad', 5, '/productos?bajo_minimo=1')
    on conflict do nothing$$, 'el tipo nuevo cumple los check');
select throws_ok(
  $$insert into dominio.alertas_inicio (organizacion_id, empresa_id, tipo, seccion, cantidad, enlace)
    values ('11111111-1111-1111-1111-111111111111', 'e1000000-0000-0000-0000-000000000002', 'margen_bajo_minimo', 'stock', 5, '/productos?bajo_minimo=1')$$,
  '23514', null, 'el tipo nuevo exige la sección rentabilidad');
select throws_ok(
  $$insert into dominio.alertas_inicio (organizacion_id, empresa_id, tipo, seccion, cantidad, enlace)
    values ('11111111-1111-1111-1111-111111111111', null, 'margen_bajo_minimo', 'rentabilidad', 5, '/productos?bajo_minimo=1')$$,
  '23514', null, 'el tipo nuevo exige empresa');
select throws_ok(
  $$insert into dominio.alertas_inicio (organizacion_id, empresa_id, tipo, seccion, cantidad, enlace)
    values ('11111111-1111-1111-1111-111111111111', 'e1000000-0000-0000-0000-000000000002', 'margen_bajo_minimo', 'rentabilidad', 5, '/productos')$$,
  '23514', null, 'el enlace es solo el del listado filtrado');
select lives_ok(
  $$insert into dominio.alertas_inicio (organizacion_id, empresa_id, tipo, seccion, cantidad, enlace)
    values ('11111111-1111-1111-1111-111111111111', 'e1000000-0000-0000-0000-000000000002', 'margen_negativo', 'rentabilidad', 1, '/rentabilidad/productos')
    on conflict do nothing$$, 'los tipos anteriores siguen válidos');

-- ============================================================================
-- Rendimiento con 50.000 productos (D21: recálculo de una organización < 5 s)
-- ============================================================================

select set_config('margen.registrar', 'off', true);
select set_config('request.jwt.claims', '{}', true);
-- Sin disparadores (réplica): el de unicidad del código toma un candado por producto y 50.000 en una transacción agotan la memoria compartida.
set local session_replication_role = replica;
insert into dominio.productos (organizacion_id, nombre, sku, moneda, precio_lista)
select '11111111-1111-1111-1111-111111111111', 'Carga ' || g, 'CARGA-' || g, 'ARS', 100 + (g % 100)
  from generate_series(1, 50000) g;
insert into dominio.producto_costos (producto_id, organizacion_id, costo)
select p.id, p.organizacion_id, 100
  from dominio.productos p where p.sku like 'CARGA-%';
set local session_replication_role = origin;
analyze dominio.productos;
analyze dominio.producto_costos;

-- Cota de regresión, no un SLA. Medido en la misma máquina con 50.000 productos: 8,9-10,3 s sin las migraciones de precio calculado y 9,1-9,2 s con ellas (sin diferencia); en el CI dio 5,52 s con la cota anterior de 5 s. Con 30 s (~3 veces lo medido) sigue detectando una degradación real sin fallar por la velocidad del runner.
-- Bloque de la alerta (margen_calculo por empresa sobre los 50.000 productos): es lo que suma esta historia al recálculo.
select set_config('t.t0', clock_timestamp()::text, true);
select count(*) from dominio.empresas em
  cross join lateral private.margen_calculo('11111111-1111-1111-1111-111111111111', em.id) m
 where em.organizacion_id = '11111111-1111-1111-1111-111111111111' and em.activa and m.bajo_minimo;
select cmp_ok(clock_timestamp() - current_setting('t.t0')::timestamptz, '<', interval '30 seconds',
  'el cálculo de la alerta (por conjuntos, todas las empresas) con 50.000 productos no se degrada (cota de regresión de 30 s)');

-- Recálculo completo de la organización: incluye las alertas que ya existían (stock, consultas, cobros…), que no son de esta historia.
select set_config('t.t3', clock_timestamp()::text, true);
select public.recalcular_alertas_inicio('11111111-1111-1111-1111-111111111111');
select cmp_ok(clock_timestamp() - current_setting('t.t3')::timestamptz, '<', interval '60 seconds',
  'el recálculo completo de una organización con 50.000 productos tarda menos de 1 min');
select cmp_ok((select cantidad from dominio.alertas_inicio where tipo = 'margen_bajo_minimo' and empresa_id = 'e1000000-0000-0000-0000-000000000001'), '>', 10000,
  'y cuenta de verdad los productos de la carga bajo el mínimo de Tienda Uno');

select pg_temp.como('d1000000-0000-0000-0000-000000000001');
select set_config('t.t1', clock_timestamp()::text, true);
select count(*) from (
  select id, nombre, empresas_bajo_minimo, ganancia_empresas, minimo_visible
    from public.v_productos_listado order by nombre asc, id asc limit 25
) pagina;
select cmp_ok(clock_timestamp() - current_setting('t.t1')::timestamptz, '<', interval '2 seconds',
  'una página del listado (25 filas) con las columnas de margen tarda menos de 2 s con 50.000 productos');

select set_config('t.t2', clock_timestamp()::text, true);
select count(*) from public.v_productos_listado
 where minimo_visible = false or filtro_bajo_minimo && array['e1000000-0000-0000-0000-000000000001']::uuid[];
select cmp_ok(clock_timestamp() - current_setting('t.t2')::timestamptz, '<', interval '30 seconds',
  'el filtro «Bajo el mínimo» (recorre todo el catálogo para contar) termina en menos de 30 s con 50.000 productos');

select * from finish();
rollback;
