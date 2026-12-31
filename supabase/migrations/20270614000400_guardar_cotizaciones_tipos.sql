-- F-PRE-17 (MSF-1072, épica MSF-1070, spec cotizacion-por-proveedor): carga de cotizaciones por tipo con vista previa e historial.
--
-- Esta migración NO cambia ningún precio ni ninguna conversión: el dólar de un tipo o de un proveedor todavía no lo usa el motor (llega
-- con F-PRE-18). Las vistas previas usan `private.a_pesos_con_tasa` con el dólar hipotético, sin escribir nada.
--
-- Esquema (Principio VII), objeto por objeto: ninguna tabla nueva ni alterada (sin cambios de esquema de datos).
--   private.a_pesos_con_tasa             private  función pura: importe en pesos con una tasa dada (no lee ninguna tabla).
--   private.alcance_tipo_dolar           private  proveedores y productos en USD que alcanza un tipo; la usan igual la vista previa y el guardado.
--   private.cambios_tipos_dolar          private  valida y expande el JSON de cambios (tipo, valor, valor esperado) que reciben las dos RPC.
--   public.previsualizar_cotizaciones_tipos  public  RPC SECURITY INVOKER (sin escritura): por tipo, valor actual, variación,
--                                        proveedores y productos en USD alcanzados y si exige confirmación o hay conflicto.
--   public.guardar_cotizaciones_tipos    public   RPC SECURITY DEFINER (el historial `dominio.cotizaciones` y `tipos_dolar` no tienen
--                                        escritura para `authenticated`): atómica, con bloqueo optimista por tipo.
--   public.previsualizar_dolar_proveedor public   RPC SECURITY INVOKER (sin escritura): muestra de productos en USD del proveedor
--                                        con costo y venta hoy y con el dólar elegido; los costos salen `null` sin `rentabilidad`.
--   public.listar_cotizaciones           public   se recrea con dos parámetros nuevos (`p_tipo`, `p_buscar`): sin ellos devuelve lo de siempre (el General).
--
-- `guardar_cotizaciones_tipos(p_cambios, p_confirmar)`: `p_cambios` es un arreglo de `{tipo_dolar_id, valor, valor_esperado}`.
--   · exige `cotizacion_dolar` = edición; organización y persona salen de la SESIÓN (`cargada_por` lo fija la base, no el cliente);
--   · BLOQUEO OPTIMISTA: `valor_esperado` es obligatorio y tiene que coincidir con el valor vigente del tipo; si otra persona lo
--     cambió entre medio, 22023 (hint `conflicto`) y no se guarda nada. Cada tipo se toma con `select … for update` en orden de id
--     (sin interbloqueos entre dos guardados) y contra la carrera con desactivar, eliminar y asignar;
--   · un tipo desactivado no se edita (22023, hint `tipo_desactivado`); sin cambio de valor no se escribe nada;
--   · CONFIRMACIÓN EN EL SERVIDOR (D8): si la variación de algún tipo supera `confirmacion_pct` del General (15 % de fábrica) y no
--     llega `p_confirmar = true`, 22023 (hint `variacion_inusual`) sin escribir nada;
--   · por cada tipo cambiado: una fila en el historial (valor, valor anterior, variación, quién, `productos_alcanzados` calculado
--     acá: productos activos en USD de los proveedores que lo usan), el valor vigente del tipo y el evento `tipo_dolar.valor_actualizado`
--     (nombre y valores; nunca costos), todo en la misma transacción;
--   · tope de 50 tipos por llamada; valor de 1 a 1.000.000 con hasta 4 decimales.
--
-- `listar_cotizaciones(p_limite, p_cursor, p_empresa, p_tipo, p_buscar)`: `p_tipo` nulo o `general` = solo el General (comportamiento
--   anterior, sin cambios); `todos` = el General más los tipos y los valores propios; `propio` = los valores propios; un uuid = ese
--   tipo. `p_buscar` filtra por el nombre del tipo («General», «Propio» o el del tipo) o por el proveedor del valor propio. La
--   variación se mide contra la carga anterior DE LA MISMA SERIE (General, cada tipo, cada valor propio) y se calcula antes de
--   paginar; la primera carga de un tipo se mide contra el valor que tenía al crearlo (crear un tipo no escribe historial). Las cargas de un tipo o de un proveedor son de la organización: no dependen de la empresa; las del General siguen a
--   la empresa (con alcance «una por empresa» y `todos` sin empresa, el General no se incluye).
--
-- Eventos de Actividad: `tipo_dolar.valor_actualizado` (no sensible); su declaración va en el seed de `registro_inalterable.test.sql`.
--
-- Migración aditiva. Reversión (migración posterior):
--   1. drop function public.guardar_cotizaciones_tipos(jsonb, boolean);
--      drop function public.previsualizar_cotizaciones_tipos(jsonb);
--      drop function public.previsualizar_dolar_proveedor(uuid, text, text, uuid, numeric, integer);
--      drop function private.cambios_tipos_dolar(jsonb, boolean);
--      drop function private.alcance_tipo_dolar(uuid);
--      drop function private.a_pesos_con_tasa(numeric, text, numeric);
--   2. drop function public.listar_cotizaciones(integer, text, uuid, text, text); y recrear la de 20270614000200 (3 argumentos);
--   3. delete from public.tipos_evento_actividad where tipo = 'tipo_dolar.valor_actualizado';  (solo si no hay eventos de ese tipo)

