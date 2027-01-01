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

describe('higiene de avisos · toda emisión pasa por las funciones comunes', () => {
  const funciones = funcionesVigentes()

  it('las funciones comunes existen', () => {
    for (const nombre of ESCRIBEN_AVISOS) expect(funciones.has(nombre), nombre).toBe(true)
  })

  it('ninguna otra función escribe directo en avisos_pendientes', () => {
    const intrusas = [...funciones]
      .filter(([nombre, cuerpo]) => /insert\s+into\s+public\.avisos_pendientes/i.test(cuerpo) && !ESCRIBEN_AVISOS.has(nombre))
      .map(([nombre]) => nombre)
    expect(intrusas).toEqual([])
  })

  it('todo emisor private.emitir_aviso_* o private.emitir_notificacion_* llama a una función común', () => {
    const emisores = [...funciones].filter(([nombre]) => /^private\.emitir_(aviso|notificacion)_/.test(nombre))
    expect(emisores.length).toBeGreaterThan(0)
    const sinComun = emisores
      .filter(([, cuerpo]) => !/private\.emitir_(aviso|notificacion)\s*\(/i.test(cuerpo))
      .map(([nombre]) => nombre)
    expect(sinComun).toEqual([])
  })

  it('el guardián detecta una escritura directa (prueba del propio guardián)', () => {
    const intruso = 'private.emitir_aviso_nuevo() returns void as $$ insert into public.avisos_pendientes (x) values (1); $$;'
    expect(/insert\s+into\s+public\.avisos_pendientes/i.test(intruso)).toBe(true)
    expect(/private\.emitir_(aviso|notificacion)\s*\(/i.test(intruso)).toBe(false)
  })
})
