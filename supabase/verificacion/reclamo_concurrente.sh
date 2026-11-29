#!/usr/bin/env bash
# Lote 111 (QA #1249 f): comprueba con DOS sesiones reales que el reclamo equitativo de `cola_eventos` no entrega la misma fila a dos
# reclamadores y que el sobremuestreo hace que el segundo complete su cupo. Solo base LOCAL/DESCARTABLE: inserta y borra eventos de tipo
# `zz.concurrente` de la primera organización.
#   PSQL="psql -U postgres -d postgres" bash supabase/verificacion/reclamo_concurrente.sh
# Falla (exit 1) si hay filas repetidas o si alguna sesión recibe menos de su cupo. Doc: docs/api-publica.md.
set -euo pipefail
PSQL="${PSQL:-psql -U postgres -d postgres}"
LIMITE=10
run() { $PSQL -X -q -tA -v ON_ERROR_STOP=1 "$@"; }

run -c "insert into public.cola_eventos (organizacion_id, tipo, clave_idempotencia, carga, proximo_intento_en)
        select (select id from public.organizaciones order by id limit 1), 'zz.concurrente', 'k' || g, '{}', now() - interval '1 hour' - g * interval '1 second'
          from generate_series(1, 60) g"
trap 'run -c "delete from public.cola_eventos where tipo = '"'"'zz.concurrente'"'"'" >/dev/null' EXIT

A=$(mktemp); B=$(mktemp)
# Sesión A reclama y mantiene su transacción abierta 4 s (los locks siguen tomados); sesión B reclama mientras tanto.
( run -c "begin; select evento_id from private.reclamar_eventos_interno('zz.concurrente', $LIMITE, 300, 3); select pg_sleep(4); commit;" > "$A" ) &
sleep 1
run -c "select evento_id from private.reclamar_eventos_interno('zz.concurrente', $LIMITE, 300, 3)" > "$B"
wait

grep -E '^[0-9a-f-]{36}$' "$A" | sort > "$A.ids"; grep -E '^[0-9a-f-]{36}$' "$B" | sort > "$B.ids"
na=$(wc -l < "$A.ids"); nb=$(wc -l < "$B.ids"); comunes=$(comm -12 "$A.ids" "$B.ids" | wc -l)
echo "sesión A: $na filas, sesión B: $nb filas, repetidas: $comunes"
rm -f "$A" "$B" "$A.ids" "$B.ids"
[ "$comunes" -eq 0 ] && [ "$na" -eq "$LIMITE" ] && [ "$nb" -eq "$LIMITE" ] || { echo "FALLA: el reclamo concurrente repitió filas o dejó cupo sin llenar" >&2; exit 1; }
echo "OK: dos reclamadores simultáneos reciben $LIMITE filas distintas cada uno"
