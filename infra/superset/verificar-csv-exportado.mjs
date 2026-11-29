// Verificación automática (con un CSV ya descargado) de lo que MSF-761 dejaba como paso manual de `docs/operar-superset.md`:
//   1. el archivo empieza con el BOM UTF-8 (bytes EF BB BF), sin el cual Excel abre con doble clic como ANSI y rompe tildes y ñ;
//   2. un valor que empieza con `=`, `+`, `-` o `@` no queda como fórmula: Superset (`escape_value`) le antepone `'`.
//      Se prueba con una celda de control: un cliente llamado `=1+1` tiene que salir como `'=1+1`.
// La persona hace UNA sola cosa a mano (descargar el CSV desde el tablero embebido de `pnpm dev:superset`); el chequeo es de código.
//
// Uso: node infra/superset/verificar-csv-exportado.mjs <archivo.csv> [--control "=1+1"]
//   --control: texto del valor de control cargado en el dataset (por defecto `=1+1`). Si no aparece en el CSV, es un error:
//              sin la celda de control no se puede afirmar nada sobre el escape.
// Sale 0 si todo está bien y 1 con la lista de fallas.
import { readFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';

export const BOM_UTF8 = Buffer.from([0xef, 0xbb, 0xbf]);
const PREFIJOS_DE_FORMULA = ['=', '+', '-', '@'];

// Devuelve la lista de problemas (vacía si el CSV es correcto). `control` es el valor SIN escapar que se cargó como dato.
export function verificarCsv(contenido, control = '=1+1') {
  const buffer = Buffer.isBuffer(contenido) ? contenido : Buffer.from(contenido);
  const problemas = [];
  if (!PREFIJOS_DE_FORMULA.some((p) => control.startsWith(p))) {
    problemas.push(`El valor de control «${control}» no empieza con =, +, - ni @: no sirve para probar el escape de fórmulas.`);
  }
  if (buffer.length < 3 || !buffer.subarray(0, 3).equals(BOM_UTF8)) {
    problemas.push('El archivo no empieza con los bytes EF BB BF (BOM UTF-8): Excel lo abrirá como ANSI y rompe tildes y ñ.');
  }
  const texto = buffer.toString('utf8').replace(/^﻿/, '');
  // Se busca la celda de control por separadores de campo y de línea (el CSV de Superset usa `;`; se aceptan también `,`).
  const celdas = texto.split(/[;,\r\n]/).map((celda) => celda.trim().replace(/^"|"$/g, ''));
  if (celdas.includes(control)) {
    problemas.push(`La celda de control «${control}» salió SIN escapar: Excel la calcularía como fórmula (CWE-1236). Hay que neutralizarla en la vista o el dataset.`);
  } else if (!celdas.includes(`'${control}`)) {
    problemas.push(`No se encontró la celda de control «'${control}» en el CSV: cargá un cliente o producto con ese nombre y exportá un tablero que lo muestre.`);
  }
  return problemas;
}

export async function ejecutar({ args }) {
  const archivo = args.find((a) => !a.startsWith('--') && a !== args[args.indexOf('--control') + 1]);
  const i = args.indexOf('--control');
  const control = i >= 0 ? args[i + 1] : '=1+1';
  if (!archivo || (i >= 0 && !control)) throw new Error('Uso: node infra/superset/verificar-csv-exportado.mjs <archivo.csv> [--control "=1+1"]');
  const problemas = verificarCsv(await readFile(archivo), control);
  if (problemas.length > 0) {
    for (const problema of problemas) console.error(`- ${problema}`);
    return 1;
  }
  console.log('CSV correcto: tiene BOM UTF-8 y la celda de control sale escapada.');
  return 0;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  ejecutar({ args: process.argv.slice(2) }).then(
    (codigo) => process.exit(codigo),
    (error) => { console.error(error.message); process.exit(1); },
  );
}