-- ============================================================================
-- Conversión pura con una tasa dada
-- ============================================================================

create or replace function private.a_pesos_con_tasa(p_importe numeric, p_moneda text, p_tasa numeric)
returns numeric
language sql
immutable
security invoker
set search_path = ''
as $$
  select case
    when p_importe is null then null
    when p_moneda = 'ARS' then p_importe
    when p_moneda = 'USD' then case when p_tasa is null then null else round(p_importe * p_tasa, 2) end
    else null
  end;
$$;

comment on function private.a_pesos_con_tasa(numeric, text, numeric) is
  'F-PRE-17: importe en pesos con la tasa que se pasa (vistas previas con un dólar hipotético). Pura: no lee ninguna tabla. ARS tal cual; USD × tasa; sin tasa → null.';

revoke execute on function private.a_pesos_con_tasa(numeric, text, numeric) from public, anon;
grant execute on function private.a_pesos_con_tasa(numeric, text, numeric) to authenticated;

-- ============================================================================
-- Validación de los cambios
-- ============================================================================

create or replace function private.cambios_tipos_dolar(p_cambios jsonb, p_exigir_esperado boolean)
returns table (tipo_dolar_id uuid, valor numeric, valor_esperado numeric)
language plpgsql
stable
security invoker
set search_path = ''
as $$
declare
  v_elemento jsonb;
  v_texto_id text;
  v_id uuid;
  v_valor numeric;
  v_esperado numeric;
  v_vistos uuid[] := '{}';
begin
  if p_cambios is null or jsonb_typeof(p_cambios) <> 'array' or jsonb_array_length(p_cambios) = 0 then
    raise exception 'No hay cambios para guardar.' using errcode = '22023', hint = 'sin_cambios';
  end if;
  if jsonb_array_length(p_cambios) > 50 then
    raise exception 'Se pueden guardar hasta 50 tipos de dólar por vez.' using errcode = '22023', hint = 'demasiados_cambios';
  end if;

  for v_elemento in select e.elemento from jsonb_array_elements(p_cambios) as e (elemento) loop
    if jsonb_typeof(v_elemento) <> 'object' then
      raise exception 'Cambio inválido.' using errcode = '22023', hint = 'cambio_invalido';
    end if;

    v_texto_id := v_elemento ->> 'tipo_dolar_id';
    v_id := null;
    if v_texto_id is not null then
      begin
        v_id := v_texto_id::uuid;
      exception when others then
        v_id := null;
      end;
    end if;
    if v_id is null then
      raise exception 'Cambio inválido: falta el tipo de dólar.' using errcode = '22023', hint = 'cambio_invalido';
    end if;
    if v_id = any (v_vistos) then
      raise exception 'Un tipo de dólar no puede repetirse en el mismo guardado.' using errcode = '22023', hint = 'cambio_repetido';
    end if;
    v_vistos := v_vistos || v_id;

    if jsonb_typeof(v_elemento -> 'valor') is distinct from 'number' then
      raise exception 'Hay un valor inválido: usá un número mayor que cero.' using errcode = '22023', hint = 'valor_invalido';
    end if;
    v_valor := (v_elemento ->> 'valor')::numeric;
    if v_valor < 1 or v_valor > 1000000 then
      raise exception 'La cotización debe estar entre 1 y 1.000.000.' using errcode = '22023', hint = 'valor_invalido';
    end if;
    if v_valor <> round(v_valor, 4) then
      raise exception 'La cotización admite hasta 4 decimales.' using errcode = '22023', hint = 'valor_invalido';
    end if;

    v_esperado := null;
    if jsonb_typeof(v_elemento -> 'valor_esperado') = 'number' then
      v_esperado := (v_elemento ->> 'valor_esperado')::numeric;
    elsif p_exigir_esperado then
      raise exception 'Falta el valor vigente del tipo para detectar cambios de otra persona.' using errcode = '22023', hint = 'valor_esperado_obligatorio';
    end if;

    tipo_dolar_id := v_id;
    valor := v_valor;
    valor_esperado := v_esperado;
    return next;
  end loop;
