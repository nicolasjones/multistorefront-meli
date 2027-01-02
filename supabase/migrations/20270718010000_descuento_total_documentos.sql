-- F-PRE-25 (MSF-1082, épica MSF-1078, spec descuento-por-total): el descuento por total se conserva al copiar, facturar y en las notas de crédito.
--
--   · `copiar_presupuesto` recalcula el total de la compra con las líneas copiadas y los tramos VIGENTES (`private.total_referencia_comprobante`),
--     se lo pasa al motor y guarda el snapshot completo (encabezado y líneas) como `guardar_lineas_comprobante` (RF-PRE-25-1). Con la tienda apagada o
--     sin tramos no aplica tramo y deja el snapshot nulo (D10). El recálculo lo exige RF-PRE-25-1 y deja el snapshot de la copia coherente con los
--     tramos vigentes (cierra D37: hasta F-PRE-23 la copia no elegía tramo). La guarda `PT412` de confirmar no interviene: solo corre sobre facturas y
--     una factura nacida de un presupuesto sale por `origen_presupuesto_id`.
--   · `facturar_presupuesto` copia SIN recalcular el snapshot de cada línea (`total_descuento_pct`, `precio_lista_unitario`) y del encabezado
--     (`total_referencia_con_iva`, `total_tramo_desde`, `total_tramo_pct`), aunque los tramos hayan cambiado (RF-PRE-25-2, RF-PRE-25-4).
--   · `emitir_nota_credito` copia el snapshot de la línea original (al precio cobrado, sin volver a elegir tramo); su encabezado NO lleva la frase
--     del total (D10) (RF-PRE-25-3).
--   · NO enciende la bandera `descuento_total` (D21, RF-PRE-25-5): nace y sigue apagada; encenderla y apagarla por SQL, entorno por entorno,
--     está en docs/deployment.md.
--
-- Esquemas (Principio VII): sin tablas ni columnas nuevas; solo se redefinen tres funciones de `public`, que conservan su firma, `security definer`,
-- `search_path = ''`, sus errcodes y los grants (`revoke … from public, anon` + `grant execute … to authenticated`, reaplicados abajo por idempotencia).
--
-- Cuerpos de partida (cada función parte de su ÚLTIMA versión vigente, verificada con `grep` sobre `supabase/migrations` y sobre `origin/dokploy`;
-- ninguna migración posterior las redefine):
--   public.copiar_presupuesto                         20270619000400 (última vigente; antes 20270507490000)
--   public.facturar_presupuesto                       20270619000400 (idem; antes 20270507460000)
--   public.emitir_nota_credito                        20270619000400 (idem; antes 20270507460000)
--   private.total_referencia_comprobante(uuid, uuid[], integer[]), private.tramo_descuento_total, private.descuento_total_activo:
--                                                     20270717000000 (SIN CAMBIOS; los llama `copiar_presupuesto`)
--
-- Migración aditiva (cambia cuerpos de funciones; no toca datos ni la bandera).
-- Reversión (migración posterior): restaurar los cuerpos de las tres funciones desde 20270619000400 (`create or replace`, misma firma; no hace falta
-- `drop`). Los comprobantes ya guardados conservan su snapshot: las columnas siguen existiendo (las dropea la reversión de 20270717000000).
-- Para revertir el comportamiento sin migrar: update public.banderas_plataforma set activa = false where clave = 'descuento_total';

-- copiar_presupuesto: última versión en 20270619000400. Recalcula el total con los tramos vigentes y guarda el snapshot (RF-PRE-25-1).
create or replace function public.copiar_presupuesto(p_id uuid)
returns dominio.comprobantes_venta
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_org uuid := (select private.organizacion_id());
  v_actor uuid := (select auth.uid());
  v_hoy date := (select private.hoy_argentina());
  v_o dominio.comprobantes_venta;
  v_nuevo dominio.comprobantes_venta;
  v_empresa_nombre text;
  v_tipo_cliente text;
  v_defecto uuid;
  v_linea dominio.comprobantes_venta_lineas;
  v_producto dominio.productos;
  v_precio record;
  v_deposito uuid;
  v_unitario numeric;
  v_ahora timestamptz;
  v_porcentaje numeric;
  v_descuento numeric := 0;
  v_subtotal numeric;
  v_iva numeric;
  v_total_sin numeric := 0;
  v_total_iva numeric := 0;
  v_orden integer := 0;
  v_numero integer;
  -- F-PRE-25 (D10): el descuento por total se recalcula con las líneas copiadas y los tramos vigentes (como `guardar_lineas_comprobante`).
  v_dt boolean;
  v_total_ref numeric;
  v_tramo_desde numeric;
  v_tramo_pct numeric;
