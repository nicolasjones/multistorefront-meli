// Prueba de supabase/verificacion/postgrest_errcodes.sh contra un PostgREST simulado: caso feliz (0), falla del servidor (1),
// sin JWT o sin variables (2), escape del JSON de login y que ningún secreto viaje en los argumentos ni salga por pantalla.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import http from 'node:http';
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
      vistos.push({ ruta: req.url, cuerpo, auth: req.headers.authorization ?? null });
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

function correr(env) {
  return new Promise((ok) => {
    const hijo = spawn('bash', [SCRIPT], { env: { PATH: process.env.PATH, ...env } });
    let salida = '';
    hijo.stdout.on('data', (d) => { salida += d; });
    hijo.stderr.on('data', (d) => { salida += d; });
    hijo.on('close', (codigo) => ok({ codigo, salida }));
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