end;
$$;

comment on function private.cambios_tipos_dolar(jsonb, boolean) is
  'F-PRE-17: valida el arreglo de cambios {tipo_dolar_id, valor, valor_esperado} de guardar y previsualizar cotizaciones por tipo (1 a 50, sin repetidos, valor de 1 a 1.000.000 con hasta 4 decimales). 22023 con hint.';

revoke execute on function private.cambios_tipos_dolar(jsonb, boolean) from public, anon;
grant execute on function private.cambios_tipos_dolar(jsonb, boolean) to authenticated;

-- ============================================================================
-- Alcance de un tipo (proveedores y productos en USD): una sola definición para la vista previa y el guardado
-- ============================================================================

-- SECURITY DEFINER a propósito: la vista previa (invoker) y el guardado (definer) tienen que contar lo mismo aunque quien edita la
-- cotización no tenga lectura de productos. Solo devuelve dos cantidades de SU organización (sale de la sesión), ningún dato.
create or replace function private.alcance_tipo_dolar(p_tipo uuid)
returns table (proveedores integer, productos integer)
language sql
stable
security definer
set search_path = ''
as $$
  select
    (select count(*)::integer from dominio.proveedor_moneda_dolar a
      where a.tipo_dolar_id = p_tipo and a.organizacion_id = (select private.organizacion_id())
        and a.moneda_costo = 'USD' and a.dolar_modo = 'tipo'),
    (select count(*)::integer from dominio.proveedor_moneda_dolar a
      join dominio.productos x on x.proveedor_id = a.proveedor_id and x.organizacion_id = a.organizacion_id
      where a.tipo_dolar_id = p_tipo and a.organizacion_id = (select private.organizacion_id())
        and a.moneda_costo = 'USD' and a.dolar_modo = 'tipo' and x.moneda = 'USD' and x.activo);
$$;

revoke execute on function private.alcance_tipo_dolar(uuid) from public, anon;
grant execute on function private.alcance_tipo_dolar(uuid) to authenticated;

-- ============================================================================
-- Evento de Actividad (FR-010): no sensible; nombre y valores del tipo, nunca costos ni datos de proveedores
-- ============================================================================

insert into public.tipos_evento_actividad (tipo, sensible, descripcion) values
  ('tipo_dolar.valor_actualizado', false, 'Valor de un tipo de dólar actualizado')
on conflict (tipo) do nothing;

-- ============================================================================
-- Vista previa de las cotizaciones por tipo (sin escritura)
-- ============================================================================

create or replace function public.previsualizar_cotizaciones_tipos(p_cambios jsonb)
returns jsonb
language plpgsql
stable
security invoker
set search_path = ''
as $$
declare
  v_organizacion uuid := (select private.organizacion_id());
  v_confirmacion numeric;
  v_fila record;
  v_filas jsonb := '[]'::jsonb;
  v_requiere boolean := false;
  v_variacion numeric;
  v_inusual boolean;
  v_conflicto boolean;
