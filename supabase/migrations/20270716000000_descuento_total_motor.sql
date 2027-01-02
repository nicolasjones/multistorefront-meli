-- F-PRE-23 (MSF-1080, épica MSF-1078, spec descuento-por-total), fase 2: el motor de precio aplica el descuento por total de la compra.
--
-- ESTA MIGRACIÓN PUEDE CAMBIAR LO QUE SE COBRA, PERO NACE APAGADA: todo el cálculo del tramo queda detrás de la bandera `descuento_total`
-- (`public.banderas_plataforma`), que esta migración crea con `activa = false` y que NINGUNA migración enciende (D21): la enciende el equipo
-- técnico por SQL, entorno por entorno (`docs/deployment.md`). Apagada —o con la tienda apagada, sin tramos, o sin un tramo alcanzado— cada
-- función se comporta exactamente como antes (pgTAP de paridad). Para apagarla: `update public.banderas_plataforma set activa = false where clave = 'descuento_total'`.
--
-- Esquema (Principio VII, re-verificado objeto por objeto):
--   dominio.comprobantes_venta         ALTERADA (aditiva)  dominio  tres columnas nulables del snapshot del encabezado: total de la compra con IVA,
--                                                                   «Compra desde» del tramo que rigió y su %. Dato de negocio por comprobante.
--   dominio.comprobantes_venta_lineas  ALTERADA (aditiva)  dominio  dos columnas nulables: % del tramo que rigió en la línea y precio de lista
--                                                                   de la tienda (base del total). SIN `select` para `authenticated` (D34): se leen por `obtener_comprobante`.
--   public.banderas_plataforma         fila nueva            public   plataforma genérica: la bandera `descuento_total`.
--   private.descuento_total_activo / tramo_descuento_total / descuento_total_aplicable / total_referencia_comprobante (2 firmas)   private  cálculo
--                                      interno, `security definer`, `search_path = ''`, sin `execute` para ningún rol de la API (D25).
--   private.precio_linea_venta_calculo / precio_linea_venta   private  se recrean (9 argumentos, 2 columnas más), sin `execute` para la API (D35).
--   public.guardar_lineas_comprobante / obtener_comprobante   public   RPC existentes (mismas firmas): guardan y leen el snapshot.
--   private.lineas_con_promocion_desactualizada               private  la guarda de confirmar también vigila el tramo y el tope (D12).
--
-- Inventario de cuerpos de partida (T010; cada objeto parte de su ÚLTIMA versión vigente, verificada con `grep` sobre `supabase/migrations` y
-- sobre `origin/dokploy` al implementar; ninguna migración posterior las redefine):
--   private.precio_linea_venta_calculo / private.precio_linea_venta   20270619000400 (se recrean con `drop function` de la firma de 8 argumentos)
--   public.guardar_lineas_comprobante                                 20270619000400 (dos pasadas, D26; llamadores: lib/ventasLineas.ts y el mostrador)
--   public.obtener_comprobante                                        20270619000700
--   private.lineas_con_promocion_desactualizada                       20270604000000 (llamador: confirmar_comprobante)
--   private.descuento_con_tope (tope del producto, MSF-1088)          20270617000000 (SIN CAMBIOS; lo llama `descuento_total_aplicable`)
--   private.neto_escala / private.precio_para_calculo                 20270619000400 / 20270616000400 (SIN CAMBIOS)
--   public.copiar_presupuesto                                         20270619000400: SIN CAMBIOS de lógica (D37): llama al motor sin total por el
--                                                                      `default null` y `select * into` absorbe las columnas nuevas; la copia del total llega en F-PRE-25.
--   public.facturar_presupuesto, public.emitir_nota_credito           20270619000400: SIN CAMBIOS (F-PRE-25).
--   private.motor_presupuesto_tienda (tienda y su presupuesto)        20270619000420: SIN CAMBIOS (D16): llama al motor sin total.
--   public.buscar_productos_mostrador                                 20270711000100: SIN CAMBIOS: llama a `precio_linea_venta` con 8 argumentos posicionales (sin total).
--
-- Reglas: D4 (el total es con IVA y antes de descuentos: precio de la tienda sin lista, descuento personal, escala ni promoción, con el IVA
-- redondeado por línea), D5 (precio manual, sin catálogo o `sin_stock` no suman ni reciben), D6 (rige el tramo de mayor «Compra desde» ≤ total),
-- D7 (rige el menor: cada candidato desplaza al anterior solo si es ESTRICTAMENTE menor; orden normal → escala → total → promoción), D8 (el
-- «Descuento máximo» del producto topa el %, en un solo punto), D9 (el neto del tramo usa la cadena de `neto_escala`), D10 (qué se congela),
-- D12 (guarda), D23 (el cliente nunca elige el tramo: ninguna firma pública gana parámetros), D26 (dos pasadas), D35 (revoke de las firmas nuevas).
--
-- Migración aditiva.
-- Reversión: (migración posterior; exportar antes los datos; nada se destruye en el PR que lo crea):
--   1) apagar la bandera ya revierte el comportamiento sin migrar: update public.banderas_plataforma set activa = false where clave = 'descuento_total';
--   2) restaurar los cuerpos de `guardar_lineas_comprobante` y `precio_linea_venta(_calculo)` (8 argumentos) desde 20270619000400, de `obtener_comprobante` desde
--      20270619000700 y de `lineas_con_promocion_desactualizada` desde 20270604000000 (con `drop function` de las firmas de 9 argumentos);
--   3) drop function private.total_referencia_comprobante(uuid, uuid[], integer[]), private.total_referencia_comprobante(uuid),
--      private.descuento_total_aplicable(uuid, numeric), private.tramo_descuento_total(uuid, numeric), private.descuento_total_activo(uuid);
--   4) delete from private.exportacion_total_columnas where esquema = 'dominio' and columna in ('total_referencia_con_iva', 'total_tramo_desde',
--      'total_tramo_pct', 'total_descuento_pct', 'precio_lista_unitario');
--      (el drop column de la cabecera también elimina su grant de columnas)
--   5) alter table dominio.comprobantes_venta drop column total_referencia_con_iva, drop column total_tramo_desde, drop column total_tramo_pct;
--      alter table dominio.comprobantes_venta_lineas drop column total_descuento_pct, drop column precio_lista_unitario;
--   6) delete from public.banderas_plataforma where clave = 'descuento_total';

