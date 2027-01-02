import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { violacionesAxe } from '../../test/axe'

vi.setConfig({ testTimeout: 20000 })

const mocks = vi.hoisted(() => ({ rpc: vi.fn() }))
vi.mock('../../lib/supabase', () => ({ supabaseClient: { rpc: mocks.rpc } }))

// El buscador real se prueba aparte (BuscadorMostrador.test.tsx): acá se reemplaza por dos botones que agregan productos.
vi.mock('./BuscadorMostrador', () => ({
  BuscadorMostrador: ({ onAgregar, empresaId }: { onAgregar: (p: { producto_id: string; nombre: string }) => void; empresaId: string | null }) => (
    <div data-testid="buscador-productos" data-empresa={empresaId ?? ''}>
      <button type="button" onClick={() => onAgregar({ producto_id: 'p-1', nombre: 'Joystick' })}>Elegir Joystick</button>
      <button type="button" onClick={() => onAgregar({ producto_id: 'p-2', nombre: 'Cable HDMI' })}>Elegir Cable HDMI</button>
      <button type="button" onClick={() => { for (let n = 1; n <= 21; n++) onAgregar({ producto_id: `lote-${n}`, nombre: `Lote ${n}` }) }}>Elegir 21 productos</button>
    </div>
  ),
}))

import { aImporte, claveMensajero, normalizarMensajero, validarEnvioMoto, type EnvioMoto } from '../../lib/ventas/enviosMoto'
import { EnvioMotoDialog } from './EnvioMotoDialog'

const ELEGIBLE = { id: 'f-9', numero: '0003-00001300', empresa_id: 'e-1', empresa: 'San Javucho', fecha: '2026-10-08', cliente: 'Cliente Nuevo' }

const envio: EnvioMoto = {
  id: 'm-1', motivo: 'venta', mercaderia: 'Cerrado', comprobante_id: 'f-1', comprobante_numero: '0003-00001247', empresa_id: 'e-1', empresa: 'San Javucho',
  fecha: '2026-10-07', cliente: 'Kiosco La Esquina', mensajero: 'Moto 1', guia: 'M-2201', costo_envio: 3500.5, abono: 0,
  enviado: false, rendido: false, rendido_en: null, actualizado_en: '2026-10-07T10:00:00+00:00', puede_editar: true, puede_rendir: true, bloqueado_motivo: null,
}

const rpcPorDefecto = (extra: Record<string, unknown> = {}) => vi.fn(async (nombre: string) => {
  if (nombre in extra) return extra[nombre]
  if (nombre === 'comprobantes_para_envio_moto') return { data: [ELEGIBLE], error: null }
  if (nombre === 'registrar_envio_moto' || nombre === 'actualizar_envio_moto') return { data: { id: 'm-1' }, error: null }
  return { data: [], error: null }
})

const llamadas = (nombre: string) => mocks.rpc.mock.calls.filter(([n]) => n === nombre)

const abrirAlta = (props: Partial<Parameters<typeof EnvioMotoDialog>[0]> = {}) => {
  const alt = { onCerrar: vi.fn(), onGuardado: vi.fn(), ...props }
  render(<EnvioMotoDialog open empresaId={null} {...alt} />)
  return alt
}

const elegirFactura = async () => {
  fireEvent.keyDown(screen.getByRole('combobox', { name: /Comprobante/ }), { key: 'ArrowDown' })
  fireEvent.click(await screen.findByRole('option', { name: '0003-00001300 · Cliente Nuevo' }))
}

