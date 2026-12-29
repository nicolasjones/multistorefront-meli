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
  assert.doesNotMatch(c, /exit "\$WORKER_RC"/, 'el script publica resultado y termina en 0: lo decide el flow');
});

test('si ningún servidor purga, o uno informa seguridad, el flow FALLA y avisa a soporte (N1)', async () => {
  const c = await leer('exportar-organizacion-vencimiento.yml');
  const ssh = /id: purgar_ssh[\s\S]*?(?=\n  - id: fallar_si_ninguno_purgo)/.exec(c)?.[0] ?? '';
  assert.ok(ssh, 'falta la tarea purgar_ssh');
  // El script publica un resultado por cada camino y la seguridad no queda como exit 64 silencioso.
  for (const r of ['OK', 'FALLO', 'SEGURIDAD']) assert.match(ssh, new RegExp(`emitir ${r}`), `falta emitir ${r}`);
  assert.match(ssh, /Red de egress no autorizada' >&2; emitir SEGURIDAD; exit 0/);
  assert.match(ssh, /imagen del worker debe ir por digest[^\n]*emitir SEGURIDAD; exit 0/);
  assert.doesNotMatch(ssh, /exit 64/);
  // El diseño prohíbe reintentar `purgar_ssh` (el reintento es el siguiente servidor y la corrida del día siguiente).
  assert.doesNotMatch(ssh, /^\s*retry:/m, 'purgar_ssh no lleva retry');
  const ninguno = /id: fallar_si_ninguno_purgo[\s\S]*?(?=\n  - id: fallar_si_egress|\nerrors:)/.exec(c)?.[0] ?? '';
  assert.match(ninguno, /type: io\.kestra\.plugin\.core\.execution\.Fail/);
  assert.match(ninguno, /resultado == \\"OK\\"/);
  assert.match(ninguno, /\) == 0/, 'falla cuando la cantidad de OK es 0');
  // Sin servidores que purgar no hay nada que fallar: sin esta guarda el flow alertaría en falso todos los días.
  assert.match(ninguno, /outputs\.elegir_servidores\.size \?\? 0\) > 0 and /, 'solo falla si hubo servidores a purgar');
  const seguridad = /id: fallar_si_egress_no_autorizado[\s\S]*?(?=\nerrors:)/.exec(c)?.[0] ?? '';
  assert.match(seguridad, /type: io\.kestra\.plugin\.core\.execution\.Fail/);
  assert.match(seguridad, /resultado == \\"SEGURIDAD\\"/);
  assert.match(seguridad, /\) > 0/, 'falla si CUALQUIER servidor informó seguridad');
  // Las tareas finales corren después del ForEach (nivel raíz) y `errors:` existe para avisar.
  assert.ok(c.indexOf('id: por_servidor') < c.indexOf('id: fallar_si_ninguno_purgo'));
  assert.match(c, /\nerrors:\n  - id: avisar_fallo/);
});

test('el comentario del flow explica que la purga corre en todos los servidores cada día (N3)', async () => {
  const c = await readFile('infra/kestra/flows/exportar-organizacion-vencimiento.yml', 'utf8');
  assert.match(c, /NO se corta al primer éxito/);
});

// Mismo patrón (resolver_conexion dentro de Sequential `procesar` en un ForEach) en los flows que despachan workers por organización.
for (const flow of [
  'exportar-organizacion.yml',
  'exportar-organizacion-vencimiento.yml',
  'exportar-comprobantes.yml',
  'comprobantes-documentos.yml',
  'historial-importador.yml',
  'importar-productos.yml',
]) {
  test(`${flow}: resolver_conexion lee la iteración del ForEach con parent.taskrun.value, no con taskrun.value`, async () => {
    const c = await leer(flow);
    // Dentro del Sequential `procesar` (hijo del ForEach) `taskrun.value` no existe en Kestra 1.3.35: la tarea fallaba con
    // «Unable to find `value`» apenas había una orden reclamada (corrida real en STG). Las tareas siguientes ya usan `parent.taskrun.value`.
    assert.doesNotMatch(c, /(?<!parent\.)taskrun\.value/, 'toda lectura de la iteración va por parent.taskrun.value');
    const bloque = /- id: resolver_conexion\n([\s\S]*?)\n\s{10}- id: /.exec(c)?.[1] ?? '';
    assert.match(bloque, /organizacion_id: "\{\{ fromJson\(parent\.taskrun\.value\)\.organizacion_id \}\}"/, 'el parámetro de resolver_conexion usa la iteración');
  });
}