-- ============================================================================
-- Bandera (apagada; ninguna migración la enciende, D21)
-- ============================================================================

insert into public.banderas_plataforma (clave, activa, descripcion) values
  ('descuento_total', false, 'Descuento por total de la compra (MSF-1078): el motor de precio aplica los tramos de cada tienda al guardar las líneas de un comprobante. Apagada por defecto; la enciende el equipo técnico por SQL, entorno por entorno (desarrollo, staging, producción).')
on conflict (clave) do nothing;

-- ============================================================================
-- Snapshot del descuento por total en el comprobante y en sus líneas (D10, D15)
-- ============================================================================

alter table dominio.comprobantes_venta
  add column if not exists total_referencia_con_iva numeric(18, 2)
    constraint comprobantes_venta_total_referencia_rango check (total_referencia_con_iva is null or total_referencia_con_iva >= 0),
  add column if not exists total_tramo_desde numeric(14, 2)
    constraint comprobantes_venta_total_tramo_desde_rango check (total_tramo_desde is null or (total_tramo_desde > 0 and total_tramo_desde < 1000000000000)),
  add column if not exists total_tramo_pct numeric(5, 2)
    constraint comprobantes_venta_total_tramo_pct_rango check (total_tramo_pct is null or (total_tramo_pct > 0 and total_tramo_pct < 100));

alter table dominio.comprobantes_venta
  add constraint comprobantes_venta_total_tramo_par check ((total_tramo_desde is null) = (total_tramo_pct is null));

-- La cabecera tiene grant de columnas para authenticated (envio_transporte.test.sql exige que toda columna no de envío sea legible); el RLS sigue filtrando por organización.
grant select (total_referencia_con_iva, total_tramo_desde, total_tramo_pct) on dominio.comprobantes_venta to authenticated;

comment on column dominio.comprobantes_venta.total_referencia_con_iva is
  'F-PRE-23: total de la compra con IVA y antes de descuentos con el que se eligió el tramo (snapshot al guardar las líneas). Nulo si la tienda estaba apagada o sin tramos, o el comprobante es anterior.';
comment on column dominio.comprobantes_venta.total_tramo_desde is
  'F-PRE-23: «Compra desde» del tramo del descuento por total que rigió (snapshot). Nulo si no se alcanzó ningún tramo.';
comment on column dominio.comprobantes_venta.total_tramo_pct is
  'F-PRE-23: % del tramo del descuento por total que rigió, antes del tope de cada producto (snapshot). Nulo si no se alcanzó ningún tramo.';

alter table dominio.comprobantes_venta_lineas
  add column if not exists total_descuento_pct numeric(5, 2)
    constraint comprobantes_venta_lineas_total_descuento_rango check (total_descuento_pct is null or (total_descuento_pct > 0 and total_descuento_pct < 100)),
  add column if not exists precio_lista_unitario numeric(14, 2)
    constraint comprobantes_venta_lineas_precio_lista_rango check (precio_lista_unitario is null or precio_lista_unitario >= 0);

