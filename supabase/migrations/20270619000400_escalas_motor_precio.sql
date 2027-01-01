-- F-PRE-27 (MSF-1134, épica MSF-1132, spec descuentos-por-cantidad), fase 2: el motor del precio de línea aplica la escala por cantidad.
-- ESTA MIGRACIÓN CAMBIA LO QUE SE COBRA: la escala x5/x10/x50 por tipo de cliente deja de leerse y rige la escala por cantidad
-- (`producto_escalas`) para TODOS los clientes (RF-PRE-27-4). La conversión de los precios fijos ya cargados la hace
-- 20270619000500 en el mismo despliegue; un producto sin escalas da exactamente el precio de antes (pgTAP de paridad).
--
-- Esquemas (Principio VII): sin tablas nuevas; todo el cálculo en `private`, sin `execute` para ningún rol de la API.
--
-- Cuerpos de partida, objeto por objeto (cada uno parte de su ÚLTIMA versión vigente, verificada con `grep` sobre `supabase/migrations`):
--   private.precio_linea_venta_calculo / private.precio_linea_venta   20270348000100 (se recrean con `drop function`: ganan 3 columnas)
--   public.guardar_lineas_comprobante                                 20270507440000 (guarda el snapshot de la escala)
--   public.copiar_presupuesto                                         20270507490000 (idem)
--   public.facturar_presupuesto, public.emitir_nota_credito           20270507460000 (copian el snapshot de la línea original)
--   private.precio_para_calculo, private.escala_para_linea            SIN CAMBIOS (el motor de línea pide siempre 'x1': la tabla heredada
--                                                                      de precios fijos queda congelada y `escala_para_linea` sin llamadores en el motor de línea, T032)
--   private.lineas_con_promocion_desactualizada y la guarda de facturar_presupuesto: SIN CAMBIOS; llaman a `precio_linea_venta_calculo`
--   con la cantidad de cada línea, pero solo para las líneas con promoción o lista: un cambio de escala entre guardar y confirmar NO se detecta
--   (limitación declarada; cuando la guarda rechaza, responde PT412 con hint precios_cambiaron).
--
-- Regla (D5, D6, D7, RF-DQ-1…3): rige la escala de MAYORES unidades efectivas ≤ cantidad; su neto es `precio de lista × (1 − %)` → pesos →
-- regla de la tienda (la misma cadena del precio fijo de antes). El precio de la línea es el MENOR entre el precio normal (lista del cliente,
-- descuento personal o precio propio) y el neto de la escala; no se suman y la escala nunca encarece. Si el neto redondea a menos de $ 0,01 la
-- escala no se aplica. Cuando gana la escala: el descuento personal no se suma (`descuento_aplicado` = 0) y `lista_precio_id` queda nulo. La
-- promoción sigue ganando solo si es estrictamente menor que ese precio. El % sale de UNA función (`private.descuento_escala_aplicable`), único
-- punto donde engancha el tope del descuento máximo de MSF-1087 (`private.descuento_con_tope`, MSF-1088): el % de la escala sale topado por el máximo del producto.
--
-- Migración aditiva en datos. Reversión (migración posterior): restaurar los cuerpos de 20270348000100 (con `drop function` de las firmas
-- nuevas) y de las cuatro funciones públicas desde sus migraciones de partida; `drop function` de las cuatro funciones nuevas de abajo (`escala_por_cantidad`, `descuento_escala_aplicable`, `neto_precio_fijo` y `neto_escala`).

-- ============================================================================
-- Escala que rige para una cantidad
-- ============================================================================

-- Escala de mayores unidades efectivas ≤ cantidad (D5). Sin escala que alcance, sin filas.
create or replace function private.escala_por_cantidad(p_producto uuid, p_cantidad integer)
returns table (concepto text, unidades integer, descuento_pct numeric)
language sql
stable
security definer
set search_path = ''
as $$
  select c.nombre, coalesce(pe.unidades, c.unidades), coalesce(pe.descuento_pct, c.descuento_pct)
    from dominio.producto_escalas pe
    join dominio.conceptos_escala c on c.id = pe.concepto_id and c.organizacion_id = pe.organizacion_id
   where pe.producto_id = p_producto
     and p_cantidad >= coalesce(pe.unidades, c.unidades)
   order by coalesce(pe.unidades, c.unidades) desc
   limit 1;