describe('lib de envíos en moto', () => {
  it('normaliza el mensajero y lo compara sin mayúsculas ni espacios sobrantes', () => {
    expect(normalizarMensajero('  Moto   1 ')).toBe('Moto 1')
    expect(claveMensajero(' MOTO 1')).toBe(claveMensajero('moto   1 '))
    expect(claveMensajero('Moto 1')).not.toBe(claveMensajero('Moto 2'))
  })

  it('acepta importes de 0 en adelante con hasta dos decimales (coma o punto) y rechaza el resto', () => {
    expect(aImporte('0')).toBe(0)
    expect(aImporte('1200,50')).toBe(1200.5)
    expect(aImporte(' 3.5 ')).toBe(3.5)
    for (const malo of ['', '-1', '1,234', 'abc', '1e3', '1.000,50']) expect(aImporte(malo)).toBeNull()
  })

  it('valida mensajero obligatorio e importes', () => {
    const base = { cliente: '', mensajero: '   ', guia: '', costo_envio: '-1', abono: '', enviado: false }
    expect(Object.keys(validarEnvioMoto(base, { requerido: true, elegido: false })).sort()).toEqual(['abono', 'comprobante', 'costo_envio', 'mensajero'])
    expect(validarEnvioMoto({ ...base, mensajero: 'Moto 1', costo_envio: '0', abono: '0' }, { requerido: false, elegido: false })).toEqual({})
  })
})

describe('EnvioMotoDialog · registrar', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.spyOn(console, 'error').mockImplementation(() => undefined)
    mocks.rpc.mockImplementation(rpcPorDefecto())
  })

  it('muestra los campos del diálogo y ofrece solo las facturas elegibles de la tienda del filtro', async () => {
    abrirAlta({ empresaId: 'e-1' })
    expect(screen.getByRole('dialog', { name: 'Registrar envío en moto' })).toBeInTheDocument()
    for (const campo of [/Comprobante/, /Mensajero/, 'Guía', /Costo de envío/, /Abona al recibir/]) {
      expect(screen.getByLabelText(campo)).toBeInTheDocument()
    }
    expect(screen.getByRole('checkbox', { name: 'Enviado' })).not.toBeChecked()
    await waitFor(() => expect(llamadas('comprobantes_para_envio_moto')[0]?.[1]).toEqual({ p_empresa_id: 'e-1', p_busqueda: null }))
    fireEvent.keyDown(screen.getByRole('combobox', { name: /Comprobante/ }), { key: 'ArrowDown' })
    expect(await screen.findByRole('option', { name: '0003-00001300 · Cliente Nuevo' })).toBeInTheDocument()
  })

  it('al tipear busca por número o cliente con espera', async () => {
    abrirAlta()
    await waitFor(() => expect(llamadas('comprobantes_para_envio_moto')).toHaveLength(1))
    fireEvent.change(screen.getByRole('combobox', { name: /Comprobante/ }), { target: { value: 'Nuevo' } })
    await waitFor(() => expect(llamadas('comprobantes_para_envio_moto').at(-1)?.[1]).toEqual({ p_empresa_id: null, p_busqueda: 'Nuevo' }))
  })

  it('una factura no elegible no se ofrece: sin resultados lo dice', async () => {
    mocks.rpc.mockImplementation(rpcPorDefecto({ comprobantes_para_envio_moto: { data: [], error: null } }))
    abrirAlta()
    fireEvent.keyDown(screen.getByRole('combobox', { name: /Comprobante/ }), { key: 'ArrowDown' })
    expect(await screen.findByText('No hay facturas con envío en moto sin registrar')).toBeInTheDocument()
  })

  it('valida mensajero vacío (solo espacios) e importes y no llama a la base', async () => {
    abrirAlta()
    await elegirFactura()
    fireEvent.change(screen.getByLabelText(/Mensajero/), { target: { value: '   ' } })
    fireEvent.change(screen.getByLabelText(/Costo de envío/), { target: { value: '-5' } })
    fireEvent.change(screen.getByLabelText(/Abona al recibir/), { target: { value: '1,234' } })
    fireEvent.click(screen.getByRole('button', { name: 'Registrar envío' }))
    expect(await screen.findByText('Escribí el nombre del mensajero.')).toBeInTheDocument()
    expect(screen.getByText(/costo de envío debe ser un importe de 0 en adelante/)).toBeInTheDocument()
    expect(screen.getByText(/Lo que abona al recibir debe ser un importe/)).toBeInTheDocument()
    expect(llamadas('registrar_envio_moto')).toHaveLength(0)
  })

  it('sin elegir factura pide elegirla', async () => {
    abrirAlta()
    fireEvent.change(screen.getByLabelText(/Mensajero/), { target: { value: 'Moto 1' } })
    fireEvent.click(screen.getByRole('button', { name: 'Registrar envío' }))
    expect(await screen.findByText('Elegí la factura del envío.')).toBeInTheDocument()
  })

  it('registra con mensajero normalizado, guía vacía como nula y avisa al padre', async () => {
    const { onGuardado } = abrirAlta()
    await elegirFactura()
    fireEvent.change(screen.getByLabelText(/Mensajero/), { target: { value: '  Moto   3 ' } })
    fireEvent.click(screen.getByRole('checkbox', { name: 'Enviado' }))
    fireEvent.click(screen.getByRole('button', { name: 'Registrar envío' }))
    await waitFor(() => expect(onGuardado).toHaveBeenCalledWith(false, false))
    expect(llamadas('registrar_envio_moto')[0][1]).toEqual({
      p_motivo: 'venta', p_comprobante_id: 'f-9', p_mensajero: 'Moto 3', p_guia: null, p_costo_envio: 0, p_abono: 0, p_enviado: true,
    })
  })

  it('traduce los errores de la base a castellano sin filtrar el detalle crudo', async () => {
    mocks.rpc.mockImplementation(rpcPorDefecto({ registrar_envio_moto: { data: null, error: { code: '23505', message: 'duplicate key value violates unique constraint "envios_moto_uq"' } } }))
    const { onGuardado } = abrirAlta()
    await elegirFactura()
    fireEvent.change(screen.getByLabelText(/Mensajero/), { target: { value: 'Moto 1' } })
    fireEvent.click(screen.getByRole('button', { name: 'Registrar envío' }))
    expect(await screen.findByText('Ese comprobante ya tiene un envío en moto registrado.')).toBeInTheDocument()
    expect(screen.queryByText(/duplicate key/)).not.toBeInTheDocument()
    expect(onGuardado).not.toHaveBeenCalled()
  })

  it('«Cancelar» cierra sin guardar', () => {
    const { onCerrar } = abrirAlta()
    fireEvent.click(screen.getByRole('button', { name: 'Cancelar' }))
    expect(onCerrar).toHaveBeenCalled()
  })

  it.each([320, 768, 1440])('no tiene violaciones de accesibilidad a %i px', async (ancho) => {
    Object.defineProperty(window, 'innerWidth', { configurable: true, writable: true, value: ancho })
    abrirAlta()
    await waitFor(() => expect(llamadas('comprobantes_para_envio_moto')).toHaveLength(1))
    expect(await violacionesAxe(document.body)).toEqual([])
  })
})

