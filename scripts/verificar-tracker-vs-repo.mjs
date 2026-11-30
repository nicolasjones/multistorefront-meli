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
//        [--excepciones docs/auditoria-tracker-vs-repo-2026-11.md] [--todas]
// Salida: 0 sin inconsistencias nuevas, 1 con inconsistencias nuevas, 2 error de lectura.
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

export const COLUMNAS_ENTREGADAS = ['Review In DEV', 'Finalizada'];
export const ETIQUETA_CIERRE = 'cierre-administrativo';
export const DOC_EXCEPCIONES = 'docs/auditoria-tracker-vs-repo-2026-11.md';
const API_POR_DEFECTO = 'https://api.plan.agenmatica.com';

/** Números `MSF-NNN` citados en un texto (asuntos y cuerpos de commit). */
export function referenciasEnTexto(texto, proyecto = 'MSF') {
  const refs = new Set();
  const re = new RegExp(`\\b${proyecto}-(\\d+)\\b`, "gi");
  for (const m of String(texto ?? '').matchAll(re)) refs.add(Number(m[1]));
  return refs;
}

/** Identificadores `MSF-NNN` listados entre las marcas de excepciones del documento. */
export function leerExcepciones(markdown, proyecto = 'MSF') {
  const m = /<!--\s*excepciones:inicio\s*-->([\s\S]*?)<!--\s*excepciones:fin\s*-->/.exec(String(markdown ?? ''));
  return m ? referenciasEnTexto(m[1], proyecto) : new Set();
}

/**
 * Evalúa el tablero. `issues`: `{sequenceNumber, identifier, columnId, labelIds, parentId, id, title}`;
 * `columns`: `{id, name}`; `labels`: `{id, name}`; `referencias`: Set de números; `excepciones`: Set.
 * Devuelve `{ sinReferencia, nuevas, aceptadas, revisados }`.
 */
export function evaluar({ issues, columns, labels, referencias, excepciones = new Set() }) {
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
    .filter((i) => !(i.labelIds ?? []).some((id) => etiqueta.get(id) === ETIQUETA_CIERRE))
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

async function pedir(api, ruta, clave) {
  const r = await fetch(`${api}${ruta}`, { headers: { 'x-api-key': clave } });
  if (!r.ok) throw new Error(`El tracker respondió ${r.status} en ${ruta}`);
  return r.json();
}

async function principal(args) {
  const clave = process.env.ITSAPLAN_API_KEY;
  if (!clave) {
    console.error('Falta ITSAPLAN_API_KEY en el entorno: el verificador es un comando manual (el CI no tiene la clave).');
    return 2;
  }
  const api = String(process.env.ITSAPLAN_API_URL || API_POR_DEFECTO).replace(/\/+$/, '');
  if (api !== API_POR_DEFECTO && !args.includes('--permitir-otra-api')) {
    console.error(`ITSAPLAN_API_URL apunta a otro host (${api}): la clave se enviaría ahí. Pasá --permitir-otra-api para aceptarlo.`);
    return 2;
  }
  const proyecto = argumento(args, '--proyecto', 'MSF');
  const base = argumento(args, '--base', 'origin/dokploy');
  const docExc = argumento(args, '--excepciones', DOC_EXCEPCIONES);
  let log;
  try {
    log = execFileSync('git', ['log', base, '--format=%s%n%b'], { encoding: 'utf8', maxBuffer: 256 * 1024 * 1024 });
  } catch {
    console.error(`No se pudo leer git log ${base}: hacé git fetch origin primero.`);
    return 2;
  }
  let excepciones = new Set();
  try {
    excepciones = leerExcepciones(readFileSync(docExc, 'utf8'), proyecto);
  } catch {
    console.error(`Aviso: no se pudo leer ${docExc}; se toma una lista de excepciones vacía.`);
  }
  const [board, meta] = await Promise.all([pedir(api, `/projects/${proyecto}/issues/board`, clave), pedir(api, `/projects/${proyecto}`, clave)]);
  const issues = board.issues ?? board;
  if (!Array.isArray(issues) || issues.length === 0 || !Array.isArray(meta.columns) || !Array.isArray(meta.labels)) {
    console.error('Lectura del tracker vacía o con forma inesperada: no es un tablero limpio, es una lectura rota.');
    return 2;
  }
  const res = evaluar({ issues, columns: meta.columns, labels: meta.labels, referencias: referenciasEnTexto(log, proyecto), excepciones });
  console.log(formatear(res, { todas: args.includes('--todas') }));
  return res.nuevas.length ? 1 : 0;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  principal(process.argv.slice(2)).then((c) => process.exit(c), (e) => { console.error(`Error: ${e.message}`); process.exit(2); });
}
