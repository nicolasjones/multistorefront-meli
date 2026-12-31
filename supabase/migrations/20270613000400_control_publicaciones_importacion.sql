-- F-MLP-11 (MSF-1131, RF-MLP-12…14, 18, 19, spec control-de-publicaciones): exportar el Registro e importar el Excel actual.
-- Esquema: `public` (superficie de ejecución; sin datos propios), `private` (el evaluador compartido) y dos filas del catálogo de
-- tipos de Actividad. No crea ni altera tablas.
--   * exportar_publicaciones_control: lotes de hasta 1000 filas del Registro filtrado igual que `listar_publicaciones_control` (cursor
--     fecha desc, created_at desc, id desc); CADA lote deja un evento `publicacion_control.exportada` con el CONTEO de sus filas (nunca
--     nombres de producto ni referencias): el cursor lo manda el cliente, así que atar el evento al «primer lote» se eludía con un cursor
--     forjado. La suma de los eventos de una exportación es el total exportado. Exige `lectura`.
--   * validar_importacion_control: vista previa sin escribir (hasta 2000 filas): por fila `valida`, `existe` o `error` con su motivo y
--     cuántas cuentas nuevas se crearían. Exige `edicion`.
--   * importar_publicaciones_control: carga en una tanda (hasta 200 filas), atómica e idempotente, bajo el mismo lock por empresa que
--     `guardar_publicacion_control` (dos tandas concurrentes sobre la misma cuenta no duplican). El servidor REVALIDA cada fila con el
--     mismo evaluador que la vista previa: nunca confía en lo que parseó el navegador. Conserva la fecha del Excel (no futura), registra
--     a quien importó en el historial (`persona_id`) y al responsable en la fila (`cargado_por`). Tope por persona: 2000 filas cada 10
--     minutos, sobre el historial (`tipo = importacion`). Deja un evento `publicacion_control.importada` por tanda, solo con conteos.
-- «Cargó» se resuelve solo acá, por correo o nombre visible exactos, contra personas ACTIVAS de la organización con acceso a la
-- empresa; vacío = quien importa; sin coincidencia o ambiguo = el mismo «Persona no válida» (no revela si existe).
--
-- Migración aditiva. Reversión (migración posterior):
--   drop function public.exportar_publicaciones_control(uuid, uuid, uuid, text, text, date, date, text, date, uuid, timestamptz, integer);
--   drop function public.validar_importacion_control(uuid, jsonb);
--   drop function public.importar_publicaciones_control(uuid, jsonb);
--   drop function private.evaluar_importacion_control(uuid, uuid, uuid, jsonb);
--   delete from public.tipos_evento_actividad where tipo in ('publicacion_control.exportada', 'publicacion_control.importada');

insert into public.tipos_evento_actividad (tipo, sensible, descripcion) values
  ('publicacion_control.exportada', false, 'Se exportó el control de publicaciones de Mercado Libre a Excel (solo el conteo de filas)'),
  ('publicacion_control.importada', false, 'Se importó una tanda de publicaciones de Mercado Libre desde Excel (solo conteos: cargadas, ya existían, con error)')
on conflict (tipo) do nothing;

-- ============================================================================
-- Evaluador común de la vista previa y de la carga
-- ============================================================================

-- Una fila por elemento de `p_filas` (un arreglo jsonb de objetos con: fecha AAAA-MM-DD, sku, producto, cuenta, accion, cantidad,
-- suma_stock, estado, referencia, cargo). Resultado: `valida` (se cargaría), `existe` (ya registrada, o repetida dentro del mismo
-- archivo) o `error` con su motivo. No escribe nada. La cuenta nueva se informa en `cuenta_nueva`; las que superen el tope de 200
-- por empresa quedan como error «Cuenta no válida».
create or replace function private.evaluar_importacion_control(p_org uuid, p_empresa uuid, p_uid uuid, p_filas jsonb)
returns table (
  indice integer, resultado text, motivo text, producto_id uuid, cuenta_id uuid, cuenta_nombre text, cuenta_nueva boolean,
  accion text, cantidad integer, suma_stock boolean, estado text, referencia text, fecha date, responsable uuid
)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_hoy date := (now() at time zone 'America/Argentina/Buenos_Aires')::date;
  r record;
  e jsonb;
  i integer;
  v_sku text; v_prod text; v_cuenta text; v_accion text; v_estado text; v_ref text; v_cargo text; v_txt text;
  v_fecha date; v_cant numeric; v_suma boolean;
  v_producto uuid; v_cuenta_id uuid; v_resp uuid; v_n integer;
  v_motivo text; v_nueva boolean;
  v_vistas text[] := '{}';
  v_nuevas text[] := '{}';
  v_clave text;
  v_existentes integer;