comment on column dominio.comprobantes_venta_lineas.total_descuento_pct is
  'F-PRE-23: % del descuento por total que fijó el precio de la línea, ya topado por el descuento máximo del producto (snapshot). Nulo si no rigió. Sin select para authenticated: se lee por obtener_comprobante.';
comment on column dominio.comprobantes_venta_lineas.precio_lista_unitario is
  'F-PRE-23: precio de la tienda sin lista del cliente, descuento personal, escala ni promoción (base del total de la compra y del ahorro). Nulo si la tienda no tenía descuento por total. Sin select para authenticated: se lee por obtener_comprobante.';

-- Exportación total (MSF-817): decisión por columna de las cinco columnas nuevas (datos de negocio sin secretos).
insert into private.exportacion_total_columnas (esquema, tabla, columna, exportar, motivo) values
  ('dominio', 'comprobantes_venta', 'total_referencia_con_iva', true, null),
  ('dominio', 'comprobantes_venta', 'total_tramo_desde', true, null),
  ('dominio', 'comprobantes_venta', 'total_tramo_pct', true, null),
  ('dominio', 'comprobantes_venta_lineas', 'total_descuento_pct', true, null),
  ('dominio', 'comprobantes_venta_lineas', 'precio_lista_unitario', true, null)
on conflict do nothing;

-- ============================================================================
-- Funciones private del descuento por total (D25: sin execute para ningún rol de la API)
-- ============================================================================

