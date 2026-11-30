import { test } from 'node:test';
import http from 'node:http';
import assert from 'node:assert/strict';
import { MAX_RANGO, evaluar, leerRangosDeLote, formatear, leerExcepciones, leerNoEntregados, referenciasEnTexto, pedir, resolverApi, validarBase, validarProyecto } from './verificar-tracker-vs-repo.mjs';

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

test('validarBase rechaza opciones de git y refs raras, acepta ramas normales', () => {
  for (const mala of ['--output=/tmp/x', '-p', 'a..b', 'a b', 'a;b', '', '$(id)']) assert.throws(() => validarBase(mala), /--base inválido/, mala);
  for (const buena of ['origin/dokploy', 'main', 'release/1.2_x', 'v1.0.0']) assert.equal(validarBase(buena), buena);
});

test('validarProyecto solo acepta letras y dígitos con letra inicial', () => {
  for (const malo of ['MS.F', 'MSF)(', '1MSF', 'MSF/../x', 'M F', '']) assert.throws(() => validarProyecto(malo), /--proyecto inválido/, malo);
  assert.equal(validarProyecto('MSF'), 'MSF');
  assert.equal(validarProyecto('Proj2'), 'Proj2');
});

test('resolverApi: host por defecto, otro host solo con bandera y https, http solo a localhost explícito', () => {
  assert.equal(resolverApi({ valor: '' }), 'https://api.plan.agenmatica.com');
  assert.equal(resolverApi({ valor: 'https://api.plan.agenmatica.com/' }), 'https://api.plan.agenmatica.com');
  assert.throws(() => resolverApi({ valor: 'https://otro.example' }), /otro host/);
  assert.equal(resolverApi({ valor: 'https://otro.example', args: ['--permitir-otra-api'] }), 'https://otro.example');
  assert.throws(() => resolverApi({ valor: 'http://otro.example', args: ['--permitir-otra-api'] }), /https/);
  assert.throws(() => resolverApi({ valor: 'http://localhost:3000', args: ['--permitir-otra-api'] }), /https/);
  assert.equal(resolverApi({ valor: 'http://localhost:3000', args: ['--permitir-otra-api', '--permitir-http-local'] }), 'http://localhost:3000');
  assert.throws(() => resolverApi({ valor: 'http://otro.example', args: ['--permitir-otra-api', '--permitir-http-local'] }), /https/);
  assert.throws(() => resolverApi({ valor: 'no es url', args: ['--permitir-otra-api'] }), /no es una URL válida/);
});

test('cierre-administrativo no exime a un ítem que la auditoría declara NO entregado', () => {
  const issues = [item(1, 51, { labelIds: [1] }), item(2, 51, { labelIds: [1] })];
  const sin = evaluar({ issues, columns, labels, referencias: new Set() });
  assert.deepEqual(sin.sinReferencia, [], 'con la etiqueta, ambos quedan eximidos');
  const con = evaluar({ issues, columns, labels, referencias: new Set(), noEntregados: new Set([1]) });
  assert.deepEqual(con.sinReferencia.map((i) => i.n), [1]);
  const referenciado = evaluar({ issues, columns, labels, referencias: new Set([1]), noEntregados: new Set([1]) });
  assert.deepEqual(referenciado.sinReferencia, []);
});

test('leerNoEntregados lee su propio bloque, distinto del de excepciones', () => {
  const md = '<!-- excepciones:inicio -->MSF-1<!-- excepciones:fin -->\n<!-- noentregados:inicio -->MSF-9 MSF-10<!-- noentregados:fin -->';
  assert.deepEqual([...leerNoEntregados(md)].sort((a, b) => a - b), [9, 10]);
  assert.deepEqual([...leerExcepciones(md)], [1]);
});

const servidor = (manejador) => new Promise((ok) => { const s = http.createServer(manejador); s.listen(0, '127.0.0.1', () => ok(s)); });
const url = (s) => `http://127.0.0.1:${s.address().port}`;

test('pedir no sigue redirecciones: la clave no llega a otro origen', async () => {
  let claveEnDestino = null;
  const destino = await servidor((req, res) => { claveEnDestino = req.headers['x-api-key'] ?? null; res.end('{}'); });
  const origen = await servidor((req, res) => { res.writeHead(302, { location: `${url(destino)}/robo` }); res.end(); });
  try {
    await assert.rejects(() => pedir(url(origen), '/x', 'clave-secreta'));
    assert.equal(claveEnDestino, null);
  } finally { origen.close(); destino.close(); }
});

test('pedir corta por timeout cuando el tracker no responde', async () => {
  const colgado = await servidor(() => {});
  try {
    const t0 = Date.now();
    await assert.rejects(() => pedir(url(colgado), '/x', 'k', 150));
    assert.ok(Date.now() - t0 < 3000);
  } finally { colgado.closeAllConnections?.(); colgado.close(); }
});

test('pedir devuelve el JSON y manda la clave al host pedido', async () => {
  let clave = null;
  const s = await servidor((req, res) => { clave = req.headers['x-api-key']; res.end('{"ok":true}'); });
  try { assert.deepEqual(await pedir(url(s), '/x', 'k1'), { ok: true }); assert.equal(clave, 'k1'); } finally { s.close(); }
});

test('referenciasEnTexto expande rangos cortos y deja afuera los anchos', () => {
  const r = referenciasEnTexto('fix (MSF-932 a MSF-938) y MSF-940 a 944, MSF-552-560, MSF-836 al 839');
  for (const n of [932, 935, 938, 940, 942, 944, 552, 556, 560, 836, 838, 839]) assert.ok(r.has(n), `falta ${n}`);
  assert.ok(!r.has(939) && !r.has(945) && !r.has(561));
  const ancho = referenciasEnTexto('lote 99, MSF-648 a 915');
  assert.deepEqual([...ancho].sort((a, b) => a - b), [648, 915], 'un lote entero no se expande solo');
  assert.ok(MAX_RANGO >= 10);
});

test('un rango invertido o de un solo número no inventa referencias', () => {
  assert.deepEqual([...referenciasEnTexto('MSF-20 a 10 y MSF-5 a 5')].sort((a, b) => a - b), [5, 10, 20]);
});

test('leerRangosDeLote expande sin tope solo lo declarado en el bloque', () => {
  const md = 'MSF-1 a 900\n<!-- rangos-de-lote:inicio -->\nMSF-100 a MSF-400\n<!-- rangos-de-lote:fin -->';
  const r = leerRangosDeLote(md);
  assert.ok(r.has(100) && r.has(250) && r.has(400));
  assert.ok(!r.has(1) && !r.has(900) && !r.has(99));
  assert.equal(leerRangosDeLote('sin bloque').size, 0);
});

test('un ítem dentro de un rango corto de un commit queda referenciado', () => {
  const issues = [item(938, 51), item(939, 51)];
  const res = evaluar({ issues, columns, labels, referencias: referenciasEnTexto('MSF-936 a 938') });
  assert.deepEqual(res.sinReferencia.map((i) => i.n), [939]);
});
