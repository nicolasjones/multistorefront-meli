-- F-MLP-08 (MSF-1128, spec control-de-publicaciones): RPC de escritura y apoyo del control de publicaciones de Mercado Libre.
-- Esquemas (Principio VII): las RPC viven en `public` (superficie de ejecución, sin datos propios); las funciones de apoyo,
-- en `private` (sin `execute` para `anon` ni `authenticated`: las llaman las RPC `security definer`).
--
--   public.guardar_publicacion_control   alta (p_id null) o edición; crea la cuenta si es nueva; deja el historial.
--   public.sugerir_cuentas_control       cuentas existentes para el campo con sugerencias del diálogo y el filtro «Cuenta».
--   public.personas_control_publicaciones opciones del filtro «Persona»: id y nombre visible, nunca el correo.
--   private.autorizar_control_publicaciones  autorización común (RF-MLP-18).
--   private.normalizar_referencia_control    normalización de la referencia (RF-MLP-4).
--   private.rango_fechas_control             período rápido y Desde–hasta con la fecha de Buenos Aires (RF-MLP-11).
--   private.registrar_historial_control      única vía de escritura del historial.
--
-- Autorización común (RF-MLP-18, RF-MLP-16): `security definer`, `set search_path = ''`; la organización sale del contexto de la
-- persona, nunca de un parámetro; la empresa debe estar en `private.empresas_accesibles()` y ser de esa organización; nivel
-- `edicion` en `mercado_libre` para escribir y `lectura` para leer (`42501` si falta). Un recurso de otra organización o de una
-- empresa no accesible contesta lo mismo que uno inexistente (`PT404`, sin enumerar).
--
-- Códigos de error (convención de docs/errores-negocio-postgrest.md; el campo con problema viaja en `detail`):
--   42501 sin permiso · PT404 no existe (o no es tuyo) · PT409 referencia duplicada · PT412 conflicto de edición ·
--   22023 validación de campo · 54000 tope de cambios por minuto.
--
-- Tope de altas y ediciones con cambios: 120 por persona y minuto, calculado sobre el propio historial (los conteos no son
-- atómicos entre llamadas concurrentes: tolerancia aceptada). Las ediciones sin cambios y las cuentas nuevas no dejan historial
-- y no cuentan: límite aceptado y declarado en la spec (RF-MLP-18).
--
-- «Suma stock» es solo una marca: nada de este archivo lee ni escribe tablas de stock (RF-MLP-6).
--
-- Migración aditiva. Reversión (migración posterior):
--   drop function public.guardar_publicacion_control(uuid, uuid, uuid, text, text, numeric, boolean, text, text, uuid, timestamptz);
--   drop function public.sugerir_cuentas_control(uuid, text, integer);
--   drop function public.personas_control_publicaciones(uuid);
--   drop function private.registrar_historial_control(uuid, uuid, uuid, uuid, text, text, jsonb);
--   drop function private.rango_fechas_control(text, date, date);
--   drop function private.normalizar_referencia_control(text);
--   drop function private.autorizar_control_publicaciones(text, uuid);

-- ============================================================================
-- Apoyo en `private`
-- ============================================================================

-- Devuelve la organización del contexto. `p_nivel` = 'lectura' (lectura o edición) o 'edicion'. `p_empresa` nulo = no se acota.
create or replace function private.autorizar_control_publicaciones(p_nivel text, p_empresa uuid)
returns uuid
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_org uuid := (select private.organizacion_id());
  v_nivel text;
begin
  if v_org is null then
    raise exception 'Necesitás una sesión con organización' using errcode = '42501';
  end if;
  v_nivel := (select private.nivel_seccion('mercado_libre'));
  if p_nivel = 'edicion' and v_nivel is distinct from 'edicion' then
    raise exception 'Tu rol no puede registrar ni editar publicaciones' using errcode = '42501';
  end if;
  if p_nivel <> 'edicion' and v_nivel not in ('lectura', 'edicion') then
    raise exception 'Tu rol no puede ver el control de publicaciones' using errcode = '42501';
  end if;
  if p_empresa is not null and not (
       p_empresa in (select private.empresas_accesibles())
       and exists (select 1 from dominio.empresas e where e.id = p_empresa and e.organizacion_id = v_org)
     ) then
    raise exception 'La empresa no existe' using errcode = 'PT404', detail = 'empresa';
  end if;
  return v_org;
