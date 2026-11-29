#!/usr/bin/env node
// Enciende, apaga o consulta la bandera de plataforma `listas_precios` (MSF-977) SOLO en el entorno dev.
//
//   node scripts/listas-precios-dev.mjs encender --entorno dev
//   node scripts/listas-precios-dev.mjs apagar   --entorno dev
//   node scripts/listas-precios-dev.mjs estado   --entorno dev
//
// La bandera (`public.banderas_plataforma`, clave `listas_precios`) nace APAGADA en todo entorno y gobierna el motor de listas
// de precios por cliente: precio de la lista en ventas y tienda, asignación por cliente, masiva y por tipo, y la pestaña de ventas
// y margen por lista. Decisión tomada (delegada, MSF-977): se enciende SOLO en dev para verificar el recorrido; staging y
// producción quedan apagados y encenderlas exige una decisión nueva de Nicolás (orden dev, stg, prd; ver docs/listas-de-precios.md).
// Alternativa descartada: una migración que la encienda en todo entorno (prohibido por `scripts/banderas-sembradas.test.mjs`
// y riesgosa en producción).
//
// El script se NIEGA a operar (código de salida distinto de 0 y mensaje en castellano) si:
//   * no recibe `--entorno dev` explícito, o
//   * no puede demostrar que la conexión es la de dev.
//
// La conexión, las defensas contra un destino que no es dev disfrazado de dev y el marcador de dev están en el módulo común
// `scripts/banderas-dev.mjs` (los comparte con `scripts/tienda-pedidos-dev.mjs`); lo específico de esta bandera son la clave,
// el prefijo de las variables de entorno y los textos.

import {
  CONTENEDOR_DEV,
  ErrorEntorno,
  ORGS_DEMO_SEED,
  comandoPara,
  ejecutarComoScript,
  leerArgumentos as leerArgumentosComunes,
  pathToFileURL,
  principal as principalComun,
  resolverDestino as resolverDestinoComun,
  sqlMarcadorDev as sqlMarcadorDevComun,
  sqlPara as sqlParaComun,
} from './banderas-dev.mjs';

export const CLAVE_BANDERA = 'listas_precios';
export const PREFIJO_ENV = 'LISTAS_PRECIOS_DEV';
export { CONTENEDOR_DEV, ORGS_DEMO_SEED, ErrorEntorno };

export const USO = [
  'Uso: node scripts/listas-precios-dev.mjs <encender|apagar|estado> --entorno dev',
  'Solo opera en dev (MSF-977): staging y producción quedan apagados.',
].join('\n');

const NEGACION = 'La bandera listas_precios solo se enciende en dev; staging y producción quedan apagados (MSF-977).';
const MENSAJE_NO_EXISTE = '¿se aplicó la migración 20270340000000_listas_precios.sql?';

const OPCIONES = { clave: CLAVE_BANDERA, prefijoEnv: PREFIJO_ENV, uso: USO, negacion: NEGACION, mensajeNoExiste: MENSAJE_NO_EXISTE };

export function leerArgumentos(argv) {
  return leerArgumentosComunes(argv, USO);
}

export function resolverDestino(destino) {
  return resolverDestinoComun({ ...destino, prefijoEnv: PREFIJO_ENV, negacion: NEGACION });
}

export function sqlMarcadorDev(env = {}) {
  return sqlMarcadorDevComun(env, PREFIJO_ENV);
}

export function sqlPara(accion) {
  return sqlParaComun(CLAVE_BANDERA, accion);
}

export async function principal(argv, env = process.env, deps = {}) {
  return principalComun(OPCIONES, argv, env, deps);
}

export { comandoPara };

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  await ejecutarComoScript('scripts/listas-precios-dev.mjs', OPCIONES);
}
