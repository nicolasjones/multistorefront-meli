import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

// MSF-658 / MSF-671: los SQL de limpieza del DEV tienen que ser seguros por omisión (simulacro que revierte) y abortar ante lo inesperado.
const archivos = ['supabase/verificacion/limpieza_dev_org_prueba.sql', 'supabase/verificacion/limpieza_dev_registro_658.sql'];

for (const archivo of archivos) {
  const sql = readFileSync(new URL(`../${archivo}`, import.meta.url), 'utf8');
  test(`${archivo}: aborta ante error, confirma solo con -v confirmar=1 y revierte por omisión`, () => {
    assert.match(sql, /\\set ON_ERROR_STOP on/);
    assert.match(sql, /\\if :\{\?confirmar\}\s*\n\\else\s*\n\s*\\set confirmar 0\s*\n\\endif/, 'confirmar vale 0 si no se pasa');
    assert.match(sql, /\\if :confirmar\s*\n\s*commit;[\s\S]*\\else\s*\n\s*rollback;[\s\S]*\\endif/, 'commit solo con confirmar, rollback si no');
    assert.equal((sql.match(/^\s*commit;/gm) ?? []).length, 1, 'un único commit, el condicionado');
    assert.match(sql, /^begin;/m);
    assert.match(sql, /Reversión:/i);
  });
}

test('el borrado de la organización de prueba solo alcanza organizaciones «Org T…» vacías', () => {
  const sql = readFileSync(new URL(`../${archivos[0]}`, import.meta.url), 'utf8');
  assert.match(sql, /\^Org T\[0-9\]\+\$/, 'formato estricto de las organizaciones de prueba');
  assert.doesNotMatch(sql, /like 'Org T%'/, 'sin prefijo laxo');
  assert.match(sql, /nombre_esperado/, 'marca explícita con el nombre exacto');
  assert.match(sql, /pg_constraint/, 'cuenta las filas de TODAS las tablas con clave foránea a organizaciones');
  assert.match(sql, /conkey/, 'FK de varias columnas (conkey/confkey), no solo de una');
  assert.match(sql, /confkey/);
  assert.doesNotMatch(sql, /array_length\(c\.conkey, 1\) = 1/, 'ya no se limita a FK de una columna');
  assert.match(sql, /confdeltype = 'c'/, 'descendientes por cascada (hijas de dominio.clientes)');
  assert.match(sql, /hija en cascada/, 'el simulacro las lista');
  assert.match(sql, /tablas_permitidas/);
  assert.match(sql, /usuarios_organizacion/);
  assert.match(sql, /dominio\.empresas/);
  assert.doesNotMatch(sql, /drop table|truncate/i);
});

test('el registro 658 no borra filas de schema_migrations', () => {
  const sql = readFileSync(new URL(`../${archivos[1]}`, import.meta.url), 'utf8');
  assert.doesNotMatch(sql, /delete\s+from/i);
  assert.match(sql, /update supabase_migrations\.schema_migrations/);
});
