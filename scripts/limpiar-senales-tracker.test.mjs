import { test } from 'node:test';
import assert from 'node:assert/strict';
import { esSenal, planificar, formatear } from './limpiar-senales-tracker.mjs';

const columns = [{ id: 11, name: 'Backlog' }, { id: 51, name: 'Review In DEV' }, { id: 58, name: 'Finalizada' }];
const labels = [{ id: 1, name: 'cierre-administrativo' }, { id: 2, name: 'escalado' }, { id: 3, name: '🔴' }, { id: 4, name: 'sindrome-x' }, { id: 5, name: 'gate' }];
const item = (n, columnId, labelIds) => ({ id: n * 10, sequenceNumber: n, identifier: `MSF-${n}`, columnId, labelIds });

test('esSenal reconoce señales y prefijo sindrome-', () => {
  assert.ok(esSenal('escalado') && esSenal('🔴') && esSenal('sindrome-foo'));
  assert.ok(!esSenal('cierre-administrativo') && !esSenal('gate'));
});

test('solo limpia ítems entregados y conserva las demás etiquetas', () => {
  const plan = planificar({ columns, labels, issues: [
    item(1, 51, [1, 2, 3]),
    item(2, 58, [4, 5]),
    item(3, 11, [2]), // en curso: no se toca
    item(4, 51, [1]), // sin señales
  ] });
  assert.deepEqual(plan.map((p) => p.identifier), ['MSF-1', 'MSF-2']);
  assert.deepEqual(plan[0].conservar, [1]);
  assert.deepEqual(plan[1].conservar, [5]);
  assert.deepEqual(plan[0].quitar, ['escalado', '🔴']);
});

test('formatear informa el conteo y los labelIds previos para revertir', () => {
  const plan = planificar({ columns, labels, issues: [item(1, 51, [1, 2])] });
  assert.match(formatear(plan, { detalle: true }), /1\n.*MSF-1.*quitaría: escalado.*\[1,2\]/s);
});
