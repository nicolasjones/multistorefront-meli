#!/usr/bin/env bash
# Verifica contra un PostgREST REAL (con el JWT de un usuario de prueba) que los códigos de error de negocio de las RPC
# llegan como el estado HTTP esperado: PT404 -> 404, PT409 -> 409, PT412 -> 412 (con message intacto).
# Guía y alcance: docs/errores-negocio-postgrest.md, «Verificación contra un PostgREST real».
#
# SOLO LECTURA O RECHAZOS SIN EFECTOS: pide recursos inexistentes (UUID al azar) y estados que la base rechaza antes de escribir.
# No escribe en la base. Lo corre una persona con las claves del entorno (DEV); no lo ejecuta el CI.
#
# Variables obligatorias:
#   SUPABASE_URL          URL de la API (sin barra final), p. ej. la del Kong del DEV
#   SUPABASE_ANON_KEY     clave anon del entorno (solo para pedir el JWT y como apikey)
#   TEST_USER_EMAIL       usuario de prueba con rol Administrador de una organización
#   TEST_USER_PASSWORD    su contraseña
# Opcional (activa el caso PT409; sin ella se informa «omitido»):
#   TEST_COMPROBANTE_BORRADOR_ID   id de una FACTURA EN BORRADOR de esa organización (el cobro se rechaza antes de escribir)
#   TEST_FORMA_PAGO_ID             id de una forma de pago cualquiera (por defecto, un UUID al azar: el rechazo de estado llega antes)
#
# Código de salida: 0 si todo lo verificado respondió lo esperado; 1 si algún caso falló; 2 si faltan variables o no hubo JWT.
set -u
: "${SUPABASE_URL:?falta SUPABASE_URL}" "${SUPABASE_ANON_KEY:?falta SUPABASE_ANON_KEY}"
: "${TEST_USER_EMAIL:?falta TEST_USER_EMAIL}" "${TEST_USER_PASSWORD:?falta TEST_USER_PASSWORD}"
URL="${SUPABASE_URL%/}"

uuid() { cat /proc/sys/kernel/random/uuid 2>/dev/null || uuidgen; }

# El JWT se pide por contraseña; nunca se imprime.
TOKEN="$(curl -sS -X POST "$URL/auth/v1/token?grant_type=password" \
  -H "apikey: $SUPABASE_ANON_KEY" -H 'Content-Type: application/json' \
  --data "$(printf '{"email":"%s","password":"%s"}' "$TEST_USER_EMAIL" "$TEST_USER_PASSWORD")" \
  | sed -n 's/.*"access_token":"\([^"]*\)".*/\1/p')"
if [ -z "$TOKEN" ]; then echo "No se pudo obtener el JWT del usuario de prueba." >&2; exit 2; fi

FALLOS=0; OK=0; OMITIDOS=0
# caso <nombre> <función> <cuerpo JSON> <estado HTTP esperado> <code esperado>
caso() {
  local nombre="$1" fn="$2" cuerpo="$3" estado="$4" codigo="$5" salida http resp
  salida="$(curl -sS -o /dev/stdout -w '\n%{http_code}' -X POST "$URL/rest/v1/rpc/$fn" \
    -H "apikey: $SUPABASE_ANON_KEY" -H "Authorization: Bearer $TOKEN" -H 'Content-Type: application/json' --data "$cuerpo")"
  http="${salida##*$'\n'}"; resp="${salida%$'\n'*}"
  if [ "$http" = "$estado" ] && printf '%s' "$resp" | grep -Eq "\"code\" *: *\"$codigo\"" && printf '%s' "$resp" | grep -Eq '"message" *: *"[^"]'; then
    echo "OK       $nombre: HTTP $http, code $codigo, message presente"; OK=$((OK+1))
  else
    echo "FALLO    $nombre: esperaba HTTP $estado / $codigo y obtuvo HTTP $http: $(printf '%s' "$resp" | cut -c1-200)"; FALLOS=$((FALLOS+1))
  fi
}

# PT404 -> 404: recursos inexistentes (la base responde igual que para uno ajeno).
caso 'PT404 obtener_reparacion (reparación inexistente)' obtener_reparacion "{\"p_id\":\"$(uuid)\"}" 404 PT404
caso 'PT404 cuentas_web_de_cliente (cliente inexistente)' cuentas_web_de_cliente "{\"p_cliente\":\"$(uuid)\"}" 404 PT404
caso 'PT404 cancelar_invitacion (invitación inexistente)' cancelar_invitacion "{\"p_invitacion_id\":\"$(uuid)\"}" 404 PT404

# PT412 -> 412: exportar_clientes con un cursor que no existe (solo lectura).
caso 'PT412 exportar_clientes (cursor inexistente)' exportar_clientes "{\"p_despues_de\":\"$(uuid)\",\"p_limite\":10}" 412 PT412

# PT409 -> 409: cobro sobre una factura en borrador (la base rechaza antes de escribir).
if [ -n "${TEST_COMPROBANTE_BORRADOR_ID:-}" ]; then
  caso 'PT409 registrar_cobro (factura en borrador)' registrar_cobro \
    "{\"p_comprobante_id\":\"$TEST_COMPROBANTE_BORRADOR_ID\",\"p_importe\":1,\"p_forma_pago_id\":\"${TEST_FORMA_PAGO_ID:-$(uuid)}\"}" 409 PT409
else
  echo "OMITIDO  PT409 registrar_cobro: falta TEST_COMPROBANTE_BORRADOR_ID (id de una factura en borrador de prueba)"; OMITIDOS=$((OMITIDOS+1))
fi

echo "Resumen: $OK ok, $FALLOS fallos, $OMITIDOS omitidos."
[ "$FALLOS" -eq 0 ]