end;
$$;

-- RF-MLP-4. Si es una URL (lleva `/`, `?`, `#` o `@`, o empieza con `www.`): se descartan usuario, contraseña, query y fragmento
-- ANTES de todo (nunca se guardan credenciales ni tokens del enlace); de lo que queda se extrae `MLA` + dígitos y, si no los trae,
-- se guarda `host + ruta` en minúsculas sin barras finales. Si no es URL: texto recortado en mayúsculas; `MLA-123` y `mla123` son
-- la misma referencia que el enlace con ese número. Si hay una `@` después de `?` o `#` es ambiguo (¿credencial con carácter sin
-- codificar o parámetro?) y se rechaza con 22023: no se adivina ni se guarda nada. Nulo si queda vacío. Entrada de hasta 2000 caracteres; resultado de hasta 300.
create or replace function private.normalizar_referencia_control(p_texto text)
returns text
language plpgsql
immutable
set search_path = ''
as $$
declare
  v text := btrim(coalesce(p_texto, ''));
  v_resto text;
  v_autoridad text;
  v_ruta text;
  v_id text;
  v_salida text;
begin
  if v = '' then
    return null;
  end if;
  if char_length(v) > 2000 then
    raise exception 'La referencia es demasiado larga' using errcode = '22023', detail = 'referencia';
  end if;

  if v ~ '[/?#@]' or v ~* '^www\.' then
    -- Un enlace no lleva espacios; se quitan para que no partan la autoridad.
    v_resto := regexp_replace(v, '\s+', '', 'g');
    v_resto := regexp_replace(v_resto, '^[a-zA-Z][a-zA-Z0-9+.-]*://', '');
    -- Una `@` después de `?` o `#` es ambigua (¿credencial con carácter sin codificar o parámetro?): no se adivina ni se guarda nada.
    if v_resto ~ '[?#].*@' then
      raise exception 'La referencia no es válida: quitá lo que sigue a «?» o «#»' using errcode = '22023', detail = 'referencia';
    end if;
    -- Query y fragmento primero, de toda la cadena: nada de lo que viene después de `?` o `#` se conserva (ni tokens ni credenciales).
    v_resto := regexp_replace(v_resto, '[?#].*$', '');
    -- Usuario y contraseña = todo hasta la ÚLTIMA arroba, antes de partir autoridad y ruta: una contraseña con `/` sin codificar
    -- no puede quedar en la ruta. Prefiere perder algo de ruta (un `@` dentro de ella) a guardar una credencial.
    v_resto := regexp_replace(v_resto, '^.*@', '');
    v_autoridad := split_part(v_resto, '/', 1);
    v_ruta := case when position('/' in v_resto) > 0 then substr(v_resto, position('/' in v_resto) + 1) else '' end;
    v_id := substring(lower(v_ruta) from 'mla-?([0-9]+)');
    if v_id is not null then
      v_salida := 'MLA' || v_id;
    else
      v_salida := regexp_replace(lower(v_autoridad) || case when v_ruta <> '' then '/' || lower(v_ruta) else '' end, '/+$', '');
    end if;
    if v_salida = '' then
      raise exception 'La referencia no es válida' using errcode = '22023', detail = 'referencia';
    end if;
  else
    v_salida := upper(regexp_replace(v, '\s+', ' ', 'g'));
    if v_salida ~ '^MLA-?[0-9]+$' then
      v_salida := 'MLA' || regexp_replace(v_salida, '[^0-9]', '', 'g');
    end if;
  end if;

  if char_length(v_salida) > 300 then
    raise exception 'La referencia admite hasta 300 caracteres' using errcode = '22023', detail = 'referencia';
  end if;
  return v_salida;
end;
$$;

-- Rango de fechas con la fecha de Buenos Aires. `hoy` = el día; `7dias` = hoy y los 6 anteriores; `todo` o nulo = sin acotar.
-- Si viene Desde o Hasta, mandan ellos y el período rápido se ignora (RF-MLP-11: elegir Desde–hasta limpia el período).
create or replace function private.rango_fechas_control(p_periodo text, p_desde date, p_hasta date)
returns table (desde date, hasta date)
language plpgsql
stable
set search_path = ''
as $$
declare
  v_hoy date := (now() at time zone 'America/Argentina/Buenos_Aires')::date;
