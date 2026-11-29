#!/usr/bin/env node
// Guarda del vínculo manual de usuario ↔ pantallas (MSF-643, lote L16 MSF-877).
//
// Cada página de `docs/producto/` (el manual de usuario) declara en su front matter las pantallas
// de `apps/web/src` de las que depende. Sin ese vínculo el control de drift (`docs-drift.mjs`)
// la trata como estática y nunca la marca «a revisar» cuando cambia la pantalla.
//
// Reglas (todas verificables sin red ni base):
//  1. Toda página (salvo `ESTATICAS`) declara `owner` y `sources` no vacío.
//  2. Cada fuente existe en el repo y no es una raíz demasiado amplia (`specs`, `apps/web/src`, ...).
//  3. Al menos una fuente cae bajo `apps/web/src/` (la pantalla). Una página que documenta algo
//     sin pantalla en esta rama lo declara con `sin_pantalla: <motivo>` (queda a la vista en el front matter).
//  4. Cada carpeta/archivo de primer nivel de `apps/web/src/pages` está cubierto por alguna página
//     o figura en `scripts/manual-pantallas-exentas.txt` con su motivo (regla de no retroceso: no se agregan
//     pantallas nuevas sin decidir si llevan manual).
//
// Uso: node scripts/verificar-manual-fuentes.mjs
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const RAIZ = fileURLToPath(new URL("..", import.meta.url));
export const DIR_MANUAL = "docs/producto";
export const DIR_PANTALLAS = "apps/web/src/pages";
export const ARCHIVO_EXENTAS = "scripts/manual-pantallas-exentas.txt";
/** Páginas del manual que no dependen de una pantalla (índice y glosario). */
export const ESTATICAS = new Set(["README.md", "glosario.md"]);
/** Raíces tan amplias que cualquier cambio del repo dejaría la página «a revisar». */
export const RAICES_AMPLIAS = new Set(["specs", "apps", "apps/web", "apps/web/src", "supabase", "supabase/migrations", "docs", "infra", "scripts", "."]);

/**
 * Lee `owner`, `sources` y `sin_pantalla` del front matter. Análisis línea a línea (sin regex con retroceso).
 * @param {string} txt
 * @returns {{ tiene: boolean, owner: string, sources: string[], sinPantalla: string }}
 */
export function leerFrontMatter(txt) {
  const norm = String(txt ?? "").replace(/^﻿/, "");
  const lineas = norm.split(/\r\n?|\n/);
  const vacio = { tiene: false, owner: "", sources: [], sinPantalla: "" };
  if (lineas[0]?.trimEnd() !== "---") return vacio;
  const cierre = lineas.indexOf("---", 1);
  if (cierre < 0) return vacio;
  const fm = { tiene: true, owner: "", sources: [], sinPantalla: "" };
  let enSources = false;
  for (const l of lineas.slice(1, cierre)) {
    const t = l.trim();
    if (l.startsWith("owner:")) { fm.owner = t.slice(6).trim(); enSources = false; continue; }
    if (l.startsWith("sin_pantalla:")) { fm.sinPantalla = t.slice(13).trim(); enSources = false; continue; }
    if (l.startsWith("sources:")) {
      enSources = true;
      const resto = t.slice(8).trim();
      if (resto.startsWith("[") && resto.endsWith("]")) {
        fm.sources.push(...resto.slice(1, -1).split(",").map(limpiarValor).filter(Boolean));
        enSources = false;
      }
      continue;
    }
    if (enSources && t.startsWith("- ")) { const s = limpiarValor(t.slice(2)); if (s) fm.sources.push(s); continue; }
    if (t && !t.startsWith("#") && !l.startsWith(" ")) enSources = false;
  }
  return fm;
}

/** Quita comentario final (` # nota`) y comillas simples o dobles de un valor de lista. */
export function limpiarValor(v) {
  let s = String(v ?? "").trim();
  const q = s[0];
  if (q === '"' || q === "'") {
    const fin = s.indexOf(q, 1);
    return fin > 0 ? s.slice(1, fin).trim() : s.slice(1).trim();
  }
  const i = s.indexOf(" #");
  if (i >= 0) s = s.slice(0, i);
  return s.trim();
}

/**
 * Ruta normalizada relativa a la raíz del repo, o null si sale de ella (`..`), es absoluta o está vacía.
 * @param {string} s
 */
export function normalizarFuente(s) {
  const limpia = String(s ?? "").trim();
  if (!limpia || limpia.startsWith("/") || limpia.includes("\\") || /^[A-Za-z]:/.test(limpia)) return null;
  if (limpia.split("/").includes("..")) return null; // ni siquiera si vuelve a quedar dentro del repo
  const n = path.posix.normalize(limpia).replace(/\/+$/, "");
  if (n === ".." || n.startsWith("../") || n === "") return null;
  return n;
}

/**
 * Páginas del manual que incumplen las reglas 1 a 3.
 * @param {{ pagina: string, texto: string }[]} paginas
 * @param {(ruta: string) => boolean} existe
 * @returns {string[]}
 */
