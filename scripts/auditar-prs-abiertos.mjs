#!/usr/bin/env node
// MSF-898 / MSF-902: guard contra PR abandonados o en conflicto. En noviembre había 49 PR abiertos, 37 en `DIRTY`, y cinco contra
// `main` que nadie cerró: ruido en el tablero y la banda de release del gateway saturada. Este script LISTA (no cierra nada:
// cerrar un PR es una decisión de una persona) los PR abiertos que cumplen alguna de estas condiciones:
//   - en conflicto (`mergeStateStatus = DIRTY`);
//   - sin movimiento hace más de `--dias` días (por omisión 7);
//   - contra `main` sin ser la promoción `dokploy` → `main` (los PR de trabajo van contra `dokploy`).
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
    const dias = Math.floor((ahora - Date.parse(pr.updatedAt)) / MS_DIA);
    if (Number.isFinite(dias) && dias >= diasInactivo) motivos.push(`sin movimiento hace ${dias} días`);
    const promocion = pr.baseRefName === 'main' && pr.headRefName === RAMA_INTEGRACION;
    if (pr.baseRefName === 'main' && !promocion) motivos.push('apunta a main sin ser la promoción dokploy → main');
    if (motivos.length > 0) hallazgos.push({ numero: pr.number, titulo: pr.title, base: pr.baseRefName, borrador: Boolean(pr.isDraft), motivos });
  }
  return hallazgos;
}

export function informe(hallazgos, total) {
  if (hallazgos.length === 0) return `PR abiertos: ${total}; ninguno en conflicto, abandonado ni contra main.`;
  const lineas = [`PR abiertos: ${total}; a revisar: ${hallazgos.length}.`];
  for (const h of hallazgos) lineas.push(`#${h.numero} (${h.base}${h.borrador ? ', borrador' : ''}) ${h.titulo}: ${h.motivos.join('; ')}.`);
  return lineas.join('\n');
}

// En Actions no hay `gh` en los runners: se usa GraphQL con el token del job (`mergeStateStatus` solo existe ahí).
export async function leerPrsGraphql({ token, repositorio, fetchFn = fetch }) {
  const [owner, nombre] = String(repositorio).split('/');
  if (!owner || !nombre) throw new Error('GITHUB_REPOSITORY debe tener la forma dueño/repo.');
  const consulta = 'query($o:String!,$n:String!){repository(owner:$o,name:$n){pullRequests(states:OPEN,first:100){nodes{number title baseRefName headRefName mergeStateStatus updatedAt isDraft}}}}';
  const r = await fetchFn('https://api.github.com/graphql', {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ query: consulta, variables: { o: owner, n: nombre } }),
  });
  if (!r.ok) throw new Error(`La API de GitHub respondió ${r.status} al listar los PR.`);
  const cuerpo = await r.json();
  if (cuerpo.errors?.length) throw new Error(`GraphQL: ${cuerpo.errors[0].message}`);
  return cuerpo.data.repository.pullRequests.nodes;
}

async function leerPrs(argv) {
  const i = argv.indexOf('--json');
  if (i >= 0) {
    if (!argv[i + 1]) throw new Error('--json necesita la ruta del archivo.');
    return JSON.parse(readFileSync(argv[i + 1], 'utf8'));
  }
  if (process.env.GITHUB_TOKEN && process.env.GITHUB_REPOSITORY) return leerPrsGraphql({ token: process.env.GITHUB_TOKEN, repositorio: process.env.GITHUB_REPOSITORY });
  const r = spawnSync('gh', ['pr', 'list', '--state', 'open', '--limit', '200', '--json', 'number,title,baseRefName,headRefName,mergeStateStatus,updatedAt,isDraft'], { encoding: 'utf8' });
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
