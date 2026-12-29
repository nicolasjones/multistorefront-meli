#!/usr/bin/env bash
# Merge de un PR a `dokploy` SOLO si hay tres revisiones independientes aprobadas sobre el commit vigente
# (regla de CLAUDE.md y de la constitución). Uso: scripts/merge-con-revisiones.sh <N> [--solo-docs]
#
#   - Exige tres comentarios del PR, de una persona con permisos sobre el repo (OWNER, MEMBER o COLLABORATOR), cuya
#     PRIMERA línea es exactamente (con los primeros 12 caracteres del SHA vigente):
#       REVISIÓN QA · APROBADO · SHA: <sha12>
#       REVISIÓN CÓDIGO · APROBADO · SHA: <sha12>
#       REVISIÓN SEGURIDAD · APROBADO · SHA: <sha12>
#     Una cita o una respuesta que mencione la frase en otra posición no cuenta.
#   - Exige los checks requeridos en verde (por defecto: `validacion`, el agregador de todos los jobs de validate.yml) y el PR limpio y al día con su base.
#   - Exige que el PR apunte a la rama `dokploy` (BASE_REQUERIDA para otra) y que ningún `specs/*/tasks.md` tocado
#     tenga una tarea `[ ]` abierta (ninguna tarea suelta). Si no puede leer algo, NO mergea: falla cerrado.
#   - Exige spec, plan y tasks en ramas de épica: la rama es `epic/MSF-N-<slug>` y el commit del PR trae `specs/MSF-N-*/` con `spec.md`, `plan.md` y
#     `tasks.md` de al menos 200 bytes (también en --solo-docs). Sin opción para saltearlo; si no puede leer, no mergea.
#   - Mergea con merge commit (nunca squash ni rebase) y --match-head-commit.
#   - --solo-docs: solo para PR cuyos archivos (todos, paginados, incluidos los renombrados) son `docs/**/*.md` o
#     `specs/**/*.md`; se exime de las revisiones de QA y de código, pero NO de la de seguridad (siguen exigidos el CI, el PR limpio y que ningún archivo sea un enlace simbólico). Quedan fuera
#     CLAUDE.md, AGENTS.md, .specify/, .claude/, .agents/, .github/ y scripts/: gobiernan a los agentes o al CI.
# Un CI verde NO reemplaza las revisiones. Variables: GH_REPO (por defecto nicolasjones/multistorefront-meli),
# CHECKS_REQUERIDOS ("a b c", tiene que incluir validacion o sale con 2) y BASE_REQUERIDA (por defecto dokploy).
# Límite conocido: es una compuerta de disciplina, no de seguridad. Con un único usuario con permisos, quien comenta
# puede ser quien escribió el código; la protección real exige una regla de rama en GitHub (ver docs).
set -uo pipefail
N="${1:-}"; MODO="${2:-}"
[[ "$N" =~ ^[0-9]+$ ]] || { echo "Uso: $0 <N> [--solo-docs]   (N = número de PR, solo dígitos)"; exit 2; }
[ -z "$MODO" ] || [ "$MODO" = "--solo-docs" ] || { echo "Opción desconocida: $MODO"; exit 2; }
REPO="${GH_REPO:-nicolasjones/multistorefront-meli}"
BASE="${BASE_REQUERIDA:-dokploy}"
DIR_SCRIPT="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
TMP=$(mktemp -d) || { echo "No pude crear un directorio temporal"; exit 2; }
trap 'rm -rf "$TMP"' EXIT
# leer_ref <ref> <ruta> <destino>: baja un archivo del repo en <ref>. Devuelve 0 (leído), 1 (no existe: HTTP 404) o 2 (no pude leerlo).
leer_ref() {
  local codificada
  codificada=$(jq -rn --arg p "$2" '$p | split("/") | map(@uri) | join("/")') || return 2
  if gh api -H 'Accept: application/vnd.github.raw' "repos/$REPO/contents/$codificada?ref=$1" >"$3" 2>"$TMP/err"; then return 0; fi
  if grep -qE '(^|[^0-9])404([^0-9]|$)' "$TMP/err"; then return 1; fi
  return 2
}
J=$(gh pr view "$N" -R "$REPO" --json state,headRefOid,headRefName,baseRefName,mergeStateStatus,isDraft,changedFiles 2>/dev/null) || { echo "No pude leer el PR #$N de $REPO"; exit 2; }
ESTADO=$(jq -r .state <<<"$J"); SHA=$(jq -r .headRefOid <<<"$J"); MS=$(jq -r .mergeStateStatus <<<"$J"); BASEPR=$(jq -r .baseRefName <<<"$J"); RAMA=$(jq -r .headRefName <<<"$J"); CAMBIADOS=$(jq -r .changedFiles <<<"$J"); BORRADOR=$(jq -r .isDraft <<<"$J")
[ "$ESTADO" = "OPEN" ] || { echo "#$N no está abierto ($ESTADO)"; exit 1; }
FALTA=""
[ "$BORRADOR" = "false" ] || FALTA+=$'\n'" - el PR está en borrador o GitHub no informó isDraft (hoy: $BORRADOR): marcalo listo con gh pr ready $N"
[ "$BASEPR" = "$BASE" ] || FALTA+=$'\n'" - el PR apunta a '$BASEPR', no a '$BASE'"

