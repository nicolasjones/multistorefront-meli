// Limpieza de etiquetas de señal en ítems ya entregados (MSF-906, hallazgo H08).
//
// En `Review In DEV` / `Finalizada` las etiquetas de trabajo en curso (`escalado`, `🔴`, `flagged`, `ci-rojo`,
// `espera-dependencia`, `sindrome-*`, ...) no significan nada y el watchdog puede tomarlas como trabajo pendiente.
// Por defecto es SOLO LECTURA (simulacro): lista qué se quitaría. Con `--aplicar` hace `PATCH /issues/<id>` con
// `labelIds` = las etiquetas actuales menos las de señal (no toca columna, asignación ni otras etiquetas).
// Reversión: con `--aplicar` se imprime, ANTES de cada PATCH, el ítem con sus `labelIds` anteriores (un corte a mitad no
// pierde el rastro): revertir es `PATCH /issues/<id>` con esos `labelIds`. Los lee del tablero un instante antes: si
// alguien cambió etiquetas en el medio, el último que escribe gana.
//
// Uso: node scripts/limpiar-senales-tracker.mjs [--proyecto MSF] [--aplicar] [--detalle] [--permitir-otra-api] [--permitir-http-local (solo junto con --permitir-otra-api)]
// Salida: 0 sin pendientes (o aplicado), 1 simulacro con ítems por limpiar, 2 error.
import { fileURLToPath } from 'node:url';
import { COLUMNAS_ENTREGADAS, pedir, resolverApi, validarProyecto } from './verificar-tracker-vs-repo.mjs';

export const ETIQUETAS_SENAL = ['escalado', '🔴', 'flagged', 'ci-rojo', 'espera-dependencia', 'escala-humano', 'espera-fase', 'sin-evidencia'];
export const PREFIJO_SENAL = 'sindrome-';

export function esSenal(nombre) {
  return ETIQUETAS_SENAL.includes(nombre) || String(nombre).startsWith(PREFIJO_SENAL);
}

/** Ítems entregados con etiquetas de señal: `{id, identifier, columna, quitar, conservar, antes}`. */
export function planificar({ issues, columns, labels }) {
  const columna = new Map(columns.map((c) => [c.id, c.name]));
  const etiqueta = new Map(labels.map((l) => [l.id, l.name]));
  const plan = [];
  for (const i of issues) {
    if (!COLUMNAS_ENTREGADAS.includes(columna.get(i.columnId))) continue;
    // El id se interpola en la ruta del PATCH: solo enteros (una respuesta manipulada no redirige la escritura).
    if (!Number.isSafeInteger(i.id)) continue;
    const antes = i.labelIds ?? [];
    const quitar = antes.filter((id) => esSenal(etiqueta.get(id)));
    if (!quitar.length) continue;
    plan.push({ id: i.id, identifier: i.identifier, n: i.sequenceNumber, columna: columna.get(i.columnId), quitar: quitar.map((id) => etiqueta.get(id)), conservar: antes.filter((id) => !quitar.includes(id)), antes });
  }
  return plan.sort((a, b) => a.n - b.n);
}

export function formatear(plan, { detalle = false, aplicado = false } = {}) {
  const l = [`Ítems entregados con etiquetas de señal: ${plan.length}`];
  for (const p of plan) l.push(`  - ${p.identifier} [${p.columna}] ${aplicado ? 'quitadas' : 'quitaría'}: ${p.quitar.join(', ')}${detalle ? ` (labelIds antes: ${JSON.stringify(p.antes)})` : ''}`);
  return l.join('\n');
}

async function modificar(api, ruta, clave, cuerpo) {
  const r = await fetch(`${api}${ruta}`, { method: 'PATCH', headers: { 'x-api-key': clave, 'content-type': 'application/json' }, body: JSON.stringify(cuerpo), redirect: 'error', signal: AbortSignal.timeout(15000) });
  if (!r.ok) throw new Error(`El tracker respondió ${r.status} en PATCH ${ruta}`);
}

export async function principal(args, env = process.env) {
  const clave = env.ITSAPLAN_API_KEY;
  if (!clave) { console.error('Falta ITSAPLAN_API_KEY en el entorno.'); return 2; }
  const api = resolverApi({ valor: env.ITSAPLAN_API_URL, args });
  const i = args.indexOf('--proyecto');
  const proyecto = validarProyecto(i >= 0 && args[i + 1] ? args[i + 1] : 'MSF');
  const [board, meta] = await Promise.all([pedir(api, `/projects/${encodeURIComponent(proyecto)}/issues/board`, clave), pedir(api, `/projects/${encodeURIComponent(proyecto)}`, clave)]);
  const issues = board.issues ?? board;
  if (!Array.isArray(issues) || !issues.length || !Array.isArray(meta.columns) || !Array.isArray(meta.labels)) { console.error('Lectura del tracker vacía o con forma inesperada.'); return 2; }
  const plan = planificar({ issues, columns: meta.columns, labels: meta.labels });
  const aplicar = args.includes('--aplicar');
  if (aplicar) {
    for (const p of plan) {
      console.log(`${p.identifier} [${p.columna}] quita: ${p.quitar.join(', ')} (labelIds antes: ${JSON.stringify(p.antes)})`);
      await modificar(api, `/issues/${p.id}`, clave, { labelIds: p.conservar });
    }
  }
  console.log(formatear(plan, { detalle: args.includes('--detalle'), aplicado: aplicar }));
  return plan.length && !aplicar ? 1 : 0;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  principal(process.argv.slice(2)).then((c) => process.exit(c), (e) => { console.error(`Error: ${e.message}`); process.exit(2); });
}
