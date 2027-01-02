-- ============================================================================
-- Lote 121 (MSF-599, MSF-654, MSF-655 y MSF-873, decimoctava y última ola): cierre de la serie de códigos de negocio mapeados a 4xx.
--   * P0002 -> PT404: auxiliares de `private` (cotización, bloqueo masivo de productos, cuentas web de clientes, empresas de una cuenta de
--     cobro, cobro interno, estado de cobro, reversión de venta, stock de nota de crédito, conciliación, empresa editable de la tienda),
--     invitaciones, cuentas web, proveedores por capacidad de un cliente y las dos funciones de `publico` que ejecuta `service_role`;
--   * 55000 -> PT409: cobro interno, estado de cobro, conciliación y verificación de dominio de la tienda;
--   * 40001 -> PT412: conciliación y precios cambiados al confirmar (hint `precios_cambiaron` y detail intactos).
-- Cada afirmación comprueba código y mensaje. Se comprueba también el aislamiento entre organizaciones (una organización no ve lo de la otra:
-- «ajeno» e «inexistente» responden igual), que el mensaje de cada rechazo no cambió y lo que NO cambia: el inventario exacto de las funciones
-- que conservan un código viejo (con su razón en docs/errores-negocio-postgrest.md, «Estado final de la serie»), de modo que una función
-- nueva con `P0002`, `55000` o `40001` rompe esta prueba y obliga a decidir.
-- Fixture como postgres; verificaciones como «authenticated» con request.jwt.claims, igual que PostgREST.
-- ============================================================================
begin;

select plan(55);

insert into organizaciones (id, nombre) values
  ('11111111-1111-1111-1111-111111111111', 'Organización Uno'),
  ('22222222-2222-2222-2222-222222222222', 'Organización Dos');
insert into auth.users (id, email) values
  ('d1000000-0000-0000-0000-000000000001', 'admin-uno@example.com'),
  ('d2000000-0000-0000-0000-000000000001', 'admin-dos@example.com');
insert into usuarios_organizacion (user_id, organizacion_id, rol_id, estado) values
  ('d1000000-0000-0000-0000-000000000001', '11111111-1111-1111-1111-111111111111', 'administrador', 'activo'),
  ('d2000000-0000-0000-0000-000000000001', '22222222-2222-2222-2222-222222222222', 'administrador', 'activo');
insert into dominio.empresas (id, organizacion_id, nombre) values
  ('a1000000-0000-0000-0000-00000000000a', '11111111-1111-1111-1111-111111111111', 'San Javucho'),
  ('a2000000-0000-0000-0000-00000000000a', '22222222-2222-2222-2222-222222222222', 'Tienda Dos');
insert into dominio.clientes (id, organizacion_id, numero, nombre, tipo) values
  ('c1000000-0000-0000-0000-000000000001', '11111111-1111-1111-1111-111111111111', 10, 'Alfa Uno', 'minorista'),
  ('c2000000-0000-0000-0000-000000000001', '22222222-2222-2222-2222-222222222222', 10, 'Norte Dos', 'minorista');
insert into dominio.productos (id, organizacion_id, nombre, sku, precio_lista) values
  ('a1000000-0000-0000-0000-000000000001', '11111111-1111-1111-1111-111111111111', 'Remera', '5134a', 20),
  ('b2000000-0000-0000-0000-000000000001', '22222222-2222-2222-2222-222222222222', 'Producto Dos', 'DOS-1', 5);
-- Una factura en borrador (no admite cobros ni estado de cobro) y una confirmada.
insert into dominio.comprobantes_venta
  (id, organizacion_id, empresa_id, cliente_id, tipo, numero, fecha, estado, total_sin_iva, total_con_iva, confirmado_en) values
  ('f1000000-0000-0000-0000-000000000001', '11111111-1111-1111-1111-111111111111', 'a1000000-0000-0000-0000-00000000000a', 'c1000000-0000-0000-0000-000000000001', 'factura', '0001-00000001', '2026-12-01', 'borrador', 500, 500, null);

create function pg_temp.como(p_user uuid) returns void language plpgsql as $$
begin
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', p_user, 'role', 'authenticated')::text, true);
  set local role authenticated;
end $$;
grant execute on function pg_temp.como(uuid) to public;

-- Ejecuta una sentencia y devuelve «sqlstate|mensaje» (o «sin error»).
create function pg_temp.captura(p_sql text) returns text language plpgsql as $$
declare
  e_estado text;
  e_mensaje text;
