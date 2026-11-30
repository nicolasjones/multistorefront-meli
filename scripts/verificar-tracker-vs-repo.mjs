// Verificador «el tracker refleja el repo» (MSF-662, MSF-912).
//
// Lista las historias y épicas del tablero de ItsAPlan que están en `Review In DEV` o `Finalizada`
// (o sea, «entregadas») y no tienen NINGUNA referencia `MSF-NNN` en el historial de `origin/dokploy`
// (asunto o cuerpo de un commit), salvo que estén marcadas `cierre-administrativo`.
// Una épica o una historia con hijos cuenta como referenciada si algún descendiente lo está: el
// trabajo se mergea con el número de la historia, no con el de la épica.
//
// Solo lectura: no escribe en el tracker ni en git. Usa `git log origin/dokploy` (hacé `git fetch`
// antes) y la API del tracker con `ITSAPLAN_API_URL` / `ITSAPLAN_API_KEY` del entorno (nunca se
// imprimen). Las inconsistencias ya auditadas y aceptadas se listan en
// docs/auditoria-tracker-vs-repo-2026-11.md, entre las marcas `excepciones:inicio` y `excepciones:fin`:
// solo las inconsistencias NUEVAS (fuera de esa lista) hacen fallar el comando.
//
// Uso: node scripts/verificar-tracker-vs-repo.mjs [--proyecto MSF] [--base origin/dokploy]
//        [--excepciones docs/auditoria-tracker-vs-repo-2026-11.md] [--todas] [--permitir-otra-api [--permitir-http-local]]
// Salida: 0 sin inconsistencias nuevas, 1 con inconsistencias nuevas, 2 error de lectura.
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

export const COLUMNAS_ENTREGADAS = ['Review In DEV', 'Finalizada'];
export const ETIQUETA_CIERRE = 'cierre-administrativo';
export const DOC_EXCEPCIONES = 'docs/auditoria-tracker-vs-repo-2026-11.md';
const API_POR_DEFECTO = 'https://api.plan.agenmatica.com';

const PROYECTO_VALIDO = /^[A-Za-z][A-Za-z0-9]*$/;
const REF_SEGURA = /^[A-Za-z0-9][A-Za-z0-9._/@-]*$/;
const TIMEOUT_MS = 15000;

/** Proyecto: solo letras y dígitos (se interpola en un RegExp y en la ruta de la API). */
export function validarProyecto(valor) {
  if (!PROYECTO_VALIDO.test(String(valor))) throw new Error(`--proyecto inválido: ${JSON.stringify(valor)} (solo letras y dígitos, empieza con letra).`);
  return String(valor);
}

/** Rev de git: sin guion inicial (sería una opción de git log, p. ej. --output=<ruta>) y con caracteres de ref. */
export function validarBase(valor) {
  const v = String(valor);
  if (v.startsWith('-') || v.includes('..') || !REF_SEGURA.test(v)) throw new Error(`--base inválido: ${JSON.stringify(v)} (se espera un nombre de rama o ref sin guion inicial).`);
  return v;
}

/**
 * URL del tracker: https por defecto; otro host solo con --permitir-otra-api y https. `http` se acepta
 * únicamente hacia localhost/127.0.0.1 y con --permitir-http-local (pruebas).
 */
export function resolverApi({ valor, args = [] }) {
  const api = String(valor || API_POR_DEFECTO).replace(/\/+$/, '');
  if (api === API_POR_DEFECTO) return api;
  if (!args.includes('--permitir-otra-api')) throw new Error(`ITSAPLAN_API_URL apunta a otro host (${api}): la clave se enviaría ahí. Pasá --permitir-otra-api para aceptarlo.`);
  let u;
  try { u = new URL(api); } catch { throw new Error('ITSAPLAN_API_URL no es una URL válida.'); }
  const local = ['localhost', '127.0.0.1'].includes(u.hostname);
  if (u.protocol === 'https:') return api;
  if (u.protocol === 'http:' && local && args.includes('--permitir-http-local')) return api;
  throw new Error(`ITSAPLAN_API_URL debe ser https (la clave viajaría en claro): ${api}.`);
}

/** Tope de un rango «MSF-N a M» que se expande solo: uno más ancho (p. ej. un lote entero) tapa ítems no entregados. */
export const MAX_RANGO = 50;

