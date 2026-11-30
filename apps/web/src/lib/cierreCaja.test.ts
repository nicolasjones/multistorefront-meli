import { beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({ rpc: vi.fn() }))
vi.mock('./supabase', () => ({ supabaseClient: { rpc: mocks.rpc } }))

import {
  MENSAJE_CAJA_CERRADA,
  cerrarCaja,
  esErrorDeCajaCerrada,
  mensajeDeErrorCierreCaja,
  reabrirCaja,
  validarMotivoReapertura,
} from './cierreCaja'

describe('cerrarCaja y reabrirCaja (el día y el motivo los resuelve la base)', () => {
  beforeEach(() => vi.clearAllMocks())

  it('sin fecha manda null y devuelve el día que cerró la base (zona de la organización)', async () => {
    mocks.rpc.mockResolvedValue({ data: { fecha: '2027-01-05' }, error: null })
    expect(await cerrarCaja('e-1')).toEqual({ fecha: '2027-01-05' })
    expect(mocks.rpc).toHaveBeenCalledWith('cerrar_caja', { p_empresa_id: 'e-1', p_fecha: null })
  })

  it('reabrir manda el motivo recortado', async () => {
    mocks.rpc.mockResolvedValue({ data: null, error: null })
    await reabrirCaja('k-1', '  Cobro mal cargado  ')
    expect(mocks.rpc).toHaveBeenCalledWith('reabrir_caja', { p_cierre_id: 'k-1', p_motivo: 'Cobro mal cargado' })
  })

  it('propaga el error de la base', async () => {
    mocks.rpc.mockResolvedValue({ data: null, error: { code: '42501' } })
    await expect(cerrarCaja('e-1')).rejects.toEqual({ code: '42501' })
  })
})

describe('validarMotivoReapertura', () => {
  it('exige un motivo y acota el largo', () => {
    expect(validarMotivoReapertura('   ')).toBe('Escribí el motivo de la reapertura.')
    expect(validarMotivoReapertura('x'.repeat(301))).toBe('El motivo admite hasta 300 caracteres.')
    expect(validarMotivoReapertura('Cobro mal cargado')).toBeNull()
  })
})

describe('mensajeDeErrorCierreCaja (convención PT404 / PT409)', () => {
  beforeEach(() => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined)
  })

  it('acepta el código viejo y el nuevo de «no existe»', () => {
    for (const code of ['P0002', 'PT404']) {
      expect(mensajeDeErrorCierreCaja({ code }, 'x')).toBe('Ese cierre o esa tienda no existe o no pertenece a tu organización.')
    }
  })

  it('traduce la caja cerrada (55000 / PT409) sin mostrar el mensaje del servidor', () => {
    for (const code of ['55000', 'PT409']) {
      const falla = { code, message: 'La caja de ese día está cerrada; reabrila para registrar o modificar cobros' }
      expect(esErrorDeCajaCerrada(falla)).toBe(true)
      expect(mensajeDeErrorCierreCaja(falla, 'x')).toBe(MENSAJE_CAJA_CERRADA)
    }
  })

  it('otro conflicto de estado no se confunde con la caja cerrada', () => {
    expect(esErrorDeCajaCerrada({ code: 'PT409', message: 'La factura está anulada' })).toBe(false)
    expect(esErrorDeCajaCerrada({ code: '22023', message: 'La caja de ese día está cerrada' })).toBe(false)
  })
})
