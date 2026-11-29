import { describe, expect, it, vi } from 'vitest';
import { neutralizarFormula } from '../src/csv.js';
import { BUCKET_EXPORTACIONES, borrarRutas, ejecutarVencimientoDesdeEntorno, listarTodo, purgarVencidos, TIMEOUT_STORAGE_MS, VIGENCIA_ZIP_MS, type ConfigStorage } from '../src/vencimiento.js';

const DIA = 24 * 60 * 60 * 1000;
const AHORA = Date.parse('2027-05-25T12:00:00Z');
const hace = (ms: number) => new Date(AHORA - ms).toISOString();

type Arbol = Record<string, { name: string; id: string | null; created_at?: string }[]>;

/** Storage simulado: respeta prefix, limit y offset del listado y registra los borrados. */
function storageSimulado(arbol: Arbol, opciones: { falloListado?: number; falloBorrado?: number } = {}) {
  const borrados: string[][] = [];
  const listados: { prefix: string; limit: number; offset: number }[] = [];
  const fetchFn = (async (url: string, init: RequestInit) => {
    const cuerpo = JSON.parse(String(init.body));
    if (init.method === 'DELETE') {
      if (opciones.falloBorrado) return new Response('{}', { status: opciones.falloBorrado });
      borrados.push(cuerpo.prefixes);
      return new Response('[]', { status: 200 });
    }
    if (opciones.falloListado) return new Response('{}', { status: opciones.falloListado });
    listados.push({ prefix: cuerpo.prefix, limit: cuerpo.limit, offset: cuerpo.offset });
    const todos = cuerpo.prefix === '' ? Object.keys(arbol).map((name) => ({ name, id: null })) : (arbol[cuerpo.prefix] ?? []);
    return new Response(JSON.stringify(todos.slice(cuerpo.offset, cuerpo.offset + cuerpo.limit)), { status: 200 });
  }) as unknown as typeof fetch;
  const config: ConfigStorage = { baseUrl: 'http://storage', clave: 'k', bucket: 'exportaciones-organizacion', fetchFn };
  return { config, borrados, listados };
}

describe('purgarVencidos: vencimiento de los ZIP (MSF-817)', () => {
  const arbol = (): Arbol => ({
    'org-a': [
      { name: 'viejo.zip', id: 'x', created_at: hace(8 * DIA) },
      { name: 'reciente.zip', id: 'y', created_at: hace(1 * DIA) },
    ],
    'org-b': [
      { name: 'otro-viejo.zip', id: 'z', created_at: hace(30 * DIA) },
      { name: 'notas.txt', id: 'w', created_at: hace(30 * DIA) },
      { name: 'sin-fecha.zip', id: 'v' },
      { name: 'fecha-rota.zip', id: 'u', created_at: 'ayer' },
    ],
  });

  it('borra solo los .zip con más de 7 días y conserva recientes, otros formatos y objetos sin fecha válida', async () => {
    const s = storageSimulado(arbol());
    expect(await purgarVencidos(s.config, VIGENCIA_ZIP_MS, AHORA)).toBe(2);
    expect(s.borrados.flat().sort()).toEqual(['org-a/viejo.zip', 'org-b/otro-viejo.zip']);
  });

  it('el borde exacto de 7 días NO vence (solo lo estrictamente anterior al límite)', async () => {
    const s = storageSimulado({ 'org-a': [{ name: 'justo.zip', id: 'x', created_at: hace(VIGENCIA_ZIP_MS) }] });
    expect(await purgarVencidos(s.config, VIGENCIA_ZIP_MS, AHORA)).toBe(0);
    expect(s.borrados).toEqual([]);
  });

  it('un ZIP de hace 6 días 23 h se conserva y uno de hace 7 días 1 s se borra', async () => {
    const s = storageSimulado({
      'org-a': [
        { name: 'casi.zip', id: 'x', created_at: hace(VIGENCIA_ZIP_MS - 3_600_000) },
        { name: 'paso.zip', id: 'y', created_at: hace(VIGENCIA_ZIP_MS + 1000) },
      ],
    });
    await purgarVencidos(s.config, VIGENCIA_ZIP_MS, AHORA);
    expect(s.borrados.flat()).toEqual(['org-a/paso.zip']);
  });

  it('sin vencidos no llama a borrar', async () => {
    const s = storageSimulado({ 'org-a': [{ name: 'a.zip', id: 'x', created_at: hace(DIA) }] });
    expect(await purgarVencidos(s.config, VIGENCIA_ZIP_MS, AHORA)).toBe(0);
    expect(s.borrados).toEqual([]);
  });

  it('pagina el listado: con más organizaciones que la página, todas se purgan (sin tope silencioso de 1000)', async () => {
    const grande: Arbol = {};
    for (let i = 0; i < 25; i++) grande[`org-${String(i).padStart(2, '0')}`] = [{ name: 'e.zip', id: `i${i}`, created_at: hace(9 * DIA) }];
    const s = storageSimulado(grande);
    s.config.pagina = 10;
    expect(await purgarVencidos(s.config, VIGENCIA_ZIP_MS, AHORA)).toBe(25);
    expect(s.borrados.flat()).toContain('org-24/e.zip');
    // La raíz se pidió en 3 páginas (10 + 10 + 5), con offset creciente.
    expect(s.listados.filter((l) => l.prefix === '').map((l) => l.offset)).toEqual([0, 10, 20]);
  });

  it('pagina también dentro de una carpeta', async () => {
    const muchos = Array.from({ length: 23 }, (_, i) => ({ name: `a${i}.zip`, id: `i${i}`, created_at: hace(9 * DIA) }));
    const s = storageSimulado({ 'org-a': muchos });
    s.config.pagina = 10;
    expect(await purgarVencidos(s.config, VIGENCIA_ZIP_MS, AHORA)).toBe(23);
  });

  it('un listado o borrado fallido propaga el código sin URL', async () => {
    await expect(purgarVencidos(storageSimulado(arbol(), { falloListado: 503 }).config, VIGENCIA_ZIP_MS, AHORA)).rejects.toThrow('LISTADO_FALLIDO:503');
    await expect(purgarVencidos(storageSimulado(arbol(), { falloBorrado: 500 }).config, VIGENCIA_ZIP_MS, AHORA)).rejects.toThrow('BORRADO_FALLIDO:500');
  });

  it('listarTodo pide orden estable por nombre', async () => {
    const pedidos: unknown[] = [];
    const fetchFn = (async (_u: string, init: RequestInit) => {
      pedidos.push(JSON.parse(String(init.body)));
      return new Response('[]', { status: 200 });
    }) as unknown as typeof fetch;
    await listarTodo({ baseUrl: 'http://s', clave: 'k', bucket: 'b', fetchFn }, 'org');
    expect(pedidos[0]).toMatchObject({ prefix: 'org', limit: 1000, offset: 0, sortBy: { column: 'name', order: 'asc' } });
  });
});

