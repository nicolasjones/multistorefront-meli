-- F-PRE-18a (MSF-1073, épica MSF-1070, FR-011): los conteos de «precios que cambian» son exactos. Un producto en USD cuyo proveedor tiene su
-- propio dólar no se mueve cuando cambia el General y no cuenta: `precios_usd_por_empresa`, la vista previa de la cotización, la del cambio de
-- alcance y los números que devuelven `confirmar_cotizacion` y `cambiar_alcance_cotizacion`.
begin;

select plan(13);

insert into organizaciones (id, nombre) values ('11111111-1111-1111-1111-111111111111', 'Organización Uno');
insert into auth.users (id, email) values
  ('d1000000-0000-0000-0000-000000000001', 'administrador@example.com'),
  ('d1000000-0000-0000-0000-000000000002', 'operador@example.com');
insert into usuarios_organizacion (user_id, organizacion_id, rol_id) values
  ('d1000000-0000-0000-0000-000000000001', '11111111-1111-1111-1111-111111111111', 'administrador'),
  ('d1000000-0000-0000-0000-000000000002', '11111111-1111-1111-1111-111111111111', 'operador');
-- El operador no tiene la sección de dólares: su precio tiene que ser igual al del administrador.
insert into public.permisos_rol (organizacion_id, rol_id, seccion, nivel) values
  ('11111111-1111-1111-1111-111111111111', 'operador', 'cotizacion_dolar', 'ninguno')
on conflict (organizacion_id, rol_id, seccion) do update set nivel = 'ninguno';

insert into dominio.empresas (id, organizacion_id, nombre) values
  ('e1000000-0000-0000-0000-000000000001', '11111111-1111-1111-1111-111111111111', 'Tienda Uno');
insert into dominio.precios_empresa (empresa_id, organizacion_id, base, ajuste_pct, mostrar_con_iva) values
  ('e1000000-0000-0000-0000-000000000001', '11111111-1111-1111-1111-111111111111', 'central', 0, false);

-- General 1000; tipo Blue 1500 para el Proveedor Blue.
insert into dominio.cotizacion_inicial (organizacion_id, valor) values ('11111111-1111-1111-1111-111111111111', 1000);
insert into dominio.proveedores (id, organizacion_id, razon_social, cuit) values
  ('b1000000-0000-0000-0000-000000000001', '11111111-1111-1111-1111-111111111111', 'Proveedor Blue', '20123456786');
insert into dominio.tipos_dolar (id, organizacion_id, nombre, valor) values
  ('f1000000-0000-0000-0000-000000000001', '11111111-1111-1111-1111-111111111111', 'Blue', 1500);
insert into dominio.proveedor_moneda_dolar (proveedor_id, organizacion_id, moneda_costo, dolar_modo, tipo_dolar_id) values
  ('b1000000-0000-0000-0000-000000000001', '11111111-1111-1111-1111-111111111111', 'USD', 'tipo', 'f1000000-0000-0000-0000-000000000001');

-- A: USD 10 costo 4, proveedor con Blue · D: USD 10 costo 4, sin proveedor.
insert into dominio.productos (id, organizacion_id, nombre, sku, moneda, precio_lista, proveedor_id) values
  ('a1000000-0000-0000-0000-00000000000a', '11111111-1111-1111-1111-111111111111', 'Producto A', 'A', 'USD', 10, 'b1000000-0000-0000-0000-000000000001'),
  ('a1000000-0000-0000-0000-00000000000d', '11111111-1111-1111-1111-111111111111', 'Producto D', 'D', 'USD', 10, null);
insert into dominio.producto_costos (producto_id, organizacion_id, costo) values
  ('a1000000-0000-0000-0000-00000000000a', '11111111-1111-1111-1111-111111111111', 4),
  ('a1000000-0000-0000-0000-00000000000d', '11111111-1111-1111-1111-111111111111', 4);
insert into dominio.producto_empresa (producto_id, empresa_id, organizacion_id) values
  ('a1000000-0000-0000-0000-00000000000a', 'e1000000-0000-0000-0000-000000000001', '11111111-1111-1111-1111-111111111111'),
  ('a1000000-0000-0000-0000-00000000000d', 'e1000000-0000-0000-0000-000000000001', '11111111-1111-1111-1111-111111111111')
on conflict do nothing;
insert into dominio.existencias (producto_id, organizacion_id, cantidad, reservado) values
  ('a1000000-0000-0000-0000-00000000000a', '11111111-1111-1111-1111-111111111111', 5, 0),
  ('a1000000-0000-0000-0000-00000000000d', '11111111-1111-1111-1111-111111111111', 5, 0)
on conflict (producto_id) do update set cantidad = excluded.cantidad;

create function pg_temp.como(p_user uuid) returns void language plpgsql as $$
begin
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', p_user, 'role', 'authenticated')::text, true);
  set local role authenticated;
end $$;

