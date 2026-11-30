-- Lote 120 (MSF-599, MSF-654 y MSF-655, decimoséptima ola de la convención de códigos de negocio mapeados a 4xx): inventario real de lo
-- que quedaba con `P0002`, `40001` y `55000` según la última definición vigente de cada función (consulta a `pg_proc` sobre una base con todas
-- las migraciones) y migración de lo viable. Tres funciones dejan de contestar HTTP 500:
--   * public.guardar_variantes_producto: el `40001` con `detail = 'stock'` («El stock de la variante cambió mientras editabas…») pasa a
--     `PT412` (HTTP 412) conservando `detail = 'stock'`. Con eso `PT412` tiene en esta función dos causas, como en `actualizar_consulta`: el
--     producto cambió (sin `detail`) y el stock de una variante cambió (`detail = 'stock'`). El cliente ya trata `40001` y `PT412` igual
--     (`esCodigoDeConflicto`) y distingue el texto por el mensaje;
--   * private.saldo_comprobante: su `P0002` («El comprobante no existe») pasa a `PT404`. Lo llaman, en nombre de RPC de `public` que ejecuta
--     `authenticated`, `anular_comprobante`, `revertir_cobro`, `rendir_envios_moto` y `cuenta_corriente_cliente` y, vía
--     `private.registrar_cobro_interno`, `private.sincronizar_efectos_nota_credito` y `private.abrir_contrarreembolso`, `registrar_cobro`,
--     `marcar_contrarreembolso_cobrado` y las notas de crédito; también `recalcular_alertas_inicio` (solo
--     `service_role`: la usa la Edge Function `recalcular-alertas-inicio`, que no lee el código de error). Ninguna atrapa el código;
--   * private.exportar_clientes_lote: el `40001` de «El cliente de referencia de la exportación ya no existe: reintentá» (cursor ajeno o
--     borrado entre página y página) pasa a `PT412`. Lo llama solo `public.exportar_clientes`, que no lo atrapa. El cliente
--     (`lib/exportarClientes.ts`) acepta `40001` y `PT412` con el mismo texto.
--
-- Se dejan con el código anterior a propósito (se declaran en docs/errores-negocio-postgrest.md, «Decimoséptima ola»):
--   (a) lo que lee un consumidor por código o por mensaje (frontend, Edge Function o Kestra por JDBC): invitaciones (`aceptar_invitacion`, `cancelar_invitacion`, `vincular_invitacion`,
--       `guardar_asignaciones_invitacion`), cuentas web (`vincular_cuenta_cliente`, `cuentas_web_de_cliente`), verificación de dominio
--       (`preparar_verificacion_tienda`, `registrar_verificacion_dns`, `private.empresa_de_tienda_editable`), `iniciar_verificacion_restauracion`
--       y `private.datos_despacho_conexion` / `private.datos_despacho_conexion_oauth` (los lee Kestra);
--   (b) los `55000` de bandera apagada (listas de precios, promociones, actualización masiva de precios, newsletter, opiniones) y el de
--       inconsistencia de datos de `facturar_presupuesto` («figura como facturado pero no encontramos su factura»);
--   (c) el `40001` con hint `precios_cambiaron` de `confirmar_comprobante` (y de `private.lineas_con_promocion_desactualizada`);
--   (d) los auxiliares de `private` de otras áreas: `empresa_de_cotizacion`, `bloquear_productos_masivo`, `exigir_gestion_cuenta_cliente`,
--       `guardar_empresas_cuenta_cobro`, `registrar_cobro_interno`, `marcar_estado_cobro_comprobante`, `revertir_venta_comprobante`,
--       `devolver_stock_nota_credito` y `aplicar_conciliacion`; además `abrir_contrarreembolso` (sin llamadores), los disparadores
--       `clientes_identificadores_externos_organizacion` y `fijar_organizacion_proveedor_capacidad_cliente`, `exigir_indice_valido`
--       (operación de índices) y los que usan las funciones de `publico` llamables por `anon` (`crear_consulta_pedido`,
--       `entregar_a_bandeja`, `registrar_envio_tienda`: no deben revelar qué hosts existen);
--   (e) contrato propio por prefijo de mensaje (`proveedores_efectivos_de_cliente`, `elegir_proveedor_capacidad_cliente`), las que no ejecuta
--       `authenticated` (`guardar_catalogo_tienda`, `guardar_tienda_identidad`, `marcar_conexion_oauth_invalida`) y `publico.*`
--       (`registrar_interes_whatsapp`, `crear_consulta_publica`).
--
-- Cada función parte de su definición VIGENTE (la última migración que la define) y solo cambia el errcode; firma, `security definer`,
-- `search_path`, volatilidad y grants no cambian (`create or replace` conserva privilegios y comentarios; no hay drop, grant ni revoke).
-- Solo se reescribe el comentario de `guardar_variantes_producto`, que nombraba el código viejo.
--
-- Migración aditiva (create or replace).
--
-- Reversión: volver a aplicar, en una migración nueva, la definición vigente anterior de cada función (en el cuerpo, `PT412` vuelve a
-- `40001` en `guardar_variantes_producto` y `exportar_clientes_lote`, y `PT404` a `P0002` en `saldo_comprobante`, solo en la línea que esta
-- migración cambia) y restaurar el comentario previo de `guardar_variantes_producto` (el de 20270507470000: «… PT412 si el producto cambió
-- (el 40001 con detail stock sigue igual); …»). Definiciones vigentes anteriores (las migraciones ya aplicadas no se editan):
--   guardar_variantes_producto: 20270507470000; saldo_comprobante: 20270227140000; exportar_clientes_lote: 20270418000402.