begin
  if v_organizacion is null
     or (select private.nivel_seccion('cotizacion_dolar')) <> 'edicion' then
    raise exception 'Tu rol no puede cambiar la cotización de los tipos de dólar' using errcode = '42501';
  end if;
  select k.confirmacion_pct into v_confirmacion from private.cotizacion_config(v_organizacion) k;

  for v_fila in
    select c.tipo_dolar_id, c.valor, c.valor_esperado, t.nombre, t.valor as valor_actual, t.activo,
           al.proveedores, al.productos
      from private.cambios_tipos_dolar(p_cambios, false) c
      left join dominio.tipos_dolar t on t.id = c.tipo_dolar_id and t.organizacion_id = v_organizacion
      left join lateral private.alcance_tipo_dolar(t.id) al on true
     order by c.tipo_dolar_id
  loop
    if v_fila.nombre is null then
      raise exception 'El tipo de dólar no existe' using errcode = 'PT404';
    end if;
    v_variacion := case when v_fila.valor_actual > 0 then round((v_fila.valor / v_fila.valor_actual - 1) * 100, 4) end;
    v_inusual := v_variacion is not null and abs(v_variacion) > v_confirmacion;
    v_conflicto := v_fila.valor_esperado is not null and v_fila.valor_esperado is distinct from v_fila.valor_actual;
    v_requiere := v_requiere or v_inusual;
    v_filas := v_filas || jsonb_build_array(jsonb_build_object(
      'tipo_dolar_id', v_fila.tipo_dolar_id,
      'nombre', v_fila.nombre,
      'valor_anterior', v_fila.valor_actual,
      'valor', v_fila.valor,
      'variacion_pct', v_variacion,
      'inusual', v_inusual,
      'conflicto', v_conflicto,
      'activo', v_fila.activo,
      'proveedores', v_fila.proveedores,
      'productos', v_fila.productos
    ));
  end loop;

  return jsonb_build_object('confirmacion_pct', v_confirmacion, 'requiere_confirmacion', v_requiere, 'filas', v_filas);
end;
$$;

comment on function public.previsualizar_cotizaciones_tipos(jsonb) is
  'F-PRE-17: vista previa (sin escribir) de guardar varias cotizaciones por tipo: valor actual, variación, si es inusual (más que confirmacion_pct), si otra persona lo cambió y cuántos proveedores y productos en USD alcanza. Solo con edición en cotizacion_dolar. 42501 sin permiso; 22023 cambios inválidos; PT404 tipo inexistente.';

revoke execute on function public.previsualizar_cotizaciones_tipos(jsonb) from public, anon;
grant execute on function public.previsualizar_cotizaciones_tipos(jsonb) to authenticated;

-- ============================================================================
-- Guardar las cotizaciones de varios tipos (atómico)
-- ============================================================================

create or replace function public.guardar_cotizaciones_tipos(p_cambios jsonb, p_confirmar boolean default false)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_organizacion uuid := (select private.organizacion_id());
  v_usuario uuid := (select auth.uid());
  v_confirmacion numeric;
  v_cambio record;
  v_cambios jsonb;
  v_tipo dominio.tipos_dolar;
  v_variacion numeric;
  v_inusuales text := '';
  v_alcanzados integer;
  v_nombre text;
  v_filas jsonb := '[]'::jsonb;
  v_guardados integer := 0;
  v_sin_cambios integer := 0;
