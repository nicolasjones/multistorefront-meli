import { describe, expect, it, vi } from 'vitest'
import type { ConceptoEscala } from './conceptosEscala'
import { type FilaEscalasListado, conEscalaCambiada, contarEscalasProductosRpc, listarEscalasProductosRpc, textoCelda, valorDeCelda } from './escalasListado'

const caja: ConceptoEscala = { id: 'c-1', nombre: 'Caja', unidades: 10, descuentoPct: 10, enUso: 2 }
const fila = (escalas: FilaEscalasListado['escalas']): FilaEscalasListado => ({ productoId: 'p-1', sku: 'S-1', nombre: 'Joystick', ordenNombre: 'joystick', escalas })

describe('valorDeCelda', () => {
  it('sin la escala del concepto no hay valor', () => {
    expect(valorDeCelda(fila([]), caja)).toEqual({ tipo: 'sin_escala' })
    expect(textoCelda({ tipo: 'sin_escala' })).toBe('—')
  })
  it('con unidades propias rige lo propio y lo que falta viene del general', () => {
    const v = valorDeCelda(fila([{ conceptoId: 'c-1', unidadesPropias: 12, descuentoPropio: null }]), caja)
    expect(v).toEqual({ tipo: 'propio', unidades: 12, descuento: 10 })
    expect(textoCelda(v)).toBe('12 u. · 10 %')
  })
  it('sin valores propios rige el general', () => {
    expect(valorDeCelda(fila([{ conceptoId: 'c-1', unidadesPropias: null, descuentoPropio: null }]), caja)).toEqual({ tipo: 'general', unidades: 10, descuento: 10 })
  })
  it('el decimal se muestra con coma', () => {
    expect(textoCelda({ tipo: 'propio', unidades: 5, descuento: 7.5 })).toBe('5 u. · 7,5 %')
  })
})

describe('conEscalaCambiada', () => {
  const otra = { conceptoId: 'c-2', concepto: 'Pack', unidadesGeneral: 5, descuentoGeneral: 5, unidades: '', descuento: '' }
  it('agrega la escala del concepto conservando las demás', () => {
    const r = conEscalaCambiada([otra], caja, { unidades: '12', descuento: '' })
    expect(r.map((e) => e.conceptoId)).toEqual(['c-2', 'c-1'])
    expect(r[1]).toMatchObject({ unidades: '12', descuento: '', unidadesGeneral: 10 })
  })
  it('reemplaza la existente y la quita con null', () => {
    const actual = { ...otra, conceptoId: 'c-1', unidades: '9' }
    expect(conEscalaCambiada([actual], caja, { unidades: '12', descuento: '' })).toHaveLength(1)
    expect(conEscalaCambiada([actual, otra], caja, null).map((e) => e.conceptoId)).toEqual(['c-2'])
  })
})

describe('RPC del listado', () => {
  it('manda búsqueda, filtro y cursor y arma las filas', async () => {
    const rpc = vi.fn().mockResolvedValue({ data: [{ producto_id: 'p-1', sku: null, nombre: 'A', orden_nombre: 'a', escalas: [{ concepto_id: 'c-1', unidades_propias: 6, descuento_propio: '7.5' }] }], error: null })
    const filas = await listarEscalasProductosRpc({ rpc } as never, { buscar: ' joy ', soloPropios: true, despues: { orden: 'a', id: 'p-0' } }, 50)
    expect(rpc).toHaveBeenCalledWith('listar_escalas_productos', { p_buscar: 'joy', p_solo_propios: true, p_despues_orden: 'a', p_despues_id: 'p-0', p_limite: 50 })
    // La empresa activa no entra en la consulta: solo estos parámetros.
    expect(Object.keys(rpc.mock.calls[0][1]).sort()).toEqual(['p_buscar', 'p_despues_id', 'p_despues_orden', 'p_limite', 'p_solo_propios'])
    expect(filas[0].escalas[0]).toEqual({ conceptoId: 'c-1', unidadesPropias: 6, descuentoPropio: 7.5 })
  })
  it('un error de la base se propaga', async () => {
    const rpc = vi.fn().mockResolvedValue({ data: null, error: { code: '42501' } })
    await expect(listarEscalasProductosRpc({ rpc } as never, { buscar: '', soloPropios: false, despues: null })).rejects.toMatchObject({ code: '42501' })
    await expect(contarEscalasProductosRpc({ rpc } as never, { buscar: '', soloPropios: false })).rejects.toMatchObject({ code: '42501' })
  })
  it('el conteo lee total y con propios', async () => {
    const rpc = vi.fn().mockResolvedValue({ data: [{ total: 10, con_propios: 3 }], error: null })
    expect(await contarEscalasProductosRpc({ rpc } as never, { buscar: '', soloPropios: false })).toEqual({ total: 10, conPropios: 3 })
    expect(rpc).toHaveBeenCalledWith('contar_escalas_productos', { p_buscar: null, p_solo_propios: false })
  })
})