begin
  select count(*) into v_existentes from dominio.cuentas_control_publicaciones c where c.empresa_id = p_empresa;
  for r in select t.e as elem, t.n as ord from jsonb_array_elements(p_filas) with ordinality as t(e, n) loop
    e := r.elem;
    i := r.ord::integer;
    v_motivo := null; v_nueva := false; v_producto := null; v_cuenta_id := null; v_resp := null;
    v_fecha := null; v_cant := null; v_suma := false; v_accion := null; v_estado := null; v_ref := null; v_cuenta := null;

    if jsonb_typeof(e) <> 'object' then
      v_motivo := 'Fila no válida';
    else
      v_sku := nullif(btrim(coalesce(e->>'sku', '')), '');
      v_prod := nullif(btrim(coalesce(e->>'producto', '')), '');
      v_cuenta := nullif(btrim(coalesce(e->>'cuenta', '')), '');
      v_cargo := nullif(btrim(coalesce(e->>'cargo', '')), '');
      if greatest(char_length(coalesce(e->>'sku', '')), char_length(coalesce(e->>'producto', '')), char_length(coalesce(e->>'cuenta', '')),
                  char_length(coalesce(e->>'referencia', '')), char_length(coalesce(e->>'cargo', ''))) > 400 then
        v_motivo := 'Texto demasiado largo';
      end if;
    end if;

    -- Fecha: AAAA-MM-DD, real y no futura (el día de Buenos Aires).
    if v_motivo is null then
      v_txt := nullif(btrim(coalesce(e->>'fecha', '')), '');
      if v_txt is null or v_txt !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' then
        v_motivo := 'Fecha no válida';
      else
        begin
          v_fecha := v_txt::date;
          if to_char(v_fecha, 'YYYY-MM-DD') <> v_txt then v_motivo := 'Fecha no válida'; end if;
        exception when others then
          v_motivo := 'Fecha no válida';
        end;
        if v_motivo is null and v_fecha > v_hoy then v_motivo := 'La fecha no puede ser futura'; end if;
      end if;
    end if;

    -- Producto: SKU exacto (único por organización) o, sin SKU, nombre exacto; ambiguo o inexistente es error de fila.
    if v_motivo is null then
      if v_sku is not null then
        select count(*), min(pr.id::text)::uuid into v_n, v_producto
          from dominio.productos pr where pr.organizacion_id = p_org and pr.sku = v_sku;
      elsif v_prod is not null then
        select count(*), min(pr.id::text)::uuid into v_n, v_producto
          from dominio.productos pr where pr.organizacion_id = p_org and pr.nombre = v_prod;
      else
        v_n := 0;
      end if;
      if v_n = 0 then v_motivo := 'Producto no encontrado';
      elsif v_n > 1 then v_motivo := 'Producto ambiguo'; v_producto := null;
      end if;
    end if;

    -- Acción, cantidad, «Suma stock» y estado (catálogos cerrados; vacío toma el valor por omisión).
    if v_motivo is null then
      v_txt := lower(btrim(coalesce(e->>'accion', '')));
      v_accion := case v_txt when '' then 'Subida' when 'subida' then 'Subida' when 'vinculada' then 'Vinculada' else null end;
      if v_accion is null then v_motivo := 'Acción no válida'; end if;
    end if;
    if v_motivo is null then
      v_txt := btrim(coalesce(e->>'cantidad', ''));
      if v_txt = '' then
        v_cant := 1;
      elsif v_txt ~ '^[0-9]{1,6}$' then
        v_cant := v_txt::numeric;
      else
        v_cant := null;
      end if;
      if v_cant is null or v_cant < 1 or v_cant > 100000 then v_motivo := 'Cantidad no válida'; end if;
    end if;
    if v_motivo is null then
      v_txt := lower(btrim(coalesce(e->>'suma_stock', '')));
      v_suma := v_txt in ('sí', 'si', 'true', '1', 's');
      if v_txt not in ('', 'sí', 'si', 'no', 'true', 'false', '1', '0', 's', 'n') then v_motivo := 'Suma stock no válido'; end if;
    end if;
    if v_motivo is null then
      v_txt := lower(btrim(coalesce(e->>'estado', '')));
      v_estado := case v_txt when '' then 'Revisar' when 'revisar' then 'Revisar' when 'analizar' then 'Analizar'
                             when 'publicar' then 'Publicar' when 'sumar' then 'Sumar' else null end;
      if v_estado is null then v_motivo := 'Estado no válido'; end if;
    end if;

    -- Cuenta (1 a 60 caracteres) y referencia (se normaliza como en el alta; ≤ 300).
    if v_motivo is null and (v_cuenta is null or char_length(v_cuenta) > 60) then
      v_motivo := 'Cuenta no válida';
    end if;
    if v_motivo is null and nullif(btrim(coalesce(e->>'referencia', '')), '') is not null then
      begin
        v_ref := private.normalizar_referencia_control(e->>'referencia');
      exception when sqlstate '22023' then
        v_motivo := 'Referencia no válida';
      end;
    end if;

    -- «Cargó»: solo acá; vacío = quien importa; sin coincidencia o ambiguo = «Persona no válida».
    if v_motivo is null then
      if v_cargo is null then
        v_resp := p_uid;
      else
        select count(*), min(u.user_id::text)::uuid into v_n, v_resp
          from public.usuarios_organizacion u
          join auth.users au on au.id = u.user_id
          left join public.perfiles_usuario pu on pu.user_id = u.user_id
         where u.organizacion_id = p_org
           and u.estado = 'activo'
           and (u.rol_id = 'administrador'
                or exists (select 1 from public.usuarios_empresas ue where ue.user_id = u.user_id and ue.empresa_id = p_empresa))
           and (lower(au.email::text) = lower(v_cargo)
                or lower(btrim(concat_ws(' ', pu.nombre, pu.apellido))) = lower(v_cargo));
        if v_n <> 1 then v_motivo := 'Persona no válida'; v_resp := null; end if;
      end if;
    end if;

    -- Cuenta existente o nueva (con el tope de 200 por empresa) y duplicados.
    if v_motivo is null then
      select c.id into v_cuenta_id
        from dominio.cuentas_control_publicaciones c where c.empresa_id = p_empresa and c.nombre_normalizado = lower(v_cuenta);
      if v_cuenta_id is null then
        if lower(v_cuenta) = any (v_nuevas) then
          v_nueva := true;
        elsif v_existentes + cardinality(v_nuevas) >= 200 then
          v_motivo := 'Cuenta no válida';
        else
          v_nuevas := v_nuevas || lower(v_cuenta);
          v_nueva := true;
        end if;
      end if;
    end if;

    if v_motivo is not null then
      return query select i, 'error'::text, v_motivo, null::uuid, null::uuid, v_cuenta, false, null::text, null::integer, null::boolean,
                          null::text, null::text, null::date, null::uuid;
      continue;
    end if;

    if v_ref is not null then
      v_clave := 'r|' || lower(v_cuenta) || '|' || v_ref;
    else
      v_clave := 'n|' || lower(v_cuenta) || '|' || v_producto::text || '|' || v_fecha::text || '|' || v_accion || '|' || v_cant::text || '|' || v_resp::text;
    end if;
    if v_clave = any (v_vistas)
       or (v_cuenta_id is not null and (
            (v_ref is not null and exists (
               select 1 from dominio.publicaciones_control x
                where x.empresa_id = p_empresa and x.cuenta_id = v_cuenta_id and x.referencia = v_ref))
            or (v_ref is null and exists (
               select 1 from dominio.publicaciones_control x
                where x.empresa_id = p_empresa and x.cuenta_id = v_cuenta_id and x.referencia is null
                  and x.producto_id = v_producto and x.fecha = v_fecha and x.accion = v_accion
                  and x.cantidad = v_cant::integer and x.cargado_por = v_resp)))) then
      return query select i, 'existe'::text, 'Ya existe'::text, v_producto, v_cuenta_id, v_cuenta, v_nueva, v_accion, v_cant::integer, v_suma,
                          v_estado, v_ref, v_fecha, v_resp;
      continue;
    end if;
    v_vistas := v_vistas || v_clave;
    return query select i, 'valida'::text, null::text, v_producto, v_cuenta_id, v_cuenta, v_nueva, v_accion, v_cant::integer, v_suma,
                        v_estado, v_ref, v_fecha, v_resp;
  end loop;
