import assert from 'node:assert/strict';
import test from 'node:test';
import { BOM_UTF8, verificarCsv } from './verificar-csv-exportado.mjs';

const conBom = (texto) => Buffer.concat([BOM_UTF8, Buffer.from(texto)]);

test('CSV con BOM y la celda de control escapada: sin problemas', () => {
  assert.deepEqual(verificarCsv(conBom("cliente;total\n'=1+1;10,5\n")), []);
});

test('sin BOM: falla', () => {
  const problemas = verificarCsv(Buffer.from("cliente;total\n'=1+1;10,5\n"));
  assert.equal(problemas.length, 1);
  assert.match(problemas[0], /EF BB BF/);
});

test('celda de control sin escapar: falla por fórmula', () => {
  const problemas = verificarCsv(conBom('cliente;total\n=1+1;10,5\n'));
  assert.match(problemas.join('\n'), /SIN escapar/);
});

test('celda de control entre comillas también se detecta sin escapar', () => {
  assert.match(verificarCsv(conBom('cliente;total\n"=1+1";10,5\n')).join('\n'), /SIN escapar/);
});

test('si la celda de control no está, no se afirma nada: falla', () => {
  assert.match(verificarCsv(conBom('cliente;total\nAna;10\n')).join('\n'), /No se encontró la celda de control/);
});

test('un control que no es de fórmula no prueba nada: falla', () => {
  assert.match(verificarCsv(conBom('a;b\nAna;1\n'), 'Ana').join('\n'), /no sirve para probar/);
});

test('control distinto (@SUM) con escape correcto pasa', () => {
  assert.deepEqual(verificarCsv(conBom("n;t\n'@SUM(A1);1\n"), '@SUM(A1)'), []);
});
