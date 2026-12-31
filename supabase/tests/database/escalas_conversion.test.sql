-- F-PRE-27 (descuentos por cantidad): conversión de los precios fijos x5/x10/x50 a escalas propias (D9, D10).
-- Cubre: % = 1 − precio/lista en numeric(13,9), reutilización del concepto de la organización con las mismas unidades, creación de Pack/Caja/Bulto,
-- neto igual al centavo en cada tienda (regla y redondeo) y en dólares, no convertibles con su motivo (sin lista, precio ≥ lista, precio cero,
-- nombre ocupado con otras unidades, unidades repetidas), la verificación previa (`escalas_no_convertibles`), la tabla heredada intacta y la RPC
-- `guardar_precios_escala` convertida (concepto faltante, quitar una escala, permisos, aislamiento y `anon`).
begin;

select plan(42);

insert into organizaciones (id, nombre) values
  ('11111111-1111-1111-1111-111111111111', 'Organización Uno'),
  ('22222222-2222-2222-2222-222222222222', 'Organización Dos');
insert into auth.users (id, email) values
  ('d1000000-0000-0000-0000-000000000001', 'administrador@example.com'),
  ('d1000000-0000-0000-0000-000000000003', 'consulta@example.com'),
  ('d2000000-0000-0000-0000-000000000001', 'admin-dos@example.com');
insert into usuarios_organizacion (user_id, organizacion_id, rol_id) values
  ('d1000000-0000-0000-0000-000000000001', '11111111-1111-1111-1111-111111111111', 'administrador'),
  ('d1000000-0000-0000-0000-000000000003', '11111111-1111-1111-1111-111111111111', 'consulta'),
  ('d2000000-0000-0000-0000-000000000001', '22222222-2222-2222-2222-222222222222', 'administrador');

-- Tienda A: central +30 % (redondeo 10) · Tienda B: central sin ajuste.
insert into dominio.empresas (id, organizacion_id, nombre) values
  ('e1000000-0000-0000-0000-000000000001', '11111111-1111-1111-1111-111111111111', 'Tienda A'),
  ('e1000000-0000-0000-0000-000000000002', '11111111-1111-1111-1111-111111111111', 'Tienda B');
insert into dominio.precios_empresa (empresa_id, organizacion_id, base, ajuste_pct, redondeo_pesos) values
  ('e1000000-0000-0000-0000-000000000001', '11111111-1111-1111-1111-111111111111', 'central_ajuste', 30, 10),
  ('e1000000-0000-0000-0000-000000000002', '11111111-1111-1111-1111-111111111111', 'central', 0, 10);
insert into dominio.cotizacion_inicial (organizacion_id, valor) values ('11111111-1111-1111-1111-111111111111', 1200);

-- 1 lista 1000 (x5 900, x10 800) · 2 lista 1234,56 (x5 987,65: centavos) · 3 en USD (lista 2; x5 1,5) · 4 precio fijo mayor que la lista
-- 6 precio fijo en cero · 8 con una escala propia de 5 unidades (otro concepto) · 10 para la RPC · 7 de la org 2.
insert into dominio.productos (id, organizacion_id, nombre, sku, moneda, precio_lista) values
  ('a1000000-0000-0000-0000-000000000001', '11111111-1111-1111-1111-111111111111', 'Uno', 'CV-1', 'ARS', 1000),
  ('a1000000-0000-0000-0000-000000000002', '11111111-1111-1111-1111-111111111111', 'Dos', 'CV-2', 'ARS', 1234.56),
  ('a1000000-0000-0000-0000-000000000003', '11111111-1111-1111-1111-111111111111', 'Tres', 'CV-3', 'USD', 2),
  ('a1000000-0000-0000-0000-000000000004', '11111111-1111-1111-1111-111111111111', 'Cuatro', 'CV-4', 'ARS', 500),
  ('a1000000-0000-0000-0000-000000000006', '11111111-1111-1111-1111-111111111111', 'Seis', 'CV-6', 'ARS', 1000),
  ('a1000000-0000-0000-0000-000000000008', '11111111-1111-1111-1111-111111111111', 'Ocho', 'CV-8', 'ARS', 1000),
  ('a1000000-0000-0000-0000-000000000010', '11111111-1111-1111-1111-111111111111', 'Diez', 'CV-10', 'ARS', 1000),
  ('a2000000-0000-0000-0000-000000000007', '22222222-2222-2222-2222-222222222222', 'Siete', 'CV-7', 'ARS', 1000);
insert into dominio.producto_empresa (producto_id, empresa_id, organizacion_id)
select p.id, e.id, p.organizacion_id
  from dominio.productos p
  join dominio.empresas e on e.organizacion_id = p.organizacion_id
