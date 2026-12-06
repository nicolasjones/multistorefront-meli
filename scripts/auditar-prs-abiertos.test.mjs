import assert from 'node:assert/strict';
import test from 'node:test';
import { clasificarPrs, informe, leerPrsGraphql } from './auditar-prs-abiertos.mjs';

const AHORA = Date.parse('2026-11-29T12:00:00Z');
const pr = (extra) => ({ number: 1, title: 't', baseRefName: 'dokploy', headRefName: 'feat/x', mergeStateStatus: 'CLEAN', updatedAt: '2026-11-28T12:00:00Z', ultimoCommit: '2026-11-28T12:00:00Z', isDraft: false, isCrossRepository: false, ...extra });

test('un PR limpio, reciente y contra dokploy no es un hallazgo', () => {
  assert.deepEqual(clasificarPrs([pr({})], { ahora: AHORA }), []);
});

test('un PR en conflicto se marca', () => {
  const [h] = clasificarPrs([pr({ number: 1003, mergeStateStatus: 'DIRTY' })], { ahora: AHORA });
  assert.equal(h.numero, 1003);
  assert.match(h.motivos[0], /en conflicto/);
});

test('sin movimiento: el límite es inclusivo y configurable', () => {
  const viejo = pr({ ultimoCommit: '2026-11-22T12:00:00Z' }); // exactamente 7 días
  assert.match(clasificarPrs([viejo], { ahora: AHORA })[0].motivos[0], /sin commits hace 7 días/);
  assert.deepEqual(clasificarPrs([viejo], { ahora: AHORA, diasInactivo: 8 }), []);
});

test('contra main solo se admite la promoción dokploy → main', () => {
  assert.deepEqual(clasificarPrs([pr({ baseRefName: 'main', headRefName: 'dokploy' })], { ahora: AHORA }), []);
  const [h] = clasificarPrs([pr({ baseRefName: 'main', headRefName: 'fix/bug-MSF-1' })], { ahora: AHORA });
  assert.match(h.motivos[0], /apunta a main/);
});

test('un comentario reciente (updatedAt) no esconde un PR sin commits', () => {
  const [h] = clasificarPrs([pr({ updatedAt: '2026-11-29T11:00:00Z', ultimoCommit: '2026-11-01T12:00:00Z' })], { ahora: AHORA });
  assert.match(h.motivos[0], /sin commits hace 28 días/);
  // la forma de `gh pr list --json commits`
  assert.equal(clasificarPrs([pr({ ultimoCommit: undefined, commits: [{ committedDate: '2026-11-28T00:00:00Z' }] })], { ahora: AHORA }).length, 0);
});

test('una rama dokploy de un fork contra main NO es la promoción', () => {
  const [h] = clasificarPrs([pr({ baseRefName: 'main', headRefName: 'dokploy', isCrossRepository: true })], { ahora: AHORA });
  assert.match(h.motivos[0], /apunta a main/);
});

test('UNKNOWN (GitHub aún calcula el estado) no es conflicto y una fecha inválida no rompe', () => {
  assert.deepEqual(clasificarPrs([pr({ mergeStateStatus: 'UNKNOWN', updatedAt: 'no-es-fecha' })], { ahora: AHORA }), []);
});

test('el informe resume o dice que no hay nada', () => {
  assert.match(informe([], 4), /ninguno en conflicto/);
  const hallazgos = clasificarPrs([pr({ number: 7, mergeStateStatus: 'DIRTY', isDraft: true })], { ahora: AHORA });
  assert.match(informe(hallazgos, 1), /#7 \(dokploy, borrador\) t: en conflicto/);
});

test('leerPrsGraphql pagina hasta agotar las páginas', async () => {
  const paginas = [
    { nodes: [pr({ number: 1 })], pageInfo: { hasNextPage: true, endCursor: 'c1' } },
    { nodes: [pr({ number: 2 })], pageInfo: { hasNextPage: false, endCursor: null } },
  ];
  const cursores = [];
  const fetchFn = async (_u, init) => { cursores.push(JSON.parse(init.body).variables.c); return { ok: true, json: async () => ({ data: { repository: { pullRequests: paginas.shift() } } }) }; };
  const prs = await leerPrsGraphql({ token: 't', repositorio: 'a/b', fetchFn });
  assert.deepEqual(prs.map((p) => p.number), [1, 2]);
  assert.deepEqual(cursores, [null, 'c1']);
});

test('el título con comillas invertidas no rompe el bloque del resumen', () => {
  const hallazgos = clasificarPrs([pr({ number: 5, title: 'fix ``` roto\nlinea', mergeStateStatus: 'DIRTY' })], { ahora: AHORA });
  assert.ok(!informe(hallazgos, 1).includes('```'));
});

test('leerPrsGraphql consulta la API con el token y devuelve los nodos', async () => {
  let pedido;
  const nodos = [pr({ number: 9 })];
  const fetchFn = async (url, init) => { pedido = { url, init }; return { ok: true, json: async () => ({ data: { repository: { pullRequests: { nodes: nodos, pageInfo: { hasNextPage: false } } } } }) }; };
  assert.deepEqual((await leerPrsGraphql({ token: 'tok', repositorio: 'dueño/repo', fetchFn })).map((p) => p.number), [9]);
  assert.equal(pedido.url, 'https://api.github.com/graphql');
  assert.equal(pedido.init.headers.Authorization, 'Bearer tok');
  assert.deepEqual(JSON.parse(pedido.init.body).variables, { o: 'dueño', n: 'repo', c: null });
});

test('leerPrsGraphql falla con mensaje claro ante HTTP de error, errores GraphQL o repositorio mal formado', async () => {
  await assert.rejects(leerPrsGraphql({ token: 't', repositorio: 'a/b', fetchFn: async () => ({ ok: false, status: 502 }) }), /respondió 502/);
  await assert.rejects(leerPrsGraphql({ token: 't', repositorio: 'a/b', fetchFn: async () => ({ ok: true, json: async () => ({ errors: [{ message: 'mal' }] }) }) }), /GraphQL: mal/);
  await assert.rejects(leerPrsGraphql({ token: 't', repositorio: 'sin-barra' }), /dueño\/repo/);
});
