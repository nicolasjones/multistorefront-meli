-- Lote 121 (MSF-599, MSF-654, MSF-655 y MSF-873; décimo octava y última ola de la convención de códigos de negocio mapeados a 4xx): cierre de
-- la serie. Inventario real de lo que quedaba con `P0002`, `40001` y `55000` según la última definición vigente de cada función (consulta a
-- `pg_proc` sobre una base con todas las migraciones aplicadas) y migración de todo lo que alcanza PostgREST sin una razón técnica para
-- conservar el código. Veinticuatro funciones dejan de contestar HTTP 500:
--   * `P0002` a `PT404` (HTTP 404): private.empresa_de_cotizacion, private.bloquear_productos_masivo, private.exigir_gestion_cuenta_cliente,
--     private.guardar_empresas_cuenta_cobro, private.registrar_cobro_interno, private.marcar_estado_cobro_comprobante,
--     private.revertir_venta_comprobante, private.devolver_stock_nota_credito, private.aplicar_conciliacion,
--     private.empresa_de_tienda_editable, public.aceptar_invitacion, public.cancelar_invitacion, public.vincular_invitacion,
--     public.guardar_asignaciones_invitacion, public.vincular_cuenta_cliente, public.cuentas_web_de_cliente,
--     public.proveedores_efectivos_de_cliente, public.elegir_proveedor_capacidad_cliente (siguen con el prefijo `CLIENTE_DESCONOCIDO:` en el
--     mensaje; además buscan el cliente solo dentro de lo que la sesión puede ver: uno de otra organización y uno inexistente responden el
--     mismo PT404 y el mismo mensaje, y el `NO_AUTORIZADO` que distinguía al ajeno solo queda para un miembro no administrador de su propia
--     organización; es el único cambio de lógica de esta migración, sin consumidores en el repositorio), publico.crear_consulta_publica y publico.registrar_interes_whatsapp (las ejecuta solo `service_role`; el mensaje no cambia, así
--     que no revelan qué hosts existen);
--   * `55000` a `PT409` (HTTP 409): private.registrar_cobro_interno, private.marcar_estado_cobro_comprobante, private.aplicar_conciliacion
--     (el comprobante o el pago no admiten la acción), public.preparar_verificacion_tienda (`demasiado_pronto`) y
--     public.registrar_verificacion_dns (`verificacion_obsoleta`);
--   * `40001` a `PT412` (HTTP 412): private.aplicar_conciliacion (el pago cambió), public.confirmar_comprobante y
--     private.lineas_con_promocion_desactualizada (los precios cambiaron: se conservan el `hint = 'precios_cambiaron'` y el `detail`, que son
--     los que distinguen esta causa del conflicto de edición).
--
-- Consumidores por código, actualizados en el mismo cambio para aceptar el código anterior y el nuevo (la migración y el despliegue no son
-- simultáneos): la página de definir contraseña (`aceptar_invitacion`), las Edge Functions `invitar-miembro`, `invitar-cliente` y
-- `verificar-dominio-tienda` (el de `P0002`; `demasiado_pronto` se distingue por el mensaje y no cambia), `lib/ventas/pagos.ts` y el aviso de
-- precios cambiados de la confirmación (`lib/ventasConfirmacion.ts`). Se verificó con `grep` en `apps/web/src`, `supabase/functions`,
-- `workers` e `infra/kestra`. Ningún auxiliar migrado lo atrapa otra función de SQL por código (solo hay `exception when sqlstate 'P0001'`).
--
-- Se dejan con el código anterior, con su razón técnica, en docs/errores-negocio-postgrest.md («Estado final de la serie»): los `55000` de
-- bandera apagada (la función existe pero el entorno no ofrece la funcionalidad: no es un error del pedido) y el de inconsistencia de datos de
-- `facturar_presupuesto` (falla del servidor); `private.abrir_contrarreembolso` (nadie la llama ni la ejecuta ningún rol);
-- `private.exigir_indice_valido` y `private.datos_despacho_conexion[_oauth]` e `iniciar_verificacion_restauracion` (operación y Kestra por
-- JDBC, sin acceso de ningún rol de la API); los disparadores de `clientes_identificadores_externos` y `proveedor_capacidad_cliente` (las
-- tablas son de solo lectura para `authenticated`); `guardar_catalogo_tienda` y `guardar_tienda_identidad` (sin acceso de la API: solo las
-- llama `publicar_tienda`); `marcar_conexion_oauth_invalida` (la llama un backend externo con `service_role` y no hay consumidor en el
-- repositorio para actualizar); y los auxiliares de las funciones de `publico` llamables por `anon` (`registrar_envio_tienda`,
-- `crear_consulta_pedido`, `entregar_a_bandeja`: el error se atrapa dentro de la función pública con `exception when others` y nunca llega a
-- PostgREST).
--
-- Cada función parte de su definición VIGENTE (la última migración que la define) y solo cambia el errcode (salvo la búsqueda del cliente de las dos de proveedores por capacidad, descripta arriba) (y, donde el comentario nombraba
-- el código viejo, el comentario); firma, `security definer`, `search_path`, volatilidad y grants no cambian (`create or replace` conserva
-- privilegios; no hay drop, grant ni revoke).
--
-- Migración aditiva (create or replace), idempotente.
--
-- Reversión: volver a aplicar, en una migración nueva, la definición vigente anterior de cada función (en el cuerpo, `PT404` vuelve a
-- `P0002`, `PT409` a `55000` y `PT412` a `40001`, solo en las líneas que esta migración cambia) y restaurar los comentarios previos de las
-- seis funciones comentadas que nombraban el código (los de la última migración anterior que los fijó). Definiciones vigentes anteriores (las
-- migraciones ya aplicadas no se editan):
--   empresa_de_cotizacion: 20270213100004; bloquear_productos_masivo: 20270215400000; exigir_gestion_cuenta_cliente: 20261211100100;
--   guardar_empresas_cuenta_cobro: 20261022120500; registrar_cobro_interno: 20270432000000; marcar_estado_cobro_comprobante: 20261212100800;
--   revertir_venta_comprobante: 20270201200129; devolver_stock_nota_credito: 20270201200129; aplicar_conciliacion: 20270507180100;
--   empresa_de_tienda_editable: 20270205110000; lineas_con_promocion_desactualizada: 20270507220000; aceptar_invitacion: 20261016160100;
--   cancelar_invitacion: 20261013190001; vincular_invitacion: 20261013200001; guardar_asignaciones_invitacion: 20261016160100;
--   vincular_cuenta_cliente: 20261211100100; cuentas_web_de_cliente: 20261211100100; preparar_verificacion_tienda: 20270323100100;
--   registrar_verificacion_dns: 20270205110000; confirmar_comprobante: 20270507440000; proveedores_efectivos_de_cliente: 20261005120000;
--   elegir_proveedor_capacidad_cliente: 20261005120000; crear_consulta_publica: 20261205100100; registrar_interes_whatsapp: 20261214100100.

-- private.empresa_de_cotizacion
CREATE OR REPLACE FUNCTION private.empresa_de_cotizacion(p_organizacion uuid, p_empresa uuid)
 RETURNS uuid
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_alcance text;
begin
  -- Definer con grant a authenticated: solo opera sobre la organización de la sesión (sin oráculo entre organizaciones).
  if p_organizacion is distinct from (select private.organizacion_id()) then
    raise exception 'Organización no válida' using errcode = '42501';
  end if;
  select k.alcance into v_alcance from private.cotizacion_config(p_organizacion) k;
  if v_alcance <> 'empresa' then
    return null;
  end if;
  if p_empresa is null then
    raise exception 'Elegí la empresa de la cotización' using errcode = '22023';
  end if;
  if not exists (select 1 from dominio.empresas e where e.id = p_empresa and e.organizacion_id = p_organizacion) then
    raise exception 'La empresa no existe en tu organización' using errcode = 'PT404';
  end if;
  return p_empresa;
end;
$function$;

comment on function private.empresa_de_cotizacion(uuid,uuid) is
  'F-PRE-06: empresa de una operación de cotización (nula con alcance «sistema»; con «empresa» exige una de la organización: 22023 si falta, PT404 si es ajena).';

-- private.bloquear_productos_masivo
CREATE OR REPLACE FUNCTION private.bloquear_productos_masivo(p_ids uuid[], p_org uuid)
 RETURNS uuid[]
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare
  v_ids uuid[];
  v_bloqueados uuid[];
begin
  if p_ids is null or cardinality(p_ids) = 0 then
    raise exception 'Elegí al menos un producto' using errcode = '22023';
  end if;
  -- El tope se mide sobre lo recibido, antes de quitar los repetidos.
  if cardinality(p_ids) > 100 then
    raise exception 'Se pueden editar hasta 100 productos a la vez' using errcode = '22023';
  end if;
  if exists (select 1 from unnest(p_ids) as x(id) where x.id is null) then
    raise exception 'La lista de productos tiene valores vacíos' using errcode = '22023';
  end if;
  select array_agg(distinct x.id order by x.id) into v_ids from unnest(p_ids) as x(id);

  select coalesce(array_agg(l.id order by l.id), '{}'::uuid[]) into v_bloqueados
    from (
      select p.id from dominio.productos p
       where p.id = any (v_ids) and p.organizacion_id = p_org
       order by p.id
       for update
    ) l;
  if cardinality(v_bloqueados) <> cardinality(v_ids) then
    raise exception 'Alguno de los productos no existe o no pertenece a tu organización' using errcode = 'PT404';
  end if;
  return v_ids;