on conflict do nothing;

-- Precios fijos heredados.
insert into dominio.producto_precios_escala (producto_id, organizacion_id, escala, precio) values
  ('a1000000-0000-0000-0000-000000000001', '11111111-1111-1111-1111-111111111111', 'x5', 900),
  ('a1000000-0000-0000-0000-000000000001', '11111111-1111-1111-1111-111111111111', 'x10', 800),
  ('a1000000-0000-0000-0000-000000000002', '11111111-1111-1111-1111-111111111111', 'x5', 987.65),
  ('a1000000-0000-0000-0000-000000000003', '11111111-1111-1111-1111-111111111111', 'x5', 1.5),
  ('a1000000-0000-0000-0000-000000000004', '11111111-1111-1111-1111-111111111111', 'x5', 600),
  ('a1000000-0000-0000-0000-000000000006', '11111111-1111-1111-1111-111111111111', 'x10', 0),
  ('a2000000-0000-0000-0000-000000000007', '22222222-2222-2222-2222-222222222222', 'x5', 900);

-- Conceptos preexistentes: «Mayorista 10» (10 unidades) en la org 1 se reutiliza; «Pack» con 7 unidades en la org 2 ocupa el nombre.
insert into dominio.conceptos_escala (id, organizacion_id, nombre, unidades, descuento_pct) values
  ('c1000000-0000-0000-0000-000000000010', '11111111-1111-1111-1111-111111111111', 'Mayorista 10', 10, 0),
  ('c1000000-0000-0000-0000-000000000020', '11111111-1111-1111-1111-111111111111', 'Extra', 20, 0),
  ('c2000000-0000-0000-0000-000000000007', '22222222-2222-2222-2222-222222222222', 'Pack', 7, 0);
-- El producto 8 ya tiene una escala propia que empieza en 5 unidades (por el concepto «Extra»).
insert into dominio.producto_escalas (producto_id, concepto_id, organizacion_id, unidades, descuento_pct) values
  ('a1000000-0000-0000-0000-000000000008', 'c1000000-0000-0000-0000-000000000020', '11111111-1111-1111-1111-111111111111', 5, 3);

create function pg_temp.como(p_user uuid) returns void language plpgsql as $$
begin
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', p_user, 'role', 'authenticated')::text, true);
  set local role authenticated;
end $$;

-- ============================================================================
-- Verificación previa: qué no se convertiría
-- ============================================================================
select is(
  (select jsonb_agg(jsonb_build_array(sku, escala, motivo) order by sku, escala) from private.escalas_no_convertibles()),
  '[["CV-4","x5","precio_fijo_no_menor_que_la_lista"],["CV-6","x10","precio_fijo_en_cero"],["CV-7","x5","nombre_ocupado_con_otras_unidades"]]'::jsonb,
  'la verificación previa lista exactamente lo que no se convertiría y el motivo'
);

-- ============================================================================
-- Conversión
-- ============================================================================
select is((select r_ok::text || ':' || r_motivo from private.convertir_precio_escala('a1000000-0000-0000-0000-000000000001', 5, 900, true)), 'true:ok', 'convierte x5 900 sobre una lista de 1000');
select is((select pe.descuento_pct::text from dominio.producto_escalas pe join dominio.conceptos_escala c on c.id = pe.concepto_id
            where pe.producto_id = 'a1000000-0000-0000-0000-000000000001' and c.unidades = 5), '10.000000000', 'el % es 1 − 900/1000 = 10 con 9 decimales');
select is((select c.nombre || '/' || c.descuento_pct::text from dominio.conceptos_escala c
            where c.organizacion_id = '11111111-1111-1111-1111-111111111111' and c.unidades = 5), 'Pack/0.000000000', 'se creó Pack (5 unidades) con % general 0');
select is((select pe.unidades from dominio.producto_escalas pe join dominio.conceptos_escala c on c.id = pe.concepto_id
            where pe.producto_id = 'a1000000-0000-0000-0000-000000000001' and c.unidades = 5), null::integer, 'las unidades de la escala convertida usan las del concepto');

select is((select r_ok::text from private.convertir_precio_escala('a1000000-0000-0000-0000-000000000001', 10, 800, true)), 'true', 'convierte x10 800');
select is((select count(*)::int from dominio.conceptos_escala where organizacion_id = '11111111-1111-1111-1111-111111111111' and unidades = 10), 1,
  'con un concepto de 10 unidades ya existente no se crea Caja: se reutiliza');
select is((select pe.concepto_id from dominio.producto_escalas pe where pe.producto_id = 'a1000000-0000-0000-0000-000000000001' and pe.descuento_pct = 20),
  'c1000000-0000-0000-0000-000000000010'::uuid, 'la escala convertida usa «Mayorista 10» con 20 % propio');