begin
  if v_organizacion is null or v_usuario is null
     or (select private.nivel_seccion('cotizacion_dolar')) <> 'edicion' then
    raise exception 'Tu rol no puede cambiar la cotización de los tipos de dólar' using errcode = '42501';
  end if;
  select k.confirmacion_pct into v_confirmacion from private.cotizacion_config(v_organizacion) k;

  -- Pasada 1: toma cada tipo en orden de id (sin interbloqueos), detecta conflictos y variaciones inusuales. No escribe.
  -- La validación del JSON se hace una sola vez; las dos pasadas recorren el resultado ya ordenado por id.
  select jsonb_agg(to_jsonb(c) order by c.tipo_dolar_id) into v_cambios from private.cambios_tipos_dolar(p_cambios, true) c;

  for v_cambio in select (e ->> 'tipo_dolar_id')::uuid as tipo_dolar_id, (e ->> 'valor')::numeric as valor, (e ->> 'valor_esperado')::numeric as valor_esperado
                    from jsonb_array_elements(v_cambios) e loop
    select * into v_tipo
      from dominio.tipos_dolar t
     where t.id = v_cambio.tipo_dolar_id and t.organizacion_id = v_organizacion
     for update;
    if not found then
      raise exception 'El tipo de dólar no existe' using errcode = 'PT404';
    end if;
    if v_tipo.valor is distinct from v_cambio.valor_esperado then
      raise exception '«%» cambió mientras editabas (ahora vale $ %): revisalo y volvé a guardar.',
        v_tipo.nombre, trim_scale(v_tipo.valor)::text
        using errcode = '22023', hint = 'conflicto';
    end if;
    if v_cambio.valor = v_tipo.valor then
      continue;
    end if;
    if not v_tipo.activo then
      raise exception '«%» está desactivado: reactivalo antes de cambiar su valor.', v_tipo.nombre
        using errcode = '22023', hint = 'tipo_desactivado';
    end if;
    v_variacion := round((v_cambio.valor / v_tipo.valor - 1) * 100, 4);
    if abs(v_variacion) > v_confirmacion then
      v_inusuales := v_inusuales || case when v_inusuales = '' then '' else ', ' end
        || format('«%s» (%s %%)', v_tipo.nombre, trim_scale(round(v_variacion, 2))::text);
    end if;
  end loop;

  if v_inusuales <> '' and not coalesce(p_confirmar, false) then
    raise exception 'Variación inusual (más del % %% configurado) en %: confirmalo explícitamente.',
      trim_scale(v_confirmacion)::text, v_inusuales
      using errcode = '22023', hint = 'variacion_inusual', detail = format('confirmacion_pct=%s', trim_scale(v_confirmacion)::text);
  end if;

  select coalesce(nullif(btrim(concat_ws(' ', pf.nombre, pf.apellido)), ''), u.email::text)
    into v_nombre
    from auth.users u
    left join public.perfiles_usuario pf on pf.user_id = u.id
   where u.id = v_usuario;
  v_nombre := coalesce(v_nombre, 'Usuario');

  -- Pasada 2: escribe (los bloqueos de la pasada 1 siguen tomados).
  for v_cambio in select (e ->> 'tipo_dolar_id')::uuid as tipo_dolar_id, (e ->> 'valor')::numeric as valor, (e ->> 'valor_esperado')::numeric as valor_esperado
                    from jsonb_array_elements(v_cambios) e loop
    select * into v_tipo
      from dominio.tipos_dolar t
     where t.id = v_cambio.tipo_dolar_id and t.organizacion_id = v_organizacion
     for update;
    if v_cambio.valor = v_tipo.valor then
      v_sin_cambios := v_sin_cambios + 1;
      continue;
    end if;
    v_variacion := round((v_cambio.valor / v_tipo.valor - 1) * 100, 4);

    select al.productos into v_alcanzados from private.alcance_tipo_dolar(v_tipo.id) al;

    insert into dominio.cotizaciones (
      organizacion_id, valor, valor_anterior, variacion_pct, cargada_por, cargada_por_nombre,
      recalculo_aplicado, precios_recalculados, tipo_dolar_id, tipo_dolar_nombre, productos_alcanzados
    ) values (
      v_organizacion, v_cambio.valor, v_tipo.valor, v_variacion, v_usuario, v_nombre,
      false, 0, v_tipo.id, v_tipo.nombre, v_alcanzados
    );

    update dominio.tipos_dolar set valor = v_cambio.valor, updated_at = now() where id = v_tipo.id;

    perform private.insertar_actividad(
      v_organizacion, v_usuario, 'tipo_dolar.valor_actualizado',
      format('Cambió el tipo de dólar %s de $ %s a $ %s', v_tipo.nombre, trim_scale(v_tipo.valor)::text, trim_scale(v_cambio.valor)::text), null
    );

    v_guardados := v_guardados + 1;
    v_filas := v_filas || jsonb_build_array(jsonb_build_object(
      'tipo_dolar_id', v_tipo.id, 'valor', v_cambio.valor, 'productos_alcanzados', v_alcanzados
    ));
  end loop;

  return jsonb_build_object('guardados', v_guardados, 'sin_cambios', v_sin_cambios, 'filas', v_filas);
end;
$$;

comment on function public.guardar_cotizaciones_tipos(jsonb, boolean) is
  'F-PRE-17: guarda en una transacción el valor de varios tipos de dólar ([{tipo_dolar_id, valor, valor_esperado}]); una fila de historial por tipo cambiado (cargada_por y productos_alcanzados los fija la base) y el evento tipo_dolar.valor_actualizado. Bloqueo optimista por valor_esperado (22023 hint conflicto); exige p_confirmar si algún tipo varía más que confirmacion_pct (22023 hint variacion_inusual); un tipo desactivado no se edita. Solo con edición en cotizacion_dolar. 42501 sin permiso; PT404 tipo inexistente.';

revoke execute on function public.guardar_cotizaciones_tipos(jsonb, boolean) from public, anon;
grant execute on function public.guardar_cotizaciones_tipos(jsonb, boolean) to authenticated;

-- ============================================================================
-- Vista previa del dólar de un proveedor (sin escritura)
-- ============================================================================

