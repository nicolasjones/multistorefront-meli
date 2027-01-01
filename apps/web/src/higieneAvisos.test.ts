import { readdirSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'

// Regla para todo aviso nuevo (RF-NOT-04-7): se emite por las funciones comunes (`private.emitir_aviso` para la cola de correo,
// `private.emitir_notificacion` para la campana). Este guardián lee las migraciones y falla si aparece otra vía de escritura
// en `public.avisos_pendientes` o un emisor `emitir_aviso_*` que no pase por ellas.
const MIGRACIONES = path.resolve(__dirname, '../../../supabase/migrations')

// Funciones que pueden escribir en la cola/campana directamente.
const ESCRIBEN_AVISOS = new Set(['private.emitir_aviso', 'private.emitir_notificacion', 'private.avisar_alertas_inicio'])

function funcionesVigentes(): Map<string, string> {
  const vigentes = new Map<string, string>()
  for (const archivo of readdirSync(MIGRACIONES).filter((f) => f.endsWith('.sql')).sort()) {
    const sql = readFileSync(path.join(MIGRACIONES, archivo), 'utf8')
    for (const trozo of sql.split(/^create (?:or replace )?function /im).slice(1)) {
      const nombre = /^([a-z_]+\.[a-z_0-9]+)\s*\(/i.exec(trozo)?.[1]
      if (nombre) vigentes.set(nombre.toLowerCase(), trozo)
    }
  }
  return vigentes
}

function escrituraDirecta(funciones: Map<string, string>): string[] {
  return [...funciones]
    .filter(([nombre, cuerpo]) => /insert\s+into\s+public\.avisos_pendientes/i.test(cuerpo) && !ESCRIBEN_AVISOS.has(nombre))
    .map(([nombre]) => nombre)
}

function emisoresSinFuncionComun(funciones: Map<string, string>): string[] {
  return [...funciones]
    .filter(([nombre, cuerpo]) => /^private\.emitir_(aviso|notificacion)_/.test(nombre) && !/private\.emitir_(aviso|notificacion)\s*\(/i.test(cuerpo))
    .map(([nombre]) => nombre)
}

describe('higiene de avisos · toda emisión pasa por las funciones comunes', () => {
  const funciones = funcionesVigentes()

  it('las funciones comunes existen', () => {
    for (const nombre of ESCRIBEN_AVISOS) expect(funciones.has(nombre), nombre).toBe(true)
  })

  it('ninguna otra función escribe directo en avisos_pendientes', () => {
    expect(escrituraDirecta(funciones)).toEqual([])
  })

  it('todo emisor private.emitir_aviso_* o private.emitir_notificacion_* llama a una función común', () => {
    expect([...funciones.keys()].some((n) => /^private\.emitir_aviso_/.test(n))).toBe(true)
    expect(emisoresSinFuncionComun(funciones)).toEqual([])
  })

  it('el guardián detecta una escritura directa y un emisor que no usa las funciones comunes', () => {
    const sintetico = new Map([
      ['private.emitir_aviso_nuevo', 'insert into public.avisos_pendientes (x) values (1);'],
      ['private.emitir_aviso_bueno', 'select private.emitir_aviso(\'t\', null, null);'],
      ['private.emitir_aviso', 'insert into public.avisos_pendientes (x) values (1);'],
    ])
    expect(escrituraDirecta(sintetico)).toEqual(['private.emitir_aviso_nuevo'])
    expect(emisoresSinFuncionComun(sintetico)).toEqual(['private.emitir_aviso_nuevo'])
  })
})
