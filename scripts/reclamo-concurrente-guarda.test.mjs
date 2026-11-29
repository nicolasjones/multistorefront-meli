// Lote 111 (C+S): supabase/verificacion/reclamo_concurrente.sh inserta y borra filas; la guarda impide apuntarlo a una base real.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { chmodSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';

const SCRIPT = 'supabase/verificacion/reclamo_concurrente.sh';

function correr(env, info) {
  const dir = mkdtempSync(join(tmpdir(), 'guarda-'));
  const registro = join(dir, 'llamadas.txt');
  const stub = join(dir, 'psql.sh');
  // El primer -c que llega es la consulta de la guarda; cualquier otro (insert/begin) queda registrado y falla.
  writeFileSync(stub, `#!/bin/sh\necho "$*" >> "${registro}"\ncase "$*" in *inet_server_addr*) echo '${info}' ;; *) exit 9 ;; esac\n`);
  chmodSync(stub, 0o755);
  const r = spawnSync('bash', [SCRIPT], { env: { PATH: process.env.PATH, PSQL: stub, ...env }, encoding: 'utf8' });
  let llamadas = [];
  try { llamadas = readFileSync(registro, 'utf8').trim().split('\n'); } catch { /* sin llamadas */ }
  return { ...r, llamadas };
}

test('sin CONFIRMO_BASE_DESCARTABLE=1 se niega sin tocar la base', () => {
  const r = correr({}, 'socket|0');
  assert.equal(r.status, 2);
  assert.match(r.stderr, /CONFIRMO_BASE_DESCARTABLE=1/);
  assert.equal(r.llamadas.filter(Boolean).length, 0);
});

for (const host of ['10.0.0.5', '100.89.149.108', '8.8.8.8', '172.32.0.1', '192.168.1.5']) {
  test(`con confirmación pero servidor ${host} (no local) se niega y no inserta`, () => {
    const r = correr({ CONFIRMO_BASE_DESCARTABLE: '1' }, `${host}|0`);
    assert.equal(r.status, 2);
    assert.match(r.stderr, /no es local/);
    assert.equal(r.llamadas.length, 1, 'solo la consulta de la guarda');
  });
}

test('una base con más de 1000 eventos parece real y se niega', () => {
  const r = correr({ CONFIRMO_BASE_DESCARTABLE: '1' }, '127.0.0.1|250000');
  assert.equal(r.status, 2);
  assert.match(r.stderr, /datos reales/);
  assert.equal(r.llamadas.length, 1);
});

for (const host of ['socket', '127.0.0.1', '::1', '172.17.0.2', '172.20.0.3']) {
  test(`un servidor local (${host}) con pocos eventos pasa la guarda`, () => {
    const r = correr({ CONFIRMO_BASE_DESCARTABLE: '1' }, `${host}|12`);
    assert.notEqual(r.status, 2, r.stderr);
    assert.ok(r.llamadas.length > 1, 'después de la guarda sigue con el seed');
  });
}
