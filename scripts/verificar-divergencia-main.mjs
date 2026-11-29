#!/usr/bin/env node
// Medición de solo lectura de la divergencia entre `main` y `dokploy` (MSF-590, gate MSF-858).
//
// NO abre ni mergea nada y NO toca `main`: usa `git rev-list` y `git merge-tree --write-tree`
// (que no modifica el árbol de trabajo ni las ramas). Sirve para decidir cuándo preparar el PR
// de integración (docs/integracion-dokploy-main.md) y para comprobar, antes de abrirlo, que lo que
// `main` tiene de más sigue siendo solo documentación y workflows.
//
// Uso: node scripts/verificar-divergencia-main.mjs [--json] [--main=origin/main] [--dokploy=origin/dokploy]
// Salida 0: `main` solo difiere en documentación/workflows (integración manejable).
// Salida 1: hay conflicto en código, o `main` tiene archivos de código que dokploy no tiene.
// Salida 2: no se pudo medir (refs inexistentes: corré `git fetch origin`).
import { spawnSync } from "node:child_process";
import { pathToFileURL } from "node:url";

/** Prefijos que se consideran documentación o CI: conflictos ahí se resuelven archivo por archivo (ver la guía). */
export const PREFIJOS_NO_CODIGO = ["docs/", ".github/workflows/", "mkdocs.yml", "mkdocs-api-publica.yml", "requirements-docs.txt", "overrides/"];
export const esNoCodigo = (archivo) => PREFIJOS_NO_CODIGO.some((p) => (p.endsWith("/") ? archivo.startsWith(p) : archivo === p));

/**
 * Archivos en conflicto según `git merge-tree --write-tree --name-only -z`: el OID del árbol, un NUL y los
 * archivos separados por NUL (sin comillas aunque tengan caracteres no ASCII); después de un doble NUL vienen
 * los mensajes informativos. También acepta la salida sin `-z` (separada por saltos de línea, sin comillas).
 * @param {string} salida
 * @returns {string[]}
 */
export function conflictosDeMergeTree(salida) {
  const texto = String(salida ?? "");
  const separador = texto.includes("\0") ? "\0" : "\n";
  const partes = texto.split(separador);
  const archivos = [];
  for (let i = 1; i < partes.length; i++) {
    if (partes[i] === "") break;
    archivos.push(partes[i]);
  }
  return [...new Set(archivos)].sort();
}

/** @param {string} salida `git rev-list --left-right --count A...B` → { main, dokploy } */
export function contarDivergencia(salida) {
  const [a, b] = String(salida ?? "").trim().split(/\s+/).map(Number);
  if (!Number.isInteger(a) || !Number.isInteger(b)) return null;
  return { soloMain: a, soloDokploy: b };
}

/**
 * Resumen y veredicto.
 * @param {{ soloMain: number, soloDokploy: number }} cuenta
 * @param {string[]} conflictos
 * @param {string[]} cambiadosEnMain archivos que `main` cambió desde el ancestro común
 */
export function evaluar(cuenta, conflictos, cambiadosEnMain) {
  const conflictosCodigo = conflictos.filter((f) => !esNoCodigo(f));
  const codigoEnMain = cambiadosEnMain.filter((f) => !esNoCodigo(f));
  const problemas = [];
  if (conflictosCodigo.length) problemas.push(`${conflictosCodigo.length} conflicto(s) en archivos de código: ${conflictosCodigo.join(", ")}`);
  if (codigoEnMain.length) problemas.push(`main cambió ${codigoEnMain.length} archivo(s) de código que hay que revisar a mano: ${codigoEnMain.slice(0, 10).join(", ")}${codigoEnMain.length > 10 ? ", ..." : ""}`);
  return {
    soloMain: cuenta.soloMain,
    soloDokploy: cuenta.soloDokploy,
    conflictos,
    conflictosCodigo,
    codigoEnMain,
    manejable: problemas.length === 0,
    problemas,
  };
}

/** Una referencia no puede empezar con `-` (se leería como opción de git). */
export const refValida = (ref) => typeof ref === "string" && ref.length > 0 && !ref.startsWith("-") && !/[\0\n\r]/.test(ref);

function git(args) {
  return spawnSync("git", args, { encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
}

function medir(refMain, refDokploy) {
  for (const ref of [refMain, refDokploy]) if (!refValida(ref)) return { error: `referencia inválida «${ref}» (no puede empezar con «-»)` };
  for (const ref of [refMain, refDokploy]) {
    if (git(["rev-parse", "--verify", "--quiet", "--end-of-options", `${ref}^{commit}`]).status !== 0) return { error: `no existe la referencia ${ref} (git fetch origin)` };
  }
  const cuenta = contarDivergencia(git(["rev-list", "--left-right", "--count", "--end-of-options", `${refMain}...${refDokploy}`]).stdout);
  if (!cuenta) return { error: "no se pudo contar la divergencia" };
  // merge-tree sale 1 cuando hay conflictos: es el caso normal, no un error.
  const mt = git(["merge-tree", "--write-tree", "--name-only", "-z", refDokploy, refMain]);
  if (mt.status !== 0 && mt.status !== 1) return { error: `git merge-tree falló (${mt.status}): ${(mt.stderr || "").trim()}` };
  const base = git(["merge-base", "--end-of-options", refMain, refDokploy]).stdout.trim();
  const cambiados = base ? git(["diff", "--name-only", "-z", base, refMain]).stdout.split("\0").filter(Boolean) : [];
  return { base, resultado: evaluar(cuenta, conflictosDeMergeTree(mt.stdout), cambiados) };
}

function main() {
  const arg = (n, def) => process.argv.find((a) => a.startsWith(`--${n}=`))?.slice(n.length + 3) ?? def;
  const m = medir(arg("main", "origin/main"), arg("dokploy", "origin/dokploy"));
  if (m.error) {
    console.error(`Divergencia: ${m.error}`);
    process.exit(2);
  }
  const r = m.resultado;
  if (process.argv.includes("--json")) console.log(JSON.stringify({ base: m.base, ...r }, null, 2));
  else {
    console.log(`main tiene ${r.soloMain} commit(s) que dokploy no tiene; dokploy tiene ${r.soloDokploy} que main no tiene (ancestro ${m.base.slice(0, 9)}).`);
    console.log(`Conflictos al integrar main en dokploy: ${r.conflictos.length} (${r.conflictosCodigo.length} en código).`);
    for (const f of r.conflictos) console.log(`  - ${f}${esNoCodigo(f) ? "" : "  <-- CÓDIGO"}`);
    if (r.manejable) console.log("Veredicto: solo documentación y workflows; integración manejable con docs/integracion-dokploy-main.md.");
    else for (const p of r.problemas) console.error(`PROBLEMA: ${p}`);
  }
  process.exit(r.manejable ? 0 : 1);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main();