$$;

revoke execute on function private.escala_por_cantidad(uuid, integer) from public, anon, authenticated, service_role;

-- ÚNICO lugar donde se decide el % aplicable de una escala (RF-DQ-3): acá engancha el tope de MSF-1087.
create or replace function private.descuento_escala_aplicable(p_producto uuid, p_cantidad integer)
returns table (concepto text, unidades integer, descuento_pct numeric)
language sql
stable
security definer
set search_path = ''
as $$
  -- MSF-1088 (F-PRE-30): el «Descuento máximo» del producto topa el % de la escala (`least`); sin máximo el % pasa sin cambios.
  select e.concepto, e.unidades, private.descuento_con_tope(p_producto, p.organizacion_id, e.descuento_pct)
    from private.escala_por_cantidad(p_producto, p_cantidad) e
    join dominio.productos p on p.id = p_producto;
$$;

revoke execute on function private.descuento_escala_aplicable(uuid, integer) from public, anon, authenticated, service_role;

-- Neto en pesos de un precio sin IVA en la moneda del producto: a pesos → regla de la tienda. Es la cadena única: la usan la escala (D6) y la
-- conversión de un precio fijo (la verificación «al centavo» compara las dos por el mismo camino). Nulo si falta la cotización.
create or replace function private.neto_precio_fijo(p_producto uuid, p_empresa uuid, p_precio numeric)
returns numeric
language sql
stable
security definer
set search_path = ''
as $$
  select private.aplicar_regla_precio(
           private.a_pesos_producto(p_precio, p.moneda, p.id, e.id),
           coalesce(r.base, 'central'), coalesce(r.ajuste_pct, 0), coalesce(r.redondeo_pesos, 10))
    from dominio.productos p
    join dominio.empresas e on e.id = p_empresa and e.organizacion_id = p.organizacion_id
    left join dominio.precios_empresa r on r.empresa_id = e.id and r.organizacion_id = e.organizacion_id
   where p.id = p_producto;
$$;

revoke execute on function private.neto_precio_fijo(uuid, uuid, numeric) from public, anon, authenticated, service_role;

-- Neto en pesos de la escala (D6): precio de lista × (1 − %) → pesos → regla de la tienda.
create or replace function private.neto_escala(p_producto uuid, p_empresa uuid, p_pct numeric)
returns numeric
language sql
stable
security definer
set search_path = ''
as $$
  select private.neto_precio_fijo(p_producto, p_empresa, p.precio_lista * (1 - p_pct / 100))
    from dominio.productos p
   where p.id = p_producto;
$$;

revoke execute on function private.neto_escala(uuid, uuid, numeric) from public, anon, authenticated, service_role;

-- ============================================================================
-- Precio de línea (gana el más bajo, sin acumular), con la escala por cantidad
-- ============================================================================

drop function if exists private.precio_linea_venta(uuid, uuid, text, integer, numeric, timestamptz, boolean, uuid);
drop function if exists private.precio_linea_venta_calculo(uuid, uuid, text, integer, numeric, timestamptz, boolean, uuid);

create or replace function private.precio_linea_venta_calculo(
  p_producto uuid,
  p_empresa uuid,
  p_tipo_cliente text,
  p_cantidad integer,
  p_descuento numeric default 0,
  p_ahora timestamptz default now(),
  p_aplicar_descuento boolean default true,
  p_cliente uuid default null
)
returns table (
  escala_usada text,
  neto_unitario numeric,
  precio_referencia numeric,
  promocion_id uuid,
  descuento_aplicado numeric,
  alicuota_id uuid,
  alicuota_porcentaje numeric,
  alicuota_exenta boolean,
  lista_precio_id uuid,
  lista_ajuste_pct numeric,
  escala_concepto text,
  escala_unidades integer,
  escala_descuento_pct numeric
)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_p record;
  v_e record;
  v_pr_id uuid;
  v_pr_precio numeric;
  v_d numeric;
  v_normal numeric;
  v_neto_escala numeric;
  v_gana_escala boolean := false;