begin
  if v_org is null or v_actor is null then
    raise exception 'Necesitás una sesión con organización para copiar presupuestos' using errcode = '42501';
  end if;

  -- `for share`: las líneas del original no cambian mientras se copian.
  select * into v_o
    from dominio.comprobantes_venta c
   where c.id = p_id and c.organizacion_id = v_org and c.tipo = 'presupuesto'
   for share;
  if not found or v_o.empresa_id is null then
    raise exception 'El presupuesto no existe' using errcode = 'PT404';
  end if;
  -- MSF-816 (FR-002, R3c): el instante del precio se toma después del bloqueo del original.
  v_ahora := clock_timestamp();
  if (select private.nivel_ventas_en_empresa(v_o.empresa_id)) <> 'edicion' then
    raise exception 'Tu rol no puede copiar presupuestos de esta tienda' using errcode = '42501';
  end if;

  select e.nombre into v_empresa_nombre
    from dominio.empresas e
   where e.id = v_o.empresa_id and e.organizacion_id = v_org and e.activa;
  if not found then
    raise exception 'La tienda del presupuesto está desactivada' using errcode = '22023', hint = 'empresa_id';
  end if;

  -- MSF-933 (S2): el descuento del cliente rige igual que en `guardar_lineas_comprobante`.
  select cl.tipo, coalesce(cl.descuento, 0) into v_tipo_cliente, v_descuento
    from dominio.clientes cl
   where cl.id = v_o.cliente_id and cl.organizacion_id = v_org;
  if not found then
    raise exception 'El cliente del presupuesto ya no existe' using errcode = '22023', hint = 'cliente_id';
  end if;
  select d.id into v_defecto
    from dominio.depositos d
    join dominio.depositos_empresas de on de.deposito_id = d.id and de.empresa_id = v_o.empresa_id
   where d.organizacion_id = v_org and d.por_defecto and d.activo;

  -- F-PRE-25 (RF-PRE-25-1, D4, D5): total de la compra con IVA antes de descuentos, SOLO sobre las líneas de catálogo sin precio manual del
  -- original (las mismas que cuenta `guardar_lineas_comprobante`). Lo calcula el servidor con los tramos de hoy; con la bandera o la
  -- tienda apagadas (o sin tramos) no se calcula nada y el motor recibe `null` (copia idéntica a la de antes y snapshot nulo).
  v_dt := private.descuento_total_activo(v_o.empresa_id);
  if v_dt then
    v_total_ref := private.total_referencia_comprobante(
      v_o.empresa_id,
      array(select l.producto_id from dominio.comprobantes_venta_lineas l
             where l.comprobante_id = v_o.id and l.organizacion_id = v_org and not l.precio_manual and l.producto_id is not null
             order by l.orden),
      array(select l.cantidad from dominio.comprobantes_venta_lineas l
             where l.comprobante_id = v_o.id and l.organizacion_id = v_org and not l.precio_manual and l.producto_id is not null
             order by l.orden));
    select t.desde, t.descuento_pct into v_tramo_desde, v_tramo_pct
      from private.tramo_descuento_total(v_o.empresa_id, v_total_ref) t;
  end if;

  v_numero := private.siguiente_numero_comprobante(v_o.empresa_id, 'presupuesto');
  insert into dominio.comprobantes_venta (
    organizacion_id, empresa_id, cliente_id, tipo, numero, numero_entero, fecha, estado,
    total_sin_iva, total_con_iva, canal, operador_id, valido_hasta, forma_pago_id, envio_id
  )
  values (
    v_org, v_o.empresa_id, v_o.cliente_id, 'presupuesto', lpad(v_numero::text, 8, '0'), v_numero, v_hoy, 'pendiente',
    0, 0, v_o.canal, v_actor,
    case when v_o.valido_hasta is null then null else v_hoy + greatest(v_o.valido_hasta - v_o.fecha, 0) end,
    v_o.forma_pago_id, v_o.envio_id
  )
  returning * into v_nuevo;

  for v_linea in
    select l.* from dominio.comprobantes_venta_lineas l
     where l.comprobante_id = v_o.id and l.organizacion_id = v_org
     order by l.orden
  loop
    v_orden := v_orden + 1;
    select * into v_producto
      from dominio.productos p
     where p.id = v_linea.producto_id and p.organizacion_id = v_org and p.activo;
    if not found then
      raise exception 'El producto «%» ya no está activo: quitalo del presupuesto original o reactivalo para copiarlo', v_linea.descripcion
        using errcode = '22023', hint = 'producto_id';
    end if;

    v_deposito := v_linea.deposito_id;
    if not exists (
      select 1
        from dominio.depositos d
        join dominio.depositos_empresas de on de.deposito_id = d.id and de.empresa_id = v_o.empresa_id
       where d.id = v_deposito and d.organizacion_id = v_org and d.activo
    ) then
      v_deposito := v_defecto;
    end if;
    if v_deposito is null then
      raise exception 'La tienda no tiene un depósito desde el cual vender' using errcode = '22023', hint = 'deposito_id';
    end if;

    -- MSF-816 (FR-010) y MSF-933 (S2): misma función de precio que `guardar_lineas_comprobante`: con el descuento
    -- del cliente, la lista de precios del cliente (F-CLI-21) y la promoción vigente de la tienda; gana el más bajo,
    -- sin acumular (si gana la promoción o la lista, `descuento_aplicado` es 0).
    select * into v_precio
      from private.precio_linea_venta(v_producto.id, v_o.empresa_id, v_tipo_cliente, v_linea.cantidad, v_descuento, v_ahora, true, v_o.cliente_id,
             case when v_dt then v_total_ref end);
    if not found then
      raise exception 'No pudimos calcular el precio de «%»', v_linea.descripcion using errcode = '22023', hint = 'producto_id';
    end if;
    v_unitario := case when v_linea.precio_manual then v_linea.precio_unitario else v_precio.neto_unitario end;
    if v_unitario is null then
      raise exception 'El producto «%» no tiene precio en pesos (falta la cotización del dólar)', v_linea.descripcion
        using errcode = '22023', hint = 'producto_id';
    end if;
    if not v_linea.precio_manual and v_precio.lista_precio_id is not null and v_unitario <= 0 then
      raise exception 'El producto «%» queda sin precio con la lista de precios del cliente (el descuento lo lleva a cero)', v_linea.descripcion
        using errcode = '22023', hint = 'producto_id';
    end if;
    v_porcentaje := case when v_precio.alicuota_exenta then 0 else coalesce(v_precio.alicuota_porcentaje, 0) end;
    v_subtotal := round(v_unitario * v_linea.cantidad, 2);
    v_iva := round(v_subtotal * v_porcentaje / 100, 2);

    insert into dominio.comprobantes_venta_lineas (
      organizacion_id, comprobante_id, orden, producto_id, descripcion, codigo, cantidad, precio_unitario, escala,
      precio_manual, alicuota_id, alicuota_porcentaje, deposito_id, a_pedido, subtotal_sin_iva, iva,
      descuento_pct, precio_referencia, promocion_id, lista_precio_id, lista_ajuste_pct, escala_concepto, escala_unidades, escala_descuento_pct,
      total_descuento_pct, precio_lista_unitario
    )
    values (
      v_org, v_nuevo.id, v_orden, v_producto.id, v_producto.nombre, v_producto.sku, v_linea.cantidad, v_unitario,
      v_precio.escala_usada, v_linea.precio_manual, v_precio.alicuota_id, v_porcentaje, v_deposito,
      v_producto.disponibilidad_manual is not distinct from 'a_pedido', v_subtotal, v_iva,
      case when v_linea.precio_manual then 0 else v_precio.descuento_aplicado end,
      case when v_linea.precio_manual then null else v_precio.precio_referencia end,
      case when v_linea.precio_manual then null else v_precio.promocion_id end,
      case when v_linea.precio_manual then null else v_precio.lista_precio_id end,
      case when v_linea.precio_manual then null else v_precio.lista_ajuste_pct end,
      case when v_linea.precio_manual then null else v_precio.escala_concepto end,
      case when v_linea.precio_manual then null else v_precio.escala_unidades end,
      case when v_linea.precio_manual then null else v_precio.escala_descuento_pct end,
      case when v_linea.precio_manual then null else v_precio.total_descuento_pct end,
      case when v_linea.precio_manual then null else v_precio.precio_lista_unitario end
    );
    v_total_sin := v_total_sin + v_subtotal;
    v_total_iva := v_total_iva + v_iva;
  end loop;

  update dominio.comprobantes_venta
     set total_sin_iva = v_total_sin,
         total_con_iva = v_total_sin + v_total_iva,
         -- D10: bandera apagada, interruptor de la tienda apagado o sin tramos cargados (`private.descuento_total_activo`) = todo nulo; con tramos = el total y el tramo (nulo si no se alcanza).
         total_referencia_con_iva = case when v_dt then v_total_ref end,
         total_tramo_desde = v_tramo_desde,
         total_tramo_pct = v_tramo_pct,
         updated_at = clock_timestamp()
   where id = v_nuevo.id
  returning * into v_nuevo;

  perform private.registrar_actividad(
    'presupuesto.copiado',
    format('Copió el presupuesto %s como %s en %s', v_o.numero, v_nuevo.numero, v_empresa_nombre),
    v_nuevo.empresa_id
  );
  return v_nuevo;
