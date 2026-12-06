import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';

const script = path.resolve('scripts/verificar-migraciones.mjs');
// Las migraciones NUEVAS deben traer su reversión (MSF-900): el fixture por omisión ya la incluye.
const SQL = '-- Reversión: select 0;\nselect 1;\n';

// Repo git temporal: `origin/dokploy` con las versiones `enBase` y el árbol con `nuevas` agregadas.
function conRepo(enBase, nuevas, callback) {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'verif-migr-'));
  const git = (...a) => spawnSync('git', a, { cwd: dir, encoding: 'utf8' });
  try {
    git('init', '-q');
    git('config', 'user.email', 't@t');
    git('config', 'user.name', 't');
    mkdirSync(path.join(dir, 'supabase/migrations'), { recursive: true });
    for (const v of enBase) writeFileSync(path.join(dir, `supabase/migrations/${v}_base.sql`), SQL);
    git('add', '.');
    git('commit', '-qm', 'base');
    git('update-ref', 'refs/remotes/origin/dokploy', 'HEAD');
    for (const v of nuevas) writeFileSync(path.join(dir, `supabase/migrations/${v}_nueva.sql`), SQL);
    git('add', '.');
    callback(dir);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

const correr = (cwd, args = [], env = {}) => {
  const e = { ...process.env, ...env };
  delete e.GITHUB_BASE_REF;
  if (env.GITHUB_BASE_REF) e.GITHUB_BASE_REF = env.GITHUB_BASE_REF;
  return spawnSync(process.execPath, [script, ...args], { cwd, encoding: 'utf8', env: e });
};

// Rama del PR que quedó ATRÁS de la punta de `origin/dokploy`: la base renumeró una
// migración y la rama la heredó sin tocar (MSF-749). El fixture deja tres archivos en la
// base: uno que la base renumera (y que además NO tiene guard de idempotencia), otro que
// la base no toca y uno con nombre inválido (heredado).
function conRamaAtras(callback) {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'verif-migr-'));
  const git = (...a) => spawnSync('git', a, { cwd: dir, encoding: 'utf8' });
  const escribir = (nombre, contenido = SQL) => writeFileSync(path.join(dir, 'supabase/migrations', nombre), contenido);
  try {
    git('init', '-q', '-b', 'main');
    git('config', 'user.email', 't@t');
    git('config', 'user.name', 't');
    mkdirSync(path.join(dir, 'supabase/migrations'), { recursive: true });
    // Sin guard de idempotencia: la base la renumera, la rama la hereda sin tocar.
    escribir('20270121120000_vieja.sql', 'alter table t add column x int;\n');
    escribir('20270308100000_otra.sql');
    escribir('20270101000000.sql'); // nombre inválido, heredado
    git('add', '.');
    git('commit', '-qm', 'base');
    git('branch', 'rama'); // la rama del PR queda en el commit de la base
    git('checkout', '-q', 'main');
    git('mv', 'supabase/migrations/20270121120000_vieja.sql', 'supabase/migrations/20270201200127_nueva.sql');
    git('commit', '-qm', 'renumerada');
    git('update-ref', 'refs/remotes/origin/dokploy', 'HEAD');
    git('checkout', '-q', 'rama');
    callback({ dir, escribir, git });
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

test('versión nueva bajo la máxima de dokploy: aviso, no error, fuera de un PR', () => {
  conRepo(['20270121110303'], ['20270115100200'], (dir) => {
    const r = correr(dir);
    assert.equal(r.status, 0, r.stderr);
    assert.match(r.stderr, /se acomoda al integrar la épica/);
  });
});

test('con --estricto la misma versión es error REUSADA', () => {
  conRepo(['20270121110303'], ['20270115100200'], (dir) => {
    const r = correr(dir, ['--estricto']);
    assert.equal(r.status, 1);
    assert.match(r.stderr, /REUSADA/);
  });
});

test('en un PR hacia dokploy (GITHUB_BASE_REF) es error', () => {
  conRepo(['20270121110303'], ['20270115100200'], (dir) => {
    const r = correr(dir, [], { GITHUB_BASE_REF: 'dokploy' });
    assert.equal(r.status, 1);
    assert.match(r.stderr, /REUSADA/);
  });
});

test('versión mayor que la máxima de la base pasa limpia', () => {
  conRepo(['20270115100200'], ['20270121110303'], (dir) => {
    const r = correr(dir, ['--estricto']);
    assert.equal(r.status, 0, r.stderr);
  });
});

test('un archivo de migración sin nombre es error: el CLI y el cron lo ignorarían', () => {
  conRepo(['20270115100200'], [], (dir) => {
    writeFileSync(path.join(dir, 'supabase/migrations/20270121110303.sql'), SQL);
    spawnSync('git', ['add', '.'], { cwd: dir });
    const r = correr(dir);
    assert.equal(r.status, 1);
    assert.match(r.stderr, /nombre inválido supabase\/migrations\/20270121110303\.sql/);
  });
});

test('renombrar una migración sin nombre ya publicada (mismo contenido) no es versión reusada ni migración nueva', () => {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'verif-migr-'));
  const git = (...a) => spawnSync('git', a, { cwd: dir, encoding: 'utf8' });
  try {
    git('init', '-q');
    git('config', 'user.email', 't@t');
    git('config', 'user.name', 't');
    mkdirSync(path.join(dir, 'supabase/migrations'), { recursive: true });
    writeFileSync(path.join(dir, 'supabase/migrations/20270201000000_base.sql'), SQL);
    // Publicada sin nombre y con DDL que la revisión de idempotencia rechazaría si la tomara por nueva.
    writeFileSync(path.join(dir, 'supabase/migrations/20270202200501.sql'), 'alter table t add column x int;\n');
    git('add', '.');
    git('commit', '-qm', 'base');
    git('update-ref', 'refs/remotes/origin/dokploy', 'HEAD');
    git('mv', 'supabase/migrations/20270202200501.sql', 'supabase/migrations/20270202200501_con_nombre.sql');
    for (const extra of [[], ['--estricto']]) {
      const r = correr(dir, extra, { GITHUB_BASE_REF: 'dokploy' });
      assert.equal(r.status, 0, r.stderr);
      assert.match(r.stdout, /0 nuevo\(s\)/);
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('renombrar un archivo sin nombre Y cambiarle el contenido sigue siendo error (versión inmutable)', () => {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'verif-migr-'));
  const git = (...a) => spawnSync('git', a, { cwd: dir, encoding: 'utf8' });
  try {
    git('init', '-q');
    git('config', 'user.email', 't@t');
    git('config', 'user.name', 't');
    mkdirSync(path.join(dir, 'supabase/migrations'), { recursive: true });
    writeFileSync(path.join(dir, 'supabase/migrations/20270202200501.sql'), SQL);
    git('add', '.');
    git('commit', '-qm', 'base');
    git('update-ref', 'refs/remotes/origin/dokploy', 'HEAD');
    git('mv', 'supabase/migrations/20270202200501.sql', 'supabase/migrations/20270202200501_con_nombre.sql');
    writeFileSync(path.join(dir, 'supabase/migrations/20270202200501_con_nombre.sql'), 'select 2;\n');
    git('add', '.');
    const r = correr(dir, [], { GITHUB_BASE_REF: 'dokploy' });
    assert.equal(r.status, 1);
    assert.match(r.stderr, /MODIFICADA/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('versión duplicada en el árbol sigue siendo error', () => {
  conRepo(['20270101000000'], [], (dir) => {
    writeFileSync(path.join(dir, 'supabase/migrations/20270201000000_a.sql'), SQL);
    writeFileSync(path.join(dir, 'supabase/migrations/20270201000000_b.sql'), SQL);
    spawnSync('git', ['add', '.'], { cwd: dir });
    const r = correr(dir);
    assert.equal(r.status, 1);
    assert.match(r.stderr, /versión duplicada/);
  });
});

test('versión existente en la base con otro contenido sigue siendo error', () => {
  conRepo(['20270101000000'], [], (dir) => {
    writeFileSync(path.join(dir, 'supabase/migrations/20270101000000_base.sql'), 'select 2;\n');
    spawnSync('git', ['add', '.'], { cwd: dir });
    const r = correr(dir);
    assert.equal(r.status, 1);
    assert.match(r.stderr, /MODIFICADA/);
  });
});

test('base de una rama de épica (no integración): el orden es error', () => {
  conRepo(['20270121110303'], ['20270115100200'], (dir) => {
    spawnSync('git', ['update-ref', 'refs/remotes/origin/epic', 'refs/remotes/origin/dokploy'], { cwd: dir });
    const r = correr(dir, ['--base', 'origin/epic']);
    assert.equal(r.status, 1);
    assert.match(r.stderr, /REUSADA/);
  });
});

// --- MSF-749: el guard juzga las migraciones PROPIAS de la rama (desde el punto de
// divergencia), no el árbol entero: una base que renumera migraciones no puede hacer
// fallar un PR que no las tocó.

test('rama atrás de la base (la base renumeró una migración) sin tocar migraciones: no falla', () => {
  conRamaAtras(({ dir }) => {
    const r = correr(dir, [], { GITHUB_BASE_REF: 'dokploy' });
    assert.equal(r.status, 0, r.stderr);
    assert.match(r.stderr, /renumeró o quitó 1 migración\(es\)/);
  });
});

test('rama atrás: el aviso de renumeración compara por nombre y lista el archivo heredado', () => {
  conRamaAtras(({ dir }) => {
    const r = correr(dir, [], { GITHUB_BASE_REF: 'dokploy' });
    assert.equal(r.status, 0, r.stderr);
    assert.match(r.stderr, /\(20270121120000_vieja\.sql\)/);
  });
});

test('rama atrás: una migración que la base renombró conservando la versión también se avisa', () => {
  conRamaAtras(({ dir, git }) => {
    // La base renombra `..._otra` a `..._otra_renombrada` sin cambiar la versión; el aviso cuenta ahora 2 archivos.
    git('update-ref', '-d', 'refs/remotes/origin/dokploy');
    git('checkout', '-q', 'main');
    git('mv', 'supabase/migrations/20270308100000_otra.sql', 'supabase/migrations/20270308100000_otra_renombrada.sql');
    git('commit', '-qm', 'renombrada');
    git('update-ref', 'refs/remotes/origin/dokploy', 'HEAD');
    git('checkout', '-q', 'rama');
    const r = correr(dir, [], { GITHUB_BASE_REF: 'dokploy' });
    assert.equal(r.status, 0, r.stderr);
    assert.match(r.stderr, /renumeró o quitó 2 migración\(es\)/);
    assert.match(r.stderr, /20270308100000_otra\.sql/);
  });
});

test('rama atrás que agrega su propia migración con versión reusada: sigue fallando', () => {
  conRamaAtras(({ dir, escribir, git }) => {
    escribir('20270201000000_mia.sql');
    git('add', '.');
    const r = correr(dir, [], { GITHUB_BASE_REF: 'dokploy' });
    assert.equal(r.status, 1);
    assert.match(r.stderr, /REUSADA/);
    assert.match(r.stderr, /20270201000000_mia\.sql/);
  });
});

test('rama atrás que modifica una migración publicada: sigue siendo MODIFICADA', () => {
  conRamaAtras(({ dir, escribir, git }) => {
    escribir('20270308100000_otra.sql', 'select 2;\n');
    git('add', '.');
    const r = correr(dir, [], { GITHUB_BASE_REF: 'dokploy' });
    assert.equal(r.status, 1);
    assert.match(r.stderr, /MODIFICADA/);
  });
});

test('migración heredada de la base sin guard de idempotencia: no se revisa (no es nueva de la rama)', () => {
  conRamaAtras(({ dir }) => {
    const r = correr(dir, [], { GITHUB_BASE_REF: 'dokploy' });
    assert.equal(r.status, 0, r.stderr);
    assert.doesNotMatch(r.stderr, /add column/);
  });
});

test('rama atrás que agrega dos archivos con la misma versión: sigue siendo duplicado', () => {
  conRamaAtras(({ dir, escribir, git }) => {
    escribir('20270320000000_a.sql');
    escribir('20270320000000_b.sql');
    git('add', '.');
    const r = correr(dir, [], { GITHUB_BASE_REF: 'dokploy' });
    assert.equal(r.status, 1);
    assert.match(r.stderr, /versión duplicada 20270320000000/);
  });
});

test('nombre inválido: el de la rama es error y el heredado no culpa a la rama', () => {
  conRamaAtras(({ dir, escribir, git }) => {
    escribir('20270320000000.sql');
    git('add', '.');
    const r = correr(dir, [], { GITHUB_BASE_REF: 'dokploy' });
    assert.equal(r.status, 1);
    assert.match(r.stderr, /nombre inválido supabase\/migrations\/20270320000000\.sql/);
    assert.doesNotMatch(r.stderr, /20270101000000\.sql/);
  });
});

// El CI no corre el guard sobre la rama: corre sobre el MERGE de la base en la rama
// (`refs/pull/N/merge`). Es el caso de los 13 PRs que quedaron en rojo el 2026-11-02:
// la base tenía DOS migraciones con la misma versión (20270121120000) y la rama heredó
// las dos; el guard viejo caía en «versión duplicada» y «MODIFICADA» aunque el PR no
// tocara migraciones.
test('CI real (merge de la base en la rama) con una versión duplicada heredada de la base: no falla', () => {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'verif-migr-'));
  const git = (...a) => spawnSync('git', a, { cwd: dir, encoding: 'utf8' });
  try {
    git('init', '-q', '-b', 'main');
    git('config', 'user.email', 't@t');
    git('config', 'user.name', 't');
    mkdirSync(path.join(dir, 'supabase/migrations'), { recursive: true });
    // La base dejó dos migraciones con la MISMA versión (defecto de la base).
    writeFileSync(path.join(dir, 'supabase/migrations/20270121120000_alertas_inicio_tabla.sql'), 'select 1;\n');
    writeFileSync(path.join(dir, 'supabase/migrations/20270121120000_cortar_sesiones_miembro_removido.sql'), 'select 2;\n');
    git('add', '.');
    git('commit', '-qm', 'base');
    git('checkout', '-q', '-b', 'rama');
    writeFileSync(path.join(dir, 'README.md'), 'la rama no toca migraciones\n');
    git('add', '.');
    git('commit', '-qm', 'cambio de la rama');
    git('checkout', '-q', 'main');
    writeFileSync(path.join(dir, 'otro.md'), 'la base avanzó\n');
    git('add', '.');
    git('commit', '-qm', 'avance de la base');
    git('update-ref', 'refs/remotes/origin/dokploy', 'HEAD');
    // El CI arma el merge de la base en la rama y corre el guard sobre ese merge.
    git('checkout', '-q', 'rama');
    git('merge', '-q', '--no-ff', 'origin/dokploy', '-m', 'merge de la base');
    const r = correr(dir, [], { GITHUB_BASE_REF: 'dokploy' });
    assert.equal(r.status, 0, r.stderr);
    assert.doesNotMatch(r.stderr, /versión duplicada|MODIFICADA/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('sin ancestro común con la base (clone superficial): cae a HEAD~1 y no se rompe', () => {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'verif-migr-'));
  const git = (...a) => spawnSync('git', a, { cwd: dir, encoding: 'utf8' });
  try {
    git('init', '-q', '-b', 'main');
    git('config', 'user.email', 't@t');
    git('config', 'user.name', 't');
    mkdirSync(path.join(dir, 'supabase/migrations'), { recursive: true });
    writeFileSync(path.join(dir, 'supabase/migrations/20270121120000_base.sql'), SQL);
    git('add', '.');
    git('commit', '-qm', 'base');
    writeFileSync(path.join(dir, 'supabase/migrations/20270320000000_nueva.sql'), SQL);
    git('add', '.');
    git('commit', '-qm', 'nueva');
    // Una base sin ancestro común (como un clon superficial): `merge-base` no resuelve.
    git('checkout', '-q', '--orphan', 'huerfano');
    rmSync(path.join(dir, 'supabase/migrations'), { recursive: true, force: true });
    writeFileSync(path.join(dir, 'README.md'), 'otra historia\n');
    git('add', '-A');
    git('commit', '-qm', 'huerfano');
    git('update-ref', 'refs/remotes/origin/dokploy', 'HEAD');
    git('checkout', '-q', 'main');
    const r = correr(dir, [], { GITHUB_BASE_REF: 'dokploy' });
    assert.equal(r.status, 0, r.stderr);
    assert.doesNotMatch(r.stderr, /fatal|merge-base/i);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('rechaza una base que empieza con «-» (se leería como opción de git)', () => {
  conRepo(['20270115100200'], ['20270121110303'], (dir) => {
    for (const args of [['--base', '--output=/tmp/x'], ['--base', '-x'], ['--base', '--estricto']]) {
      const r = correr(dir, args);
      assert.equal(r.status, 2, `${args.join(' ')}: ${r.stderr}`);
      assert.match(r.stderr, /--base inválido/);
    }
  });
});

test('rechaza un GITHUB_BASE_REF que empieza con «-»', () => {
  conRepo(['20270115100200'], ['20270121110303'], (dir) => {
    const r = correr(dir, [], { GITHUB_BASE_REF: '--output=/tmp/x' });
    assert.equal(r.status, 2, r.stderr);
    assert.match(r.stderr, /GITHUB_BASE_REF inválido/);
  });
});

test('rechaza --base vacío o sin valor en vez de caer en silencio a la base por omisión', () => {
  conRepo(['20270115100200'], ['20270121110303'], (dir) => {
    for (const args of [['--base', ''], ['--base']]) {
      const r = correr(dir, args);
      assert.equal(r.status, 2, `${JSON.stringify(args)}: ${r.stderr}`);
      assert.match(r.stderr, /--base inválido/);
      assert.match(r.stderr, /falta el valor/);
    }
  });
});

test('un push sin base ni GITHUB_BASE_REF (o con GITHUB_BASE_REF vacío) usa la base por omisión', () => {
  conRepo(['20270115100200'], ['20270121110303'], (dir) => {
    assert.equal(correr(dir, []).status, 0);
    const r = spawnSync(process.execPath, [script], { cwd: dir, encoding: 'utf8', env: { ...process.env, GITHUB_BASE_REF: '' } });
    assert.equal(r.status, 0, r.stderr);
  });
});

test('una base normal (con barra o sin ella) no se rechaza por el guion', () => {
  conRepo(['20270115100200'], ['20270121110303'], (dir) => {
    assert.equal(correr(dir, ['--base', 'origin/dokploy']).status, 0);
    assert.equal(correr(dir, [], { GITHUB_BASE_REF: 'dokploy' }).status, 0);
  });
});

// --- MSF-900: reversión obligatoria en las migraciones NUEVAS ---
const conNueva = (contenido, extra, callback) => conRepo(['20270101000000'], [], (dir) => {
  writeFileSync(path.join(dir, 'supabase/migrations/20270201000000_nueva.sql'), contenido);
  extra?.(dir);
  spawnSync('git', ['add', '.'], { cwd: dir });
  callback(dir);
});

test('reversión: migración nueva sin marcador es error en un PR y nombra el archivo y cómo corregirlo', () => {
  conNueva('select 1;\n', null, (dir) => {
    const r = correr(dir, [], { GITHUB_BASE_REF: 'dokploy' });
    assert.equal(r.status, 1);
    assert.match(r.stderr, /20270201000000_nueva\.sql no documenta su reversión/);
    assert.match(r.stderr, /-- Reversión: drop function/);
    assert.match(r.stderr, /restaurar desde el backup de <motivo>/);
  });
});

test('reversión: migración nueva con «Reversión: pasos» pasa', () => {
  conNueva('-- Reversión: drop table t;\ncreate table if not exists t(id int);\n', null, (dir) => {
    const r = correr(dir, [], { GITHUB_BASE_REF: 'dokploy' });
    assert.equal(r.status, 0, r.stderr);
  });
});

test('reversión: «restaurar desde el backup de <motivo>» se acepta', () => {
  conNueva('-- Reversión: restaurar desde el backup de la tabla t\ndelete from t where false;\n', null, (dir) => {
    assert.equal(correr(dir, [], { GITHUB_BASE_REF: 'dokploy' }).status, 0);
  });
});

test('reversión: «Reversión: ninguna» y «sin reversión» no valen', () => {
  for (const marca of ['-- Reversión: ninguna', '-- sin reversión', '-- Reversión:']) {
    conNueva(`${marca}\nselect 1;\n`, null, (dir) => {
      const r = correr(dir, [], { GITHUB_BASE_REF: 'dokploy' });
      assert.equal(r.status, 1, marca);
      assert.match(r.stderr, /no documenta su reversión/);
    });
  }
});

test('reversión: fuera de un PR y contra la base de integración es sólo aviso', () => {
  conNueva('select 1;\n', null, (dir) => {
    const r = correr(dir);
    assert.equal(r.status, 0, r.stderr);
    assert.match(r.stderr, /aviso: .*no documenta su reversión/);
  });
});

test('reversión: con --estricto es error', () => {
  conNueva('select 1;\n', null, (dir) => {
    assert.equal(correr(dir, ['--estricto']).status, 1);
  });
});

test('reversión: --solo-idempotencia no la evalúa', () => {
  conNueva('select 1;\n', null, (dir) => {
    assert.equal(correr(dir, ['--solo-idempotencia'], { GITHUB_BASE_REF: 'dokploy' }).status, 0);
  });
});

test('reversión: una migración histórica sin marcador que la rama no tocó no cuenta', () => {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'verif-migr-'));
  const git = (...a) => spawnSync('git', a, { cwd: dir, encoding: 'utf8' });
  try {
    git('init', '-q');
    git('config', 'user.email', 't@t');
    git('config', 'user.name', 't');
    mkdirSync(path.join(dir, 'supabase/migrations'), { recursive: true });
    writeFileSync(path.join(dir, 'supabase/migrations/20270101000000_historica.sql'), 'select 1;\n');
    git('add', '.');
    git('commit', '-qm', 'base');
    git('update-ref', 'refs/remotes/origin/dokploy', 'HEAD');
    writeFileSync(path.join(dir, 'supabase/migrations/20270201000000_nueva.sql'), '-- Reversión: drop table t;\nselect 2;\n');
    git('add', '.');
    const r = correr(dir, [], { GITHUB_BASE_REF: 'dokploy' });
    assert.equal(r.status, 0, r.stderr);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

// MSF-589: criterio de versiones. Toda migración NUEVA > la máxima de dokploy (arriba) y con forma de fecha-hora real.
test('versión nueva con fecha imposible (día 48) es error en un PR hacia dokploy', () => {
  conRepo(['20270115100200'], ['20270348000300'], (dir) => {
    const r = correr(dir, [], { GITHUB_BASE_REF: 'dokploy' });
    assert.equal(r.status, 1);
    assert.match(r.stderr, /no es una fecha-hora válida/);
  });
});

test('versión nueva con fecha imposible fuera de un PR es solo aviso', () => {
  conRepo(['20270115100200'], ['20270348000300'], (dir) => {
    const r = correr(dir);
    assert.equal(r.status, 0, r.stderr);
    assert.match(r.stderr, /no es una fecha-hora válida/);
  });
});

test('una versión histórica con fecha imposible que la rama no tocó no se reprocha', () => {
  conRepo(['20270348000300'], ['20270516000000'], (dir) => {
    const r = correr(dir, ['--estricto']);
    assert.equal(r.status, 0, r.stderr);
    assert.doesNotMatch(r.stderr, /fecha-hora/);
  });
});

test('una versión futura (posterior a hoy) pero mayor que la máxima de dokploy es válida: el criterio no es la fecha del calendario', () => {
  conRepo(['20270515030000'], ['20991231235959'], (dir) => {
    const r = correr(dir, ['--estricto']);
    assert.equal(r.status, 0, r.stderr);
  });
});