begin
  -- La escala por tipo de cliente (x5/x10/x50) ya no rige: se pide siempre 'x1' y la cantidad decide la escala por concepto.
  select * into v_p
    from private.precio_para_calculo(p_producto, p_empresa, 'x1', p_cliente);
  if not found then
    return;
  end if;

  -- Precio normal de la línea: la misma expresión de siempre. D6: si el precio lo fijó la lista, el descuento personal NO se aplica.
  v_d := case when p_aplicar_descuento and v_p.lista_precio_id is null then coalesce(p_descuento, 0) else 0 end;
  v_normal := round(v_p.neto * (1 - v_d / 100), 2);

  -- Escala por cantidad (D5, D6, D7): gana solo si es estrictamente menor que el precio normal y no baja de $ 0,01.
  select e.concepto, e.unidades, e.descuento_pct into v_e from private.descuento_escala_aplicable(p_producto, p_cantidad) e;
  if found then
    v_neto_escala := round(private.neto_escala(p_producto, p_empresa, v_e.descuento_pct), 2);
    if v_neto_escala is not null and v_neto_escala >= 0.01 and v_normal is not null and v_neto_escala < v_normal then
      v_normal := v_neto_escala;
      v_d := 0;
      v_gana_escala := true;
    end if;
  end if;

  -- La promoción solo se consulta cuando el precio normal existe (una sola búsqueda indexada por línea).
  if v_normal is not null then
    select f.promocion_id, f.precio into v_pr_id, v_pr_precio
      from private.promocion_vigente_fila(p_producto, p_empresa, p_ahora) f;
  end if;

  -- D7: gana el más bajo, sin acumular; la promoción solo si es ESTRICTAMENTE menor al precio normal (que ya incluye lista y escala).
  if v_normal is not null and v_pr_precio is not null and v_pr_precio < v_normal then
    return query select 'x1'::text, v_pr_precio, v_normal, v_pr_id, 0::numeric,
      v_p.alicuota_id, v_p.alicuota_porcentaje, v_p.alicuota_exenta,
      case when v_gana_escala then null else v_p.lista_precio_id end, case when v_gana_escala then null else v_p.lista_ajuste_pct end,
      null::text, null::integer, null::numeric;
  else
    return query select 'x1'::text, v_normal, null::numeric, null::uuid, v_d,
      v_p.alicuota_id, v_p.alicuota_porcentaje, v_p.alicuota_exenta,
      case when v_gana_escala then null else v_p.lista_precio_id end, case when v_gana_escala then null else v_p.lista_ajuste_pct end,
      case when v_gana_escala then v_e.concepto end, case when v_gana_escala then v_e.unidades end,
      case when v_gana_escala then v_e.descuento_pct end;
  end if;
end;
$$;

revoke execute on function private.precio_linea_venta_calculo(uuid, uuid, text, integer, numeric, timestamptz, boolean, uuid)
  from public, anon, authenticated, service_role;

comment on function private.precio_linea_venta_calculo(uuid, uuid, text, integer, numeric, timestamptz, boolean, uuid) is
  'MSF-816 + F-CLI-21 + F-PRE-27: precio de línea de venta SIN depender de la sesión de panel. Gana el más bajo sin acumular: precio normal (propio/lista del cliente/regla de la tienda con su descuento personal) o escala por cantidad (mayores unidades efectivas ≤ cantidad; solo si es estrictamente menor y no baja de $ 0,01; no suma descuento personal y deja la lista en nulo), y luego la promoción vigente si es estrictamente menor. Devuelve además la lista que fijó el precio y el snapshot de la escala aplicada. Sin execute para la API.';

drop function if exists private.precio_linea_venta(uuid, uuid, text, integer, numeric, timestamptz, boolean, uuid);

create or replace function private.precio_linea_venta(
  p_producto uuid,
  p_empresa uuid,
  p_tipo_cliente text,
  p_cantidad integer,
  p_descuento numeric default 0,
  p_ahora timestamptz default now(),
  p_aplicar_descuento boolean default true,
  p_cliente uuid default null
)
returns table (
  escala_usada text,
  neto_unitario numeric,
  precio_referencia numeric,
  promocion_id uuid,
  descuento_aplicado numeric,
  alicuota_id uuid,
  alicuota_porcentaje numeric,
  alicuota_exenta boolean,
  lista_precio_id uuid,
  lista_ajuste_pct numeric,
  escala_concepto text,
  escala_unidades integer,
  escala_descuento_pct numeric
)
language plpgsql
stable
security invoker
set search_path = ''
as $$
begin
  -- Falla cerrada: solo un `true` explícito deja pasar (un nulo cierra).
  if (select private.precio_sesion_alcanza(p_producto, p_empresa)) is not true then
    return;
  end if;

  return query
  select c.escala_usada, c.neto_unitario, c.precio_referencia, c.promocion_id, c.descuento_aplicado,
         c.alicuota_id, c.alicuota_porcentaje, c.alicuota_exenta, c.lista_precio_id, c.lista_ajuste_pct,
         c.escala_concepto, c.escala_unidades, c.escala_descuento_pct
    from private.precio_linea_venta_calculo(p_producto, p_empresa, p_tipo_cliente, p_cantidad, p_descuento, p_ahora, p_aplicar_descuento, p_cliente) c;
