// Funciones PURAS (sin efectos al importarse) para decidir si una migración SQL es destructiva y si documenta su
// reversión. Las usan `validar-migraciones-aditivas.mjs` (migraciones destructivas) y `verificar-migraciones.mjs`
// (MSF-900: toda migración nueva debe traer «Reversión»). Ver ahí la convención y los límites del chequeo.

// MSF-688: además de DROP TABLE/COLUMN y TRUNCATE se detectan DROP SCHEMA, DROP FUNCTION y
// DELETE FROM sin WHERE (borrado masivo). Sigue sin flaguearse DROP CONSTRAINT (ver arriba).
//
// LÍMITES (a propósito, es un gate barato y no un parser de SQL). NO detecta: SQL dinámico con `execute`;
// `DROP VIEW/POLICY/INDEX/TRIGGER/ROLE/EXTENSION/OWNED`; SQL dinámico armado con `||` o con una variable
// (solo se revisa el literal pegado a `EXECUTE`/`EXECUTE (`/`EXECUTE format(`, con cualquier blanco en medio); `UPDATE` sin `WHERE`; `REVOKE`; tampoco modela `standard_conforming_strings = off` (con ese ajuste `'\\'`
// escapa la comilla en literales comunes y el tokenizador los leería mal); un `$tag$` mal cerrado se lee como texto común; los dollar-quotes anidados más allá de 100 niveles se tratan
// como código plano (sus `drop` cuentan); `$a$a$ drop table t; $a$` se marca destructivo aunque en PG es un
// string (falso positivo conservador, hay que declarar la reversión); un cuerpo `$$…$$` que
// es solo texto (no SQL) con la palabra `drop table` cuenta como destructivo (falso positivo, conservador). El camino de reversión se acepta si algún comentario tiene una
// línea que nombra la «reversión» (la palabra completa, no «reversible») y no está negada («sin reversión»,
// «no hay reversión»; el filtro es CONSERVADOR: `-- Reversión: no hay reversión automática` también se rechaza
// aunque declare un camino manual, hay que reescribirlo, p. ej. `-- Reversión: restaurar desde el backup`); un valor vacío
// o «ninguna» / «ninguno» / «n/a» / «no aplica» tras `Reversión:` tampoco vale; las 750 migraciones históricas usan formatos muy distintos («Camino de reversión»,
// «Reversión (en migración posterior)», …), por eso no se exige que la línea EMPIECE con «Reversión:».
// No se valida que haya pasos ni que sean correctos.
// Lote 104 (MSF-688): también DROP SEQUENCE/TYPE/DOMAIN/DATABASE/MATERIALIZED VIEW, `ALTER TABLE t DROP c` (sin la palabra
// COLUMN: Postgres la admite y borra la columna igual), `DELETE FROM t` con una condición tautológica (`WHERE true`, `1=1`, `(true)`, `true and true`, `x or true`, aun con
// `returning`) y el SQL dinámico escrito como literal justo después de `EXECUTE` o `EXECUTE format(`. Medido contra las
// 836 migraciones históricas: ninguna cae en estas reglas nuevas (no hay deuda que inventariar).
const DESTRUCTIVE = /\bDROP\s+(?:TABLE|COLUMN|SCHEMA|FUNCTION|SEQUENCE|TYPE|DOMAIN|DATABASE|MATERIALIZED\s+VIEW)\b|\bTRUNCATE\b/i;
const DELETE_SIN_WHERE = /\bDELETE\s+FROM\b[^;]*(?:;|$)/gi;
const ALTER_TABLE = /\bALTER\s+TABLE\b[^;]*(?:;|$)/gi;
// Tras el nombre de la tabla, una acción `DROP x` que no sea CONSTRAINT: la primera (`ALTER TABLE t DROP c`) o una
// posterior (`..., DROP c`). `ALTER COLUMN c DROP DEFAULT/NOT NULL` no coincide (el DROP no abre la acción).
const ALTER_TABLE_DROP = /^\s*ALTER\s+TABLE\s+(?:ONLY\s+)?(?:IF\s+EXISTS\s+)?(?:"[^"]*"|[^\s",]+)(?:\s*\.\s*(?:"[^"]*"|[^\s",]+))?\s*(?:\*\s*)?(.*)$/is;
const ACCION_DROP = /(?:^\s*|,\s*)DROP\s+(?!CONSTRAINT\b)/i;
// Lo que precede a un literal de SQL dinámico: `EXECUTE 'x'`, `EXECUTE E'x'`, `EXECUTE ('x')`, `EXECUTE format('x'`, `EXECUTE (format((E'x'`.
// Se evalúa sobre la cola del texto ejecutable con cada tanda de blancos colapsada a UN espacio (ver `colaCompacta`), así
// que cualquier cantidad de blancos entre `EXECUTE` y el literal no cuenta y el regex es acotado (a lo sumo 40 caracteres).
const EXECUTE_LITERAL = /\bEXECUTE (?:\( ?)*(?:format ?\( ?(?:\( ?)*)?E?$/i;
const COLA_MAXIMA = 40;
function colaCompacta(ejecutable) {
  const cola = [];
  let k = ejecutable.length - 1;
  while (k >= 0 && cola.length < COLA_MAXIMA) {
    if (/\s/.test(ejecutable[k])) {
      while (k >= 0 && /\s/.test(ejecutable[k])) k -= 1;
      cola.push(' ');
    } else { cola.push(ejecutable[k]); k -= 1; }
  }
  return cola.reverse().join('');
}

// DELETE con una condición tautológica (`WHERE true`, `not false`, igualdad de lados idénticos, `(true)`, `true and true`, `id=1 or true`, `returning *` después): borra todo
// igual que sin WHERE. Sin regex con cuantificadores anidados (tiempo lineal): se aplanan paréntesis y blancos, se corta en
// RETURNING y se parte en ramas por `or`; una rama formada solo por átomos tautológicos (ver `atomoTautologico`) unidos con `and` hace tautológica a toda la condición.
// NO detecta (límite, falsos negativos): `id is not null`, comparaciones como `1<2` o `a<=a`, `a==a`, `1=1.0`, `not not true`, `true is true`,
// funciones o subconsultas siempre verdaderas, `1=1 and id is not null` (la rama mezcla un átomo no tautológico); una condición real que borra todo igual no se puede decidir sin parser.
// Aproximación conservadora: `a and (b or true)` se aplana a las ramas `a and b` y `true` y se marca (falso positivo: declará la reversión).
const ATOMOS_TAUTOLOGICOS = new Set(['true', 'not false']);
// Átomo tautológico: `true`, `not false`, o una igualdad con ambos lados idénticos (`1=1`, `2=2`, `id=id`, `''=''`), con o sin casts `::tipo`.
// Los casts se quitan antes de comparar, así que `1::int=1::text` también se marca (conservador: en Postgres ni compila; declará la reversión).
// Se parte por `=` a mano (sin backreferences: tiempo lineal).
function atomoTautologico(atomo) {
  const a = atomo.trim().replace(/::\w+/g, '');
  if (ATOMOS_TAUTOLOGICOS.has(a)) return true;
  const lados = a.split('=');
  return lados.length === 2 && lados[0] !== '' && lados[0] === lados[1];
}
function condicionTautologica(sentencia) {
  const w = sentencia.search(/\bWHERE\b/i);
  if (w === -1) return false;
  let cond = sentencia.slice(w + 5).replace(/[()\s;]+/g, ' ').trim().toLowerCase().replaceAll(' = ', '=').replaceAll(' =', '=').replaceAll('= ', '=');
  const r = cond.search(/(?:^| )returning(?: |$)/);
  if (r !== -1) cond = cond.slice(0, r);
  return cond.split(' or ').some((rama) => rama.split(' and ').every(atomoTautologico));
}
const MARKER_LINEA = /\brevers(?:ión|ion)(?![\p{L}\d_])/iu;
const MARKER_NEGADO = /\b(?:sin|no\s+hay|ningun[oa])\s+(?:camino\s+de\s+)?revers/iu;
// `-- Reversión: ninguna` / `n/a` / `no aplica` / vacío declaran que NO hay reversión: no cuentan.
const MARKER_VACIO = /\brevers(?:ión|ion)\s*:\s*(?:ningun[oa]|none|nothing|nil|n\.?\/?a\.?|no\s+aplica|no\s+hay|nada|-+|\.+|tbd|todo)\s*\.?\s*$/iu;
// `Reversión:` sin nada más en la línea es válido solo si la línea de comentario siguiente trae contenido (los pasos).
const SOLO_MARCADOR = /\brevers(?:ión|ion)\s*:?\s*$/iu;
const limpiar = (linea) => linea.replace(/\s+/g, ' ').replace(/^\s*(?:--+|\/\*+|\*+)\s*/, '').replace(/\*\/\s*$/, '').trim();

// Tokenizador mínimo: separa el SQL ejecutable de los comentarios respetando:
//  - `--` hasta fin de línea y `/* */` ANIDADOS (Postgres los anida; el `drop` dentro de un comentario no cuenta);
//  - literales '...' (con '' como escape) y E'...' (con \' y \\ como escapes) e identificadores "...";
//  - dollar-quoting `$tag$ … $tag$`: el cuerpo se tokeniza recursivamente como SQL (un `DO $$ … drop table … $$`
//    o el cuerpo de una función SÍ ejecuta DDL), de modo que un apóstrofe o un `--` dentro de `$$…$$` no
//    esconde ni inventa comentarios del resto del archivo.
// Los literales quedan vacíos en `ejecutable`.
function esCaracterDeIdentificador(c) {
  return c !== undefined && /[A-Za-z0-9_$\u0080-\uffff]/.test(c);
}

// Tag de dollar-quote: `$$` o `$tag$` con letras Unicode (como Postgres: `$é$`), dígitos y `_` (sin dígito inicial).
const TAG_DOLLAR = /\$(?:[\p{L}_][\p{L}\p{N}_]*)?\$/uy;
const TAGS_GLOBAL = /(?=(\$(?:[\p{L}_][\p{L}\p{N}_]*)?\$))/gu;

// Posiciones de cada `$tag$` del texto COMPLETO, calculadas UNA sola vez (lineal) y compartidas por toda la
// recursión: recalcularlas por nivel era cuadrático con entrada hostil (`'$a$ $b$ '.repeat(n)`).
function indexarTags(sql) {
  const mapa = new Map();
  for (const m of sql.matchAll(TAGS_GLOBAL)) {
    const lista = mapa.get(m[1]);
    if (lista) lista.push(m.index); else mapa.set(m[1], [m.index]);
  }
  return mapa;
}

// Primera posición >= `desde` donde aparece `tag` (búsqueda binaria), o -1.
function siguienteTag(mapa, tag, desde) {
  const lista = mapa.get(tag) ?? [];
  let lo = 0;
  let hi = lista.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (lista[mid] < desde) lo = mid + 1; else hi = mid;
  }
  return lo < lista.length ? lista[lo] : -1;
}

// Profundidad máxima de dollar-quotes anidados que se analizan como SQL; más allá el interior se trata como
// código plano (conservador: sus `drop` cuentan) para no agotar la pila con entrada hostil.
const PROFUNDIDAD_MAXIMA = 100;

export function separar(sql) {
  const salida = { ejecutable: [], comentarios: [], dinamicos: [] };
  recorrer(sql, 0, sql.length, indexarTags(sql), salida, 0);
  return { ejecutable: salida.ejecutable.join(''), comentarios: salida.comentarios, dinamicos: salida.dinamicos };
}

// Tokeniza `sql[desde, hasta)`; los offsets son del texto completo, así el índice de tags se comparte.
function recorrer(sql, desde, hasta, mapa, salida, profundidad) {
  const { ejecutable, comentarios, dinamicos } = salida;
  let i = desde;
  while (i < hasta) {
    const c = sql[i];
    const dos = sql.slice(i, i + 2);
    if (dos === '--') {
      const fin = sql.indexOf('\n', i);
      const h = fin === -1 || fin > hasta ? hasta : fin;
      comentarios.push(sql.slice(i, h));
      i = h;
    } else if (dos === '/*') {
      let nivel = 1;
      let j = i + 2;
      while (j < hasta && nivel > 0) {
        if (sql.startsWith('/*', j)) { nivel += 1; j += 2; }
        else if (sql.startsWith('*/', j)) { nivel -= 1; j += 2; }
        else j += 1;
      }
      j = Math.min(j, hasta);
      for (const linea of sql.slice(i, j).split('\n')) comentarios.push(linea);
      ejecutable.push(' ');
      i = j;
    } else if (c === "'" || c === '"') {
      // Dentro de un rango (cuerpo de un dollar-quote) no se mira antes de `desde`: el texto previo es el delimitador.
      const previo = (k) => (i - k >= desde ? sql[i - k] : undefined);
      const conEscapes = c === "'" && /^[eE]$/.test(previo(1) ?? '') && !esCaracterDeIdentificador(previo(2));
      let j = i + 1;
      while (j < hasta) {
        if (conEscapes && sql[j] === '\\') { j += 2; continue; }
        if (sql[j] === c) {
          if (sql[j + 1] === c) { j += 2; continue; }
          break;
        }
        j += 1;
      }
      // Literal que sigue a `EXECUTE` / `EXECUTE format(`: SQL dinámico, se guarda para revisarlo como código.
      if (c === "'" && EXECUTE_LITERAL.test(colaCompacta(ejecutable))) dinamicos.push(sql.slice(i + 1, Math.min(j, hasta)));
      ejecutable.push(`${c}${c}`);
      i = j + 1;
    } else if (c === '$' && !esCaracterDeIdentificador(i > desde ? sql[i - 1] : undefined)) {
      TAG_DOLLAR.lastIndex = i;
      const abre = TAG_DOLLAR.exec(sql);
      const cierre = abre && i + abre[0].length <= hasta ? siguienteTag(mapa, abre[0], i + abre[0].length) : -1;
      if (abre && cierre !== -1 && cierre + abre[0].length <= hasta) {
        const ini = i + abre[0].length;
        ejecutable.push(' ');
        if (profundidad >= PROFUNDIDAD_MAXIMA) ejecutable.push(sql.slice(ini, cierre));
        else recorrer(sql, ini, cierre, mapa, salida, profundidad + 1);
        ejecutable.push(' ');
        i = cierre + abre[0].length;
      } else {
        ejecutable.push(c);
        i += 1;
      }
    } else {
      ejecutable.push(c);
      i += 1;
    }
  }
}

function textoDestructivo(texto) {
  if (DESTRUCTIVE.test(texto)) return true;
  if ((texto.match(DELETE_SIN_WHERE) ?? []).some((sentencia) => !/\bWHERE\b/i.test(sentencia) || condicionTautologica(sentencia))) return true;
  return (texto.match(ALTER_TABLE) ?? []).some((sentencia) => ACCION_DROP.test(sentencia.match(ALTER_TABLE_DROP)?.[1] ?? ''));
}

export function esDestructiva(sql) {
  const { ejecutable, dinamicos } = separar(sql);
  return textoDestructivo(ejecutable) || dinamicos.some(textoDestructivo);
}

export function tieneReversion(sql) {
  const { comentarios } = separar(sql);
  return comentarios.some((cruda, indice) => {
    // Se colapsan los espacios ANTES de las regex con `\s*` adyacentes (`\s*\.?\s*$`): con 100k espacios eran cuadráticas (ReDoS).
    const linea = cruda.replace(/\s+/g, ' ');
    if (!MARKER_LINEA.test(linea) || MARKER_NEGADO.test(linea)) return false;
    const texto = limpiar(linea);
    if (MARKER_VACIO.test(texto)) return false;
    if (SOLO_MARCADOR.test(texto)) return limpiar(comentarios[indice + 1] ?? '') !== '';
    return true;
  });
}
