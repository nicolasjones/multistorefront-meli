// Prueba de la guarda de supabase/verificacion/verificar_candado_caja.sh (hallazgo bajo de #1267): sin CONFIRMO_BASE_DESCARTABLE=1 el script
// se niega (exit 2) ANTES de tocar la base. Un `psql` falso registra cada invocación: si la guarda fallara, quedaría rastro.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { chmodSync, mkdtempSync, readFileSync, existsSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const SCRIPT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../supabase/verificacion/verificar_candado_caja.sh');

function correr(env) {
  const dir = mkdtempSync(path.join(tmpdir(), 'candado-caja-'));
  const registro = path.join(dir, 'llamadas.log');
  const falso = path.join(dir, 'psql-falso.sh');
  writeFileSync(falso, `#!/usr/bin/env bash\necho "$@" >> "${registro}"\necho socket\n`);
  chmodSync(falso, 0o755);
  const r = spawnSync('bash', [SCRIPT], { env: { PATH: process.env.PATH, PSQL: falso, ...env }, encoding: 'utf8' });
  const llamadas = existsSync(registro) ? readFileSync(registro, 'utf8') : '';
  rmSync(dir, { recursive: true, force: true });
  return { r, llamadas };
}

test('sin CONFIRMO_BASE_DESCARTABLE sale con error 2 y no toca la base', () => {
  const { r, llamadas } = correr({});
  assert.equal(r.status, 2);
  assert.match(r.stderr, /RECHAZADO: falta CONFIRMO_BASE_DESCARTABLE=1/);
  assert.equal(llamadas, '', 'no debe invocar psql');
});

test('con un valor distinto de 1 tambien se niega y no toca la base', () => {
  for (const valor of ['0', 'si', '']) {
    const { r, llamadas } = correr({ CONFIRMO_BASE_DESCARTABLE: valor });
    assert.equal(r.status, 2, `valor "${valor}"`);
    assert.equal(llamadas, '');
  }
});

test('con la variable pero un servidor no local, se niega tras consultar solo la direccion', () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'candado-caja-'));
  const registro = path.join(dir, 'llamadas.log');
  const falso = path.join(dir, 'psql-falso.sh');
  writeFileSync(falso, `#!/usr/bin/env bash\necho "$@" >> "${registro}"\necho 172.20.0.5\n`);
  chmodSync(falso, 0o755);
  const r = spawnSync('bash', [SCRIPT], { env: { PATH: process.env.PATH, PSQL: falso, CONFIRMO_BASE_DESCARTABLE: '1' }, encoding: 'utf8' });
  const llamadas = readFileSync(registro, 'utf8').trim().split('\n');
  rmSync(dir, { recursive: true, force: true });
  assert.equal(r.status, 2);
  assert.match(r.stderr, /no es local/);
  assert.equal(llamadas.length, 1, 'una sola consulta (la de la direccion), sin sembrar ni borrar');
  assert.match(llamadas[0], /inet_server_addr/);
});