/**
 * Números `MSF-NNN` citados en un texto (asuntos y cuerpos de commit), con sus rangos cortos:
 * «MSF-932 a MSF-938», «MSF-940 a 944», «MSF-552-560» (N < M, hasta `maxRango` números; `maxRango`
 * = Infinity para los rangos declarados a mano en la doc). Los más anchos se ignoran: se auditan ítem por ítem.
 */
export function referenciasEnTexto(texto, proyecto = 'MSF', maxRango = MAX_RANGO) {
  const refs = new Set();
  const t = String(texto ?? '');
  const re = new RegExp(`\\b${proyecto}-(\\d+)\\b`, 'gi');
  for (const m of t.matchAll(re)) refs.add(Number(m[1]));
  const rango = new RegExp(`\\b${proyecto}-(\\d+)\\s*(?:a|al|hasta|–|—|-)\\s*(?:${proyecto}-)?(\\d+)\\b`, 'gi');
  for (const m of t.matchAll(rango)) {
    const a = Number(m[1]);
    const b = Number(m[2]);
    refs.add(b);
    if (b > a && b - a < maxRango) for (let n = a; n <= b; n++) refs.add(n);
  }
  return refs;
}

/** Identificadores `MSF-NNN` listados entre las marcas `<nombre>:inicio` y `<nombre>:fin` del documento. */
export function leerBloque(markdown, nombre, proyecto = 'MSF') {
  const re = new RegExp(`<!--\\s*${nombre}:inicio\\s*-->([\\s\\S]*?)<!--\\s*${nombre}:fin\\s*-->`);
  const m = re.exec(String(markdown ?? ''));
  return m ? referenciasEnTexto(m[1], proyecto, 0) : new Set();
}

/** Rangos anchos que la auditoría confirmó ítem por ítem (bloque `rangos-de-lote`): se expanden sin tope. */
export function leerRangosDeLote(markdown, proyecto = 'MSF') {
  const re = /<!--\s*rangos-de-lote:inicio\s*-->([\s\S]*?)<!--\s*rangos-de-lote:fin\s*-->/;
  const m = re.exec(String(markdown ?? ''));
  return m ? referenciasEnTexto(m[1], proyecto, Infinity) : new Set();
}

/** Excepciones aceptadas (bloque `excepciones`). */
export function leerExcepciones(markdown, proyecto = 'MSF') {
  return leerBloque(markdown, 'excepciones', proyecto);
}

/** Ítems que la auditoría declara NO entregados (bloque `noentregados`): `cierre-administrativo` no los exime. */
export function leerNoEntregados(markdown, proyecto = 'MSF') {
  return leerBloque(markdown, 'noentregados', proyecto);
}

/**
 * Evalúa el tablero. `issues`: `{sequenceNumber, identifier, columnId, labelIds, parentId, id, title}`;
 * `columns`: `{id, name}`; `labels`: `{id, name}`; `referencias`: Set de números; `excepciones`: Set; `noEntregados`: Set (la etiqueta `cierre-administrativo` no los exime).
 * Devuelve `{ sinReferencia, nuevas, aceptadas, revisados }`.
 */
export function evaluar({ issues, columns, labels, referencias, excepciones = new Set(), noEntregados = new Set() }) {
  const columna = new Map(columns.map((c) => [c.id, c.name]));
  const etiqueta = new Map(labels.map((l) => [l.id, l.name]));
  const hijos = new Map();
  for (const i of issues) {
    if (i.parentId != null) hijos.set(i.parentId, [...(hijos.get(i.parentId) ?? []), i]);
  }
  const memo = new Map();
  const referenciado = (i, visitados = new Set()) => {
    if (memo.has(i.id)) return memo.get(i.id);
    if (visitados.has(i.id)) return false;
    visitados.add(i.id);
    const si = referencias.has(i.sequenceNumber) || (hijos.get(i.id) ?? []).some((h) => referenciado(h, visitados));
    memo.set(i.id, si);
    return si;
  };
  const entregados = issues.filter((i) => COLUMNAS_ENTREGADAS.includes(columna.get(i.columnId)));
  const sinReferencia = entregados
    .filter((i) => noEntregados.has(i.sequenceNumber) || !(i.labelIds ?? []).some((id) => etiqueta.get(id) === ETIQUETA_CIERRE))
    .filter((i) => !referenciado(i))
    .map((i) => ({ identifier: i.identifier, n: i.sequenceNumber, columna: columna.get(i.columnId), title: i.title }))
    .sort((a, b) => a.n - b.n);
  return {
    revisados: entregados.length,
    sinReferencia,
    nuevas: sinReferencia.filter((i) => !excepciones.has(i.n)),
    aceptadas: sinReferencia.filter((i) => excepciones.has(i.n)),
  };
}

