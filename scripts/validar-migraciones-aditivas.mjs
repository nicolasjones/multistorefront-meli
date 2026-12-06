import { readFile, readdir } from 'node:fs/promises';
import path from 'node:path';
import { argumentValue } from './operaciones.mjs';
import { esDestructiva, tieneReversion } from './migraciones-reversion.mjs';

// FR-012 (spec 20261003-105444-cicd-staging-produccion) y MSF-688: rechaza antes de producción cualquier migración destructiva
// de datos que no documente su camino de reversión. Destructiva = DROP TABLE/COLUMN/SCHEMA/FUNCTION/SEQUENCE/TYPE/DOMAIN/DATABASE/
// MATERIALIZED VIEW, TRUNCATE, `ALTER TABLE t DROP c` (con o sin COLUMN), DELETE FROM sin WHERE o con condición tautológica y el SQL dinámico
// literal tras EXECUTE. Sigue la convención vigente en supabase/migrations/ (ver p. ej.
// 20260914150000_orquestacion_multi_organizacion.sql): un comentario con la palabra «Reversión» y los pasos para deshacerla. Las
// instrucciones de reversión viven típicamente como DROP comentados, por eso solo se mira SQL que realmente se ejecutaría.
// Deliberadamente NO flaguea `DROP CONSTRAINT/DEFAULT/NOT NULL` (redefinir un constraint o default es seguro; falso positivo real con
// 20261003183000_esperando_aprobacion_ia.sql). La lista completa de reglas y límites vive en `migraciones-reversion.mjs`.

const args = process.argv.slice(2);
const dir = argumentValue(args, '--dir', 'supabase/migrations');

// El detalle del chequeo (qué es destructiva, qué cuenta como reversión y sus límites) vive en
// `migraciones-reversion.mjs` (módulo puro, compartido con `verificar-migraciones.mjs`).
const files = (await readdir(dir)).filter((file) => file.endsWith('.sql'));
const sinReversion = [];
for (const file of files) {
  const content = await readFile(path.join(dir, file), 'utf8');
  if (esDestructiva(content) && !tieneReversion(content)) sinReversion.push(file);
}

if (sinReversion.length > 0) {
  throw new Error(`Migraciones destructivas sin camino de reversión documentado (agregar un comentario con "Reversión" y los pasos para deshacerla, en el propio archivo): ${sinReversion.join(', ')}`);
}
console.log(`${files.length} migraciones verificadas en ${dir}: ninguna destructiva sin camino de reversión documentado.`);