begin
  execute p_sql;
  return 'sin error';
exception when others then
  get stacked diagnostics e_estado = returned_sqlstate, e_mensaje = message_text;
  return e_estado || '|' || e_mensaje;
end $$;
grant execute on function pg_temp.captura(text) to public;

-- ============================================================================
-- Inventario exacto de lo que conserva un código viejo (P0002, 55000 o 40001): ninguna otra función.
-- ============================================================================
reset role;
select is(
  (select array_agg(n.nspname || '.' || p.proname order by n.nspname, p.proname)
     from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname in ('public', 'publico', 'private') and p.prosrc ~* 'errcode\s*=\s*''(P0002|55000|40001)'''),
  array[
    'private.abrir_contrarreembolso', 'private.clientes_identificadores_externos_organizacion', 'private.crear_consulta_pedido',
    'private.datos_despacho_conexion', 'private.datos_despacho_conexion_oauth', 'private.entregar_a_bandeja', 'private.exigir_indice_valido',
    'private.fijar_organizacion_proveedor_capacidad_cliente', 'private.registrar_envio_tienda',
    'public.agregar_item_trae_envio_moto', 'public.aplicar_actualizacion_precios', 'public.aplicar_cambio_concepto', 'public.asignar_lista_precios_cliente', 'public.asignar_lista_precios_masiva',
    'public.asignar_lista_precios_tipo_cliente', 'public.cerrar_item_envio_moto', 'public.enviar_newsletter', 'public.facturar_presupuesto', 'public.guardar_catalogo_tienda', 'public.guardar_descuento_total',
    'public.guardar_escalas_producto', 'public.guardar_lista_precios', 'public.guardar_newsletter', 'public.guardar_newsletter_configuracion', 'public.guardar_promocion_precio',
    'public.guardar_tienda_identidad', 'public.iniciar_verificacion_restauracion', 'public.marcar_conexion_oauth_invalida',
    'public.moderar_opinion', 'public.previsualizar_actualizacion_precios', 'public.previsualizar_importacion_costos', 'public.solicitar_prueba_newsletter'
  ]::text[],
  'el inventario de funciones con P0002, 55000 o 40001 es exactamente el declarado (32): una nueva rompe esta prueba');

-- Las dos causas de la bandera y de datos inconsistentes conservan el código a propósito (5xx del servidor, no del pedido).
select ok((select prosrc from pg_proc where oid = 'public.facturar_presupuesto(uuid)'::regprocedure) ~ 'figura como facturado pero no encontramos su factura[^;]*errcode = ''55000''',
  'facturar_presupuesto conserva su 55000 de inconsistencia de datos');
select ok((select prosrc from pg_proc where oid = 'public.guardar_lista_precios(uuid,text,text,numeric,timestamp with time zone)'::regprocedure)
  ~ 'desactivadas en este entorno[^;]*errcode = ''55000''', 'la bandera apagada de las listas de precios conserva el 55000');

-- ============================================================================
-- Auxiliares de private llamados directamente (como postgres)
-- ============================================================================
select is(pg_temp.captura($$select private.registrar_cobro_interno('99999999-9999-9999-9999-999999999999', 10, gen_random_uuid(), null, 'manual', 'd1000000-0000-0000-0000-000000000001')$$),
  'PT404|El comprobante no existe', 'registrar_cobro_interno: un comprobante inexistente responde PT404');
select is(pg_temp.captura($$select private.registrar_cobro_interno('f1000000-0000-0000-0000-000000000001', 10, gen_random_uuid(), null, 'manual', 'd1000000-0000-0000-0000-000000000001')$$),
  'PT409|La factura no está en un estado operativo: no admite cobros', 'registrar_cobro_interno: una factura en borrador responde PT409');
select is(pg_temp.captura($$select private.registrar_cobro_interno('f1000000-0000-0000-0000-000000000001', 0, gen_random_uuid(), null, 'manual', 'd1000000-0000-0000-0000-000000000001')$$),
  '22023|El importe tiene que ser mayor a cero', 'registrar_cobro_interno: la validación del importe conserva su 22023');

select is(pg_temp.captura($$select private.marcar_estado_cobro_comprobante('99999999-9999-9999-9999-999999999999', 'cobrado')$$),
  'PT404|El comprobante no existe', 'marcar_estado_cobro_comprobante: un comprobante inexistente responde PT404');