describe('vigencia de 7 días fijada (QA #1249)', () => {
  it('la constante vale exactamente 7 días', () => expect(VIGENCIA_ZIP_MS).toBe(7 * 24 * 60 * 60 * 1000));
  const env = { SUPABASE_URL: 'http://storage', SUPABASE_SERVICE_ROLE_KEY: 'k' };
  const con = (ms: number) => storageSimulado({ 'org-a': [{ name: 'x.zip', id: 'i', created_at: hace(ms) }] });
  it('por el camino real del modo vencimiento: 6 d 23 h se conserva, 7 d + 1 s se borra', async () => {
    const reciente = con(6 * DIA + 23 * 3_600_000);
    expect((await ejecutarVencimientoDesdeEntorno(env, reciente.config.fetchFn, AHORA)).borrados).toBe(0);
    const viejo = con(7 * DIA + 1000);
    expect((await ejecutarVencimientoDesdeEntorno(env, viejo.config.fetchFn, AHORA)).borrados).toBe(1);
  });
  it('2 días y 8 días: la regla no es ni más corta ni más larga que 7', async () => {
    expect((await ejecutarVencimientoDesdeEntorno(env, con(2 * DIA).config.fetchFn, AHORA)).borrados).toBe(0);
    expect((await ejecutarVencimientoDesdeEntorno(env, con(8 * DIA).config.fetchFn, AHORA)).borrados).toBe(1);
  });
});