describe('EnvioMotoDialog · editar', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.spyOn(console, 'error').mockImplementation(() => undefined)
    mocks.rpc.mockImplementation(rpcPorDefecto())
  })

  it('abre con los valores actuales, el comprobante fijo y sin buscar facturas', () => {
    abrirAlta({ envio })
    expect(screen.getByRole('dialog', { name: 'Editar envío en moto' })).toBeInTheDocument()
    expect(screen.getByLabelText(/Mensajero/)).toHaveValue('Moto 1')
    expect(screen.getByLabelText('Guía')).toHaveValue('M-2201')
    expect(screen.getByLabelText(/Costo de envío/)).toHaveValue('3500,5')
    expect(screen.getByLabelText(/Abona al recibir/)).toHaveValue('0')
    expect(screen.getByLabelText('Comprobante')).toBeDisabled()
    expect(screen.getByLabelText('Comprobante')).toHaveValue('0003-00001247 · Kiosco La Esquina')
    expect(llamadas('comprobantes_para_envio_moto')).toHaveLength(0)
  })

  it('guarda con la versión leída y marca Enviado sin tocar lo rendido', async () => {
    const { onGuardado } = abrirAlta({ envio })
    fireEvent.click(screen.getByRole('checkbox', { name: 'Enviado' }))
    fireEvent.click(screen.getByRole('button', { name: 'Guardar cambios' }))
    await waitFor(() => expect(onGuardado).toHaveBeenCalledWith(true, false))
    const args = llamadas('actualizar_envio_moto')[0][1]
    expect(args).toEqual({
      p_id: 'm-1', p_mensajero: 'Moto 1', p_guia: 'M-2201', p_costo_envio: 3500.5, p_abono: 0, p_enviado: true,
      p_actualizado_en: '2026-10-07T10:00:00+00:00',
    })
    expect(args).not.toHaveProperty('p_rendido')
  })

  it.each(['40001', 'PT412'])('ante un conflicto ofrece «Recargar» (%s)', async (code) => {
    mocks.rpc.mockImplementation(rpcPorDefecto({ actualizar_envio_moto: { data: null, error: { code, message: 'x' } } }))
    const onRecargar = vi.fn()
    abrirAlta({ envio, onRecargar })
    fireEvent.click(screen.getByRole('button', { name: 'Guardar cambios' }))
    expect(await screen.findByText(/Otra persona modificó este envío/)).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Recargar' }))
    expect(onRecargar).toHaveBeenCalled()
  })

  it('un envío rendido que la base rechaza (55000) se explica como solo lectura', async () => {
    mocks.rpc.mockImplementation(rpcPorDefecto({ actualizar_envio_moto: { data: null, error: { code: '55000', message: 'El envío ya está rendido: no se puede editar' } } }))
    abrirAlta({ envio })
    fireEvent.click(screen.getByRole('button', { name: 'Guardar cambios' }))
    expect(await screen.findByText(/ya está rendido: no se puede editar/)).toBeInTheDocument()
  })

  it('una factura anulada después de cargar el envío (55000) se explica con el mensaje de la base', async () => {
    mocks.rpc.mockImplementation(rpcPorDefecto({ actualizar_envio_moto: { data: null, error: { code: '55000', message: 'La factura 0003-00001247 fue anulada: el envío en moto ya no se puede editar' } } }))
    abrirAlta({ envio })
    fireEvent.click(screen.getByRole('button', { name: 'Guardar cambios' }))
    expect(await screen.findByText(/fue anulada: el envío en moto ya no se puede editar/)).toBeInTheDocument()
  })
})