end;
$$;

revoke execute on function private.evaluar_importacion_control(uuid, uuid, uuid, jsonb) from public, anon, authenticated;

-- ============================================================================
-- exportar_publicaciones_control (RF-MLP-12)
-- ============================================================================

create or replace function public.exportar_publicaciones_control(
  p_empresa uuid default null,
  p_persona uuid default null,
  p_cuenta uuid default null,
  p_estado text default null,
  p_periodo text default null,
  p_desde date default null,
  p_hasta date default null,
  p_texto text default null,
  p_cursor_fecha date default null,
  p_cursor_id uuid default null,
  p_cursor_creado timestamptz default null,
  p_limite integer default 1000
)
returns table (
  id uuid,
  empresa_id uuid,
  empresa_nombre text,
  fecha date,
  producto_id uuid,
  producto_nombre text,
  producto_sku text,
  cuenta_id uuid,
  cuenta_nombre text,
  accion text,
  cantidad integer,
  suma_stock boolean,
  estado text,
  referencia text,
  cargado_por uuid,
  cargado_por_nombre text,
  created_at timestamptz,
  updated_at timestamptz
)
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_org uuid;
  v_desde date;
  v_hasta date;
  v_texto text := lower(left(btrim(coalesce(p_texto, '')), 100));
  v_n bigint;