select is((select count(*)::int from private.convertir_precio_escala('a1000000-0000-0000-0000-000000000001', 5, 900, true) where r_ok), 1, 'convertir dos veces lo mismo es idempotente');
select is((select count(*)::int from dominio.producto_escalas where producto_id = 'a1000000-0000-0000-0000-000000000001'), 2, 'y no duplica la escala');

-- Neto antes = después, por tienda (regla +30 % con redondeo y sin ajuste), con centavos y en dólares.
select is((select r_ok::text from private.convertir_precio_escala('a1000000-0000-0000-0000-000000000002', 5, 987.65, true)), 'true', 'convierte los centavos de 987,65 sobre 1234,56');
select is((select r_ok::text from private.convertir_precio_escala('a1000000-0000-0000-0000-000000000003', 5, 1.5, true)), 'true', 'convierte un precio en dólares');
select is(
  (select count(*)::int
     from (values ('a1000000-0000-0000-0000-000000000001'::uuid, 900::numeric), ('a1000000-0000-0000-0000-000000000002', 987.65), ('a1000000-0000-0000-0000-000000000003', 1.5)) f (producto, precio)
     cross join (values ('e1000000-0000-0000-0000-000000000001'::uuid), ('e1000000-0000-0000-0000-000000000002')) e (empresa)
     cross join lateral private.precio_linea_venta_calculo(f.producto, e.empresa, null, 5, 0, now(), true, null) l
    where l.neto_unitario is distinct from least(
            round(private.neto_precio_fijo(f.producto, e.empresa, f.precio), 2),
            round(private.neto_precio_fijo(f.producto, e.empresa, (select p.precio_lista from dominio.productos p where p.id = f.producto)), 2))),
  0, 'con 5 unidades el motor cobra al centavo lo que daba el precio fijo, en las dos tiendas (con regla, redondeo y dólares)'
);
select is((select neto_unitario from private.precio_linea_venta_calculo('a1000000-0000-0000-0000-000000000003', 'e1000000-0000-0000-0000-000000000002', null, 5, 0, now(), true, null)),
  1800::numeric, 'en dólares: 1,5 USD × 1200 = 1800');
select is((select neto_unitario from private.precio_linea_venta_calculo('a1000000-0000-0000-0000-000000000001', 'e1000000-0000-0000-0000-000000000001', null, 5, 0, now(), true, null)),
  1170::numeric, 'tienda A: 900 con +30 % = 1170 (el normal es 1300)');
select is((select neto_unitario from private.precio_linea_venta_calculo('a1000000-0000-0000-0000-000000000001', 'e1000000-0000-0000-0000-000000000002', null, 5, 0, now(), true, null)),
  900::numeric, 'tienda B: 900');

-- No convertibles: no escriben nada.
select is((select r_motivo from private.convertir_precio_escala('a1000000-0000-0000-0000-000000000004', 5, 600, true)), 'precio_fijo_no_menor_que_la_lista', 'precio fijo mayor que la lista: no se convierte');
select is((select r_motivo from private.convertir_precio_escala('a1000000-0000-0000-0000-000000000006', 10, 0, true)), 'precio_fijo_en_cero', 'precio fijo en cero: no se convierte');
select is((select r_motivo from private.convertir_precio_escala('a2000000-0000-0000-0000-000000000007', 5, 900, true)), 'nombre_ocupado_con_otras_unidades', 'si «Pack» existe con otras unidades no se inventa otro nombre');
select is((select r_motivo from private.convertir_precio_escala('a1000000-0000-0000-0000-000000000008', 5, 900, true)), 'unidades_repetidas_en_el_producto', 'si el producto ya tiene una escala desde 5 unidades, no se convierte');
-- Un producto que todavía no está en ninguna tienda se verifica contra todas las de la organización (no se salta la verificación).
insert into dominio.productos (id, organizacion_id, nombre, sku, moneda, precio_lista) values
  ('a1000000-0000-0000-0000-000000000011', '11111111-1111-1111-1111-111111111111', 'Once', 'CV-11', 'ARS', 1000);
select is((select r_ok::text || ':' || r_motivo from private.convertir_precio_escala('a1000000-0000-0000-0000-000000000011', 5, 900, true)), 'true:ok', 'un producto sin tiendas se convierte verificando contra las tiendas de la organización');
select is((select count(*)::int from dominio.conceptos_escala where organizacion_id = '11111111-1111-1111-1111-111111111111' and unidades = 5), 1, 'y reutiliza el concepto de 5 unidades (no deja uno huérfano ni repetido)');
select is((select count(*)::int from dominio.producto_escalas where producto_id in
            ('a1000000-0000-0000-0000-000000000004', 'a1000000-0000-0000-0000-000000000006', 'a2000000-0000-0000-0000-000000000007')),
  0, 'los no convertibles no dejan escalas');