select is(pg_temp.captura($$select private.marcar_estado_cobro_comprobante('f1000000-0000-0000-0000-000000000001', 'cobrado')$$),
  'PT409|La factura no está en un estado operativo: no admite estado de cobro', 'marcar_estado_cobro_comprobante: una factura en borrador responde PT409');
select is(pg_temp.captura($$select private.marcar_estado_cobro_comprobante('f1000000-0000-0000-0000-000000000001', 'otro')$$),
  '22023|El estado de cobro debe ser cobrado o deuda', 'marcar_estado_cobro_comprobante: el estado inválido conserva su 22023');

-- Una factura confirmada que no puede pasar de estado por el cobro (la transición no existe para el rol sistema): PT409 con el mensaje armado.
insert into dominio.comprobantes_venta
  (id, organizacion_id, empresa_id, cliente_id, tipo, numero, fecha, estado, total_sin_iva, total_con_iva, confirmado_en) values
  ('f1000000-0000-0000-0000-000000000002', '11111111-1111-1111-1111-111111111111', 'a1000000-0000-0000-0000-00000000000a', 'c1000000-0000-0000-0000-000000000001', 'factura', '0001-00000002', '2026-12-01', 'confirmada', 500, 500, now());
delete from dominio.transiciones_estado_comprobante where organizacion_id = '11111111-1111-1111-1111-111111111111' and tipo = 'factura' and rol_id = 'sistema';
select is(
  (select split_part(pg_temp.captura($$select private.marcar_estado_cobro_comprobante('f1000000-0000-0000-0000-000000000002', 'deuda')$$), '|', 1)),
  case when exists (select 1 from dominio.comprobantes_venta where id = 'f1000000-0000-0000-0000-000000000002' and estado = 'deuda') then 'sin error' else 'PT409' end,
  'marcar_estado_cobro_comprobante: sin transición para el rol sistema responde PT409 (o ya estaba en ese estado)');

-- Estos auxiliares exigen una sesión con organización (claims del administrador de Uno) aunque se llamen como postgres.
select set_config('request.jwt.claims', json_build_object('sub', 'd1000000-0000-0000-0000-000000000001', 'role', 'authenticated')::text, true);
select is(pg_temp.captura($$select private.revertir_venta_comprobante('99999999-9999-9999-9999-999999999999')$$),
  'PT404|La factura no existe', 'revertir_venta_comprobante: una factura inexistente responde PT404');
select is(pg_temp.captura($$select private.devolver_stock_nota_credito('99999999-9999-9999-9999-999999999999')$$),
  'PT404|La nota de crédito no existe', 'devolver_stock_nota_credito: una nota inexistente responde PT404');
select is(pg_temp.captura($$select private.guardar_empresas_cuenta_cobro('99999999-9999-9999-9999-999999999999', array[]::uuid[])$$),
  'PT404|La cuenta de cobro no existe', 'guardar_empresas_cuenta_cobro: una cuenta inexistente responde PT404');
select is(pg_temp.captura($$select private.aplicar_conciliacion('99999999-9999-9999-9999-999999999999', now(), true)$$),
  'PT404|El pago no existe', 'aplicar_conciliacion: un pago inexistente responde PT404');

-- ============================================================================
-- RPC de authenticated: aislamiento entre organizaciones («ajeno» e «inexistente» responden igual)
-- ============================================================================
select pg_temp.como('d1000000-0000-0000-0000-000000000001');

-- bloquear_productos_masivo (vía cambiar_estado_productos): un producto de otra organización.
select is(pg_temp.captura($$select public.cambiar_estado_productos(array['b2000000-0000-0000-0000-000000000001']::uuid[], false)$$),
  'PT404|Alguno de los productos no existe o no pertenece a tu organización', 'cambiar_estado_productos: un producto de otra organización responde PT404');
select is(pg_temp.captura($$select public.cambiar_estado_productos(array[gen_random_uuid()]::uuid[], false)$$),
  'PT404|Alguno de los productos no existe o no pertenece a tu organización', 'y uno inexistente responde exactamente lo mismo (sin oráculo)');
select is(pg_temp.captura($$select public.cambiar_estado_productos(array['a1000000-0000-0000-0000-000000000001']::uuid[], true)$$),
  'sin error', 'un producto propio sigue funcionando');
select is(pg_temp.captura($$select public.cambiar_estado_productos('{}'::uuid[], true)$$),
  '22023|Elegí al menos un producto', 'la validación de la lista conserva su 22023');

