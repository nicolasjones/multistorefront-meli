-- F-PRE-25 (MSF-1082, épica MSF-1078, spec descuento-por-total): el descuento por total se conserva al copiar, facturar y en las notas de crédito.
-- Cubre CA-PRE-25-1…4 (D37, D38):
--   · `copiar_presupuesto` recalcula el total con las líneas copiadas y los tramos VIGENTES y guarda el snapshot completo; con la tienda apagada
--     o la bandera apagada copia sin tramo (snapshot nulo); un precio manual no suma ni recibe descuento; el snapshot de la copia es coherente con los tramos vigentes y una factura nacida de ella se confirma sin PT412;
--   · `facturar_presupuesto` conserva precio y marca de cada línea y del encabezado aunque los tramos hayan cambiado o se hayan borrado;
--   · `emitir_nota_credito` (parcial y total) copia la marca de la línea y devuelve al precio cobrado sin re-elegir tramo, y su encabezado no lleva
--     la frase del total;
--   · editar o apagar los tramos no altera ningún comprobante ya guardado, y la bandera `descuento_total` sigue apagada tras las migraciones.
-- La bandera se fija explícitamente en cada bloque (D38). El fixture corre como postgres; las RPC, como el operador o el administrador.
begin;

select no_plan();

-- La migración de F-PRE-25 (y ninguna de la épica) enciende la bandera: lo primero que se verifica, antes de tocarla.
select is((select activa from public.banderas_plataforma where clave = 'descuento_total'), false,
  'la bandera descuento_total sigue apagada tras todas las migraciones de la épica (CA-PRE-25-4)');

insert into organizaciones (id, nombre) values ('11111111-1111-1111-1111-111111111111', 'Organización Uno');

insert into auth.users (id, email) values
  ('f1000000-0000-0000-0000-000000000001', 'administrador@example.com'),
  ('f1000000-0000-0000-0000-000000000002', 'operador@example.com');
insert into usuarios_organizacion (user_id, organizacion_id, rol_id, estado) values
  ('f1000000-0000-0000-0000-000000000001', '11111111-1111-1111-1111-111111111111', 'administrador', 'activo'),
  ('f1000000-0000-0000-0000-000000000002', '11111111-1111-1111-1111-111111111111', 'operador', 'activo');

insert into dominio.empresas (id, organizacion_id, nombre) values
  ('a1000000-0000-0000-0000-000000000001', '11111111-1111-1111-1111-111111111111', 'Tienda A');
insert into usuarios_empresas (user_id, empresa_id, organizacion_id, rol_id) values
  ('f1000000-0000-0000-0000-000000000002', 'a1000000-0000-0000-0000-000000000001', '11111111-1111-1111-1111-111111111111', 'operador');
insert into dominio.cotizacion_inicial (organizacion_id, valor) values ('11111111-1111-1111-1111-111111111111', 1200);

-- Tienda A: interruptor encendido y dos tramos (la bandera la fija cada bloque).
insert into dominio.descuento_total_config (empresa_id, organizacion_id, activo) values
  ('a1000000-0000-0000-0000-000000000001', '11111111-1111-1111-1111-111111111111', true);
insert into dominio.descuento_total_tramos (organizacion_id, empresa_id, desde, descuento_pct) values
  ('11111111-1111-1111-1111-111111111111', 'a1000000-0000-0000-0000-000000000001', 100000, 3),
  ('11111111-1111-1111-1111-111111111111', 'a1000000-0000-0000-0000-000000000001', 250000, 5);

-- Productos (regla de la tienda sin ajuste: el neto es el precio de lista): 10 lista 50000 y 1 lista 1000, ambos con IVA del 21 %.
insert into dominio.productos (id, organizacion_id, nombre, sku, moneda, precio_lista) values
  ('b1000000-0000-0000-0000-000000000010', '11111111-1111-1111-1111-111111111111', 'Producto 10', 'DT-10', 'ARS', 50000),
  ('b1000000-0000-0000-0000-000000000001', '11111111-1111-1111-1111-111111111111', 'Producto 1', 'DT-1', 'ARS', 1000);
update dominio.productos
   set alicuota_iva_id = (select a.id from dominio.alicuotas_iva a
                           where a.organizacion_id = '11111111-1111-1111-1111-111111111111' and a.nombre = '21 %')
 where organizacion_id = '11111111-1111-1111-1111-111111111111';

insert into dominio.clientes (id, organizacion_id, numero, nombre, tipo, descuento) values
  ('c5000000-0000-0000-0000-000000000001', '11111111-1111-1111-1111-111111111111', 10, 'Cliente', 'minorista', 0);

