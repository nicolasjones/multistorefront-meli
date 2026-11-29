import assert from 'node:assert/strict';
import test from 'node:test';
import { bytesCriticos, chunksCriticos, problemasDelCamino } from './verificar-camino-critico-tienda.mjs';

const html = (...c) => `<script type="module" src="/assets/index-a1.js"></script>${c.map((x) => `<link rel="modulepreload" href="/assets/${x}">`).join('')}`;
const chunks = (mapa) => (c) => mapa[c] ?? '';

test('lista el script de entrada y los modulepreload sin repetir', () => {
  assert.deepEqual(chunksCriticos(html('react-b.js', 'react-b.js')), ['index-a1.js', 'react-b.js']);
});

test('un camino sin supabase ni authProvider pasa', () => {
  assert.deepEqual(problemasDelCamino(html('react-b.js'), chunks({ 'index-a1.js': 'import"./react-b.js"' })), []);
});

test('el chunk supabase en los modulepreload es un problema', () => {
  const p = problemasDelCamino(html('supabase-Zz9.js'), chunks({}));
  assert.equal(p.length, 1);
  assert.match(p[0], /supabase-Zz9\.js/);
});

test('authProvider en el camino crítico es un problema', () => {
  assert.match(problemasDelCamino(html('authProvider-Q1.js'), chunks({})).join(), /authProvider/);
});

test('un chunk crítico que importa supabase de forma estática es un problema aunque no esté en el index.html', () => {
  const p = problemasDelCamino(html('react-b.js'), chunks({ 'index-a1.js': 'import{a}from"./supabase-Zz9.js";' }));
  assert.match(p.join(), /index-a1\.js importa de forma estática supabase-Zz9\.js/);
});

test('un import dinámico de supabase no cuenta', () => {
  assert.deepEqual(problemasDelCamino(html('react-b.js'), chunks({ 'index-a1.js': 'import("./supabase-Zz9.js")' })), []);
});

test('una carpeta sin scripts no es un build', () => {
  assert.match(problemasDelCamino('<html></html>', chunks({})).join(), /ningún script/);
});

test('cuenta bytes y gzip de los chunks críticos', () => {
  const r = bytesCriticos(html('react-b.js'), (c) => Buffer.from(c === 'react-b.js' ? 'x'.repeat(1000) : 'y'.repeat(500)));
  assert.equal(r.chunks, 2);
  assert.equal(r.bytes, 1500);
  assert.ok(r.gzip > 0 && r.gzip < 100);
});
