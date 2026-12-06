// Vencimiento de los ZIP de exportación (MSF-817) y listado paginado del bucket privado. Separado de `infra.ts` para
// probar la lógica real (fechas, filtros, paginación) con un `fetch` simulado, sin Storage.
export const PAGINA_LISTADO = 1000;
export const BUCKET_EXPORTACIONES = 'exportaciones-organizacion';
/** Tope por llamada a Storage: un Storage colgado no puede dejar vivo al worker (ni bloquear el flow diario). */
export const TIMEOUT_STORAGE_MS = 60_000;
const BORRADO_POR_LLAMADA = 1000;

export interface ObjetoStorage {
  name: string;
  id: string | null;
  created_at?: string;
}

export interface ConfigStorage {
  baseUrl: string;
  clave: string;
  bucket: string;
  /** Tamaño de página del listado (por defecto 1000, el tope de Storage); se baja solo en pruebas. */
  pagina?: number;
  fetchFn?: typeof fetch;
}

const cabeceras = (c: ConfigStorage) => ({ apikey: c.clave, Authorization: `Bearer ${c.clave}`, 'Content-Type': 'application/json' });

/** Lista TODO el contenido de un prefijo paginando con `offset` y orden estable por nombre (sin tope silencioso). */
export async function listarTodo(c: ConfigStorage, prefix: string): Promise<ObjetoStorage[]> {
  const pagina = c.pagina ?? PAGINA_LISTADO;
  const llamar = c.fetchFn ?? fetch;
  const todos: ObjetoStorage[] = [];
  for (let offset = 0; ; offset += pagina) {
    const r = await llamar(`${c.baseUrl}/storage/v1/object/list/${c.bucket}`, {
      method: 'POST',
      headers: cabeceras(c),
      body: JSON.stringify({ prefix, limit: pagina, offset, sortBy: { column: 'name', order: 'asc' } }),
      signal: AbortSignal.timeout(TIMEOUT_STORAGE_MS),
    });
    if (!r.ok) throw new Error(`LISTADO_FALLIDO:${r.status}`);
    const objetos = (await r.json()) as ObjetoStorage[];
    todos.push(...objetos);
    if (objetos.length < pagina) return todos;
  }
}

/** Borra rutas por tandas (Storage acepta muchas por llamada, pero se acota el cuerpo). */
export async function borrarRutas(c: ConfigStorage, rutas: string[]): Promise<void> {
  const llamar = c.fetchFn ?? fetch;
  for (let i = 0; i < rutas.length; i += BORRADO_POR_LLAMADA) {
    const r = await llamar(`${c.baseUrl}/storage/v1/object/${c.bucket}`, {
      method: 'DELETE',
      headers: cabeceras(c),
      body: JSON.stringify({ prefixes: rutas.slice(i, i + BORRADO_POR_LLAMADA) }),
      signal: AbortSignal.timeout(TIMEOUT_STORAGE_MS),
    });
    if (!r.ok) throw new Error(`BORRADO_FALLIDO:${r.status}`);
  }
}

/**
 * Borra todo `*.zip` creado hace más de `maxEdadMs` en cualquier carpeta de organización. Recorre todas las carpetas de la raíz
 * (una por organización, `id` nulo) y todas las páginas de cada una. Un objeto sin fecha válida NO se borra (NaN < límite es falso). Devuelve cuántos borró.
 */
export async function purgarVencidos(
  c: ConfigStorage,
  maxEdadMs: number,
  ahora: number = Date.now(),
  alSinFecha?: (ruta: string) => void,
): Promise<number> {
  const limite = ahora - maxEdadMs;
  const vencidos: string[] = [];
  for (const carpeta of (await listarTodo(c, '')).filter((o) => o.id === null)) {
    for (const o of await listarTodo(c, carpeta.name)) {
      const creado = o.created_at ? Date.parse(o.created_at) : Number.NaN;
      // Decisión (C+S 4): un ZIP sin fecha válida NO se borra (no se puede probar que venció) pero se avisa para que no quede invisible.
      if (o.name.endsWith('.zip') && Number.isNaN(creado)) alSinFecha?.(`${carpeta.name}/${o.name}`);
      if (o.name.endsWith('.zip') && creado < limite) vencidos.push(`${carpeta.name}/${o.name}`);
    }
  }
  await borrarRutas(c, vencidos);
  return vencidos.length;
}

export const VIGENCIA_ZIP_MS = 7 * 24 * 60 * 60 * 1000;

/**
 * Camino periódico (`MODO=vencimiento`): purga los ZIP vencidos sin exportar nada ni abrir Postgres. Lo lanza el flow
 * `exportar-organizacion-vencimiento` una vez por día, así «ningún ZIP supera 7 días» no depende de que alguien exporte.
 * Salida: 0 éxito; 78 configuración inválida (no reintentable); 1 falla técnica (el flow reintenta).
 */
export async function ejecutarVencimientoDesdeEntorno(
  env: Record<string, string | undefined>,
  fetchFn?: typeof fetch,
  ahora?: number,
): Promise<{ codigo: number; stderr?: string; borrados?: number; sinFecha?: number }> {
  if (!env.SUPABASE_URL || !env.SUPABASE_SERVICE_ROLE_KEY) return { codigo: 78, stderr: 'CONFIGURACION_INVALIDA:vencimiento' };
  const c: ConfigStorage = {
    baseUrl: env.SUPABASE_URL.replace(/\/+$/, ''),
    clave: env.SUPABASE_SERVICE_ROLE_KEY,
    bucket: BUCKET_EXPORTACIONES,
    fetchFn,
  };
  try {
    let sinFecha = 0;
    const borrados = await purgarVencidos(c, VIGENCIA_ZIP_MS, ahora, () => { sinFecha++; });
    if (sinFecha > 0) console.log(JSON.stringify({ etapa: 'vencimiento', estado: 'aviso', mensaje: `${sinFecha} ZIP sin fecha válida no se purgan` }));
    return { codigo: 0, borrados, sinFecha };
  } catch (error) {
    // Un timeout o corte de red (AbortError/TypeError) sale como falla técnica sin detalle; el flow reintenta.
    // Solo el código (LISTADO_FALLIDO:503, BORRADO_FALLIDO:500): nunca URL ni cabeceras.
    const motivo = /^[A-Z_]+:\d+$/.test((error as Error).message) ? (error as Error).message : 'FALLA_TECNICA';
    return { codigo: 1, stderr: `${motivo}:vencimiento` };
  }
}