-- public.guardar_variantes_producto
create or replace function public.guardar_variantes_producto(p_producto uuid, p_actualizado_en timestamp with time zone, p_variantes jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_org uuid := (select private.organizacion_id());
  v_actor uuid := (select auth.uid());
  v_producto dominio.productos;
  v_items jsonb := coalesce(p_variantes, '[]'::jsonb);
  v_item jsonb;
  v_n integer;
  v_id uuid;
  v_nombre text;
  v_codigo text;
  v_barras text;
  v_activa boolean;
  v_stock integer;
  v_codigos text[] := '{}';
  v_barras_vistos text[] := '{}';
  v_ids_payload uuid[] := '{}';
  v_ids uuid[] := '{}';
  v_stocks integer[] := '{}';
  v_leidos integer[] := '{}';
  v_existentes integer;
  v_filas integer;
  v_cambio boolean := false;
  v_actual integer;
  v_actual_deposito integer;
  v_nuevo_deposito integer;
  v_motivo uuid;
  v_deposito uuid;
  v_lista text;
  v_ver_stock boolean;
begin
  if v_org is null or (select private.nivel_seccion('productos')) <> 'edicion' then
    raise exception 'Tu rol no puede editar productos' using errcode = '42501';
  end if;

  -- Orden de bloqueos IGUAL al de `registrar_movimiento_stock` (primero `existencias` y recién después `productos`, que es lo que pide la FK
  -- de `movimientos_stock`): al revés, un guardado y un movimiento concurrentes del mismo producto se bloquean entre sí (deadlock 40P01). Además
  -- serializa la regla de la primera variante (paso 3) y el stock actual (paso 6) con los movimientos que mueven el stock del producto.
  perform 1 from dominio.existencias e where e.producto_id = p_producto and e.organizacion_id = v_org for update;

  -- Serializa guardados del mismo producto y aplica el bloqueo optimista (como actualizar_producto).
  select * into v_producto from dominio.productos p
   where p.id = p_producto and p.organizacion_id = v_org for update;
  if not found then
    raise exception 'El producto no existe' using errcode = 'PT404';
  end if;
  if p_actualizado_en is not null and v_producto.updated_at <> p_actualizado_en then
    raise exception 'El producto fue modificado por otra persona' using errcode = 'PT412';
  end if;

  if jsonb_typeof(v_items) <> 'array' then
    raise exception 'Las variantes deben enviarse como una lista' using errcode = '22023';
  end if;

  -- Sin edición en Stock no se acepta ningún valor de stock, ni siquiera el que coincide con el actual: comparar primero y rechazar después dejaría
  -- adivinar el stock exacto probando valores (el rol sin acceso a Stock no lo ve en la pantalla).
  if exists (select 1 from jsonb_array_elements(v_items) as x
              where jsonb_typeof(x.value) = 'object' and jsonb_typeof(x.value -> 'stock') = 'number')
     and (select private.nivel_seccion('stock')) <> 'edicion' then
    raise exception 'Tu rol no puede ajustar el stock' using errcode = '42501';
  end if;

  -- 0. Reintento idempotente (alta que se repite): una fila sin id cuyo código ya es de una variante de ESTE
  --    producto es esa variante, no una nueva.
  select coalesce(jsonb_agg(
           case when nullif(x.value ->> 'id', '') is null
                     and exists (select 1 from dominio.producto_variantes v
                                  where v.producto_id = p_producto and v.organizacion_id = v_org
                                    and lower(btrim(v.codigo)) = lower(btrim(coalesce(x.value ->> 'codigo', ''))))
                then x.value || jsonb_build_object('id', (select v.id from dominio.producto_variantes v
                                  where v.producto_id = p_producto and v.organizacion_id = v_org
                                    and lower(btrim(v.codigo)) = lower(btrim(x.value ->> 'codigo'))))
                else x.value end
           order by x.ordinality), '[]'::jsonb)
    into v_items
    from jsonb_array_elements(v_items) with ordinality as x
   where jsonb_typeof(x.value) = 'object';

  -- 1. Validación de cada fila y de repetidos dentro del mismo envío.
  for v_item, v_n in select x.value, x.ordinality::integer from jsonb_array_elements(v_items) with ordinality as x loop
    if jsonb_typeof(v_item) <> 'object' then
      raise exception 'Cada variante debe ser un objeto' using errcode = '22023';
    end if;
    v_nombre := btrim(coalesce(v_item ->> 'nombre', ''));
    v_codigo := btrim(coalesce(v_item ->> 'codigo', ''));
    v_barras := nullif(btrim(coalesce(v_item ->> 'codigo_barras', '')), '');
    if v_nombre = '' then
      raise exception 'La variante % necesita un nombre', v_n using errcode = '22023', detail = 'nombre';
    end if;
    if length(v_nombre) > 120 then
      raise exception 'El nombre de la variante admite hasta 120 caracteres' using errcode = '22023', detail = 'nombre';
    end if;
    if v_codigo = '' then
      raise exception 'La variante "%" necesita un código', v_nombre using errcode = '22023', detail = 'codigo';
    end if;
    if length(v_codigo) > 80 then
      raise exception 'El código de la variante admite hasta 80 caracteres' using errcode = '22023', detail = 'codigo';
    end if;
    if v_barras is not null and v_barras !~ '^[0-9]{13}$' then
      raise exception 'El código de barras "%" debe tener 13 dígitos (EAN-13)', v_barras
        using errcode = '22023', detail = 'codigo_barras';
    end if;
    if lower(v_codigo) = any (v_codigos) then
      raise exception 'El código "%" está repetido entre las variantes', v_codigo using errcode = '23505', detail = 'codigo';
    end if;
    v_codigos := v_codigos || lower(v_codigo);
    if v_barras is not null then
      if v_barras = any (v_barras_vistos) then
        raise exception 'El código de barras "%" está repetido entre las variantes', v_barras
          using errcode = '23505', detail = 'codigo_barras';
      end if;
      v_barras_vistos := v_barras_vistos || v_barras;
    end if;
    if v_item ? 'stock' and jsonb_typeof(v_item -> 'stock') <> 'null' then
      if jsonb_typeof(v_item -> 'stock') <> 'number' or (v_item ->> 'stock')::numeric <> trunc((v_item ->> 'stock')::numeric)
         or (v_item ->> 'stock')::numeric < 0 or (v_item ->> 'stock')::numeric > 2147483647 then
        raise exception 'El stock de "%" debe ser un entero de cero a 2147483647', v_nombre using errcode = '22023', detail = 'stock';
      end if;
    end if;
    -- `stock_leido`: el stock que la persona vio al abrir la ficha (opcional; ver el paso 6).
    if v_item ? 'stock_leido' and jsonb_typeof(v_item -> 'stock_leido') <> 'null' then
      if jsonb_typeof(v_item -> 'stock_leido') <> 'number' or (v_item ->> 'stock_leido')::numeric <> trunc((v_item ->> 'stock_leido')::numeric)
         or (v_item ->> 'stock_leido')::numeric < 0 or (v_item ->> 'stock_leido')::numeric > 2147483647 then
        raise exception 'El stock leído de "%" no es válido', v_nombre using errcode = '22023', detail = 'stock';
      end if;
    end if;
    if nullif(v_item ->> 'id', '') is not null then
      v_ids_payload := v_ids_payload || (v_item ->> 'id')::uuid;
    end if;
  end loop;

  -- 2. Las variantes no se borran: las existentes tienen que venir en el envío.
  select count(*) into v_existentes from dominio.producto_variantes v
   where v.producto_id = p_producto and v.organizacion_id = v_org;
  if exists (select 1 from dominio.producto_variantes v
              where v.producto_id = p_producto and v.organizacion_id = v_org and v.id <> all (v_ids_payload)) then
    raise exception 'Enviá todas las variantes del producto: las que no uses se desactivan, no se borran'
      using errcode = '22023';
  end if;
  if exists (select 1 from unnest(v_ids_payload) as x(id)
              where not exists (select 1 from dominio.producto_variantes v
                                 where v.id = x.id and v.producto_id = p_producto and v.organizacion_id = v_org)) then
    raise exception 'Alguna variante no pertenece a este producto' using errcode = '22023';
  end if;

  -- 3. Decisión 4: la primera variante no se agrega sobre un producto con stock.
  if v_existentes = 0 and jsonb_array_length(v_items) > 0 then
    select e.cantidad into v_actual from dominio.existencias e
     where e.producto_id = p_producto and e.organizacion_id = v_org;
    if coalesce(v_actual, 0) > 0 then
      raise exception 'Este producto tiene % % en stock: dejá el stock del producto en 0 y cargalo en las variantes',
        v_actual, case when v_actual = 1 then 'unidad' else 'unidades' end
        using errcode = '22023', detail = 'primera_variante';
    end if;
  end if;

  -- 4. Choques de código con otras variantes (los choques con productos los corta el disparador, con su mensaje).
  for v_item in select x.value from jsonb_array_elements(v_items) as x loop
    v_id := nullif(v_item ->> 'id', '')::uuid;
    v_codigo := btrim(v_item ->> 'codigo');
    v_barras := nullif(btrim(coalesce(v_item ->> 'codigo_barras', '')), '');
    if exists (select 1 from dominio.producto_variantes v
                where v.organizacion_id = v_org and lower(btrim(v.codigo)) = lower(v_codigo) and v.id is distinct from v_id) then
      raise exception 'El código "%" ya lo usa otra variante', v_codigo using errcode = '23505', detail = 'codigo';
    end if;
    if v_barras is not null and exists (select 1 from dominio.producto_variantes v
                where v.organizacion_id = v_org and v.codigo_barras = v_barras and v.id is distinct from v_id) then
      raise exception 'El código de barras "%" ya lo usa otra variante', v_barras
        using errcode = '23505', detail = 'codigo_barras';
    end if;
  end loop;

  -- 5. Reemplazo completo e idempotente: el orden es la posición.
  for v_item, v_n in select x.value, x.ordinality::integer from jsonb_array_elements(v_items) with ordinality as x loop
    v_id := nullif(v_item ->> 'id', '')::uuid;
    v_nombre := btrim(v_item ->> 'nombre');
    v_codigo := btrim(v_item ->> 'codigo');
    v_barras := nullif(btrim(coalesce(v_item ->> 'codigo_barras', '')), '');
    v_activa := coalesce((v_item ->> 'activa')::boolean, true);
    v_stock := case when v_item ? 'stock' and jsonb_typeof(v_item -> 'stock') = 'number'
                    then (v_item ->> 'stock')::integer end;

    if v_id is null then
      insert into dominio.producto_variantes (organizacion_id, producto_id, nombre, codigo, codigo_barras, activa, orden)
      values (v_org, p_producto, v_nombre, v_codigo, v_barras, v_activa, v_n)
      returning id into v_id;
      v_cambio := true;
    else
      update dominio.producto_variantes v
         set nombre = v_nombre, codigo = v_codigo, codigo_barras = v_barras, activa = v_activa, orden = v_n
       where v.id = v_id and v.producto_id = p_producto and v.organizacion_id = v_org
         and (v.nombre, v.codigo, v.codigo_barras, v.activa, v.orden)
             is distinct from (v_nombre, v_codigo, v_barras, v_activa, v_n);
      get diagnostics v_filas = row_count;
      if v_filas > 0 then
        v_cambio := true;
      end if;
    end if;
    v_ids := v_ids || v_id;
    v_stocks := v_stocks || v_stock;
    v_leidos := v_leidos || (case when v_item ? 'stock_leido' and jsonb_typeof(v_item -> 'stock_leido') = 'number'
                                  then (v_item ->> 'stock_leido')::integer end);
  end loop;

  -- 6. Stock contado: ajuste en el depósito por defecto, solo si difiere (requiere edición en Stock; ver el control de `stock_leido`).
  for v_n in 1 .. coalesce(cardinality(v_ids), 0) loop
    continue when v_stocks[v_n] is null;
    select coalesce(sum(x.cantidad), 0)::integer into v_actual
      from dominio.existencias_variante x where x.variante_id = v_ids[v_n];
    continue when v_actual = v_stocks[v_n];

    -- Compare-and-set: si la ficha trajo el stock que vio la persona y ya es otro, alguien lo movió mientras editaba; sobrescribirlo con un
    -- conteo perdería ese movimiento sin avisar. Se rechaza y la persona recarga.
    if v_leidos[v_n] is not null and v_actual <> v_leidos[v_n] then
      raise exception 'El stock de la variante cambió mientras editabas (ahora hay %, vos viste %): recargá la ficha', v_actual, v_leidos[v_n]
        using errcode = 'PT412', detail = 'stock';
    end if;

    if (select private.nivel_seccion('stock')) <> 'edicion' then
      raise exception 'Tu rol no puede ajustar el stock' using errcode = '42501';
    end if;
    select d.id into v_deposito from dominio.depositos d
     where d.organizacion_id = v_org and d.por_defecto and d.activo;
    if v_deposito is null then
      raise exception 'No hay un depósito por defecto activo para cargar el stock' using errcode = '22023';
    end if;
    select m.id into v_motivo from dominio.motivos_movimiento m
     where m.organizacion_id = v_org and m.nombre = 'Conteo de inventario' and m.activo and 'ajuste' = any (m.aplica_a)
     limit 1;
    if v_motivo is null then
      raise exception 'No hay un motivo activo «Conteo de inventario» para ajustar el stock' using errcode = '22023';
    end if;
    select coalesce((select x.cantidad from dominio.existencias_variante x
                      where x.variante_id = v_ids[v_n] and x.deposito_id = v_deposito), 0)
      into v_actual_deposito;
    v_nuevo_deposito := v_actual_deposito + (v_stocks[v_n] - v_actual);
    if v_nuevo_deposito < 0 then
      raise exception 'No se puede dejar el stock en %: hay unidades en otros depósitos', v_stocks[v_n]
        using errcode = '22023', detail = 'stock';
    end if;
    perform public.registrar_movimiento_stock(
      p_producto, 'ajuste', v_nuevo_deposito, v_motivo, null, current_date, v_deposito, null, v_ids[v_n]);
  end loop;

  -- 7. Evento solo con cambio real y con sesión; sin precios ni costo.
  if v_cambio and v_actor is not null then
    select string_agg(v.nombre, ', ' order by v.orden) into v_lista
      from dominio.producto_variantes v where v.producto_id = p_producto and v.organizacion_id = v_org;
    perform private.registrar_actividad(
      'producto.variantes_editadas',
      format('Cambió las variantes de %s%s: %s',
        v_producto.nombre,
        case when v_producto.sku is null then '' else format(' (SKU %s)', v_producto.sku) end,
        coalesce(v_lista, 'sin variantes')),
      null
    );
  end if;

  v_ver_stock := (select private.nivel_seccion('stock')) in ('lectura', 'edicion');
  return jsonb_build_object(
    'variantes',
    coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', v.id, 'nombre', v.nombre, 'codigo', v.codigo, 'codigo_barras', v.codigo_barras,
        'activa', v.activa, 'orden', v.orden,
        'stock', case when v_ver_stock
                      then (select coalesce(sum(x.cantidad), 0)::integer from dominio.existencias_variante x where x.variante_id = v.id)
                 end
      ) order by v.orden)
      from dominio.producto_variantes v where v.producto_id = p_producto and v.organizacion_id = v_org
    ), '[]'::jsonb)
  );