/** Texto legible del resultado. */
export function formatear(res, { todas = false } = {}) {
  const l = [`Ítems en ${COLUMNAS_ENTREGADAS.join(' / ')} revisados: ${res.revisados}`];
  l.push(`Sin referencia en origin/dokploy ni cierre-administrativo: ${res.sinReferencia.length} (${res.aceptadas.length} aceptadas en ${DOC_EXCEPCIONES}, ${res.nuevas.length} nuevas)`);
  const linea = (i) => `  - ${i.identifier} [${i.columna}] ${i.title.slice(0, 90)}`;
  if (res.nuevas.length) l.push('', 'INCONSISTENCIAS NUEVAS:', ...res.nuevas.map(linea));
  if (todas && res.aceptadas.length) l.push('', 'Aceptadas (excepciones documentadas):', ...res.aceptadas.map(linea));
  l.push('', res.nuevas.length ? 'Resultado: FALLA (hay inconsistencias nuevas).' : 'Resultado: OK (sin inconsistencias nuevas).');
  return l.join('\n');
}

function argumento(args, nombre, defecto) {
  const i = args.indexOf(nombre);
  return i >= 0 && args[i + 1] ? args[i + 1] : defecto;
}

export async function pedir(api, ruta, clave, timeoutMs = TIMEOUT_MS) {
  const r = await fetch(`${api}${ruta}`, { headers: { 'x-api-key': clave }, redirect: 'error', signal: AbortSignal.timeout(timeoutMs) });
  if (!r.ok) throw new Error(`El tracker respondió ${r.status} en ${ruta}`);
  return r.json();
}

async function principal(args) {
  const clave = process.env.ITSAPLAN_API_KEY;
  if (!clave) {
    console.error('Falta ITSAPLAN_API_KEY en el entorno: el verificador es un comando manual (el CI no tiene la clave).');
    return 2;
  }
  const api = resolverApi({ valor: process.env.ITSAPLAN_API_URL, args });
  const proyecto = validarProyecto(argumento(args, '--proyecto', 'MSF'));
  const base = validarBase(argumento(args, '--base', 'origin/dokploy'));
  const docExc = argumento(args, '--excepciones', DOC_EXCEPCIONES);
  let log;
  try {
    log = execFileSync('git', ['log', '--format=%s%n%b', '--end-of-options', base], { encoding: 'utf8', maxBuffer: 256 * 1024 * 1024 });
  } catch {
    console.error(`No se pudo leer git log ${base}: hacé git fetch origin primero.`);
    return 2;
  }
  let excepciones = new Set();
  let noEntregados = new Set();
  let rangosDeLote = new Set();
  try {
    const md = readFileSync(docExc, 'utf8');
    excepciones = leerExcepciones(md, proyecto);
    noEntregados = leerNoEntregados(md, proyecto);
    rangosDeLote = leerRangosDeLote(md, proyecto);
  } catch {
    console.error(`Aviso: no se pudo leer ${docExc}; se toma una lista de excepciones vacía.`);
  }
  const [board, meta] = await Promise.all([pedir(api, `/projects/${encodeURIComponent(proyecto)}/issues/board`, clave), pedir(api, `/projects/${encodeURIComponent(proyecto)}`, clave)]);
  const issues = board.issues ?? board;
  if (!Array.isArray(issues) || issues.length === 0 || !Array.isArray(meta.columns) || !Array.isArray(meta.labels)) {
    console.error('Lectura del tracker vacía o con forma inesperada: no es un tablero limpio, es una lectura rota.');
    return 2;
  }
  const res = evaluar({ issues, columns: meta.columns, labels: meta.labels, referencias: new Set([...referenciasEnTexto(log, proyecto), ...rangosDeLote]), excepciones, noEntregados });
  console.log(formatear(res, { todas: args.includes('--todas') }));
  return res.nuevas.length ? 1 : 0;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  principal(process.argv.slice(2)).then((c) => process.exit(c), (e) => { console.error(`Error: ${e.message}`); process.exit(2); });
}
