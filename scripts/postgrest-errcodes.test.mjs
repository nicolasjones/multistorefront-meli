// Prueba de supabase/verificacion/postgrest_errcodes.sh contra un PostgREST simulado: caso feliz (0), falla del servidor (1),
// sin JWT o sin variables (2), escape del JSON de login y que ningún secreto viaje en los argumentos ni salga por pantalla.
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';

const SCRIPT = new URL('../supabase/verificacion/postgrest_errcodes.sh', import.meta.url).pathname;
const PASSWORD = 'p\\"w$x\'secreta';
const EMAIL = 'a"b@example.com';

function servidor(modo) {
  const vistos = [];
  const srv = http.createServer((req, res) => {
    let cuerpo = '';
    req.on('data', (c) => { cuerpo += c; });
    req.on('end', () => {
      vistos.push({ ruta: req.url, cuerpo, auth: req.headers.authorization ?? null, curlrc: req.headers['x-curlrc'] ?? null });
      const json = (estado, obj) => { res.writeHead(estado, { 'content-type': 'application/json' }); res.end(JSON.stringify(obj)); };
      if (req.url.startsWith('/auth/')) return modo === 'sin-token' ? json(400, { error: 'x' }) : json(200, { access_token: 'jwt.secreto.firmado' });
      const fn = req.url.split('/').pop();
      if (modo === '500') return json(500, { code: 'XX000', message: 'boom' });
      if (fn === 'exportar_clientes') return json(412, { code: 'PT412', message: 'm' });
      if (fn === 'registrar_cobro') return json(409, { code: 'PT409', message: 'm' });
      return json(404, { code: 'PT404', message: 'm' });
    });
  });
  return new Promise((ok) => srv.listen(0, '127.0.0.1', () => ok({ srv, vistos, url: `http://127.0.0.1:${srv.address().port}` })));
}

// Corre el script con un `curl` intermedio que registra los argumentos (para comprobar que ningún secreto viaja en argv) y con el
// directorio de trabajo y TMPDIR vacíos (para comprobar que ningún secreto se escribe a disco).
function correr(env, { aislado = false, bashArgs = [], home = null } = {}) {
  const dir = aislado ? fs.mkdtempSync(path.join(os.tmpdir(), 'pgrst-')) : null;
  let PATH = process.env.PATH;
  if (dir) {
    const real = execFileSync('sh', ['-c', 'command -v curl'], { encoding: 'utf8' }).trim();
    const shim = path.join(dir, 'bin');
    fs.mkdirSync(shim);
    fs.writeFileSync(path.join(shim, 'curl'), `#!/bin/sh\nprintf '%s\\n' "$@" >> "${dir}/argv.log"\nexec "${real}" "$@"\n`, { mode: 0o755 });
    PATH = `${shim}:${PATH}`;
  }
  return new Promise((ok) => {
    const hijo = spawn('bash', [...bashArgs, SCRIPT], { env: { PATH, ...(home ? { HOME: home } : {}), ...(dir ? { TMPDIR: dir } : {}), ...env }, cwd: dir ?? undefined });
    let salida = '';
    hijo.stdout.on('data', (d) => { salida += d; });
    hijo.stderr.on('data', (d) => { salida += d; });
    hijo.on('close', (codigo) => ok({ codigo, salida, dir }));
  });
}

const base = (url) => ({ SUPABASE_URL: url, SUPABASE_ANON_KEY: 'anon', TEST_USER_EMAIL: EMAIL, TEST_USER_PASSWORD: PASSWORD });

test('caso feliz: sale 0, escapa el JSON de login, manda el JWT como Bearer y no imprime secretos', async () => {
  const { srv, vistos, url } = await servidor('ok');
  try {
    const r = await correr({ ...base(url), TEST_COMPROBANTE_BORRADOR_ID: '11111111-1111-1111-1111-111111111111' });
    assert.equal(r.codigo, 0, r.salida);
    assert.match(r.salida, /Resumen: 5 ok, 0 fallos, 0 omitidos/);
    assert.deepEqual(JSON.parse(vistos[0].cuerpo), { email: EMAIL, password: PASSWORD }, 'el login es JSON válido con el escape de `\\` y `"`');
    assert.ok(vistos.slice(1).every((v) => v.auth === 'Bearer jwt.secreto.firmado'));
    assert.ok(!r.salida.includes(PASSWORD) && !r.salida.includes('jwt.secreto.firmado'), 'ningún secreto por pantalla');
  } finally { srv.close(); }
});

test('sin TEST_COMPROBANTE_BORRADOR_ID el caso 409 se omite y no es fallo', async () => {
  const { srv, url } = await servidor('ok');
  try {
    const r = await correr(base(url));
    assert.equal(r.codigo, 0, r.salida);
    assert.match(r.salida, /OMITIDO\s+PT409/);
  } finally { srv.close(); }
});

test('una respuesta inesperada (500) hace salir con 1 y cuenta todos los casos', async () => {
  const { srv, url } = await servidor('500');
  try {
    const r = await correr(base(url));
    assert.equal(r.codigo, 1, r.salida);
    assert.match(r.salida, /4 fallos/);
  } finally { srv.close(); }
});

test('sin JWT o sin variables obligatorias sale con 2', async () => {
  const { srv, url } = await servidor('sin-token');
  try {
    const sinToken = await correr(base(url));
    assert.equal(sinToken.codigo, 2, sinToken.salida);
    assert.ok(!sinToken.salida.includes(PASSWORD));
    const sinVars = await correr({ SUPABASE_URL: url });
    assert.equal(sinVars.codigo, 2, sinVars.salida);
    assert.match(sinVars.salida, /Falta la variable obligatoria SUPABASE_ANON_KEY/);
  } finally { srv.close(); }
});