create or replace function public.previsualizar_dolar_proveedor(
  p_proveedor uuid,
  p_moneda text,
  p_modo text,
  p_tipo_dolar uuid default null,
  p_valor_propio numeric default null,
  p_limite integer default 8
)
returns jsonb
language plpgsql
stable
security invoker
set search_path = ''
as $$
declare
  v_organizacion uuid := (select private.organizacion_id());
  v_limite integer := least(greatest(coalesce(p_limite, 8), 1), 20);
  v_proveedor_id uuid;
  v_actual dominio.proveedor_moneda_dolar;
  v_hay boolean;
  v_tipo dominio.tipos_dolar;
  v_general numeric;
  v_hoy numeric;
  v_nuevo numeric;
  v_ver_costos boolean;
  v_total integer;
  v_filas jsonb;
begin
  if v_organizacion is null
     or (select private.nivel_seccion('cotizacion_dolar')) <> 'edicion'
     or (select private.nivel_seccion('proveedores')) not in ('lectura', 'edicion') then
    raise exception 'Tu rol no puede cambiar el dólar de un proveedor' using errcode = '42501';
  end if;
  if p_moneda is null or p_moneda not in ('USD', 'ARS') then
    raise exception 'La moneda de costo tiene que ser dólares o pesos.' using errcode = '22023', hint = 'moneda_invalida';
  end if;
  if p_modo is null or p_modo not in ('general', 'tipo', 'propio') then
    raise exception 'Elegí el dólar del proveedor: el General, un tipo o un valor propio.' using errcode = '22023', hint = 'modo_invalido';
  end if;

  select p.id into v_proveedor_id
    from dominio.proveedores p
   where p.id = p_proveedor and p.organizacion_id = v_organizacion;
  if not found then
    raise exception 'El proveedor no existe' using errcode = 'PT404';
  end if;

  v_ver_costos := (select private.nivel_seccion('rentabilidad')) in ('lectura', 'edicion');
  v_general := private.cotizacion_para(v_organizacion, null);

  select * into v_actual from dominio.proveedor_moneda_dolar a
   where a.proveedor_id = p_proveedor and a.organizacion_id = v_organizacion;
  v_hay := found;
  -- Dólar de hoy: en pesos o sin asignación rige el General (D5).
  v_hoy := case when v_hay and v_actual.moneda_costo = 'USD' then
    case v_actual.dolar_modo
      when 'tipo' then (select t.valor from dominio.tipos_dolar t where t.id = v_actual.tipo_dolar_id and t.organizacion_id = v_organizacion)
      when 'propio' then v_actual.valor_propio
      else v_general
    end
  else v_general end;

  if p_moneda = 'ARS' or p_modo = 'general' then
    v_nuevo := v_general;
  elsif p_modo = 'tipo' then
    if p_tipo_dolar is null then
      raise exception 'Elegí un tipo de dólar.' using errcode = '22023', hint = 'tipo_obligatorio';
    end if;
    select * into v_tipo from dominio.tipos_dolar t where t.id = p_tipo_dolar and t.organizacion_id = v_organizacion;
    if not found then
      raise exception 'El tipo de dólar no existe' using errcode = 'PT404';
    end if;
    v_nuevo := v_tipo.valor;
  else
    if p_valor_propio is null or p_valor_propio::text in ('NaN', 'Infinity', '-Infinity') or p_valor_propio <= 0 then
      raise exception 'Cargá un valor propio mayor que cero.' using errcode = '22023', hint = 'valor_propio_invalido';
    end if;
    if p_valor_propio < 1 or p_valor_propio > 1000000 then
      raise exception 'El valor propio tiene que estar entre 1 y 1.000.000.' using errcode = '22023', hint = 'valor_propio_invalido';
    end if;
    v_nuevo := p_valor_propio;
  end if;

  select count(*)::integer into v_total
    from dominio.productos x
   where x.proveedor_id = p_proveedor and x.organizacion_id = v_organizacion and x.moneda = 'USD' and x.activo;

  -- Los costos salen `null` en el servidor sin `rentabilidad` (no solo se ocultan en la interfaz).
  select coalesce(jsonb_agg(jsonb_build_object(
           'producto_id', m.id,
           'producto', m.nombre,
           'costo_usd', case when v_ver_costos then m.costo end,
           'costo_hoy', case when v_ver_costos then private.a_pesos_con_tasa(m.costo, 'USD', v_hoy) end,
           'costo_nuevo', case when v_ver_costos then private.a_pesos_con_tasa(m.costo, 'USD', v_nuevo) end,
           'venta_hoy', private.a_pesos_con_tasa(m.precio_lista, 'USD', v_hoy),
           'venta_nueva', private.a_pesos_con_tasa(m.precio_lista, 'USD', v_nuevo)
         ) order by lower(m.nombre), m.id), '[]'::jsonb)
    into v_filas
    from (
      select x.id, x.nombre, x.precio_lista, k.costo
        from dominio.productos x
        left join dominio.producto_costos k on k.producto_id = x.id and k.organizacion_id = x.organizacion_id
       where x.proveedor_id = p_proveedor and x.organizacion_id = v_organizacion and x.moneda = 'USD' and x.activo
       order by lower(x.nombre), x.id
       limit v_limite
    ) m;

  return jsonb_build_object(
    'ver_costos', v_ver_costos,
    'dolar_hoy', v_hoy,
    'dolar_nuevo', v_nuevo,
    'productos_total', v_total,
    'filas', v_filas
  );