begin
  if p_periodo is not null and p_periodo not in ('hoy', '7dias', 'todo') then
    raise exception 'El período debe ser hoy, 7dias o todo' using errcode = '22023', detail = 'periodo';
  end if;
  if p_desde is not null and p_hasta is not null and p_desde > p_hasta then
    raise exception 'La fecha Desde no puede ser posterior a Hasta' using errcode = '22023', detail = 'desde';
  end if;
  if p_desde is not null or p_hasta is not null then
    return query select p_desde, p_hasta;
  elsif p_periodo = 'hoy' then
    return query select v_hoy, v_hoy;
  elsif p_periodo = '7dias' then
    return query select v_hoy - 6, v_hoy;
  else
    return query select null::date, null::date;
  end if;
end;
$$;

create or replace function private.registrar_historial_control(
  p_org uuid, p_empresa uuid, p_publicacion uuid, p_persona uuid, p_tipo text, p_estado_nuevo text, p_cambios jsonb
)
returns void
language sql
security definer
set search_path = ''
as $$
  insert into dominio.bitacora_control_publicaciones
    (organizacion_id, empresa_id, publicacion_id, persona_id, tipo, estado_nuevo, cambios, created_at)
  values (p_org, p_empresa, p_publicacion, p_persona, p_tipo, p_estado_nuevo, coalesce(p_cambios, '{}'::jsonb), clock_timestamp());
$$;

revoke execute on function private.autorizar_control_publicaciones(text, uuid) from public, anon, authenticated;
revoke execute on function private.normalizar_referencia_control(text) from public, anon, authenticated;
revoke execute on function private.rango_fechas_control(text, date, date) from public, anon, authenticated;
revoke execute on function private.registrar_historial_control(uuid, uuid, uuid, uuid, text, text, jsonb) from public, anon, authenticated;

-- ============================================================================
-- guardar_publicacion_control (RF-MLP-1…7, 16, 18, 19)
-- ============================================================================

-- Alta (p_id nulo) o edición. En el alta, lo no informado toma su valor por omisión: acción Subida, cantidad 1, «Suma stock» No,
-- estado Revisar. En la edición, lo no informado conserva su valor; la referencia en cambio se reemplaza tal cual llega (nulo la limpia).
-- La cuenta se elige por id o se escribe por nombre (se crea en el mismo guardado si es nueva; si vienen las dos, manda el id).
-- Fecha y responsable los fija el servidor y no cambian. Devuelve {id, cuenta_id, updated_at, hubo_cambios}.
create or replace function public.guardar_publicacion_control(
  p_empresa uuid,
  p_producto uuid default null,
  p_cuenta_id uuid default null,
  p_cuenta_nombre text default null,
  p_accion text default null,
  p_cantidad numeric default null,
  p_suma_stock boolean default null,
  p_estado text default null,
  p_referencia text default null,
  p_id uuid default null,
  p_actualizado timestamptz default null
)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_org uuid;
  v_uid uuid := (select auth.uid());
  v_hoy date := (now() at time zone 'America/Argentina/Buenos_Aires')::date;
  v_ahora timestamptz := clock_timestamp();
  v_actual dominio.publicaciones_control;
  v_producto uuid;
  v_cuenta uuid;
  v_nombre text;
  v_accion text;
  v_cantidad integer;
  v_suma boolean;
  v_estado text;
  v_ref text;
  v_cambios jsonb := '{}'::jsonb;
  v_id uuid;
  v_tipo text;
  v_n integer;