-- ¿Rige el descuento por total en la tienda? Bandera encendida, interruptor de la tienda encendido y al menos un tramo cargado.
create or replace function private.descuento_total_activo(p_empresa uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select private.bandera_activa('descuento_total')
     and exists (
       select 1
         from dominio.descuento_total_config c
         join dominio.descuento_total_tramos t on t.empresa_id = c.empresa_id and t.organizacion_id = c.organizacion_id
        where c.empresa_id = p_empresa and c.activo
     );
$$;

revoke execute on function private.descuento_total_activo(uuid) from public, anon, authenticated, service_role;

-- ÚNICA lectura de los tramos en el cálculo (D6): el de mayor «Compra desde» menor o igual al total (el borde entra). Sin filas si la
-- bandera o la tienda están apagadas, el total es nulo o ningún tramo se alcanza.
create or replace function private.tramo_descuento_total(p_empresa uuid, p_total numeric)
returns table (desde numeric, descuento_pct numeric)
language sql
stable
security definer
set search_path = ''
as $$
  select t.desde, t.descuento_pct
    from dominio.descuento_total_config c
    join dominio.descuento_total_tramos t on t.empresa_id = c.empresa_id and t.organizacion_id = c.organizacion_id
   where c.empresa_id = p_empresa
     and c.activo
     and p_total is not null
     and t.desde <= p_total
     and private.bandera_activa('descuento_total')
   order by t.desde desc
   limit 1;
$$;

revoke execute on function private.tramo_descuento_total(uuid, numeric) from public, anon, authenticated, service_role;

-- ÚNICO lugar donde se decide el % aplicable de un tramo (D8): acá engancha el tope del «Descuento máximo» del producto (MSF-1088).
-- Gemela de `descuento_escala_aplicable`. Producto inexistente: nulo.
create or replace function private.descuento_total_aplicable(p_producto uuid, p_pct numeric)
returns numeric
language sql
stable
security definer
set search_path = ''
as $$
  select private.descuento_con_tope(p_producto, p.organizacion_id, p_pct)
    from dominio.productos p
   where p.id = p_producto;
$$;

revoke execute on function private.descuento_total_aplicable(uuid, numeric) from public, anon, authenticated, service_role;

-- Total de la compra con IVA y antes de descuentos (D4): por cada línea, round(precio de la tienda sin lista × cantidad, 2) más el IVA de la
-- línea redondeado por línea (alícuota propia; exenta = 0), como `guardar_lineas_comprobante`. El precio es el de `precio_para_calculo(…, 'x1', null)`
-- (precio propio de la tienda o regla de la tienda sobre el precio de lista): sin lista del cliente, descuento personal, escala ni promoción.
-- Recibe SOLO las líneas elegibles ya validadas (D5, D26). Una línea sin precio en pesos (falta la cotización) no suma. Sin líneas: 0.
create or replace function private.total_referencia_comprobante(p_empresa uuid, p_productos uuid[], p_cantidades integer[])
returns numeric
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(sum(s.subtotal + round(s.subtotal * s.porcentaje / 100, 2)), 0)
    from unnest(p_productos, p_cantidades) as u(producto_id, cantidad)
   cross join lateral (
     select round(round(c.neto, 2) * u.cantidad, 2) as subtotal,
            case when c.alicuota_exenta then 0 else coalesce(c.alicuota_porcentaje, 0) end as porcentaje
       from private.precio_para_calculo(u.producto_id, p_empresa, 'x1', null) c
      where c.neto is not null
   ) s;
$$;

revoke execute on function private.total_referencia_comprobante(uuid, uuid[], integer[]) from public, anon, authenticated, service_role;

-- Versión sobre las filas GUARDADAS de un comprobante (la usa la guarda de confirmar): las líneas de catálogo sin precio manual y sin `sin_stock`.
create or replace function private.total_referencia_comprobante(p_comprobante uuid)
returns numeric
language sql
stable
security definer
set search_path = ''
as $$
  select private.total_referencia_comprobante(
           c.empresa_id,
           array(select l.producto_id from dominio.comprobantes_venta_lineas l
                  where l.comprobante_id = c.id and l.organizacion_id = c.organizacion_id
                    and not l.precio_manual and not l.sin_stock and l.producto_id is not null
                  order by l.orden),
           array(select l.cantidad from dominio.comprobantes_venta_lineas l
                  where l.comprobante_id = c.id and l.organizacion_id = c.organizacion_id
                    and not l.precio_manual and not l.sin_stock and l.producto_id is not null
                  order by l.orden))
    from dominio.comprobantes_venta c
   where c.id = p_comprobante;
$$;

revoke execute on function private.total_referencia_comprobante(uuid) from public, anon, authenticated, service_role;

-- ============================================================================
-- Precio de línea: rige el menor, sin sumar (normal → escala → total → promoción), con el descuento por total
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
  p_cliente uuid default null,
  p_total_referencia numeric default null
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
  escala_descuento_pct numeric,
  total_descuento_pct numeric,
  precio_lista_unitario numeric
)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_p record;
  v_e record;
  v_t record;
  v_pr_id uuid;
  v_pr_precio numeric;
  v_d numeric;
  v_normal numeric;
  v_neto_escala numeric;
  v_gana_escala boolean := false;
  v_dt boolean := false;
  v_pct_total numeric;
  v_neto_total numeric;
  v_gana_total boolean := false;
  v_lista_unit numeric;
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

  -- Descuento por total (MSF-1078, D6 a D9): solo con un total informado y con la bandera y la tienda encendidas. El tramo, topado por el
  -- máximo del producto, compite como un candidato más: gana solo si es ESTRICTAMENTE menor que el mejor hasta acá (en un empate rige el
  -- orden normal → escala → total). Sin total (`null`) la función es exactamente la de antes.
  v_dt := p_total_referencia is not null and private.descuento_total_activo(p_empresa);
  if v_dt then
    -- Precio de lista de la tienda (sin lista del cliente, descuento personal, escala ni promoción): base del total y del ahorro (D4, D32).
    select round(l.neto, 2) into v_lista_unit
      from private.precio_para_calculo(p_producto, p_empresa, 'x1', null) l;

    select t.desde, t.descuento_pct into v_t from private.tramo_descuento_total(p_empresa, p_total_referencia) t;
    if found then
      v_pct_total := private.descuento_total_aplicable(p_producto, v_t.descuento_pct);
      if v_pct_total is not null and v_pct_total > 0 then
        v_neto_total := round(private.neto_escala(p_producto, p_empresa, v_pct_total), 2);
        if v_neto_total is not null and v_neto_total >= 0.01 and v_normal is not null and v_neto_total < v_normal then
          v_normal := v_neto_total;
          v_d := 0;
          v_gana_escala := false;
          v_gana_total := true;
        end if;
      end if;
    end if;
  end if;

  -- La promoción solo se consulta cuando el precio normal existe (una sola búsqueda indexada por línea).
  if v_normal is not null then
    select f.promocion_id, f.precio into v_pr_id, v_pr_precio
      from private.promocion_vigente_fila(p_producto, p_empresa, p_ahora) f;
  end if;

  -- D7: gana el más bajo, sin acumular; la promoción solo si es ESTRICTAMENTE menor al precio normal (que ya incluye lista, escala y total).
  if v_normal is not null and v_pr_precio is not null and v_pr_precio < v_normal then
    return query select 'x1'::text, v_pr_precio, v_normal, v_pr_id, 0::numeric,
      v_p.alicuota_id, v_p.alicuota_porcentaje, v_p.alicuota_exenta,
      case when v_gana_escala or v_gana_total then null else v_p.lista_precio_id end,
      case when v_gana_escala or v_gana_total then null else v_p.lista_ajuste_pct end,
      null::text, null::integer, null::numeric,
      null::numeric, v_lista_unit;
  else
    return query select 'x1'::text, v_normal, null::numeric, null::uuid, v_d,
      v_p.alicuota_id, v_p.alicuota_porcentaje, v_p.alicuota_exenta,
      case when v_gana_escala or v_gana_total then null else v_p.lista_precio_id end,
      case when v_gana_escala or v_gana_total then null else v_p.lista_ajuste_pct end,
      case when v_gana_escala then v_e.concepto end, case when v_gana_escala then v_e.unidades end,
      case when v_gana_escala then v_e.descuento_pct end,
      case when v_gana_total then v_pct_total end, v_lista_unit;
  end if;
