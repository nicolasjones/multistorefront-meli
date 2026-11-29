import assert from 'node:assert/strict';
import test from 'node:test';
import { MODOS, parsearPendientes, resumenPlan, validarArgumentos, validarDestino } from './sincronizar-staging.mjs';

test('por omisión el modo es plan (no escribe)', () => {
  assert.equal(validarArgumentos([]), 'plan');
  assert.deepEqual(MODOS, ['plan', 'aplicar']);
});

test('aplicar exige la confirmación explícita STAGING', () => {
  assert.throws(() => validarArgumentos(['--modo', 'aplicar']), /--confirmo STAGING/);
  assert.throws(() => validarArgumentos(['--modo', 'aplicar', '--confirmo', 'production']), /--confirmo STAGING/);
  assert.equal(validarArgumentos(['--modo', 'aplicar', '--confirmo', 'STAGING']), 'aplicar');
});

test('un modo desconocido o un valor ausente se rechazan', () => {
  assert.throws(() => validarArgumentos(['--modo', 'borrar']), /--modo inválido/);
  assert.throws(() => validarArgumentos(['--modo']), /Falta el valor/);
});

test('parsearPendientes lee las versiones de la salida del dry-run', () => {
  const salida = 'Connecting to remote database...\nWould push these migrations:\n • 20270101000000_a.sql\n • 20270102000000_b_c.sql\n\nDRY RUN: migrations will *not* be pushed to the database.\n';
  assert.deepEqual(parsearPendientes(salida), ['20270101000000', '20270102000000']);
  assert.deepEqual(parsearPendientes('Remote database is up to date.'), []);
});

test('resumenPlan distingue pendientes, base al día y salida ilegible', () => {
  assert.match(resumenPlan({ pendientes: ['20270101000000', '20270102000000'], salida: '' }), /aplicaría 2 migración.*Primera: 20270101000000 · última: 20270102000000/s);
  assert.match(resumenPlan({ pendientes: [], salida: 'Remote database is up to date.' }), /al día/);
  assert.match(resumenPlan({ pendientes: [], salida: 'algo raro' }), /ATENCIÓN: no se pudo interpretar/);
});

test('validarDestino exige que la URL sea la de STG y falla cerrado sin el esperado', () => {
  assert.equal(validarDestino('postgresql://u:p@stg.interno:7635/postgres', 'stg.interno:7635'), 'stg.interno:7635');
  assert.throws(() => validarDestino('postgresql://u:p@prd.interno:7636/postgres', 'stg.interno:7635'), /prd\.interno:7636 y STG es stg\.interno:7635/);
  assert.throws(() => validarDestino('postgresql://u:p@stg.interno:7636/postgres', 'stg.interno:7635'), /no se corre contra otra base/);
  assert.throws(() => validarDestino('postgresql://u:p@stg.interno:7635/postgres', ''), /Falta STG_DB_HOST_ESPERADO/);
  assert.throws(() => validarDestino('postgresql://u:p@stg.interno:7635/postgres', undefined), /Falta STG_DB_HOST_ESPERADO/);
  assert.throws(() => validarDestino('no-es-url', 'x'), /no es una URL válida/);
});

test('el error de destino no imprime la contraseña de la URL', () => {
  try { validarDestino('postgresql://u:secreto123@prd:1/db', 'stg:2'); } catch (e) { assert.ok(!e.message.includes('secreto123')); }
});
