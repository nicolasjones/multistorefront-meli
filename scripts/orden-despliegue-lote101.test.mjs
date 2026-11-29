// Lote 111 (B5 de QA sobre el PR #1234): panel, worker y base del lote 101 se despliegan JUNTOS. Esta prueba estática comprueba
// en el repo que las llamadas del worker y del panel coinciden con las firmas de las migraciones; si alguien cambia un lado sin el
// otro, falla. El orden de despliegue por ambiente está en docs/exportacion-total.md («Orden de despliegue de la promoción»).
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

const leer = (ruta) => readFile(ruta, 'utf8');
const MIG_KEYSET = 'supabase/migrations/20270516000100_exportacion_total_lista_blanca_y_keyset.sql';
const MIG_TODAS = 'supabase/migrations/20270516000200_marcar_notificaciones_parametro_explicito.sql';

test('el worker llama a filas_exportacion_total con la firma keyset de la migración 20270516000100', async () => {
  const migracion = await leer(MIG_KEYSET);
  const firma = /create or replace function private\.filas_exportacion_total\(\s*p_ejecucion_id uuid, p_esquema text, p_tabla text, p_despues jsonb, p_limite integer\)/;
  assert.match(migracion, firma, 'la migración cambió la firma: actualizar el worker y este chequeo juntos');
  assert.match(migracion, /drop function if exists private\.filas_exportacion_total\(uuid, text, text, integer, integer\)/, 'la firma con offset ya no existe');
  const infra = await leer('workers/exportar-organizacion/src/infra.ts');
  assert.match(infra, /private\.filas_exportacion_total\(\$1::uuid, \$2::text, \$3::text, \$4::jsonb, \$5::int\)/, 'el worker debe pasar (ejecución, esquema, tabla, despues jsonb, límite)');
  assert.doesNotMatch(infra, /offset/i, 'el worker ya no pagina por offset en las filas de la exportación');
});

test('el panel envía p_todas = true para «Marcar todas» y la migración 20270516000200 lo exige', async () => {
  const migracion = await leer(MIG_TODAS);
  assert.match(migracion, /marcar_notificaciones_leidas\(p_ids uuid\[\] default null, p_todas boolean default false\)/);
  assert.match(migracion, /PARAMETRO_REQUERIDO/);
  const panel = await leer('apps/web/src/components/navegacion/CampanitaNotificaciones.tsx');
  assert.match(panel, /ids === null \? \{ p_ids: null, p_todas: true \} : \{ p_ids: ids \}/, 'el panel nuevo debe enviar p_todas explícito');
});

test('la doc del orden de despliegue nombra ambas migraciones y los tres componentes', async () => {
  const doc = await leer('docs/exportacion-total.md');
  const seccion = doc.slice(doc.indexOf('## Orden de despliegue de la promoción'));
  assert.ok(seccion.length > 100, 'falta la sección de orden de despliegue');
  for (const dato of ['20270516000100', '20270516000200', 'panel', 'worker', 'base']) assert.ok(seccion.includes(dato), `la sección no menciona ${dato}`);
});