begin
  v_org := private.autorizar_control_publicaciones('lectura', p_empresa);
  if p_estado is not null and p_estado not in ('Revisar', 'Analizar', 'Publicar', 'Sumar') then
    raise exception 'El estado debe ser Revisar, Analizar, Publicar o Sumar' using errcode = '22023', detail = 'estado';
  end if;
  if (p_cursor_fecha is null) <> (p_cursor_id is null) or (p_cursor_fecha is null) <> (p_cursor_creado is null) then
    raise exception 'El cursor debe traer fecha, momento de carga e id, o ninguno' using errcode = '22023', detail = 'cursor';
  end if;
  select r.desde, r.hasta into v_desde, v_hasta from private.rango_fechas_control(p_periodo, p_desde, p_hasta) r;

  return query
    select p.id, p.empresa_id, e.nombre, p.fecha, p.producto_id, pr.nombre, pr.sku, p.cuenta_id, c.nombre,
           p.accion, p.cantidad, p.suma_stock, p.estado, p.referencia, p.cargado_por,
           coalesce(nullif(btrim(concat_ws(' ', pu.nombre, pu.apellido)), ''), 'Sin nombre'),
           p.created_at, p.updated_at
      from dominio.publicaciones_control p
      join dominio.empresas e on e.id = p.empresa_id and e.organizacion_id = p.organizacion_id
      join dominio.productos pr on pr.id = p.producto_id and pr.organizacion_id = p.organizacion_id
      join dominio.cuentas_control_publicaciones c on c.id = p.cuenta_id and c.empresa_id = p.empresa_id
      left join public.perfiles_usuario pu on pu.user_id = p.cargado_por
     where p.organizacion_id = v_org
       and p.empresa_id in (select private.empresas_accesibles())
       and (p_empresa is null or p.empresa_id = p_empresa)
       and (p_persona is null or p.cargado_por = p_persona)
       and (p_cuenta is null or p.cuenta_id = p_cuenta)
       and (p_estado is null or p.estado = p_estado)
       and (v_desde is null or p.fecha >= v_desde)
       and (v_hasta is null or p.fecha <= v_hasta)
       and (v_texto = ''
            or strpos(lower(pr.nombre), v_texto) > 0
            or strpos(lower(coalesce(pr.sku, '')), v_texto) > 0
            or strpos(lower(coalesce(p.referencia, '')), v_texto) > 0)
       and (p_cursor_fecha is null or p.fecha < p_cursor_fecha
            or (p.fecha = p_cursor_fecha and (p.created_at < p_cursor_creado
                or (p.created_at = p_cursor_creado and p.id < p_cursor_id))))
     order by p.fecha desc, p.created_at desc, p.id desc
     limit greatest(1, least(coalesce(p_limite, 1000), 1000));

  -- Un evento por lote (aunque el cursor sea forjado no se evade): solo el conteo, nunca productos ni referencias. Un primer lote
  -- vacío también queda declarado.
  get diagnostics v_n = row_count;
  if v_n > 0 or p_cursor_fecha is null then
    perform private.registrar_actividad(
      'publicacion_control.exportada',
      format('Exportó %s %s del control de publicaciones a Excel', v_n, case when v_n = 1 then 'publicación' else 'publicaciones' end),
      p_empresa);
  end if;