end;
$$;

revoke execute on function private.precio_linea_venta(uuid, uuid, text, integer, numeric, timestamptz, boolean, uuid)
  from public, anon, authenticated, service_role;

comment on function private.precio_linea_venta(uuid, uuid, text, integer, numeric, timestamptz, boolean, uuid) is
  'MSF-816 + F-CLI-21 + F-PRE-27: precio de línea de venta con la compuerta de la sesión de panel sobre precio_linea_venta_calculo. Gana el más bajo sin acumular entre precio normal, escala por cantidad y promoción vigente; devuelve la lista que fijó el precio y el snapshot de la escala aplicada. No pasa por acá el precio manual.';

-- ============================================================================
-- Líneas de venta con el snapshot de la escala (D14): mismas funciones, partiendo de su última versión vigente
-- ============================================================================

-- guardar_lineas_comprobante: última versión en 20270507440000
create or replace function public.guardar_lineas_comprobante(
  p_id uuid,
  p_lineas jsonb,
  p_actualizado_en timestamptz
)
returns dominio.comprobantes_venta
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_org uuid := (select private.organizacion_id());
  v_c dominio.comprobantes_venta;
  v_fila dominio.comprobantes_venta;
  v_tipo_cliente text;
  v_descuento numeric := 0;
  v_defecto uuid;
  v_puede_precio boolean;
  v_previas jsonb;
  v_elem jsonb;
  v_orden integer := 0;
  v_base integer := 0;
  v_texto text;
  v_producto dominio.productos;
  v_cantidad integer;
  v_deposito uuid;
  v_manual numeric;
  v_precio record;
  v_ahora timestamptz;
  v_unitario numeric;
  v_porcentaje numeric;
  v_subtotal numeric;
  v_iva numeric;
  v_total_sin numeric := 0;
  v_total_iva numeric := 0;