describe('EnvioMotoDialog · robustez', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('si falla la carga de facturas ofrece «Reintentar» y vuelve a pedirlas', async () => {
    const errorado = vi.spyOn(console, 'error').mockImplementation(() => {})
    let intento = 0
    mocks.rpc.mockImplementation(async (nombre: string) => {
      if (nombre === 'comprobantes_para_envio_moto') {
        intento += 1
        return intento === 1 ? { data: null, error: { code: 'XX000', message: 'detalle interno de la base' } } : { data: [ELEGIBLE], error: null }
      }
      return { data: [], error: null }
    })
    abrirAlta()
    const reintentar = await screen.findByRole('button', { name: 'Reintentar' })
    // En la consola queda solo el código, nunca el objeto crudo del error.
    expect(JSON.stringify(errorado.mock.calls)).not.toContain('detalle interno de la base')
    fireEvent.click(reintentar)
    await waitFor(() => expect(llamadas('comprobantes_para_envio_moto')).toHaveLength(2))
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Reintentar' })).not.toBeInTheDocument())
    errorado.mockRestore()
  })

  it('la guía no admite más de 100 caracteres', () => {
    mocks.rpc.mockImplementation(rpcPorDefecto())
    abrirAlta()
    expect(screen.getByLabelText('Guía')).toHaveAttribute('maxlength', '100')
  })

  it('mientras guarda no se cierra con Escape', async () => {
    let resolver: (valor: unknown) => void = () => {}
    mocks.rpc.mockImplementation((nombre: string) => {
      if (nombre === 'registrar_envio_moto') return new Promise((r) => { resolver = r })
      if (nombre === 'comprobantes_para_envio_moto') return Promise.resolve({ data: [ELEGIBLE], error: null })
      return Promise.resolve({ data: [], error: null })
    })
    const { onCerrar } = abrirAlta()
    await elegirFactura()
    fireEvent.change(screen.getByLabelText(/Mensajero/), { target: { value: 'Moto 1' } })
    fireEvent.click(screen.getByRole('button', { name: /Registrar/ }))
    await waitFor(() => expect(llamadas('registrar_envio_moto')).toHaveLength(1))
    fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Escape' })
    expect(onCerrar).not.toHaveBeenCalled()
    resolver({ data: { id: 'm-1' }, error: null })
  })

  describe('motivo del envío', () => {
    const DOS_TIENDAS = [{ id: 'e-1', nombre: 'San Javucho' }, { id: 'e-2', nombre: 'Mundo JC' }]

    beforeEach(() => {
      vi.clearAllMocks()
      vi.spyOn(console, 'error').mockImplementation(() => undefined)
      mocks.rpc.mockImplementation(rpcPorDefecto())
    })

    it('ofrece Venta, Cambio y Devolución, los tres habilitados con una tienda elegida', () => {
      abrirAlta({ empresaId: 'e-1', empresas: DOS_TIENDAS })
      const grupo = screen.getByRole('group', { name: 'Motivo del envío' })
      expect(within(grupo).getByRole('button', { name: 'Venta' })).toHaveAttribute('aria-pressed', 'true')
      expect(within(grupo).getByRole('button', { name: 'Cambio' })).toBeEnabled()
      expect(within(grupo).getByRole('button', { name: 'Devolución' })).toBeEnabled()
    })

    it('con «Todas las tiendas» y más de una, el Cambio también se deshabilita', () => {
      abrirAlta({ empresaId: null, empresas: DOS_TIENDAS })
      expect(screen.getByRole('button', { name: 'Cambio' })).toBeDisabled()
    })

    describe('Cambio con descuento de stock', () => {
      const abrirCambio = () => {
        const alt = abrirAlta({ empresaId: 'e-1', empresas: DOS_TIENDAS })
        fireEvent.click(screen.getByRole('button', { name: 'Cambio' }))
        fireEvent.change(screen.getByLabelText(/Mensajero/), { target: { value: 'Moto 3' } })
        fireEvent.change(screen.getByLabelText(/Cliente/), { target: { value: 'Marta Gómez' } })
        return alt
      }

      it('muestra «Productos que lleva» con el buscador de la tienda y no pide comprobante', () => {
        abrirCambio()
        expect(screen.getByRole('heading', { name: 'Productos que lleva' })).toBeInTheDocument()
        expect(screen.getByTestId('buscador-productos')).toHaveAttribute('data-empresa', 'e-1')
        expect(screen.queryByRole('combobox', { name: /Comprobante/ })).not.toBeInTheDocument()
        expect(screen.getByText(/Se descuentan del stock al registrar el envío/)).toBeInTheDocument()
      })

      it('sin productos no viaja a la base y pide elegir al menos uno', async () => {
        abrirCambio()
        fireEvent.click(screen.getByRole('button', { name: 'Registrar envío' }))
        expect(await screen.findByText('Elegí al menos un producto que lleva')).toBeInTheDocument()
        expect(llamadas('registrar_envio_moto')).toHaveLength(0)
      })

      it('registra el Cambio con sus productos y avisa que se descontó del stock', async () => {
        const alt = abrirCambio()
        fireEvent.click(screen.getByRole('button', { name: 'Elegir Joystick' }))
        fireEvent.click(screen.getByRole('button', { name: 'Elegir Cable HDMI' }))
        fireEvent.change(screen.getByLabelText('Cantidad de Joystick'), { target: { value: '2' } })
        fireEvent.click(screen.getByRole('button', { name: 'Registrar envío' }))
        await waitFor(() => expect(alt.onGuardado).toHaveBeenCalledWith(false, true))
        expect(llamadas('registrar_envio_moto')[0][1]).toEqual({
          p_motivo: 'cambio', p_cliente: 'Marta Gómez', p_empresa: 'e-1',
          p_items: [{ producto_id: 'p-1', cantidad: 2 }, { producto_id: 'p-2', cantidad: 1 }],
          p_mensajero: 'Moto 3', p_guia: null, p_costo_envio: 0, p_abono: 0, p_enviado: false,
        })
      })

      it('elegir dos veces el mismo producto suma una unidad y se puede quitar', () => {
        abrirCambio()
        fireEvent.click(screen.getByRole('button', { name: 'Elegir Joystick' }))
        fireEvent.click(screen.getByRole('button', { name: 'Elegir Joystick' }))
        expect(screen.getByLabelText('Cantidad de Joystick')).toHaveValue(2)
        fireEvent.click(screen.getByRole('button', { name: 'Quitar Joystick' }))
        expect(screen.queryByLabelText('Cantidad de Joystick')).not.toBeInTheDocument()
      })

      it('una cantidad fuera de 1 a 999 no viaja a la base', async () => {
        abrirCambio()
        fireEvent.click(screen.getByRole('button', { name: 'Elegir Joystick' }))
        fireEvent.change(screen.getByLabelText('Cantidad de Joystick'), { target: { value: '1000' } })
        fireEvent.click(screen.getByRole('button', { name: 'Registrar envío' }))
        expect(await screen.findByText('La cantidad de cada producto es un entero de 1 a 999')).toBeInTheDocument()
        expect(llamadas('registrar_envio_moto')).toHaveLength(0)
      })

      it('muestra «No hay stock suficiente» cuando la base lo rechaza', async () => {
        mocks.rpc.mockImplementation(rpcPorDefecto({ registrar_envio_moto: { data: null, error: { code: '23514', message: 'No hay stock suficiente' } } }))
        abrirCambio()
        fireEvent.click(screen.getByRole('button', { name: 'Elegir Joystick' }))
        fireEvent.click(screen.getByRole('button', { name: 'Registrar envío' }))
        expect(await screen.findByRole('alert')).toHaveTextContent('No hay stock suficiente')
      })

      it('admite hasta 20 productos: el 21.º se ignora', () => {
        abrirCambio()
        fireEvent.click(screen.getByRole('button', { name: 'Elegir 21 productos' }))
        expect(screen.getAllByLabelText(/^Cantidad de Lote/)).toHaveLength(20)
        expect(screen.queryByLabelText('Cantidad de Lote 21')).not.toBeInTheDocument()
      })

      it('repetir un producto que ya está en 999 no pasa de 999', () => {
        abrirCambio()
        fireEvent.click(screen.getByRole('button', { name: 'Elegir Joystick' }))
        fireEvent.change(screen.getByLabelText('Cantidad de Joystick'), { target: { value: '999' } })
        fireEvent.click(screen.getByRole('button', { name: 'Elegir Joystick' }))
        expect(screen.getByLabelText('Cantidad de Joystick')).toHaveValue(999)
      })

      it('otro error 23514 que no es de stock no se presenta como falta de stock', async () => {
        mocks.rpc.mockImplementation(rpcPorDefecto({ registrar_envio_moto: { data: null, error: { code: '23514', message: 'new row violates check constraint' } } }))
        abrirCambio()
        fireEvent.click(screen.getByRole('button', { name: 'Elegir Joystick' }))
        fireEvent.click(screen.getByRole('button', { name: 'Registrar envío' }))
        expect(await screen.findByRole('alert')).toHaveTextContent('No pudimos registrar el envío. Intentá de nuevo.')
      })

      it('al editar un Cambio no ofrece el buscador y muestra sus productos de solo lectura', async () => {
        mocks.rpc.mockImplementation(rpcPorDefecto({
          listar_items_envio_moto: { data: [{ id: 'i-1', sentido: 'lleva', producto_id: 'p-1', producto: 'Joystick', sku: null, cantidad: 2, resultado: null, cerrado_en: null }], error: null },
        }))
        abrirAlta({ envio: { ...envio, motivo: 'cambio', comprobante_id: null, comprobante_numero: null, cliente: 'Marta Gómez' } })
        expect(screen.queryByTestId('buscador-productos')).not.toBeInTheDocument()
        expect(await screen.findByText('Joystick × 2')).toBeInTheDocument()
        expect(screen.queryByLabelText('Cantidad de Joystick')).not.toBeInTheDocument()
      })
    })

    it('con «Todas las tiendas» y más de una, la Devolución se deshabilita y se pide elegir una tienda', () => {
      abrirAlta({ empresaId: null, empresas: DOS_TIENDAS })
      expect(screen.getByRole('button', { name: 'Devolución' })).toBeDisabled()
      expect(screen.getByText('Elegí una tienda para registrar un cambio o una devolución')).toBeInTheDocument()
    })

    it('con una sola tienda accesible la Devolución se habilita aunque el filtro sea «Todas»', () => {
      abrirAlta({ empresaId: null, empresas: [DOS_TIENDAS[0]] })
      expect(screen.getByRole('button', { name: 'Devolución' })).toBeEnabled()
    })

    it('una Devolución pide el cliente en lugar del comprobante, valida y registra con tienda y cliente sin espacios de más', async () => {
      const alt = abrirAlta({ empresaId: 'e-1', empresas: DOS_TIENDAS })
      fireEvent.click(screen.getByRole('button', { name: 'Devolución' }))
      expect(screen.queryByRole('combobox', { name: /Comprobante/ })).not.toBeInTheDocument()
      fireEvent.change(screen.getByLabelText(/Mensajero/), { target: { value: 'Moto 3' } })
      fireEvent.click(screen.getByRole('button', { name: 'Registrar envío' }))
      expect(await screen.findByText('Escribí el nombre del cliente.')).toBeInTheDocument()
      expect(llamadas('registrar_envio_moto')).toHaveLength(0)

      fireEvent.change(screen.getByLabelText(/Cliente/), { target: { value: '  Marta   Gómez ' } })
      fireEvent.click(screen.getByRole('button', { name: 'Registrar envío' }))
      await waitFor(() => expect(alt.onGuardado).toHaveBeenCalledWith(false, false))
      expect(llamadas('registrar_envio_moto')[0][1]).toEqual({
        p_motivo: 'devolucion', p_cliente: 'Marta Gómez', p_empresa: 'e-1',
        p_mensajero: 'Moto 3', p_guia: null, p_costo_envio: 0, p_abono: 0, p_enviado: false,
      })
    })

    it('muestra el error del servidor de una Devolución rechazada', async () => {
      mocks.rpc.mockImplementation(rpcPorDefecto({ registrar_envio_moto: { data: null, error: { code: '42501', message: 'x' } } }))
      abrirAlta({ empresaId: 'e-1', empresas: DOS_TIENDAS })
      fireEvent.click(screen.getByRole('button', { name: 'Devolución' }))
      fireEvent.change(screen.getByLabelText(/Mensajero/), { target: { value: 'Moto 3' } })
      fireEvent.change(screen.getByLabelText(/Cliente/), { target: { value: 'Marta Gómez' } })
      fireEvent.click(screen.getByRole('button', { name: 'Registrar envío' }))
      expect(await screen.findByRole('alert')).toHaveTextContent('Tu rol no puede registrar ni editar envíos en moto')
    })

    it('al editar una Devolución muestra su cliente (sin editarlo) y no ofrece el motivo', () => {
      abrirAlta({ envio: { ...envio, motivo: 'devolucion', comprobante_id: null, comprobante_numero: null, cliente: 'Marta Gómez' } })
      expect(screen.queryByRole('group', { name: 'Motivo del envío' })).not.toBeInTheDocument()
      expect(screen.getByLabelText('Cliente')).toBeDisabled()
      expect(screen.getByLabelText('Cliente')).toHaveValue('Marta Gómez')
    })
  })
})
