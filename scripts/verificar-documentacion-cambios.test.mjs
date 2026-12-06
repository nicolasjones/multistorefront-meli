import { spawnSync } from 'node:child_process';
import { mkdir, mkdtemp, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';

const script = path.resolve('scripts/verificar-documentacion-cambios.mjs');
let dir;

const git = (cwd, ...args) => spawnSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', ...args], { cwd, encoding: 'utf8' });

// Repo temporal con un commit base y un segundo commit que escribe `archivos`.
const comprobar = async (nombre, archivos, { env: extra = {}, args = [], base: baseFiles = {}, antes, nodeArgs = [], mensaje = 'cambio' } = {}) => {
  const cwd = path.join(dir, nombre);
  await mkdir(cwd, { recursive: true });
  git(cwd, 'init', '-q');
  await writeFile(path.join(cwd, 'base.txt'), 'base');
  for (const [archivo, texto] of Object.entries(baseFiles)) {
    await mkdir(path.dirname(path.join(cwd, archivo)), { recursive: true });
    await writeFile(path.join(cwd, archivo), texto);
  }
  git(cwd, 'add', '.');
  git(cwd, 'commit', '-q', '-m', 'base');
  const cambios = Array.isArray(archivos) ? Object.fromEntries(archivos.map((a) => [a, 'x'])) : archivos;
  for (const [archivo, texto] of Object.entries(cambios)) {
    await mkdir(path.dirname(path.join(cwd, archivo)), { recursive: true });
    await writeFile(path.join(cwd, archivo), texto);
  }
  if (antes) await antes(cwd);
  git(cwd, 'add', '.');
  git(cwd, 'commit', '-q', '-m', mensaje);
  const env = { ...process.env, DOCUMENTATION_CHECK_BASE: 'HEAD~1', ...extra };
  delete env.GITHUB_BASE_REF;
  return spawnSync('node', [...nodeArgs, script, ...args], { cwd, env, encoding: 'utf8' });
};

before(async () => {
  dir = await mkdtemp(path.join(tmpdir(), 'docs-check-'));
});
after(async () => {
  await rm(dir, { recursive: true, force: true });
});

describe('verificar-documentacion-cambios', () => {
  it('acepta .specify/bugs/<slug>/ como documentación de un bug-fix', async () => {
    const r = await comprobar('bugs', ['scripts/a.mjs', '.specify/bugs/msf-1/fix.md']);
    assert.equal(r.status, 0, r.stderr);
  });

  it('acepta la constitución en .specify/memory/', async () => {
    const r = await comprobar('memory', ['scripts/a.mjs', '.specify/memory/constitution.md']);
    assert.equal(r.status, 0, r.stderr);
  });

  it('rechaza plantillas o scripts de .specify/ como documentación', async () => {
    const r = await comprobar('plantilla', ['scripts/a.mjs', '.specify/templates/spec-template.md', '.specify/scripts/x.sh']);
    assert.equal(r.status, 1);
    assert.match(r.stderr, /Fallo de documentación/);
  });

  it('rechaza código de tooling sin documentación', async () => {
    const r = await comprobar('sin-docs', ['scripts/a.mjs']);
    assert.equal(r.status, 1);
  });

  describe('borrar o renombrar un doc no es documentar (MSF-688, lote 104)', () => {
    const borrar = (...rutas) => (cwd) => { for (const r of rutas) git(cwd, 'rm', '-q', r); };
    const docDe = (...fuentes) => `---\nowner: x\nsources:\n${fuentes.map((f) => `  - ${f}`).join('\n')}\n---\n# Doc\n`;
    const estricto = { DOCUMENTACION_CORRESPONDENCIA_ESTRICTA: '1' };
    it('rechaza código con un doc BORRADO como única documentación', async () => {
      const r = await comprobar('doc-borrado', ['scripts/a.mjs'], { base: { 'docs/viejo.md': 'v' }, antes: borrar('docs/viejo.md') });
      assert.equal(r.status, 1, r.stdout + r.stderr);
    });
    it('rechaza código con un doc solo RENOMBRADO (contenido idéntico) como única documentación', async () => {
      const r = await comprobar('doc-renombrado', ['scripts/a.mjs'], { base: { 'docs/viejo.md': 'contenido largo del doc\n'.repeat(5) }, antes: (cwd) => git(cwd, 'mv', 'docs/viejo.md', 'docs/nuevo.md') });
      assert.equal(r.status, 1, r.stdout + r.stderr);
    });
    it('acepta un doc renombrado Y modificado', async () => {
      const r = await comprobar('doc-renombrado-editado', ['scripts/a.mjs'], { base: { 'docs/viejo.md': 'contenido largo del doc\n'.repeat(5) }, antes: async (cwd) => { git(cwd, 'mv', 'docs/viejo.md', 'docs/nuevo.md'); await writeFile(path.join(cwd, 'docs/nuevo.md'), 'contenido largo del doc\n'.repeat(5) + 'nuevo\n'); } });
      assert.equal(r.status, 0, r.stdout + r.stderr);
    });
    it('en estricto, renombrar el doc que corresponde al código no satisface la correspondencia', async () => {
      const base = { 'docs/a.md': docDe('scripts/a.mjs'), 'scripts/a.mjs': 'v0' };
      // Otro doc cambia (pasa la regla heredada): solo la correspondencia puede rechazar el renombre.
      const r = await comprobar('corr-renombrado', { 'scripts/a.mjs': 'v1', 'docs/otro.md': 'x' }, { base, env: estricto, antes: (cwd) => git(cwd, 'mv', 'docs/a.md', 'docs/b.md') });
      assert.equal(r.status, 1, r.stdout + r.stderr);
      assert.match(r.stderr, /Correspondencia código-doc/);
      const ok = await comprobar('corr-editado', { 'scripts/a.mjs': 'v1', 'docs/a.md': docDe('scripts/a.mjs') + 'x\n' }, { base, env: estricto });
      assert.equal(ok.status, 0, ok.stdout + ok.stderr);
    });
    it('acepta la remoción de una funcionalidad: se borra el código y el doc que lo declaraba en sources', async () => {
      const r = await comprobar('remocion', {}, { base: { 'docs/viejo.md': docDe('scripts/a.mjs'), 'scripts/a.mjs': 'v' }, antes: borrar('docs/viejo.md', 'scripts/a.mjs') });
      assert.equal(r.status, 0, r.stdout + r.stderr);
    });
    it('la remoción tolera editar de paso un archivo relevante si la mayoría del código se borró', async () => {
      const base = { 'docs/viejo.md': docDe('scripts/a.mjs'), 'scripts/a.mjs': 'v', 'scripts/b.mjs': 'v', 'scripts/router.mjs': 'v' };
      const r = await comprobar('remocion-con-router', { 'scripts/router.mjs': 'v2' }, { base, antes: borrar('docs/viejo.md', 'scripts/a.mjs', 'scripts/b.mjs') });
      assert.equal(r.status, 0, r.stdout + r.stderr);
    });
    it('rechaza borrar un doc que no está relacionado con el código borrado', async () => {
      const base = { 'docs/ajeno.md': docDe('scripts/z.mjs'), 'scripts/a.mjs': 'v' };
      const r = await comprobar('remocion-ajena', {}, { base, antes: borrar('docs/ajeno.md', 'scripts/a.mjs') });
      assert.equal(r.status, 1, r.stdout + r.stderr);
    });
    it('rechaza borrar tests de relleno con el doc y editar código real sin documentarlo', async () => {
      const base = { 'docs/viejo.md': docDe('scripts/a.test.mjs'), 'scripts/a.test.mjs': 'v', 'scripts/b.test.mjs': 'v', 'scripts/real.mjs': 'v' };
      const r = await comprobar('remocion-relleno', { 'scripts/real.mjs': 'v2' }, { base, antes: borrar('docs/viejo.md', 'scripts/a.test.mjs', 'scripts/b.test.mjs') });
      assert.equal(r.status, 1, r.stdout + r.stderr);
    });
    it('borde residual declarado: borrar un archivo real chico del doc y editar dos sin documentarlos falla, pero con tantos borrados como ediciones pasa', async () => {
      const base = { 'docs/viejo.md': docDe('scripts/chico.mjs'), 'scripts/chico.mjs': 'v', 'scripts/uno.mjs': 'v', 'scripts/dos.mjs': 'v' };
      const r = await comprobar('remocion-borde', { 'scripts/uno.mjs': 'v2', 'scripts/dos.mjs': 'v2' }, { base, antes: borrar('docs/viejo.md', 'scripts/chico.mjs') });
      // 1 borrado < 2 editados: falla. Con tantos borrados como ediciones, pasa (documentado en documentacion-cambios.md).
      assert.equal(r.status, 1, r.stdout + r.stderr);
      const igual = await comprobar('remocion-borde-igual', { 'scripts/uno.mjs': 'v2' }, { base, antes: borrar('docs/viejo.md', 'scripts/chico.mjs') });
      assert.equal(igual.status, 0, igual.stdout + igual.stderr);
    });
    it('acepta una remoción legítima con un borrado y una edición (50 %)', async () => {
      const base = { 'docs/viejo.md': docDe('scripts/a.mjs'), 'scripts/a.mjs': 'v', 'scripts/router.mjs': 'v' };
      const r = await comprobar('remocion-50', { 'scripts/router.mjs': 'v2' }, { base, antes: borrar('docs/viejo.md', 'scripts/a.mjs') });
      assert.equal(r.status, 0, r.stdout + r.stderr);
    });
    it('un doc con fuentes amplias (scripts) no justifica borrar cualquier código', async () => {
      const base = { 'docs/amplio.md': docDe('scripts'), 'scripts/a.mjs': 'v' };
      const r = await comprobar('remocion-amplia', {}, { base, antes: borrar('docs/amplio.md', 'scripts/a.mjs') });
      assert.equal(r.status, 1, r.stdout + r.stderr);
    });
    it('una spec borrada (fuera de docs/*.md) no justifica una remoción aunque declare sources', async () => {
      const base = { 'specs/viejo.md': docDe('scripts/a.mjs'), 'scripts/a.mjs': 'v' };
      const r = await comprobar('remocion-spec', {}, { base, antes: borrar('specs/viejo.md', 'scripts/a.mjs') });
      assert.equal(r.status, 1, r.stdout + r.stderr);
    });
    it('lee los sources del doc borrado en el merge-base, no en la punta de la base', async () => {
      const cwd = path.join(dir, 'remocion-merge-base');
      await mkdir(cwd, { recursive: true });
      git(cwd, 'init', '-q', '-b', 'main');
      await mkdir(path.join(cwd, 'docs'), { recursive: true });
      await mkdir(path.join(cwd, 'scripts'), { recursive: true });
      await writeFile(path.join(cwd, 'docs/viejo.md'), docDe('scripts/a.mjs'));
      await writeFile(path.join(cwd, 'scripts/a.mjs'), 'v');
      git(cwd, 'add', '.'); git(cwd, 'commit', '-q', '-m', 'base');
      git(cwd, 'checkout', '-q', '-b', 'rama');
      git(cwd, 'rm', '-q', 'docs/viejo.md', 'scripts/a.mjs'); git(cwd, 'commit', '-q', '-m', 'quita la funcionalidad');
      git(cwd, 'checkout', '-q', 'main');
      await writeFile(path.join(cwd, 'docs/viejo.md'), docDe('scripts/otra.mjs')); // la punta de la base cambió los sources
      git(cwd, 'add', '.'); git(cwd, 'commit', '-q', '-m', 'main avanza');
      git(cwd, 'checkout', '-q', 'rama');
      const env = { ...process.env, DOCUMENTATION_CHECK_BASE: 'main' };
      delete env.GITHUB_BASE_REF;
      const r = spawnSync('node', [script], { cwd, env, encoding: 'utf8' });
      assert.equal(r.status, 0, r.stdout + r.stderr);
    });
    it('un renombre con un carácter cambiado (R99) cuenta como doc tocado: límite escrito', async () => {
      const larga = 'contenido largo del doc\n'.repeat(20);
      const r = await comprobar('doc-r99', ['scripts/a.mjs'], { base: { 'docs/viejo.md': larga }, antes: async (cwd) => { git(cwd, 'mv', 'docs/viejo.md', 'docs/nuevo.md'); await writeFile(path.join(cwd, 'docs/nuevo.md'), larga + '.'); } });
      assert.equal(r.status, 0, r.stdout + r.stderr);
    });
    it('rechaza una remoción donde el código borrado es minoría', async () => {
      const base = { 'docs/viejo.md': docDe('scripts/a.mjs'), 'scripts/a.mjs': 'v', 'scripts/b.mjs': 'v', 'scripts/c.mjs': 'v' };
      const r = await comprobar('remocion-minoria', { 'scripts/b.mjs': 'v2', 'scripts/c.mjs': 'v2' }, { base, antes: borrar('docs/viejo.md', 'scripts/a.mjs') });
      assert.equal(r.status, 1, r.stdout + r.stderr);
    });
  });

  describe('correspondencia código-doc (MSF-869)', () => {
    const doc = '---\nowner: x\nsources:\n  - scripts/a.mjs\n  - apps/web/src/lib\n---\n# Doc\n';
    const base = { 'docs/a.md': doc, 'scripts/a.mjs': 'v0' };

    it('sin aviso si se toca el doc que corresponde al código', async () => {
      const r = await comprobar('corr-ok', { 'scripts/a.mjs': 'v1', 'docs/a.md': `${doc}\nCuerpo actualizado.\n` }, { base });
      assert.equal(r.status, 0, r.stderr);
      assert.doesNotMatch(r.stderr, /::warning/);
    });

    it('avisa (exit 0) si el doc cambiado no es el que corresponde', async () => {
      const r = await comprobar('corr-aviso', ['scripts/a.mjs', 'docs/otro.md'], { base });
      assert.equal(r.status, 0, r.stderr);
      assert.match(r.stderr, /::warning file=docs\/a\.md::/);
      assert.match(r.stderr, /scripts\/a\.mjs/);
    });

    it('avisa también para archivos dentro de un directorio de sources', async () => {
      const r = await comprobar('corr-dir', ['apps/web/src/lib/x.ts', 'specs/s/spec.md'], { base });
      assert.equal(r.status, 0, r.stderr);
      assert.match(r.stderr, /::warning file=docs\/a\.md::/);
    });

    it('modo estricto (variable o --estricto) falla con exit 1', async () => {
      const a = await comprobar('corr-estricto-env', ['scripts/a.mjs', 'docs/otro.md'], { base, env: { DOCUMENTACION_CORRESPONDENCIA_ESTRICTA: '1' } });
      assert.equal(a.status, 1);
      assert.match(a.stderr, /::error file=docs\/a\.md::/);
      const b = await comprobar('corr-estricto-flag', ['scripts/a.mjs', 'docs/otro.md'], { base, args: ['--estricto'] });
      assert.equal(b.status, 1);
    });

    it('estricto: «Docs-no-aplica: <motivo>» en un commit exceptúa con aviso; motivo corto o ausente no', async () => {
      const ok = await comprobar('corr-excepcion-trailer', ['scripts/a.mjs', 'docs/otro.md'], { base, args: ['--estricto'], mensaje: 'chore: x\n\nDocs-no-aplica: renombre interno sin efecto' });
      assert.equal(ok.status, 0, ok.stderr);
      assert.match(ok.stderr, /::warning file=docs\/a\.md::/);
      assert.match(ok.stderr, /exceptuada por «Docs-no-aplica»: renombre interno sin efecto/);
      assert.doesNotMatch(ok.stderr, /::error/);
      const corto = await comprobar('corr-excepcion-corta', ['scripts/a.mjs', 'docs/otro.md'], { base, args: ['--estricto'], mensaje: 'chore: x\n\nDocs-no-aplica: no' });
      assert.equal(corto.status, 1);
      assert.match(corto.stderr, /::error file=docs\/a\.md::/);
      assert.match(corto.stderr, /Docs-no-aplica: <motivo/);
    });

    it('la excepción no salta el control heredado (código sin ningún doc)', async () => {
      const r = await comprobar('corr-excepcion-heredado', ['scripts/a.mjs'], { base, args: ['--estricto'], mensaje: 'chore: x\n\nDocs-no-aplica: renombre interno sin efecto' });
      assert.equal(r.status, 1);
      assert.match(r.stderr, /Fallo de documentación/);
    });

    it('sin aviso si el archivo no figura en ningún sources:, o es un test', async () => {
      const r = await comprobar('corr-sin-asignar', ['scripts/b.mjs', 'scripts/a.test.mjs', 'docs/otro.md'], { base });
      assert.equal(r.status, 0, r.stderr);
      assert.doesNotMatch(r.stderr, /::warning/);
    });

    it('el comportamiento heredado se mantiene: sin ningún doc falla aun en modo aviso', async () => {
      const r = await comprobar('corr-heredado', ['scripts/a.mjs'], { base });
      assert.equal(r.status, 1);
      assert.match(r.stderr, /Fallo de documentación/);
    });

    // Líneas que el runner de Actions interpretaría como comando: empiezan con `::` (tras sangría opcional).
    const comandos = (stderr) => stderr.split('\n').filter((l) => /^\s*::/.test(l));

    it('nombres maliciosos de archivo y de doc no inyectan comandos de Actions', async () => {
      const malos = ['q%0A::add-mask::secret.mjs', 'a::b.mjs', 'c,d:e.mjs', 'x\n::error::pwned.mjs'];
      const docMalo = 'docs/q%0A::add-mask::z,w:v.md';
      const baseMala = {
        [docMalo]: '---\nsources:\n  - scripts/sub\n---\n',
        'docs/b.md': '---\nsources:\n  - scripts/sub\n---\n',
      };
      for (const estricto of [false, true]) {
        const r = await comprobar(`corr-inyeccion-${estricto}`, [...malos.map((m) => `scripts/sub/${m}`), 'docs/otro.md'], { base: baseMala, args: estricto ? ['--estricto'] : [] });
        assert.equal(r.status, estricto ? 1 : 0, r.stderr);
        const lineas = comandos(r.stderr);
        assert.equal(lineas.length, 2, r.stderr); // solo las 2 anotaciones del script (una por doc)
        for (const l of lineas) assert.match(l, new RegExp(`^::${estricto ? 'error' : 'warning'} file=[^:,\\n]*::[^\\n]*$`), l);
        // Ninguna línea de salida (sangrada o no) que no sea una de esas 2 empieza con `::`.
        assert.equal(r.stderr.split('\n').filter((l) => /^\s*::/.test(l) && !/^::(warning|error) file=/.test(l)).length, 0, r.stderr);
        assert.ok(r.stderr.includes('%250A'), 'el % del nombre se escapa y no se decodifica');
      }
    });

    it('un symlink roto o una carpeta *.md en docs/ no rompen el modo aviso', async () => {
      const antes = async (cwd) => {
        await symlink(path.join(cwd, 'no-existe'), path.join(cwd, 'docs/dangling.md'));
        await mkdir(path.join(cwd, 'docs/dir.md'), { recursive: true });
      };
      const r = await comprobar('corr-roto', ['scripts/a.mjs', 'docs/otro.md'], { base, antes });
      assert.equal(r.status, 0, r.stderr);
      assert.doesNotMatch(r.stderr, /ENOENT|at /);
      assert.match(r.stderr, /::warning file=docs\/a\.md::/);
    });

    it('una excepción interna en la correspondencia: aviso exit 0, estricto exit 1', async () => {
      // Precarga que rompe localeCompare (se usa al ordenar los docs avisados), solo en este proceso.
      const precarga = path.join(dir, 'rompe-sort.mjs');
      await writeFile(precarga, "String.prototype.localeCompare = () => { throw new Error('falla simulada'); };\n");
      const dosDocs = { ...base, 'docs/b.md': doc.replace('# Doc', '# B') };
      const opts = { base: dosDocs, nodeArgs: ['--import', precarga] };
      const a = await comprobar('corr-excepcion', ['scripts/a.mjs', 'docs/otro.md'], opts);
      assert.equal(a.status, 0, a.stderr);
      assert.match(a.stderr, /::warning ::no se pudo verificar la correspondencia: falla simulada/);
      const e = await comprobar('corr-excepcion-estricta', ['scripts/a.mjs', 'docs/otro.md'], { ...opts, args: ['--estricto'] });
      assert.equal(e.status, 1);
      assert.match(e.stderr, /::error ::no se pudo verificar/);
    });

    it('rutas con caracteres no ASCII, espacios, comillas y saltos de línea generan aviso y salen neutralizadas', async () => {
      const baseSub = { 'docs/a.md': '---\nsources:\n  - scripts/sub\n---\n# Doc\n' };
      const nombres = ['scripts/sub/ñ.mjs', 'scripts/sub/con espacio.mjs', 'scripts/sub/comi"lla.mjs', 'scripts/sub/salto\n::error::pwned.mjs'];
      const r = await comprobar('corr-no-ascii', [...nombres, 'docs/otro.md'], { base: baseSub });
      assert.equal(r.status, 0, r.stderr);
      assert.match(r.stderr, /::warning file=docs\/a\.md::4 archivo\(s\)/);
      assert.match(r.stderr, /- scripts\/sub\/ñ\.mjs/);
      assert.match(r.stderr, /- scripts\/sub\/con espacio\.mjs/);
      assert.match(r.stderr, /salto\\n:\u200b:error/);
      assert.equal(r.stderr.split('\n').filter((l) => /^\s*::/.test(l) && !/^::warning file=/.test(l)).length, 0, r.stderr);
    });

    it('el chequeo heredado falla también con nombres no ASCII y acepta docs/specs con ellos', async () => {
      const a = await comprobar('heredado-ascii-no', ['scripts/ñ.mjs']);
      assert.equal(a.status, 1);
      assert.match(a.stderr, /Fallo de documentación/);
      assert.match(a.stderr, /- scripts\/ñ\.mjs/);
      const b = await comprobar('heredado-ok-no-ascii', ['scripts/ñ.mjs', 'docs/guía ñ.md']);
      assert.equal(b.status, 0, b.stderr);
    });
  });
  describe('capturas del manual (MSF-644)', () => {
    const pantalla = 'apps/web/src/pages/ventas/lista.tsx';

    it('avisa (exit 0) si una pantalla cambia sin rehacer capturas', async () => {
      const r = await comprobar('cap-aviso', [pantalla, 'docs/a.md']);
      assert.equal(r.status, 0, r.stderr);
      assert.match(r.stderr, /::warning ::1 pantalla\(s\) del panel cambiaron/);
      assert.match(r.stderr, /- apps\/web\/src\/pages\/ventas\/lista\.tsx/);
    });

    it('sin aviso si cambia una captura de docs/producto/img/', async () => {
      const r = await comprobar('cap-ok', [pantalla, 'docs/producto/img/ventas/01.png']);
      assert.equal(r.status, 0, r.stderr);
      assert.doesNotMatch(r.stderr, /pantalla\(s\)/);
    });

    it('sin aviso para tests, estilos o archivos que no son pantallas', async () => {
      const r = await comprobar('cap-no-pantalla', ['apps/web/src/pages/ventas/lista.test.tsx', 'apps/web/src/lib/x.ts', 'apps/web/src/pages/ventas/x.css', 'apps/web/src/pages/e2e/y.tsx', 'docs/a.md']);
      assert.equal(r.status, 0, r.stderr);
      assert.doesNotMatch(r.stderr, /pantalla\(s\)/);
    });

    it('una imagen que no es captura (otra carpeta o extensión) no cuenta', async () => {
      const r = await comprobar('cap-falsa', [pantalla, 'docs/otra/01.png', 'docs/producto/img/ventas/notas.md']);
      assert.equal(r.status, 0, r.stderr);
      assert.match(r.stderr, /pantalla\(s\)/);
    });

    it('nombres de pantalla hostiles no inyectan comandos de Actions (y no se filtran con espacios o unicode)', async () => {
      const malos = ['q%0A::add-mask::secret.tsx', 'x\n::error::pwned.tsx', 'con espacio ñ.tsx'];
      for (const estricto of [false, true]) {
        const r = await comprobar(`cap-inyeccion-${estricto}`, [...malos.map((m) => `apps/web/src/pages/v/${m}`), 'docs/a.md'], { args: estricto ? ['--capturas-estricto'] : [] });
        assert.equal(r.status, estricto ? 1 : 0, r.stderr);
        assert.match(r.stderr, /3 pantalla\(s\)/);
        assert.match(r.stderr, /- apps\/web\/src\/pages\/v\/con espacio ñ\.tsx/);
        // La única línea que empieza con `::` es la anotación del script.
        assert.equal(r.stderr.split('\n').filter((l) => /^\s*::/.test(l) && !/^::(warning|error) ::/.test(l)).length, 0, r.stderr);
        assert.match(r.stderr, /q%0A:\u200b:add-mask:\u200b:secret\.tsx/);
        assert.match(r.stderr, /x\\n:\u200b:error:\u200b:pwned\.tsx/);
      }
    });

    it('una captura en mayúsculas (.PNG) cuenta como rehecha', async () => {
      const r = await comprobar('cap-mayusculas', [pantalla, 'docs/producto/img/ventas/01.PNG']);
      assert.equal(r.status, 0, r.stderr);
      assert.doesNotMatch(r.stderr, /pantalla\(s\)/);
    });

    it('borrar una pantalla no exige rehacer capturas, y borrar una imagen no cuenta como rehacerla', async () => {
      const base = { [pantalla]: 'v0', 'docs/producto/img/ventas/01.png': 'img', 'docs/a.md': 'a' };
      const borrarPantalla = await comprobar('cap-borra-pantalla', { 'docs/a.md': 'a2' }, { base, antes: async (cwd) => { await rm(path.join(cwd, pantalla)); } });
      assert.equal(borrarPantalla.status, 0, borrarPantalla.stderr);
      assert.doesNotMatch(borrarPantalla.stderr, /pantalla\(s\)/);
      const borrarImagen = await comprobar('cap-borra-imagen', { [pantalla]: 'v1', 'docs/a.md': 'a2' }, { base, antes: async (cwd) => { await rm(path.join(cwd, 'docs/producto/img/ventas/01.png')); } });
      assert.equal(borrarImagen.status, 0, borrarImagen.stderr);
      assert.match(borrarImagen.stderr, /1 pantalla\(s\)/);
    });

    it('si falla el diff sin borrados avisa (exit 0) y vuelve a la lista completa', async () => {
      // Precarga que hace fallar solo `git diff --diff-filter=d` en este proceso.
      const precarga = path.join(dir, 'falla-diff-filtrado.mjs');
      await writeFile(precarga, [
        "import cp from 'node:child_process';",
        "import { syncBuiltinESMExports } from 'node:module';",
        'const original = cp.spawnSync;',
        "cp.spawnSync = (cmd, args, ...resto) => (args?.includes('--diff-filter=d') ? { status: 1, stdout: '', stderr: 'simulado' } : original(cmd, args, ...resto));",
        'syncBuiltinESMExports();',
      ].join('\n'));
      const r = await comprobar('cap-diff-falla', [pantalla, 'docs/a.md'], { nodeArgs: ['--import', precarga] });
      assert.equal(r.status, 0, r.stderr);
      assert.match(r.stderr, /::warning ::no se pudo calcular el diff sin borrados/);
      assert.match(r.stderr, /::warning ::1 pantalla\(s\)/);
    });

    it('modo estricto (variable o --capturas-estricto) falla con exit 1', async () => {
      const a = await comprobar('cap-estricto-env', [pantalla, 'docs/a.md'], { env: { CAPTURAS_MANUAL_ESTRICTO: '1' } });
      assert.equal(a.status, 1);
      assert.match(a.stderr, /::error ::1 pantalla/);
      const b = await comprobar('cap-estricto-flag', [pantalla, 'docs/a.md'], { args: ['--capturas-estricto'] });
      assert.equal(b.status, 1);
    });
  });
});