create temp table datos as
  select (select id from dominio.depositos where organizacion_id = '11111111-1111-1111-1111-111111111111' and por_defecto) as principal;
grant select on datos to public;
insert into dominio.depositos_empresas (deposito_id, empresa_id, organizacion_id)
select principal, 'a1000000-0000-0000-0000-000000000001', '11111111-1111-1111-1111-111111111111' from datos
on conflict do nothing;

-- Stock para confirmar la factura y devolver productos con la nota de crédito.
insert into dominio.existencias (producto_id, organizacion_id, cantidad, reservado) values
  ('b1000000-0000-0000-0000-000000000010', '11111111-1111-1111-1111-111111111111', 20, 0)
on conflict (producto_id) do update set cantidad = excluded.cantidad, reservado = excluded.reservado;
insert into dominio.existencias_deposito (producto_id, deposito_id, organizacion_id, cantidad, reservado) values
  ('b1000000-0000-0000-0000-000000000010', (select principal from datos), '11111111-1111-1111-1111-111111111111', 20, 0)
on conflict (producto_id, deposito_id) do update set cantidad = excluded.cantidad, reservado = excluded.reservado;

create function pg_temp.como(p_user uuid) returns void language plpgsql as $$
begin
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', p_user, 'role', 'authenticated')::text, true);
  set local role authenticated;
end $$;

create function pg_temp.bandera(p_activa boolean) returns void language plpgsql as $$
begin
  reset role;
  update public.banderas_plataforma set activa = p_activa where clave = 'descuento_total';
end $$;

-- Tramos de la tienda A como el dueño: deja exactamente los dados.
create function pg_temp.tramos(p_desde1 numeric, p_pct1 numeric, p_desde2 numeric default null, p_pct2 numeric default null) returns void language plpgsql as $$
begin
  reset role;
  delete from dominio.descuento_total_tramos where empresa_id = 'a1000000-0000-0000-0000-000000000001';
  if p_desde1 is not null then
    insert into dominio.descuento_total_tramos (organizacion_id, empresa_id, desde, descuento_pct)
    values ('11111111-1111-1111-1111-111111111111', 'a1000000-0000-0000-0000-000000000001', p_desde1, p_pct1);
  end if;
  if p_desde2 is not null then
    insert into dominio.descuento_total_tramos (organizacion_id, empresa_id, desde, descuento_pct)
    values ('11111111-1111-1111-1111-111111111111', 'a1000000-0000-0000-0000-000000000001', p_desde2, p_pct2);
  end if;
end $$;

create function pg_temp.config(p_activo boolean) returns void language plpgsql as $$
begin
  reset role;
  update dominio.descuento_total_config set activo = p_activo where empresa_id = 'a1000000-0000-0000-0000-000000000001';
end $$;

create temp table comps (clave text primary key, id uuid);
grant select, insert, update on comps to public;

create function pg_temp.id_de(p_clave text) returns uuid language sql as $$ select id from comps where clave = p_clave $$;
create function pg_temp.upd(p_clave text) returns timestamptz language sql security definer as $$
  select updated_at from dominio.comprobantes_venta where id = (select id from comps where clave = p_clave) $$;
create function pg_temp.crear(p_clave text, p_tipo text) returns void language plpgsql as $$
declare v_c dominio.comprobantes_venta;
begin
  v_c := public.crear_comprobante(p_tipo, 'a1000000-0000-0000-0000-000000000001', 'c5000000-0000-0000-0000-000000000001', 'mostrador', '2027-03-01');
  insert into comps (clave, id) values (p_clave, v_c.id);
end $$;
create function pg_temp.guardar(p_clave text, p_lineas jsonb) returns void language plpgsql as $$
begin
  perform public.guardar_lineas_comprobante((select id from comps where clave = p_clave), p_lineas, pg_temp.upd(p_clave));
end $$;
create function pg_temp.l(p_n integer, p_cant integer, p_manual numeric default null) returns jsonb language sql as $$
  select jsonb_strip_nulls(jsonb_build_object(
    'producto_id', 'b1000000-0000-0000-0000-' || lpad(p_n::text, 12, '0'), 'cantidad', p_cant, 'precio_manual', p_manual));
$$;
create function pg_temp.copiar(p_origen text, p_clave text) returns void language plpgsql as $$
begin
  insert into comps (clave, id) values (p_clave, (public.copiar_presupuesto(pg_temp.id_de(p_origen))).id);
