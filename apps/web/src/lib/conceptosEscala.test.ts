import { describe, expect, it } from 'vitest'
import { type ConceptoEscala, formatearPct, mensajeDeErrorConcepto, parsearNumero, validarConcepto } from './conceptosEscala'

const existentes: ConceptoEscala[] = [{ id: 'c-1', nombre: 'Caja', unidades: 10, descuentoPct: 10, enUso: 0 }]

describe('parsearNumero y formatearPct', () => {
  it('acepta coma o punto y rechaza lo que no es un número', () => {
    expect(parsearNumero('2,5')).toBe(2.5)
    expect(parsearNumero(' 10 ')).toBe(10)
    expect(parsearNumero('')).toBeNull()
    expect(parsearNumero('-1')).toBeNull()
    expect(parsearNumero('1e3')).toBeNull()
    expect(parsearNumero('abc')).toBeNull()
  })
  it('formatea el % con coma', () => {
    expect(formatearPct(2.5)).toBe('2,5')
  })
})

describe('validarConcepto (RF-PRE-26-1/2, CA-PRE-26-3)', () => {
  const ok = (nombre: string, u: string, p: string, ignorar: string | null = null) => validarConcepto(nombre, u, p, existentes, ignorar)

  it('recorta el nombre y devuelve números', () => {
    expect(ok('  Pack ', '5', '2,5')).toEqual({ ok: true, datos: { nombre: 'Pack', unidades: 5, descuentoPct: 2.5 } })
  })
  it('límites del nombre: 60 sí, 61 no, vacío no', () => {
    expect(ok('x'.repeat(60), '5', '5').ok).toBe(true)
    expect(ok('x'.repeat(61), '5', '5')).toMatchObject({ ok: false })
    expect(ok('   ', '5', '5')).toMatchObject({ ok: false })
  })
  it('rechaza el nombre repetido sin distinguir mayúsculas ni espacios, salvo el propio concepto', () => {
    expect(ok(' CAJA ', '12', '5')).toMatchObject({ ok: false, mensaje: 'Ya existe un concepto con ese nombre.' })
    expect(ok(' CAJA ', '12', '5', 'c-1').ok).toBe(true)
  })
  it('límites de unidades: 2 y 100000 sí; 1, 100001, decimales y vacío no', () => {
    expect(ok('A', '2', '0').ok).toBe(true)
    expect(ok('A', '100000', '0').ok).toBe(true)
    for (const u of ['1', '0', '100001', '2,5', '']) expect(ok('A', u, '5')).toMatchObject({ ok: false })
  })
  it('límites del %: 0 y 99,999999999 sí; 100, 10 decimales, negativo y vacío no', () => {
    expect(ok('A', '5', '0').ok).toBe(true)
    expect(ok('A', '5', '99,999999999').ok).toBe(true)
    for (const p of ['100', '1,0000000001', '-1', '']) expect(ok('A', '5', p)).toMatchObject({ ok: false })
  })
})

describe('mensajeDeErrorConcepto', () => {
  it('traduce 42501, muestra el mensaje de 22023 y PT404 y oculta el resto', () => {
    expect(mensajeDeErrorConcepto({ code: '42501' })).toBe('Tu rol no puede cambiar los conceptos de escala.')
    expect(mensajeDeErrorConcepto({ code: '22023', message: 'Ya existe un concepto con ese nombre.' })).toBe('Ya existe un concepto con ese nombre.')
    expect(mensajeDeErrorConcepto({ code: 'PT404', message: 'El concepto no existe' })).toBe('El concepto no existe')
    expect(mensajeDeErrorConcepto({ code: '23505', message: 'detalle interno' })).toBe('No pudimos guardar el concepto. Probá de nuevo.')
    expect(mensajeDeErrorConcepto({ code: '23505', hint: 'unidades_repetidas', message: 'El cambio dejaría 2 producto(s) con dos escalas desde las mismas unidades: no se aplicó nada.' }))
      .toBe('El cambio dejaría 2 producto(s) con dos escalas desde las mismas unidades: no se aplicó nada.')
    expect(mensajeDeErrorConcepto({ code: '40001', message: 'detalle interno' })).toContain('tocá «Listo» otra vez')
    expect(mensajeDeErrorConcepto(null)).toBe('No pudimos guardar el concepto. Probá de nuevo.')
  })
})
