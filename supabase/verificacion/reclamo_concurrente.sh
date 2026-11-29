#!/usr/bin/env bash
# Lote 111 (QA #1249 f): comprueba con DOS sesiones reales que el reclamo equitativo de `cola_eventos` no entrega la misma fila a dos
# reclamadores y que el sobremuestreo hace que el segundo complete su cupo. Solo base LOCAL/DESCARTABLE: inserta y borra eventos de tipo
# `zz.concurrente` de la primera organización.
#   CONFIRMO_BASE_DESCARTABLE=1 PSQL="psql -U postgres -d postgres" bash supabase/verificacion/reclamo_concurrente.sh
# GUARDA: se niega (exit 2) si no se confirma con CONFIRMO_BASE_DESCARTABLE=1, si el servidor no es local (socket, loopback o red
# privada de Docker 172.16-31.x.x) o si `cola_eventos` ya tiene más de 1000 filas (señal de una base con datos reales).
# Falla (exit 1) si hay filas repetidas o si alguna sesión recibe menos de su cupo. Doc: docs/api-publica.md.
set -euo pipefail
PSQL="${PSQL:-psql -U postgres -d postgres}"
LIMITE=10
run() { $PSQL -X -q -tA -v ON_ERROR_STOP=1 "$@"; }

rechazar() { echo "RECHAZADO: $1 (este script inserta y borra filas: solo base local o descartable)" >&2; exit 2; }
[ "${CONFIRMO_BASE_DESCARTABLE:-}" = "1" ] || rechazar "falta CONFIRMO_BASE_DESCARTABLE=1"
info=$(run -c "select coalesce(host(inet_server_addr()), 'socket') || '|' || (select count(*) from public.cola_eventos)") || rechazar "no se pudo consultar la base"
host=${info%%|*}; filas=${info##*|}
case "$host" in
  socket|127.*|::1|172.1[6-9].*|172.2[0-9].*|172.3[01].*) ;;
  *) rechazar "el servidor ($host) no es local ni una red privada de Docker" ;;
esac
[ "$filas" -le 1000 ] 2>/dev/null || rechazar "cola_eventos tiene $filas filas: parece una base con datos reales"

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