end;
$$;

comment on function public.exportar_publicaciones_control(uuid, uuid, uuid, text, text, date, date, text, date, uuid, timestamptz, integer) is
  'F-MLP-11: lote (≤ 1000, cursor fecha desc, created_at desc, id desc) del Registro filtrado para armar el .xlsx; cada lote deja el evento publicacion_control.exportada con el conteo de sus filas. 42501 sin lectura en mercado_libre; PT404 empresa no accesible; 22023 filtro o cursor inválido.';

-- ============================================================================
-- validar_importacion_control e importar_publicaciones_control (RF-MLP-13, RF-MLP-14)
-- ============================================================================

create or replace function public.validar_importacion_control(p_empresa uuid, p_filas jsonb)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_org uuid;
  v_uid uuid := (select auth.uid());
  v_filas jsonb;
begin
  v_org := private.autorizar_control_publicaciones('edicion', p_empresa);
  if p_empresa is null then
    raise exception 'La empresa no existe' using errcode = 'PT404', detail = 'empresa';
  end if;
  if p_filas is null or jsonb_typeof(p_filas) <> 'array' then
    raise exception 'Las filas deben ser un arreglo' using errcode = '22023', detail = 'filas';
  end if;
  if jsonb_array_length(p_filas) > 2000 then
    raise exception 'El archivo admite hasta 2000 filas' using errcode = '22023', detail = 'filas';
  end if;
  -- Una sola evaluación (materializada): la vista previa y sus totales salen de las mismas filas.
  with ev as materialized (select * from private.evaluar_importacion_control(v_org, p_empresa, v_uid, p_filas))
  select jsonb_build_object(
           'filas', coalesce((select jsonb_agg(jsonb_build_object('indice', x.indice, 'resultado', x.resultado, 'motivo', x.motivo) order by x.indice) from ev x), '[]'::jsonb),
           'validas', (select count(*) from ev x where x.resultado = 'valida'),
           'existen', (select count(*) from ev x where x.resultado = 'existe'),
           'errores', (select count(*) from ev x where x.resultado = 'error'),
           'cuentas_nuevas', (select count(distinct lower(x.cuenta_nombre)) from ev x where x.resultado = 'valida' and x.cuenta_nueva))
    into v_filas;
  return v_filas;
end;
$$;

comment on function public.validar_importacion_control(uuid, jsonb) is
  'F-MLP-11: vista previa de la importación (no escribe): por fila valida, existe o error con su motivo y las cuentas nuevas que se crearían. Hasta 2000 filas. 42501 sin edicion en mercado_libre; PT404 empresa no accesible; 22023 filas inválidas.';

create or replace function public.importar_publicaciones_control(p_empresa uuid, p_filas jsonb)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_org uuid;
  v_uid uuid := (select auth.uid());
  v_ahora timestamptz;
  v_previas integer;
  v_validas integer;
  r record;
  v_cuenta uuid;
  v_id uuid;
  v_cambios jsonb;
  v_cargadas integer := 0;
  v_existian integer := 0;
  v_errores integer := 0;
  v_detalle jsonb := '[]'::jsonb;
