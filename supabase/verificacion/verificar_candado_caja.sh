#!/usr/bin/env bash
# MSF-349 (lote 125): comprueba con DOS sesiones reales que el candado de `cerrar_caja` serializa la alta de un cobro del MISMO día
# (pgTAP corre en una sola sesión y no puede probarlo). La sesión A sostiene `private.candado_caja(empresa, día)` (el que toma
# `cerrar_caja`); la sesión B intenta registrar un cobro de ese día y debe quedar BLOQUEADA (lock_timeout); un cobro de OTRO día no.
#   CONFIRMO_BASE_DESCARTABLE=1 PSQL="psql -U postgres -d postgres" bash supabase/verificacion/verificar_candado_caja.sh
# GUARDA: la guarda REAL es `CONFIRMO_BASE_DESCARTABLE=1` (siembra y borra una organización de prueba con el fixture de
# supabase/tests/database/ventas_cierre_caja.test.sql): sin esa variable se niega (exit 2). Además solo acepta conexión por socket o
# loopback; una red privada de Docker (172.16.0.0/12) NO cuenta como local (puede ser la base de otro entorno): usá `docker exec` o un puerto
# publicado en 127.0.0.1. Es una comprobación de higiene, no una defensa: confirmar la variable es responsabilidad de quien lo corre.
# Falla (exit 1) si B no se bloquea o si el cobro de otro día se bloquea. No es ejecutable en el CI público (necesita la base con
# las migraciones aplicadas): se corre a mano tras el merge o en una base descartable.
set -euo pipefail
PSQL="${PSQL:-psql -U postgres -d postgres}"
AQUI="$(cd "$(dirname "$0")" && pwd)"
TEST="$AQUI/../tests/database/ventas_cierre_caja.test.sql"
run() { $PSQL -X -q -tA -v ON_ERROR_STOP=1 "$@"; }
rechazar() { echo "RECHAZADO: $1 (este script siembra y borra datos: solo base local o descartable)" >&2; exit 2; }
[ "${CONFIRMO_BASE_DESCARTABLE:-}" = "1" ] || rechazar "falta CONFIRMO_BASE_DESCARTABLE=1"
host=$(run -c "select coalesce(host(inet_server_addr()), 'socket')") || rechazar "no se pudo consultar la base"
case "$host" in
  socket|127.*|::1) ;;
  *) rechazar "el servidor ($host) no es local (solo socket o loopback)" ;;
esac

ORG=11111111-1111-1111-1111-111111111111
EMP=a1000000-0000-0000-0000-00000000000a
limpiar() { run -c "delete from public.organizaciones where id in ('$ORG', '22222222-2222-2222-2222-222222222222'); delete from auth.users where id::text like 'd_000000-0000-0000-0000-0000000000__'" >/dev/null 2>&1 || true; }
trap limpiar EXIT
limpiar
# Fixture: del primer `insert into organizaciones` hasta antes de `create function pg_temp.como` (inserts comunes, sin la transacción de pgTAP).
awk '/^insert into organizaciones/{p=1} /^create function pg_temp.como/{p=0} p' "$TEST" | run -1 -f -

# Sesión A: sostiene el candado del día D-3 durante 6 s (como lo haría `cerrar_caja` en curso).
run -c "begin; select private.candado_caja('$EMP', private.dia_caja('$ORG', ((current_date - 3)::text || ' 12:00:00+00')::timestamptz)); select pg_sleep(6); commit;" >/dev/null &
PID_A=$!
sleep 1.5

insertar() { # $1 = día relativo
  $PSQL -X -q -tA -c "set lock_timeout = '1500ms'; insert into dominio.cobros_comprobante
    (organizacion_id, empresa_id, comprobante_id, importe, forma_pago_id, origen, registrado_por, registrado_por_nombre, registrado_en)
    values ('$ORG', '$EMP', 'f1000000-0000-0000-0000-000000000001', 7, 'b1000000-0000-0000-0000-00000000000a', 'manual',
            'd1000000-0000-0000-0000-000000000002', 'Mostrador Uno', (((current_date - $1)::text || ' 12:00:00+00'))::timestamptz)" 2>&1 || true
}
SALIDA_MISMO=$(insertar 3)
SALIDA_OTRO=$(insertar 1)
wait "$PID_A"

echo "$SALIDA_MISMO" | grep -qi "lock timeout" || { echo "FALLA: el cobro del MISMO día no quedó bloqueado por el candado ($SALIDA_MISMO)" >&2; exit 1; }
echo "$SALIDA_OTRO" | grep -qi "lock timeout" && { echo "FALLA: el cobro de OTRO día se bloqueó ($SALIDA_OTRO)" >&2; exit 1; }
echo "OK: el candado de cerrar_caja serializa los cobros del mismo día y no bloquea los de otros días."
