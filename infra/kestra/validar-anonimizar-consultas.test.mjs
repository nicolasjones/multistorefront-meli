// Contrato estático del flow anonimizar-consultas (retención de consultas, lote 39): corre una vez por mes, invoca la función de
// anonimización con el rol de servicio de Kestra, avisa si falla, no escribe credenciales y no tiene salida a internet.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

const FLOW = 'infra/kestra/flows/anonimizar-consultas.yml';
const sinComentarios = (content) => content
  .split('\n')
  .filter((line) => !line.trim().startsWith('#'))
  .join('\n');
const leer = async () => sinComentarios(await readFile(FLOW, 'utf8'));

test('anonimizar-consultas tiene id, namespace y un trigger Schedule mensual', async () => {
  const content = await leer();
  assert.match(content, /^id: anonimizar-consultas$/m);
  assert.match(content, /^namespace: producto\.clientes$/m);
  assert.match(content, /type: io\.kestra\.plugin\.core\.trigger\.Schedule/);
  assert.match(content, /cron: "\d{1,2} \d{1,2} 1 \* \*"/, 'minuto y hora fijos, el día 1 de cada mes');
});

test('anonimizar-consultas invoca la función con el plazo de 24 meses y el rol de Kestra', async () => {
  const content = await leer();
  assert.match(content, /sql: select private\.anonimizar_consultas_antiguas\(CAST\(:meses AS integer\)\)/);
  assert.match(content, /meses: "\{\{ inputs\.meses \?\? 24 \}\}"/);
  assert.match(content, /username: kestra_orquestacion/);
  assert.doesNotMatch(content, /update\s+dominio\.consultas|delete\s+from/i, 'la base anonimiza; el flow no escribe SQL propio');
});

test('anonimizar-consultas vacía también la nota de los presupuestos de la tienda con el mismo plazo (MSF-944 US3)', async () => {
  const content = await leer();
  assert.match(content, /sql: select private\.vaciar_notas_presupuestos_tienda_antiguos\(CAST\(:meses AS integer\)\)/);
  assert.equal((content.match(/meses: "\{\{ inputs\.meses \?\? 24 \}\}"/g) ?? []).length, 2, 'las dos tareas usan el mismo plazo');
  assert.equal((content.match(/username: kestra_orquestacion/g) ?? []).length, 2);
  assert.doesNotMatch(content, /update\s+dominio\.presupuestos_tienda|delete\s+from/i);
});

test('anonimizar-consultas: si una retención falla la otra igual corre y el flow falla visible', async () => {
  const content = await leer();
  assert.match(content, /- id: anonimizar\n\s+allowFailure: true/);
  assert.match(content, /- id: fallar_si_alguna_fallo\n\s+type: io\.kestra\.plugin\.core\.execution\.Fail\n\s+condition: .*tasksWithState\('WARNING'\)/);
  assert.ok(content.indexOf('fallar_si_alguna_fallo') > content.indexOf('vaciar_notas_presupuestos'), 'la tarea Fail va al final');
  assert.match(content, /^description: .*presupuestos de la tienda/m);
  assert.match(content, /Meses de retención de AMBAS tareas/);
});

test('anonimizar-consultas advierte que cambiar los meses es solo para uso excepcional e irreversible', async () => {
  const content = await leer();
  assert.match(content, /SOLO PARA USO EXCEPCIONAL/);
  assert.match(content, /IRREVERSIBLE/);
});

test('anonimizar-consultas no escribe credenciales, falla visible y avisa', async () => {
  const content = await leer();
  assert.match(content, /password: "\{\{ envs\.kestra_orquestacion_db_password \}\}"/);
  assert.doesNotMatch(content, /password: "(?!\{\{)/, 'la contraseña no puede ir literal');
  assert.equal((content.match(/allowFailure/g) ?? []).length, 1, 'solo la primera retención tolera la falla; el flow la hace visible con la tarea Fail final');
  assert.match(content, /timeout: PT\d+M/);
  assert.match(content, /^errors:\n {2}- id: avisar_fallo[\s\S]*flowId: aviso-fallo-flujo/m);
  assert.doesNotMatch(content.slice(content.search(/^errors:/m)), /errorLogs\(\)/, 'el aviso no viaja el mensaje del error');
  assert.match(content, /^concurrency:\n {2}limit: 1\n {2}behavior: CANCEL/m);
});

test('anonimizar-consultas solo habla con la base: no hay salida a internet ni worker', async () => {
  const content = await leer();
  assert.doesNotMatch(content, /plugin\.core\.http|plugin\.scripts|plugin\.notifications|https?:\/\//, 'solo la tarea de base de datos');
  const egress = JSON.parse(await readFile('workers/egress-allowlists.json', 'utf8'));
  assert.ok(!JSON.stringify(egress).includes('anonimizar-consultas'), 'un flow solo-SQL no figura en la lista de egress de los workers');
});