end $$;
-- Lectura sin RLS de lo guardado: encabezado «total|desde|pct|total sin IVA» y línea «precio|pct|lista|manual».
create function pg_temp.enc(p_clave text) returns text language sql security definer as $$
  select coalesce(c.total_referencia_con_iva::text, '-') || '|' || coalesce(c.total_tramo_desde::text, '-') || '|' || coalesce(c.total_tramo_pct::text, '-')
         || '|' || c.total_sin_iva::text
    from dominio.comprobantes_venta c where c.id = (select id from comps where clave = p_clave) $$;
create function pg_temp.lin(p_clave text, p_orden integer) returns text language sql security definer as $$
  select l.precio_unitario::text || '|' || coalesce(l.total_descuento_pct::text, '-') || '|' || coalesce(l.precio_lista_unitario::text, '-')
         || '|' || l.precio_manual::text
    from dominio.comprobantes_venta_lineas l
   where l.comprobante_id = (select id from comps where clave = p_clave) and l.orden = p_orden $$;
grant execute on function pg_temp.id_de(text), pg_temp.upd(text), pg_temp.enc(text), pg_temp.lin(text, integer) to public;

-- ============================================================================
-- Privilegios: las tres funciones siguen cerradas a anon y abiertas a authenticated
-- ============================================================================

select is(has_function_privilege('anon', 'public.copiar_presupuesto(uuid)', 'execute'), false, 'anon no ejecuta copiar_presupuesto');
select is(has_function_privilege('anon', 'public.facturar_presupuesto(uuid)', 'execute'), false, 'anon no ejecuta facturar_presupuesto');
select is(has_function_privilege('anon', 'public.emitir_nota_credito(uuid,text,jsonb,text)', 'execute'), false, 'anon no ejecuta emitir_nota_credito');
select is(has_function_privilege('authenticated', 'public.copiar_presupuesto(uuid)', 'execute'), true, 'authenticated ejecuta copiar_presupuesto');
select is(has_function_privilege('authenticated', 'public.facturar_presupuesto(uuid)', 'execute'), true, 'authenticated ejecuta facturar_presupuesto');
select is(has_function_privilege('authenticated', 'public.emitir_nota_credito(uuid,text,jsonb,text)', 'execute'), true, 'authenticated ejecuta emitir_nota_credito');

-- ============================================================================
-- Copiar recalcula con los tramos vigentes y guarda el snapshot (CA-PRE-25-1)
-- ============================================================================

select pg_temp.bandera(true);
select pg_temp.como('f1000000-0000-0000-0000-000000000002');
select pg_temp.crear('p1', 'presupuesto');
-- 2 × 50000 con IVA = 121000: rige el tramo del 3 % (100000).
select pg_temp.guardar('p1', jsonb_build_array(pg_temp.l(10, 2)));
select is(pg_temp.enc('p1'), '121000.00|100000.00|3.00|97000.00', 'el original guarda el total, el tramo del 3 % y el neto');
select is(pg_temp.lin('p1', 1), '48500.00|3.00|50000.00|false', 'la línea del original cobra 48500 con la marca del tramo');

select pg_temp.copiar('p1', 'c1');
select is(pg_temp.enc('c1'), '121000.00|100000.00|3.00|97000.00', 'la copia guarda el mismo total, el mismo tramo y el mismo neto (CA-PRE-25-1)');
select is(pg_temp.lin('c1', 1), '48500.00|3.00|50000.00|false', 'la línea copiada conserva el precio, el % del tramo y el precio de lista');
select is((public.obtener_comprobante(pg_temp.id_de('c1')) ->> 'total_tramo_pct')::numeric, 3::numeric, 'obtener_comprobante devuelve el tramo de la copia (la frase)');
select is((public.obtener_comprobante(pg_temp.id_de('c1')) ->> 'total_referencia_con_iva')::numeric, 121000::numeric, 'y el total de referencia de la copia');
select is((public.obtener_comprobante(pg_temp.id_de('c1')) -> 'lineas' -> 0 ->> 'total_descuento_pct')::numeric, 3::numeric, 'y la marca de la línea de la copia');

-- Un precio manual no suma al total ni recibe descuento, ni en el original ni en la copia (D5).
select pg_temp.crear('p2', 'presupuesto');
select pg_temp.guardar('p2', jsonb_build_array(pg_temp.l(10, 2), pg_temp.l(1, 3, 500)));
select is(pg_temp.enc('p2'), '121000.00|100000.00|3.00|98500.00', 'el original con una línea manual: el total de referencia solo cuenta la de catálogo');
select pg_temp.copiar('p2', 'c5');
select is(pg_temp.enc('c5'), '121000.00|100000.00|3.00|98500.00', 'la copia con una línea manual: mismo total de referencia y mismo neto');
select is(pg_temp.lin('c5', 1), '48500.00|3.00|50000.00|false', 'la línea de catálogo de la copia recibe el tramo');
select is(pg_temp.lin('c5', 2), '500.00|-|-|true', 'la línea manual de la copia conserva su precio y no lleva marca ni precio de lista');

