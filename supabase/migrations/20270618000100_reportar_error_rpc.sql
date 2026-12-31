-- MSF-1091 · F-TDA-28 (MSF-1092) · RPC pública para reportar un error desde la ficha y el carrito de la tienda.
--
-- Esquema (Principio VII, re-verificado): la función vive en `publico` (superficie de la tienda, sin tablas) y escribe en
-- `dominio.consultas` por ser `security definer`. No se crea ninguna tabla.
--
-- AMPLIACIÓN DECLARADA del catálogo de `anon` (CA-109): hoy `crear_consulta_publica` es solo `service_role` y la tienda escribe
-- por una Edge Function; esta RPC escribe directo y por eso la lista permitida de `seguridad_global_higiene_base.test.sql` la
-- nombra de forma explícita. Compensa con: bandera, host, límite por visitante y tope diario por tienda, validación estricta.
--
-- Orden (decisiones.md D2/D5): bandera `tienda_reportar_error` → host (la tienda sale SOLO del host; la función no recibe empresa
-- ni organización) → cupo por minuto del visitante (clave propia `error|…`, 3 por minuto; se gasta también con envíos inválidos
-- porque se consume antes de validar) → tope diario de la tienda (200 reportes guardados en 24 h, contados sobre las filas
-- `origen = 'error'`; los inválidos no cuentan) → validar → insertar. Bandera apagada, host desconocido, empresa desactivada: el
-- mismo `sin_acceso`, sin tocar datos. Sin IP, `private.visitante_publico` usa el cupo único «sin-ip» (falla cerrada).
--
-- Validación: descripción 10–1.000 caracteres, nombre ≤ 100 y contacto ≤ 200 opcionales. Descripción y nombre con las reglas de
-- texto de opiniones (`private.texto_opinion_no_permitido`: sin enlaces, control ni marcas de dirección). El contacto debe ser un
-- correo (caracteres de correo, sin `/` ni `:`) o un teléfono de 7 a 15 dígitos, como en `crear_consulta_publica`: no se le aplica
-- la heurística de enlaces porque rechazaría todo correo («ejemplo.com»). `pagina` ∈ ('ficha', 'carrito'). Un producto que no es
-- visible en esa tienda se ignora (se guarda sin producto).
-- Respuestas `jsonb` con `estado` ∈ ok | invalido | limite | sin_acceso | error; el `exception when others` registra solo
-- `sqlstate`, nunca `sqlerrm`.
--
-- Migración aditiva. Reversión (migración posterior):
--   drop function if exists publico.reportar_error_por_dominio(text, text, text, uuid, text, text);
--   drop function if exists publico.capacidades_reportar_error_por_dominio(text);
--   drop function if exists private.limite_reportes_error_por_minuto();
--   drop function if exists private.limite_reportes_error_por_dia();

create or replace function private.limite_reportes_error_por_minuto()
returns integer
language sql
immutable
set search_path = ''
as $$ select 3; $$;

create or replace function private.limite_reportes_error_por_dia()
returns integer
language sql
immutable
set search_path = ''
as $$ select 200; $$;

revoke execute on function private.limite_reportes_error_por_minuto() from public, anon, authenticated;
revoke execute on function private.limite_reportes_error_por_dia() from public, anon, authenticated;

create or replace function publico.reportar_error_por_dominio(
  host text,
  descripcion text,
  pagina text,
  producto_id uuid default null,
  nombre text default null,
  contacto text default null
)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
#variable_conflict use_variable
declare
  v_empresa uuid;
  v_org uuid;
  v_limite jsonb;
  v_diarios integer;
  v_espera integer;
  v_descripcion text := btrim(coalesce(descripcion, ''));
  v_nombre text := nullif(btrim(coalesce(nombre, '')), '');
  v_contacto text := nullif(btrim(coalesce(contacto, '')), '');
  v_campos text[] := '{}';
  v_producto uuid;
