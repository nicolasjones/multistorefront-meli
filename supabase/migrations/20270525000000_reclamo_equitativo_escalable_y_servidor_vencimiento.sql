-- Lote 111 (menores del PR #1234, lote 101): el reclamo equitativo de avisos/webhooks escala con el backlog y el vencimiento
-- de los ZIP de exportación tiene un camino periódico.
--
-- M1 (QA #1234). `private.reclamar_eventos_interno` y `private.api_reclamar_entregas` (20270516000300) numeraban con
-- `row_number() over (partition by organizacion_id ...)` TODOS los pendientes en cada reclamo: 3 ms con 300 filas, ~160-250 ms con
-- 200.000 pendientes (lineal con el backlog). Ahora cada reclamo recorre solo las organizaciones con pendientes (salto por índice,
-- «loose index scan» con CTE recursiva) y de cada una toma como mucho `p_limite * 3` filas en orden FIFO con un LATERAL +
-- LIMIT sobre un índice parcial. El trabajo es O(organizaciones con pendientes x p_limite), no O(backlog). La equidad no cambia:
-- primero la posición 1 de cada organización, luego la 2, etc., y FIFO dentro de cada una.
-- Sobremuestreo (menor M2 de Código+Seguridad): el candidato se elige sin lock con 3 veces el cupo y el lock `for update skip locked`
-- se aplica DESPUÉS, tomando los primeros `p_limite` que sigan libres en el mismo orden justo. Dos reclamadores simultáneos ya no
-- se pisan por elegir las mismas filas: el segundo salta las bloqueadas y completa con las siguientes.
-- Límite conocido: la sonda por organización recorre las entradas del índice hasta la primera vencida; una organización con miles
-- de reintentos programados a futuro y ninguno vencido cuesta una lectura de índice proporcional a esos reintentos (no al backlog total).
--
-- Camino periódico del vencimiento de ZIP (B2 de QA, MSF-817): `private.organizacion_servidor_vencimiento_exportacion()` devuelve
-- la organización cuyo servidor de exportaciones ejecuta el worker en `MODO=vencimiento` (flow `exportar-organizacion-vencimiento`,
-- diario). El bucket es único para todas las organizaciones, así que basta un servidor: se elige el de la solicitud de exportación
-- más reciente (una organización con exportaciones tiene el servidor habilitado por construcción). Solo la ejecuta
-- `kestra_orquestacion`.
--
-- Reversión (migración posterior): `drop function private.organizacion_servidor_vencimiento_exportacion();`
-- `drop index if exists public.cola_eventos_pendientes_por_org_idx; drop index if exists public.api_entregas_pendientes_por_org_idx;`
-- y recrear las dos funciones de reclamo con el cuerpo de 20270516000300_pipeline_avisos_equidad_por_organizacion.sql.

create index if not exists cola_eventos_pendientes_por_org_idx
  on public.cola_eventos (tipo, organizacion_id, proximo_intento_en, created_at, id)
  where estado = 'pendiente';

create index if not exists api_entregas_pendientes_por_org_idx
  on public.api_entregas (organizacion_id, proximo_intento_en, creada_en, id)
  where estado = 'pendiente';

create or replace function private.reclamar_eventos_interno(
  p_tipo text, p_limite integer default 10, p_duracion_reclamo_seg integer default 300, p_max_intentos integer default 3)
returns table (evento_id uuid, organizacion_id uuid, tipo text, clave_idempotencia text, carga jsonb, intento integer, vence_en timestamptz)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_ahora timestamptz;
begin
  if p_tipo is null or btrim(p_tipo) = '' then
    raise exception 'TIPO_INVALIDO: el tipo de evento es obligatorio' using errcode = 'P0001';
  end if;
  if p_limite is null or p_limite < 1 or p_limite > 100 then
    raise exception 'LIMITE_INVALIDO: el límite debe estar entre 1 y 100' using errcode = 'P0001';
  end if;
  if p_duracion_reclamo_seg is null or p_duracion_reclamo_seg < 1 or p_duracion_reclamo_seg > 3600 then
    raise exception 'DURACION_INVALIDA: la duración debe estar entre 1 y 3600 segundos' using errcode = 'P0001';
  end if;

  if p_max_intentos is null or p_max_intentos < 1 or p_max_intentos > 20 then
    raise exception 'MAX_INTENTOS_INVALIDO: el máximo de intentos debe estar entre 1 y 20' using errcode = 'P0001';
  end if;

  -- Un reclamo vencido vuelve a estar disponible, o pasa a agotada si ya gastó sus intentos.
  update public.cola_eventos c
  set estado = case when c.intentos >= p_max_intentos then 'agotada' else 'pendiente' end,
      reclamada_en = null, vence_en = null,
      proximo_intento_en = clock_timestamp(),
      ultimo_error_sanitizado = 'RECLAMO_VENCIDO',
      updated_at = clock_timestamp()
  where c.tipo = p_tipo and c.estado = 'reclamada' and c.vence_en <= clock_timestamp();

  v_ahora := clock_timestamp();

  return query
  with recursive orgs(org) as (
    -- Salto por índice: una lectura por organización con pendientes, no una por fila.
    (select k.organizacion_id from public.cola_eventos k
      where k.tipo = p_tipo and k.estado = 'pendiente' and k.proximo_intento_en <= v_ahora
      order by k.organizacion_id limit 1)
    union all
    select (select k.organizacion_id from public.cola_eventos k
             where k.tipo = p_tipo and k.estado = 'pendiente' and k.proximo_intento_en <= v_ahora and k.organizacion_id > o.org
             order by k.organizacion_id limit 1)
      from orgs o where o.org is not null
  ), por_org as (
    -- Primeras filas FIFO de cada organización (índice parcial); la posición dentro de la organización es la «ronda».
    select x.id, x.proximo_intento_en, x.created_at,
           row_number() over (partition by x.organizacion_id order by x.proximo_intento_en, x.created_at, x.id) as ronda
      from orgs o
      cross join lateral (
        select k.id, k.organizacion_id, k.proximo_intento_en, k.created_at
          from public.cola_eventos k
         where k.tipo = p_tipo and k.estado = 'pendiente' and k.proximo_intento_en <= v_ahora and k.organizacion_id = o.org
         order by k.proximo_intento_en, k.created_at, k.id
         limit p_limite * 3
      ) x
     where o.org is not null
  ), elegidos as (
    select r.id, r.ronda, r.proximo_intento_en, r.created_at
      from por_org r
     order by r.ronda, r.proximo_intento_en, r.created_at, r.id
     limit p_limite * 3
  ), candidatos as (
    -- El lock se toma al final y en orden justo: lo que otro reclamador ya tiene se salta y se completa con la siguiente fila.
    select c.id from public.cola_eventos c
      join elegidos e on e.id = c.id
     where c.estado = 'pendiente'
     order by e.ronda, e.proximo_intento_en, e.created_at, e.id
     limit p_limite
       for update of c skip locked
  ), reclamados as (
    update public.cola_eventos c
    set estado = 'reclamada', intentos = c.intentos + 1,
        reclamada_en = clock_timestamp(),
        vence_en = clock_timestamp() + make_interval(secs => p_duracion_reclamo_seg),
        updated_at = clock_timestamp()
    from candidatos k where c.id = k.id
    returning c.id, c.organizacion_id, c.tipo, c.clave_idempotencia, c.carga, c.intentos, c.vence_en
  )
  select r.id, r.organizacion_id, r.tipo, r.clave_idempotencia, r.carga, r.intentos, r.vence_en
  from reclamados r;
end;
$$;

create or replace function private.api_reclamar_entregas(p_limite integer default 20, p_lease_seg integer default 300)
returns setof public.api_entregas
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_ahora timestamptz;
begin
  if p_limite is null or p_limite < 1 or p_limite > 100 then
    raise exception 'LIMITE_INVALIDO' using errcode = '22023';
  end if;
  if p_lease_seg is null or p_lease_seg < 1 or p_lease_seg > 3600 then
    raise exception 'DURACION_INVALIDA' using errcode = '22023';
  end if;

  -- Un reclamo vencido vuelve a estar disponible; si ya gastó los 5 intentos
  -- (D-6) queda agotada.
  update public.api_entregas d
     set estado = case when d.intentos >= 5 then 'agotada' else 'pendiente' end,
         reclamada_en = null, vence_en = null,
         proximo_intento_en = clock_timestamp(),
         ultimo_error_sanitizado = 'RECLAMO_VENCIDO',
         actualizada_en = clock_timestamp()
   where d.estado = 'reclamada' and d.vence_en <= clock_timestamp();

  v_ahora := clock_timestamp();

  return query
  with recursive orgs(org) as (
    (select d.organizacion_id from public.api_entregas d
      where d.estado = 'pendiente' and d.proximo_intento_en <= v_ahora
      order by d.organizacion_id limit 1)
    union all
    select (select d.organizacion_id from public.api_entregas d
             where d.estado = 'pendiente' and d.proximo_intento_en <= v_ahora and d.organizacion_id > o.org
             order by d.organizacion_id limit 1)
      from orgs o where o.org is not null
  ), por_org as (
    -- Una suscripción PAUSADA conserva sus entregas pendientes y las recibe al reactivarse (no se pierden ni se entregan
    -- mientras está pausada): se excluyen aquí, antes de numerar las rondas.
    select x.id, x.proximo_intento_en, x.creada_en,
           row_number() over (partition by x.organizacion_id order by x.proximo_intento_en, x.creada_en, x.id) as ronda
      from orgs o
      cross join lateral (
        select d.id, d.organizacion_id, d.proximo_intento_en, d.creada_en
          from public.api_entregas d
          join public.api_suscripciones s on s.id = d.suscripcion_id and s.activa
         where d.estado = 'pendiente' and d.proximo_intento_en <= v_ahora and d.organizacion_id = o.org
         order by d.proximo_intento_en, d.creada_en, d.id
         limit p_limite * 3
      ) x
     where o.org is not null
  ), elegidas as (
    select r.id, r.ronda, r.proximo_intento_en, r.creada_en
      from por_org r
     order by r.ronda, r.proximo_intento_en, r.creada_en, r.id
     limit p_limite * 3
  ), candidatas as (
    select d.id from public.api_entregas d
      join elegidas e on e.id = d.id
     where d.estado = 'pendiente'
     order by e.ronda, e.proximo_intento_en, e.creada_en, e.id
     limit p_limite
       for update of d skip locked
  ), reclamadas as (
    update public.api_entregas d
       set estado = 'reclamada', intentos = d.intentos + 1,
           reclamada_en = clock_timestamp(),
           vence_en = clock_timestamp() + make_interval(secs => p_lease_seg),
           actualizada_en = clock_timestamp()
      from candidatas c where d.id = c.id
     returning d.*
  )
  select * from reclamadas;
end;
$$;

create or replace function private.organizacion_servidor_vencimiento_exportacion()
returns uuid
language sql
stable
security definer
set search_path = ''
as $$
  select p.organizacion_id
    from public.procesos_masivos p
    join public.conexiones c on c.organizacion_id = p.organizacion_id and c.sistema_externo = 'historial-ventas'
   where p.funcionalidad = 'exportacion_total'
   order by p.creado_en desc
   limit 1
$$;

revoke all on function private.organizacion_servidor_vencimiento_exportacion() from public, anon, authenticated;
grant execute on function private.organizacion_servidor_vencimiento_exportacion() to kestra_orquestacion;

comment on function private.organizacion_servidor_vencimiento_exportacion() is
  'Organización cuyo servidor de exportaciones corre la purga diaria de ZIP vencidos (flow exportar-organizacion-vencimiento). NULL si nadie exportó nunca.';