begin
  v_org := private.autorizar_control_publicaciones('edicion', p_empresa);
  if p_empresa is null then
    raise exception 'La empresa no existe' using errcode = 'PT404', detail = 'empresa';
  end if;

  -- Tope de altas y ediciones con cambios por persona y minuto, sobre el historial.
  select count(*) into v_n
    from dominio.bitacora_control_publicaciones h
   where h.persona_id = v_uid
     and h.tipo in ('registro', 'vinculo', 'edicion', 'cambio_estado')
     and h.created_at > v_ahora - interval '1 minute';
  if v_n >= 120 then
    raise exception 'Hiciste demasiados cambios en poco tiempo: esperá un minuto y reintentá' using errcode = '54000';
  end if;

  if p_id is not null then
    select * into v_actual
      from dominio.publicaciones_control p
     where p.id = p_id and p.organizacion_id = v_org and p.empresa_id = p_empresa
       for update;
    if not found then
      raise exception 'La publicación no existe' using errcode = 'PT404', detail = 'id';
    end if;
    if p_actualizado is null or p_actualizado <> v_actual.updated_at then
      raise exception 'La publicación cambió mientras la editabas: recargá la lista' using errcode = 'PT412';
    end if;
  end if;

  -- Validaciones de campo (el formulario las repite; la base es la autoridad).
  v_producto := coalesce(p_producto, v_actual.producto_id);
  if v_producto is null then
    raise exception 'Falta el producto.' using errcode = '22023', detail = 'producto';
  end if;
  v_accion := coalesce(p_accion, v_actual.accion, 'Subida');
  if v_accion not in ('Subida', 'Vinculada') then
    raise exception 'La acción debe ser Subida o Vinculada' using errcode = '22023', detail = 'accion';
  end if;
  if p_cantidad is not null and (p_cantidad <> trunc(p_cantidad) or p_cantidad < 1 or p_cantidad > 100000) then
    raise exception 'La cantidad debe ser un número entero entre 1 y 100000' using errcode = '22023', detail = 'cantidad';
  end if;
  v_cantidad := coalesce(p_cantidad::integer, v_actual.cantidad, 1);
  v_suma := coalesce(p_suma_stock, v_actual.suma_stock, false);
  v_estado := coalesce(p_estado, v_actual.estado, 'Revisar');
  if v_estado not in ('Revisar', 'Analizar', 'Publicar', 'Sumar') then
    raise exception 'El estado debe ser Revisar, Analizar, Publicar o Sumar' using errcode = '22023', detail = 'estado';
  end if;
  v_ref := private.normalizar_referencia_control(p_referencia);

  -- El producto se valida contra la organización del contexto: otro tenant contesta igual que «no existe» (CA-MLP-24).
  perform 1 from dominio.productos pr where pr.id = v_producto and pr.organizacion_id = v_org;
  if not found then
    raise exception 'El producto no existe' using errcode = 'PT404', detail = 'producto';
  end if;

  -- Cuenta: por id (de la misma empresa) o por nombre (existente o nueva). Se serializa por empresa para que dos altas
  -- simultáneas de la misma cuenta nueva no choquen ni superen el tope.
  perform pg_advisory_xact_lock(hashtextextended('mlpc:cuentas:' || p_empresa::text, 0));
  if p_cuenta_id is not null then
    select c.id into v_cuenta
      from dominio.cuentas_control_publicaciones c
     where c.id = p_cuenta_id and c.empresa_id = p_empresa and c.organizacion_id = v_org;
    if v_cuenta is null then
      raise exception 'La cuenta no existe' using errcode = 'PT404', detail = 'cuenta';
    end if;
  elsif nullif(btrim(coalesce(p_cuenta_nombre, '')), '') is not null then
    v_nombre := btrim(p_cuenta_nombre);
    if char_length(v_nombre) > 60 then
      raise exception 'El nombre de la cuenta admite hasta 60 caracteres' using errcode = '22023', detail = 'cuenta';
    end if;
    select c.id into v_cuenta
      from dominio.cuentas_control_publicaciones c
     where c.empresa_id = p_empresa and c.nombre_normalizado = lower(v_nombre);
    if v_cuenta is null then
      select count(*) into v_n from dominio.cuentas_control_publicaciones c where c.empresa_id = p_empresa;
      if v_n >= 200 then
        raise exception 'La empresa ya tiene el máximo de 200 cuentas' using errcode = '22023', detail = 'cuenta';
      end if;
      insert into dominio.cuentas_control_publicaciones (organizacion_id, empresa_id, nombre)
      values (v_org, p_empresa, v_nombre)
      returning id into v_cuenta;
    end if;
  elsif p_id is not null then
    v_cuenta := v_actual.cuenta_id;
  else
    raise exception 'Elegí la cuenta' using errcode = '22023', detail = 'cuenta';
  end if;

  -- Referencia única por (empresa, cuenta): se comprueba bajo lock y además la protege el índice único parcial.
  perform pg_advisory_xact_lock(hashtextextended('mlpc:ref:' || p_empresa::text || ':' || v_cuenta::text, 0));
  if v_ref is not null and exists (
       select 1 from dominio.publicaciones_control x
        where x.empresa_id = p_empresa and x.cuenta_id = v_cuenta and x.referencia = v_ref
          and (p_id is null or x.id <> p_id)
     ) then
    raise exception 'Esa publicación ya está registrada' using errcode = 'PT409', detail = 'referencia';
  end if;

  if p_id is null then
    begin
      insert into dominio.publicaciones_control
        (organizacion_id, empresa_id, cuenta_id, producto_id, accion, cantidad, suma_stock, estado, referencia,
         fecha, cargado_por, created_at, updated_at)
      values
        (v_org, p_empresa, v_cuenta, v_producto, v_accion, v_cantidad, v_suma, v_estado, v_ref,
         v_hoy, v_uid, v_ahora, v_ahora)
      returning id into v_id;
    exception when unique_violation then
      raise exception 'Esa publicación ya está registrada' using errcode = 'PT409', detail = 'referencia';
    end;
    v_cambios := jsonb_build_object(
      'accion', jsonb_build_object('antes', null::text, 'despues', v_accion),
      'cantidad', jsonb_build_object('antes', null::integer, 'despues', v_cantidad),
      'suma_stock', jsonb_build_object('antes', null::boolean, 'despues', v_suma),
      'estado', jsonb_build_object('antes', null::text, 'despues', v_estado),
      'referencia', jsonb_build_object('antes', null::text, 'despues', v_ref),
      'cuenta', jsonb_build_object('antes', null::uuid, 'despues', v_cuenta),
      'producto', jsonb_build_object('antes', null::uuid, 'despues', v_producto)
    );
    v_tipo := case when v_accion = 'Subida' then 'registro' else 'vinculo' end;
    perform private.registrar_historial_control(v_org, p_empresa, v_id, v_uid, v_tipo, null, v_cambios);
    return jsonb_build_object('id', v_id, 'cuenta_id', v_cuenta, 'updated_at', v_ahora, 'hubo_cambios', true);
  end if;

  -- Edición: solo los campos que cambian entran al historial; una edición sin cambios no escribe nada (RF-MLP-19).
  if v_actual.accion is distinct from v_accion then
    v_cambios := v_cambios || jsonb_build_object('accion', jsonb_build_object('antes', v_actual.accion, 'despues', v_accion));
  end if;
  if v_actual.cantidad is distinct from v_cantidad then
    v_cambios := v_cambios || jsonb_build_object('cantidad', jsonb_build_object('antes', v_actual.cantidad, 'despues', v_cantidad));
  end if;
  if v_actual.suma_stock is distinct from v_suma then
    v_cambios := v_cambios || jsonb_build_object('suma_stock', jsonb_build_object('antes', v_actual.suma_stock, 'despues', v_suma));
  end if;
  if v_actual.estado is distinct from v_estado then
    v_cambios := v_cambios || jsonb_build_object('estado', jsonb_build_object('antes', v_actual.estado, 'despues', v_estado));
  end if;
  if v_actual.referencia is distinct from v_ref then
    v_cambios := v_cambios || jsonb_build_object('referencia', jsonb_build_object('antes', v_actual.referencia, 'despues', v_ref));
  end if;
  if v_actual.cuenta_id is distinct from v_cuenta then
    v_cambios := v_cambios || jsonb_build_object('cuenta', jsonb_build_object('antes', v_actual.cuenta_id, 'despues', v_cuenta));
  end if;
  if v_actual.producto_id is distinct from v_producto then
    v_cambios := v_cambios || jsonb_build_object('producto', jsonb_build_object('antes', v_actual.producto_id, 'despues', v_producto));
  end if;

  if v_cambios = '{}'::jsonb then
    return jsonb_build_object('id', p_id, 'cuenta_id', v_actual.cuenta_id, 'updated_at', v_actual.updated_at, 'hubo_cambios', false);
  end if;

  begin
    update dominio.publicaciones_control p
       set producto_id = v_producto, cuenta_id = v_cuenta, accion = v_accion, cantidad = v_cantidad,
           suma_stock = v_suma, estado = v_estado, referencia = v_ref, updated_at = v_ahora
     where p.id = p_id;
  exception when unique_violation then
    raise exception 'Esa publicación ya está registrada' using errcode = 'PT409', detail = 'referencia';
  end;
  v_tipo := case when v_cambios ? 'estado' then 'cambio_estado' else 'edicion' end;
  perform private.registrar_historial_control(
    v_org, p_empresa, p_id, v_uid, v_tipo, case when v_tipo = 'cambio_estado' then v_estado end, v_cambios);
  return jsonb_build_object('id', p_id, 'cuenta_id', v_cuenta, 'updated_at', v_ahora, 'hubo_cambios', true);
