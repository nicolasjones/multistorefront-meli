#!/usr/bin/env node
// MSF-924: STG tiene que ir UN PASO ADELANTE de PRD y validar el código real que se quiere promover (`dokploy`).
// Hoy STG solo se alimenta del push a `main` (que casi no recibe código de negocio), así que quedó congelada igual que PRD.
// Este script es el paso explícito «sincronizar STG con la rama a promover» y tiene dos modos:
//
//   plan    (por omisión) NO escribe: `supabase db push --dry-run` contra STG y resumen de las migraciones que se aplicarían.
//   aplicar escribe en STG: valida migraciones aditivas y aplica con `scripts/migrar-supabase-cloud.mjs --entorno staging`.
//           Exige `--confirmo STAGING` (confirmación explícita de que el destino es STG, no PRD).
//
// Variables: SUPABASE_DB_URL (secret del Environment `migraciones-cloud-staging`); STG_DB_HOST_ESPERADO (variable del mismo Environment, `host:puerto`
// de la base de STG: el script se niega a correr si la URL apunta a otro host, de modo que un secret mal cargado —p. ej. el de PRD— no se aplica
// por error); en `aplicar` también SUPERSET_ANALITICA_DB_PASSWORD.
// La contraseña de la URL no viaja en argv (PGPASSWORD), como en migrar-supabase-cloud.mjs.
import { appendFileSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { argumentValue, redactError, requireEnvironment, run, separarContrasena } from './operaciones.mjs';
import { spawnSync } from 'node:child_process';

export const MODOS = ['plan', 'aplicar'];

// Valida los argumentos y devuelve el modo. Lanza con el motivo si son inválidos.
export function validarArgumentos(args) {
  const modo = argumentValue(args, '--modo', 'plan');
  if (!MODOS.includes(modo)) throw new Error(`--modo inválido (${modo}): usá plan o aplicar.`);
  if (modo === 'aplicar' && argumentValue(args, '--confirmo', '') !== 'STAGING') {
    throw new Error('--modo aplicar exige --confirmo STAGING: escribe en la base de STG.');
  }
  return modo;
}

// Pura: la URL de la base tiene que ser EXACTAMENTE la de STG (host y puerto). Falla cerrado: sin el esperado no se corre.
export function validarDestino(dbUrl, esperado) {
  if (!esperado || !esperado.trim()) throw new Error('Falta STG_DB_HOST_ESPERADO (variable del Environment migraciones-cloud-staging, formato host:puerto): sin ella no se puede comprobar que el destino es STG.');
  let url;
  try { url = new URL(dbUrl); } catch { throw new Error('SUPABASE_DB_URL no es una URL válida.'); }
  const actual = url.port ? `${url.hostname}:${url.port}` : url.hostname;
  if (actual !== esperado.trim()) throw new Error(`SUPABASE_DB_URL apunta a ${actual} y STG es ${esperado.trim()}: no se corre contra otra base.`);
  return actual;
}

// Pura: versiones pendientes de la salida de `supabase db push --dry-run`.
// El CLI imprime «Would push these migrations:» y una línea « • 20270101000000_nombre.sql» por migración.
export function parsearPendientes(salida) {
  const versiones = [];
  for (const linea of String(salida).split('\n')) {
    const m = /^\s*[•*-]\s*(\d{14})_[^\s]+\.sql\s*$/.exec(linea);
    if (m) versiones.push(m[1]);
  }
  return versiones;
}

// Pura: resumen legible (también va al resumen del job).
export function resumenPlan({ pendientes, salida }) {
  if (pendientes.length === 0) {
    const alDia = /up to date|Remote database is up to date/i.test(salida);
    return alDia
      ? 'STG está al día con la rama que se ejecuta: no hay migraciones pendientes.'
      : 'ATENCIÓN: no se pudo interpretar la salida del dry-run (¿cambió el formato del CLI?). Revisá el log completo antes de aplicar.';
  }
  return [
    `STG aplicaría ${pendientes.length} migración(es) de esta rama.`,
    `Primera: ${pendientes[0]} · última: ${pendientes[pendientes.length - 1]}.`,
    'Esto es lo que va a validar STG antes de promover a PRD (docs/promocion-stg.md).',
  ].join('\n');
}

function escribirResumenDelJob(texto) {
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, `### Sincronizar STG\n\n${texto}\n`);
}

async function main() {
  const modo = validarArgumentos(process.argv.slice(2));
  const dbUrl = requireEnvironment('SUPABASE_DB_URL');
  validarDestino(dbUrl, process.env.STG_DB_HOST_ESPERADO);
  const { urlSinContrasena, env } = separarContrasena(dbUrl);
  if (modo === 'plan') {
    const r = spawnSync('supabase', ['db', 'push', '--dry-run', '--db-url', urlSinContrasena], { encoding: 'utf8', env: { ...process.env, ...env } });
    const salida = redactError(new Error(`${r.stdout ?? ''}\n${r.stderr ?? ''}`)).replace(/^Error: /, '');
    if (r.status !== 0) throw new Error(`supabase db push --dry-run terminó con código ${r.status}: ${salida.split('\n').slice(-5).join(' | ')}`);
    const texto = resumenPlan({ pendientes: parsearPendientes(salida), salida });
    console.log(texto);
    escribirResumenDelJob(texto);
    return;
  }
  await run('node', [path.join(import.meta.dirname, 'validar-migraciones-aditivas.mjs')]);
  await run('node', [path.join(import.meta.dirname, 'migrar-supabase-cloud.mjs'), '--entorno', 'staging']);
  const texto = 'Migraciones de esta rama aplicadas en STG. Siguiente paso: validar (docs/promocion-stg.md, «Qué se valida en STG»).';
  console.log(texto);
  escribirResumenDelJob(texto);
}

if (process.argv[1] && pathToFileURL(path.resolve(process.argv[1])).href === import.meta.url) {
  main().catch((error) => {
    console.error(redactError(error));
    process.exit(1);
  });
}