end;
$function$;

-- private.saldo_comprobante
create or replace function private.saldo_comprobante(p_id uuid)
returns table (total numeric, cobrado numeric, notas_credito numeric, saldo numeric)
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_c record;
  v_total numeric(14, 2);
  v_cobrado numeric(14, 2);
  v_notas numeric(14, 2);
begin
  select c.total_con_iva, c.organizacion_id, c.cliente_id into v_c
    from dominio.comprobantes_venta c
   where c.id = p_id;
  if not found then
    raise exception 'El comprobante no existe' using errcode = 'PT404';
  end if;
  v_total := v_c.total_con_iva;

  select coalesce(sum(b.importe), 0) into v_cobrado
    from dominio.cobros_comprobante b
   where b.comprobante_id = p_id;

  select coalesce(sum(n.total_con_iva), 0) into v_notas
    from dominio.comprobantes_venta n
   where n.organizacion_id = v_c.organizacion_id
     and n.comprobante_origen_id = p_id
     and n.tipo = 'nota_credito'
     and n.cliente_id = v_c.cliente_id
     and private.comprobante_cuenta_como_facturado(n.tipo, n.estado);

  total := v_total;
  cobrado := v_cobrado;
  notas_credito := v_notas;
  saldo := round(greatest(v_total - v_cobrado - v_notas, 0), 2);
  return query select total, cobrado, notas_credito, saldo;
