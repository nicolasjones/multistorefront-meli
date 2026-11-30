import { test } from 'node:test';
import assert from 'node:assert/strict';
import { evaluar, formatear, leerExcepciones, referenciasEnTexto } from './verificar-tracker-vs-repo.mjs';

const columns = [
  { id: 11, name: 'Backlog' },
  { id: 51, name: 'Review In DEV' },
  { id: 58, name: 'Finalizada' },
];
const labels = [
  { id: 1, name: 'cierre-administrativo' },
  { id: 2, name: 'otra' },
];
const item = (n, columnId, extra = {}) => ({ id: n * 10, sequenceNumber: n, identifier: `MSF-${n}`, columnId, labelIds: [], parentId: null, title: `ítem ${n}`, ...extra });

test('referenciasEnTexto toma asuntos y cuerpos y no confunde prefijos', () => {
  const r = referenciasEnTexto('feat(MSF-12): x\nCierra msf-345 y MSF-1234, no XMSF-9 ni MSF-7a (el 7a no es un número)');
  assert.deepEqual([...r].sort((a, b) => a - b), [12, 345, 1234]);
});

test('leerExcepciones solo lee entre las marcas', () => {
  const md = 'MSF-1 fuera\n<!-- excepciones:inicio -->\nMSF-2 MSF-3\n<!-- excepciones:fin -->\nMSF-4';
  assert.deepEqual([...leerExcepciones(md)].sort(), [2, 3]);
  assert.equal(leerExcepciones('sin marcas MSF-1').size, 0);
});

test('lista solo Review In DEV y Finalizada sin referencia, sin cierre-administrativo', () => {
  const issues = [
    item(1, 51), // sin referencia -> inconsistente
    item(2, 58), // sin referencia, Finalizada -> inconsistente
    item(3, 51), // referenciado
    item(4, 11), // Backlog: no es una entrega
    item(5, 51, { labelIds: [1] }), // cierre administrativo
    item(6, 51, { labelIds: [2] }), // otra etiqueta: sigue contando
  ];
  const res = evaluar({ issues, columns, labels, referencias: new Set([3]) });
  assert.deepEqual(res.sinReferencia.map((i) => i.n), [1, 2, 6]);
  assert.equal(res.revisados, 5);
});

test('un padre con un hijo referenciado no se lista', () => {
  const padre = item(200, 51);
  const hijo = item(201, 51, { parentId: padre.id });
  const nieto = item(202, 51, { parentId: hijo.id });
  const res = evaluar({ issues: [padre, hijo, nieto], columns, labels, referencias: new Set([202]) });
  assert.deepEqual(res.sinReferencia, []);
});

test('una referencia circular de padres no cuelga el cálculo', () => {
  const a = item(300, 51, { parentId: 3010 });
  const b = item(301, 51, { parentId: 3000 });
  const res = evaluar({ issues: [a, b], columns, labels, referencias: new Set() });
  assert.deepEqual(res.sinReferencia.map((i) => i.n), [300, 301]);
});

test('las excepciones separan aceptadas de nuevas y definen el resultado', () => {
  const issues = [item(1, 51), item(2, 51)];
  const res = evaluar({ issues, columns, labels, referencias: new Set(), excepciones: new Set([1]) });
  assert.deepEqual(res.aceptadas.map((i) => i.n), [1]);
  assert.deepEqual(res.nuevas.map((i) => i.n), [2]);
  const texto = formatear(res, { todas: true });
  assert.match(texto, /INCONSISTENCIAS NUEVAS/);
  assert.match(texto, /MSF-2 \[Review In DEV\]/);
  assert.match(texto, /FALLA/);
  const ok = evaluar({ issues, columns, labels, referencias: new Set(), excepciones: new Set([1, 2]) });
  assert.match(formatear(ok), /OK \(sin inconsistencias nuevas\)/);
  assert.doesNotMatch(formatear(ok), /INCONSISTENCIAS NUEVAS/);
});