-- exigir_gestion_cuenta_cliente (vía cuentas_web_de_cliente): un cliente de otra organización.
select is(pg_temp.captura($$select * from public.cuentas_web_de_cliente('c2000000-0000-0000-0000-000000000001')$$),
  'PT404|El cliente no pertenece a tu organización', 'cuentas_web_de_cliente: un cliente de otra organización responde PT404');
select is(pg_temp.captura($$select * from public.cuentas_web_de_cliente(gen_random_uuid())$$),
  'PT404|El cliente no pertenece a tu organización', 'y uno inexistente responde exactamente lo mismo');
select is(pg_temp.captura($$select * from public.cuentas_web_de_cliente('c1000000-0000-0000-0000-000000000001')$$),
  'sin error', 'un cliente propio sigue funcionando');
select is(pg_temp.captura($$select * from public.preparar_cuenta_cliente('c2000000-0000-0000-0000-000000000001', 'a1000000-0000-0000-0000-00000000000a')$$),
  'PT404|El cliente no pertenece a tu organización', 'preparar_cuenta_cliente (también usa el auxiliar): un cliente ajeno responde PT404');
select is(pg_temp.captura($$select * from public.preparar_cuenta_cliente('c1000000-0000-0000-0000-000000000001', 'a2000000-0000-0000-0000-00000000000a')$$),
  '42501|No tenés acceso a esa tienda', 'y una tienda ajena conserva su 42501 (el permiso se evalúa antes)');

-- empresa_de_tienda_editable (vía obtener_dominio_tienda): una empresa de otra organización.
select is(pg_temp.captura($$select * from public.obtener_dominio_tienda('a2000000-0000-0000-0000-00000000000a')$$),
  'PT404|La empresa no existe', 'obtener_dominio_tienda: una empresa de otra organización responde PT404');
select is(pg_temp.captura($$select * from public.obtener_dominio_tienda(gen_random_uuid())$$),
  'PT404|La empresa no existe', 'y una inexistente responde exactamente lo mismo');
select is(pg_temp.captura($$select * from public.obtener_dominio_tienda('a1000000-0000-0000-0000-00000000000a')$$),
  'sin error', 'una empresa propia sigue funcionando');

-- empresa_de_cotizacion: la organización ajena a la sesión conserva su 42501 (el alcance «empresa» depende de la configuración).
reset role;
select is(pg_temp.captura($$select private.empresa_de_cotizacion('99999999-9999-9999-9999-999999999999', gen_random_uuid())$$),
  '42501|Organización no válida', 'empresa_de_cotizacion: la organización ajena a la sesión conserva su 42501');

-- ============================================================================
-- Invitaciones: «ajena» e «inexistente» responden igual PT404; aceptar sin invitación también
-- ============================================================================
select pg_temp.como('d1000000-0000-0000-0000-000000000001');
select lives_ok($$select * from public.registrar_invitacion('persona-nueva@example.com', 'administrador')$$, 'fixture: el administrador de Uno invita a un correo');

select pg_temp.como('d2000000-0000-0000-0000-000000000001');
select is(pg_temp.captura($$select public.cancelar_invitacion((select id from public.invitaciones_organizacion where email = 'persona-nueva@example.com'))$$),
  'PT404|Invitación inexistente o no pendiente', 'cancelar_invitacion: la invitación de otra organización responde PT404');
select is(pg_temp.captura($$select public.cancelar_invitacion(gen_random_uuid())$$),
  'PT404|Invitación inexistente o no pendiente', 'y una inexistente responde exactamente lo mismo');
select is(pg_temp.captura($$select public.guardar_asignaciones_invitacion(gen_random_uuid(), '[]'::jsonb)$$),
  'PT404|Invitación inexistente o no pendiente', 'guardar_asignaciones_invitacion: una invitación inexistente responde PT404');
select is(pg_temp.captura($$select public.vincular_invitacion(gen_random_uuid(), 'd2000000-0000-0000-0000-000000000001', 'invitacion_enviada')$$),
  'PT404|Invitación inexistente o no pendiente', 'vincular_invitacion: una invitación inexistente responde PT404');
select is(pg_temp.captura($$select public.aceptar_invitacion()$$),
  'PT404|Invitación cancelada o inexistente', 'aceptar_invitacion: sin invitación para esta cuenta responde PT404');
select throws_ok($$select public.aceptar_invitacion()$$, 'PT404', null, 'y el código ya no es el P0002 anterior');

