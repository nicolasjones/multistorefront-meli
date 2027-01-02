import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { SEGMENTOS_DESTINO, validarDestino } from './destinoNotificacion'

describe('validarDestino (RF-NOT-03-6)', () => {
  it.each([
    '/',
    '/consultas',
    '/consultas?consulta=c1000000-0000-0000-0000-000000000001',
    '/stock/ordenes-compra?orden=c1000000-0000-0000-0000-000000000001',
    '/ventas/comprobantes/a1b2-c3',
    '/ventas/presupuestos',
    '/stock',
  ])('acepta %s', (destino) => {
    expect(validarDestino(destino)).toBe(destino)
  })

  it.each([
    ['nulo', null],
    ['indefinido', undefined],
    ['vacío', ''],
    ['sin barra inicial', 'consultas'],
    ['//host', '//evil.com'],
    ['URL absoluta', 'https://evil.com/consultas'],
    ['esquema de script', `${'java'}${'script:alert(1)'}`],
    ['segmento con puntos', '/ventas/../admin'],
    ['espacio', '/ventas/a b'],
    ['salto de línea', '/ventas\n/x'],
    ['barra invertida', '/ventas\\x'],
    ['primer segmento desconocido', '/productos'],
    ['query con otra clave', '/consultas?redirigir=1'],
    ['query sin valor', '/consultas?consulta'],
    ['mezcla con otra clave', '/consultas?consulta=1&otra=2'],
    ['query con una clave no permitida en órdenes', '/stock/ordenes-compra?ver=1'],
    ['más de 200 caracteres', `/ventas/${'a'.repeat(200)}`],
  ])('rechaza %s', (_nombre, destino) => {
    expect(validarDestino(destino)).toBeNull()
  })

  it('cada primer segmento permitido existe como ruta de la aplicación', () => {
    const app = readFileSync(join(__dirname, '../../App.tsx'), 'utf8')
    for (const segmento of SEGMENTOS_DESTINO) {
      const patron = segmento === '' ? '<Route index ' : `path="/${segmento}`
      expect(app.includes(patron), `falta la ruta «${segmento || 'Inicio'}» en App.tsx`).toBe(true)
    }
  })
})