begin
  if v_org is null or (select auth.uid()) is null then
    raise exception 'Necesitás una sesión con organización para editar comprobantes' using errcode = '42501';
  end if;
  if p_lineas is null or jsonb_typeof(p_lineas) <> 'array' then
    raise exception 'Las líneas deben ser una lista' using errcode = '22023', hint = 'lineas';
  end if;
  if jsonb_array_length(p_lineas) > 200 then
    raise exception 'Un comprobante admite hasta 200 líneas' using errcode = '22023', hint = 'lineas';
  end if;

  select * into v_c
    from dominio.comprobantes_venta c
   where c.id = p_id and c.organizacion_id = v_org
   for update;
  if not found or v_c.empresa_id is null then
    raise exception 'El comprobante no existe' using errcode = 'PT404';
  end if;
  -- MSF-816 (FR-002, R3c): el instante del precio se toma DESPUÉS del bloqueo del comprobante (no el `now()` del
  -- inicio de la transacción): una promoción que vence mientras se esperaba el bloqueo no se cobra.
  v_ahora := clock_timestamp();
  if (select private.nivel_ventas_en_empresa(v_c.empresa_id)) <> 'edicion' then
    raise exception 'Tu rol no puede editar comprobantes de esta tienda' using errcode = '42501';
  end if;
  if not ((v_c.tipo = 'factura' and v_c.estado = 'borrador')
       or (v_c.tipo = 'presupuesto' and v_c.estado = 'pendiente')) then
    raise exception 'El comprobante ya está cerrado y no se puede modificar' using errcode = 'PT409';
  end if;
  if p_actualizado_en is distinct from v_c.updated_at then
    raise exception 'Otra persona modificó este comprobante. Recargalo para ver los cambios' using errcode = 'PT412';
  end if;

  -- F-VTA-32 (MSF-340): el descuento sale de la ficha del cliente en el servidor, nunca del payload.
  select cl.tipo, coalesce(cl.descuento, 0) into v_tipo_cliente, v_descuento
    from dominio.clientes cl
   where cl.id = v_c.cliente_id and cl.organizacion_id = v_org;
  select d.id into v_defecto
    from dominio.depositos d
    join dominio.depositos_empresas de on de.deposito_id = d.id and de.empresa_id = v_c.empresa_id
   where d.organizacion_id = v_org and d.por_defecto and d.activo;
  v_puede_precio := (select private.puede_editar_precio_en_empresa(v_c.empresa_id));

  -- Precios manuales ya guardados: un re-guardado sin permiso no puede perderlos ni cambiarlos.
  select coalesce(jsonb_agg(jsonb_build_object('producto_id', l.producto_id, 'precio', l.precio_unitario)), '[]'::jsonb)
    into v_previas
    from dominio.comprobantes_venta_lineas l
   where l.comprobante_id = v_c.id and l.precio_manual;

  -- Las líneas sin_stock (de Service) no se editan acá: se conservan y suman a los totales.
  delete from dominio.comprobantes_venta_lineas where comprobante_id = v_c.id and not sin_stock;
  select coalesce(max(l.orden), 0), coalesce(sum(l.subtotal_sin_iva), 0), coalesce(sum(l.iva), 0)
    into v_base, v_total_sin, v_total_iva
    from dominio.comprobantes_venta_lineas l
   where l.comprobante_id = v_c.id and l.organizacion_id = v_org;

  for v_elem in select e.value from jsonb_array_elements(p_lineas) as e(value) loop
    v_orden := v_orden + 1;
    if jsonb_typeof(v_elem) <> 'object' then
      raise exception 'La línea % no es válida', v_orden using errcode = '22023', hint = 'lineas';
    end if;

    -- Producto: de la organización y activo (FR-011).
    v_texto := v_elem ->> 'producto_id';
    begin
      select * into v_producto
        from dominio.productos p
       where p.id = v_texto::uuid and p.organizacion_id = v_org and p.activo;
    exception when invalid_text_representation then
      raise exception 'La línea % tiene un producto inválido', v_orden using errcode = '22023', hint = 'producto_id';
    end;
    if not found then
      raise exception 'La línea % tiene un producto que no existe o está inactivo', v_orden
        using errcode = '22023', hint = 'producto_id';
    end if;

    -- Cantidad entera mayor a cero (FR-011).
    v_texto := v_elem ->> 'cantidad';
    if v_texto is null or v_texto !~ '^[0-9]{1,7}$' or v_texto::integer < 1 then
      raise exception 'La cantidad de la línea % debe ser un entero mayor a cero', v_orden
        using errcode = '22023', hint = 'cantidad';
    end if;
    v_cantidad := v_texto::integer;

    -- Depósito de salida (FR-011, FR-013): de la organización y activo; sin elegir, el principal.
    v_texto := v_elem ->> 'deposito_id';
    if v_texto is null then
      v_deposito := v_defecto;
    else
      begin
        v_deposito := v_texto::uuid;
      exception when invalid_text_representation then
        raise exception 'La línea % tiene un depósito inválido', v_orden using errcode = '22023', hint = 'deposito_id';
      end;
    end if;
    if v_deposito is null or not exists (
      select 1 from dominio.depositos d where d.id = v_deposito and d.organizacion_id = v_org and d.activo
    ) then
      raise exception 'La línea % tiene un depósito que no existe o está inactivo', v_orden
        using errcode = '22023', hint = 'deposito_id';
    end if;
    if not exists (
      select 1 from dominio.depositos_empresas de
       where de.deposito_id = v_deposito and de.empresa_id = v_c.empresa_id and de.organizacion_id = v_org
    ) then
      raise exception 'La línea % tiene un depósito desde el que esta tienda no vende', v_orden
        using errcode = '22023', hint = 'deposito_id';
    end if;

    -- Precio manual (FR-016): número >= 0, solo con permiso o si ya estaba guardado igual.
    v_manual := null;
    if v_elem ? 'precio_manual' and jsonb_typeof(v_elem -> 'precio_manual') <> 'null' then
      if jsonb_typeof(v_elem -> 'precio_manual') <> 'number' then
        raise exception 'El precio de la línea % debe ser un número de cero o más', v_orden
          using errcode = '22023', hint = 'precio_manual';
      end if;
      v_manual := round((v_elem ->> 'precio_manual')::numeric, 2);
      if v_manual < 0 or v_manual >= 1000000000000 then
        raise exception 'El precio de la línea % debe ser un número de cero o más', v_orden
          using errcode = '22023', hint = 'precio_manual';
      end if;
      if not v_puede_precio and not exists (
        select 1 from jsonb_array_elements(v_previas) q
         where (q.value ->> 'producto_id')::uuid = v_producto.id and (q.value ->> 'precio')::numeric = v_manual
      ) then
        raise exception 'Tu rol no puede editar precios' using errcode = '42501', hint = 'precio_manual';
      end if;
    end if;

    -- Precio, escala e IVA (FR-014, FR-015): los calcula el servidor con la función única de precio de línea
    -- (MSF-816): escala/propio/lista con el descuento del cliente, o la promoción vigente de la tienda del
    -- comprobante si es menor (sin acumular). El precio manual manda siempre y no lleva referencia.
    select * into v_precio
      from private.precio_linea_venta(v_producto.id, v_c.empresa_id, v_tipo_cliente, v_cantidad, v_descuento, v_ahora, true, v_c.cliente_id);
    if not found then
      raise exception 'No pudimos calcular el precio de la línea %', v_orden using errcode = '22023', hint = 'producto_id';
    end if;
    v_unitario := coalesce(v_manual, v_precio.neto_unitario);
    if v_unitario is null then
      raise exception 'El producto de la línea % no tiene precio en pesos (falta la cotización del dólar)', v_orden
        using errcode = '22023', hint = 'producto_id';
    end if;
    -- F-CLI-21: una lista con descuento fuerte sobre un producto muy barato puede redondear a cero; la tienda lo marca `sin_precio`
    -- (neto <= 0) y el panel no cobra $0 por esa vía. Solo aplica cuando fijó el precio la lista (no cambia nada sin lista).
    if v_manual is null and v_precio.lista_precio_id is not null and v_unitario <= 0 then
      raise exception 'El producto «%» (línea %) queda sin precio con la lista de precios del cliente (el descuento lo lleva a cero)', v_producto.nombre, v_orden
        using errcode = '22023', hint = 'producto_id';
    end if;
    v_porcentaje := case when v_precio.alicuota_exenta then 0 else coalesce(v_precio.alicuota_porcentaje, 0) end;
    v_subtotal := round(v_unitario * v_cantidad, 2);
    if v_subtotal >= 1000000000000 then
      raise exception 'El importe de la línea % es demasiado grande', v_orden using errcode = '22023', hint = 'cantidad';
    end if;
    v_iva := round(v_subtotal * v_porcentaje / 100, 2);

    insert into dominio.comprobantes_venta_lineas (
      organizacion_id, comprobante_id, orden, producto_id, descripcion, codigo, cantidad, precio_unitario, escala,
      precio_manual, alicuota_id, alicuota_porcentaje, deposito_id, a_pedido, subtotal_sin_iva, iva,
      descuento_pct, precio_referencia, promocion_id, lista_precio_id, lista_ajuste_pct, escala_concepto, escala_unidades, escala_descuento_pct
    )
    values (
      v_org, v_c.id, v_base + v_orden, v_producto.id, v_producto.nombre, v_producto.sku, v_cantidad, v_unitario,
      v_precio.escala_usada, v_manual is not null, v_precio.alicuota_id, v_porcentaje, v_deposito,
      v_producto.disponibilidad_manual is not distinct from 'a_pedido', v_subtotal, v_iva,
      case when v_manual is null then v_precio.descuento_aplicado else 0 end,
      case when v_manual is null then v_precio.precio_referencia end,
      case when v_manual is null then v_precio.promocion_id end,
      case when v_manual is null then v_precio.lista_precio_id end,
      case when v_manual is null then v_precio.lista_ajuste_pct end,
      case when v_manual is null then v_precio.escala_concepto end,
      case when v_manual is null then v_precio.escala_unidades end,
      case when v_manual is null then v_precio.escala_descuento_pct end
    );

    v_total_sin := v_total_sin + v_subtotal;
    v_total_iva := v_total_iva + v_iva;
  end loop;

  if v_total_sin + v_total_iva >= 1000000000000 then
    raise exception 'El total del comprobante es demasiado grande' using errcode = '22023', hint = 'lineas';
  end if;

  update dominio.comprobantes_venta
     set total_sin_iva = v_total_sin,
         total_con_iva = v_total_sin + v_total_iva,
         updated_at = clock_timestamp()
   where id = v_c.id
  returning * into v_fila;

  perform private.registrar_actividad(
    'comprobante.editado',
    format('Actualizó las líneas de %s %s', case v_fila.tipo when 'factura' then 'la factura' else 'el presupuesto' end, v_fila.numero),
    v_fila.empresa_id
  );
  return v_fila;