end;
$$;

revoke execute on function private.precio_linea_venta_calculo(uuid, uuid, text, integer, numeric, timestamptz, boolean, uuid, numeric)
  from public, anon, authenticated, service_role;

comment on function private.precio_linea_venta_calculo(uuid, uuid, text, integer, numeric, timestamptz, boolean, uuid, numeric) is
  'MSF-816 + F-CLI-21 + F-PRE-27 + F-PRE-23: precio de línea de venta SIN depender de la sesión de panel. Gana el más bajo sin acumular: precio normal (propio/lista del cliente/regla de la tienda con su descuento personal), escala por cantidad y descuento por total (este último solo con p_total_referencia y la bandera descuento_total encendida; cada uno solo si es estrictamente menor y no baja de $ 0,01; no suman descuento personal y dejan la lista en nulo), y luego la promoción vigente si es estrictamente menor. Devuelve además la lista que fijó el precio, el snapshot de la escala, el % del tramo que rigió y el precio de lista de la tienda. Sin p_total_referencia (null) es idéntica a la anterior. Sin execute para la API.';

create or replace function private.precio_linea_venta(
  p_producto uuid,
  p_empresa uuid,
  p_tipo_cliente text,
  p_cantidad integer,
  p_descuento numeric default 0,
  p_ahora timestamptz default now(),
  p_aplicar_descuento boolean default true,
  p_cliente uuid default null,
  p_total_referencia numeric default null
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
  escala_descuento_pct numeric,
  total_descuento_pct numeric,
  precio_lista_unitario numeric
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
         c.escala_concepto, c.escala_unidades, c.escala_descuento_pct, c.total_descuento_pct, c.precio_lista_unitario
    from private.precio_linea_venta_calculo(p_producto, p_empresa, p_tipo_cliente, p_cantidad, p_descuento, p_ahora, p_aplicar_descuento, p_cliente, p_total_referencia) c;
end;
$$;

revoke execute on function private.precio_linea_venta(uuid, uuid, text, integer, numeric, timestamptz, boolean, uuid, numeric)
  from public, anon, authenticated, service_role;

comment on function private.precio_linea_venta(uuid, uuid, text, integer, numeric, timestamptz, boolean, uuid, numeric) is
  'MSF-816 + F-CLI-21 + F-PRE-27 + F-PRE-23: precio de línea de venta con la compuerta de la sesión de panel sobre precio_linea_venta_calculo. Gana el más bajo sin acumular entre precio normal, escala por cantidad, descuento por total (con p_total_referencia y la bandera descuento_total encendida) y promoción vigente; devuelve la lista que fijó el precio, el snapshot de la escala, el % del tramo y el precio de lista de la tienda. No pasa por acá el precio manual.';

-- ============================================================================
-- Líneas de venta con el snapshot del descuento por total: partiendo de la última versión vigente de cada función
-- ============================================================================

-- guardar_lineas_comprobante: última versión en 20270619000400. Dos pasadas (D26): 1) valida cada línea con el código de siempre; 2) calcula el
-- total sobre las líneas validadas y guarda el precio de cada una con ese total. La firma NO gana parámetros (D23).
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
  -- F-PRE-23 (D26): pasada 1 = validar y juntar las líneas; pasada 2 = calcular y guardar con el total de la compra.
  v_prods uuid[] := '{}';
  v_cants integer[] := '{}';
  v_deps uuid[] := '{}';
  v_mans numeric[] := '{}';
  v_tp uuid[];
  v_tc integer[];
  v_i integer;
  v_dt boolean;
  v_total_ref numeric;
  v_tramo_desde numeric;
  v_tramo_pct numeric;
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

    -- Línea validada: se junta para la pasada 2 (el precio manual no autorizado ya falló arriba y nunca llega a contarse).
    v_prods := array_append(v_prods, v_producto.id);
    v_cants := array_append(v_cants, v_cantidad);
    v_deps := array_append(v_deps, v_deposito);
    v_mans := array_append(v_mans, v_manual);
  end loop;

  -- F-PRE-23 (D4, D5, D26): total de la compra con IVA antes de descuentos, SOLO sobre las líneas validadas de catálogo sin precio manual
  -- (las `sin_stock` ya guardadas no suman). Lo calcula el servidor; un total o % del payload no existe ni se lee (D23). Con la bandera, la
  -- tienda apagada o sin tramos no se calcula nada y el motor recibe `null` (idéntico al comportamiento anterior).
  v_dt := private.descuento_total_activo(v_c.empresa_id);
  if v_dt then
    select coalesce(array_agg(u.p order by u.i), '{}'), coalesce(array_agg(u.c order by u.i), '{}')
      into v_tp, v_tc
      from unnest(v_prods, v_cants, v_mans) with ordinality as u(p, c, m, i)
     where u.m is null;
    v_total_ref := private.total_referencia_comprobante(v_c.empresa_id, v_tp, v_tc);
    select t.desde, t.descuento_pct into v_tramo_desde, v_tramo_pct
      from private.tramo_descuento_total(v_c.empresa_id, v_total_ref) t;
  end if;

  for v_i in 1 .. coalesce(array_length(v_prods, 1), 0) loop
    v_orden := v_i;
    v_cantidad := v_cants[v_i];
    v_deposito := v_deps[v_i];
    v_manual := v_mans[v_i];
    select * into v_producto from dominio.productos p where p.id = v_prods[v_i] and p.organizacion_id = v_org;

    -- Precio, escala e IVA (FR-014, FR-015): los calcula el servidor con la función única de precio de línea
    -- (MSF-816): escala/propio/lista con el descuento del cliente, o la promoción vigente de la tienda del
    -- comprobante si es menor (sin acumular). El precio manual manda siempre y no lleva referencia.
    select * into v_precio
      from private.precio_linea_venta(v_producto.id, v_c.empresa_id, v_tipo_cliente, v_cantidad, v_descuento, v_ahora, true, v_c.cliente_id,
                                       case when v_dt then v_total_ref end);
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
      descuento_pct, precio_referencia, promocion_id, lista_precio_id, lista_ajuste_pct, escala_concepto, escala_unidades, escala_descuento_pct,
      total_descuento_pct, precio_lista_unitario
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
      case when v_manual is null then v_precio.escala_descuento_pct end,
      case when v_manual is null then v_precio.total_descuento_pct end,
      case when v_manual is null then v_precio.precio_lista_unitario end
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
         -- D10: tienda apagada o sin tramos = todo nulo; encendida con tramos = el total (0 sin líneas elegibles) y el tramo (nulo si no se alcanza).
         total_referencia_con_iva = case when v_dt then v_total_ref end,
         total_tramo_desde = v_tramo_desde,
         total_tramo_pct = v_tramo_pct,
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