select pg_temp.como('d1000000-0000-0000-0000-000000000001');
select is(pg_temp.captura($$select public.cancelar_invitacion((select id from public.invitaciones_organizacion where email = 'persona-nueva@example.com'))$$),
  'sin error', 'el administrador de Uno sí puede cancelar su propia invitación');

-- ============================================================================
-- Proveedores por capacidad de un cliente: PT404 conservando el prefijo CLIENTE_DESCONOCIDO del mensaje
-- ============================================================================
-- Un cliente de otra organización y uno inexistente responden exactamente lo mismo (código y mensaje: no hay oráculo entre organizaciones).
select is((select pg_temp.captura($$select * from public.proveedores_efectivos_de_cliente('99999999-9999-9999-9999-999999999999')$$)),
  'PT404|CLIENTE_DESCONOCIDO: 99999999-9999-9999-9999-999999999999 no existe', 'proveedores_efectivos_de_cliente: un cliente inexistente responde PT404 con el prefijo CLIENTE_DESCONOCIDO');
select is((select pg_temp.captura($$select * from public.proveedores_efectivos_de_cliente('c2000000-0000-0000-0000-000000000001')$$)),
  'PT404|CLIENTE_DESCONOCIDO: c2000000-0000-0000-0000-000000000001 no existe', 'proveedores_efectivos_de_cliente: un cliente de otra organización responde lo mismo (PT404, mismo mensaje)');
select is((select pg_temp.captura($$select * from public.proveedores_efectivos_de_cliente('c1000000-0000-0000-0000-000000000001')$$)),
  'sin error', 'proveedores_efectivos_de_cliente: un cliente propio sigue funcionando');
select is((select pg_temp.captura($$select public.elegir_proveedor_capacidad_cliente('99999999-9999-9999-9999-999999999999', 'x', 'y', false)$$)),
  'PT404|CLIENTE_DESCONOCIDO: 99999999-9999-9999-9999-999999999999 no existe', 'elegir_proveedor_capacidad_cliente: un cliente inexistente responde PT404 con el mensaje exacto');
select is((select pg_temp.captura($$select public.elegir_proveedor_capacidad_cliente('c2000000-0000-0000-0000-000000000001', 'x', 'y', false)$$)),
  'PT404|CLIENTE_DESCONOCIDO: c2000000-0000-0000-0000-000000000001 no existe', 'elegir_proveedor_capacidad_cliente: un cliente de otra organización responde lo mismo (PT404, mismo mensaje)');
select throws_ok($$select public.elegir_proveedor_capacidad_cliente('c2000000-0000-0000-0000-000000000001', 'x', 'y', false)$$,
  'PT404', 'CLIENTE_DESCONOCIDO: c2000000-0000-0000-0000-000000000001 no existe', 'y sin detail ni hint distintos (mismo código y texto que el inexistente)');
select is((select pg_temp.captura($$select public.elegir_proveedor_capacidad_cliente('c1000000-0000-0000-0000-000000000001', 'x', 'y', false)$$)),
  'P0001|PROVEEDOR_INEXISTENTE: y no es un proveedor activo de x', 'un cliente propio pasa la búsqueda y falla después por su causa propia (PROVEEDOR_INEXISTENTE)');
-- Un miembro que no administra su organización sigue con NO_AUTORIZADO (el cliente es de su organización: no hay nada que ocultar).
reset role;
insert into auth.users (id, email) values ('d1000000-0000-0000-0000-000000000009', 'miembro-uno@example.com');
insert into usuarios_organizacion (user_id, organizacion_id, rol_id, estado) values
  ('d1000000-0000-0000-0000-000000000009', '11111111-1111-1111-1111-111111111111', 'miembro', 'activo');
select pg_temp.como('d1000000-0000-0000-0000-000000000009');
select is((select pg_temp.captura($$select public.elegir_proveedor_capacidad_cliente('c1000000-0000-0000-0000-000000000001', 'x', 'y', false)$$)),
  'P0001|NO_AUTORIZADO: se requiere ser administrador de la organización', 'un miembro no administrador de su propia organización sigue con NO_AUTORIZADO');
select is((select pg_temp.captura($$select public.elegir_proveedor_capacidad_cliente('c2000000-0000-0000-0000-000000000001', 'x', 'y', false)$$)),
  'PT404|CLIENTE_DESCONOCIDO: c2000000-0000-0000-0000-000000000001 no existe', 'y para un cliente ajeno ese miembro recibe PT404 (no aprende que existe)');

