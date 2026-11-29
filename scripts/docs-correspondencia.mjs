// Correspondencia código -> doc (MSF-869/MSF-688). Lógica pura, sin efectos: la usa
// verificar-documentacion-cambios.mjs. El mapa es el front matter `sources:` de docs/**/*.md
// (el mismo que consumen docs-manifest.mjs y docs-drift.mjs); no hay otro mapa que mantener.
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { claveYValor, itemDeLista, sinComentario } from './docs-lineas.mjs';

const RUTAS_CODIGO = /^(apps|workers|supabase|infra|scripts|packages|\.github)\//;
// Fuera de la correspondencia: tests, fixtures/snapshots, lockfiles, migraciones (las cubre verificar-migraciones), archivos .md
// (son documentación: un CONTRATO.md no necesita otro doc) y los `.env.example` (plantillas de variables, no comportamiento).
const TRIVIAL = /(\.(test|spec)\.[cm]?[jt]sx?$|(^|\/)(__tests__|__snapshots__|tests?|e2e|fixtures)\/|\.snap$|(^|\/)(pnpm-lock\.yaml|package-lock\.json|yarn\.lock)$|^supabase\/migrations\/|\.md$|\.env\.example$)/;
// Un `sources:` que apunta a más de este número de rutas es demasiado amplio para exigir su doc.
const MAX_FUENTES_POR_DOC = 40;

// Fuentes que abarcan un área entera (`infra`, `.github/workflows`): no identifican un doc concreto.
// `infra/kestra` (90 archivos, un solo doc) es de esa clase: cada flow figura además en el `sources:` de su doc propio.
const FUENTES_AMPLIAS = new Set(['.github/workflows', 'infra/kestra']);
const esFuenteAmplia = (fuente) => fuente.split('/').length < 2 || FUENTES_AMPLIAS.has(fuente);

const esArchivoRelevante = (ruta) => RUTAS_CODIGO.test(ruta) && !TRIVIAL.test(ruta);