-- Las pruebas de `private.precios_usd_por_empresa` corren como el dueño (`authenticated` no la ejecuta) pero con la sesión (claims) de la
-- persona: `dolares_proveedores()` se acota a la organización de la sesión.
-- Dos productos en USD activos: A (proveedor con el tipo Blue) y D (sin proveedor). Solo D depende del General.
select pg_temp.como('d1000000-0000-0000-0000-000000000001');
reset role;
select is((select precios from private.precios_usd_por_empresa('11111111-1111-1111-1111-111111111111') where empresa_id = 'e1000000-0000-0000-0000-000000000001'), 1, 'precios_usd_por_empresa cuenta solo el producto que usa el General (A usa el dólar de su proveedor)');
select pg_temp.como('d1000000-0000-0000-0000-000000000002');
reset role;
select is((select precios from private.precios_usd_por_empresa('11111111-1111-1111-1111-111111111111') where empresa_id = 'e1000000-0000-0000-0000-000000000001'), 1, 'precios_usd_por_empresa un operador sin la sección cotizacion_dolar obtiene el mismo conteo (la cuenta no depende de la RLS)');


select pg_temp.como('d1000000-0000-0000-0000-000000000001');

-- Vista previa de la cotización pendiente (alcance sistema).
select lives_ok($$select public.cargar_cotizacion(1100)$$, 'cargar 1.100');
select is((select (e ->> 'precios')::int from jsonb_array_elements(public.previsualizar_cotizacion() -> 'empresas') e), 1, 'previsualizar_cotizacion: 1 precio depende del General');
select lives_ok($$select public.descartar_cotizacion()$$, 'descartar la pendiente');

-- Con un precio propio en USD sobre el producto del proveedor: usa el dólar del proveedor, tampoco cuenta; un propio en USD sobre un
-- producto en pesos usa el General y sí cuenta.
reset role;
insert into dominio.productos (id, organizacion_id, nombre, sku, moneda, precio_lista, proveedor_id) values
  ('a1000000-0000-0000-0000-00000000000f', '11111111-1111-1111-1111-111111111111', 'Producto F en pesos', 'F', 'ARS', 500, 'b1000000-0000-0000-0000-000000000001');
insert into dominio.producto_empresa (producto_id, empresa_id, organizacion_id) values
  ('a1000000-0000-0000-0000-00000000000f', 'e1000000-0000-0000-0000-000000000001', '11111111-1111-1111-1111-111111111111') on conflict do nothing;
insert into dominio.precios_propios_empresa (producto_id, empresa_id, organizacion_id, moneda, importe) values
  ('a1000000-0000-0000-0000-00000000000a', 'e1000000-0000-0000-0000-000000000001', '11111111-1111-1111-1111-111111111111', 'USD', 20),
  ('a1000000-0000-0000-0000-00000000000f', 'e1000000-0000-0000-0000-000000000001', '11111111-1111-1111-1111-111111111111', 'USD', 3);
select pg_temp.como('d1000000-0000-0000-0000-000000000001');
reset role;
select is((select precios from private.precios_usd_por_empresa('11111111-1111-1111-1111-111111111111') where empresa_id = 'e1000000-0000-0000-0000-000000000001'), 2, 'un precio propio en USD del producto del proveedor no cuenta; uno sobre un producto en pesos sí (D y F)');
reset role;
delete from dominio.precios_propios_empresa where producto_id in ('a1000000-0000-0000-0000-00000000000a', 'a1000000-0000-0000-0000-00000000000f');
select pg_temp.como('d1000000-0000-0000-0000-000000000001');

-- Cambio de alcance: sistema -> empresa -> sistema con la empresa en un General propio distinto.
select is((select (public.previsualizar_cambio_alcance('empresa') #>> '{empresas,0,precios_que_cambian}')::int), 0, 'sistema→empresa: cada empresa arranca con la vigente, no cambia ninguno');
select lives_ok($$select public.cambiar_alcance_cotizacion('empresa', true)$$, 'cambiar a una cotización por empresa');
select lives_ok($$select public.cargar_cotizacion(1050, 'e1000000-0000-0000-0000-000000000001')$$, 'cargar 1.050 para la empresa');
select is((select (public.confirmar_cotizacion('e1000000-0000-0000-0000-000000000001') ->> 'precios_recalculados')::int), 1, 'confirmar: recalcula solo el precio que usa el General (el de A usa el dólar de su proveedor)');
select is((select (public.previsualizar_cambio_alcance('sistema') #>> '{empresas,0,precios_que_cambian}')::int), 1, 'empresa→sistema: cambia 1 precio (D), no 2');
select is((select (public.cambiar_alcance_cotizacion('sistema', true) ->> 'precios_afectados')::int), 1, 'volver a sistema: 1 precio afectado');
-- `private.precio_final_publico` no la ejecuta `authenticated`: se prueba como el dueño.
reset role;
select is(private.precio_final_publico('a1000000-0000-0000-0000-00000000000a', 'e1000000-0000-0000-0000-000000000001'), 15000::numeric, 'y el precio de A no se movió con ninguno de los cambios del General (sigue con el tipo Blue 1.500)');

select * from finish();
rollback;
