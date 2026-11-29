#!/usr/bin/env node
// MSF-898 / MSF-902: guard contra PR abandonados o en conflicto. En noviembre había 49 PR abiertos, 37 en `DIRTY`, y cinco contra
// `main` que nadie cerró: ruido en el tablero y la banda de release del gateway saturada. Este script LISTA (no cierra nada:
// cerrar un PR es una decisión de una persona) los PR abiertos que cumplen alguna de estas condiciones:
//   - en conflicto (`mergeStateStatus = DIRTY`);
//   - sin commits hace más de `--dias` días (por omisión 7; cuenta el último commit, no los comentarios);
//   - contra `main` sin ser la promoción `dokploy` → `main` de este repositorio (los PR de trabajo van contra `dokploy`).
// Sale 0 aunque haya hallazgos (son avisos, `::warning::` en Actions); con `--estricto` sale 1. Solo lectura: usa `gh pr list`.
//
//   node scripts/auditar-prs-abiertos.mjs [--dias 7] [--estricto] [--json archivo.json]   (--json: lee la lista de un archivo en vez de `gh`)
import { spawnSync } from 'node:child_process';
import { appendFileSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

export const RAMA_INTEGRACION = 'dokploy';
export const DIAS_INACTIVO_POR_OMISION = 7;
const MS_DIA = 86_400_000;

// Pura: `prs` es la salida de `gh pr list --json number,title,baseRefName,headRefName,mergeStateStatus,updatedAt,isDraft`.
export function clasificarPrs(prs, { ahora = Date.now(), diasInactivo = DIAS_INACTIVO_POR_OMISION } = {}) {
  const hallazgos = [];
  for (const pr of prs) {
    const motivos = [];
    if (pr.mergeStateStatus === 'DIRTY') motivos.push('en conflicto con su base (rehacerlo sobre dokploy o cerrarlo como reemplazado)');
    // Inactividad por la fecha del ÚLTIMO COMMIT: `updatedAt` lo renueva cualquier comentario (de bots incluidos) y esconde PR abandonados.
    const ultimoCommit = pr.ultimoCommit ?? pr.commits?.at?.(-1)?.committedDate ?? pr.updatedAt;
    const dias = Math.floor((ahora - Date.parse(ultimoCommit)) / MS_DIA);
    if (Number.isFinite(dias) && dias >= diasInactivo) motivos.push(`sin commits hace ${dias} días`);
    // La promoción legítima es la rama `dokploy` DE ESTE repositorio: una rama homónima de un fork no lo es.
    const promocion = pr.baseRefName === 'main' && pr.headRefName === RAMA_INTEGRACION && !pr.isCrossRepository;
    if (pr.baseRefName === 'main' && !promocion) motivos.push('apunta a main sin ser la promoción dokploy → main (de este repositorio)');
    if (motivos.length > 0) hallazgos.push({ numero: pr.number, titulo: pr.title, base: pr.baseRefName, borrador: Boolean(pr.isDraft), motivos });
  }
  return hallazgos;
}

// Los títulos son texto libre: se neutralizan las comillas invertidas (rompen el bloque del resumen) y los saltos de línea.
const limpio = (texto) => String(texto ?? '').replace(/`/g, "'").replace(/[\r\n]+/g, ' ');

export function informe(hallazgos, total) {
  if (hallazgos.length === 0) return `PR abiertos: ${total}; ninguno en conflicto, abandonado ni contra main.`;
  const lineas = [`PR abiertos: ${total}; a revisar: ${hallazgos.length}.`];
  for (const h of hallazgos) lineas.push(`#${h.numero} (${h.base}${h.borrador ? ', borrador' : ''}) ${limpio(h.titulo)}: ${h.motivos.join('; ')}.`);
  return lineas.join('\n');
}

// En Actions no hay `gh` en los runners: se usa GraphQL con el token del job (`mergeStateStatus` solo existe ahí).
export async function leerPrsGraphql({ token, repositorio, fetchFn = fetch }) {
  const [owner, nombre] = String(repositorio).split('/');
  if (!owner || !nombre) throw new Error('GITHUB_REPOSITORY debe tener la forma dueño/repo.');
  const consulta = 'query($o:String!,$n:String!,$c:String){repository(owner:$o,name:$n){pullRequests(states:OPEN,first:100,after:$c){pageInfo{hasNextPage endCursor} nodes{number title baseRefName headRefName mergeStateStatus updatedAt isDraft isCrossRepository commits(last:1){nodes{commit{committedDate}}}}}}}';
  const prs = [];
  let cursor = null;
  for (let pagina = 0; pagina < 50; pagina += 1) {
    const r = await fetchFn('https://api.github.com/graphql', {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ query: consulta, variables: { o: owner, n: nombre, c: cursor } }),
    });
    if (!r.ok) throw new Error(`La API de GitHub respondió ${r.status} al listar los PR.`);
    const cuerpo = await r.json();
    if (cuerpo.errors?.length) throw new Error(`GraphQL: ${cuerpo.errors[0].message}`);
    const { nodes, pageInfo } = cuerpo.data.repository.pullRequests;
    for (const n of nodes) prs.push({ ...n, ultimoCommit: n.commits?.nodes?.[0]?.commit?.committedDate });
    if (!pageInfo?.hasNextPage) return prs;
    cursor = pageInfo.endCursor;
  }
  throw new Error('Más de 5000 PR abiertos: la paginación se cortó.');
}

