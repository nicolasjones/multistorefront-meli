import { test } from 'node:test';
import http from 'node:http';
import assert from 'node:assert/strict';
import { MAX_RANGO, MAX_RANGO_DECLARADO, evaluar, leerBloque, leerRangosDeLote, referenciasDirectas, textoDeBloque, formatear, leerExcepciones, leerNoEntregados, referenciasEnTexto, pedir, resolverApi, validarBase, validarProyecto } from './verificar-tracker-vs-repo.mjs';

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

test('referenciasEnTexto expande solo «MSF-N a MSF-M» o «MSF-N–MSF-M» cortos', () => {
  const r = referenciasEnTexto('fix (MSF-932 a MSF-938) y MSF-940–MSF-944');
  for (const n of [932, 935, 938, 940, 942, 944]) assert.ok(r.has(n), `falta ${n}`);
  assert.ok(!r.has(939) && !r.has(945) && !r.has(931));
  assert.ok(MAX_RANGO >= 10);
});

test('los separadores dudosos y los rangos sin MSF- en los dos extremos no se interpretan', () => {
  const casos = {
    'MSF-100 - 3 tests': [100],
    'MSF-940 a 944': [940],
    'MSF-552-560': [552],
    'MSF-10 al MSF-14': [10, 14],
    'MSF-10 hasta MSF-14': [10, 14],
    'MSF-10 — MSF-14': [10, 14],
  };
  for (const [texto, esperado] of Object.entries(casos)) {
    assert.deepEqual([...referenciasEnTexto(texto)].sort((a, b) => a - b), esperado, texto);
  }
});

test('un rango ancho o invertido no suma ni siquiera su extremo superior', () => {
  const ancho = referenciasEnTexto('lote 99, MSF-648 a MSF-915');
  assert.deepEqual([...ancho].sort((a, b) => a - b), [648, 915], 'solo los extremos escritos con MSF-, sin expandir');
  assert.ok(!ancho.has(700));
  const invertido = referenciasEnTexto('MSF-20 a MSF-10');
  assert.ok(!invertido.has(15));
  assert.deepEqual([...referenciasEnTexto('MSF-5 a MSF-5')], [5]);
});

test('referenciasDirectas no interpreta rangos', () => {
  assert.deepEqual([...referenciasDirectas('MSF-932 a MSF-938')].sort((a, b) => a - b), [932, 938]);
});

test('un ítem dentro de un rango corto queda referenciado, salvo que esté en noEntregados', () => {
  const texto = 'MSF-932 a MSF-938';
  const issues = [item(935, 51), item(936, 51), item(940, 51)];
  const refs = referenciasEnTexto(texto);
  const base = evaluar({ issues, columns, labels, referencias: refs, directas: referenciasDirectas(texto) });
  assert.deepEqual(base.sinReferencia.map((i) => i.n), [940], 'el rango cubre 935 y 936');
  const conNo = evaluar({ issues, columns, labels, referencias: refs, directas: referenciasDirectas(texto), noEntregados: new Set([935]) });
  assert.deepEqual(conNo.sinReferencia.map((i) => i.n), [935, 940], 'un NO entregado no lo tapa un rango');
  const directo = evaluar({ issues, columns, labels, referencias: refs, directas: referenciasDirectas('fix MSF-935'), noEntregados: new Set([935]) });
  assert.deepEqual(directo.sinReferencia.map((i) => i.n), [940], 'una cita directa sí lo referencia (936 lo cubre el rango)');
});

test('los bloques de la doc no interpretan rangos adentro', () => {
  const md = '<!-- excepciones:inicio -->MSF-1 a MSF-9<!-- excepciones:fin -->';
  assert.deepEqual([...leerExcepciones(md)].sort((a, b) => a - b), [1, 9]);
});

test('textoDeBloque exige exactamente una aparición de cada marca', () => {
  const uno = '<!-- x:inicio -->a<!-- x:fin -->';
  assert.equal(textoDeBloque(uno, 'x'), 'a');
  assert.equal(textoDeBloque('nada', 'x'), null);
  assert.throws(() => textoDeBloque('nada', 'x', { estricto: true }), /exactamente una marca/);
  assert.throws(() => textoDeBloque(uno + uno, 'x'), /exactamente una marca/);
  assert.throws(() => textoDeBloque('<!-- x:inicio -->a', 'x'), /exactamente una marca/);
  assert.throws(() => leerBloque(uno + uno, 'x'), /exactamente una marca/);
});

test('leerRangosDeLote valida cada entrada y acota el tamaño', () => {
  const blq = (l) => `<!-- rangos-de-lote:inicio -->\n${l}\n<!-- rangos-de-lote:fin -->`;
  const ok = leerRangosDeLote(blq('MSF-100 a MSF-400\nMSF-500 a MSF-510'));
  assert.ok(ok.has(100) && ok.has(250) && ok.has(400) && ok.has(505) && !ok.has(450));
  assert.equal(leerRangosDeLote('sin bloque').size, 0);
  assert.equal(leerRangosDeLote(blq('')).size, 0);
  for (const mala of ['MSF-400 a MSF-100', 'MSF-5 a MSF-5', 'MSF-100 a 400', 'cualquier cosa', `MSF-1 a MSF-${MAX_RANGO_DECLARADO + 5}`]) {
    assert.throws(() => leerRangosDeLote(blq(`MSF-10 a MSF-20\n${mala}`)), /rangos-de-lote/, mala);
  }
  assert.throws(() => leerRangosDeLote(blq('MSF-1 a MSF-1500\nMSF-2000 a MSF-3500')), /suman más de/);
  assert.throws(() => leerRangosDeLote(blq('MSF-1 a MSF-5') + '\n' + blq('MSF-7 a MSF-9')), /exactamente una marca/);
  assert.throws(() => leerRangosDeLote('sin bloque', 'MSF', { estricto: true }), /exactamente una marca/);
});