select is((select count(*)::int from dominio.conceptos_escala where organizacion_id = '22222222-2222-2222-2222-222222222222'), 1, 'ni conceptos inventados en la otra organización');
select is((select count(*)::int from dominio.producto_precios_escala), 7, 'la tabla heredada queda intacta (congelada)');
select is((select r_motivo from private.convertir_precio_escala('a1000000-0000-0000-0000-000000000001', 30, 900, true)), 'unidades_no_estandar', 'solo se convierten x5, x10 y x50');

-- ============================================================================
-- RPC guardar_precios_escala
-- ============================================================================
select ok(
  not has_function_privilege('anon', 'public.guardar_precios_escala(uuid, numeric, numeric, numeric)', 'execute')
  and has_function_privilege('authenticated', 'public.guardar_precios_escala(uuid, numeric, numeric, numeric)', 'execute'),
  'guardar_precios_escala: authenticated sí, anon no'
);
select is(
  (select count(*)::int from unnest(array[
      'private.neto_precio_fijo(uuid, uuid, numeric)', 'private.evaluar_conversion_escala(uuid, integer, numeric)',
      'private.convertir_precio_escala(uuid, integer, numeric, boolean)', 'private.escalas_no_convertibles()']) f
    cross join unnest(array['anon', 'authenticated', 'service_role']) r
   where has_function_privilege(r, f::regprocedure, 'execute')),
  0, 'las funciones de la conversión no tienen execute para ningún rol de la API'
);

select pg_temp.como('d1000000-0000-0000-0000-000000000001');
select lives_ok($$select public.guardar_precios_escala('a1000000-0000-0000-0000-000000000010', 900, null, null)$$, 'el administrador guarda un precio x5: se convierte');
select is((select pe.descuento_pct::text from dominio.producto_escalas pe where pe.producto_id = 'a1000000-0000-0000-0000-000000000010'), '10.000000000', 'y queda como escala propia de 10 %');
select throws_ok($$select public.guardar_precios_escala('a1000000-0000-0000-0000-000000000010', null, null, 700)$$, '22023', null, 'sin concepto de 50 unidades falla con un error claro');
select is((select count(*)::int from dominio.producto_escalas where producto_id = 'a1000000-0000-0000-0000-000000000010'), 1, 'y no deja nada a medias');
select throws_ok($$select public.guardar_precios_escala('a1000000-0000-0000-0000-000000000010', 1200, null, null)$$, '22023', null, 'un precio fijo mayor que la lista no se puede guardar');
select lives_ok($$select public.guardar_precios_escala('a1000000-0000-0000-0000-000000000010', null, null, null)$$, 'un precio nulo (o ausente) significa «no tocar»: no quita ninguna escala');
select is((select count(*)::int from dominio.producto_escalas where producto_id = 'a1000000-0000-0000-0000-000000000010'), 1, 'y la escala propia que ya tenía sigue ahí (una llamada parcial no borra lo cargado desde la ficha)');
select lives_ok($$select public.guardar_precios_escala('a1000000-0000-0000-0000-000000000010', null, null, null)$$, 'repetirlo no falla ni cambia nada');
select lives_ok($$select public.guardar_precios_escala('a1000000-0000-0000-0000-000000000010', 900, null, null)$$, 'repetir el mismo precio 900 tampoco falla');
select is((select count(*)::int from dominio.producto_escalas where producto_id = 'a1000000-0000-0000-0000-000000000010'), 1, 'y no duplica la escala');
select throws_ok($$select public.guardar_precios_escala('a1000000-0000-0000-0000-000000000010', -1, null, null)$$, '23514', null, 'un precio negativo se rechaza como antes');
select throws_ok($$select public.guardar_precios_escala('a2000000-0000-0000-0000-000000000007', 900, null, null)$$, 'PT404', null, 'un producto de otra organización no existe');
select pg_temp.como('d1000000-0000-0000-0000-000000000003');
select throws_ok($$select public.guardar_precios_escala('a1000000-0000-0000-0000-000000000010', 900, null, null)$$, '42501', null, 'con rol de consulta no se guardan precios de escala');
reset role;
select is((select count(*)::int from public.registro_actividad where tipo = 'producto_escalas.guardado'), 1, 'guardar un precio de escala deja un evento; un nulo (no toca nada) y repetir sin cambios no dejan ninguno');

select * from finish();
rollback;