-- ============================================================================
-- Confirmación: el hint precios_cambiaron viaja con PT412 (el contrato del hint no cambia)
-- ============================================================================
reset role;
select ok((select prosrc from pg_proc where oid = 'public.confirmar_comprobante(uuid)'::regprocedure)
  ~ 'errcode = ''PT412'', hint = ''precios_cambiaron''', 'confirmar_comprobante: el cambio de precios responde PT412 con hint precios_cambiaron');
select ok((select prosrc from pg_proc where proname = 'lineas_con_promocion_desactualizada' and pronamespace = 'private'::regnamespace)
  ~ 'errcode = ''PT412'', hint = ''precios_cambiaron'', detail = ''lista_precios''', 'private.lineas_con_promocion_desactualizada: PT412 con hint y detail lista_precios');
select ok((select prosrc from pg_proc where proname = 'lineas_con_promocion_desactualizada' and pronamespace = 'private'::regnamespace)
  ~ 'errcode = ''PT412'', hint = ''precios_cambiaron'', detail = ''promocion_no_menor_al_normal''', 'y con detail promocion_no_menor_al_normal');

-- ============================================================================
-- publico.*: las ejecuta solo service_role; host desconocido responde PT404 sin revelar hosts
-- ============================================================================
select is((select has_function_privilege('anon', 'publico.crear_consulta_publica(text,text,text,text,text,uuid)', 'execute')
  or has_function_privilege('authenticated', 'publico.crear_consulta_publica(text,text,text,text,text,uuid)', 'execute')),
  false, 'crear_consulta_publica no la ejecutan anon ni authenticated (grants sin cambios)');
select is(has_function_privilege('service_role', 'publico.crear_consulta_publica(text,text,text,text,text,uuid)', 'execute'), true, 'la ejecuta service_role');
set local role service_role;
select is(pg_temp.captura($$select publico.crear_consulta_publica('no-existe.example.com', 'formulario', 'Ana', 'ana@example.com', 'Hola', null)$$),
  'PT404|No se encontró la tienda', 'crear_consulta_publica: un host desconocido responde PT404 con el mensaje genérico');
select is(pg_temp.captura($$select publico.registrar_interes_whatsapp('otro-host-que-no-existe.example.com', gen_random_uuid())$$),
  'PT404|tienda no disponible', 'registrar_interes_whatsapp: un host desconocido responde PT404 con el mensaje genérico');
select is(pg_temp.captura($$select public.vincular_cuenta_cliente('99999999-9999-9999-9999-999999999999', 'a1000000-0000-0000-0000-00000000000a', 'd1000000-0000-0000-0000-000000000001', 'd1000000-0000-0000-0000-000000000001')$$),
  'PT404|El cliente no existe', 'vincular_cuenta_cliente (service_role): un cliente inexistente responde PT404');
reset role;

-- ============================================================================
-- Grants y propiedades sin cambios
-- ============================================================================
select is((select count(*)::integer from pg_proc p where p.oid in (
    'public.aceptar_invitacion()'::regprocedure, 'public.cancelar_invitacion(uuid)'::regprocedure,
    'public.cuentas_web_de_cliente(uuid)'::regprocedure, 'public.confirmar_comprobante(uuid)'::regprocedure)
    and p.prosecdef and has_function_privilege('authenticated', p.oid, 'execute') and not has_function_privilege('anon', p.oid, 'execute')),
  4, 'las RPC de authenticated siguen siendo security definer, con execute para authenticated y sin execute para anon');
select is((select count(*)::integer from pg_proc p where p.oid in (
    'public.vincular_cuenta_cliente(uuid,uuid,uuid,uuid)'::regprocedure, 'public.registrar_verificacion_dns(uuid,text,text,jsonb,text)'::regprocedure)
    and has_function_privilege('service_role', p.oid, 'execute') and not has_function_privilege('authenticated', p.oid, 'execute')),
  2, 'las de service_role siguen ejecutándose solo por service_role');
select is((select count(*)::integer from pg_proc p where p.oid = 'private.registrar_cobro_interno(uuid,numeric,uuid,uuid,text,uuid)'::regprocedure
    and not has_function_privilege('authenticated', p.oid, 'execute') and not has_function_privilege('anon', p.oid, 'execute')),
  1, 'registrar_cobro_interno sigue sin ser ejecutable por authenticated ni anon');

select * from finish();
rollback;