end;
$$;

-- facturar_presupuesto: última versión en 20270619000400. Conserva el snapshot sin recalcular (RF-PRE-25-2).
CREATE OR REPLACE FUNCTION public.facturar_presupuesto(p_presupuesto_id uuid)
 RETURNS dominio.comprobantes_venta
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_org uuid := (select private.organizacion_id());
  v_actor uuid := (select auth.uid());
  v_hoy date := (select private.hoy_argentina());
  v_p dominio.comprobantes_venta;
  v_f dominio.comprobantes_venta;
  v_empresa_nombre text;
  v_defecto uuid;
  v_forma_pago uuid;
  v_envio uuid;
  v_numero integer;
  v_lineas integer;
  v_inactivo text;
  v_sin_iva numeric;
  v_iva numeric;
begin
  if v_org is null or v_actor is null then
    raise exception 'Necesitás una sesión con organización para facturar presupuestos' using errcode = '42501';
  end if;
  if p_presupuesto_id is null then
    raise exception 'Elegí el presupuesto a facturar' using errcode = '22023', hint = 'presupuesto_id';
  end if;

  -- Serializa las conversiones del mismo presupuesto: la segunda espera y ve `convertido`.
  select * into v_p
    from dominio.comprobantes_venta c
   where c.id = p_presupuesto_id and c.organizacion_id = v_org and c.tipo = 'presupuesto'
   for update;
  if not found or v_p.empresa_id is null then
    raise exception 'El presupuesto no existe' using errcode = 'PT404';
  end if;
  if (select private.nivel_ventas_en_empresa(v_p.empresa_id)) <> 'edicion' then
    raise exception 'Tu rol no puede facturar presupuestos de esta tienda' using errcode = '42501';
  end if;

  -- Idempotente: un presupuesto ya convertido devuelve su factura, sin crear otra ni auditar de nuevo.
  if v_p.estado = 'convertido' then
    select * into v_f
      from dominio.comprobantes_venta f
     where f.origen_presupuesto_id = v_p.id and f.organizacion_id = v_org;
    if not found then
      raise exception 'El presupuesto figura como facturado pero no encontramos su factura' using errcode = '55000';
    end if;
    return v_f;
  end if;
  if v_p.estado = 'pendiente' then
    raise exception 'Aceptá el presupuesto antes de facturarlo' using errcode = 'PT409';
  end if;
  if v_p.estado <> 'aceptado' then
    raise exception 'Este presupuesto ya no se puede facturar' using errcode = 'PT409';
  end if;
  if v_p.valido_hasta is not null and v_p.valido_hasta < v_hoy then
    raise exception 'El presupuesto está vencido y no se puede facturar' using errcode = 'PT409';
  end if;

  select e.nombre into v_empresa_nombre
    from dominio.empresas e
   where e.id = v_p.empresa_id and e.organizacion_id = v_org and e.activa;
  if not found then
    raise exception 'La tienda del presupuesto está desactivada' using errcode = '22023', hint = 'empresa_id';
  end if;
  if not exists (
    select 1 from dominio.clientes c
     where c.id = v_p.cliente_id and c.organizacion_id = v_org and c.archivado_en is null
  ) then
    raise exception 'El cliente del presupuesto ya no está disponible' using errcode = '22023', hint = 'cliente_id';
  end if;

  select count(*) into v_lineas
    from dominio.comprobantes_venta_lineas l
   where l.comprobante_id = v_p.id and l.organizacion_id = v_org;
  if v_lineas = 0 then
    raise exception 'El presupuesto no tiene líneas para facturar' using errcode = '22023', hint = 'lineas';
  end if;

  select l.descripcion into v_inactivo
    from dominio.comprobantes_venta_lineas l
    join dominio.productos p on p.id = l.producto_id and p.organizacion_id = v_org
   where l.comprobante_id = v_p.id and l.organizacion_id = v_org and not p.activo
   order by l.orden
   limit 1;
  if v_inactivo is not null then
    raise exception 'El producto «%» ya no está activo: reactivalo para facturar el presupuesto', v_inactivo
      using errcode = '22023', hint = 'producto_id';
  end if;

  select d.id into v_defecto
    from dominio.depositos d
    join dominio.depositos_empresas de on de.deposito_id = d.id and de.empresa_id = v_p.empresa_id
   where d.organizacion_id = v_org and d.por_defecto and d.activo;

  -- Forma de pago y de envío: se copian solo si siguen vigentes en la tienda (si no, la factura queda sin elegir).
  v_forma_pago := v_p.forma_pago_id;
  v_envio := v_p.envio_id;
  begin
    perform private.validar_catalogo_comprobante(v_org, v_p.empresa_id, v_forma_pago, null);
  exception when sqlstate '22023' then
    v_forma_pago := null;
  end;
  begin
    perform private.validar_catalogo_comprobante(v_org, v_p.empresa_id, null, v_envio);
  exception when sqlstate '22023' then
    v_envio := null;
  end;

  v_numero := private.siguiente_numero_comprobante(v_p.empresa_id, 'factura');
  insert into dominio.comprobantes_venta (
    organizacion_id, empresa_id, cliente_id, tipo, numero, numero_entero, fecha, estado,
    total_sin_iva, total_con_iva, canal, operador_id, forma_pago_id, envio_id, contacto_id, origen_presupuesto_id,
    total_referencia_con_iva, total_tramo_desde, total_tramo_pct
  )
  values (
    v_org, v_p.empresa_id, v_p.cliente_id, 'factura', lpad(v_numero::text, 8, '0'), v_numero, v_hoy, 'borrador',
    0, 0, v_p.canal, v_actor, v_forma_pago, v_envio, v_p.contacto_id, v_p.id,
    -- F-PRE-25 (RF-PRE-25-2): el snapshot del descuento por total se copia tal cual, sin recalcular con los tramos de hoy.
    v_p.total_referencia_con_iva, v_p.total_tramo_desde, v_p.total_tramo_pct
  )
  returning * into v_f;

  -- Líneas congeladas: todo se copia tal cual; solo el depósito se reemplaza si la tienda ya no lo usa. El costo y la cotización
  -- los fija la confirmación, como en cualquier factura.
  insert into dominio.comprobantes_venta_lineas (
    organizacion_id, comprobante_id, orden, producto_id, descripcion, codigo, cantidad, precio_unitario, escala,
    precio_manual, alicuota_id, alicuota_porcentaje, deposito_id, a_pedido, subtotal_sin_iva, iva,
    descuento_pct, sin_stock, precio_referencia, promocion_id, lista_precio_id, lista_ajuste_pct, escala_concepto, escala_unidades, escala_descuento_pct,
    total_descuento_pct, precio_lista_unitario
  )
  select l.organizacion_id, v_f.id, l.orden, l.producto_id, l.descripcion, l.codigo, l.cantidad, l.precio_unitario, l.escala,
         l.precio_manual, l.alicuota_id, l.alicuota_porcentaje,
         case when exists (
           select 1 from dominio.depositos d
             join dominio.depositos_empresas de on de.deposito_id = d.id and de.empresa_id = v_p.empresa_id
            where d.id = l.deposito_id and d.organizacion_id = v_org and d.activo
         ) then l.deposito_id else v_defecto end,
         l.a_pedido, l.subtotal_sin_iva, l.iva,
         l.descuento_pct, l.sin_stock, l.precio_referencia, l.promocion_id, l.lista_precio_id, l.lista_ajuste_pct,
         l.escala_concepto, l.escala_unidades, l.escala_descuento_pct,
         l.total_descuento_pct, l.precio_lista_unitario
    from dominio.comprobantes_venta_lineas l
   where l.comprobante_id = v_p.id and l.organizacion_id = v_org
   order by l.orden;

  select coalesce(sum(l.subtotal_sin_iva), 0), coalesce(sum(l.iva), 0) into v_sin_iva, v_iva
    from dominio.comprobantes_venta_lineas l
   where l.comprobante_id = v_f.id and l.organizacion_id = v_org;

  update dominio.comprobantes_venta
     set total_sin_iva = v_sin_iva,
         total_con_iva = v_sin_iva + v_iva,
         updated_at = clock_timestamp()
   where id = v_f.id
  returning * into v_f;

  update dominio.comprobantes_venta
     set estado = 'convertido',
         updated_at = clock_timestamp()
   where id = v_p.id;

  perform private.registrar_actividad(
    'presupuesto.facturado',
    format('Facturó el presupuesto %s como la factura %s en %s', v_p.numero, v_f.numero, v_empresa_nombre),
    v_f.empresa_id
  );
  return v_f;
