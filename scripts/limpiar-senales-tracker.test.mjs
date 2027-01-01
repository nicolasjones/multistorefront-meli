import { test } from 'node:test';
import assert from 'node:assert/strict';
import { esSenal, planificar, formatear, principal } from './limpiar-senales-tracker.mjs';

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

async function correr(args, { board = [item(1, 51, [1, 2, 3])], meta = { columns, labels }, patchEstado = 200 } = {}) {
  const llamadas = [];
  const original = globalThis.fetch;
  const log = console.log;
  const salida = [];
  console.log = (m) => { salida.push(m); llamadas.push({ evento: 'log' }); };
  globalThis.fetch = async (url, opts = {}) => {
    const metodo = opts.method ?? 'GET';
    llamadas.push({ url: String(url), metodo, cuerpo: opts.body, redirect: opts.redirect });
    const json = String(url).endsWith('/board') ? { issues: board } : meta;
    const estado = metodo === 'PATCH' ? patchEstado : 200;
    return { ok: estado < 400, status: estado, json: async () => json };
  };
  try {
    let codigo;
    let error;
    try { codigo = await principal(args, { ITSAPLAN_API_KEY: 'k' }); } catch (e) { error = e; }
    return { codigo, error, llamadas, salida };
  } finally {
    globalThis.fetch = original;
    console.log = log;
  }
}

test('sin --aplicar no hay PATCH y sale 1 si hay ítems por limpiar', async () => {
  const { codigo, llamadas } = await correr([]);
  assert.equal(codigo, 1);
  assert.ok(llamadas.filter((l) => l.metodo).every((l) => l.metodo === 'GET'));
});

test('con --aplicar hace PATCH solo de labelIds e imprime los anteriores antes', async () => {
  const { codigo, llamadas, salida } = await correr(['--aplicar']);
  assert.equal(codigo, 0);
  const patch = llamadas.filter((l) => l.metodo === 'PATCH');
  assert.equal(patch.length, 1);
  assert.match(patch[0].url, /\/issues\/10$/);
  assert.deepEqual(JSON.parse(patch[0].cuerpo), { labelIds: [1] });
  assert.match(salida[0], /MSF-1.*\[1,2,3\]/);
});

test('rechaza ITSAPLAN_API_URL de otro host sin --permitir-otra-api', async () => {
  await assert.rejects(() => principal([], { ITSAPLAN_API_KEY: 'k', ITSAPLAN_API_URL: 'https://otro.example' }), /otro host/);
});

test('con --aplicar el ítem se imprime ANTES del PATCH', async () => {
  const { llamadas } = await correr(['--aplicar']);
  const orden = llamadas.map((l) => l.evento ?? l.metodo);
  assert.ok(orden.indexOf('log') < orden.indexOf('PATCH'), `orden: ${orden.join(',')}`);
});

test('todas las llamadas (GET y PATCH) rechazan redirecciones', async () => {
  const { llamadas } = await correr(['--aplicar']);
  const http = llamadas.filter((l) => l.metodo);
  assert.ok(http.length >= 3 && http.every((l) => l.redirect === 'error'));
});

test('lectura vacía o sin columns/labels: sale 2 y no hace PATCH', async () => {
  for (const opciones of [{ board: [] }, { meta: { labels } }, { meta: { columns } }]) {
    const { codigo, llamadas } = await correr(['--aplicar'], opciones);
    assert.equal(codigo, 2);
    assert.ok(llamadas.every((l) => l.metodo !== 'PATCH'));
  }
});

test('un PATCH que falla propaga el error y el ítem ya quedó impreso', async () => {
  const { error, salida } = await correr(['--aplicar'], { patchEstado: 500 });
  assert.match(String(error?.message), /500/);
  assert.match(salida[0], /MSF-1/);
});

test('un id que no es entero no se interpola en la ruta del PATCH', async () => {
  const hostil = { ...item(1, 51, [1, 2]), id: '../projects/MSF' };
  const { codigo, llamadas } = await correr(['--aplicar'], { board: [hostil, item(2, 51, [1, 2])] });
  assert.equal(codigo, 0);
  const patch = llamadas.filter((l) => l.metodo === 'PATCH');
  assert.equal(patch.length, 1);
  assert.match(patch[0].url, /\/issues\/20$/);
});