begin
  v_org := private.autorizar_control_publicaciones('edicion', p_empresa);
  if p_empresa is null then
    raise exception 'La empresa no existe' using errcode = 'PT404', detail = 'empresa';
  end if;
  if p_filas is null or jsonb_typeof(p_filas) <> 'array' then
    raise exception 'Las filas deben ser un arreglo' using errcode = '22023', detail = 'filas';
  end if;
  if jsonb_array_length(p_filas) > 200 then
    raise exception 'Cada tanda admite hasta 200 filas' using errcode = '22023', detail = 'filas';
  end if;

  -- Mismo lock por empresa que `guardar_publicacion_control`: serializa tandas concurrentes y altas manuales sobre las cuentas y
  -- las referencias, así que ni dos tandas simultáneas ni una tanda y un alta pueden duplicar una publicación.
  perform pg_advisory_xact_lock(hashtextextended('mlpc:cuentas:' || p_empresa::text, 0));

  -- Tope por persona: 2000 filas importadas cada 10 minutos, sobre el historial. Se serializa por persona (además del lock por empresa):
  -- tandas en paralelo de una misma persona en varias empresas no pueden leer el mismo conteo previo y pasarse del tope.
  perform pg_advisory_xact_lock(hashtextextended('mlpc:tope:' || v_uid::text, 0));
  select count(*) into v_previas
    from dominio.bitacora_control_publicaciones h
   where h.persona_id = v_uid and h.tipo = 'importacion' and h.created_at > clock_timestamp() - interval '10 minutes';
  select count(*) into v_validas
    from private.evaluar_importacion_control(v_org, p_empresa, v_uid, p_filas) x where x.resultado = 'valida';
  if v_previas + v_validas > 2000 then
    raise exception 'Superaste el límite de importación; reintentá en unos minutos' using errcode = '54000', detail = 'tope_importacion';
  end if;

  for r in select * from private.evaluar_importacion_control(v_org, p_empresa, v_uid, p_filas) x order by x.indice loop
    if r.resultado = 'error' then
      v_errores := v_errores + 1;
      v_detalle := v_detalle || jsonb_build_object('indice', r.indice, 'motivo', r.motivo);
      continue;
    end if;
    if r.resultado = 'existe' then
      v_existian := v_existian + 1;
      continue;
    end if;

    v_cuenta := r.cuenta_id;
    if v_cuenta is null then
      select c.id into v_cuenta from dominio.cuentas_control_publicaciones c
       where c.empresa_id = p_empresa and c.nombre_normalizado = lower(r.cuenta_nombre);
      if v_cuenta is null then
        insert into dominio.cuentas_control_publicaciones (organizacion_id, empresa_id, nombre)
        values (v_org, p_empresa, r.cuenta_nombre)
        returning id into v_cuenta;
      end if;
    end if;

    v_ahora := clock_timestamp();
    begin
      insert into dominio.publicaciones_control
        (organizacion_id, empresa_id, cuenta_id, producto_id, accion, cantidad, suma_stock, estado, referencia,
         fecha, cargado_por, created_at, updated_at)
      values
        (v_org, p_empresa, v_cuenta, r.producto_id, r.accion, r.cantidad, r.suma_stock, r.estado, r.referencia,
         r.fecha, r.responsable, v_ahora, v_ahora)
      returning id into v_id;
    exception when unique_violation then
      v_existian := v_existian + 1;
      continue;
    end;
    v_cambios := jsonb_build_object(
      'accion', jsonb_build_object('antes', null::text, 'despues', r.accion),
      'cantidad', jsonb_build_object('antes', null::integer, 'despues', r.cantidad),
      'suma_stock', jsonb_build_object('antes', null::boolean, 'despues', r.suma_stock),
      'estado', jsonb_build_object('antes', null::text, 'despues', r.estado),
      'referencia', jsonb_build_object('antes', null::text, 'despues', r.referencia),
      'cuenta', jsonb_build_object('antes', null::uuid, 'despues', v_cuenta),
      'producto', jsonb_build_object('antes', null::uuid, 'despues', r.producto_id)
    );
    -- El historial siempre registra a quien importó, además del responsable de la fila.
    perform private.registrar_historial_control(v_org, p_empresa, v_id, v_uid, 'importacion', null, v_cambios);
    v_cargadas := v_cargadas + 1;
  end loop;

  perform private.registrar_actividad(
    'publicacion_control.importada',
    format('Importó publicaciones del control desde Excel: %s cargadas, %s ya existían, %s con error', v_cargadas, v_existian, v_errores),
    p_empresa);
  return jsonb_build_object('cargadas', v_cargadas, 'ya_existian', v_existian, 'con_error', v_errores, 'errores', v_detalle);
end;
$$;

comment on function public.importar_publicaciones_control(uuid, jsonb) is
  'F-MLP-11: carga una tanda (≤ 200 filas) del Excel, atómica e idempotente, revalidando cada fila; conserva la fecha del Excel, registra a quien importó en el historial; tope de 2000 filas por persona cada 10 minutos. 42501, PT404, 22023, 54000.';

revoke execute on function public.exportar_publicaciones_control(uuid, uuid, uuid, text, text, date, date, text, date, uuid, timestamptz, integer) from public, anon;
revoke execute on function public.validar_importacion_control(uuid, jsonb) from public, anon;
revoke execute on function public.importar_publicaciones_control(uuid, jsonb) from public, anon;
grant execute on function public.exportar_publicaciones_control(uuid, uuid, uuid, text, text, date, date, text, date, uuid, timestamptz, integer) to authenticated;
grant execute on function public.validar_importacion_control(uuid, jsonb) to authenticated;
grant execute on function public.importar_publicaciones_control(uuid, jsonb) to authenticated;