end;
$$;

-- private.exportar_clientes_lote
create or replace function private.exportar_clientes_lote(
  p_texto text default null,
  p_tipo text default null,
  p_archivados boolean default false,
  p_despues_de uuid default null,
  p_limite integer default 1000,
  p_empresa_id uuid default null,
  p_con_cuenta_web boolean default false
)
returns table (
  id uuid,
  numero integer,
  nombre text,
  documento text,
  tipo text,
  correo text,
  telefono text,
  celular text,
  direccion text,
  codigo_postal text,
  localidad text,
  provincia text,
  expreso_preferido text,
  archivado_en timestamptz,
  total bigint
)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_org uuid := (select private.organizacion_id());
  v_patron text;
  v_limite integer := least(greatest(coalesce(p_limite, 1000), 1), 1000);
  v_total bigint;
  v_nombre_cursor text;
begin
  if not (select private.puede_accion('clientes', 'exportar')) or v_org is null then
    raise exception 'No tenés permiso para exportar clientes' using errcode = '42501';
  end if;

  v_patron := case when btrim(coalesce(p_texto, '')) = '' then null
    else '%' || replace(replace(replace(lower(btrim(p_texto)), '\', '\\'), '%', '\%'), '_', '\_') || '%'
  end;

  if p_despues_de is null then
    select count(*) into v_total
      from dominio.clientes c
     where c.organizacion_id = v_org
       and (p_tipo is null or c.tipo = p_tipo)
       and (case when coalesce(p_archivados, false) then c.archivado_en is not null else c.archivado_en is null end)
       and (p_empresa_id is null or exists (
             select 1 from public.clientes_empresas ce
              where ce.cliente_id = c.id and ce.empresa_id = p_empresa_id and ce.organizacion_id = v_org))
       and (not coalesce(p_con_cuenta_web, false) or exists (
             select 1 from public.cuentas_cliente cc
              where cc.cliente_id = c.id and cc.estado = 'activa' and cc.organizacion_id = v_org
                and cc.empresa_id in (select private.empresas_accesibles())
                and (p_empresa_id is null or cc.empresa_id = p_empresa_id)
                and exists (
                  select 1 from public.clientes_empresas ce
                   where ce.cliente_id = c.id and ce.empresa_id = cc.empresa_id)))
       -- Mismo texto que el listado (un solo ayudante): el archivo coincide con la pantalla.
       and (v_patron is null or private.texto_busqueda_cliente(
              c.nombre, c.documento, c.correo, c.telefono, c.celular, c.localidad, c.expreso_preferido, c.numero)
            like v_patron);

    if v_total > 50000 then
      raise exception 'La exportación supera las 50000 filas: afiná la búsqueda' using errcode = '54000';
    end if;
  else
    v_total := 0;
    select lower(c.nombre) into v_nombre_cursor
      from dominio.clientes c where c.id = p_despues_de and c.organizacion_id = v_org;
    if v_nombre_cursor is null then
      raise exception 'El cliente de referencia de la exportación ya no existe: reintentá' using errcode = 'PT412';
    end if;
  end if;

  return query
  select c.id, c.numero, c.nombre, c.documento, c.tipo, c.correo, c.telefono, c.celular, c.direccion,
         c.codigo_postal, c.localidad, c.provincia, c.expreso_preferido, c.archivado_en, v_total
    from dominio.clientes c
   where c.organizacion_id = v_org
     and (p_tipo is null or c.tipo = p_tipo)
     and (case when coalesce(p_archivados, false) then c.archivado_en is not null else c.archivado_en is null end)
     and (p_empresa_id is null or exists (
           select 1 from public.clientes_empresas ce
            where ce.cliente_id = c.id and ce.empresa_id = p_empresa_id and ce.organizacion_id = v_org))
     and (not coalesce(p_con_cuenta_web, false) or exists (
           select 1 from public.cuentas_cliente cc
            where cc.cliente_id = c.id and cc.estado = 'activa' and cc.organizacion_id = v_org
             and cc.empresa_id in (select private.empresas_accesibles())
             and (p_empresa_id is null or cc.empresa_id = p_empresa_id)
             and exists (
               select 1 from public.clientes_empresas ce
                where ce.cliente_id = c.id and ce.empresa_id = cc.empresa_id)))
     -- Mismo texto que el listado (un solo ayudante).
     and (v_patron is null or private.texto_busqueda_cliente(
            c.nombre, c.documento, c.correo, c.telefono, c.celular, c.localidad, c.expreso_preferido, c.numero)
          like v_patron)
     and (p_despues_de is null or (lower(c.nombre), c.id) > (v_nombre_cursor, p_despues_de))
   order by lower(c.nombre), c.id
   limit v_limite;
end;
$$;

comment on function public.guardar_variantes_producto(uuid,timestamp with time zone,jsonb) is
  'F-CAT-15: reemplaza las variantes de un producto (idempotente, atómico; una fila sin id cuyo código ya es de una variante del producto la actualiza, para que un reintento no duplique). Exige edición en productos (42501); PT404 producto inexistente; PT412 si el producto cambió o, con detail = stock, si el stock de una variante cambió mientras editabas; 23505 código o código de barras repetido (con el valor); 22023 formato EAN-13, nombre vacío, variantes faltantes o primera variante sobre producto con stock. Una fila con stock distinto del actual exige edición en Stock y registra un ajuste «Conteo de inventario». Evento producto.variantes_editadas solo con cambio real.';