describe('llamadas a Storage: bucket, credenciales, troceo y timeout', () => {
  it('usa el bucket privado de exportaciones, apikey y Bearer, y un timeout por llamada', async () => {
    expect(BUCKET_EXPORTACIONES).toBe('exportaciones-organizacion');
    const visto: { url: string; init: RequestInit }[] = [];
    const fetchFn = (async (url: string, init: RequestInit) => {
      visto.push({ url, init });
      return new Response('[]', { status: 200 });
    }) as unknown as typeof fetch;
    const c: ConfigStorage = { baseUrl: 'http://s', clave: 'clave-x', bucket: BUCKET_EXPORTACIONES, fetchFn };
    await listarTodo(c, 'org');
    await borrarRutas(c, ['org/a.zip']);
    expect(visto[0].url).toBe('http://s/storage/v1/object/list/exportaciones-organizacion');
    expect(visto[1].url).toBe('http://s/storage/v1/object/exportaciones-organizacion');
    for (const v of visto) {
      expect(v.init.headers).toMatchObject({ apikey: 'clave-x', Authorization: 'Bearer clave-x' });
      expect(v.init.signal).toBeInstanceOf(AbortSignal);
    }
    expect(TIMEOUT_STORAGE_MS).toBeGreaterThan(0);
    expect(TIMEOUT_STORAGE_MS).toBeLessThanOrEqual(120_000);
  });
  it('trocea el borrado en tandas de 1000 rutas', async () => {
    const tandas: number[] = [];
    const fetchFn = (async (_u: string, init: RequestInit) => {
      tandas.push(JSON.parse(String(init.body)).prefixes.length);
      return new Response('[]', { status: 200 });
    }) as unknown as typeof fetch;
    await borrarRutas({ baseUrl: 'http://s', clave: 'k', bucket: 'b', fetchFn }, Array.from({ length: 2500 }, (_, i) => `o/${i}.zip`));
    expect(tandas).toEqual([1000, 1000, 500]);
  });
  it('un Storage colgado se corta por timeout y sale como falla técnica (1), no cuelga al worker', async () => {
    const colgado = ((_u: string, init: RequestInit) =>
      new Promise((_res, rej) => {
        const cortar = () => rej(new DOMException('timeout', 'TimeoutError'));
        if (init.signal?.aborted) cortar();
        else init.signal?.addEventListener('abort', cortar);
      })) as unknown as typeof fetch;
    const t = vi.spyOn(AbortSignal, 'timeout').mockImplementation(() => AbortSignal.abort());
    const r = await ejecutarVencimientoDesdeEntorno({ SUPABASE_URL: 'http://s', SUPABASE_SERVICE_ROLE_KEY: 'k' }, colgado, AHORA);
    t.mockRestore();
    expect(r.codigo).toBe(1);
    expect(r.stderr).toBe('FALLA_TECNICA:vencimiento');
  });
  it('un ZIP sin fecha válida no se borra y se cuenta como aviso', async () => {
    const s = storageSimulado({ 'org-a': [{ name: 'a.zip', id: 'i' }, { name: 'b.zip', id: 'j', created_at: 'rota' }] });
    const r = await ejecutarVencimientoDesdeEntorno({ SUPABASE_URL: 'http://s', SUPABASE_SERVICE_ROLE_KEY: 'k' }, s.config.fetchFn, AHORA);
    expect(r).toMatchObject({ codigo: 0, borrados: 0, sinFecha: 2 });
  });
});

describe('camino periódico MODO=vencimiento', () => {
  const env = { SUPABASE_URL: 'http://storage/', SUPABASE_SERVICE_ROLE_KEY: 'k' };
  it('sin configuración sale 78 (no reintentable) y no toca la red', async () => {
    const r = await ejecutarVencimientoDesdeEntorno({});
    expect(r).toEqual({ codigo: 78, stderr: 'CONFIGURACION_INVALIDA:vencimiento' });
  });
  it('purga y sale 0 con la cantidad borrada', async () => {
    const s = storageSimulado({ 'org-a': [{ name: 'v.zip', id: 'x', created_at: hace(8 * DIA) }] });
    const r = await ejecutarVencimientoDesdeEntorno(env, s.config.fetchFn, AHORA);
    expect(r).toEqual({ codigo: 0, borrados: 1, sinFecha: 0 });
  });
  it('una falla de Storage sale 1 con el código y sin datos de conexión', async () => {
    const s = storageSimulado({ 'org-a': [] }, { falloListado: 502 });
    const r = await ejecutarVencimientoDesdeEntorno(env, s.config.fetchFn, AHORA);
    expect(r.codigo).toBe(1);
    expect(r.stderr).toBe('LISTADO_FALLIDO:502:vencimiento');
    expect(JSON.stringify(r)).not.toContain('storage');
  });
});

describe('neutralizarFormula: el número con signo es solo número (MSF-817)', () => {
  it.each(['-5', '+5', '-5.25', '+5491155551234', '-0.5'])('%s no se toca', (v) => expect(neutralizarFormula(v)).toBe(v));
  it.each(['-1.2.3', '+1.2.3', '-5.', '+.5', '-.5', '--5', '-5e3', '-5,5', '-5a', '+5=1', '-5\n', '-5\n1', '=1+1', '@x', '-', '+'])(
    '%j sigue con apóstrofo',
    (v) => expect(neutralizarFormula(v)).toBe(`'${v}`),
  );
});