-- obtener_comprobante: última versión en 20270619000700. Agrega las claves del snapshot (líneas y encabezado); un comprobante anterior devuelve nulos.
CREATE OR REPLACE FUNCTION public.obtener_comprobante(p_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_org uuid := (select private.organizacion_id());
  v_c dominio.comprobantes_venta;
  v_nivel text;
  v_resultado jsonb;
begin
  if v_org is null or (select auth.uid()) is null then
    raise exception 'Necesitás una sesión con organización para ver comprobantes' using errcode = '42501';
  end if;
  select * into v_c from dominio.comprobantes_venta c where c.id = p_id and c.organizacion_id = v_org;
  if not found or v_c.empresa_id is null then
    raise exception 'El comprobante no existe' using errcode = 'PT404';
  end if;
  v_nivel := (select private.nivel_ventas_en_empresa(v_c.empresa_id));
  if v_nivel not in ('lectura', 'edicion') then
    raise exception 'Tu rol no puede ver comprobantes de esta tienda' using errcode = '42501';
  end if;

  select jsonb_build_object(
    'id', v_c.id,
    'tipo', v_c.tipo,
    'numero', v_c.numero,
    'estado', v_c.estado,
    'empresa_id', v_c.empresa_id,
    'empresa', e.nombre,
    'cliente', jsonb_build_object(
      'id', cl.id,
      'nombre', cl.nombre,
      'documento', cl.documento,
      'direccion', nullif(btrim(concat_ws(', ', nullif(cl.direccion, ''), nullif(cl.localidad, ''), nullif(cl.provincia, ''))), ''),
      'tipo', cl.tipo,
      'es_consumidor_final', cl.es_consumidor_final
    ),
    'canal', v_c.canal,
    'fecha', v_c.fecha,
    'valido_hasta', v_c.valido_hasta,
    'operador_id', v_c.operador_id,
    'operador', case when exists (select 1 from dominio.presupuestos_tienda pt where pt.comprobante_id = v_c.id and pt.organizacion_id = v_c.organizacion_id)
                     then 'Tienda online (cliente)'
                     else coalesce(nullif(btrim(concat_ws(' ', p.nombre, p.apellido)), ''), 'Usuario sin nombre') end,
    'de_tienda', exists (select 1 from dominio.presupuestos_tienda pt where pt.comprobante_id = v_c.id and pt.organizacion_id = v_c.organizacion_id),
    'forma_pago_id', v_c.forma_pago_id,
    'envio_id', v_c.envio_id,
    'origen_tipo', v_c.origen_tipo,
    'origen_id', v_c.origen_id,
    'origen_numero', case when v_c.origen_tipo = 'reparacion'
        and (select private.nivel_seccion('service_tecnico')) in ('lectura', 'edicion') then (
      select private.codigo_reparacion(r.numero) from dominio.reparaciones r
       where r.id = v_c.origen_id and r.organizacion_id = v_org) end,
    'lineas', coalesce((
      select jsonb_agg(
        jsonb_build_object(
          'id', l.id,
          'orden', l.orden,
          'producto_id', l.producto_id,
          'descripcion', l.descripcion,
          'codigo', l.codigo,
          'cantidad', l.cantidad,
          'precio_unitario', l.precio_unitario,
          'escala', l.escala,
          'precio_manual', l.precio_manual,
          'descuento_pct', l.descuento_pct,
          'escala_concepto', l.escala_concepto,
          'escala_unidades', l.escala_unidades,
          'escala_descuento_pct', l.escala_descuento_pct,
          'total_descuento_pct', l.total_descuento_pct,
          'precio_lista_unitario', l.precio_lista_unitario,
          'precio_referencia', l.precio_referencia,
          'lista_ajuste_pct', l.lista_ajuste_pct,
          'lista_nombre', lp.nombre,
          'alicuota_porcentaje', l.alicuota_porcentaje,
          'deposito_id', l.deposito_id,
          'deposito', d.nombre,
          'a_pedido', l.a_pedido,
          'sin_stock', l.sin_stock,
          'stock', coalesce(x.cantidad, 0),
          'reservado', coalesce(x.reservado, 0),
          'subtotal_sin_iva', l.subtotal_sin_iva,
          'iva', l.iva
        )
        order by l.orden
      )
      from dominio.comprobantes_venta_lineas l
      left join dominio.depositos d on d.id = l.deposito_id and d.organizacion_id = l.organizacion_id
      left join dominio.listas_precios lp on lp.id = l.lista_precio_id and lp.organizacion_id = l.organizacion_id
      left join dominio.existencias_deposito x
        on x.producto_id = l.producto_id and x.deposito_id = l.deposito_id and x.organizacion_id = l.organizacion_id
      where l.comprobante_id = v_c.id and l.organizacion_id = v_org
    ), '[]'::jsonb),
    'total_sin_iva', v_c.total_sin_iva,
    'iva', v_c.total_con_iva - v_c.total_sin_iva,
    'total_con_iva', v_c.total_con_iva,
    'total_referencia_con_iva', v_c.total_referencia_con_iva,
    'total_tramo_desde', v_c.total_tramo_desde,
    'total_tramo_pct', v_c.total_tramo_pct,
    'editable', ((v_c.tipo = 'factura' and v_c.estado = 'borrador') or (v_c.tipo = 'presupuesto' and v_c.estado = 'pendiente')),
    'puede_editar', v_nivel = 'edicion',
    'puede_editar_precio', v_nivel = 'edicion' and (select private.puede_editar_precio_en_empresa(v_c.empresa_id)),
    'updated_at', v_c.updated_at
  )
  into v_resultado
  from dominio.empresas e
  join dominio.clientes cl on cl.id = v_c.cliente_id and cl.organizacion_id = v_org
  left join public.perfiles_usuario p on p.user_id = v_c.operador_id
  where e.id = v_c.empresa_id;

  return v_resultado;
end;
$function$;


-- private.lineas_con_promocion_desactualizada: última versión en 20270604000000 (D12).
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
  v_dt boolean := false;
  v_total numeric;
  v_t_desde numeric;
  v_t_pct numeric;
  v_g_desde numeric;
  v_g_pct numeric;
  v_n_tope integer;
begin
  -- Facturar presupuesto: la factura que nace de un presupuesto aceptado conserva los precios del presupuesto (congelados).
  if exists (select 1 from dominio.comprobantes_venta f where f.id = p_comprobante and f.origen_presupuesto_id is not null) then
    return 0;
  end if;

  select c.organizacion_id, c.empresa_id, c.cliente_id into v_c
    from dominio.comprobantes_venta c
   where c.id = p_comprobante;
  if not found or v_c.empresa_id is null then
    return 0;
  end if;

  -- F-PRE-23 (D12): con la bandera `descuento_total` encendida y la tienda con tramos, el tramo vigente tiene que ser el guardado. Va antes de las
  -- salidas por banderas apagadas y fuera del filtro de candidatas: se recalcula el total sobre TODAS las líneas elegibles del comprobante.
  -- También entra si la tienda se quedó sin tramos (o sin interruptor) pero el comprobante guardó uno: ese precio ya no rige.
  v_dt := private.descuento_total_activo(v_c.empresa_id)
    or (private.bandera_activa('descuento_total')
        and exists (select 1 from dominio.comprobantes_venta cv2 where cv2.id = p_comprobante and cv2.total_tramo_pct is not null));
  if v_dt then
    v_total := private.total_referencia_comprobante(p_comprobante);
    select t.desde, t.descuento_pct into v_t_desde, v_t_pct from private.tramo_descuento_total(v_c.empresa_id, v_total) t;
    select cv.total_tramo_desde, cv.total_tramo_pct into v_g_desde, v_g_pct
      from dominio.comprobantes_venta cv
     where cv.id = p_comprobante;
    if v_t_desde is distinct from v_g_desde or v_t_pct is distinct from v_g_pct then
      raise exception 'Los precios cambiaron: el descuento por el total de la compra ya no es el que se usó al guardar las líneas'
        using errcode = 'PT412', hint = 'precios_cambiaron', detail = 'descuento_total';
    end if;
    -- El % guardado de una línea no puede superar el tope vigente del producto (bajar el máximo lo dispara; subirlo no).
    select count(*) into v_n_tope
      from dominio.comprobantes_venta_lineas l
     where l.comprobante_id = p_comprobante
       and l.organizacion_id = v_c.organizacion_id
       and not l.precio_manual
       and not l.sin_stock
       and l.producto_id is not null
       and l.total_descuento_pct is not null
       and l.total_descuento_pct > coalesce(private.descuento_total_aplicable(l.producto_id, v_t_pct), 0);
    if v_n_tope > 0 then
      raise exception 'Los precios cambiaron: el descuento máximo de un producto ya no admite el descuento por el total de la compra guardado'
        using errcode = 'PT412', hint = 'precios_cambiaron', detail = 'descuento_maximo';
    end if;
  end if;

  -- Con las dos banderas apagadas no hay nada que vigilar (idéntico al comportamiento anterior).
  if not v_promos and not private.bandera_activa('listas_precios') and not exists (
    select 1 from dominio.comprobantes_venta_lineas l where l.comprobante_id = p_comprobante and l.lista_precio_id is not null
  ) then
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
           case when v_lista_id is null then null else v_c.cliente_id end,
           case when v_dt then v_total end) p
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
  'MSF-816: cuenta las líneas de un comprobante cuya promoción (o precio promocional) ya no es la que se cobraría ahora. Omite precio manual, sin_stock y líneas sin precio calculable; con la bandera promociones_precio apagada devuelve 0. La usa confirmar_comprobante. F-CLI-21: recalcula con la lista de precios del cliente del comprobante y también cuenta la línea cuyo snapshot de lista (id o porcentaje) ya no coincide con el motor. Hueco S7 cerrado: recalcula también la línea cuya promoción sigue vigente al mismo precio y rechaza (PT412, hint precios_cambiaron, detail promocion_no_menor_al_normal) si la promoción dejó de ser estrictamente menor al precio normal. F-PRE-23: con la bandera descuento_total encendida y la tienda con tramos, antes de las demás salidas (salvo la de origen_presupuesto_id) rechaza (PT412, precios_cambiaron) si el tramo vigente difiere del guardado (detail descuento_total) o si el % guardado de una línea supera el tope vigente del producto (detail descuento_maximo). Recalcula con precio_linea_venta_calculo (sin la compuerta de la sesión por línea). F-PRE-23: con la bandera descuento_total encendida también responde PT412 (detalle descuento_total) si el tramo vigente difiere del guardado en el encabezado, incluido el caso de una tienda que se quedó sin tramos o sin interruptor con un tramo guardado, y PT412 (detalle descuento_maximo) si el máximo del producto bajó por debajo del porcentaje guardado.';