begin
  if not private.bandera_activa('tienda_reportar_error') then
    return jsonb_build_object('estado', 'sin_acceso');
  end if;

  select ti.empresa_id, ti.organizacion_id
    into v_empresa, v_org
    from dominio.tiendas ti
    join dominio.empresas e on e.id = ti.empresa_id and e.organizacion_id = ti.organizacion_id
   where ti.dominio = private.normalizar_host(host)
     and e.activa;
  if v_empresa is null then
    return jsonb_build_object('estado', 'sin_acceso');
  end if;

  -- Cupo de LLAMADAS: se consume ANTES de validar, así también cuentan las llamadas inválidas.
  v_limite := private.registrar_pedido_publico(
    'error|' || private.visitante_publico(host), private.limite_reportes_error_por_minuto());
  if (v_limite ->> 'limitado')::boolean then
    return jsonb_build_object('estado', 'limite', 'espera_segundos', (v_limite ->> 'espera_segundos')::integer);
  end if;

  -- Tope diario de la tienda sobre filas guardadas (acota el crecimiento de la bandeja ante un ataque distribuido).
  select count(*)::integer,
         greatest(1, ceil(extract(epoch from (min(c.created_at) + interval '24 hours' - pg_catalog.now())))::integer)
    into v_diarios, v_espera
    from dominio.consultas c
   where c.empresa_id = v_empresa
     and c.origen = 'error'
     and c.created_at > pg_catalog.now() - interval '24 hours';
  if v_diarios >= private.limite_reportes_error_por_dia() then
    return jsonb_build_object('estado', 'limite', 'espera_segundos', v_espera);
  end if;

  if char_length(v_descripcion) < 10 or char_length(v_descripcion) > 1000
     or private.texto_opinion_no_permitido(v_descripcion) then
    v_campos := array_append(v_campos, 'descripcion'::text);
  end if;
  if pagina is null or pagina not in ('ficha', 'carrito') then
    v_campos := array_append(v_campos, 'pagina'::text);
  end if;
  if v_nombre is not null
     and (char_length(v_nombre) > 100 or private.texto_opinion_no_permitido(v_nombre)) then
    v_campos := array_append(v_campos, 'nombre'::text);
  end if;
  if v_contacto is not null
     and (char_length(v_contacto) > 200
          or not (
            v_contacto ~ '^[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,}$'
            or (v_contacto ~ '^\+?[0-9 ()-]+$'
                and char_length(pg_catalog.regexp_replace(v_contacto, '[^0-9]', '', 'g')) between 7 and 15)
          )) then
    v_campos := array_append(v_campos, 'contacto'::text);
  end if;
  if cardinality(v_campos) > 0 then
    return jsonb_build_object('estado', 'invalido', 'campos', to_jsonb(v_campos));
  end if;

  -- Un producto no visible en esta tienda (inexistente, oculto, de otra tienda u organización) se ignora.
  if producto_id is not null then
    select x.producto_id into v_producto
      from private.catalogo_tienda_efectivo(v_empresa) x
     where x.producto_id = producto_id and x.efectivo;
  end if;

  insert into dominio.consultas (organizacion_id, empresa_id, origen, nombre, contacto, mensaje, producto_id, pagina)
  values (v_org, v_empresa, 'error', v_nombre, v_contacto, v_descripcion, v_producto, pagina);

  return jsonb_build_object('estado', 'ok');
exception when others then
  raise warning 'reportar_error_por_dominio falló: %', sqlstate;
  return jsonb_build_object('estado', 'error');
end;
$$;

revoke execute on function publico.reportar_error_por_dominio(text, text, text, uuid, text, text) from public;
grant execute on function publico.reportar_error_por_dominio(text, text, text, uuid, text, text) to anon, authenticated;

comment on function publico.reportar_error_por_dominio(text, text, text, uuid, text, text) is
  'MSF-1092: reporte de error de la tienda del host como consulta (origen = error). Bandera tienda_reportar_error; la tienda sale solo del host; 3 por minuto por visitante y 200 por día por tienda; descripción 10-1000 sin enlaces; nombre y contacto opcionales. {estado: ok|invalido|limite|sin_acceso|error}. Ampliación declarada del catálogo de anon.';

-- Capacidad: ¿se dibuja la acción «Reportar un error»? Solo el valor de la bandera; host desconocido, empresa desactivada y
-- bandera apagada responden igual que cualquier falla (`{estado: error}`) y no revelan nada más. Misma forma que
-- `capacidades_opiniones_por_dominio`; no se amplía `capacidades_tienda_por_dominio` para no cambiar su contrato.
create or replace function publico.capacidades_reportar_error_por_dominio(host text)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
#variable_conflict use_variable
begin
  if not exists (
    select 1
      from dominio.tiendas ti
      join dominio.empresas e on e.id = ti.empresa_id and e.organizacion_id = ti.organizacion_id
     where ti.dominio = private.normalizar_host(host) and e.activa
  ) then
    return jsonb_build_object('estado', 'error');
  end if;
  return jsonb_build_object('estado', 'ok', 'reportar_error', private.bandera_activa('tienda_reportar_error'));
exception when others then
  raise warning 'capacidades_reportar_error_por_dominio falló: %', sqlstate;
  return jsonb_build_object('estado', 'error');
end;
$$;

revoke execute on function publico.capacidades_reportar_error_por_dominio(text) from public;
grant execute on function publico.capacidades_reportar_error_por_dominio(text) to anon, authenticated;

comment on function publico.capacidades_reportar_error_por_dominio(text) is
  'MSF-1092: {estado, reportar_error} con el valor de la bandera tienda_reportar_error para la tienda del host. Host desconocido y empresa desactivada responden {estado: error} (valor de la respuesta, no una excepción). No devuelve ningún otro dato.';