async function leerPrs(argv) {
  const i = argv.indexOf('--json');
  if (i >= 0) {
    if (!argv[i + 1]) throw new Error('--json necesita la ruta del archivo.');
    return JSON.parse(readFileSync(argv[i + 1], 'utf8'));
  }
  if (process.env.GITHUB_TOKEN && process.env.GITHUB_REPOSITORY) return leerPrsGraphql({ token: process.env.GITHUB_TOKEN, repositorio: process.env.GITHUB_REPOSITORY });
  const r = spawnSync('gh', ['pr', 'list', '--state', 'open', '--limit', '1000', '--json', 'number,title,baseRefName,headRefName,mergeStateStatus,updatedAt,isDraft,isCrossRepository,commits'], { encoding: 'utf8' });
  if (r.status !== 0) throw new Error(`gh pr list falló: ${(r.stderr || '').split('\n')[0]}`);
  return JSON.parse(r.stdout);
}

async function main(argv) {
  const iDias = argv.indexOf('--dias');
  const dias = iDias >= 0 ? Number(argv[iDias + 1]) : DIAS_INACTIVO_POR_OMISION;
  if (!Number.isInteger(dias) || dias < 1) throw new Error('--dias debe ser un entero positivo.');
  let prs = await leerPrs(argv);
  // GitHub calcula `mergeStateStatus` bajo demanda: la primera consulta de un PR tranquilo devuelve UNKNOWN. Se reintenta unas veces.
  for (let intento = 0; intento < 3 && !argv.includes('--json') && prs.some((p) => p.mergeStateStatus === 'UNKNOWN'); intento += 1) {
    await new Promise((resolver) => setTimeout(resolver, 5000));
    prs = await leerPrs(argv);
  }
  const hallazgos = clasificarPrs(prs, { diasInactivo: dias });
  const texto = informe(hallazgos, prs.length);
  console.log(texto);
  for (const h of hallazgos) console.log(`::warning title=PR a revisar #${h.numero}::${h.motivos.join('; ')}`);
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, `### PR abiertos\n\n\`\`\`\n${texto}\n\`\`\`\n`);
  return argv.includes('--estricto') && hallazgos.length > 0 ? 1 : 0;
}

if (process.argv[1] && pathToFileURL(path.resolve(process.argv[1])).href === import.meta.url) {
  main(process.argv.slice(2)).then(
    (codigo) => process.exit(codigo),
    (error) => {
      console.error(error instanceof Error ? error.message : 'Falló la auditoría de PR.');
      process.exit(2);
    },
  );
}
