import test from "node:test";
import assert from "node:assert/strict";
import { limpiarValor, normalizarFuente, leerFrontMatter, erroresPaginas, pantallasSinManual, leerExentas, RAICES_AMPLIAS } from "./verificar-manual-fuentes.mjs";

const pag = (texto, pagina = "docs/producto/x.md") => ({ pagina, texto });
const todoExiste = () => true;
const fm = (cuerpo) => `---\n${cuerpo}\n---\n# T\n`;

test("leerFrontMatter lee owner, lista de sources y sin_pantalla", () => {
  const r = leerFrontMatter(fm("owner: producto\nsin_pantalla: motivo x\nsources:\n  - a/b.tsx\n  - c"));
  assert.deepEqual(r, { tiene: true, owner: "producto", sources: ["a/b.tsx", "c"], sinPantalla: "motivo x" });
});
test("leerFrontMatter acepta sources en línea y CRLF/BOM", () => {
  const r = leerFrontMatter("﻿" + fm("owner: p\nsources: [a, b]").replace(/\n/g, "\r\n"));
  assert.deepEqual(r.sources, ["a", "b"]);
});
test("leerFrontMatter sin front matter o sin cierre", () => {
  assert.equal(leerFrontMatter("# hola").tiene, false);
  assert.equal(leerFrontMatter("---\nowner: x\n").tiene, false);
});
test("una página válida no da errores", () => {
  assert.deepEqual(erroresPaginas([pag(fm("owner: producto\nsources:\n  - apps/web/src/pages/clientes/list.tsx"))], todoExiste), []);
});
test("sources vacío es error (la página sería estática)", () => {
  const e = erroresPaginas([pag(fm("owner: producto\nsources: []"))], todoExiste);
  assert.match(e.join("\n"), /sources vacío/);
});
test("sin owner y sin front matter", () => {
  assert.match(erroresPaginas([pag(fm("sources:\n  - apps/web/src/a.tsx"))], todoExiste).join(), /falta owner/);
  assert.match(erroresPaginas([pag("# solo texto")], todoExiste).join(), /sin front matter/);
});
test("una fuente inexistente es error", () => {
  const e = erroresPaginas([pag(fm("owner: p\nsources:\n  - apps/web/src/no.tsx"))], (r) => r !== "apps/web/src/no.tsx");
  assert.match(e.join(), /no existe/);
});
test("raíces amplias rechazadas, con o sin barra final", () => {
  for (const r of ["specs", "specs/", "apps/web/src", "supabase/migrations/"]) {
    const e = erroresPaginas([pag(fm(`owner: p\nsources:\n  - ${r}\n  - apps/web/src/a.tsx`))], todoExiste);
    assert.match(e.join(), /raíz demasiado amplia/, r);
  }
  assert.ok(RAICES_AMPLIAS.has("specs"));
});
test("sin fuente en apps/web/src exige sin_pantalla; con ambos es contradicción", () => {
  assert.match(erroresPaginas([pag(fm("owner: p\nsources:\n  - specs/x"))], todoExiste).join(), /sin_pantalla/);
  assert.deepEqual(erroresPaginas([pag(fm("owner: p\nsin_pantalla: motivo\nsources:\n  - specs/x"))], todoExiste), []);
  assert.match(erroresPaginas([pag(fm("owner: p\nsin_pantalla: m\nsources:\n  - apps/web/src/a.tsx"))], todoExiste).join(), /quitá una/);
});
test("README y glosario son estáticas", () => {
  assert.deepEqual(erroresPaginas([pag(fm("owner: p\nsources: []"), "docs/producto/glosario.md"), pag("# i", "docs/producto/README.md")], todoExiste), []);
});
test("pantallasSinManual: carpeta, archivo, prefijo parecido y exentas", () => {
  const fuentes = ["apps/web/src/pages/clientes/list.tsx", "apps/web/src/pages/login.tsx", "apps/web/src/pages/ventas-reportes"];
  const r = pantallasSinManual(["clientes", "login", "ventas", "ventas-reportes", "nueva", "vieja"], fuentes, new Set(["vieja"]));
  assert.equal(r.length, 2);
  assert.match(r[0], /pages\/ventas:/);
  assert.match(r[1], /pages\/nueva:/);
});
test("leerExentas exige motivo", () => {
  const { exentas, errores } = leerExentas("# c\na  # porque sí\nb\n\n");
  assert.deepEqual([...exentas], ["a", "b"]);
  assert.equal(errores.length, 1);
  assert.match(errores[0], /«b» sin motivo/);
});
test("mutante apps/ vs apps/web/src/: una fuente en apps/web/otra no es pantalla", () => {
  const e = erroresPaginas([pag(fm("owner: p\nsources:\n  - apps/web/otra/x.tsx\n  - apps/api/src/y.ts"))], todoExiste);
  assert.match(e.join(), /ninguna fuente apunta a apps\/web\/src/);
  assert.match(erroresPaginas([pag(fm("owner: p\nsources:\n  - apps/web/src2/x.tsx"))], todoExiste).join(), /ninguna fuente apunta/);
});
test("fuentes con .. o absolutas se rechazan aunque existan", () => {
  for (const s of ["apps/web/src/../../../package.json", "../fuera.md", "/etc/passwd", "apps\\web\\src\\a.tsx", "C:/x"]) {
    const e = erroresPaginas([pag(fm(`owner: p\nsources:\n  - "${s}"\n  - apps/web/src/a.tsx`))], todoExiste);
    assert.match(e.join(), /sale de la raíz|absoluta/, s);
  }
});
test("normalizarFuente colapsa ./ y // y rechaza lo que sale de la raíz", () => {
  assert.equal(normalizarFuente("./apps/web/src//a.tsx"), "apps/web/src/a.tsx");
  assert.equal(normalizarFuente("apps/web/src/x/../a.tsx"), "apps/web/src/a.tsx");
  assert.equal(normalizarFuente("apps/web/src/"), "apps/web/src");
  for (const s of ["..", "a/../../b", "", "  ", "/x"]) assert.equal(normalizarFuente(s), null, s);
});
test("limpiarValor y leerFrontMatter: comillas y comentarios finales", () => {
  assert.equal(limpiarValor('"a/b.tsx"'), "a/b.tsx");
  assert.equal(limpiarValor("'a/b.tsx' # nota"), "a/b.tsx");
  assert.equal(limpiarValor("a/b.tsx # nota"), "a/b.tsx");
  assert.equal(limpiarValor("a/b#c.tsx"), "a/b#c.tsx");
  const r = leerFrontMatter(fm('owner: p\nsources:\n  - "apps/web/src/a.tsx"\n  - specs/x # la spec\n'));
  assert.deepEqual(r.sources, ["apps/web/src/a.tsx", "specs/x"]);
  assert.deepEqual(leerFrontMatter(fm('owner: p\nsources: ["a", \'b\']')).sources, ["a", "b"]);
});
