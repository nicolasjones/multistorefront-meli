import { beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({ rpc: vi.fn() }))
vi.mock('./supabase', () => ({ supabaseClient: { rpc: mocks.rpc } }))

import {
  FILTROS_CONTROL_VACIOS, guardarPublicacionControl, listarPublicacionesControl, mensajeDeErrorControl, parsearCantidad,
  textoFechaControl, validarPublicacion, type FormularioPublicacion,
} from './controlPublicaciones'

const FORM: FormularioPublicacion = {
  empresaIds: ['e1'], productoId: 'p1', cantidadTexto: '1', referencia: '', accion: 'Subida', cuenta: 'M1', sumaStock: false, estado: 'Revisar',
}

describe('control de publicaciones: validación del formulario', () => {
  it('acepta un alta mínima', () => {
    expect(validarPublicacion(FORM)).toEqual({})
  })

  it('exige producto, cuenta y tienda', () => {
    const errores = validarPublicacion({ ...FORM, productoId: '', cuenta: '  ', empresaIds: [] })
    expect(errores.producto).toBe('Falta el producto.')
    expect(errores.cuenta).toBeTruthy()
    expect(errores.empresa).toBeTruthy()
  })

  it.each(['0', '', '1,5', '-3', '100001', 'abc'])('rechaza la cantidad «%s»', (texto) => {
    expect(parsearCantidad(texto)).toBeNull()
    expect(validarPublicacion({ ...FORM, cantidadTexto: texto }).cantidad).toBeTruthy()
  })

  it('acepta cantidades enteras entre 1 y 100000', () => {
    expect(parsearCantidad('1')).toBe(1)
    expect(parsearCantidad('100000')).toBe(100000)
  })

  it('limita la referencia a 300 caracteres y la cuenta a 60', () => {
    expect(validarPublicacion({ ...FORM, referencia: 'a'.repeat(301) }).referencia).toBeTruthy()
    expect(validarPublicacion({ ...FORM, referencia: 'a'.repeat(300) }).referencia).toBeUndefined()
    expect(validarPublicacion({ ...FORM, cuenta: 'a'.repeat(61) }).cuenta).toBeTruthy()
  })
})

describe('control de publicaciones: mensajes del servidor', () => {
  it('traduce los códigos conocidos', () => {
    expect(mensajeDeErrorControl({ code: 'PT409' })).toBe('Esa publicación ya está registrada')
    expect(mensajeDeErrorControl({ code: 'PT412' })).toMatch(/editó esta publicación/)
    expect(mensajeDeErrorControl({ code: '54000' })).toMatch(/demasiados cambios/)
  })

  it('muestra una validación conocida y oculta cualquier otro texto del servidor', () => {
    expect(mensajeDeErrorControl({ code: '22023', message: 'Falta el producto.' })).toBe('Falta el producto.')
    expect(mensajeDeErrorControl({ code: '22023', message: 'La referencia no es válida: quitá lo que sigue a «?» o «#»' })).toMatch(/quitá lo que sigue/)
    expect(mensajeDeErrorControl({ code: '22023', message: 'violates check constraint "x"' })).toBe('No pudimos guardar la publicación. Intentá de nuevo.')
    expect(mensajeDeErrorControl({ message: 'select * from secretos' })).toBe('No pudimos guardar la publicación. Intentá de nuevo.')
  })
})

describe('control de publicaciones: formato y llamadas', () => {
  beforeEach(() => { vi.clearAllMocks() })

  it('muestra el día sin correrlo por la zona horaria', () => {
    expect(textoFechaControl('2026-12-31', '2026-12-31')).toBe('31/12')
    expect(textoFechaControl('2025-12-31', '2026-01-02')).toBe('31/12/2025')
    expect(textoFechaControl('basura')).toBe('')
  })

  it('el listado manda el período, salvo que haya Desde–hasta (que lo reemplazan)', async () => {
    mocks.rpc.mockResolvedValue({ data: [], error: null })
    await listarPublicacionesControl({ ...FILTROS_CONTROL_VACIOS, periodo: 'hoy' }, null)
    expect(mocks.rpc.mock.calls[0][1]).toMatchObject({ p_periodo: 'hoy', p_desde: null, p_texto: null, p_limite: 50 })
    await listarPublicacionesControl({ ...FILTROS_CONTROL_VACIOS, periodo: 'hoy', desde: '2026-12-01' }, { fecha: '2026-12-02', creado: '2026-12-02T10:00:00Z', id: 'x' })
    expect(mocks.rpc.mock.calls[1][1]).toMatchObject({ p_periodo: null, p_desde: '2026-12-01', p_cursor_fecha: '2026-12-02', p_cursor_creado: '2026-12-02T10:00:00Z', p_cursor_id: 'x' })
  })

  it('guardar manda solo lo que el cliente puede decidir: ni fecha ni responsable', async () => {
    mocks.rpc.mockResolvedValue({ data: { id: 'n1', updated_at: 't', hubo_cambios: true }, error: null })
    const r = await guardarPublicacionControl({
      id: null, empresaId: 'e1', productoId: 'p1', cuentaNombre: ' M1 ', accion: 'Subida', cantidad: 2, sumaStock: true, estado: 'Revisar',
      referencia: '  ', actualizadoEn: null,
    })
    expect(r).toEqual({ id: 'n1', actualizadoEn: 't', huboCambios: true })
    const args = mocks.rpc.mock.calls[0][1] as Record<string, unknown>
    expect(Object.keys(args)).not.toContain('p_fecha')
    expect(Object.keys(args)).not.toContain('p_cargado_por')
    expect(args).toMatchObject({ p_cuenta_nombre: 'M1', p_referencia: null, p_suma_stock: true, p_id: null })
  })

  it('propaga el error del servidor', async () => {
    mocks.rpc.mockResolvedValue({ data: null, error: { code: 'PT409' } })
    await expect(guardarPublicacionControl({
      id: null, empresaId: 'e1', productoId: 'p1', cuentaNombre: 'M1', accion: 'Subida', cantidad: 1, sumaStock: false, estado: 'Revisar',
      referencia: 'MLA1', actualizadoEn: null,
    })).rejects.toMatchObject({ code: 'PT409' })
  })
})