end;
$$;

comment on function public.previsualizar_dolar_proveedor(uuid, text, text, uuid, numeric, integer) is
  'F-PRE-17: vista previa (sin escribir) de cambiar la moneda y el dólar de un proveedor: muestra de hasta p_limite productos activos en USD con costo (USD y en pesos) y venta (precio central) con el dólar de hoy y con el elegido. Los costos salen null sin rentabilidad. Solo con edición en cotizacion_dolar y lectura en proveedores. 42501 sin permiso; 22023 regla de negocio; PT404 proveedor o tipo inexistente.';

revoke execute on function public.previsualizar_dolar_proveedor(uuid, text, text, uuid, numeric, integer) from public, anon;
grant execute on function public.previsualizar_dolar_proveedor(uuid, text, text, uuid, numeric, integer) to authenticated;

-- ============================================================================
-- Historial: filtro por tipo y búsqueda por nombre (listar_cotizaciones recreada con dos parámetros más)
-- ============================================================================

drop function if exists public.listar_cotizaciones(integer, text, uuid);

create or replace function public.listar_cotizaciones(
  p_limite integer default 10,
  p_cursor text default null,
  p_empresa uuid default null,
  p_tipo text default null,
  p_buscar text default null
)
returns jsonb
language plpgsql
stable
security invoker
set search_path = ''
as $$
declare
  v_organizacion uuid := (select private.organizacion_id());
  v_empresa uuid;
  v_limite integer := least(greatest(coalesce(p_limite, 10), 1), 100);
  v_cursor_en timestamptz;
  v_cursor_id uuid;
  v_tipo text := coalesce(nullif(lower(btrim(coalesce(p_tipo, ''))), ''), 'general');
  v_tipo_id uuid;
  v_busqueda text := left(nullif(btrim(coalesce(p_buscar, '')), ''), 80);
  v_patron text;
  v_general boolean;
  v_otras boolean;
  v_filas jsonb;
  v_hay_mas boolean;
  v_siguiente text;
