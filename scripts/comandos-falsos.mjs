import { chmodSync, writeFileSync } from "node:fs";
import path from "node:path";

// `gh` falso para las pruebas de `merge-con-revisiones.sh`: sirve JSON crudo, aplica `--jq` con jq real, exige `--paginate` en los listados
// y registra los argumentos de `gh pr merge` y las rutas de `contents` pedidas. Lo que sirve se controla con variables `FAKE_*` del entorno de cada prueba.
const GH = `#!/usr/bin/env bash
if [ "$1" = "pr" ] && [ "$2" = "view" ]; then echo "$FAKE_PR"; exit 0; fi
if [ "$1" = "pr" ] && [ "$2" = "checks" ]; then printf '%b' "$FAKE_CHECKS"; exit 0; fi
if [ "$1" = "pr" ] && [ "$2" = "merge" ]; then echo "$*" > "$FAKE_LOG"; echo ok; exit 0; fi
if [ "$1" = "api" ]; then
  shift; ruta=""; filtro="."; paginar=0
  while [ $# -gt 0 ]; do
    case "$1" in --jq) filtro="$2"; shift ;; --paginate) paginar=1 ;; -H) shift ;; *) ruta="$1" ;; esac
    shift
  done
  # Tipo de un archivo en el SHA del PR (--solo-docs descarta los enlaces simbólicos): file por omisión.
  if [ "$filtro" = ".type" ]; then [ -n "\${FAKE_TIPO_FALLA:-}" ] && exit 1; echo "\${FAKE_TIPO:-file}"; exit 0; fi
  case "$ruta" in
    */files) [ "$paginar" = 1 ] || { echo "falta --paginate en $ruta" >&2; exit 1; }
             [ -n "\${FAKE_FILES_FALLA:-}" ] && exit 1
             # Sin --jq (una sola llamada): JSON crudo, como la API real con --paginate.
             if [ "$filtro" = "." ]; then cat "$FAKE_FILES_JSON"; else jq -r "$filtro" < "$FAKE_FILES_JSON"; fi ;;
    # Cuántos commits de la base le faltan a la cabeza del PR (comparación base...cabeza).
    */compare/*) [ -n "\${FAKE_COMPARE_FALLA:-}" ] && { echo "gh: HTTP 500" >&2; exit 1; }; printf '%s' "\${FAKE_ATRASADO:-0}" ;;
    */comments) [ "$paginar" = 1 ] || { echo "falta --paginate en $ruta" >&2; exit 1; }
                jq -r "$filtro" < "$FAKE_COMMENTS_JSON" ;;
    # Listado de las carpetas de specs/ y de los archivos de una carpeta (JSON, con el filtro --jq aplicado de verdad).
    */contents/specs\\?ref=*) [ -n "\${FAKE_SPECS_FALLA:-}" ] && exit 1; jq -r "$filtro" <<<"$FAKE_SPECS_DIRS" ;;
    # Cierre de documentación: se sirve por nombre; el cierre es del SHA del PR y la spec puede venir de la base o del PR.
    */contents/specs/*/cierre-documentacion.md\\?ref=dokploy) echo "$ruta" >> "$FAKE_CONTENTS_LOG"; [ -n "\${FAKE_CIERRE_BASE_FALLA:-}" ] && { echo "gh: HTTP 500" >&2; exit 1; }
        [ -n "\${FAKE_CIERRE_BASE:-}" ] || { echo "gh: Not Found (HTTP 404)" >&2; exit 1; }; printf '%s' "$FAKE_CIERRE_BASE" ;;
    */contents/specs/*/cierre-documentacion.md\\?ref=*) echo "$ruta" >> "$FAKE_CONTENTS_LOG"; [ -n "\${FAKE_CIERRE_FALLA:-}" ] && { echo "gh: HTTP 500" >&2; exit 1; }
        [ -n "\${FAKE_CIERRE_AUSENTE:-}" ] && { echo "gh: Not Found (HTTP 404)" >&2; exit 1; }; printf '%s' "$FAKE_CIERRE" ;;
    */contents/specs/*/spec.md\\?ref=*) echo "$ruta" >> "$FAKE_CONTENTS_LOG"; ref="\${ruta#*\\?ref=}"
        if [ "$ref" = "dokploy" ]; then
          [ -n "\${FAKE_SPEC_BASE_FALLA:-}" ] && { echo "gh: HTTP 500" >&2; exit 1; }
          [ -n "\${FAKE_SPEC_BASE_AUSENTE:-}" ] && { echo "gh: Not Found (HTTP 404)" >&2; exit 1; }; printf '%s' "$FAKE_SPEC_BASE"
        else
          [ -n "\${FAKE_SPEC_CABEZA_FALLA:-}" ] && { echo "gh: HTTP 500" >&2; exit 1; }; printf '%s' "$FAKE_SPEC_CABEZA"
        fi ;;
    # Los archivos .md van antes que el listado de la carpeta: ambos coinciden con el comodín de specs/.
    */contents/specs/*.md\\?ref=*) echo "$ruta" >> "$FAKE_CONTENTS_LOG"; [ -n "\${FAKE_TASKS_FALLA:-}" ] && exit 1; [ -n "\${FAKE_TASKS_FALLA_EN:-}" ] && [[ "$ruta" == *"$FAKE_TASKS_FALLA_EN"* ]] && exit 1; printf '%s' "$FAKE_TASKS" ;;
    */contents/specs/*\\?ref=*) echo "$ruta" >> "$FAKE_CONTENTS_LOG"; [ -n "\${FAKE_SPECS_FALLA:-}" ] && exit 1; [ "\${FAKE_SPECS_FALLA_CARPETA:-}" = 1 ] && exit 1
        d="\${ruta#*/contents/specs/}"; d="\${d%%\\?*}"
        # Si hay un mapa por carpeta, se sirve el listado de esa carpeta; si no, el listado único.
        if [ -n "\${FAKE_SPEC_FILES_MAP:-}" ] && jq -e --arg d "$d" 'has($d)' <<<"$FAKE_SPEC_FILES_MAP" >/dev/null; then jq -r --arg d "$d" ".[\\$d] | $filtro" <<<"$FAKE_SPEC_FILES_MAP"; else jq -r "$filtro" <<<"$FAKE_SPEC_FILES"; fi ;;
    */contents/*) echo "$ruta" >> "$FAKE_CONTENTS_LOG"; [ -n "\${FAKE_TASKS_FALLA:-}" ] && exit 1; printf '%s' "$FAKE_TASKS" ;;
    *) exit 1 ;;
  esac
  exit 0
fi
exit 1
`;

export const instalarGh = (dir) => { writeFileSync(path.join(dir, "gh"), GH); chmodSync(path.join(dir, "gh"), 0o755); };