end;
$function$;

-- private.exigir_gestion_cuenta_cliente
CREATE OR REPLACE FUNCTION private.exigir_gestion_cuenta_cliente(p_cliente uuid, p_empresa uuid)
 RETURNS uuid
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_org uuid := (select private.organizacion_id());
begin
  if v_org is null or (select private.nivel_seccion('clientes')) <> 'edicion' then
    raise exception 'No tenés permiso para gestionar cuentas web de clientes' using errcode = '42501';
  end if;
  -- Alcance sobre la tienda: solo las empresas a las que accede el operador.
  if p_empresa is null or not exists (select 1 from private.empresas_accesibles() a(id) where a.id = p_empresa) then
    raise exception 'No tenés acceso a esa tienda' using errcode = '42501';
  end if;
  if p_cliente is null or not exists (
    select 1 from dominio.clientes c where c.id = p_cliente and c.organizacion_id = v_org
  ) then
    raise exception 'El cliente no pertenece a tu organización' using errcode = 'PT404';
  end if;
  return v_org;
end;
$function$;

-- private.guardar_empresas_cuenta_cobro
CREATE OR REPLACE FUNCTION private.guardar_empresas_cuenta_cobro(p_cuenta_id uuid, p_empresa_ids uuid[])
 RETURNS boolean
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_org uuid := (select private.organizacion_id());
  v_nuevas uuid[];
  v_actuales uuid[];
begin
  if v_org is null or not (select private.es_administrador_de(v_org)) then
    raise exception 'Tu rol no puede habilitar cuentas de cobro por empresa' using errcode = '42501';
  end if;
  if not exists (
    select 1 from dominio.cuentas_cobro c where c.id = p_cuenta_id and c.organizacion_id = v_org
  ) then
    raise exception 'La cuenta de cobro no existe' using errcode = 'PT404';
  end if;

  -- Sin nulos y todas las empresas de la organización.
  if exists (
    select 1
      from unnest(coalesce(p_empresa_ids, '{}'::uuid[])) as x(empresa_id)
     where x.empresa_id is null
        or not exists (
          select 1 from dominio.empresas e
          where e.id = x.empresa_id and e.organizacion_id = v_org
        )
  ) then
    raise exception 'Alguna de las empresas no pertenece a tu organización' using errcode = '42501';
  end if;

  select coalesce(array_agg(distinct x.empresa_id order by x.empresa_id), '{}'::uuid[])
    into v_nuevas
    from unnest(coalesce(p_empresa_ids, '{}'::uuid[])) as x(empresa_id);
  select coalesce(array_agg(ce.empresa_id order by ce.empresa_id), '{}'::uuid[])
    into v_actuales
    from dominio.cuentas_cobro_empresas ce
   where ce.cuenta_id = p_cuenta_id;

  if v_nuevas = v_actuales then
    return false;
  end if;

  delete from dominio.cuentas_cobro_empresas ce where ce.cuenta_id = p_cuenta_id;
  insert into dominio.cuentas_cobro_empresas (cuenta_id, empresa_id, organizacion_id)
  select p_cuenta_id, e, v_org from unnest(v_nuevas) as e;
  return true;
end;
$function$;

-- private.registrar_cobro_interno
CREATE OR REPLACE FUNCTION private.registrar_cobro_interno(p_comprobante_id uuid, p_importe numeric, p_forma_pago_id uuid, p_cuenta_cobro_id uuid, p_origen text, p_actor uuid)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_c dominio.comprobantes_venta;
  v_saldo record;
  v_forma dominio.formas_pago;
  v_cobro_id uuid;
  v_nombre text;
  v_cuenta text;
  v_detalle text;
begin
  -- ── Validaciones del pedido (FR-003) ───────────────────────────────────────
  if p_actor is null then
    raise exception 'El cobro necesita un actor: no se puede registrar sin saber quién lo hizo'
      using errcode = '22023';
  end if;

  if p_importe is null then
    raise exception 'El importe es obligatorio' using errcode = '22023';
  end if;

  if p_importe <= 0 then
    raise exception 'El importe tiene que ser mayor a cero' using errcode = '22023';
  end if;

  if round(p_importe, 2) <> p_importe then
    raise exception 'El importe puede tener hasta dos decimales' using errcode = '22023';
  end if;

  if p_forma_pago_id is null then
    raise exception 'La forma de pago es obligatoria' using errcode = '22023';
  end if;

  if p_origen is null then
    p_origen := 'manual';
  end if;
  if p_origen not in ('manual', 'contrarreembolso') then
    raise exception 'El origen del cobro no es válido' using errcode = '22023';
  end if;

  -- ── El comprobante, con bloqueo de fila (FR-003) ──────────────────────────
  select * into v_c
    from dominio.comprobantes_venta c
   where c.id = p_comprobante_id
     for update;
  if not found then
    raise exception 'El comprobante no existe' using errcode = 'PT404';
  end if;

  if v_c.tipo <> 'factura' then
    raise exception 'Solo las facturas admiten cobros' using errcode = '22023';
  end if;

  if v_c.empresa_id is null then
    raise exception 'La factura no tiene empresa: no admite cobros' using errcode = '22023';
  end if;

  if v_c.estado in ('borrador', 'anulada') then
    raise exception 'La factura no está en un estado operativo: no admite cobros'
      using errcode = 'PT409';
  end if;

  -- El actor tiene que tener acceso a la empresa de la factura: es la defensa ante cualquier
  -- vía de escritura (la RPC `registrar_cobro` además exige la acción `registrar_cobro`).
  if not exists (
    select 1 from public.usuarios_organizacion u
     where u.user_id = p_actor
       and u.organizacion_id = v_c.organizacion_id
       and u.estado = 'activo'
       and (u.rol_id = 'administrador' or exists (
         select 1 from public.usuarios_empresas ue
          where ue.user_id = u.user_id and ue.empresa_id = v_c.empresa_id))
  ) then
    raise exception 'El actor no tiene acceso a la empresa de la factura' using errcode = '42501';
  end if;

  -- ── La forma de pago, de la misma empresa ──────────────────────────────────
  select * into v_forma
    from dominio.formas_pago f
   where f.id = p_forma_pago_id
     and f.organizacion_id = v_c.organizacion_id
     and f.empresa_id = v_c.empresa_id;
  if not found then
    raise exception 'La forma de pago no es de la empresa de la factura' using errcode = '22023';
  end if;

  -- ── El tope: el importe no puede superar el saldo (FR-003) ────────────────
  select * into v_saldo from private.saldo_comprobante(p_comprobante_id);
  if p_importe > v_saldo.saldo then
    raise exception 'El importe supera el saldo pendiente: el saldo es % y el importe es %',
      v_saldo.saldo, p_importe
      using errcode = 'P0001';
  end if;

  -- ── Quién registra (foto del nombre: el historial sobrevive a la cuenta) ───
  select coalesce(nullif(btrim(concat_ws(' ', pr.nombre, pr.apellido)), ''), u.email::text)
    into v_nombre
    from auth.users u
    left join public.perfiles_usuario pr on pr.user_id = u.id
   where u.id = p_actor;
  if v_nombre is null then
    raise exception 'El usuario que registra el cobro no existe' using errcode = '22023';
  end if;

  -- ── El cobro (FR-001) ─────────────────────────────────────────────────────
  insert into dominio.cobros_comprobante (
    organizacion_id, empresa_id, comprobante_id, importe, forma_pago_id, cuenta_cobro_id,
    origen, registrado_por, registrado_por_nombre
  )
  values (
    v_c.organizacion_id, v_c.empresa_id, v_c.id, p_importe, v_forma.id, p_cuenta_cobro_id,
    p_origen, p_actor, v_nombre
  )
  returning id into v_cobro_id;

  -- ── Cobrado o Deuda (FR-004, FR-005) ───────────────────────────────────────
  select * into v_saldo from private.saldo_comprobante(p_comprobante_id);
  if v_saldo.saldo = 0 then
    perform private.marcar_estado_cobro_comprobante(p_comprobante_id, 'cobrado');
  elsif v_forma.genera_deuda then
    perform private.marcar_estado_cobro_comprobante(p_comprobante_id, 'deuda');
  end if;

  -- ── El evento (FR-006) ────────────────────────────────────────────────────
  v_cuenta := null;
  if p_cuenta_cobro_id is not null then
    select c.nombre into v_cuenta from dominio.cuentas_cobro c where c.id = p_cuenta_cobro_id;
  end if;

  -- La moneda del importe es la del comprobante: hoy no tiene columna de moneda (sus importes son
  -- pesos, F-PRE-03), así que es ARS. El día que la tenga, se lee de ahí y no de una constante.
  if v_cuenta is null then
    v_detalle := format('Cobro de ARS %s por %s en la factura %s', p_importe, v_forma.nombre, v_c.numero);
  else
    v_detalle := format('Cobro de ARS %s por %s en la cuenta %s de la factura %s',
      p_importe, v_forma.nombre, v_cuenta, v_c.numero);
  end if;

  perform private.insertar_actividad(
    v_c.organizacion_id,
    p_actor,
    'comprobante.cobro_registrado',
    v_detalle,
    v_c.empresa_id
  );

  return v_cobro_id;
