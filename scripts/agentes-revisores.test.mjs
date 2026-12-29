import { describe, it } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

// Los tres revisores comparten a propósito el mismo encargo (cada agente es autocontenido): este test evita que se desincronicen.
const AGENTES = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", ".claude", "agents");
const REVISORES = { "revisor-qa": ["qa", "QA"], "revisor-codigo": ["code", "CÓDIGO"], "revisor-seguridad": ["seg", "SEGURIDAD"] };

const comun = (nombre) => {
  const [pre, rol] = REVISORES[nombre];
  const texto = fs.readFileSync(path.join(AGENTES, `${nombre}.md`), "utf8");
  const parte = texto.slice(texto.indexOf("Trabajás en"), texto.indexOf("\n## Foco"));
  return parte.replaceAll(`/tmp/${pre}-`, "/tmp/ROL-").replaceAll(`VEREDICTO ${rol}`, "VEREDICTO ROL").replaceAll(nombre, "REVISOR");
};

describe("agentes revisores", () => {
  it("comparten el mismo encargo común (entrada, forma de trabajo y cierre)", () => {
    const [qa, codigo, seguridad] = Object.keys(REVISORES).map(comun);
    assert.ok(qa.length > 500, "no se encontró el encargo común");
    assert.equal(codigo, qa);
    assert.equal(seguridad, qa);
  });

  it("los tres traen el criterio acotado sin filtrar por severidad ni ocultar riesgos reales", () => {
    for (const nombre of Object.keys(REVISORES)) {
      const texto = fs.readFileSync(path.join(AGENTES, `${nombre}.md`), "utf8");
      assert.match(texto, /Alcance y límites/, `${nombre}: no lee «Alcance y límites»`);
      assert.match(texto, /comprobable con un comando/, `${nombre}: no exige la barrera comprobable`);
      assert.match(texto, /no la severidad/, `${nombre}: filtra por severidad`);
      assert.match(texto, /sin importar lo que declare/, `${nombre}: deja que el autor oculte un riesgo`);
      assert.match(texto, /vulnerabilidad introducida o dejada abierta por el diff/, `${nombre}: no nombra la vulnerabilidad nueva`);
      assert.match(texto, /bajar un umbral/, `${nombre}: no nombra el debilitamiento de una guarda`);
    }
  });

  it("cada uno cierra con su veredicto exacto y prohíbe publicar", () => {
    for (const [nombre, [, rol]] of Object.entries(REVISORES)) {
      const texto = fs.readFileSync(path.join(AGENTES, `${nombre}.md`), "utf8");
      assert.match(texto, new RegExp(`\`VEREDICTO ${rol}: APROBADO\``));
      assert.match(texto, new RegExp(`\`VEREDICTO ${rol}: CON HALLAZGOS \\(N\\)\``));
      assert.match(texto, /No publicás nada/);
      assert.match(texto, new RegExp(`^name: ${nombre}$`, "m"));
    }
  });

  it("los tres niegan por configuración toda salida a GitHub o a la red (gh, curl, wget) y git push/commit/remote, con opciones o prefijos en medio", () => {
    const REGLAS = ["gh *", "* gh *", "curl *", "* curl *", "wget *", "* wget *", "git push*", "git * push*", "git commit*", "git * commit*", "git remote*", "git * remote*"];
    for (const nombre of Object.keys(REVISORES)) {
      const texto = fs.readFileSync(path.join(AGENTES, `${nombre}.md`), "utf8");
      const cabecera = texto.slice(0, texto.indexOf("\n---", 4));
      const linea = cabecera.split("\n").find((l) => l.startsWith("disallowedTools:")) ?? "";
      const niega = linea.replace("disallowedTools:", "").split(/\),\s*/).map((x) => x.trim().replace(/^Bash\(/, "").replace(/\)$/, ""));
      for (const regla of REGLAS) assert.ok(niega.includes(regla), `${nombre}: no niega «${regla}»`);
    }
  });
})