end;
$$;

comment on function public.guardar_publicacion_control(uuid, uuid, uuid, text, text, numeric, boolean, text, text, uuid, timestamptz) is
  'F-MLP-08: alta (p_id nulo) o edición de una publicación (nivel edicion en mercado_libre); crea la cuenta nueva; deja historial; tope de 120 cambios por minuto. 42501, PT404, PT409, PT412, 22023, 54000.';

-- ============================================================================
-- sugerir_cuentas_control y personas_control_publicaciones (RF-MLP-5, RF-MLP-8b)
-- ============================================================================

-- Cuentas existentes cuyo nombre contiene el texto (sin distinguir mayúsculas). Con empresa nula, las de todas las empresas accesibles.
create or replace function public.sugerir_cuentas_control(
  p_empresa uuid default null,
  p_texto text default null,
  p_limite integer default 20
)
returns table (id uuid, empresa_id uuid, nombre text)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_org uuid;
  v_texto text := lower(btrim(coalesce(p_texto, '')));
begin
  v_org := private.autorizar_control_publicaciones('lectura', p_empresa);
  return query
    select c.id, c.empresa_id, c.nombre
      from dominio.cuentas_control_publicaciones c
     where c.organizacion_id = v_org
       and c.empresa_id in (select private.empresas_accesibles())
       and (p_empresa is null or c.empresa_id = p_empresa)
       and (v_texto = '' or strpos(c.nombre_normalizado, v_texto) > 0)
     order by c.nombre_normalizado, c.id
     limit greatest(1, least(coalesce(p_limite, 20), 50));