end;
$function$;

-- private.marcar_estado_cobro_comprobante
CREATE OR REPLACE FUNCTION private.marcar_estado_cobro_comprobante(p_id uuid, p_estado text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_c dominio.comprobantes_venta;
begin
  if p_estado is null or p_estado not in ('cobrado', 'deuda') then
    raise exception 'El estado de cobro debe ser cobrado o deuda' using errcode = '22023';
  end if;

  select * into v_c from dominio.comprobantes_venta c where c.id = p_id for update;
  if not found or v_c.empresa_id is null then
    raise exception 'El comprobante no existe' using errcode = 'PT404';
  end if;
  if v_c.tipo <> 'factura' then
    raise exception 'Solo las facturas tienen estado de cobro' using errcode = '22023';
  end if;
  if v_c.estado in ('borrador', 'anulada') then
    raise exception 'La factura no está en un estado operativo: no admite estado de cobro' using errcode = 'PT409';
  end if;
  if v_c.estado = p_estado then
    return;
  end if;
  if not exists (
    select 1 from dominio.transiciones_estado_comprobante t
     where t.organizacion_id = v_c.organizacion_id and t.tipo = v_c.tipo
       and t.estado_desde = v_c.estado and t.estado_hasta = p_estado and t.rol_id = 'sistema'
  ) then
    raise exception 'La factura no puede pasar de % a % por el cobro',
      private.etiqueta_estado_comprobante(v_c.estado), private.etiqueta_estado_comprobante(p_estado)
      using errcode = 'PT409';
  end if;

  update dominio.comprobantes_venta
     set estado = p_estado,
         updated_at = clock_timestamp()
   where id = v_c.id;

  perform private.insertar_actividad(
    v_c.organizacion_id,
    null,
    'comprobante.estado_cambiado',
    format('Estado: %s → %s en la factura %s',
      private.etiqueta_estado_comprobante(v_c.estado), private.etiqueta_estado_comprobante(p_estado), v_c.numero),
    v_c.empresa_id
  );
end;
$function$;

-- private.revertir_venta_comprobante
CREATE OR REPLACE FUNCTION private.revertir_venta_comprobante(p_id uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_org uuid := (select private.organizacion_id());
  v_actor uuid := (select auth.uid());
  v_c dominio.comprobantes_venta;
  v_linea record;
  v_reserva dominio.reservas_stock;
  v_motivo uuid;
  v_nombre_actor text;
  v_saldo integer;
begin
  if v_org is null or v_actor is null then
    raise exception 'Necesitás una sesión con organización para revertir una venta' using errcode = '42501';
  end if;

  select * into v_c
    from dominio.comprobantes_venta c
   where c.id = p_id and c.organizacion_id = v_org
   for update;
  if not found or v_c.tipo <> 'factura' then
    raise exception 'La factura no existe' using errcode = 'PT404';
  end if;
  -- Idempotente: una factura ya anulada no se revierte dos veces.
  if v_c.anulado_en is not null then
    return;
  end if;

  v_motivo := private.motivo_sistema_movimiento(v_org, 'Anulación de factura', 'entrada');
  v_nombre_actor := private.nombre_actor_stock(v_actor);

  for v_linea in
    select l.orden, l.producto_id, l.deposito_id, l.cantidad, l.a_pedido
      from dominio.comprobantes_venta_lineas l
     where l.comprobante_id = v_c.id and l.organizacion_id = v_org and not l.sin_stock
     order by l.producto_id, l.deposito_id, l.orden
  loop
    v_reserva := null;
    if v_linea.a_pedido then
      -- Mismo orden de bloqueos que liberar_reserva: primero el producto, después la reserva.
      perform 1 from dominio.existencias e
       where e.producto_id = v_linea.producto_id and e.organizacion_id = v_org
       for update;
      select r.* into v_reserva
        from dominio.reservas_stock r
       where r.organizacion_id = v_org
         and r.referencia = 'comprobante:' || v_c.id || ':linea:' || v_linea.orden
       for update;
      -- Sin reserva, o ya liberada: la línea no movió stock que devolver.
      if not found or v_reserva.estado = 'liberada' then
        continue;
      end if;
    end if;

    if v_linea.a_pedido and v_reserva.estado = 'activa' then
      -- «A pedido» vigente: se libera el reservado; la cantidad no cambia.
      perform private.aplicar_movimiento_deposito(v_org, v_reserva.producto_id, v_reserva.deposito_id, 0, -v_reserva.cantidad, false);
      update dominio.reservas_stock
         set estado = 'liberada', resuelto_en = now(), updated_at = now()
       where id = v_reserva.id;
    else
      -- Salida de la confirmación (o reserva ya descontada por la entrega): vuelve al MISMO depósito.
      v_saldo := private.aplicar_movimiento_deposito(v_org, v_linea.producto_id, v_linea.deposito_id, v_linea.cantidad, 0, true);
      insert into dominio.movimientos_stock
        (organizacion_id, producto_id, tipo, cantidad, diferencia, saldo, motivo_id, nota, fecha,
         actor_id, actor_nombre, deposito_id)
      values
        (v_org, v_linea.producto_id, 'entrada', v_linea.cantidad, v_linea.cantidad, v_saldo, v_motivo,
         left('Anulación de la factura ' || v_c.numero, 500), current_date, v_actor, v_nombre_actor, v_linea.deposito_id);
    end if;
  end loop;
end;
$function$;

-- private.devolver_stock_nota_credito
CREATE OR REPLACE FUNCTION private.devolver_stock_nota_credito(p_nota_id uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_org uuid := (select private.organizacion_id());
  v_actor uuid := (select auth.uid());
  v_n dominio.comprobantes_venta;
  v_origen dominio.comprobantes_venta;
  v_linea record;
  v_motivo uuid;
  v_nombre_actor text;
  v_saldo integer;
begin
  if v_org is null or v_actor is null then
    raise exception 'Necesitás una sesión con organización para devolver stock' using errcode = '42501';
  end if;
  select * into v_n
    from dominio.comprobantes_venta c
   where c.id = p_nota_id and c.organizacion_id = v_org and c.tipo = 'nota_credito';
  if not found then
    raise exception 'La nota de crédito no existe' using errcode = 'PT404';
  end if;
  -- Sin mercadería de vuelta no hay stock que tocar.
  if v_n.nc_tipo <> 'devolucion_productos' then
    return;
  end if;
  select * into v_origen
    from dominio.comprobantes_venta c
   where c.id = v_n.comprobante_origen_id and c.organizacion_id = v_org;

  v_motivo := private.motivo_sistema_movimiento(v_org, 'Devolución de cliente', 'entrada');
  v_nombre_actor := private.nombre_actor_stock(v_actor);

  for v_linea in
    select l.orden, l.producto_id, l.deposito_id, l.cantidad, l.a_pedido
      from dominio.comprobantes_venta_lineas l
     where l.comprobante_id = v_n.id and l.organizacion_id = v_org and not l.sin_stock
     order by l.producto_id, l.deposito_id, l.orden
  loop
    if v_linea.a_pedido and not exists (
      select 1 from dominio.reservas_stock r
       where r.organizacion_id = v_org and r.estado = 'descontada'
         and r.referencia = 'comprobante:' || v_n.comprobante_origen_id || ':linea:' || v_linea.orden
    ) then
      continue;
    end if;

    v_saldo := private.aplicar_movimiento_deposito(v_org, v_linea.producto_id, v_linea.deposito_id, v_linea.cantidad, 0, true);
    insert into dominio.movimientos_stock
      (organizacion_id, producto_id, tipo, cantidad, diferencia, saldo, motivo_id, nota, fecha,
       actor_id, actor_nombre, deposito_id)
    values
      (v_org, v_linea.producto_id, 'entrada', v_linea.cantidad, v_linea.cantidad, v_saldo, v_motivo,
       left('Nota de crédito ' || v_n.numero || ' sobre la factura ' || v_origen.numero, 500), current_date,
       v_actor, v_nombre_actor, v_linea.deposito_id);
  end loop;
end;
$function$;

-- private.aplicar_conciliacion
CREATE OR REPLACE FUNCTION private.aplicar_conciliacion(p_id uuid, p_actualizado_en timestamp with time zone, p_conciliado boolean)
 RETURNS dominio.cobros_comprobante
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_org uuid := (select private.organizacion_id());
  v_actor uuid := (select auth.uid());
  v_cobro dominio.cobros_comprobante;
  v_nombre text;
  v_numero text;
  v_cuenta text;
  v_detalle text;
begin
  if v_org is null or v_actor is null then
    raise exception 'Necesitás una sesión con organización para conciliar pagos' using errcode = '42501';
  end if;

  -- ── El pago, con bloqueo de fila: serializa dos conciliaciones simultáneas ──
  select * into v_cobro
    from dominio.cobros_comprobante b
   where b.id = p_id and b.organizacion_id = v_org
     for update;
  if not found then
    raise exception 'El pago no existe' using errcode = 'PT404';
  end if;

  -- ── El permiso es el de la empresa del pago (FR-020) ──────────────────────
  if not (select private.puede_conciliar_pago_en_empresa(v_cobro.empresa_id)) then
    raise exception 'Tu rol no puede conciliar pagos en esta tienda' using errcode = '42501';
  end if;

  -- ── MSF-667: un contra-asiento o un cobro ya revertido no se concilia ──────
  if v_cobro.origen = 'reversion' then
    raise exception 'Este movimiento es una reversión de cobro: no se concilia contra el banco' using errcode = 'PT409';
  end if;
  if p_conciliado and exists (
    select 1 from dominio.cobros_comprobante r
     where r.revierte_cobro_id = v_cobro.id and r.organizacion_id = v_cobro.organizacion_id
  ) then
    raise exception 'Este cobro fue revertido: no se puede conciliar' using errcode = 'PT409';
  end if;

  -- ── Solo se concilia lo que tiene cuenta de cobro (FR-021) ───────────────
  if v_cobro.cuenta_cobro_id is null then
    raise exception 'Este cobro no tiene cuenta de cobro: no hay nada que conciliar contra el banco'
      using errcode = '22023';
  end if;

  -- ── Idempotente: si el pago ya está en el estado pedido, no hay nada que hacer ──
  if (v_cobro.aprobado_por is not null) = coalesce(p_conciliado, false) then
    return v_cobro;
  end if;

  -- ── Bloqueo optimista: el pago no cambió desde que la pantalla lo leyó ───
  if p_actualizado_en is null or p_actualizado_en <> v_cobro.actualizado_en then
    raise exception 'El pago fue modificado por otra persona' using errcode = 'PT412';
  end if;

  -- ── Quién aprueba (foto del nombre: el historial sobrevive a la cuenta) ───
  select coalesce(nullif(btrim(concat_ws(' ', pr.nombre, pr.apellido)), ''), u.email::text)
    into v_nombre
    from auth.users u
    left join public.perfiles_usuario pr on pr.user_id = u.id
   where u.id = v_actor;
  if v_nombre is null then
    raise exception 'El usuario que concilia el pago no existe' using errcode = '22023';
  end if;

  select c.numero into v_numero
    from dominio.comprobantes_venta c
   where c.id = v_cobro.comprobante_id;
  select cc.nombre into v_cuenta
    from dominio.cuentas_cobro cc
   where cc.id = v_cobro.cuenta_cobro_id;

  -- ── La aprobación o su reversión. No se toca el comprobante ni el saldo (FR-022) ─
  if p_conciliado then
    update dominio.cobros_comprobante
       set aprobado_por = v_actor,
           aprobado_por_nombre = v_nombre,
           aprobado_en = now(),
           actualizado_en = now()
     where id = v_cobro.id
    returning * into v_cobro;
  else
    update dominio.cobros_comprobante
       set aprobado_por = null,
           aprobado_por_nombre = null,
           aprobado_en = null,
           actualizado_en = now()
     where id = v_cobro.id
    returning * into v_cobro;
  end if;

  -- ── El evento (FR-022). Nunca con datos bancarios completos ───────────────
  if p_conciliado then
    v_detalle := format('Pago de %s conciliado en la cuenta %s de la factura %s',
      v_cobro.importe, coalesce(v_cuenta, 'sin cuenta'), coalesce(v_numero, 'sin número'));
  else
    v_detalle := format('Conciliación revertida del pago de %s en la cuenta %s de la factura %s',
      v_cobro.importe, coalesce(v_cuenta, 'sin cuenta'), coalesce(v_numero, 'sin número'));
  end if;

  perform private.insertar_actividad(
    v_cobro.organizacion_id,
    v_actor,
    case when p_conciliado then 'pago.conciliado' else 'pago.conciliacion_revertida' end,
    v_detalle,
    v_cobro.empresa_id
  );

  return v_cobro;
end;
$function$;

-- private.empresa_de_tienda_editable
CREATE OR REPLACE FUNCTION private.empresa_de_tienda_editable(p_empresa_id uuid)
 RETURNS uuid
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_org uuid := (select private.organizacion_id());
begin
  if v_org is null or (select private.nivel_seccion('empresas')) <> 'edicion' then
    raise exception 'sin_permiso' using errcode = '42501';
  end if;
  if not exists (select 1 from dominio.empresas e where e.id = p_empresa_id and e.organizacion_id = v_org) then
    raise exception 'La empresa no existe' using errcode = 'PT404';
  end if;
  return v_org;
end;
$function$;

-- private.lineas_con_promocion_desactualizada
CREATE OR REPLACE FUNCTION private.lineas_con_promocion_desactualizada(p_comprobante uuid, p_ahora timestamp with time zone DEFAULT now())
 RETURNS integer
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_c record;
  v_tipo_cliente text;
  v_descuento numeric := 0;
  v_promos boolean := private.bandera_activa('promociones_precio');
  v_lista_id uuid;
  v_lista_pct numeric;
  v_n integer;
  v_n_lista integer;
  v_n_sobre integer;
begin
  -- Facturar presupuesto: la factura que nace de un presupuesto aceptado conserva los precios del presupuesto (congelados).
  if exists (select 1 from dominio.comprobantes_venta f where f.id = p_comprobante and f.origen_presupuesto_id is not null) then
    return 0;
  end if;

  -- Con las dos banderas apagadas no hay nada que vigilar (idéntico al comportamiento anterior).
  if not v_promos and not private.bandera_activa('listas_precios') and not exists (
    select 1 from dominio.comprobantes_venta_lineas l where l.comprobante_id = p_comprobante and l.lista_precio_id is not null
  ) then
    return 0;
  end if;

  select c.organizacion_id, c.empresa_id, c.cliente_id into v_c
    from dominio.comprobantes_venta c
   where c.id = p_comprobante;
  if not found or v_c.empresa_id is null then
    return 0;
  end if;

  select cl.tipo, coalesce(cl.descuento, 0) into v_tipo_cliente, v_descuento
    from dominio.clientes cl
   where cl.id = v_c.cliente_id and cl.organizacion_id = v_c.organizacion_id;
  v_descuento := coalesce(v_descuento, 0);

  select ls.lista_id, ls.ajuste_pct into v_lista_id, v_lista_pct
    from private.lista_precios_cliente(v_c.cliente_id, v_c.organizacion_id) ls;

  with candidatas as materialized (
    select l.producto_id, l.cantidad, l.promocion_id, l.precio_unitario, l.lista_precio_id, l.lista_ajuste_pct,
           f.promocion_id as vigente_id
      from dominio.comprobantes_venta_lineas l
      left join lateral private.promocion_vigente_fila(l.producto_id, v_c.empresa_id, p_ahora) f on true
     where l.comprobante_id = p_comprobante
       and l.organizacion_id = v_c.organizacion_id
       and not l.precio_manual
       and not l.sin_stock
       and l.producto_id is not null
       and ((v_promos and (f.promocion_id is not null or l.promocion_id is not null))
            or (l.lista_precio_id is not null
                and (v_lista_id is null or l.lista_precio_id <> v_lista_id or l.lista_ajuste_pct <> v_lista_pct))
            or (l.lista_precio_id is null and v_lista_id is not null))
  )
  select count(*) filter (where v_promos and (p.promocion_id is distinct from c.promocion_id
                                              or (p.promocion_id is not null and abs(p.neto_unitario - c.precio_unitario) > 0.005)))::int,
         count(*) filter (where p.lista_precio_id is distinct from c.lista_precio_id
                            or p.lista_ajuste_pct is distinct from c.lista_ajuste_pct)::int,
         count(*) filter (where v_promos and c.promocion_id is not null and c.vigente_id = c.promocion_id
                            and p.promocion_id is null)::int
    into v_n, v_n_lista, v_n_sobre
    from candidatas c
   cross join lateral private.precio_linea_venta_calculo(
           c.producto_id, v_c.empresa_id, v_tipo_cliente, c.cantidad, v_descuento, p_ahora, true,
           case when v_lista_id is null then null else v_c.cliente_id end) p
   where p.neto_unitario is not null;

  if v_n_lista > 0 then
    raise exception 'Los precios cambiaron: la lista de precios del cliente ya no es la que se usó al guardar las líneas'
      using errcode = 'PT412', hint = 'precios_cambiaron', detail = 'lista_precios';
  end if;
  if v_n_sobre > 0 then
    raise exception 'Los precios cambiaron: el precio normal bajó y la promoción guardada ya no es menor'
      using errcode = 'PT412', hint = 'precios_cambiaron', detail = 'promocion_no_menor_al_normal';
  end if;
  return coalesce(v_n, 0);
end;
$function$;

comment on function private.lineas_con_promocion_desactualizada(uuid,timestamp with time zone) is
  'MSF-816: cuenta las líneas de un comprobante cuya promoción (o precio promocional) ya no es la que se cobraría ahora. Omite precio manual, sin_stock y líneas sin precio calculable; con la bandera promociones_precio apagada devuelve 0. La usa confirmar_comprobante. F-CLI-21: recalcula con la lista de precios del cliente del comprobante y también cuenta la línea cuyo snapshot de lista (id o porcentaje) ya no coincide con el motor. Hueco S7 cerrado: recalcula también la línea cuya promoción sigue vigente al mismo precio y rechaza (PT412, hint precios_cambiaron, detail promocion_no_menor_al_normal) si la promoción dejó de ser estrictamente menor al precio normal. Recalcula con precio_linea_venta_calculo (sin la compuerta de la sesión por línea).';

-- public.aceptar_invitacion
CREATE OR REPLACE FUNCTION public.aceptar_invitacion()
 RETURNS text
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_uid uuid := (select auth.uid());
  v_inv public.invitaciones_organizacion;
  v_rol text;
begin
  if v_uid is null then
    raise exception 'Sin sesión' using errcode = '42501';
  end if;
  select i.* into v_inv from public.invitaciones_organizacion i
  join auth.users u on u.id = i.auth_user_id and lower(u.email) = i.email
  where i.auth_user_id = v_uid and i.estado = 'pendiente' for update of i;
  if not found then
    -- Reintento: la cuenta ya aceptó esta invitación (la membresía existe) → mismo resultado.
    select m.rol_id into v_rol from public.usuarios_organizacion m
    join public.invitaciones_organizacion i
      on i.auth_user_id = m.user_id and i.organizacion_id = m.organizacion_id and i.estado = 'aceptada'
    where m.user_id = v_uid limit 1;
    if v_rol is not null then
      return v_rol;
    end if;
    raise exception 'Invitación cancelada o inexistente' using errcode = 'PT404';
  end if;
  if v_inv.vence_en <= now() then
    raise exception 'La invitación venció' using errcode = 'P0001';
  end if;
  if exists (select 1 from public.usuarios_organizacion where user_id = v_uid) then
    raise exception 'No se puede aceptar la invitación' using errcode = '23505';
  end if;
  insert into public.usuarios_organizacion (user_id, organizacion_id, rol_id)
  values (v_uid, v_inv.organizacion_id, v_inv.rol_id);
  -- F-ROL-07 (FR-017): las empresas y roles elegidos al invitar.
  -- Las empresas borradas o movidas entre invitar y aceptar se ignoran: no bloquean el alta.
  if v_inv.rol_id <> 'administrador' and jsonb_array_length(v_inv.asignaciones) > 0 then
    perform private.aplicar_asignaciones(v_uid, v_inv.organizacion_id, (
      select coalesce(jsonb_agg(a), '[]'::jsonb)
      from jsonb_array_elements(v_inv.asignaciones) a
      where exists (
        select 1 from dominio.empresas e
        where e.id = (a ->> 'empresa_id')::uuid and e.organizacion_id = v_inv.organizacion_id
      )
    ));
  end if;
  update public.invitaciones_organizacion set estado = 'aceptada', updated_at = now() where id = v_inv.id;
  insert into public.eventos_membresia (organizacion_id, actor_user_id, target_user_id, target_email, accion, rol_nuevo)
  values (v_inv.organizacion_id, v_uid, v_uid, v_inv.email, 'miembro_agregado', v_inv.rol_id);
  return v_inv.rol_id;
end;
$function$;

-- public.cancelar_invitacion
CREATE OR REPLACE FUNCTION public.cancelar_invitacion(p_invitacion_id uuid)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_org uuid;
  v_inv public.invitaciones_organizacion;
  v_borrar uuid;
begin
  select private.organizacion_id() into v_org;
  if v_org is null or not private.puede_gestionar_membresias(v_org) then
    raise exception 'No puede gestionar usuarios de esta organización' using errcode = '42501';
  end if;
  update public.invitaciones_organizacion set estado = 'cancelada', updated_at = now()
  where id = p_invitacion_id and organizacion_id = v_org and estado = 'pendiente'
  returning * into v_inv;
  if not found then
    raise exception 'Invitación inexistente o no pendiente' using errcode = 'PT404';
  end if;
  select u.id into v_borrar from auth.users u
  where u.id = v_inv.auth_user_id and u.invited_at is not null
    and not exists (select 1 from public.usuarios_organizacion m where m.user_id = u.id)
    and not exists (
      select 1 from public.invitaciones_organizacion o
      where o.auth_user_id = u.id and o.estado = 'pendiente' and o.id <> v_inv.id
    );
  insert into public.eventos_membresia (organizacion_id, actor_user_id, target_user_id, target_email, accion, rol_nuevo)
  values (v_org, (select auth.uid()), v_inv.auth_user_id, v_inv.email, 'invitacion_cancelada', v_inv.rol_id);
  return v_borrar;
end;
$function$;

-- public.vincular_invitacion
CREATE OR REPLACE FUNCTION public.vincular_invitacion(p_invitacion_id uuid, p_user_id uuid, p_accion text)
 RETURNS invitaciones_organizacion
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_org uuid;
  v_inv public.invitaciones_organizacion;
  v_cuenta auth.users;
begin
  if p_accion not in ('invitacion_enviada', 'invitacion_reenviada') then
    raise exception 'Acción inválida' using errcode = '22023';
  end if;
  select private.organizacion_id() into v_org;
  if v_org is null or not private.puede_gestionar_membresias(v_org) then
    raise exception 'No puede gestionar usuarios de esta organización' using errcode = '42501';
  end if;
  select * into v_inv from public.invitaciones_organizacion
  where id = p_invitacion_id and organizacion_id = v_org and estado = 'pendiente' for update;
  if not found then
    raise exception 'Invitación inexistente o no pendiente' using errcode = 'PT404';
  end if;
  select * into v_cuenta from auth.users where id = p_user_id and lower(email) = v_inv.email;
  if not found then
    raise exception 'La cuenta no corresponde al correo invitado' using errcode = '22023';
  end if;
  if exists (select 1 from public.usuarios_organizacion where user_id = p_user_id) then
    raise exception 'No se puede invitar a ese correo' using errcode = '23505';
  end if;
  -- Enviar o reenviar el enlace solo vincula la cuenta que Auth creó para invitar (`invited_at`):
  -- una cuenta registrada por su cuenta no queda atada a la invitación ni es candidata a borrarse.
  if v_cuenta.invited_at is null then
    raise exception 'La cuenta no fue creada por una invitación' using errcode = '22023';
  end if;

  update public.invitaciones_organizacion
    set auth_user_id = p_user_id, updated_at = now()
    where id = v_inv.id returning * into v_inv;
  insert into public.eventos_membresia (organizacion_id, actor_user_id, target_user_id, target_email, accion, rol_nuevo)
  values (v_org, (select auth.uid()), p_user_id, v_inv.email, p_accion, v_inv.rol_id);
  return v_inv;
end;
$function$;

-- public.guardar_asignaciones_invitacion
CREATE OR REPLACE FUNCTION public.guardar_asignaciones_invitacion(p_invitacion_id uuid, p_asignaciones jsonb)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_org uuid := (select private.organizacion_id());
  v_inv public.invitaciones_organizacion;
begin
  if v_org is null or not (select private.puede_gestionar_membresias(v_org)) then
    raise exception 'No puede gestionar usuarios de esta organización' using errcode = '42501';
  end if;
  select * into v_inv from public.invitaciones_organizacion i
  where i.id = p_invitacion_id and i.organizacion_id = v_org and i.estado = 'pendiente' for update;
  if not found then
    raise exception 'Invitación inexistente o no pendiente' using errcode = 'PT404';
  end if;
  if v_inv.rol_id = 'administrador' and jsonb_typeof(coalesce(p_asignaciones, 'null'::jsonb)) = 'array'
     and jsonb_array_length(p_asignaciones) > 0 then
    raise exception 'El Administrador accede a todas las empresas: no lleva asignaciones' using errcode = '22023';
  end if;
  perform 1 from private.validar_asignaciones(v_org, p_asignaciones);
  update public.invitaciones_organizacion
    set asignaciones = (
      select coalesce(jsonb_agg(jsonb_build_object('empresa_id', v.empresa_id, 'rol_id', v.rol_id)), '[]'::jsonb)
      from private.validar_asignaciones(v_org, p_asignaciones) v
    ), updated_at = now()
    where id = v_inv.id;
end;
$function$;

-- public.vincular_cuenta_cliente
CREATE OR REPLACE FUNCTION public.vincular_cuenta_cliente(p_cliente uuid, p_empresa uuid, p_auth_user uuid, p_actor uuid DEFAULT NULL::uuid)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_org uuid;
  v_id uuid;
begin
  select c.organizacion_id into v_org
    from dominio.clientes c
   where c.id = p_cliente and c.archivado_en is null;
  if v_org is null then
    raise exception 'El cliente no existe' using errcode = 'PT404';
  end if;

  if not exists (
    select 1 from public.clientes_empresas ce where ce.cliente_id = p_cliente and ce.empresa_id = p_empresa
  ) then
    raise exception 'El cliente no está habilitado en esa tienda' using errcode = '22023';
  end if;

  if p_auth_user is null or not exists (select 1 from auth.users u where u.id = p_auth_user) then
    raise exception 'El usuario de acceso no existe' using errcode = '22023';
  end if;

  -- D5: una persona no mezcla identidad de panel y de cliente.
  if exists (select 1 from public.usuarios_organizacion uo where uo.user_id = p_auth_user) then
    raise exception 'El correo ya pertenece a un usuario del panel' using errcode = '22023';
  end if;

  -- D1: un usuario de Auth por cliente, y un usuario no sirve a dos clientes.
  if exists (
    select 1 from public.cuentas_cliente cc
     where (cc.cliente_id = p_cliente and cc.auth_user_id <> p_auth_user)
        or (cc.auth_user_id = p_auth_user and cc.cliente_id <> p_cliente)
  ) then
    raise exception 'El usuario de acceso ya está vinculado a otro cliente' using errcode = '22023';
  end if;

  insert into public.cuentas_cliente (organizacion_id, cliente_id, empresa_id, auth_user_id, estado)
  values (v_org, p_cliente, p_empresa, p_auth_user, 'activa')
  on conflict (cliente_id, empresa_id) do nothing
  returning id into v_id;

  if v_id is null then
    -- Reintento: la cuenta ya existe y se conserva tal cual (no reactiva una suspendida ni duplica el evento).
    select cc.id into v_id from public.cuentas_cliente cc
     where cc.cliente_id = p_cliente and cc.empresa_id = p_empresa;
    return v_id;
  end if;

  perform private.registrar_actividad_cuenta_cliente(v_org, p_actor, p_cliente, p_empresa, 'creada');
  return v_id;
end;
$function$;

-- public.cuentas_web_de_cliente
CREATE OR REPLACE FUNCTION public.cuentas_web_de_cliente(p_cliente uuid)
 RETURNS TABLE(empresa_id uuid, estado text, correo text, ultimo_ingreso timestamp with time zone)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_org uuid := (select private.organizacion_id());
begin
  if v_org is null or (select private.nivel_seccion('clientes')) not in ('lectura', 'edicion') then
    raise exception 'No tenés permiso para ver las cuentas web de clientes' using errcode = '42501';
  end if;
  if p_cliente is null or not exists (
    select 1 from dominio.clientes c where c.id = p_cliente and c.organizacion_id = v_org
  ) then
    raise exception 'El cliente no pertenece a tu organización' using errcode = 'PT404';
  end if;

  return query
    select cc.empresa_id, cc.estado, c.correo, u.last_sign_in_at
      from public.cuentas_cliente cc
      join dominio.clientes c on c.id = cc.cliente_id
      left join auth.users u on u.id = cc.auth_user_id
     where cc.cliente_id = p_cliente
       and cc.organizacion_id = v_org
       and cc.empresa_id in (select a.id from private.empresas_accesibles() a(id))
     order by cc.created_at;
end;
$function$;

-- public.preparar_verificacion_tienda
CREATE OR REPLACE FUNCTION public.preparar_verificacion_tienda(p_empresa_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_org uuid := private.empresa_de_tienda_editable(p_empresa_id);
  v_t dominio.tiendas;
  v_p public.tienda_dns_plataforma;
begin
  select * into v_t from dominio.tiendas where empresa_id = p_empresa_id and organizacion_id = v_org;
  if not found then
    raise exception 'sin_dominio' using errcode = '22023';
  end if;
  select * into v_p from public.tienda_dns_plataforma limit 1;
  if not found then
    raise exception 'sin_dominio' using errcode = '22023';
  end if;
  -- MSF-797: la Edge Function abre una conexión TLS a esta IP; si la configuración no es una IPv4 pública
  -- (loopback, red privada, etc.) no se verifica nada ni se gasta el límite de 10 s.
  if not private.ip_publica_valida(v_p.ip_publica) then
    raise exception 'plataforma_no_configurada' using errcode = '22023';
  end if;

  -- Atómico: solo uno gana si llegan dos pedidos juntos.
  update dominio.tiendas
     set verificacion_solicitada_at = now(),
         verificacion_solicitada_por = (select auth.uid())
   where empresa_id = p_empresa_id
     and (verificacion_solicitada_at is null or verificacion_solicitada_at <= now() - interval '10 seconds');
  if not found then
    raise exception 'demasiado_pronto' using errcode = 'PT409';
  end if;

  return jsonb_build_object(
    'dominio', coalesce(v_t.dominio_pendiente, v_t.dominio),
    'redireccion', v_t.dominio_redireccion,
    'token', v_t.token_verificacion,
    'ip_publica', v_p.ip_publica,
    'cname_destino', v_p.cname_destino,
    'prefijo_txt', v_p.prefijo_txt
  );
end;
$function$;

comment on function public.preparar_verificacion_tienda(uuid) is
  'F-TDA-05: valida permiso, aplica el límite de una verificación cada 10 s por tienda y devuelve hostnames y valores esperados para la Edge Function. Errores: sin_permiso (42501), sin_dominio, demasiado_pronto (PT409).';

-- public.registrar_verificacion_dns
CREATE OR REPLACE FUNCTION public.registrar_verificacion_dns(p_empresa_id uuid, p_dominio text, p_redireccion text, p_resultados jsonb, p_certificado text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_t dominio.tiendas;
  v_item jsonb;
  v_tipo text;
  v_estado text;
  v_nombre text;
  v_valor text;
  v_verificado boolean;
  v_certificado text := coalesce(p_certificado, 'pendiente');
  v_empresa text;
begin
  if p_resultados is null or jsonb_typeof(p_resultados) <> 'array' then
    raise exception 'Los resultados deben ser una lista' using errcode = '22023';
  end if;
  if v_certificado not in ('pendiente', 'activo', 'error') then
    raise exception 'Estado de certificado inválido' using errcode = '22023';
  end if;

  select * into v_t from dominio.tiendas where empresa_id = p_empresa_id for update;
  if not found then
    raise exception 'sin_dominio' using errcode = '22023';
  end if;
  -- Una verificación solo vale si se pidió Y los hostnames comprobados son los guardados hoy: un
  -- resultado de un dominio anterior (que tardó en responder) no puede verificar uno nuevo.
  if v_t.verificacion_solicitada_at is null
     or p_dominio is distinct from coalesce(v_t.dominio_pendiente, v_t.dominio)
     or p_redireccion is distinct from v_t.dominio_redireccion then
    raise exception 'verificacion_obsoleta' using errcode = 'PT409';
  end if;

  for v_item in select * from jsonb_array_elements(p_resultados) loop
    v_tipo := v_item ->> 'tipo';
    v_estado := v_item ->> 'estado';
    v_nombre := left(coalesce(v_item ->> 'nombre', ''), 253);
    v_valor := left(v_item ->> 'valor_encontrado', 500);
    if v_tipo not in ('A', 'CNAME', 'TXT') or v_estado not in ('correcto', 'incorrecto', 'pendiente') or v_nombre = '' then
      raise exception 'Resultado de registro inválido' using errcode = '22023';
    end if;
    -- El CNAME solo existe si hay «Redirigir también».
    continue when v_tipo = 'CNAME' and v_t.dominio_redireccion is null;
    insert into dominio.tienda_registros_dns (empresa_id, organizacion_id, tipo, nombre, estado, valor_encontrado, comprobado_at)
    values (p_empresa_id, v_t.organizacion_id, v_tipo, v_nombre, v_estado, v_valor, now())
    on conflict (empresa_id, tipo) do update
      set nombre = excluded.nombre, estado = excluded.estado,
          valor_encontrado = excluded.valor_encontrado, comprobado_at = excluded.comprobado_at;
  end loop;

  -- FR-011: verificado = A y TXT correctos, y el CNAME si hay redirección.
  select
    count(*) filter (where tipo = 'A' and estado = 'correcto') = 1
    and count(*) filter (where tipo = 'TXT' and estado = 'correcto') = 1
    and (v_t.dominio_redireccion is null or count(*) filter (where tipo = 'CNAME' and estado = 'correcto') = 1)
    into v_verificado
    from dominio.tienda_registros_dns where empresa_id = p_empresa_id;

  -- FR-012: el certificado solo cuenta con el dominio verificado.
  if not v_verificado then
    v_certificado := 'pendiente';
  end if;

  update dominio.tiendas
     set ultima_verificacion_at = now(),
         dominio_verificado_at = case when v_verificado then coalesce(dominio_verificado_at, now()) end,
         certificado_estado = v_certificado,
         certificado_verificado_at = case when v_certificado = 'activo' then now() end
   where empresa_id = p_empresa_id;

  if v_verificado then
    select e.nombre into v_empresa from dominio.empresas e where e.id = p_empresa_id;
    -- FR-014: sin valores de registros.
    perform private.insertar_actividad(
      v_t.organizacion_id, v_t.verificacion_solicitada_por, 'tienda.dominio_verificado',
      format('Verificó el dominio de la tienda de «%s» (certificado: %s)', v_empresa, v_certificado),
      p_empresa_id
    );
  end if;

  perform private.promover_dominio_pendiente(p_empresa_id);
end;
$function$;

-- public.confirmar_comprobante
CREATE OR REPLACE FUNCTION public.confirmar_comprobante(p_id uuid)
 RETURNS dominio.comprobantes_venta
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_org uuid := (select private.organizacion_id());
  v_actor uuid := (select auth.uid());
  v_c dominio.comprobantes_venta;
  v_fila dominio.comprobantes_venta;
  v_linea record;
  v_motivo uuid;
  v_nombre_actor text;
  v_saldo integer;
  v_disponible integer;
  v_lineas integer := 0;
  v_lineas_stock integer := 0;
  v_procesadas integer := 0;
  v_ahora timestamptz;
begin
  if v_org is null or v_actor is null then
    raise exception 'Necesitás una sesión con organización para confirmar comprobantes' using errcode = '42501';
  end if;

  -- Serializa las confirmaciones del mismo comprobante: la segunda espera y ve `confirmada`.
  select * into v_c
    from dominio.comprobantes_venta c
   where c.id = p_id and c.organizacion_id = v_org
   for update;
  if not found or v_c.empresa_id is null then
    raise exception 'El comprobante no existe' using errcode = 'PT404';
  end if;
  if (select private.nivel_ventas_en_empresa(v_c.empresa_id)) <> 'edicion' then
    raise exception 'Tu rol no puede confirmar comprobantes de esta tienda' using errcode = '42501';
  end if;
  if v_c.tipo <> 'factura' then
    raise exception 'Un presupuesto no se confirma: solo las facturas descuentan o reservan stock'
      using errcode = '22023';
  end if;
  -- Idempotencia (FR-035): un reintento no duplica movimientos.
  if v_c.estado = 'confirmada' then
    return v_c;
  end if;
  if v_c.estado <> 'borrador' then
    raise exception 'La factura ya está cerrada y no se puede confirmar' using errcode = 'PT409';
  end if;

  select count(*)::int, (count(*) filter (where not l.sin_stock))::int into v_lineas, v_lineas_stock
    from dominio.comprobantes_venta_lineas l
   where l.comprobante_id = v_c.id and l.organizacion_id = v_org;
  if v_lineas = 0 then
    raise exception 'La factura no tiene productos: agregá al menos uno para confirmarla' using errcode = '22023';
  end if;

  -- MSF-816 (FR-009): guarda de precios desactualizados. El instante se toma DESPUÉS del `for update` y la guarda corre
  -- antes de tocar costos, stock o estado: el rechazo no deja rastro. Con la bandera `promociones_precio` apagada no
  -- actúa (la función auxiliar devuelve 0). Los mensajes y el `hint` son contrato con la UI (F-2).
  v_ahora := clock_timestamp();
  if (select private.lineas_con_promocion_desactualizada(v_c.id, v_ahora)) > 0 then
    raise exception 'Los precios de la venta cambiaron (promoción vencida o nueva): revisá el total'
      using errcode = 'PT412', hint = 'precios_cambiaron';
  end if;

  -- F-REN-09 (FR-007) + MSF-352: costo en pesos y cotización del momento, por línea, con la cotización de la EMPRESA
  -- del comprobante según el alcance (`private.cotizacion_para`: la propia con alcance «empresa», la general si no
  -- tiene fila o el alcance es «sistema»). Una sola cotización por comprobante: la subconsulta nunca devuelve varias filas.
  -- Antes: F-REN-09. Corre una sola vez: un reintento sobre
  -- una `confirmada` ya salió arriba (idempotencia) y nada posterior reescribe estas columnas.
  update dominio.comprobantes_venta_lineas l
     set costo_unitario = private.a_pesos(k.costo, p.moneda, v_org, v_c.empresa_id),
         cotizacion = private.cotizacion_para(v_org, v_c.empresa_id)
    from dominio.productos p
    left join dominio.producto_costos k on k.producto_id = p.id and k.organizacion_id = p.organizacion_id
   where l.comprobante_id = v_c.id and l.organizacion_id = v_org
     and p.id = l.producto_id and p.organizacion_id = l.organizacion_id;

  -- Motivo de sistema, una vez por organización (solo para salidas).
  insert into dominio.motivos_movimiento (organizacion_id, nombre, aplica_a)
  values (v_org, 'Venta de factura', '{salida}')
  on conflict (organizacion_id, lower(btrim(nombre))) do nothing;
  select m.id into v_motivo
    from dominio.motivos_movimiento m
   where m.organizacion_id = v_org and lower(btrim(m.nombre)) = lower('Venta de factura')
     and m.activo and 'salida' = any (m.aplica_a);
  -- Un motivo del mismo nombre creado a mano (inactivo o sin `salida`) no sirve: se falla claro, no se reutiliza mal.
  if v_motivo is null then
    raise exception 'El motivo «Venta de factura» existe pero está inactivo o no aplica a salidas: activalo o corregilo en Motivos de movimiento'
      using errcode = '22023';
  end if;

  select coalesce(nullif(btrim(concat_ws(' ', pu.nombre, pu.apellido)), ''), u.email::text)
    into v_nombre_actor
    from auth.users u
    left join public.perfiles_usuario pu on pu.user_id = u.id
   where u.id = v_actor;

  -- Orden fijo (producto, depósito, línea): los bloqueos de existencias se toman siempre igual.
  for v_linea in
    select l.id, l.orden, l.producto_id, l.deposito_id, l.cantidad, l.a_pedido,
           p.nombre as producto, d.nombre as deposito, d.activo as deposito_activo
      from dominio.comprobantes_venta_lineas l
      join dominio.productos p on p.id = l.producto_id and p.organizacion_id = l.organizacion_id
      join dominio.depositos d on d.id = l.deposito_id and d.organizacion_id = l.organizacion_id
     where l.comprobante_id = v_c.id and l.organizacion_id = v_org and not l.sin_stock
     order by l.producto_id, l.deposito_id, l.orden
  loop
    if not v_linea.deposito_activo then
      raise exception 'El depósito % está inactivo: elegí otro para %', v_linea.deposito, v_linea.producto
        using errcode = '22023';
    end if;

    -- Solo el motor de stock captura el faltante: un check de movimientos o reservas es un bug real y se propaga.
    begin
      if v_linea.a_pedido then
        -- «A pedido»: reserva, no descuenta (la entrega la descuenta, MSF-135).
        perform private.aplicar_movimiento_deposito(v_org, v_linea.producto_id, v_linea.deposito_id, 0, v_linea.cantidad, false);
      else
        v_saldo := private.aplicar_movimiento_deposito(
          v_org, v_linea.producto_id, v_linea.deposito_id, -v_linea.cantidad, 0, true);
      end if;
    exception when check_violation then
      -- Faltante: mensaje con producto y depósito; al propagarse revierte la transacción entera (FR-034).
      select greatest(x.cantidad - x.reservado, 0) into v_disponible
        from dominio.existencias_deposito x
       where x.producto_id = v_linea.producto_id and x.deposito_id = v_linea.deposito_id;
      raise exception 'No hay stock suficiente de % en el depósito %: hay % y la factura pide %',
        v_linea.producto, v_linea.deposito, coalesce(v_disponible, 0), v_linea.cantidad
        using errcode = 'P0001', hint = 'stock';
    end;

    if v_linea.a_pedido then
      insert into dominio.reservas_stock
        (organizacion_id, producto_id, deposito_id, cantidad, referencia, responsable_id, responsable_nombre)
      values
        (v_org, v_linea.producto_id, v_linea.deposito_id, v_linea.cantidad,
         'comprobante:' || v_c.id || ':linea:' || v_linea.orden, v_actor, v_nombre_actor);
    else
      insert into dominio.movimientos_stock
        (organizacion_id, producto_id, tipo, cantidad, diferencia, saldo, motivo_id, nota, fecha,
         actor_id, actor_nombre, deposito_id)
      values
        (v_org, v_linea.producto_id, 'salida', v_linea.cantidad, -v_linea.cantidad, v_saldo, v_motivo,
         left('Factura ' || v_c.numero, 500), current_date, v_actor, v_nombre_actor, v_linea.deposito_id);
    end if;
    v_procesadas := v_procesadas + 1;
  end loop;

  -- Defensa: si un join dejó fuera una línea (FK suelta), no se confirma sin mover su stock.
  if v_procesadas <> v_lineas_stock then
    raise exception 'La factura tiene % líneas con stock pero solo se pudieron procesar %: revisá producto y depósito de cada una', v_lineas_stock, v_procesadas
      using errcode = '22023';
  end if;

  update dominio.comprobantes_venta
     set estado = 'confirmada',
         confirmado_en = now(),
         confirmado_por = v_actor,
         updated_at = clock_timestamp()
   where id = v_c.id
  returning * into v_fila;

  perform private.registrar_actividad(
    'comprobante.confirmado',
    format('Confirmó la factura %s: %s %s', v_fila.numero, v_lineas, case when v_lineas = 1 then 'línea' else 'líneas' end),
    v_fila.empresa_id
  );
  return v_fila;
end;
$function$;

comment on function public.confirmar_comprobante(uuid) is
  'Confirma una factura en borrador (F-VTA-07): guarda costo y cotización por línea (F-REN-09) y saltea las líneas sin stock (F-SVC-13: ni salida ni reserva). Salida de stock por línea y depósito, reserva de líneas «A pedido», todo o nada e idempotente. Exige ventas en edición en la empresa del comprobante. MSF-816: rechaza con PT412/precios_cambiaron (sin efectos) si una promoción cobrada venció, cambió o hay una nueva más baja. Contrato en docs/ventas-comprobantes.md.';

-- public.proveedores_efectivos_de_cliente
CREATE OR REPLACE FUNCTION public.proveedores_efectivos_de_cliente(p_cliente_id uuid)
 RETURNS TABLE(capacidad text, proveedor text, nombre_visible text, origen text, disponible boolean, motivo_no_disponible text)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_organizacion_id uuid;
begin
  -- Solo se ve el cliente de la organización de la sesión: uno ajeno y uno inexistente responden exactamente lo mismo (PT404, sin oráculo).
  select c.organizacion_id into v_organizacion_id from dominio.clientes c
   where c.id = p_cliente_id and c.organizacion_id = (select private.organizacion_id());

  if v_organizacion_id is null then
    raise exception 'CLIENTE_DESCONOCIDO: % no existe', p_cliente_id using errcode = 'PT404';
  end if;

  return query
  with elegibles as (
    select cp.capacidad
    from public.capacidades_proveedores cp
    where cp.activo
    group by cp.capacidad
    having count(*) >= 2
  )
  select
    e.capacidad,
    r.proveedor,
    cat.nombre_visible,
    r.origen,
    r.disponible,
    r.motivo_no_disponible
  from elegibles e
  cross join lateral private.resolver_proveedor_capacidad_interno(v_organizacion_id, p_cliente_id, e.capacidad) r
  left join public.capacidades_proveedores cat
    on cat.capacidad = e.capacidad and cat.proveedor = r.proveedor;
end;
$function$;

-- public.elegir_proveedor_capacidad_cliente
CREATE OR REPLACE FUNCTION public.elegir_proveedor_capacidad_cliente(p_cliente_id uuid, p_capacidad text, p_proveedor text, p_acepto_envio_credencial boolean DEFAULT false)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_organizacion_id uuid;
  v_catalogo public.capacidades_proveedores;
  v_anterior text;
begin
  -- Solo se ve el cliente de la organización de la sesión o de una que la persona administra (o toda, si es superadmin): uno ajeno y uno
  -- inexistente responden exactamente lo mismo (PT404, sin oráculo). Un miembro no administrador de su propia organización sigue con NO_AUTORIZADO.
  select c.organizacion_id into v_organizacion_id from dominio.clientes c
   where c.id = p_cliente_id
     and (c.organizacion_id = (select private.organizacion_id()) or (select private.es_administrador_de(c.organizacion_id)));

  if v_organizacion_id is null then
    raise exception 'CLIENTE_DESCONOCIDO: % no existe', p_cliente_id using errcode = 'PT404';
  end if;

  if not (select private.es_administrador_de(v_organizacion_id)) then
    raise exception 'NO_AUTORIZADO: se requiere ser administrador de la organización' using errcode = 'P0001';
  end if;

  select * into v_catalogo
  from public.capacidades_proveedores cp
  where cp.capacidad = p_capacidad and cp.proveedor = p_proveedor and cp.activo;

  if not found then
    raise exception 'PROVEEDOR_INEXISTENTE: % no es un proveedor activo de %', p_proveedor, p_capacidad using errcode = 'P0001';
  end if;

  if v_catalogo.requiere_conexion_organizacion is not null and not exists (
    select 1 from public.conexiones cx
    where cx.organizacion_id = v_organizacion_id
      and cx.sistema_externo = v_catalogo.requiere_conexion_organizacion
  ) then
    raise exception 'PROVEEDOR_SIN_CONEXION: % requiere una conexión activa a % en esta organización', p_proveedor, v_catalogo.requiere_conexion_organizacion using errcode = 'P0001';
  end if;

  if v_catalogo.envia_credencial_a_tercero and not p_acepto_envio_credencial then
    raise exception 'ACEPTACION_REQUERIDA: debe aceptar el envío de la credencial del cliente a un tercero' using errcode = 'P0001';
  end if;

  select pcc.proveedor into v_anterior
  from public.proveedor_capacidad_cliente pcc
  where pcc.cliente_id = p_cliente_id and pcc.capacidad = p_capacidad;

  insert into public.proveedor_capacidad_cliente (
    cliente_id, organizacion_id, capacidad, proveedor, acepto_envio_credencial_en, actualizado_por, actualizado_en
  ) values (
    p_cliente_id, v_organizacion_id, p_capacidad, p_proveedor,
    case when v_catalogo.envia_credencial_a_tercero then clock_timestamp() else null end,
    auth.uid(), clock_timestamp()
  )
  on conflict (cliente_id, capacidad) do update set
    proveedor = excluded.proveedor,
    acepto_envio_credencial_en = excluded.acepto_envio_credencial_en,
    actualizado_por = excluded.actualizado_por,
    actualizado_en = excluded.actualizado_en;

  insert into public.eventos_proveedor_capacidad (
    organizacion_id, cliente_id, capacidad, proveedor_anterior, proveedor_nuevo, acepto_envio_credencial, actor
  ) values (
    v_organizacion_id, p_cliente_id, p_capacidad, v_anterior, p_proveedor,
    v_catalogo.envia_credencial_a_tercero and p_acepto_envio_credencial, auth.uid()
  );
end;
$function$;

-- publico.crear_consulta_publica
CREATE OR REPLACE FUNCTION publico.crear_consulta_publica(host text, origen text, nombre text, contacto text, mensaje text DEFAULT NULL::text, producto_id uuid DEFAULT NULL::uuid)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_empresa uuid;
  v_org uuid;
  v_nombre text := btrim(coalesce(nombre, ''));
  v_contacto text := btrim(coalesce(contacto, ''));
  v_mensaje text := nullif(btrim(coalesce(mensaje, '')), '');
  v_id uuid;
begin
  select t.empresa_id, t.organizacion_id into v_empresa, v_org
  from dominio.tiendas t
  join dominio.empresas e on e.id = t.empresa_id and e.organizacion_id = t.organizacion_id
  where t.dominio = private.normalizar_host(host)
    and e.activa;

  if v_empresa is null then
    raise exception 'No se encontró la tienda' using errcode = 'PT404';
  end if;

  if origen is null or origen not in ('formulario', 'whatsapp') then
    raise exception 'Datos inválidos' using errcode = '22023', detail = 'origen';
  end if;
  if v_nombre = '' or length(v_nombre) > 120 then
    raise exception 'Datos inválidos' using errcode = '22023', detail = 'nombre';
  end if;
  -- Contacto: un correo o un teléfono (7 a 15 dígitos, con +, espacios, guiones y paréntesis).
  if v_contacto = '' or length(v_contacto) > 200
     or not (
       v_contacto ~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]{2,}$'
       or (v_contacto ~ '^\+?[0-9 ()-]+$'
           and length(regexp_replace(v_contacto, '[^0-9]', '', 'g')) between 7 and 15)
     ) then
    raise exception 'Datos inválidos' using errcode = '22023', detail = 'contacto';
  end if;
  if v_mensaje is null and origen = 'formulario' then
    raise exception 'Datos inválidos' using errcode = '22023', detail = 'mensaje';
  end if;
  if length(coalesce(v_mensaje, '')) > 2000 then
    raise exception 'Datos inválidos' using errcode = '22023', detail = 'mensaje';
  end if;
  if producto_id is not null and not exists (
    select 1 from dominio.productos p
    where p.id = producto_id and p.organizacion_id = v_org
  ) then
    raise exception 'Datos inválidos' using errcode = '22023', detail = 'producto_id';
  end if;

  insert into dominio.consultas (organizacion_id, empresa_id, origen, nombre, contacto, mensaje, producto_id)
  values (v_org, v_empresa, origen, v_nombre, v_contacto, v_mensaje, producto_id)
  returning id into v_id;

  return v_id;
end;
$function$;

comment on function publico.crear_consulta_publica(text,text,text,text,text,uuid) is
  'MSF-186: alta pública de una consulta. La empresa sale del host; host desconocido o empresa desactivada dan el mismo PT404; datos inválidos dan 22023 con el campo en DETAIL.';

-- publico.registrar_interes_whatsapp
CREATE OR REPLACE FUNCTION publico.registrar_interes_whatsapp(host text, producto_id uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_empresa uuid;
  v_organizacion uuid;
begin
  select e.id, e.organizacion_id into v_empresa, v_organizacion
    from dominio.tiendas ti
    join dominio.empresas e on e.id = ti.empresa_id and e.organizacion_id = ti.organizacion_id
   where ti.dominio = private.normalizar_host(host) and e.activa;
  if v_empresa is null then
    raise exception 'tienda no disponible' using errcode = 'PT404';
  end if;

  if registrar_interes_whatsapp.producto_id is null or not exists (
    select 1 from dominio.productos p
     where p.id = registrar_interes_whatsapp.producto_id and p.organizacion_id = v_organizacion
  ) then
    raise exception 'producto inválido' using errcode = '22023', detail = 'producto_id';
  end if;

  insert into dominio.intereses_whatsapp (organizacion_id, empresa_id, producto_id)
  values (v_organizacion, v_empresa, registrar_interes_whatsapp.producto_id);
end;
$function$;

comment on function publico.registrar_interes_whatsapp(text,uuid) is
  'F-CON-02: suma un interés por WhatsApp a un producto de la tienda del host. SOLO service_role (sin cuota anti-spam: no es pública desde MSF-657; la tienda usa registrar_consulta_whatsapp). Empresa solo por dominio; sin datos personales; PT404 genérico; 22023 producto inválido.';