end;
$function$;

-- emitir_nota_credito: última versión en 20270619000400. Hereda el snapshot de la línea original; el encabezado no lleva la frase del total (RF-PRE-25-3).
CREATE OR REPLACE FUNCTION public.emitir_nota_credito(p_factura_id uuid, p_tipo text, p_lineas jsonb, p_concepto text DEFAULT NULL::text)
 RETURNS dominio.comprobantes_venta
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_org uuid := (select private.organizacion_id());
  v_actor uuid := (select auth.uid());
  v_c dominio.comprobantes_venta;
  v_nota dominio.comprobantes_venta;
  v_fila dominio.comprobantes_venta;
  v_concepto text := nullif(btrim(coalesce(p_concepto, '')), '');
  v_items jsonb;
  v_item record;
  v_l dominio.comprobantes_venta_lineas;
  v_prev_cant integer;
  v_prev_sub numeric(14, 2);
  v_prev_iva numeric(14, 2);
  v_sub numeric(14, 2);
  v_iva numeric(14, 2);
  v_total_sin numeric(14, 2) := 0;
  v_total_con numeric(14, 2) := 0;
  v_resta_sin numeric(14, 2);
  v_resta_con numeric(14, 2);
  v_importe numeric(14, 2);
  v_numero integer;
  v_fecha date;
  v_etiqueta text;
