// Prueba la compuerta de merge con un `gh` simulado (no toca GitHub). El simulado sirve JSON crudo y aplica el filtro
// `--jq` con jq real, así que el filtro de autor, la primera línea exacta y las rutas de archivos se ejecutan de verdad.
// Además exige `--paginate` en los listados y registra los argumentos de `gh pr merge`. Requiere bash y jq.
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { chmodSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { instalarGh } from './comandos-falsos.mjs'

const SCRIPT = fileURLToPath(new URL('./merge-con-revisiones.sh', import.meta.url))
const SHA = 'abcdef0123456789abcdef0123456789abcdef01'
const CORTO = SHA.slice(0, 12)
const dir = mkdtempSync(join(tmpdir(), 'gh-falso-'))
after(() => rmSync(dir, { recursive: true, force: true }))

instalarGh(dir)

const CHECKS_OK = 'validacion\tpass\n'
const aprobacion = (rev, extra = {}) => ({ author_association: 'OWNER', body: `REVISIÓN ${rev} · APROBADO · SHA: ${CORTO}\n\nDetalle…`, ...extra })
// --solo-docs se exime de QA y código, no de seguridad.
const SOLO_SEG = [aprobacion('SEGURIDAD')]
const COMENTARIOS_OK = ['QA', 'CÓDIGO', 'SEGURIDAD'].map((r) => aprobacion(r))
const archivo = (filename, extra = {}) => ({ filename, status: 'modified', ...extra })
const pr = (extra = {}) => ({ state: 'OPEN', headRefOid: SHA, headRefName: 'epic/MSF-13-pruebas', baseRefName: 'dokploy', mergeStateStatus: 'CLEAN', isDraft: false, changedFiles: 1, ...extra })
// Carpetas de specs/ y archivos de la carpeta de la épica, como los devuelve la API de contenidos.
const SPECS_OK = [{ name: 'MSF-13-pruebas', type: 'dir' }, { name: 'MSF-1-otra', type: 'dir' }, { name: 'README.md', type: 'file' }]
const archivosSpec = (...nombres) => nombres.map((name) => ({ name, type: 'file', size: 400 }))
const SPEC_COMPLETA = archivosSpec('spec.md', 'plan.md', 'tasks.md', 'research.md')

function correr(args, { prExtra = {}, archivos = [archivo('docs/x.md')], comentarios = COMENTARIOS_OK, specs = SPECS_OK, archivosEpica = SPEC_COMPLETA, env = {} } = {}) {
  const log = join(dir, `merge-${Math.random()}.log`)
  // Los fixtures van en archivos: una variable de entorno no puede pasar de ~128 KB.
  const archivoArchivos = join(dir, `archivos-${Math.random()}.json`)
  const archivoComentarios = join(dir, `comentarios-${Math.random()}.json`)
  const registroContenidos = join(dir, `contenidos-${Math.random()}.log`)
  writeFileSync(archivoArchivos, JSON.stringify(archivos))
  writeFileSync(archivoComentarios, JSON.stringify(comentarios))
  const r = spawnSync('bash', [SCRIPT, ...args], {
    encoding: 'utf8',
    env: {
      ...process.env,
      PATH: `${dir}:${process.env.PATH}`,
      FAKE_PR: JSON.stringify(pr({ changedFiles: archivos.length, ...prExtra })),
      FAKE_CHECKS: CHECKS_OK,
      FAKE_FILES_JSON: archivoArchivos,
      FAKE_COMMENTS_JSON: archivoComentarios,
      FAKE_TASKS: '',
      FAKE_SPECS_DIRS: JSON.stringify(specs),
      FAKE_SPEC_FILES: JSON.stringify(archivosEpica),
      FAKE_LOG: log,
      FAKE_CONTENTS_LOG: registroContenidos,
      ...env,
    },
  })
  return { ...r, merge: existsSync(log) ? readFileSync(log, 'utf8') : null, contenidos: existsSync(registroContenidos) ? readFileSync(registroContenidos, 'utf8').trim().split('\n') : [] }
}

test('con tres revisiones exactas de un OWNER sobre el SHA vigente, checks en verde y PR limpio, mergea con merge commit y --match-head-commit', () => {
  const r = correr(['13'])
  assert.equal(r.status, 0, r.stdout + r.stderr)
  assert.ok(r.merge, 'pidió el merge')
  assert.match(r.merge, /--merge\b/)
  assert.doesNotMatch(r.merge, /--squash|--rebase/)
  assert.match(r.merge, new RegExp(`--match-head-commit ${SHA}`))
})

test('sin revisiones no mergea y dice cuáles faltan', () => {
  const r = correr(['13'], { comentarios: [] })
  assert.equal(r.status, 1)
  assert.equal(r.merge, null)
  for (const rev of ['QA', 'CÓDIGO', 'SEGURIDAD']) assert.match(r.stdout, new RegExp(`revisión ${rev}`))
})

test('un comentario de alguien sin permisos (NONE, CONTRIBUTOR, FIRST_TIME_CONTRIBUTOR) no cuenta', () => {
  for (const asoc of ['NONE', 'CONTRIBUTOR', 'FIRST_TIME_CONTRIBUTOR', 'FIRST_TIMER']) {
    const falsos = ['QA', 'CÓDIGO', 'SEGURIDAD'].map((r) => aprobacion(r, { author_association: asoc }))
    assert.equal(correr(['13'], { comentarios: falsos }).merge, null, asoc)
  }
  // Basta con que una de las tres la haya escrito alguien sin permisos.
  const mezcla = [aprobacion('QA'), aprobacion('CÓDIGO'), aprobacion('SEGURIDAD', { author_association: 'NONE' })]
  assert.equal(correr(['13'], { comentarios: mezcla }).merge, null)
  for (const asoc of ['MEMBER', 'COLLABORATOR']) {
    const buenos = ['QA', 'CÓDIGO', 'SEGURIDAD'].map((r) => aprobacion(r, { author_association: asoc }))
    assert.ok(correr(['13'], { comentarios: buenos }).merge, asoc)
  }
})

test('un comentario de aprobación editado después de creado no cuenta', () => {
  const creado = '2026-12-20T10:00:00Z'
  const sinEditar = ['QA', 'CÓDIGO', 'SEGURIDAD'].map((r) => aprobacion(r, { created_at: creado, updated_at: creado }))
  assert.ok(correr(['13'], { comentarios: sinEditar }).merge, 'sin editar vale')
  for (const rev of ['QA', 'CÓDIGO', 'SEGURIDAD']) {
    const editado = ['QA', 'CÓDIGO', 'SEGURIDAD'].map((r) => aprobacion(r, r === rev ? { created_at: creado, updated_at: '2026-12-20T11:00:00Z' } : { created_at: creado, updated_at: creado }))
    assert.equal(correr(['13'], { comentarios: editado }).merge, null, rev)
  }
})

test('la aprobación debe ser la PRIMERA línea y exacta: una cita, un SHA viejo o un «con reservas» no cuentan', () => {
  const con = (cuerpo) => ['QA', 'CÓDIGO', 'SEGURIDAD'].map((r) => ({ author_association: 'OWNER', body: cuerpo(r) }))
  assert.equal(correr(['13'], { comentarios: con((r) => `Re: lo anterior\nREVISIÓN ${r} · APROBADO · SHA: ${CORTO}`) }).merge, null, 'segunda línea')
  assert.equal(correr(['13'], { comentarios: con((r) => `> REVISIÓN ${r} · APROBADO · SHA: ${CORTO}\nno`) }).merge, null, 'cita')
  assert.equal(correr(['13'], { comentarios: con((r) => `REVISIÓN ${r} · APROBADO · SHA: 000000000000`) }).merge, null, 'otro SHA')
  assert.equal(correr(['13'], { comentarios: con((r) => `REVISIÓN ${r} · APROBADO con reservas · SHA: ${CORTO}`) }).merge, null, 'con reservas')
  assert.equal(correr(['13'], { comentarios: con((r) => `REVISIÓN ${r} · APROBADO · SHA: ${CORTO}x`) }).merge, null, 'texto extra en la línea')
  assert.ok(correr(['13'], { comentarios: con((r) => `REVISIÓN ${r} · APROBADO · SHA: ${CORTO}\r\ndetalle`) }).merge, 'con CRLF sí cuenta')
})

test('rechaza un número de PR que no son solo dígitos y una opción desconocida', () => {
  assert.equal(correr(['--web']).status, 2)
  assert.equal(correr(['13abc']).status, 2)
  assert.equal(correr(['13', '--forzar']).status, 2)
})

test('no mergea un PR en borrador (aunque lo demás esté en verde) ni si GitHub no informa isDraft', () => {
  const r = correr(['13'], { prExtra: { isDraft: true } })
  assert.equal(r.merge, null)
  assert.match(r.stdout, /borrador/)
  assert.equal(correr(['13'], { prExtra: { isDraft: null } }).merge, null)
})

test('no mergea si falta un check, si el PR no está limpio o si apunta a otra rama', () => {
  assert.equal(correr(['13'], { env: { FAKE_CHECKS: 'application\tpass\ndatabase\tfail\ninfrastructure\tpass\ne2e\tpass\n' } }).merge, null)
  assert.equal(correr(['13'], { prExtra: { mergeStateStatus: 'BLOCKED' } }).merge, null)
  const r = correr(['13'], { prExtra: { baseRefName: 'main' } })
  assert.equal(r.merge, null)
  assert.match(r.stdout, /apunta a 'main'/)
})

test('CHECKS_REQUERIDOS vacío no deja la compuerta sin checks', () => {
  const r = correr(['13'], { env: { CHECKS_REQUERIDOS: ' ', FAKE_CHECKS: '' } })
  assert.equal(r.status, 2)
  assert.equal(r.merge, null)
})

test('ninguna tarea suelta: un tasks.md tocado con casillas abiertas (también sangradas o con * o +) bloquea; borrado no; ilegible sí', () => {
  const tareas = [archivo('specs/MSF-1-x/tasks.md')]
  for (const abierta of ['- [ ] T002 b', '  - [ ] T002 b', '* [ ] T002 b', '+ [ ] T002 b']) {
    assert.equal(correr(['13'], { archivos: tareas, env: { FAKE_TASKS: `- [x] T001 a\n${abierta}\n` } }).merge, null, abierta)
  }
  assert.ok(correr(['13'], { archivos: tareas, env: { FAKE_TASKS: '- [x] T001 a\n' } }).merge)
  const ilegible = correr(['13'], { archivos: tareas, env: { FAKE_TASKS_FALLA_EN: 'MSF-1-x' } })
  assert.equal(ilegible.merge, null)
  assert.match(ilegible.stdout, /no pude leer/)
  // Un PR que borra un tasks.md no se bloquea por «no poder leerlo».
  assert.ok(correr(['13'], { archivos: [archivo('specs/MSF-1-x/tasks.md', { status: 'removed' })], env: { FAKE_TASKS_FALLA_EN: 'MSF-1-x' } }).merge)
})

test('--solo-docs solo admite docs/**/*.md y specs/**/*.md; CLAUDE.md, scripts, .github y renombrados quedan fuera', () => {
  const ok = correr(['13', '--solo-docs'], { archivos: [archivo('docs/a.md'), archivo('specs/MSF-1/tasks.md')], comentarios: SOLO_SEG, env: { FAKE_TASKS: '- [x] T1\n' } })
  assert.ok(ok.merge, ok.stdout)
  for (const malo of ['CLAUDE.md', 'AGENTS.md', '.claude/skills/x/SKILL.md', '.specify/memory/constitution.md', 'scripts/x.sh', 'docs/x.sh', '.github/workflows/v.yml', 'README.md']) {
    const r = correr(['13', '--solo-docs'], { archivos: [archivo('docs/a.md'), archivo(malo)], comentarios: SOLO_SEG })
    assert.equal(r.merge, null, malo)
  }
  // Renombrado desde código a docs: la API trae el nombre anterior.
  const renombrado = correr(['13', '--solo-docs'], { archivos: [archivo('docs/x.md', { status: 'renamed', previous_filename: 'scripts/x.sh' })], comentarios: SOLO_SEG })
  assert.equal(renombrado.merge, null)
})

test('si no puede listar los archivos, o la lista no es confiable (cuenta distinta o 3000 o más), no mergea', () => {
  assert.equal(correr(['13'], { env: { FAKE_FILES_FALLA: '1' } }).status, 2)
  const distinta = correr(['13'], { prExtra: { changedFiles: 5 } })
  assert.equal(distinta.status, 2)
  assert.equal(distinta.merge, null)
  const tope = correr(['13'], { prExtra: { changedFiles: 3000 } })
  assert.equal(tope.status, 2)
  assert.equal(tope.merge, null)
})

test('un tasks.md en una carpeta con acento o espacio también se revisa (no falla abierto)', () => {
  for (const ruta of ['specs/MSF-150-configuración/tasks.md', 'specs/MSF 150 x/tasks.md']) {
    const tareas = [archivo(ruta)]
    assert.equal(correr(['13'], { archivos: tareas, env: { FAKE_TASKS: '- [ ] T001 abierta\n' } }).merge, null, ruta)
    assert.ok(correr(['13'], { archivos: tareas, env: { FAKE_TASKS: '- [x] T001 hecha\n' } }).merge, ruta)
  }
})

test('un PR cerrado o ya mergeado no se mergea', () => {
  for (const estado of ['CLOSED', 'MERGED']) {
    const r = correr(['13'], { prExtra: { state: estado } })
    assert.equal(r.merge, null, estado)
    assert.equal(r.status, 1)
  }
})

test('con 3000 archivos listados y changedFiles=3000 (el tope de la API) tampoco se confía en la lista', () => {
  const muchos = Array.from({ length: 3000 }, (_, i) => archivo(`docs/f${i}.md`))
  const r = correr(['13', '--solo-docs'], { archivos: muchos, comentarios: SOLO_SEG })
  assert.equal(r.merge, null)
  assert.equal(r.status, 2)
  const casi = correr(['13', '--solo-docs'], { archivos: muchos.slice(0, 2999), comentarios: SOLO_SEG })
  assert.ok(casi.merge, 'con 2999 sí se puede confiar')
})

test('--solo-docs: la ruta debe empezar en docs/ o specs/ (apps/x/docs/a.md no vale)', () => {
  assert.equal(correr(['13', '--solo-docs'], { archivos: [archivo('apps/x/docs/a.md')], comentarios: SOLO_SEG }).merge, null)
  assert.equal(correr(['13', '--solo-docs'], { archivos: [archivo('otro/specs/a.md')], comentarios: SOLO_SEG }).merge, null)
})

test('la ruta de tasks.md se codifica por segmento y se pide en el commit del PR (?ref=SHA), no en la rama por defecto', () => {
  const r = correr(['13'], { archivos: [archivo('specs/MSF-150-configuración/tasks.md')], env: { FAKE_TASKS: '- [x] T001 hecha\n' } })
  assert.ok(r.contenidos.includes(`repos/nicolasjones/multistorefront-meli/contents/specs/MSF-150-configuraci%C3%B3n/tasks.md?ref=${SHA}`))
  const espacio = correr(['13'], { archivos: [archivo('specs/MSF 150 x/tasks.md')], env: { FAKE_TASKS: '- [x] T001 hecha\n' } })
  assert.ok(espacio.contenidos.some((c) => /specs\/MSF%20150%20x\/tasks\.md\?ref=/.test(c)))
})

test('solo un check en «pass» cuenta: pending, skipping, cancel, fail o ausente bloquean', () => {
  for (const estado of ['pending', 'skipping', 'cancel', 'fail', '']) {
    const checks = `application\t${estado}\ndatabase\tpass\ninfrastructure\tpass\ne2e\tpass\n`
    assert.equal(correr(['13'], { env: { FAKE_CHECKS: checks } }).merge, null, estado || '(vacío)')
  }
  assert.equal(correr(['13'], { env: { FAKE_CHECKS: 'database\tpass\ninfrastructure\tpass\ne2e\tpass\n' } }).merge, null, 'application ausente')
})

test('las casillas abiertas de GFM se detectan en todas sus variantes (varios espacios, lista ordenada, cita, tabulador)', () => {
  const tareas = [archivo('specs/MSF-1-x/tasks.md')]
  for (const abierta of ['-   [ ] T1', '1. [ ] T1', '2) [ ] T1', '-\t[ ] T1', '> - [ ] T1', '- [ ]T1', '* [ ] T1']) {
    assert.equal(correr(['13'], { archivos: tareas, env: { FAKE_TASKS: `- [x] hecha\n${abierta}\n` } }).merge, null, JSON.stringify(abierta))
  }
  for (const cerrada of ['- [x] T1', '- [X] T1', '1. [x] T1', 'texto con [ ] en medio de una frase']) {
    assert.ok(correr(['13'], { archivos: tareas, env: { FAKE_TASKS: `${cerrada}\n` } }).merge, JSON.stringify(cerrada))
  }
})

test('--solo-docs NO exime del CI, del PR limpio, de la rama base ni de las tareas sueltas', () => {
  const docs = { archivos: [archivo('docs/a.md')], comentarios: SOLO_SEG }
  assert.ok(correr(['13', '--solo-docs'], docs).merge, 'base: el caso feliz sí mergea')
  assert.equal(correr(['13', '--solo-docs'], { ...docs, env: { FAKE_CHECKS: 'application\tfail\ndatabase\tpass\ninfrastructure\tpass\ne2e\tpass\n' } }).merge, null, 'un check rojo')
  assert.equal(correr(['13', '--solo-docs'], { ...docs, prExtra: { mergeStateStatus: 'BLOCKED' } }).merge, null, 'PR no limpio')
  assert.equal(correr(['13', '--solo-docs'], { ...docs, prExtra: { isDraft: true } }).merge, null, 'PR en borrador')
  assert.equal(correr(['13', '--solo-docs'], { ...docs, prExtra: { baseRefName: 'main' } }).merge, null, 'otra rama base')
  assert.equal(correr(['13', '--solo-docs'], { archivos: [archivo('specs/MSF-1/tasks.md')], comentarios: SOLO_SEG, env: { FAKE_TASKS: '- [ ] T1 abierta\n' } }).merge, null, 'tarea suelta')
})

test('--solo-docs: más rutas que no valen (scripts/x.md, .github/x.md, CLAUDE.md anidado, docs/a.md.sh)', () => {
  for (const malo of ['scripts/x.md', '.github/x.md', 'docs/CLAUDE.md.sh', 'docs/a.md.sh', '.claude/x.md', 'apps/web/README.md']) {
    assert.equal(correr(['13', '--solo-docs'], { archivos: [archivo(malo)], comentarios: SOLO_SEG }).merge, null, malo)
  }
})

test('las casillas abiertas dentro de listas anidadas (1. - [ ], - - [ ]) también se detectan', () => {
  const tareas = [archivo('specs/MSF-1-x/tasks.md')]
  for (const abierta of ['1. - [ ] T1', '- - [ ] T1', '> 1. * [ ] T1']) {
    assert.equal(correr(['13'], { archivos: tareas, env: { FAKE_TASKS: `${abierta}\n` } }).merge, null, abierta)
  }
})

// --- nunca se avanza sin spec, plan y tasks ---------------------------------------------------------------------

test('con spec, plan y tasks de la épica de la rama, mergea (los demás archivos de Spec Kit son opcionales)', () => {
  assert.equal(correr(['13'], { archivosEpica: archivosSpec('spec.md', 'plan.md', 'tasks.md') }).status, 0)
})

for (const falta of ['spec.md', 'plan.md', 'tasks.md']) {
  test(`SC-001: sin ${falta} no mergea y nombra el archivo que falta`, () => {
    const r = correr(['13'], { archivosEpica: SPEC_COMPLETA.filter((a) => a.name !== falta) })
    assert.equal(r.status, 1)
    assert.equal(r.merge, null)
    assert.match(r.stdout, new RegExp(`specs/MSF-13-pruebas/${falta.replace('.', '\\.')}`))
  })
}

test('un spec, plan o tasks vacío no cuenta', () => {
  const r = correr(['13'], { archivosEpica: SPEC_COMPLETA.map((a) => (a.name === 'plan.md' ? { ...a, size: 0 } : a)) })
  assert.equal(r.status, 1)
  assert.match(r.stdout, /plan\.md/)
})

test('sin la carpeta specs/MSF-N-* de la épica no mergea; la épica 1 no se confunde con la 13', () => {
  const sinCarpeta = correr(['13'], { specs: [{ name: 'MSF-1-otra', type: 'dir' }] })
  assert.equal(sinCarpeta.status, 1)
  assert.match(sinCarpeta.stdout, /specs\/MSF-13-/)
  const prefijo = correr(['13'], { specs: [{ name: 'MSF-130-otra', type: 'dir' }] })
  assert.equal(prefijo.status, 1)
  assert.match(prefijo.stdout, /la carpeta specs\/MSF-13-/)
})

test('una rama que no es epic/MSF-N-<slug> ni de cambio menor (fix|chore|docs|feat|refactor|test|ci/<slug>) no mergea', () => {
  for (const rama of ['main', 'dokploy', 'feature/MSF-sin-numero', 'epic/MSF-13', 'epic/x-MSF-13-y', 'fork/epic/MSF-13-x', 'x/epic/MSF-13-y']) {
    const r = correr(['13'], { prExtra: { headRefName: rama } })
    assert.equal(r.status, 1, rama)
    assert.equal(r.merge, null)
    assert.match(r.stdout, /epic\/MSF-N-/)
  }
})

test('cambio menor: una rama fix|chore|docs|feat|refactor|test|ci/<slug> mergea sin carpeta de spec, pero con las tres revisiones', () => {
  for (const rama of ['fix/bug-MSF-808', 'chore/reglas-de-idioma', 'docs/x', 'feat/y', 'refactor/z', 'test/t', 'ci/c']) {
    const r = correr(['13'], { prExtra: { headRefName: rama }, specs: [] })
    assert.equal(r.status, 0, rama + r.stdout)
    assert.ok(r.merge, rama)
  }
  const sin = correr(['13'], { prExtra: { headRefName: 'fix/bug-MSF-808' }, specs: [], comentarios: [] })
  assert.equal(sin.status, 1)
  assert.equal(sin.merge, null)
})

test('el control también rige en --solo-docs (un PR de cierre lleva el MSF-N de su épica)', () => {
  const docs = [archivo('docs/x.md')]
  assert.equal(correr(['13', '--solo-docs'], { archivos: docs }).status, 0)
  const sin = correr(['13', '--solo-docs'], { archivos: docs, archivosEpica: archivosSpec('spec.md', 'tasks.md') })
  assert.equal(sin.status, 1)
  assert.match(sin.stdout, /plan\.md/)
})

test('si no puede listar specs/ o la carpeta de la épica, falla cerrado y dice cuál no pudo', () => {
  const general = correr(['13'], { env: { FAKE_SPECS_FALLA: '1' } })
  assert.equal(general.status, 1)
  assert.equal(general.merge, null)
  assert.match(general.stdout, /no pude listar specs\/ en/)
  const carpeta = correr(['13'], { env: { FAKE_SPECS_FALLA_CARPETA: '1' } })
  assert.equal(carpeta.status, 1)
  assert.equal(carpeta.merge, null)
  assert.match(carpeta.stdout, /no pude listar specs\/MSF-13-pruebas\//)
})

test('no existe ninguna opción para saltear el control', () => {
  for (const opcion of ['--sin-spec', '--forzar', '--skip-specs']) {
    const o = correr(['13', opcion])
    assert.equal(o.status, 2, opcion)
    assert.equal(o.merge, null)
  }
})

test('la carpeta de la épica se pide codificada (tildes y espacios) y un enlace simbólico no cuenta como archivo', () => {
  const specs = [{ name: 'MSF-13-ñandú es', type: 'dir' }]
  const ok = correr(['13'], { specs })
  assert.equal(ok.status, 0, ok.stdout)
  assert.ok(ok.contenidos.some((c) => c.includes('contents/specs/MSF-13-%C3%B1and%C3%BA%20es?ref=')), ok.contenidos.join('\n'))
  const enlace = SPEC_COMPLETA.map((a) => (a.name === 'plan.md' ? { ...a, type: 'symlink' } : a))
  assert.equal(correr(['13'], { archivosEpica: enlace }).status, 1)
})

test('ramas con varios MSF-N, con ceros a la izquierda y tamaños no numéricos', () => {
  // Con varios números, rige el de epic/MSF-N-: el primero.
  assert.equal(correr(['13'], { prExtra: { headRefName: 'epic/MSF-13-y-MSF-99' } }).status, 0)
  assert.equal(correr(['13'], { prExtra: { headRefName: 'epic/MSF-99-y-MSF-13' } }).status, 1)
  // MSF-013 es MSF-13, en la rama y en la carpeta.
  assert.equal(correr(['13'], { prExtra: { headRefName: 'epic/MSF-013-con-ceros' } }).status, 0)
  assert.equal(correr(['13'], { specs: [{ name: 'MSF-013-con-ceros', type: 'dir' }] }).status, 0)
  // Un tamaño que no es un número no cuenta.
  const raro = SPEC_COMPLETA.map((a) => (a.name === 'tasks.md' ? { ...a, size: 'x' } : a))
  assert.equal(correr(['13'], { archivosEpica: raro }).status, 1)
})

test('ninguna tarea suelta también en el tasks.md de la épica, aunque el PR no lo toque', () => {
  const r = correr(['13'], { env: { FAKE_TASKS: '- [x] T001 a\n- [ ] T002 b\n' } })
  assert.equal(r.status, 1)
  assert.equal(r.merge, null)
  assert.match(r.stdout, /specs\/MSF-13-pruebas\/tasks\.md tiene 1 tarea/)
})

test('el mínimo es de 200 bytes: 1, 5 y 199 no cuentan; exactamente 200 sí', () => {
  const conTamanio = (n) => SPEC_COMPLETA.map((a) => (a.name === 'spec.md' ? { ...a, size: n } : a))
  for (const chico of [1, 5, 199]) {
    const r = correr(['13'], { archivosEpica: conTamanio(chico) })
    assert.equal(r.status, 1, `${chico} bytes`)
    assert.match(r.stdout, /spec\.md/)
  }
  assert.equal(correr(['13'], { archivosEpica: conTamanio(200) }).status, 0)
})

test('el check validacion es el requerido por defecto (ausente, pendiente, rojo o salteado no mergea; en verde sí)', () => {
  for (const validacion of ['', 'validacion\tpending\n', 'validacion\tfail\n', 'validacion\tskipping\n']) {
    const r = correr(['13'], { env: { FAKE_CHECKS: 'application\tpass\ndatabase\tpass\ninfrastructure\tpass\ne2e\tpass\n' + validacion } })
    assert.equal(r.merge, null, validacion || 'validacion ausente aunque los demás estén en verde')
    assert.match(r.stdout, /validacion en verde/)
  }
  assert.notEqual(correr(['13'], { env: { FAKE_CHECKS: 'validacion\tpass\n' } }).merge, null)
})

test('no mergea un PR atrasado respecto de su base: hay que traer la base y volver a probar ', () => {
  const atrasado = correr(['13'], { env: { FAKE_ATRASADO: '3' } })
  assert.equal(atrasado.merge, null)
  assert.equal(atrasado.status, 1)
  assert.match(atrasado.stdout, /atrasado 3 commit\(s\) respecto de dokploy/)
  assert.ok(correr(['13'], { env: { FAKE_ATRASADO: '0' } }).merge, 'al día: mergea')
  assert.equal(correr(['13'], { env: { FAKE_COMPARE_FALLA: '1' } }).merge, null, 'si no se puede comparar, no mergea')
})

test('una lista de CHECKS_REQUERIDOS sin validacion no se admite (ni mergea con validacion rojo)', () => {
  for (const lista of ['application', 'application database e2e', 'e2e']) {
    const r = correr(['13'], { env: { CHECKS_REQUERIDOS: lista, FAKE_CHECKS: 'application\tpass\ndatabase\tpass\ne2e\tpass\nvalidacion\tfail\n' } })
    assert.equal(r.merge, null, lista)
    assert.equal(r.status, 2, lista)
    assert.match(r.stdout + r.stderr, /validacion/, lista)
  }
  assert.notEqual(correr(['13'], { env: { CHECKS_REQUERIDOS: 'application validacion', FAKE_CHECKS: 'application\tpass\nvalidacion\tpass\n' } }).merge, null)
})

test('--solo-docs exige la revisión de seguridad aunque se exima de QA y código', () => {
  const docs = [archivo('docs/x.md')]
  const soloSeg = [aprobacion('SEGURIDAD')]
  assert.equal(correr(['13', '--solo-docs'], { archivos: docs, comentarios: soloSeg }).status, 0)
  const sin = correr(['13', '--solo-docs'], { archivos: docs, comentarios: [aprobacion('QA'), aprobacion('CÓDIGO')] })
  assert.equal(sin.status, 1)
  assert.equal(sin.merge, null)
  assert.match(sin.stdout, /revisión SEGURIDAD/)
  assert.doesNotMatch(sin.stdout, /revisión QA|revisión CÓDIGO/)
})

test('--solo-docs rechaza un .md que es un enlace simbólico y falla cerrado si no puede leer el tipo', () => {
  const docs = [archivo('docs/x.md')]
  const enlace = correr(['13', '--solo-docs'], { archivos: docs, env: { FAKE_TIPO: 'symlink' } })
  assert.equal(enlace.status, 1)
  assert.equal(enlace.merge, null)
  assert.match(enlace.stdout, /enlaces simbólicos/)
  const ilegible = correr(['13', '--solo-docs'], { archivos: docs, env: { FAKE_TIPO_FALLA: '1' } })
  assert.equal(ilegible.status, 1)
  assert.equal(ilegible.merge, null)
})