-- Los tramos cambian (el 3 % pasa a 4 %): la copia usa los vigentes y el original no se mueve (CA-PRE-25-4).
select pg_temp.tramos(100000, 4, 250000, 5);
select pg_temp.como('f1000000-0000-0000-0000-000000000002');
select pg_temp.copiar('p1', 'c2');
select is(pg_temp.enc('c2'), '121000.00|100000.00|4.00|96000.00', 'con los tramos cambiados la copia recalcula: rige el 4 % vigente');
select is(pg_temp.lin('c2', 1), '48000.00|4.00|50000.00|false', 'la línea de la copia cobra 48000 con el 4 %');
select is(pg_temp.enc('p1'), '121000.00|100000.00|3.00|97000.00', 'el original no cambió al editar los tramos (CA-PRE-25-4)');
select is(pg_temp.lin('p1', 1), '48500.00|3.00|50000.00|false', 'la línea del original tampoco');
select is(pg_temp.enc('c1'), '121000.00|100000.00|3.00|97000.00', 'la primera copia tampoco');
-- El snapshot de la copia es coherente con los tramos vigentes: su total de referencia y su tramo son los que hoy elegiría la tienda (RF-PRE-25-1).
reset role;
select is((select round(private.total_referencia_comprobante(pg_temp.id_de('c2')), 2)), 121000.00::numeric, 'el total de referencia de las líneas de la copia coincide con el guardado');
select is((select t.descuento_pct from private.tramo_descuento_total('a1000000-0000-0000-0000-000000000001', 121000) t), 4::numeric,
  'y el tramo vigente para ese total es el 4 % que la copia guardó');
-- Una factura nacida de la copia conserva su precio y se confirma sin rechazo de precios (sale de la guarda por su origen).
select pg_temp.como('f1000000-0000-0000-0000-000000000002');
select public.aceptar_presupuesto(pg_temp.id_de('c2'));
insert into comps (clave, id) values ('f2', (public.facturar_presupuesto(pg_temp.id_de('c2'))).id);
select is(pg_temp.lin('f2', 1), '48000.00|4.00|50000.00|false', 'la factura nacida de la copia conserva el precio y la marca del 4 %');
select lives_ok(format($$select public.confirmar_comprobante(%L)$$, pg_temp.id_de('f2')), 'la factura nacida de la copia se confirma sin PT412');

-- Tienda apagada: copia sin tramo y sin snapshot (D10).
select pg_temp.config(false);
select pg_temp.como('f1000000-0000-0000-0000-000000000002');
select pg_temp.copiar('p1', 'c3');
select is(pg_temp.enc('c3'), '-|-|-|100000.00', 'con la tienda apagada la copia no lleva total ni tramo y cobra el precio de lista');
select is(pg_temp.lin('c3', 1), '50000.00|-|-|false', 'y la línea copiada no lleva marca ni precio de lista');
select pg_temp.config(true);

-- Bandera apagada: idéntico.
select pg_temp.bandera(false);
select pg_temp.como('f1000000-0000-0000-0000-000000000002');
select pg_temp.copiar('p1', 'c4');
select is(pg_temp.enc('c4'), '-|-|-|100000.00', 'con la bandera apagada la copia no lleva total ni tramo (CA-PRE-25-4)');
select is(pg_temp.lin('c4', 1), '50000.00|-|-|false', 'y la línea copiada cobra el precio de lista');
select pg_temp.bandera(true);

-- ============================================================================
-- Facturar conserva sin recalcular (CA-PRE-25-2)
-- ============================================================================

select pg_temp.como('f1000000-0000-0000-0000-000000000002');
select public.aceptar_presupuesto(pg_temp.id_de('p1'));
-- Los tramos vigentes dirían 4 %: la factura conserva el 3 % del presupuesto.
insert into comps (clave, id) values ('f1', (public.facturar_presupuesto(pg_temp.id_de('p1'))).id);
select is(pg_temp.enc('f1'), '121000.00|100000.00|3.00|97000.00', 'la factura conserva el total, el tramo y el neto del presupuesto aunque los tramos cambiaron');
select is(pg_temp.lin('f1', 1), '48500.00|3.00|50000.00|false', 'la línea facturada conserva el precio y la marca');