export function erroresPaginas(paginas, existe) {
  const errores = [];
  for (const { pagina, texto } of paginas) {
    const nombre = path.posix.basename(pagina);
    if (ESTATICAS.has(nombre)) continue;
    const fm = leerFrontMatter(texto);
    if (!fm.tiene) { errores.push(`${pagina}: sin front matter (owner y sources)`); continue; }
    if (!fm.owner) errores.push(`${pagina}: falta owner`);
    if (!fm.sources.length) { errores.push(`${pagina}: sources vacío: el drift la trataría como estática (MSF-643)`); continue; }
    const normalizadas = [];
    for (const original of fm.sources) {
      const s = normalizarFuente(original);
      if (s === null) { errores.push(`${pagina}: la fuente «${original}» es absoluta o sale de la raíz del repo (..)`); continue; }
      normalizadas.push(s);
      if (RAICES_AMPLIAS.has(s)) errores.push(`${pagina}: la fuente «${s}» es una raíz demasiado amplia; usá la spec o la carpeta concreta`);
      else if (!existe(s)) errores.push(`${pagina}: la fuente «${s}» no existe en el repo`);
    }
    const hayPantalla = normalizadas.some((s) => s.startsWith("apps/web/src/"));
    if (!hayPantalla && !fm.sinPantalla) errores.push(`${pagina}: ninguna fuente apunta a apps/web/src (la pantalla); si no hay pantalla en esta rama declará «sin_pantalla: <motivo>»`);
    if (hayPantalla && fm.sinPantalla) errores.push(`${pagina}: declara sin_pantalla pero tiene una fuente en apps/web/src; quitá una de las dos`);
  }
  return errores;
}

/**
 * Entradas de primer nivel de `apps/web/src/pages` que ninguna página del manual cubre y no están exentas.
 * @param {string[]} entradas nombres de primer nivel (archivos de prueba ya excluidos)
 * @param {string[]} fuentes todas las fuentes declaradas por el manual
 * @param {Set<string>} exentas
 * @returns {string[]}
 */
export function pantallasSinManual(entradas, fuentes, exentas = new Set()) {
  const limpias = fuentes.map(normalizarFuente).filter((s) => s !== null);
  return entradas
    .filter((e) => !exentas.has(e))
    .filter((e) => {
      const base = `${DIR_PANTALLAS}/${e}`;
      return !limpias.some((s) => s === base || s.startsWith(`${base}/`) || s.startsWith(`${base}.`));
    })
    .map((e) => `${DIR_PANTALLAS}/${e}: ninguna página de docs/producto la declara como fuente; escribí la página o agregala a ${ARCHIVO_EXENTAS} con el motivo`);
}

/** Exentas: una por línea, `nombre  # motivo`. El motivo es obligatorio. */
export function leerExentas(txt) {
  const exentas = new Set();
  const errores = [];
  for (const linea of String(txt ?? "").split(/\r?\n/)) {
    const i = linea.indexOf("#");
    const nombre = (i < 0 ? linea : linea.slice(0, i)).trim();
    if (!nombre) continue;
    if (i < 0 || !linea.slice(i + 1).trim()) errores.push(`${ARCHIVO_EXENTAS}: «${nombre}» sin motivo (agregá «# motivo»)`);
    exentas.add(nombre);
  }
  return { exentas, errores };
}

function main() {
  const raiz = RAIZ;
  const dirManual = path.join(raiz, DIR_MANUAL);
  const paginas = fs
    .readdirSync(dirManual)
    .filter((f) => f.endsWith(".md"))
    .sort()
    .map((f) => ({ pagina: `${DIR_MANUAL}/${f}`, texto: fs.readFileSync(path.join(dirManual, f), "utf8") }));
  const errores = erroresPaginas(paginas, (r) => fs.existsSync(path.join(raiz, r)));
  const fuentes = paginas.flatMap((p) => leerFrontMatter(p.texto).sources);
  const archivoExentas = path.join(raiz, ARCHIVO_EXENTAS);
  const { exentas, errores: eExentas } = leerExentas(fs.existsSync(archivoExentas) ? fs.readFileSync(archivoExentas, "utf8") : "");
  errores.push(...eExentas);
  const entradas = fs
    .readdirSync(path.join(raiz, DIR_PANTALLAS), { withFileTypes: true })
    .filter((e) => e.isDirectory() || (/\.tsx$/.test(e.name) && !/\.test\.tsx$/.test(e.name)))
    .map((e) => e.name.replace(/\.tsx$/, ""));
  errores.push(...pantallasSinManual(entradas, fuentes, exentas));
  for (const e of exentas) {
    if (!entradas.includes(e)) errores.push(`${ARCHIVO_EXENTAS}: «${e}» ya no existe en ${DIR_PANTALLAS}; quitala de la lista`);
  }
  if (errores.length) {
    console.error(`Manual de usuario ↔ pantallas: ${errores.length} problema(s):`);
    for (const e of errores) console.error(`- ${e}`);
    process.exit(1);
  }
  console.log(`Manual de usuario ↔ pantallas: ${paginas.filter((p) => !ESTATICAS.has(path.posix.basename(p.pagina))).length} páginas vinculadas (más ${ESTATICAS.size} estáticas), ${entradas.length - exentas.size} pantallas cubiertas, ${exentas.size} exentas.`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main();
