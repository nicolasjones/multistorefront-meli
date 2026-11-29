import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { spawn } from 'node:child_process';

const script = path.resolve('scripts/validar-migraciones-aditivas.mjs');

async function withMigrations(files, callback) {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'migraciones-'));
  try {
    for (const [name, content] of Object.entries(files)) await writeFile(path.join(dir, name), content);
    await callback(dir);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

function run(dir) {
  return new Promise((resolve) => {
    const child = spawn(process.execPath, [script, '--dir', dir], { stdio: ['ignore', 'pipe', 'pipe'] });
    let stdout = ''; let stderr = '';
    child.stdout.on('data', (chunk) => { stdout += chunk; });
    child.stderr.on('data', (chunk) => { stderr += chunk; });
    child.on('close', (code) => resolve({ code, stdout, stderr }));
  });
}

test('acepta una migración aditiva sin advertencia', async () => {
  await withMigrations({ '001.sql': 'create table demo (id uuid primary key);' }, async (dir) => {
    const result = await run(dir);
    assert.equal(result.code, 0);
  });
});

test('rechaza una migración destructiva sin camino de reversión documentado', async () => {
  await withMigrations({ '001.sql': 'alter table demo drop column obsoleta;' }, async (dir) => {
    const result = await run(dir);
    assert.notEqual(result.code, 0);
    assert.match(result.stderr, /001\.sql/);
  });
});

test('acepta una migración destructiva que documenta su Reversión', async () => {
  await withMigrations({ '001.sql': '-- Reversión: recrear la columna desde el backup previo\nalter table demo drop column obsoleta;' }, async (dir) => {
    const result = await run(dir);
    assert.equal(result.code, 0);
  });
});

test('no confunde un DROP dentro de un comentario (instrucción de reversión) con SQL ejecutable', async () => {
  await withMigrations({ '001.sql': '-- Reversión: en orden inverso a como se crea:\n--   drop table demo;\ncreate table demo (id uuid primary key);' }, async (dir) => {
    const result = await run(dir);
    assert.equal(result.code, 0);
  });
});

test('no confunde ALTER TABLE ... DROP CONSTRAINT con una migración destructiva (regresión real, ver 20261003183000_esperando_aprobacion_ia.sql)', async () => {
  await withMigrations({ '001.sql': "alter table demo drop constraint demo_check; alter table demo add constraint demo_check check (true);" }, async (dir) => {
    const result = await run(dir);
    assert.equal(result.code, 0, result.stderr);
  });
});

test('rechaza DROP SCHEMA, DROP FUNCTION y DELETE FROM sin WHERE sin reversión', async () => {
  for (const sql of ['drop schema viejo cascade;', 'drop function public.f();', 'delete from demo;']) {
    await withMigrations({ '001.sql': sql }, async (dir) => {
      assert.notEqual((await run(dir)).code, 0, sql);
    });
  }
});

test('acepta DELETE FROM con WHERE y DROP FUNCTION con reversión comentada', async () => {
  await withMigrations({
    '001.sql': "delete from demo where id = 1;\ndelete from demo\n where creado < now();",
    '002.sql': '-- Reversión: recrear public.f() con la migración 001.\ndrop function public.f();',
  }, async (dir) => {
    assert.equal((await run(dir)).code, 0);
  });
});

test('la palabra reversión fuera de un comentario no cuenta como camino de reversión', async () => {
  await withMigrations({ '001.sql': "drop table demo;\ninsert into notas values ('reversible');" }, async (dir) => {
    assert.notEqual((await run(dir)).code, 0);
  });
});

test('un -- dentro de un literal no anula el resto de la línea', async () => {
  await withMigrations({ '001.sql': "select '--'; drop table x;" }, async (dir) => {
    assert.notEqual((await run(dir)).code, 0);
  });
});

test('un comentario negado («sin reversión») no cuenta como camino de reversión', async () => {
  await withMigrations({ '001.sql': '-- sin reversión\ndrop table x;' }, async (dir) => {
    assert.notEqual((await run(dir)).code, 0);
  });
  await withMigrations({ '001.sql': '/* Camino de reversión: recrear x */\ndrop table x;' }, async (dir) => {
    assert.equal((await run(dir)).code, 0);
  });
});

test('dollar-quoting, E\'…\\\'…\' y comentarios de bloque anidados', async () => {
  const malas = [
    "select $$it's$$; drop table t;",
    "select $tag$ -- no es comentario $tag$; drop table t;",
    "select E'it\\'s'; drop table t;",
    "do $$ begin drop table t; end $$;",
    "/* a /* b */ c */ drop table t;",
  ];
  for (const sql of malas) {
    await withMigrations({ '001.sql': sql }, async (dir) => {
      assert.notEqual((await run(dir)).code, 0, sql);
    });
  }
  const buenas = [
    '/* a /* drop table t; */ drop table t; */ select 1;',
    '-- drop table t;\nselect 1;',
  ];
  for (const sql of buenas) {
    await withMigrations({ '001.sql': sql }, async (dir) => {
      assert.equal((await run(dir)).code, 0, sql);
    });
  }
});

test('rechaza Reversión vacía, ninguna, n/a y no aplica; acepta pasos en la línea siguiente', async () => {
  for (const marcador of ['-- Reversión: ninguna', '-- Reversión: ninguno', '-- Reversión: ninguno.', '-- Reversión: Ninguno', '-- Reversion: n/a', '-- Reversión: no aplica.', '-- Reversión:\nselect 1;', '-- Reversión: no hay reversión automática']) {
    await withMigrations({ '001.sql': `${marcador}\ndrop table t;` }, async (dir) => {
      assert.notEqual((await run(dir)).code, 0, marcador);
    });
  }
  await withMigrations({ '001.sql': '-- Reversión:\n--   create table t (id int);\ndrop table t;' }, async (dir) => {
    assert.equal((await run(dir)).code, 0);
  });
});

test('tag de dollar-quote Unicode y marcadores en inglés', async () => {
  await withMigrations({ '001.sql': '$é$ -- $é$; drop table t;' }, async (dir) => {
    assert.notEqual((await run(dir)).code, 0);
  });
  for (const marcador of ['-- Reversion: none', '-- Reversion: n.a.', '-- Reversion: na', '-- Reversion: nothing']) {
    await withMigrations({ '001.sql': `${marcador}\ndrop table t;` }, async (dir) => {
      assert.notEqual((await run(dir)).code, 0, marcador);
    });
  }
});

// Entrada hostil: tags de dollar-quote repetidos o anidados. El análisis debe ser (casi) lineal; tope de 5 s
// por caso (en un host sin carga tardan menos de 1 s) con ~0,5 MB para dejar margen en hosts cargados.
const CASOS_HOSTILES = {
  'tags únicos sin cierre': () => Array.from({ length: 55000 }, (_, k) => `$t${k}$ `).join(''),
  '$a$ $b$ repetidos': () => '$a$ $b$ '.repeat(62500),
  '$a$ $a$ repetidos': () => '$a$ $a$ '.repeat(62500),
  '$a$ x $b$ y repetidos': () => '$a$ x $b$ y '.repeat(42000),
  'anidados profundos': () => Array.from({ length: 10000 }, (_, k) => `$t${k}$ `).join('') + Array.from({ length: 10000 }, (_, k) => `$t${9999 - k}$ `).join(''),
};
for (const [nombre, generar] of Object.entries(CASOS_HOSTILES)) {
  test(`rendimiento con entrada hostil (${nombre}): menos de 5 s y mismo veredicto`, async () => {
    await withMigrations({ '001.sql': `${generar()}\n-- Reversión: x\nselect 1;`, '002.sql': `${generar()};\ndrop table x;` }, async (dir) => {
      const t = Date.now();
      const r = await run(dir);
      assert.ok(Date.now() - t < 5000, `tardó ${Date.now() - t} ms`);
      assert.notEqual(r.code, 0);
      assert.match(r.stderr, /002\.sql/);
      assert.doesNotMatch(r.stderr, /001\.sql/);
    });
  });
}

test('un $b$ pegado a $a$ al inicio del cuerpo sigue anidándose', async () => {
  await withMigrations({ '001.sql': "DO $a$$$ ' $$; drop table t; $a$;" }, async (dir) => {
    assert.notEqual((await run(dir)).code, 0);
  });
});

test('ReDoS: una línea de marcador con 1 MB de espacios se analiza en menos de 2 s', async () => {
  const relleno = ' '.repeat(1000000);
  await withMigrations({
    '001.sql': `-- Reversion: none${relleno}\ndrop table t;`,
    '002.sql': `-- Reversión:${relleno}\n-- paso\ndrop table t;`,
  }, async (dir) => {
    const t = Date.now();
    const r = await run(dir);
    assert.ok(Date.now() - t < 2000, `tardó ${Date.now() - t} ms`);
    assert.match(r.stderr, /001\.sql/);
    assert.doesNotMatch(r.stderr, /002\.sql/);
  });
});

// Estos casos SÍ disparan las regex cuadráticas si se quita el colapso de espacios (sin él: 2 s con 50k y
// ~11 s con 100k espacios); con el colapso tardan milisegundos.
test('ReDoS: marcadores con 100k espacios seguidos de texto (MARKER_VACIO y SOLO_MARCADOR) tardan menos de 1 s', async () => {
  const relleno = ' '.repeat(100000);
  await withMigrations({
    '001.sql': `-- Reversión: none${relleno}x\ndrop table t;`,
    '002.sql': `-- Reversión${relleno}x\ndrop table t;`,
  }, async (dir) => {
    const t = Date.now();
    const r = await run(dir);
    assert.ok(Date.now() - t < 1000, `tardó ${Date.now() - t} ms`);
    assert.equal(r.code, 0);
  });
});

// Lote 104 (MSF-688): bypass que antes pasaban en falso. Cada caso se rechaza sin reversión y se acepta con ella.
const BYPASS = {
  'DELETE FROM con WHERE true': 'delete from demo where true;',
  'DELETE FROM con WHERE 1=1': 'delete from demo where (1 = 1);',
  'ALTER TABLE DROP sin la palabra COLUMN': 'alter table demo drop obsoleta;',
  'ALTER TABLE DROP IF EXISTS sin COLUMN': 'alter table if exists public.demo drop if exists obsoleta;',
  'DROP tras otra acción del mismo ALTER TABLE': 'alter table demo add column nueva int, drop viejo;',
  'DELETE FROM con WHERE ( true )': 'delete from demo where ( true );',
  'DELETE con WHERE true y returning': 'delete from demo where true returning *;',
  'DELETE con WHERE true and true': 'delete from demo where true and true;',
  'DELETE con not false': 'delete from demo where not false;',
  'DELETE con igualdad idéntica de columnas': 'delete from demo where id = id;',
  'DELETE con 2=2': 'delete from demo where 2=2;',
  'DELETE con literales iguales': "delete from demo where 'a' = 'a';",
  'DELETE con true::boolean': 'delete from demo where true::boolean;',
  'DELETE con una rama or true': 'delete from demo where id = 1 or true;',
  'ALTER TABLE ONLY': 'alter table only demo drop obsoleta;',
  'ALTER TABLE con nombres entrecomillados': 'alter table "mi esquema"."demo t" drop obsoleta;',
  'DROP SEQUENCE': 'drop sequence demo_seq;',
  'DROP DOMAIN': 'drop domain demo_dom;',
  'DROP DATABASE': 'drop database demo;',
  'DROP MATERIALIZED VIEW': 'drop materialized view demo_mv;',
  'EXECUTE E con escapes': "do $$ begin execute E'drop table demo'; end $$;",
  'EXECUTE entre paréntesis': "do $$ begin execute ('drop table demo'); end $$;",
  'EXECUTE con mucho blanco antes del literal': `do $$ begin execute${' '.repeat(200)}\n\n'drop table demo'; end $$;`,
  'DROP TYPE': 'drop type demo_estado;',
  'SQL dinámico con execute literal': "do $$ begin execute 'drop table demo'; end $$;",
  'SQL dinámico con execute format': "do $$ begin execute format('alter table %I drop viejo', 't'); end $$;",
};
for (const [nombre, sql] of Object.entries(BYPASS)) {
  test(`MSF-688: rechaza ${nombre} sin reversión y la acepta con ella`, async () => {
    await withMigrations({ '001.sql': sql }, async (dir) => assert.notEqual((await run(dir)).code, 0));
    await withMigrations({ '001.sql': `-- Reversión: restaurar desde el backup previo\n${sql}` }, async (dir) => assert.equal((await run(dir)).code, 0));
  });
}

// Lote 114: fija el comportamiento de la heurística de DELETE tautológicos (falsos negativos declarados y bordes del átomo).
test('MSF-688: límites declarados de la condición tautológica de DELETE', async () => {
  const { esDestructiva } = await import('./migraciones-reversion.mjs');
  const del = (cond) => esDestructiva(`delete from demo where ${cond};`);
  // Falsos negativos DECLARADOS (documentados en control-ci.md): si alguno se cubre, actualizá la lista y este test.
  for (const cond of ['1=1.0', 'not not true', 'true is true', 'a<=a', 'a==a', '1<2', 'id is not null', '1=1 and id is not null']) {
    assert.equal(del(cond), false, `límite declarado: ${cond}`);
  }
  // Conservador: los casts se quitan antes de comparar.
  assert.equal(del('1::int=1::text'), true);
  // Bordes del átomo `lado=lado`: lados distintos, lado vacío y más de un `=` no son tautología.
  for (const cond of ['a=b', 'a=', '=a', '=', 'a=a=a', 'id=1']) assert.equal(del(cond), false, cond);
  assert.equal(del('a=a'), true);
});

test('MSF-688: no marca como destructivo lo que sigue siendo seguro', async () => {
  const seguras = [
    'alter table demo alter column c drop default; alter table demo alter column c drop not null;',
    'alter table demo drop constraint k, add column z int;',
    'delete from demo where id = 1;',
    "grant execute on function f() to authenticated; comment on table demo is 'drop table demo';",
    "do $$ begin execute 'select 1'; end $$;",
    'delete from demo where id = 1 and true;',
    'delete from demo where id = 1 and 1 = 1;',
    'delete from demo where a = b;',
    'delete from demo where id in (select id from otra) returning id;',
  ];
  for (const sql of seguras) await withMigrations({ '001.sql': sql }, async (dir) => assert.equal((await run(dir)).code, 0, sql));
});

// MSF-688 (QA lote 104): ninguna regex nueva se degrada con entradas hostiles de 100 a 200 mil caracteres.
test('MSF-688: las reglas nuevas son lineales con entradas hostiles', async () => {
  const { esDestructiva } = await import('./migraciones-reversion.mjs');
  const n = 150_000;
  const hostiles = [
    `delete from t where${' '.repeat(n)}x`,
    `delete from t where${'('.repeat(n)}true`,
    `delete from t where${' ) '.repeat(n / 3)}`,
    'delete from t where id = 1 or '.repeat(n / 30),
    'delete from t '.repeat(n / 14),
    `alter table x${' '.repeat(n)}y`,
    `alter table ${'"'.repeat(n)}`,
    `alter table x ${', '.repeat(n / 2)}`,
    `alter table x add column a int${',   '.repeat(n / 4)}drop`,
    `do $$ begin execute${' '.repeat(n)}'x'; end $$;`,
    `do $$ begin ${"execute  ( ( 'a' ) ) ".repeat(n / 25)} end $$;`,
    `do $$ begin execute ${'format ( '.repeat(n / 9)}'x'; end $$;`,
  ];
  for (const sql of hostiles) {
    const inicio = performance.now();
    esDestructiva(sql);
    assert.ok(performance.now() - inicio < 1500, `lento (${Math.round(performance.now() - inicio)} ms) con ${sql.slice(0, 40)}`);
  }
});