begin
  if v_organizacion is null
     or (select private.nivel_seccion('cotizacion_dolar')) not in ('lectura', 'edicion') then
    raise exception 'Tu rol no puede ver la cotización del dólar' using errcode = '42501';
  end if;

  if v_tipo not in ('general', 'todos', 'propio') then
    begin
      v_tipo_id := v_tipo::uuid;
    exception when others then
      v_tipo_id := null;
    end;
    if v_tipo_id is null then
      raise exception 'El tipo de dólar del filtro no es válido' using errcode = '22023';
    end if;
  end if;
  v_general := v_tipo in ('general', 'todos');
  v_otras := v_tipo <> 'general';
  v_patron := case when v_busqueda is null then null
    else '%' || replace(replace(replace(v_busqueda, '\', '\\'), '%', '\%'), '_', '\_') || '%' end;

  -- Con alcance «una por empresa» el General es de una empresa: sin empresa elegida, «todos» muestra solo tipos y valores propios.
  if v_tipo = 'todos' and p_empresa is null
     and (select k.alcance from private.cotizacion_config(v_organizacion) k) = 'empresa' then
    v_general := false;
  elsif v_general then
    v_empresa := private.empresa_de_cotizacion(v_organizacion, p_empresa);
  end if;

  if p_cursor is not null then
    begin
      v_cursor_en := split_part(p_cursor, '|', 1)::timestamptz;
      v_cursor_id := split_part(p_cursor, '|', 2)::uuid;
    exception when others then
      raise exception 'Cursor inválido' using errcode = '22023';
    end;
  end if;

  -- La variación se mide contra la carga anterior de la MISMA serie (General, cada tipo, cada valor propio) y se calcula antes de
  -- paginar; una fila de más sirve para saber si hay otra tanda.
  with serie as (
    select c.id, c.cargada_en, c.valor, c.cargada_por_nombre, c.recalculo_aplicado, c.precios_recalculados, c.umbral_pct,
           c.tipo_dolar_id, c.proveedor_id, c.tipo_dolar_nombre, c.productos_alcanzados, c.valor_anterior, pr.razon_social as proveedor_nombre,
           lead(c.valor) over (partition by c.tipo_dolar_id, c.proveedor_id order by c.cargada_en desc, c.id desc) as valor_previo
      from dominio.cotizaciones c
      left join dominio.proveedores pr on pr.id = c.proveedor_id and pr.organizacion_id = c.organizacion_id
     where c.organizacion_id = v_organizacion
       and (
         (v_general and c.tipo_dolar_id is null and c.proveedor_id is null and c.empresa_id is not distinct from v_empresa)
         or (v_otras and (c.tipo_dolar_id is not null or c.proveedor_id is not null)
             and (v_tipo = 'todos' or (v_tipo = 'propio' and c.proveedor_id is not null) or c.tipo_dolar_id = v_tipo_id))
       )
       and (v_patron is null
            or (case when c.tipo_dolar_id is not null then c.tipo_dolar_nombre when c.proveedor_id is not null then 'Propio' else 'General' end) ilike v_patron
            or pr.razon_social ilike v_patron)
  ),
  pagina as (
    select s.*, row_number() over (order by s.cargada_en desc, s.id desc) as posicion
      from serie s
     where v_cursor_en is null or (s.cargada_en, s.id) < (v_cursor_en, v_cursor_id)
     order by s.cargada_en desc, s.id desc
     limit v_limite + 1
  )
  select
    coalesce(jsonb_agg(
      jsonb_build_object(
        'id', p.id,
        'cargada_en', p.cargada_en,
        'valor', p.valor,
        'variacion_pct', case when coalesce(p.valor_previo, case when p.tipo_dolar_id is not null then p.valor_anterior end) > 0
          then round((p.valor / coalesce(p.valor_previo, case when p.tipo_dolar_id is not null then p.valor_anterior end) - 1) * 100, 4) end,
        'cargada_por_nombre', p.cargada_por_nombre,
        'recalculo_aplicado', p.recalculo_aplicado,
        'precios_recalculados', p.precios_recalculados,
        'umbral_pct', p.umbral_pct,
        'tipo_dolar_id', p.tipo_dolar_id,
        'proveedor_id', p.proveedor_id,
        'tipo', case when p.tipo_dolar_id is not null then p.tipo_dolar_nombre when p.proveedor_id is not null then 'Propio' else 'General' end,
        'proveedor_nombre', p.proveedor_nombre,
        'productos_alcanzados', p.productos_alcanzados
      ) order by p.posicion
    ) filter (where p.posicion <= v_limite), '[]'::jsonb),
    coalesce(bool_or(p.posicion > v_limite), false),
    max(p.cargada_en::text || '|' || p.id::text) filter (where p.posicion = v_limite)
  into v_filas, v_hay_mas, v_siguiente
  from pagina p;

  return jsonb_build_object('filas', v_filas, 'siguiente_cursor', case when v_hay_mas then v_siguiente end);
end;
$$;

comment on function public.listar_cotizaciones(integer, text, uuid, text, text) is
  'F-PRE-04/F-PRE-06/F-PRE-16/F-PRE-17: historial de cotizaciones confirmadas, más nueva primero, paginado por cursor, con variación contra la carga anterior de la misma serie. p_tipo nulo o general = solo el General (de la organización o de p_empresa); todos = General más tipos y valores propios; propio = valores propios; un uuid = ese tipo. p_buscar filtra por nombre del tipo o del proveedor. 42501 sin acceso a cotizacion_dolar; 22023 con cursor o tipo inválido o sin empresa con alcance «empresa».';

revoke execute on function public.listar_cotizaciones(integer, text, uuid, text, text) from public, anon;
grant execute on function public.listar_cotizaciones(integer, text, uuid, text, text) to authenticated;
