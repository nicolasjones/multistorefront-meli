// Entrypoint del worker `exportar-organizacion` (workers/CONTRATO.md). Entrada: ORGANIZACION_ID,
// EJECUCION_ID, SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY y PG* del servidor. Sale con 0 (éxito),
// 78 (no reintentable) o 1 (falla técnica, el flow reintenta).
import { crearPuertos } from './infra.js';
import { ejecutarDesdeEntorno } from './exportar.js';
import { ejecutarVencimientoDesdeEntorno } from './vencimiento.js';

try {
  // MODO=vencimiento: solo purga los ZIP vencidos (flow diario exportar-organizacion-vencimiento); sin él, exporta.
  const salida =
    process.env.MODO === 'vencimiento'
      ? await ejecutarVencimientoDesdeEntorno(process.env)
      : await ejecutarDesdeEntorno(process.env, () => crearPuertos(process.env));
  if (salida.stderr) console.error(salida.stderr);
  process.exitCode = salida.codigo;
} catch (error) {
  // Registro central de errores (F-OPS-03): módulo opcional que copia el Dockerfile; sin ERRORES_DSN no hace nada.
  const errores = await import(new URL('./errores.mjs', import.meta.url).href).catch(() => null);
  await errores?.capturarError(error, { worker: 'exportar-organizacion' });
  // Sin el mensaje original: puede traer rutas o datos de conexión. El flow reintenta.
  console.error('FALLA_TECNICA:exportar-organizacion');
  process.exitCode = 1;
}