-- Se borran todos los tramos: nada de lo guardado se mueve (CA-PRE-25-4).
select pg_temp.tramos(null, null);
select pg_temp.como('f1000000-0000-0000-0000-000000000002');
select is((public.obtener_comprobante(pg_temp.id_de('f1')) ->> 'total_tramo_pct')::numeric, 3::numeric, 'sin tramos cargados la factura sigue mostrando su 3 %');
select is((public.obtener_comprobante(pg_temp.id_de('f1')) -> 'lineas' -> 0 ->> 'total_descuento_pct')::numeric, 3::numeric, 'y la marca de su línea');
select is((public.obtener_comprobante(pg_temp.id_de('f1')) -> 'lineas' -> 0 ->> 'precio_lista_unitario')::numeric, 50000::numeric, 'y el precio de lista de su línea');
select is(pg_temp.enc('p1'), '121000.00|100000.00|3.00|97000.00', 'el presupuesto tampoco cambió con los tramos borrados');
select is(pg_temp.enc('c2'), '121000.00|100000.00|4.00|96000.00', 'ni la copia hecha con el 4 %');

-- ============================================================================
-- Nota de crédito al precio cobrado, con la misma marca y sin frase (CA-PRE-25-3)
-- ============================================================================

-- Tramos nuevos y más generosos (9 %): la nota no vuelve a elegir tramo.
select pg_temp.tramos(100000, 9);
select pg_temp.como('f1000000-0000-0000-0000-000000000002');
select public.confirmar_comprobante(pg_temp.id_de('f1'));
select pg_temp.como('f1000000-0000-0000-0000-000000000001');
-- Devolución parcial: 1 de las 2 unidades.
insert into comps (clave, id) values ('n1', (public.emitir_nota_credito(pg_temp.id_de('f1'), 'devolucion_productos',
  jsonb_build_array(jsonb_build_object('linea_id',
    (select l.id from dominio.comprobantes_venta_lineas l where l.comprobante_id = pg_temp.id_de('f1') and l.orden = 1), 'cantidad', 1)), null)).id);
select is(pg_temp.enc('n1'), '-|-|-|48500.00', 'la nota parcial acredita 48500 sin IVA y su encabezado no lleva total ni tramo (sin frase)');
select is(pg_temp.lin('n1', 1), '48500.00|3.00|50000.00|false', 'la línea de la nota devuelve al precio cobrado con la misma marca, sin elegir el 9 % vigente');
select is((public.obtener_comprobante(pg_temp.id_de('n1')) -> 'lineas' -> 0 ->> 'total_descuento_pct')::numeric, 3::numeric, 'obtener_comprobante de la nota devuelve la marca de la línea');
select is(public.obtener_comprobante(pg_temp.id_de('n1')) ->> 'total_tramo_pct', null::text, 'y el encabezado de la nota devuelve el tramo nulo (no hay frase)');
select is(public.obtener_comprobante(pg_temp.id_de('n1')) ->> 'total_referencia_con_iva', null::text, 'y el total de referencia nulo');
-- Devolución del resto: cierra la línea con la misma marca.
insert into comps (clave, id) values ('n2', (public.emitir_nota_credito(pg_temp.id_de('f1'), 'devolucion_productos',
  jsonb_build_array(jsonb_build_object('linea_id',
    (select l.id from dominio.comprobantes_venta_lineas l where l.comprobante_id = pg_temp.id_de('f1') and l.orden = 1), 'cantidad', 1)), null)).id);
select is(pg_temp.enc('n2'), '-|-|-|48500.00', 'la nota que cierra la línea acredita el resto exacto (48500) y tampoco lleva frase');
select is(pg_temp.lin('n2', 1), '48500.00|3.00|50000.00|false', 'y conserva el precio cobrado y la marca');
select is(pg_temp.enc('f1'), '121000.00|100000.00|3.00|97000.00', 'emitir las notas no tocó la factura');

-- Ninguna nota de crédito guarda el snapshot del total en su encabezado.
reset role;
select is((select count(*)::int from dominio.comprobantes_venta
            where tipo = 'nota_credito' and (total_referencia_con_iva is not null or total_tramo_desde is not null or total_tramo_pct is not null)),
  0, 'ninguna nota de crédito guarda el total ni el tramo en su encabezado (D10)');

-- La bandera sigue como la dejó el último bloque: este test la fija, no la migración (D38).
select pg_temp.bandera(false);
select is((select activa from public.banderas_plataforma where clave = 'descuento_total'), false, 'la bandera queda apagada');

select * from finish();
rollback;
