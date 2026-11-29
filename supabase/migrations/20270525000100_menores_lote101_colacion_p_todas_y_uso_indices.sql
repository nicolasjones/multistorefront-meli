-- Lote 111 (menores del PR #1234, lote 101), segunda parte.
--
-- 1. `marcar_notificaciones_leidas` (C+S M1): con `p_todas := null` explícito ni fallaba ni marcaba (devolvía 0 en silencio).
--    Ahora `null` se trata como `false` (`coalesce`), de modo que sin ids y sin `p_todas = true` falla con PARAMETRO_REQUERIDO.
-- 2. `private.indices_redundantes()` (C+S M6): no comparaba la colación de cada columna (`indcollation`); un índice con otra colación
--    ya no se declara redundante (no responde las mismas comparaciones de texto). Hoy no cambia ninguna decisión: los 32 retirados
--    tenían la misma colación que su cubridor, y el detector sigue devolviendo 0 filas con el esquema real.
-- 3. Telemetría de uso de índices (C+S M4): `private.registrar_uso_indices()` no tenía ningún disparador. Se le da ejecución a
--    `kestra_orquestacion` para que la corra el flow diario `registrar-uso-indices` (infra/kestra/flows).
--
-- Reversión (migración posterior): `revoke execute on function private.registrar_uso_indices() from kestra_orquestacion;` y recrear
-- `marcar_notificaciones_leidas` e `indices_redundantes` con el cuerpo de 20270516000200 y 20270516000000 respectivamente.

create or replace function public.marcar_notificaciones_leidas(p_ids uuid[] default null, p_todas boolean default false)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_marcadas integer;
  v_todas boolean := coalesce(p_todas, false);
begin
  if auth.uid() is null then
    return 0;
  end if;
  if v_todas and p_ids is not null then
    raise exception 'PARAMETRO_AMBIGUO: pasar ids o p_todas, no ambos' using errcode = '22023';
  end if;
  if not v_todas and p_ids is null then
    raise exception 'PARAMETRO_REQUERIDO: indicar los ids a marcar o p_todas = true' using errcode = '22023';
  end if;

  -- Idempotente: solo toca avisos propios vigentes (mismo filtro de acceso que el conteo) que siguen sin leer (leido_en conserva el primer momento).
  update public.avisos_pendientes a
     set leido_en = now()
   where a.user_id = auth.uid()
     and a.organizacion_id = private.organizacion_id()
     and a.estado <> 'descartado'
     and a.leido_en is null
     and (v_todas or a.id = any (p_ids))
     and a.tipo_aviso in (
       select t.clave from public.tipos_aviso t
        where private.nivel_seccion_de_usuario(auth.uid(), t.seccion) <> 'ninguno');
  get diagnostics v_marcadas = row_count;
  return v_marcadas;
end;
$$;

revoke all on function public.marcar_notificaciones_leidas(uuid[], boolean) from public, anon;
grant execute on function public.marcar_notificaciones_leidas(uuid[], boolean) to authenticated;

create or replace function private.indices_redundantes()
returns table (esquema text, tabla text, indice text, cubierto_por text)
language sql
stable
set search_path = ''
as $$
  with ix as (
    select i.indexrelid, i.indrelid, c.relname as idx, n.nspname as sch, t.relname as tab,
           i.indisunique, i.indisprimary, i.indnatts,
           i.indkey::text as kt, i.indclass::text as ct, i.indoption::text as ot, i.indcollation::text as co,
           coalesce(pg_catalog.pg_get_expr(i.indpred, i.indrelid), '') as pred,
           coalesce(pg_catalog.pg_get_expr(i.indexprs, i.indrelid), '') as ex,
           exists (select 1 from pg_catalog.pg_constraint k where k.conindid = i.indexrelid) as por_constraint
      from pg_catalog.pg_index i
      join pg_catalog.pg_class c on c.oid = i.indexrelid
      join pg_catalog.pg_class t on t.oid = i.indrelid
      join pg_catalog.pg_namespace n on n.oid = t.relnamespace
      join pg_catalog.pg_am am on am.oid = c.relam
     where n.nspname in ('public', 'dominio') and i.indisvalid and am.amname = 'btree'
  )
  select a.sch, a.tab, a.idx, b.idx
    from ix a
    join ix b on a.indrelid = b.indrelid and a.indexrelid <> b.indexrelid
   where not a.indisunique and not a.indisprimary and not a.por_constraint
     and a.ex = '' and b.ex = '' and a.pred = b.pred
     and (b.kt = a.kt or b.kt like a.kt || ' %')
     and (b.ct = a.ct or b.ct like a.ct || ' %')
     and (b.ot = a.ot or b.ot like a.ot || ' %')
     and (b.co = a.co or b.co like a.co || ' %')
     and (a.indnatts < b.indnatts
          or (a.indnatts = b.indnatts and (b.indisunique or b.indisprimary or a.indexrelid > b.indexrelid)))
$$;

revoke all on function private.indices_redundantes() from public, anon, authenticated;

grant execute on function private.registrar_uso_indices() to kestra_orquestacion;