# Archivos del PR: una sola llamada (todas las páginas), con el nombre anterior si fue renombrado. Falla cerrado.
ARCHIVOS_JSON=$(gh api "repos/$REPO/pulls/$N/files" --paginate 2>/dev/null) || { echo "No pude listar los archivos del PR #$N"; exit 2; }
ARCHIVOS=$(jq -r '.[] | .filename, (.previous_filename // empty)' <<<"$ARCHIVOS_JSON" 2>/dev/null) || { echo "La lista de archivos del PR #$N no es válida"; exit 2; }
[ -n "$ARCHIVOS" ] || { echo "El PR #$N no tiene archivos"; exit 2; }
# Un nombre con caracteres de control (un salto de línea, por ejemplo) rompería todo lo que sigue, que lee los nombres por líneas: no se acepta.
jq -e '[.[] | (.filename, (.previous_filename // "")) | test("[\u0001-\u001f\u007f]")] | any | not' <<<"$ARCHIVOS_JSON" >/dev/null 2>&1 || { echo "La lista de archivos del PR #$N trae un nombre con caracteres de control (o no se puede leer sin ambigüedad)"; exit 2; }
# La API de archivos de un PR devuelve como máximo 3000: si hay tantos, o no coincide la cuenta, no se puede afirmar qué toca.
LISTADOS=$(jq -r '.[].filename' <<<"$ARCHIVOS_JSON" | wc -l)
{ [[ "$CAMBIADOS" =~ ^[0-9]+$ ]] && [ "$CAMBIADOS" -lt 3000 ] && [ "$LISTADOS" -eq "$CAMBIADOS" ]; } || { echo "No puedo confiar en la lista de archivos del PR #$N (changedFiles=$CAMBIADOS, listados=$LISTADOS; tope de la API: 3000)"; exit 2; }
# Los borrados no se pueden leer en el commit del PR: se excluyen de la lectura de tasks.md.
VIGENTES=$(jq -r '.[] | select(.status != "removed") | .filename' <<<"$ARCHIVOS_JSON")

if [ "$MODO" = "--solo-docs" ]; then
  OTROS=$(grep -vE '^(docs|specs)/.+\.md$' <<<"$ARCHIVOS" | head -3)
  [ -z "$OTROS" ] || { printf "#%s no es solo documentación (docs/**/*.md, specs/**/*.md); toca:\n%s\n" "$N" "$OTROS"; exit 1; }
  # Un .md puede ser un enlace simbólico (la lista de archivos del PR no lo distingue): se pide su tipo en el SHA del PR. Falla cerrado.
  while IFS= read -r F; do
    [ -n "$F" ] || continue
    RUTA=$(jq -rn --arg p "$F" '$p | split("/") | map(@uri) | join("/")')
    TIPO=$(gh api "repos/$REPO/contents/$RUTA?ref=$SHA" --jq .type 2>/dev/null) || { FALTA+=$'\n'" - no pude leer el tipo de $F en $SHA (no se descarta un enlace simbólico)"; continue; }
    [ "$TIPO" = "file" ] || FALTA+=$'\n'" - $F no es un archivo normal (tipo: $TIPO); --solo-docs no admite enlaces simbólicos"
  done <<<"$VIGENTES"
