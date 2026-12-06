#!/usr/bin/env node
// Guarda del camino crítico de la tienda (MSF-1002): el `index.html` del build y sus `modulepreload` no pueden traer
// `@supabase/supabase-js` (chunk `supabase-*.js`) ni `authProvider-*.js` (que lo arrastra), ni ningún chunk de esa lista que
// lo importe de forma estática. Un visitante anónimo de la tienda no debe bajarlos: `lib/supabaseTienda.ts` usa `fetch` y carga
// el cliente real solo con sesión o enlace de Auth. También imprime los bytes críticos, que es la cifra que citan las docs.
//
// Uso:  node scripts/verificar-camino-critico-tienda.mjs [carpeta-del-build=apps/web/dist]
//       (build: `pnpm --filter @platform/web exec vite build`; en CI corre después de `pnpm build` en el job `application`)
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { gzipSync } from 'node:zlib';

export const PROHIBIDOS = [/^supabase-[\w-]+\.js$/, /^authProvider-[\w-]+\.js$/];

// La detección por nombre se burla renombrando el chunk (QA: `vendorcliente-AAAA.js` pasó con 713 KB), así que además se
// busca la firma de contenido del cliente de Auth/PostgREST de supabase-js y se topa el tamaño total del camino crítico.
export const FIRMAS_PROHIBIDAS = [/GoTrueClient/, /supabase-js/, /X-Client-Info['"]?\s*[:,]\s*['"`]supabase-js/];
// Medido: ~500 KB sin supabase-js (con él, 713 KB). Margen de ~20 % para el crecimiento normal; subirlo exige decisión explícita.
export const TOPE_BYTES = 600_000;

/** Chunks JS del camino crítico: el script de entrada y los `modulepreload` del index.html. */
export function chunksCriticos(html) {
  return [...new Set([...html.matchAll(/(?:src|href)="\/?assets\/([^"]+\.js)"/g)].map((m) => m[1]))].sort();
}

/** Problemas del camino crítico: chunks prohibidos presentes o importados de forma estática por otro chunk crítico. */
export function problemasDelCamino(html, leerChunk) {
  const chunks = chunksCriticos(html);
  const problemas = [];
  for (const c of chunks) {
    if (PROHIBIDOS.some((r) => r.test(c))) problemas.push(`el index.html trae ${c} en el camino crítico`);
    else {
      const firma = FIRMAS_PROHIBIDAS.find((r) => r.test(leerChunk(c)));
      if (firma) problemas.push(`${c} trae el código de supabase-js (firma ${firma}) aunque no se llame supabase-*`);
    }
    const estaticos = [...leerChunk(c).matchAll(/(?:from|import)\s*"\.\/([^"]+\.js)"/g)].map((m) => m[1]);
    for (const e of estaticos) if (PROHIBIDOS.some((r) => r.test(e)) && !PROHIBIDOS.some((r) => r.test(c))) problemas.push(`${c} importa de forma estática ${e}`);
  }
  if (chunks.length === 0) problemas.push('el index.html no trae ningún script: ¿es la carpeta del build?');
  return problemas;
}

/** Problema si el camino crítico supera el tope de bytes. */
export function problemaDeTamano(bytes, tope = TOPE_BYTES) {
  return bytes > tope ? [`el camino crítico pesa ${bytes} B y el tope es ${tope} B`] : [];
}

export function bytesCriticos(html, leerChunkBuffer) {
  const chunks = chunksCriticos(html);
  const buffers = chunks.map((c) => leerChunkBuffer(c));
  return { chunks: chunks.length, bytes: buffers.reduce((a, b) => a + b.length, 0), gzip: buffers.reduce((a, b) => a + gzipSync(b).length, 0) };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const dist = path.resolve(process.argv[2] ?? 'apps/web/dist');
  const index = path.join(dist, 'index.html');
  if (!existsSync(index)) {
    console.error(`No existe ${index}: corré antes el build (pnpm --filter @platform/web exec vite build).`);
    process.exit(2);
  }
  const html = readFileSync(index, 'utf8');
  const leer = (c) => readFileSync(path.join(dist, 'assets', c));
  const { chunks, bytes, gzip } = bytesCriticos(html, leer);
  console.log(`Camino crítico de la tienda: ${chunks} chunks, ${bytes} B (${gzip} B gzip).`);
  const problemas = [...problemasDelCamino(html, (c) => leer(c).toString('utf8')), ...problemaDeTamano(bytes)];
  if (problemas.length) {
    console.error('El camino crítico de la tienda volvió a traer supabase-js o creció de más:');
    for (const p of problemas) console.error(` - ${p}`);
    process.exit(1);
  }
  console.log('Camino crítico de la tienda OK: sin supabase-js ni authProvider.');
}
