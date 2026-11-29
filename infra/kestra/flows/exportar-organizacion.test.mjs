// Contrato estático de los flows de la exportación total (MSF-817, lote 111): los topes de tiempo tienen que caber en el lease de
// la orden (3600 s), el vigilante tiene que cortar antes que SSH y existe un camino diario de vencimiento de ZIP.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

const sinComentarios = (c) => c.split('\n').filter((l) => !l.trim().startsWith('#')).join('\n');
const leer = async (f) => sinComentarios(await readFile(`infra/kestra/flows/${f}`, 'utf8'));
const minutos = (iso) => Number(/^PT(\d+)M$/.exec(iso)?.[1]);

test('lease, timeout de SSH y vigilante son coherentes (B3)', async () => {
  const c = await leer('exportar-organizacion.yml');
  const lease = Number(/reclamar_despachos_capacidad\('exportar-organizacion-', \d+, (\d+)\)/.exec(c)?.[1]);
  // QA #1249 (e): el lease corre desde el reclamo; no se reclama más de lo que corre en paralelo (si no, la orden gasta lease esperando turno).
  const reclamadas = Number(/reclamar_despachos_capacidad\('exportar-organizacion-', (\d+), \d+\)/.exec(c)?.[1]);
  const paralelo = Number(/concurrencyLimit: (\d+)/.exec(c)?.[1]);
  assert.ok(reclamadas <= paralelo, `se reclaman ${reclamadas} órdenes con concurrencyLimit ${paralelo}`);
  const timeoutMin = minutos(/id: despacho_ssh[\s\S]*?timeout: (PT\d+M)/.exec(c)?.[1]);
  const vigilanteSeg = Number(/\( sleep (\d+) && docker stop/.exec(c)?.[1]);
  assert.equal(lease, 3600);
  assert.ok(vigilanteSeg < timeoutMin * 60, 'el vigilante debe cortar antes que el timeout de SSH');
  assert.ok(vigilanteSeg >= 50 * 60, 'una exportación de hasta 50 min no puede fallar por el vigilante');
  // Un solo intento: dos intentos de este tamaño no caben en el lease y un segundo worker pisaría la misma exportación.
  const intentos = Number(/id: despacho_ssh[\s\S]*?maxAttempts: (\d+)/.exec(c)?.[1] ?? 1);
  assert.ok(intentos * timeoutMin * 60 + 120 < lease || intentos === 1, 'los intentos deben caber en el lease');
  assert.ok(timeoutMin * 60 + 60 < lease, 'timeout + reclamo y resolución deben caber en el lease de la orden');
});

test('el vigilante mata también su sleep (M7) y la falla técnica libera la orden', async () => {
  const c = await leer('exportar-organizacion.yml');
  assert.match(c, /pkill -P "\$VIGILANTE" 2>\/dev\/null \|\| true\n\s+kill "\$VIGILANTE"/);
  assert.match(c, /'liberar', 'FALLA_TECNICA_SANITIZADA', 60, 3\)/);
});

test('el vencimiento diario lanza el worker en MODO=vencimiento sin Postgres y con red de egress controlada (B2)', async () => {
  const c = await leer('exportar-organizacion-vencimiento.yml');
  assert.match(c, /cron: "15 4 \* \* \*"/);
  assert.match(c, /private\.organizaciones_servidor_vencimiento_exportacion\(\)/);
  assert.match(c, /-e MODO="vencimiento"/);
  assert.doesNotMatch(c, /--env PGHOST|--env PGPASSWORD/, 'la purga solo usa Storage');
  assert.match(c, /WORKER_NETWORK_ESPERADA="worker-egress-historial-ventas"/);
  assert.match(c, /--cap-drop=ALL/);
  assert.match(c, /--read-only/);
  assert.match(c, /@sha256:/, 'exige imagen inmutable');
});

test('el vencimiento no puede quedar bloqueado por un cuelgue: vigilante, limpieza del contenedor previo y varios servidores (QA #1249 M2)', async () => {
  const c = await leer('exportar-organizacion-vencimiento.yml');
  const timeoutMin = minutos(/id: purgar_ssh[\s\S]*?timeout: (PT\d+M)/.exec(c)?.[1]);
  const vigilanteSeg = Number(/\( sleep (\d+) && docker stop/.exec(c)?.[1]);
  assert.ok(vigilanteSeg > 0 && vigilanteSeg < timeoutMin * 60, 'el vigilante corta antes que el timeout de SSH');
  assert.match(c, /docker rm -f "\$CONTENEDOR" >\/dev\/null 2>&1 \|\| true/, 'se elimina el contenedor colgado de un intento anterior');
  assert.ok(c.indexOf('docker rm -f') < c.indexOf('docker run'), 'la limpieza va antes del run');
  assert.match(c, /pkill -P "\$VIGILANTE"/);
  assert.match(c, /type: io\.kestra\.plugin\.core\.flow\.ForEach/, 'prueba más de un servidor');
  assert.match(c, /allowFailure: true/);
  assert.match(c, /exit "\$WORKER_RC"/);
});