fi
# Revisiones: primera línea exacta, autor con permisos sobre el repo y comentario sin editar después de creado (un comentario editado no vale como aprobación del SHA).
# --solo-docs se exime de QA y de código, pero NO de seguridad: la documentación se publica y es donde se filtraría un host, un secreto o un dato de cliente.
CORTO="${SHA:0:12}"
PRIMERAS=$(gh api "repos/$REPO/issues/$N/comments" --paginate --jq '.[] | select(.author_association == "OWNER" or .author_association == "MEMBER" or .author_association == "COLLABORATOR") | select((.updated_at // .created_at) == .created_at) | .body | split("\n")[0] | rtrimstr("\r")' 2>/dev/null) || { echo "No pude leer los comentarios del PR #$N"; exit 2; }
if [ "$MODO" = "--solo-docs" ]; then REVISORES=("SEGURIDAD"); else REVISORES=("QA" "CÓDIGO" "SEGURIDAD"); fi
for REV in "${REVISORES[@]}"; do
  grep -Fxq "REVISIÓN ${REV} · APROBADO · SHA: ${CORTO}" <<<"$PRIMERAS" || FALTA+=$'\n'" - revisión ${REV} aprobada sobre ${CORTO} (primera línea exacta del comentario)"
done

# Nunca se avanza sin spec, plan y tasks (constitución, Principio II): la rama es `epic/MSF-N-<slug>` y el commit del PR trae
# `specs/MSF-N-*/` con `spec.md`, `plan.md` y `tasks.md` (de al menos 200 bytes cada uno). Rige también en --solo-docs. No hay opción
# para saltearlo. Los demás archivos de Spec Kit (research, data-model, contracts, quickstart) son opcionales. Si no puede leer, falla.
# Límite conocido: comprueba que existan y no estén vacíos, no su calidad (la revisan QA y código); alcanza con que exista la carpeta
# de la épica de la rama (un segundo PR de la misma épica no necesita agregar otra).
MIN_BYTES=200
if [[ "$RAMA" =~ ^epic/MSF-([0-9]+)-. ]]; then
  NUM=$((10#${BASH_REMATCH[1]}))  # sin ceros a la izquierda: MSF-007 es MSF-7
  if ! DIRS=$(gh api "repos/$REPO/contents/specs?ref=$SHA" --jq '.[] | select(.type == "dir") | .name' 2>/dev/null); then
    FALTA+=$'\n'" - no pude listar specs/ en $SHA (no se puede comprobar que exista la spec, el plan y las tareas)"
  else
    CARPETAS=$(grep -E "^MSF-0*${NUM}-" <<<"$DIRS" | sort)
    if [ -z "$CARPETAS" ]; then
      FALTA+=$'\n'" - la carpeta specs/MSF-${NUM}-<slug>/ con spec.md, plan.md y tasks.md (nunca se avanza sin spec, plan y tasks)"
    else
      COMPLETA=0; PENDIENTE=""
      while IFS= read -r CARPETA; do
        ENC=$(jq -rn --arg p "$CARPETA" '$p | @uri')
        if ! ARCH=$(gh api "repos/$REPO/contents/specs/$ENC?ref=$SHA" --jq '.[] | select(.type == "file") | "\(.name)\t\(.size)"' 2>/dev/null); then
          FALTA+=$'\n'" - no pude listar specs/$CARPETA/ en $SHA (no se puede comprobar spec, plan y tasks)"; COMPLETA=-1; break
        fi
        FALTANTES=""
        for DOC in spec.md plan.md tasks.md; do
          TAM=$(awk -F'\t' -v d="$DOC" '$1==d{print $2}' <<<"$ARCH")
          { [[ "$TAM" =~ ^[0-9]+$ ]] && [ "$TAM" -ge "$MIN_BYTES" ]; } || FALTANTES+=$'\n'" - specs/$CARPETA/$DOC (obligatorio, de al menos $MIN_BYTES bytes: nunca se avanza sin spec, plan y tasks)"
        done
        if [ -z "$FALTANTES" ]; then COMPLETA=1; VIGENTES+=$'\n'"specs/$CARPETA/tasks.md"; break; fi
        [ -n "$PENDIENTE" ] || PENDIENTE="$FALTANTES"
      done <<<"$CARPETAS"
      [ "$COMPLETA" = "1" ] || { [ "$COMPLETA" = "-1" ] || FALTA+="$PENDIENTE"; }
    fi
  fi
elif [[ "$RAMA" =~ ^(fix|chore|docs|feat|refactor|test|ci)/ ]]; then
  :  # cambio menor (skill cambio-menor): sin épica no hay spec; las tres revisiones, el CI y el PR limpio siguen exigidos
else
  FALTA+=$'\n'" - la rama '$RAMA' no es epic/MSF-N-<slug> (épica con specs/MSF-N-<slug>/) ni fix|chore|docs|feat|refactor|test|ci/<slug> (cambio menor)"
fi

# Ninguna tarea suelta: los tasks.md que toca el PR no pueden tener tareas abiertas. Si no se puede leer, falla.
while IFS= read -r F; do
  # Cualquier tasks.md bajo specs/ (también con acentos o espacios en la carpeta): la ruta se codifica por segmento.
  [[ "$F" == specs/*/tasks.md || "$F" == specs/tasks.md ]] || continue
  RUTA=$(jq -rn --arg p "$F" '$p | split("/") | map(@uri) | join("/")')
  CONTENIDO=$(gh api -H 'Accept: application/vnd.github.raw' "repos/$REPO/contents/$RUTA?ref=$SHA" 2>/dev/null) || { FALTA+=$'\n'" - no pude leer $F en $SHA (no se puede comprobar que no haya tareas sueltas)"; continue; }
  ABIERTAS=$(grep -cE '^[[:space:]>]*(([-*+]|[0-9]+[.)])[[:space:]]+)+\[[[:space:]]\]' <<<"$CONTENIDO")
  [ "$ABIERTAS" = "0" ] || FALTA+=$'\n'" - $F tiene $ABIERTAS tarea(s) abierta(s) (ninguna tarea suelta)"
done < <(sort -u <<<"$VIGENTES")

# Checks exigidos en verde. Un check rojo NUNCA se saltea.
CHECKS=$(gh pr checks "$N" -R "$REPO" 2>/dev/null)
read -ra REQUERIDOS <<<"${CHECKS_REQUERIDOS:-validacion}"
[ "${#REQUERIDOS[@]}" -gt 0 ] || { echo "CHECKS_REQUERIDOS está vacío: un check rojo nunca se saltea, no se puede exigir ninguno"; exit 2; }
# Un CHECKS_REQUERIDOS sin validacion dejaría mergear con el agregador en rojo: se puede sumar checks, no quitarlo.
case " ${REQUERIDOS[*]} " in *" validacion "*) ;; *) echo "CHECKS_REQUERIDOS tiene que incluir validacion (el agregador de todos los jobs): no se puede mergear sin exigirlo"; exit 2 ;; esac
for C in "${REQUERIDOS[@]}"; do
  V=$(awk -F'\t' -v c="$C" '$1==c{print $2}' <<<"$CHECKS")
  [ "$V" = "pass" ] || FALTA+=$'\n'" - $C en verde (hoy: ${V:-pendiente})"
done
[ "$MS" = "CLEAN" ] || FALTA+=$'\n'" - PR limpio (hoy: $MS)"
# Al día con la base: el repo no admite la protección de rama «exigir al día», así que se comprueba acá. Un PR atrasado
# no se probó contra lo último que entró y puede chocar con otra épica; si no se puede comparar, no se mergea.
ATRASADO=$(gh api "repos/$REPO/compare/$SHA...$BASEPR" --jq .ahead_by 2>/dev/null) || ATRASADO=""
case "$ATRASADO" in
  0) ;;
  ''|*[!0-9]*) FALTA+=$'\n'" - comparar el PR con $BASEPR (no pude leer cuánto se atrasó)" ;;
  *) FALTA+=$'\n'" - PR al día con $BASEPR (atrasado $ATRASADO commit(s) respecto de $BASEPR: traelo con merge, empujá y esperá las revisiones y el CI de nuevo)" ;;
esac

if [ -n "$FALTA" ]; then printf 'NO MERGEO #%s. Falta:%s\n' "$N" "$FALTA"; exit 1; fi
gh pr merge "$N" -R "$REPO" --merge --match-head-commit "$SHA" && echo "#$N mergeado ($SHA)"