const SECRETOS_RAROS = { email: 'ñandú+ü@例え.jp', password: 'línea1\nlínea2\r\ttab ✓ "comillas" \\barra \'simple\' $x `y`' };

test('el correo y la contraseña con saltos de línea, tabulaciones, unicode, comillas y barras llegan intactos (JSON escapado)', async () => {
  const { srv, vistos, url } = await servidor('ok');
  try {
    const r = await correr({ ...base(url), TEST_USER_EMAIL: SECRETOS_RAROS.email, TEST_USER_PASSWORD: SECRETOS_RAROS.password });
    assert.equal(r.codigo, 0, r.salida);
    assert.deepEqual(JSON.parse(vistos[0].cuerpo), { email: SECRETOS_RAROS.email, password: SECRETOS_RAROS.password });
    assert.ok(!/línea1|\$x/.test(r.salida), 'la contraseña no sale por pantalla');
  } finally { srv.close(); }
});

test('ningún secreto viaja en los argumentos de curl ni se escribe a disco ni sale por pantalla', async () => {
  const { srv, url } = await servidor('ok');
  try {
    const r = await correr({ ...base(url), TEST_USER_EMAIL: SECRETOS_RAROS.email, TEST_USER_PASSWORD: SECRETOS_RAROS.password }, { aislado: true });
    assert.equal(r.codigo, 0, r.salida);
    const argv = fs.readFileSync(path.join(r.dir, 'argv.log'), 'utf8');
    for (const secreto of ['jwt.secreto.firmado', 'línea1', 'ñandú', '$x', 'anon']) {
      assert.ok(!argv.includes(secreto), `argv no debe contener «${secreto}»`);
      assert.ok(!r.salida.includes(secreto), `la salida no debe contener «${secreto}»`);
    }
    assert.ok(argv.split('\n').filter(Boolean).every((a) => ['-q', '--config', '-'].includes(a)), 'solo `-q --config -` en argv');
    assert.ok(argv.split('\n').filter(Boolean)[0] === '-q', 'curl -q es el primer argumento: no lee ~/.curlrc');
    const archivos = fs.readdirSync(r.dir).filter((f) => f !== 'bin' && f !== 'argv.log');
    assert.deepEqual(archivos, [], 'el script no escribe archivos (ni temporales)');
  } finally { srv.close(); }
});

test('saltos de línea en un valor que va tal cual al archivo de configuración de curl (URL, clave anon, ids) salen con 2 sin pedir nada', async () => {
  const { srv, vistos, url } = await servidor('ok');
  try {
    for (const [variable, valor] of [['SUPABASE_ANON_KEY', 'anon\nheader = "X: y"'], ['TEST_COMPROBANTE_BORRADOR_ID', '1111\r\n2222'], ['SUPABASE_URL', `${url}\n`], ['SUPABASE_URL', `${url}\t`], ['SUPABASE_ANON_KEY', 'anon\u0001'], ['SUPABASE_ANON_KEY', 'anon\u007f']]) {
      const r = await correr({ ...base(url), [variable]: valor });
      assert.equal(r.codigo, 2, `${variable}: ${r.salida}`);
      assert.match(r.salida, /no puede contener saltos de línea ni caracteres de control/);
    }
    assert.equal(vistos.length, 0, 'no se hizo ningún pedido');
  } finally { srv.close(); }
});

test('un carácter de control que no se puede escapar en la contraseña sale con 2 sin pedir nada', async () => {
  const { srv, vistos, url } = await servidor('ok');
  try {
    const r = await correr({ ...base(url), TEST_USER_PASSWORD: 'abc\u0001def' });
    assert.equal(r.codigo, 2, r.salida);
    assert.match(r.salida, /carácter de control/);
    assert.equal(vistos.length, 0);
  } finally { srv.close(); }
});

test('`bash -x` no muestra ningún secreto (la traza se apaga primero), ni siquiera con BASH_XTRACEFD, SHELLOPTS o un PS4 que expande variables', async () => {
  const { srv, url } = await servidor('ok');
  try {
    const env = { ...base(url), TEST_COMPROBANTE_BORRADOR_ID: '11111111-1111-1111-1111-111111111111' };
    for (const extra of [{}, { PS4: '+ ${TEST_USER_PASSWORD} ${SUPABASE_ANON_KEY} ' }, { SHELLOPTS: 'xtrace' }]) {
      const r = await correr({ ...env, ...extra }, { bashArgs: ['-x'] });
      assert.equal(r.codigo, 0, r.salida);
      for (const secreto of [PASSWORD, 'jwt.secreto.firmado', 'anon']) assert.ok(!r.salida.includes(secreto), `bash -x no debe mostrar «${secreto}» (${JSON.stringify(extra)})`);
    }
  } finally { srv.close(); }
});

test('curl no lee el ~/.curlrc del operador (-q)', async () => {
  const { srv, vistos, url } = await servidor('ok');
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'home-'));
  fs.writeFileSync(path.join(home, '.curlrc'), 'header = "X-Curlrc: filtrado"\n');
  try {
    const r = await correr(base(url), { home });
    assert.equal(r.codigo, 0, r.salida);
    assert.ok(vistos.length > 0 && vistos.every((v) => v.curlrc === null), 'ningún pedido lleva lo que dice ~/.curlrc');
  } finally { srv.close(); }
});