begin
  if v_org is null or v_actor is null then
    raise exception 'Necesitás una sesión con organización para emitir notas de crédito' using errcode = '42501';
  end if;
  if p_tipo is null or p_tipo not in ('devolucion_productos', 'devolucion_importe', 'descuento') then
    raise exception 'Elegí el motivo de la nota de crédito' using errcode = '22023', hint = 'tipo';
  end if;
  if p_lineas is null or jsonb_typeof(p_lineas) <> 'array' or jsonb_array_length(p_lineas) = 0
     or jsonb_array_length(p_lineas) > 500 then
    raise exception 'Indicá qué se acredita en la nota de crédito' using errcode = '22023', hint = 'lineas';
  end if;
  if length(coalesce(v_concepto, '')) > 200 then
    raise exception 'El concepto no puede superar los 200 caracteres' using errcode = '22023', hint = 'concepto';
  end if;

  select * into v_c
    from dominio.comprobantes_venta c
   where c.id = p_factura_id and c.organizacion_id = v_org
   for update;
  if not found or v_c.empresa_id is null then
    raise exception 'La factura no existe' using errcode = 'PT404';
  end if;
  if not (select private.puede_accion_comprobante(v_c.empresa_id, 'emitir_nota_credito')) then
    raise exception 'Tu rol no puede emitir notas de crédito en esta tienda' using errcode = '42501';
  end if;
  if v_c.tipo <> 'factura' then
    raise exception 'La nota de crédito se emite sobre una factura' using errcode = '22023';
  end if;
  if v_c.estado = 'borrador' then
    raise exception 'La factura está en borrador: confirmala antes de emitir una nota de crédito' using errcode = 'PT409';
  end if;
  if v_c.estado = 'anulada' then
    raise exception 'La factura está anulada: no admite notas de crédito' using errcode = 'PT409';
  end if;

  -- Lo aún acreditable (sin IVA y con IVA) = factura − notas previas.
  select v_c.total_sin_iva - coalesce(sum(n.total_sin_iva), 0), v_c.total_con_iva - coalesce(sum(n.total_con_iva), 0)
    into v_resta_sin, v_resta_con
    from dominio.comprobantes_venta n
   where n.organizacion_id = v_org and n.comprobante_origen_id = v_c.id and n.tipo = 'nota_credito';

  if p_tipo <> 'devolucion_productos' and v_concepto is null then
    raise exception 'Escribí el concepto de la nota de crédito' using errcode = '22023', hint = 'concepto';
  end if;

  v_numero := private.siguiente_numero_comprobante(v_c.empresa_id, 'nota_credito');
  v_fecha := (select (now() at time zone o.zona_horaria)::date from public.organizaciones o where o.id = v_org);

  insert into dominio.comprobantes_venta (
    organizacion_id, empresa_id, cliente_id, tipo, numero, numero_entero, fecha, estado,
    total_sin_iva, total_con_iva, canal, operador_id, confirmado_en, confirmado_por,
    comprobante_origen_id, nc_tipo, nc_concepto
  )
  values (
    v_org, v_c.empresa_id, v_c.cliente_id, 'nota_credito', lpad(v_numero::text, 8, '0'), v_numero,
    coalesce(v_fecha, current_date), 'confirmada', 0, 0, v_c.canal, v_actor, now(), v_actor,
    v_c.id, p_tipo, v_concepto
  )
  returning * into v_nota;

  if p_tipo = 'devolucion_productos' then
    begin
      select jsonb_agg(jsonb_build_object('linea_id', q.linea_id, 'cantidad', q.cantidad) order by q.linea_id)
        into v_items
        from (
          select (e ->> 'linea_id')::uuid as linea_id, sum((e ->> 'cantidad')::integer)::integer as cantidad
            from jsonb_array_elements(p_lineas) e
           group by 1
        ) q;
    exception when invalid_text_representation or numeric_value_out_of_range or invalid_parameter_value then
      raise exception 'Las líneas de la nota de crédito no son válidas' using errcode = '22023', hint = 'lineas';
    end;

    for v_item in select x.linea_id, x.cantidad from jsonb_to_recordset(v_items) as x(linea_id uuid, cantidad integer)
    loop
      if v_item.linea_id is null or v_item.cantidad is null or v_item.cantidad < 1 then
        raise exception 'Cada línea de la nota necesita el producto y una cantidad de al menos 1' using errcode = '22023', hint = 'lineas';
      end if;
      select * into v_l
        from dominio.comprobantes_venta_lineas l
       where l.id = v_item.linea_id and l.comprobante_id = v_c.id and l.organizacion_id = v_org;
      if not found then
        raise exception 'Una de las líneas no pertenece a la factura' using errcode = '22023', hint = 'lineas';
      end if;

      select coalesce(sum(nl.cantidad), 0), coalesce(sum(nl.subtotal_sin_iva), 0), coalesce(sum(nl.iva), 0)
        into v_prev_cant, v_prev_sub, v_prev_iva
        from dominio.comprobantes_venta_lineas nl
        join dominio.comprobantes_venta n on n.id = nl.comprobante_id and n.organizacion_id = nl.organizacion_id
       where n.organizacion_id = v_org and n.comprobante_origen_id = v_c.id
         and n.nc_tipo = 'devolucion_productos' and n.id <> v_nota.id and nl.orden = v_l.orden;

      if v_prev_cant + v_item.cantidad > v_l.cantidad then
        raise exception 'No podés devolver más de lo facturado: de % quedan % por acreditar', v_l.descripcion, v_l.cantidad - v_prev_cant
          using errcode = 'P0001', hint = 'tope';
      end if;

      if v_prev_cant + v_item.cantidad = v_l.cantidad then
        -- Cierra la línea: el resto exacto, sin deriva de redondeo.
        v_sub := v_l.subtotal_sin_iva - v_prev_sub;
        v_iva := v_l.iva - v_prev_iva;
      else
        v_sub := round(v_l.subtotal_sin_iva * v_item.cantidad / v_l.cantidad, 2);
        v_iva := round(v_l.iva * v_item.cantidad / v_l.cantidad, 2);
      end if;

      insert into dominio.comprobantes_venta_lineas (
        organizacion_id, comprobante_id, orden, producto_id, descripcion, codigo, cantidad, precio_unitario, escala,
        precio_manual, alicuota_id, alicuota_porcentaje, deposito_id, a_pedido, subtotal_sin_iva, iva, sin_stock,
        escala_concepto, escala_unidades, escala_descuento_pct, total_descuento_pct, precio_lista_unitario
      )
      values (
        v_org, v_nota.id, v_l.orden, v_l.producto_id, v_l.descripcion, v_l.codigo, v_item.cantidad, v_l.precio_unitario,
        v_l.escala, v_l.precio_manual, v_l.alicuota_id, v_l.alicuota_porcentaje, v_l.deposito_id, v_l.a_pedido, v_sub, v_iva, v_l.sin_stock,
        v_l.escala_concepto, v_l.escala_unidades, v_l.escala_descuento_pct, v_l.total_descuento_pct, v_l.precio_lista_unitario
      );
      v_total_sin := v_total_sin + v_sub;
      v_total_con := v_total_con + v_sub + v_iva;
    end loop;
  else
    if jsonb_array_length(p_lineas) <> 1 then
      raise exception 'Indicá un solo importe' using errcode = '22023', hint = 'importe';
    end if;
    begin
      v_importe := round((p_lineas -> 0 ->> 'importe_sin_iva')::numeric, 2);
    exception when invalid_text_representation or numeric_value_out_of_range or invalid_parameter_value or null_value_not_allowed then
      raise exception 'El importe de la nota de crédito no es válido' using errcode = '22023', hint = 'importe';
    end;
    if v_importe is null or v_importe <= 0 then
      raise exception 'El importe de la nota de crédito debe ser mayor a cero' using errcode = '22023', hint = 'importe';
    end if;
    if v_importe > v_resta_sin then
      raise exception 'No podés acreditar más de lo facturado: quedan % por acreditar (sin IVA)', v_resta_sin
        using errcode = 'P0001', hint = 'tope';
    end if;
    v_total_sin := v_importe;
    -- El IVA sale de la proporción de la factura; cerrando lo acreditable, el resto exacto.
    v_total_con := case when v_importe = v_resta_sin then v_resta_con
                        else round(v_importe * v_c.total_con_iva / v_c.total_sin_iva, 2) end;
  end if;

  if v_total_sin <= 0 then
    raise exception 'La nota de crédito no acredita ningún importe' using errcode = '22023';
  end if;
  if v_total_sin > v_resta_sin or v_total_con > v_resta_con then
    raise exception 'No podés acreditar más de lo facturado: quedan % por acreditar (sin IVA)', v_resta_sin
      using errcode = 'P0001', hint = 'tope';
  end if;

  update dominio.comprobantes_venta
     set total_sin_iva = v_total_sin, total_con_iva = v_total_con
   where id = v_nota.id
  returning * into v_fila;

  perform private.devolver_stock_nota_credito(v_fila.id);

  -- La factura cambió (ya no se puede anular): quien la tenía abierta recibe el conflicto de edición.
  update dominio.comprobantes_venta set updated_at = clock_timestamp() where id = v_c.id;

  v_etiqueta := case p_tipo
    when 'devolucion_productos' then 'Devolución de productos'
    when 'devolucion_importe' then 'Devolución de importe'
    else 'Descuento o bonificación' end;
  perform private.registrar_actividad(
    'comprobante.nota_credito_emitida',
    format('Emitió la nota de crédito %s (%s) sobre la factura %s', v_fila.numero, v_etiqueta, v_c.numero),
    v_fila.empresa_id
  );
  return v_fila;
end;
$function$;

-- Los grants no cambian (`create or replace` los conserva); se reaplican por idempotencia (nada para `anon`, D36 de la épica de acceso).
revoke execute on function public.copiar_presupuesto(uuid) from public, anon;
grant execute on function public.copiar_presupuesto(uuid) to authenticated;
revoke execute on function public.facturar_presupuesto(uuid) from public, anon;
grant execute on function public.facturar_presupuesto(uuid) to authenticated;
revoke execute on function public.emitir_nota_credito(uuid, text, jsonb, text) from public, anon;
grant execute on function public.emitir_nota_credito(uuid, text, jsonb, text) to authenticated;