end;
$$;

-- copiar_presupuesto: última versión en 20270507490000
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
      from private.precio_linea_venta(v_producto.id, v_o.empresa_id, v_tipo_cliente, v_linea.cantidad, v_descuento, v_ahora, true, v_o.cliente_id);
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
      descuento_pct, precio_referencia, promocion_id, lista_precio_id, lista_ajuste_pct, escala_concepto, escala_unidades, escala_descuento_pct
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
      case when v_linea.precio_manual then null else v_precio.escala_descuento_pct end
    );
    v_total_sin := v_total_sin + v_subtotal;
    v_total_iva := v_total_iva + v_iva;
  end loop;

  update dominio.comprobantes_venta
     set total_sin_iva = v_total_sin,
         total_con_iva = v_total_sin + v_total_iva,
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

-- facturar_presupuesto: última versión en 20270507460000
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
    total_sin_iva, total_con_iva, canal, operador_id, forma_pago_id, envio_id, contacto_id, origen_presupuesto_id
  )
  values (
    v_org, v_p.empresa_id, v_p.cliente_id, 'factura', lpad(v_numero::text, 8, '0'), v_numero, v_hoy, 'borrador',
    0, 0, v_p.canal, v_actor, v_forma_pago, v_envio, v_p.contacto_id, v_p.id
  )
  returning * into v_f;

  -- Líneas congeladas: todo se copia tal cual; solo el depósito se reemplaza si la tienda ya no lo usa. El costo y la cotización
  -- los fija la confirmación, como en cualquier factura.
  insert into dominio.comprobantes_venta_lineas (
    organizacion_id, comprobante_id, orden, producto_id, descripcion, codigo, cantidad, precio_unitario, escala,
    precio_manual, alicuota_id, alicuota_porcentaje, deposito_id, a_pedido, subtotal_sin_iva, iva,
    descuento_pct, sin_stock, precio_referencia, promocion_id, lista_precio_id, lista_ajuste_pct, escala_concepto, escala_unidades, escala_descuento_pct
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
         l.escala_concepto, l.escala_unidades, l.escala_descuento_pct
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

-- emitir_nota_credito: última versión en 20270507460000 (hereda el snapshot de la línea original)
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
        escala_concepto, escala_unidades, escala_descuento_pct
      )
      values (
        v_org, v_nota.id, v_l.orden, v_l.producto_id, v_l.descripcion, v_l.codigo, v_item.cantidad, v_l.precio_unitario,
        v_l.escala, v_l.precio_manual, v_l.alicuota_id, v_l.alicuota_porcentaje, v_l.deposito_id, v_l.a_pedido, v_sub, v_iva, v_l.sin_stock,
        v_l.escala_concepto, v_l.escala_unidades, v_l.escala_descuento_pct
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

comment on function private.precio_linea_venta(uuid, uuid, text, integer, numeric, timestamptz, boolean, uuid) is
  'Precio de línea. p_tipo_cliente se conserva solo por compatibilidad con los llamadores: desde F-PRE-27 el motor pide siempre x1 y la escala rige por cantidad para todos los clientes.';
comment on function private.precio_linea_venta_calculo(uuid, uuid, text, integer, numeric, timestamptz, boolean, uuid) is
  'Cálculo del precio de línea. p_tipo_cliente se conserva solo por compatibilidad con los llamadores: desde F-PRE-27 el motor pide siempre x1 y la escala rige por cantidad para todos los clientes.';
