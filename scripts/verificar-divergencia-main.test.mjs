import test from "node:test";
import assert from "node:assert/strict";
import { refValida, conflictosDeMergeTree, contarDivergencia, esNoCodigo, evaluar } from "./verificar-divergencia-main.mjs";

test("conflictosDeMergeTree toma los archivos hasta la línea en blanco y ordena sin duplicar", () => {
  const salida = "abc123\ndocs/b.md\ndocs/a.md\ndocs/b.md\n\nAuto-merging docs/a.md\nCONFLICT (content): x\n";
  assert.deepEqual(conflictosDeMergeTree(salida), ["docs/a.md", "docs/b.md"]);
});
test("conflictosDeMergeTree sin conflictos o con salida vacía", () => {
  assert.deepEqual(conflictosDeMergeTree("abc123\n"), []);
  assert.deepEqual(conflictosDeMergeTree(""), []);
  assert.deepEqual(conflictosDeMergeTree(undefined), []);
});
test("contarDivergencia", () => {
  assert.deepEqual(contarDivergencia("16\t4843\n"), { soloMain: 16, soloDokploy: 4843 });
  assert.equal(contarDivergencia("x y"), null);
  assert.equal(contarDivergencia(""), null);
});
test("esNoCodigo distingue docs y workflows de código", () => {
  for (const f of ["docs/a.md", ".github/workflows/x.yml", "mkdocs.yml"]) assert.equal(esNoCodigo(f), true, f);
  for (const f of ["apps/web/src/App.tsx", "package.json", "docs-falso/a.md", "mkdocs.ymlx", "supabase/migrations/1.sql"]) assert.equal(esNoCodigo(f), false, f);
});
test("evaluar: solo documentación es manejable", () => {
  const r = evaluar({ soloMain: 16, soloDokploy: 10 }, ["docs/a.md", "mkdocs.yml"], ["docs/a.md", "docs/img/x.png"]);
  assert.equal(r.manejable, true);
  assert.deepEqual(r.problemas, []);
});
test("evaluar: un conflicto de código o un cambio de código en main no es manejable", () => {
  const a = evaluar({ soloMain: 1, soloDokploy: 1 }, ["apps/web/src/App.tsx"], []);
  assert.equal(a.manejable, false);
  assert.match(a.problemas[0], /conflicto\(s\) en archivos de código/);
  const b = evaluar({ soloMain: 1, soloDokploy: 1 }, [], ["package.json"]);
  assert.equal(b.manejable, false);
  assert.match(b.problemas[0], /main cambió 1 archivo/);
});
test("conflictosDeMergeTree con -z: NUL, nombres no ASCII sin comillas y corte en el doble NUL", () => {
  const salida = "abc\0docs/ñandú.md\0docs/a b.md\0\0Auto-merging x\0CONFLICT y\0";
  assert.deepEqual(conflictosDeMergeTree(salida), ["docs/a b.md", "docs/ñandú.md"]);
  assert.equal(esNoCodigo("docs/ñandú.md"), true);
});
test("refValida rechaza opciones y caracteres de control", () => {
  for (const r of ["--output=x", "-x", "", "a\nb", "a\0b", undefined]) assert.equal(refValida(r), false, String(r));
  for (const r of ["origin/main", "refs/heads/x", "abc123"]) assert.equal(refValida(r), true, r);
});
