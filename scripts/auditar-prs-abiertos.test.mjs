import assert from 'node:assert/strict';
import test from 'node:test';
import { clasificarPrs, informe, leerPrsGraphql } from './auditar-prs-abiertos.mjs';

const AHORA = Date.parse('2026-11-29T12:00:00Z');
const pr = (extra) => ({ number: 1, title: 't', baseRefName: 'dokploy', headRefName: 'feat/x', mergeStateStatus: 'CLEAN', updatedAt: '2026-11-28T12:00:00Z', isDraft: false, ...extra });

test('un PR limpio, reciente y contra dokploy no es un hallazgo', () => {
  assert.deepEqual(clasificarPrs([pr({})], { ahora: AHORA }), []);
});

test('un PR en conflicto se marca', () => {
  const [h] = clasificarPrs([pr({ number: 1003, mergeStateStatus: 'DIRTY' })], { ahora: AHORA });
  assert.equal(h.numero, 1003);
  assert.match(h.motivos[0], /en conflicto/);
});

test('sin movimiento: el límite es inclusivo y configurable', () => {
  const viejo = pr({ updatedAt: '2026-11-22T12:00:00Z' }); // exactamente 7 días
  assert.match(clasificarPrs([viejo], { ahora: AHORA })[0].motivos[0], /7 días/);
  assert.deepEqual(clasificarPrs([viejo], { ahora: AHORA, diasInactivo: 8 }), []);
});

test('contra main solo se admite la promoción dokploy → main', () => {
  assert.deepEqual(clasificarPrs([pr({ baseRefName: 'main', headRefName: 'dokploy' })], { ahora: AHORA }), []);
  const [h] = clasificarPrs([pr({ baseRefName: 'main', headRefName: 'fix/bug-MSF-1' })], { ahora: AHORA });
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

test('leerPrsGraphql consulta la API con el token y devuelve los nodos', async () => {
  let pedido;
  const nodos = [pr({ number: 9 })];
  const fetchFn = async (url, init) => { pedido = { url, init }; return { ok: true, json: async () => ({ data: { repository: { pullRequests: { nodes: nodos } } } }) }; };
  assert.deepEqual(await leerPrsGraphql({ token: 'tok', repositorio: 'dueño/repo', fetchFn }), nodos);
  assert.equal(pedido.url, 'https://api.github.com/graphql');
  assert.equal(pedido.init.headers.Authorization, 'Bearer tok');
  assert.deepEqual(JSON.parse(pedido.init.body).variables, { o: 'dueño', n: 'repo' });
});

test('leerPrsGraphql falla con mensaje claro ante HTTP de error, errores GraphQL o repositorio mal formado', async () => {
  await assert.rejects(leerPrsGraphql({ token: 't', repositorio: 'a/b', fetchFn: async () => ({ ok: false, status: 502 }) }), /respondió 502/);
  await assert.rejects(leerPrsGraphql({ token: 't', repositorio: 'a/b', fetchFn: async () => ({ ok: true, json: async () => ({ errors: [{ message: 'mal' }] }) }) }), /GraphQL: mal/);
  await assert.rejects(leerPrsGraphql({ token: 't', repositorio: 'sin-barra' }), /dueño\/repo/);
});
