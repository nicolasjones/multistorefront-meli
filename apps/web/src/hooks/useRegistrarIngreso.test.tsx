import { act, renderHook } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({ rpc: vi.fn(), activos: vi.fn() }))

vi.mock('../lib/supabase', () => ({ supabaseClient: { rpc: mocks.rpc } }))
vi.mock('../lib/depositos', () => ({ listarDepositosActivos: mocks.activos }))

import { useRegistrarIngreso } from './useRegistrarIngreso'

const parametros = {
  empresaId: '11111111-1111-1111-1111-111111111111',
  depositoId: 'dep-1',
  proveedorId: '22222222-2222-2222-2222-222222222222',
  fecha: '2026-10-21',
  comprobante: '  R-1  ',
  lineas: [{ producto_id: '33333333-3333-3333-3333-333333333333', cantidad: '2', costo_unitario_usd: '10.50' }],
  actualizarCosto: true,
  claveIdempotencia: '44444444-4444-4444-4444-444444444444',
}

describe('useRegistrarIngreso', () => {
  beforeEach(() => vi.clearAllMocks())

  it('envía la RPC con las líneas normalizadas y la clave de idempotencia', async () => {
    mocks.rpc.mockResolvedValue({ data: { id: 'ingreso-1' }, error: null })
    const { result } = renderHook(() => useRegistrarIngreso())

    let respuesta: Awaited<ReturnType<typeof result.current.registrar>>
    await act(async () => {
      respuesta = await result.current.registrar(parametros)
    })

    expect(mocks.rpc).toHaveBeenCalledWith('registrar_ingreso_mercaderia', {
      p_empresa: parametros.empresaId,
      p_nombre_compra: null,
      p_proveedor: parametros.proveedorId,
      p_fecha: parametros.fecha,
      p_comprobante: 'R-1',
      p_lineas: [{ producto_id: parametros.lineas[0].producto_id, cantidad: 2, costo_unitario_usd: 10.5 }],
      p_actualizar_costo: true,
      p_clave_idempotencia: parametros.claveIdempotencia,
      p_deposito: 'dep-1',
    })
    expect(respuesta!.ok).toBe(true)
  })

  it('a nombre de un nombre de compra manda p_nombre_compra y deja la empresa en nulo', async () => {
    mocks.rpc.mockResolvedValue({ data: { id: 'ingreso-2' }, error: null })
    const { result } = renderHook(() => useRegistrarIngreso())
    await act(async () => {
      await result.current.registrar({ ...parametros, empresaId: null, nombreCompraId: '55555555-5555-5555-5555-555555555555' })
    })
    expect(mocks.rpc).toHaveBeenCalledWith('registrar_ingreso_mercaderia', expect.objectContaining({
      p_empresa: null,
      p_nombre_compra: '55555555-5555-5555-5555-555555555555',
    }))
  })

  it('devuelve el error de la RPC sin lanzar', async () => {
    mocks.rpc.mockResolvedValue({ data: null, error: { code: '42501', message: 'sin permiso' } })
    const { result } = renderHook(() => useRegistrarIngreso())
    await act(async () => {
      const respuesta = await result.current.registrar(parametros)
      expect(respuesta.ok).toBe(false)
    })
  })

  // El panel puede publicarse antes que la migración que agrega `p_deposito`.
  describe('con la base todavía sin `p_deposito`', () => {
    const sinFuncion = { data: null, error: { code: 'PGRST202', message: 'Could not find the function' } }

    it('si el elegido es el depósito por defecto, reintenta sin él', async () => {
      mocks.activos.mockResolvedValue([{ id: 'dep-1', nombre: 'Principal', por_defecto: true }])
      mocks.rpc.mockResolvedValueOnce(sinFuncion).mockResolvedValueOnce({ data: { id: 'i-3' }, error: null })
      const { result } = renderHook(() => useRegistrarIngreso())
      await act(async () => { expect((await result.current.registrar(parametros)).ok).toBe(true) })
      expect(mocks.rpc).toHaveBeenCalledTimes(2)
      expect(mocks.rpc.mock.calls[1][1]).not.toHaveProperty('p_deposito')
    })

    it('si el elegido no es el por defecto, no registra en otro depósito', async () => {
      mocks.activos.mockResolvedValue([{ id: 'dep-2', nombre: 'Principal', por_defecto: true }])
      mocks.rpc.mockResolvedValue(sinFuncion)
      const { result } = renderHook(() => useRegistrarIngreso())
      await act(async () => {
        const respuesta = await result.current.registrar(parametros)
        expect(respuesta).toMatchObject({ ok: false, error: { code: 'MSF_DEPOSITO_NO_DISPONIBLE' } })
      })
      expect(mocks.rpc).toHaveBeenCalledTimes(1)
    })
  })
})