// Mismo criterio que `frontmatter()` de docs-manifest.mjs (lista en bloque, `[]`), más array en línea,
// escalar, CRLF, comentarios finales y comillas.
// Tiempo lineal con líneas patológicas: claves, ítems y comentarios se parsean a mano (docs-lineas.mjs, un recorrido por
// índice, sin `\s*`/`.*` solapados); las barras finales se quitan con un bucle. Las regex que quedan son de un solo
// recorrido sin retroceso útil (`^---\n([\s\S]*?)\n---`, `^\[(.*)\]$` y los bordes `^["']|["']$`). Lo verifica el barrido
// automático de docs-regex-barrido.test.mjs, que ejecuta TODAS las regex de estos scripts con 100 000 caracteres hostiles.
const quitarBarrasFinales = (v) => { let fin = v.length; while (fin > 0 && v[fin - 1] === '/') fin -= 1; return v.slice(0, fin); };
const limpiarItem = (v) => quitarBarrasFinales(sinComentario(v).trim().replace(/^["']|["']$/g, ''));

export function fuentesDeDoc(texto) {
  const m = texto.replace(/\r\n?/g, '\n').match(/^---\n([\s\S]*?)\n---/);
  if (!m) return [];
  const fuentes = [];
  let enSources = false;
  for (const linea of m[1].split('\n')) {
    const kv = claveYValor(linea);
    if (kv) {
      enSources = kv.clave === 'sources';
      if (enSources) {
        const v = sinComentario(kv.valor).trim();
        const enLinea = v.match(/^\[(.*)\]$/);
        if (enLinea) fuentes.push(...enLinea[1].split(',').map(limpiarItem));
        else if (v) fuentes.push(limpiarItem(v));
      }
      continue;
    }
    const item = itemDeLista(linea);
    if (enSources && item) fuentes.push(limpiarItem(item));
  }
  return fuentes.filter(Boolean);
}

// Escape de anotaciones de GitHub Actions (igual que @actions/core). Un nombre de archivo o de doc
// viene del PR: sin escapar, `%0A::add-mask::x` en la salida se decodifica y se ejecuta como comando.
export const escaparDato = (v) => String(v).replace(/%/g, '%25').replace(/\r/g, '%0D').replace(/\n/g, '%0A');
export const escaparPropiedad = (v) => escaparDato(v).replace(/:/g, '%3A').replace(/,/g, '%2C');
export const anotacion = (nivel, props, mensaje) => `::${nivel} ${Object.entries(props).map(([k, v]) => `${k}=${escaparPropiedad(v)}`).join(',')}::${escaparDato(mensaje)}`;
// Línea legible que lista un nombre: siempre empieza con "- ", sin saltos de línea ni `::`.
export const lineaLista = (nombre, sangria = '') => `${sangria}- ${String(nombre).replace(/\r/g, '\\r').replace(/\n/g, '\\n').replace(/::/g, ':\u200b:')}`;

// docs: [{ doc: 'docs/x.md', sources: [...] }] -> los que declaran de 1 a MAX_FUENTES_POR_DOC rutas.
export const leerMapaDocs = (raiz) => {
  const docs = [];
  const recorrer = (dir) => {
    let entradas;
    try { entradas = readdirSync(dir, { withFileTypes: true }); } catch { return; }
    for (const e of entradas) {
      const p = path.join(dir, e.name);
      if (e.isDirectory()) { if (!['_generated', 'node_modules'].includes(e.name)) recorrer(p); }
      else if (e.name.endsWith('.md')) {
        let sources;
        try { sources = fuentesDeDoc(readFileSync(p, 'utf8')); } catch { continue; } // ilegible, symlink roto, carpeta *.md
        if (sources.length) docs.push({ doc: path.relative(raiz, p).split(path.sep).join('/'), sources });
      }
    }
  };
  recorrer(path.join(raiz, 'docs'));
  return docs;
};

export const cubre = (fuente, ruta) => ruta === fuente || ruta.startsWith(`${fuente}/`);

// Devuelve los archivos relevantes cambiados que figuran en algún `sources:` y cuyos docs
// correspondientes no se tocaron: [{ archivo, docs: [...] }]. Sin doc asignado -> no aparece.
// `borrados` e `inertes` (lote 104, MSF-688): archivos del diff que se eliminaron y archivos renombrados SIN cambiar su contenido.
// Ni un doc borrado ni uno solo renombrado cuentan como tocados (si no, `git rm`/`git mv` del doc elude el control).
export function archivosSinDocCorrespondiente(cambiados, docs, borrados = [], inertes = []) {
  const noCuentan = new Set([...borrados, ...inertes]);
  const tocados = new Set(cambiados.filter((c) => !noCuentan.has(c)));
  const utiles = docs.filter((d) => d.sources.length <= MAX_FUENTES_POR_DOC);
  const sinDoc = [];
  for (const archivo of cambiados.filter(esArchivoRelevante)) {
    const correspondientes = utiles.filter((d) => d.sources.some((s) => !esFuenteAmplia(s) && cubre(s, archivo))).map((d) => d.doc);
    if (correspondientes.length > 0 && !correspondientes.some((d) => tocados.has(d))) sinDoc.push({ archivo, docs: correspondientes });
  }
  return sinDoc;
}

// Excepción auditable para el modo estricto (MSF-688/869): un cambio de código que de verdad no altera nada documentable
// (renombre interno, formato, versión de una dependencia) lo declara en el mensaje de CUALQUIER commit del PR con una línea
// `Docs-no-aplica: <motivo>` de al menos 15 caracteres. Queda en el historial y en la lista de commits del PR, donde se revisa.
// Parseo por líneas y `startsWith` (sin regex): tiempo lineal con mensajes hostiles.
export const MARCA_SIN_DOC = 'Docs-no-aplica:';
export const MOTIVO_MINIMO = 15;
export function motivosSinDoc(mensajesDeCommits) {
  const motivos = [];
  for (const linea of String(mensajesDeCommits).replace(/\r/g, '').split('\n')) {
    if (!linea.startsWith(MARCA_SIN_DOC)) continue;
    const motivo = linea.slice(MARCA_SIN_DOC.length).trim();
    if (motivoValido(motivo)) motivos.push(motivo);
  }
  return motivos;
}

// Un motivo vale si tiene >= 15 caracteres, al menos 3 palabras de 2+ letras y más de una letra distinta (rechaza «aaaa…»).
// Es un filtro contra lo degenerado, no un juez del contenido: la revisión humana del PR debe cuestionar el motivo.
export const PALABRAS_MINIMAS = 3;
// `\p{L}`: cualquier letra Unicode (también CJK, que no tiene mayúsculas). Un solo carácter por prueba: tiempo lineal.
const esLetra = (c) => /\p{L}/u.test(c);
export function motivoValido(motivo) {
  if (motivo.length < MOTIVO_MINIMO) return false;
  const letras = [...motivo].filter(esLetra).map((c) => c.toLowerCase());
  if (new Set(letras).size < 2) return false;
  const palabras = motivo.split(/\s+/).filter((p) => [...p].filter(esLetra).length >= 2);
  return palabras.length >= PALABRAS_MINIMAS;
}

// Remoción de una funcionalidad (lote 104, MSF-688; afinada en el lote 112): borrar un doc cuenta como documentar solo si
//  1. ese doc, según su `sources:` en la BASE (ya no existe en el árbol), declaraba código que este cambio también borra. Se aplican las
//     mismas reglas que a la correspondencia: un doc con más de MAX_FUENTES_POR_DOC fuentes no sirve y las fuentes amplias (`infra/kestra`,
//     `.github/workflows`, una raíz de un solo segmento) no cuentan (si no, un doc con `sources: [scripts]` «cubriría» cualquier cosa); y
//  2. entre los archivos de código NO triviales cambiados (mismo filtro que la correspondencia: sin tests, fixtures, `.md`, migraciones…;
//     borrar tests o notas de relleno no suma), los borrados son al menos tantos como los editados. Un borrado + una edición (50 %) SÍ
//     pasa (editar de paso un router es normal en una remoción); dos borrados + una edición también. Dos borrados + tres ediciones no.
// Bordes que quedan (a propósito, los revisa la persona que aprueba el PR): se puede borrar un archivo real chico que el doc declaraba y
// editar otros tantos sin documentarlos; la correspondencia estricta sigue exigiendo el doc de lo editado si otro doc lo declara.
// Límite: solo `docs/*.md` con `sources:`; borrar una spec o un doc sin `sources:` no cuenta.
// relevantes: rutas de código cambiadas; borrados: Set de rutas borradas; fuentesDeBorrados: Map doc -> sources (de la base).
export function esRemocionDeFuncionalidad(relevantes, borrados, fuentesDeBorrados) {
  const codigo = relevantes.filter(esArchivoRelevante);
  const borrado = codigo.filter((r) => borrados.has(r));
  if (borrado.length === 0 || borrado.length < codigo.length - borrado.length) return false;
  return [...fuentesDeBorrados.values()]
    .filter((fuentes) => fuentes.length <= MAX_FUENTES_POR_DOC)
    .some((fuentes) => borrado.some((c) => fuentes.some((f) => !esFuenteAmplia(f) && cubre(f, c))));
}