end;
$$;

comment on function public.sugerir_cuentas_control(uuid, text, integer) is
  'F-MLP-08: cuentas de las empresas accesibles que contienen el texto (tope 50). Exige lectura en mercado_libre. 42501, PT404.';

-- Personas con publicaciones en las empresas accesibles: solo id y nombre visible (nombre y apellido), nunca el correo.
create or replace function public.personas_control_publicaciones(p_empresa uuid default null)
returns table (user_id uuid, nombre text)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_org uuid;
begin
  v_org := private.autorizar_control_publicaciones('lectura', p_empresa);
  return query
    select q.cargado_por,
           coalesce(nullif(btrim(concat_ws(' ', pu.nombre, pu.apellido)), ''), 'Sin nombre')
      from (
        select distinct x.cargado_por
          from dominio.publicaciones_control x
         where x.organizacion_id = v_org
           and x.empresa_id in (select private.empresas_accesibles())
           and (p_empresa is null or x.empresa_id = p_empresa)
      ) q
      left join public.perfiles_usuario pu on pu.user_id = q.cargado_por
     order by 2, 1;
end;
$$;

comment on function public.personas_control_publicaciones(uuid) is
  'F-MLP-08: opciones del filtro Persona (id y nombre visible, sin correo) de quienes cargaron publicaciones en las empresas accesibles. 42501, PT404.';

-- ============================================================================
-- Privilegios (RF-MLP-15): sin `anon`, `authenticated` con grant explícito
-- ============================================================================

revoke execute on function public.guardar_publicacion_control(uuid, uuid, uuid, text, text, numeric, boolean, text, text, uuid, timestamptz) from public, anon;
revoke execute on function public.sugerir_cuentas_control(uuid, text, integer) from public, anon;
revoke execute on function public.personas_control_publicaciones(uuid) from public, anon;
grant execute on function public.guardar_publicacion_control(uuid, uuid, uuid, text, text, numeric, boolean, text, text, uuid, timestamptz) to authenticated;
grant execute on function public.sugerir_cuentas_control(uuid, text, integer) to authenticated;
grant execute on function public.personas_control_publicaciones(uuid) to authenticated;
