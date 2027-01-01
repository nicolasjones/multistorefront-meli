import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({
  empresa: vi.fn(),
  regla: vi.fn(),
  rpc: vi.fn(),
  nivel: vi.fn(),
  setWarnWhen: vi.fn(),
  estadoCotizacion: vi.fn(),
}))
vi.mock('../../hooks/useCotizacion', () => ({
  useEstadoCotizacion: (empresaId: string | null, habilitado: boolean) => mocks.estadoCotizacion(empresaId, habilitado),
}))

vi.mock('@refinedev/core', () => ({ useWarnAboutChange: () => ({ setWarnWhen: mocks.setWarnWhen }) }))
vi.mock('../../hooks/useNivelSeccion', () => ({ useNivelSeccion: (seccion: string) => ({ nivel: mocks.nivel(seccion), isLoading: false }) }))
vi.mock('../../hooks/useCotizacionInicial', () => ({
  useCotizacionInicial: () => ({ cotizacion: { valor: 1465, fecha: '2026-09-25T15:00:00Z' }, cargando: false, hayError: false, recargar: vi.fn() }),
}))
vi.mock('../../hooks/useEmpresasAccesibles', () => ({
  useEmpresasAccesibles: () => ({
    empresas: [
      { id: 'e-1', nombre: 'San Javucho', esActiva: false, rolId: null },
      { id: 'e-2', nombre: 'Mundo JC', esActiva: true, rolId: null },
    ],
    empresaActivaId: 'e-2',
    isLoading: false,
    isError: false,
    refetch: vi.fn(),
  }),
}))
vi.mock('../../components/pagina/ContextoOrganizacionActiva', () => ({ ContextoOrganizacionActiva: () => null }))
vi.mock('../../lib/supabase', () => ({
  supabaseClient: {
    schema: () => ({
      from: (tabla: string) => ({
        select: () => ({
          eq: (_columna: string, valor: string) => ({
            maybeSingle: () => (tabla === 'empresas' ? mocks.empresa(valor) : mocks.regla(valor)),
          }),
        }),
      }),
    }),
    // `guardar` usa `.single()`; la vista previa espera el resultado directo.
    rpc: (nombre: string, args: unknown) => {
      // La ficha de la empresa sale de la RPC `empresa_datos` (la tabla reserva CUIT, correo y WhatsApp a la sección `empresas`).
      const resultado = nombre === 'empresa_datos'
        ? Promise.resolve(mocks.empresa((args as { p_empresa: string }).p_empresa)).then((r: { data: unknown; error: unknown }) => ({ data: r.data ? [r.data] : [], error: r.error }))
        : mocks.rpc(nombre, args)
      return { single: () => resultado, then: (ok: (v: unknown) => unknown, ko: (e: unknown) => unknown) => Promise.resolve(resultado).then(ok, ko) }
    },
  },
}))

import { EmpresaPrecios } from './precios'

const empresas: Record<string, { id: string; nombre: string }> = {
  'e-2': { id: 'e-2', nombre: 'Mundo JC' },
  'e-1': { id: 'e-1', nombre: 'San Javucho' },
}
const filasPara = (args: { p_empresa: string; p_base: string; p_ajuste_pct: number }) => [
  {
    producto_id: 'p-1',
    nombre: 'Joystick Pro cableado',
    sku: 'JOY-1',
    moneda: 'USD',
    central_ars: 29300,
    final_ars: 35453,
    neto_ars: args.p_base === 'central_ajuste' ? Math.round((29300 * (1 + args.p_ajuste_pct / 100)) / 10) * 10 : 29300,
  },
  { producto_id: 'p-2', nombre: 'Cable USB', sku: 'CAB-1', moneda: 'USD', central_ars: null, neto_ars: null },
]

const abrir = (ruta = '/empresas/edit/e-2/precios') =>
  render(
    <MemoryRouter initialEntries={[ruta]}>
      <Routes>
        <Route path="/empresas/edit/:id/precios" element={<EmpresaPrecios />} />
      </Routes>
    </MemoryRouter>,
  )

const sinRegla = { data: null, error: null }
const conRegla = (base: string, ajuste: number, updated_at = '2026-10-22T10:00:00.000Z') => ({ data: { base, ajuste_pct: ajuste, updated_at }, error: null })

describe('EmpresaPrecios', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.nivel.mockReturnValue('edicion')
    mocks.estadoCotizacion.mockReturnValue({ estado: { alcance: 'sistema', vigente: { valor: 1465, cargadaEn: '2026-09-25T15:00:00Z', cargadaPor: null } }, cargando: false, hayError: false, recargar: vi.fn() })
    mocks.empresa.mockImplementation((id: string) => Promise.resolve({ data: empresas[id] ?? null, error: null }))
    mocks.regla.mockResolvedValue(sinRegla)
    mocks.rpc.mockImplementation((nombre: string, args: { p_empresa: string; p_base: string; p_ajuste_pct: number }) =>
      nombre === 'previsualizar_precios_empresa'
        ? Promise.resolve({ data: filasPara(args), error: null })
        : nombre === 'previsualizar_margen_minimo_regla'
          ? Promise.resolve({ data: 0, error: null })
          : Promise.resolve({ data: { base: args.p_base, ajuste_pct: args.p_ajuste_pct, updated_at: '2026-10-22T11:00:00.000Z' }, error: null }),
    )
  })

  it('muestra los bloques del prototipo con la empresa sin regla como «Igual al central»', async () => {
    abrir()
    expect(await screen.findByRole('heading', { name: 'Precio de venta de Mundo JC' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Igual al central' })).toHaveAttribute('aria-pressed', 'true')
    expect(screen.getByRole('button', { name: 'Central con ajuste' })).toHaveAttribute('aria-pressed', 'false')
    expect(screen.queryByLabelText('Ajuste sobre el precio central')).not.toBeInTheDocument()
    expect(screen.getByLabelText('Redondeo')).toHaveValue('Al $ 10 más cercano')
    expect(screen.getByLabelText('Redondeo')).toBeDisabled()
    expect(screen.getByLabelText('Moneda de la tienda')).toHaveValue('ARS · Peso argentino')
    expect(screen.getByLabelText('Cotización que usa')).toHaveValue('La general del sistema')
    expect(screen.getByText(/Dólar vigente \$ 1\.465/)).toBeInTheDocument()
    expect(screen.getByRole('tab', { name: 'Precios y moneda' })).toHaveAttribute('aria-selected', 'true')
    expect(screen.getByRole('link', { name: 'Cambiar a San Javucho ↔' })).toHaveAttribute('href', '/empresas/edit/e-1/precios')
    expect(screen.queryByRole('link', { name: /Cambiar a Mundo JC/ })).not.toBeInTheDocument()
  })

  it('con alcance «una por empresa» muestra «La de <Empresa>», su dólar vigente y enlaza a Cotización (FR-010)', async () => {
    mocks.estadoCotizacion.mockReturnValue({
      estado: { alcance: 'empresa', vigente: { valor: 1500, cargadaEn: '2026-09-26T15:00:00Z', cargadaPor: 'Javier' } },
      cargando: false, hayError: false, recargar: vi.fn(),
    })
    abrir()
    expect(await screen.findByLabelText('Cotización que usa')).toHaveValue('La de Mundo JC')
    expect(screen.getByText(/Dólar vigente \$ 1\.500/)).toBeInTheDocument()
    expect(mocks.estadoCotizacion).toHaveBeenCalledWith('e-2', true)
    expect(screen.getByRole('link', { name: 'Cotización →' })).toHaveAttribute('href', '/cotizacion')
  })

  it('el dólar vigente se muestra con los 4 decimales que guarda la base, sin truncarlos', async () => {
    mocks.estadoCotizacion.mockReturnValue({
      estado: { alcance: 'empresa', vigente: { valor: 1465.1234, cargadaEn: '2026-09-26T15:00:00Z', cargadaPor: null } },
      cargando: false, hayError: false, recargar: vi.fn(),
    })
    abrir()
    expect(await screen.findByText(/Dólar vigente \$ 1\.465,1234/)).toBeInTheDocument()
  })

  it('sin acceso a la cotización no la pide y «Cotización →» queda deshabilitado (FR-010)', async () => {
    mocks.nivel.mockReturnValue('ninguno')
    abrir()
    expect(await screen.findByLabelText('Cotización que usa')).toHaveValue('La general del sistema')
    expect(mocks.estadoCotizacion).toHaveBeenCalledWith('e-2', false)
    expect(screen.getByRole('button', { name: 'Cotización →' })).toBeDisabled()
  })

  it('«Así quedan los precios» lee el servidor y marca «sin precio» si falta la cotización', async () => {
    abrir()
    const tabla = await screen.findByRole('table', { name: 'Así quedan los precios' })
    expect(await within(tabla).findByText('Joystick Pro cableado')).toBeInTheDocument()
    expect(within(tabla).getByText('Mundo JC · Sin IVA')).toBeInTheDocument()
    expect(within(tabla).getAllByText('$ 29.300')).toHaveLength(2)
    expect(within(tabla).getAllByLabelText('Sin precio: falta cargar la cotización')).toHaveLength(2)
  })

  it('la vista previa sigue el ajuste sin guardar y guardar manda la regla con el updated_at leído', async () => {
    mocks.regla.mockResolvedValue(conRegla('central', 0))
    abrir()
    fireEvent.click(await screen.findByRole('button', { name: 'Central con ajuste' }))
    fireEvent.change(screen.getByLabelText('Ajuste sobre el precio central'), { target: { value: '8' } })
    expect(mocks.setWarnWhen).toHaveBeenLastCalledWith(true)

    await waitFor(() =>
      expect(mocks.rpc).toHaveBeenCalledWith('previsualizar_precios_empresa', { p_empresa: 'e-2', p_base: 'central_ajuste', p_ajuste_pct: 8 }),
    )
    expect(await screen.findByText('$ 31.640')).toBeInTheDocument()
    expect(mocks.rpc).not.toHaveBeenCalledWith('guardar_regla_precio_empresa', expect.anything())

    fireEvent.click(screen.getByRole('button', { name: 'Guardar' }))
    expect(await screen.findByText('Precios de la empresa guardados')).toBeInTheDocument()
    expect(mocks.rpc).toHaveBeenCalledWith('guardar_regla_precio_empresa', {
      p_empresa: 'e-2',
      p_base: 'central_ajuste',
      p_ajuste_pct: 8,
      p_updated_at: '2026-10-22T10:00:00.000Z',
      p_mostrar_con_iva: false,
      p_margen_minimo: null,
      p_cambiar_margen_minimo: true,
      p_confirmo_bajo_minimo: false,
    })
    await waitFor(() => expect(mocks.setWarnWhen).toHaveBeenLastCalledWith(false))
  })

  it('«Con IVA incluido» muestra el ejemplo del servidor, rotula la columna y se guarda', async () => {
    mocks.regla.mockResolvedValue(conRegla('central', 0))
    abrir()
    const interruptor = await screen.findByRole('button', { name: 'Con IVA incluido' })
    expect(screen.getByRole('button', { name: 'Sin IVA' })).toHaveAttribute('aria-pressed', 'true')
    fireEvent.click(interruptor)
    expect(interruptor).toHaveAttribute('aria-pressed', 'true')
    expect(await screen.findByText(/Joystick Pro cableado se vería a \$ 35\.453 en lugar de \$ 29\.300/)).toBeInTheDocument()
    const tabla = await screen.findByRole('table', { name: 'Así quedan los precios' })
    expect(await within(tabla).findByText('Mundo JC · Con IVA incluido')).toBeInTheDocument()
    expect(within(tabla).getByText('$ 35.453')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Guardar' }))
    await waitFor(() =>
      expect(mocks.rpc).toHaveBeenCalledWith('guardar_regla_precio_empresa', expect.objectContaining({ p_mostrar_con_iva: true })),
    )
  })

  it('acepta coma decimal y signo menos tipográfico', async () => {
    abrir()
    fireEvent.click(await screen.findByRole('button', { name: 'Central con ajuste' }))
    fireEvent.change(screen.getByLabelText('Ajuste sobre el precio central'), { target: { value: '−2,5' } })
    fireEvent.click(screen.getByRole('button', { name: 'Guardar' }))
    await waitFor(() =>
      expect(mocks.rpc).toHaveBeenCalledWith('guardar_regla_precio_empresa', expect.objectContaining({ p_ajuste_pct: -2.5, p_updated_at: null })),
    )
  })

  it('un ajuste fuera de rango se rechaza en el campo sin llamar al servidor', async () => {
    abrir()
    fireEvent.click(await screen.findByRole('button', { name: 'Central con ajuste' }))
    fireEvent.change(screen.getByLabelText('Ajuste sobre el precio central'), { target: { value: '-100' } })
    fireEvent.click(screen.getByRole('button', { name: 'Guardar' }))

    expect(await screen.findByText('El ajuste debe ser mayor a −100 %.')).toBeInTheDocument()
    expect(screen.getByLabelText('Ajuste sobre el precio central')).toBeInvalid()
    expect(mocks.rpc).not.toHaveBeenCalledWith('guardar_regla_precio_empresa', expect.anything())
    expect(screen.getByText('Corregí el ajuste')).toBeInTheDocument()
  })

  it.each(['40001', 'PT412'])('un conflicto de edición (%s) avisa con claridad y ofrece recargar', async (codigo) => {
    mocks.regla.mockResolvedValue(conRegla('central', 0))
    mocks.rpc.mockImplementation((nombre: string, args: { p_empresa: string; p_base: string; p_ajuste_pct: number }) =>
      nombre === 'previsualizar_precios_empresa'
        ? Promise.resolve({ data: filasPara(args), error: null })
        : Promise.resolve({ data: null, error: { code: codigo, message: 'raw' } }),
    )
    vi.spyOn(console, 'error').mockImplementation(() => {})
    abrir()
    fireEvent.click(await screen.findByRole('button', { name: 'Central con ajuste' }))
    fireEvent.change(screen.getByLabelText('Ajuste sobre el precio central'), { target: { value: '5' } })
    fireEvent.click(screen.getByRole('button', { name: 'Guardar' }))

    expect(await screen.findByText(/Otra persona modificó los precios de esta empresa/)).toBeInTheDocument()
    expect(screen.queryByText('raw')).not.toBeInTheDocument()
    mocks.regla.mockResolvedValue(conRegla('central_ajuste', 3, '2026-10-22T12:00:00.000Z'))
    fireEvent.click(screen.getByRole('button', { name: 'Recargar' }))
    expect(await screen.findByLabelText('Ajuste sobre el precio central')).toHaveValue('3')
  })

  it('sin permiso de edición la regla es de solo lectura y no hay Guardar', async () => {
    mocks.nivel.mockReturnValue('lectura')
    mocks.regla.mockResolvedValue(conRegla('central_ajuste', 8))
    abrir()
    expect(await screen.findByText('Solo lectura')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Guardar' })).not.toBeInTheDocument()
    expect(screen.getByLabelText('Ajuste sobre el precio central')).toBeDisabled()
    expect(screen.getByLabelText('Ajuste sobre el precio central')).toHaveValue('8')
    expect(screen.getByRole('button', { name: 'Igual al central' })).toBeDisabled()
  })

  it('abrir otra empresa no arrastra la regla, el aviso ni los precios de la anterior', async () => {
    mocks.regla.mockImplementation((id: string) =>
      Promise.resolve(id === 'e-2' ? conRegla('central_ajuste', 8) : conRegla('central_ajuste', -5, '2026-10-22T09:00:00.000Z')),
    )
    abrir()
    expect(await screen.findByLabelText('Ajuste sobre el precio central')).toHaveValue('8')
    fireEvent.click(screen.getByRole('button', { name: 'Guardar' }))
    expect(await screen.findByText('Precios de la empresa guardados')).toBeInTheDocument()

    fireEvent.click(screen.getByRole('link', { name: 'Cambiar a San Javucho ↔' }))

    expect(await screen.findByRole('heading', { name: 'Precio de venta de San Javucho' })).toBeInTheDocument()
    expect(screen.getByLabelText('Ajuste sobre el precio central')).toHaveValue('-5')
    expect(screen.queryByText('Precios de la empresa guardados')).not.toBeInTheDocument()
    expect(mocks.regla).toHaveBeenCalledWith('e-1')
    await waitFor(() =>
      expect(mocks.rpc).toHaveBeenCalledWith('previsualizar_precios_empresa', { p_empresa: 'e-1', p_base: 'central_ajuste', p_ajuste_pct: -5 }),
    )
    // Los precios de la tabla son los de la empresa nueva, no los de Mundo JC (+8 %).
    expect(await screen.findByText('$ 27.840')).toBeInTheDocument()
    expect(screen.queryByText('$ 31.640')).not.toBeInTheDocument()
  })

  // Vista previa con un producto de precio propio (valor fijo) y otro que sigue la regla (F-PRE-09, FR-024).
  const filasConPropio = (args: { p_empresa: string; p_base: string; p_ajuste_pct: number }) => {
    const sigueRegla = args.p_base === 'central_ajuste' ? Math.round((10000 * (1 + args.p_ajuste_pct / 100)) / 10) * 10 : 10000
    return [
      { producto_id: 'p-1', nombre: 'Joystick Pro cableado', sku: 'JOY-1', moneda: 'ARS', central_ars: 29300, neto_ars: 25000, final_ars: 25000, precio_propio: args.p_empresa === 'e-2' },
      { producto_id: 'p-2', nombre: 'Cable USB', sku: 'CAB-1', moneda: 'ARS', central_ars: 10000, neto_ars: sigueRegla, final_ars: sigueRegla, precio_propio: false },
    ]
  }
  const conPrecioPropio = () =>
    mocks.rpc.mockImplementation((nombre: string, args: { p_empresa: string; p_base: string; p_ajuste_pct: number }) =>
      nombre === 'previsualizar_precios_empresa'
        ? Promise.resolve({ data: filasConPropio(args), error: null })
        : Promise.resolve({ data: { base: args.p_base, ajuste_pct: args.p_ajuste_pct, updated_at: '2026-10-22T11:00:00.000Z' }, error: null }),
    )
  const marcaDe = (tabla: HTMLElement, producto: string) => within(within(tabla).getByText(producto).closest('tr') as HTMLElement)

  it('marca los productos con precio propio y su valor no se mueve al cambiar el ajuste; nada se guarda (CA-PRE-09-1, FR-024)', async () => {
    conPrecioPropio()
    mocks.regla.mockResolvedValue(conRegla('central', 0))
    abrir()
    const tabla = await screen.findByRole('table', { name: 'Así quedan los precios' })
    await within(tabla).findByText('Joystick Pro cableado')
    expect(marcaDe(tabla, 'Joystick Pro cableado').getByText('Precio propio')).toBeInTheDocument()
    expect(marcaDe(tabla, 'Cable USB').getByText('Central')).toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: 'Central con ajuste' }))
    fireEvent.change(screen.getByLabelText('Ajuste sobre el precio central'), { target: { value: '15' } })

    await waitFor(() =>
      expect(mocks.rpc).toHaveBeenCalledWith('previsualizar_precios_empresa', { p_empresa: 'e-2', p_base: 'central_ajuste', p_ajuste_pct: 15 }),
    )
    // La fila sin precio propio se movió y quedó «Ajustado»; la del precio propio conserva su valor y su marca.
    await waitFor(() => expect(marcaDe(tabla, 'Cable USB').getByText('Ajustado')).toBeInTheDocument())
    expect(marcaDe(tabla, 'Cable USB').getByText('$ 11.500')).toBeInTheDocument()
    expect(marcaDe(tabla, 'Joystick Pro cableado').getByText('Precio propio')).toBeInTheDocument()
    expect(marcaDe(tabla, 'Joystick Pro cableado').getByText('$ 25.000')).toBeInTheDocument()
    // La regla guardada no cambia hasta pulsar «Guardar».
    expect(mocks.rpc).not.toHaveBeenCalledWith('guardar_regla_precio_empresa', expect.anything())
  })

  it('explica que el precio propio ignora el ajuste y muestra los cuatro pasos de «Cómo se calcula» (FR-025)', async () => {
    conPrecioPropio()
    abrir()
    await screen.findByRole('table', { name: 'Así quedan los precios' })
    // La nota vive junto a la regla (prototipo) y aparece una sola vez.
    expect(screen.getAllByText(/ignoran el ajuste/)).toHaveLength(1)

    const bloque = screen.getByRole('region', { name: 'Cómo se calcula' })
    const pasos = within(bloque).getAllByRole('listitem')
    expect(pasos).toHaveLength(4)
    expect(pasos[1]).toHaveTextContent('Ajuste de Mundo JC, si lo tiene.')
    expect(pasos[2]).toHaveTextContent('Precio propio del producto en esta empresa, si existe: reemplaza al calculado.')
  })

  it('al abrir otra empresa se reinician regla, simulación y marcas: no arrastra el precio propio de la anterior (FR-026, SC-011)', async () => {
    conPrecioPropio()
    mocks.regla.mockImplementation((id: string) => Promise.resolve(id === 'e-2' ? conRegla('central', 0) : conRegla('central_ajuste', -5)))
    abrir()
    const tabla = await screen.findByRole('table', { name: 'Así quedan los precios' })
    await within(tabla).findByText('Joystick Pro cableado')
    expect(marcaDe(tabla, 'Joystick Pro cableado').getByText('Precio propio')).toBeInTheDocument()

    fireEvent.click(screen.getByRole('link', { name: 'Cambiar a San Javucho ↔' }))

    expect(await screen.findByRole('heading', { name: 'Precio de venta de San Javucho' })).toBeInTheDocument()
    expect(screen.getByLabelText('Ajuste sobre el precio central')).toHaveValue('-5')
    // San Javucho no tiene precio propio: el mismo producto vuelve a seguir la regla (ajustada −5 %).
    const nueva = await screen.findByRole('table', { name: 'Así quedan los precios' })
    await waitFor(() => expect(marcaDe(nueva, 'Joystick Pro cableado').getByText('Ajustado')).toBeInTheDocument())
    expect(within(nueva).queryByText('Precio propio')).not.toBeInTheDocument()
  })

  it('una respuesta tardía de guardar de la empresa anterior no marca como guardada a la nueva', async () => {
    mocks.regla.mockResolvedValue(conRegla('central', 0))
    let resolver: (valor: unknown) => void = () => {}
    mocks.rpc.mockImplementation((nombre: string, args: { p_empresa: string; p_base: string; p_ajuste_pct: number }) =>
      nombre === 'previsualizar_precios_empresa'
        ? Promise.resolve({ data: filasPara(args), error: null })
        : new Promise((resolve) => { resolver = resolve }),
    )
    abrir()
    fireEvent.click(await screen.findByRole('button', { name: 'Central con ajuste' }))
    fireEvent.change(screen.getByLabelText('Ajuste sobre el precio central'), { target: { value: '8' } })
    fireEvent.click(screen.getByRole('button', { name: 'Guardar' }))

    fireEvent.click(screen.getByRole('link', { name: 'Cambiar a San Javucho ↔' }))
    expect(await screen.findByRole('heading', { name: 'Precio de venta de San Javucho' })).toBeInTheDocument()
    resolver({ data: { base: 'central_ajuste', ajuste_pct: 8, updated_at: '2026-10-22T11:00:00.000Z' }, error: null })

    await waitFor(() => expect(screen.getByRole('button', { name: 'Igual al central' })).toHaveAttribute('aria-pressed', 'true'))
    expect(screen.queryByText('Precios de la empresa guardados')).not.toBeInTheDocument()
    expect(screen.queryByLabelText('Ajuste sobre el precio central')).not.toBeInTheDocument()
  })

  it('si no se puede cargar la regla muestra el error y permite reintentar', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    mocks.regla.mockResolvedValueOnce({ data: null, error: { code: 'XX000', message: 'boom' } })
    abrir()
    expect(await screen.findByText('No pudimos cargar los precios de la empresa.')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Reintentar' }))
    expect(await screen.findByRole('heading', { name: 'Precio de venta de Mundo JC' })).toBeInTheDocument()
  })

  it('una empresa inexistente o ajena se informa sin mostrar precios', async () => {
    abrir('/empresas/edit/e-9/precios')
    expect(await screen.findByText('Empresa no encontrada')).toBeInTheDocument()
    expect(screen.queryByRole('table')).not.toBeInTheDocument()
  })

  describe('margen mínimo de la empresa (F-PRE-31)', () => {
    const conMinimo = (margen: number | string | null, ajuste = 0) => ({ data: { base: 'central', ajuste_pct: ajuste, margen_minimo: margen, updated_at: '2026-10-22T10:00:00.000Z' }, error: null })
    const guardados = () => mocks.rpc.mock.calls.filter(([nombre]) => nombre === 'guardar_regla_precio_empresa')
    const respuesta = (cantidad: number) =>
      mocks.rpc.mockImplementation((nombre: string, args: { p_empresa: string; p_base: string; p_ajuste_pct: number }) =>
        nombre === 'previsualizar_precios_empresa'
          ? Promise.resolve({ data: filasPara(args), error: null })
          : nombre === 'previsualizar_margen_minimo_regla'
            ? Promise.resolve({ data: cantidad, error: null })
            : Promise.resolve({ data: { base: args.p_base, ajuste_pct: args.p_ajuste_pct, margen_minimo: 30, updated_at: '2026-10-22T11:00:00.000Z' }, error: null }),
      )

    it('muestra el campo «Margen mínimo» con su ayuda «sobre el costo» y el valor guardado con coma', async () => {
      mocks.regla.mockResolvedValue(conMinimo('30.5'))
      abrir()
      const campo = await screen.findByLabelText('Margen mínimo')
      expect(campo).toHaveValue('30,5')
      expect(campo).toBeEnabled()
      expect(screen.getByText(/Ganancia mínima sobre el costo, no sobre el precio/)).toBeInTheDocument()
    })

    it('distingue vacío (sin mínimo) de 0 al abrir', async () => {
      mocks.regla.mockResolvedValue(conMinimo(0))
      const cero = abrir()
      expect(await screen.findByLabelText('Margen mínimo')).toHaveValue('0')
      cero.unmount()
      mocks.regla.mockResolvedValue(conMinimo(null))
      abrir()
      expect(await screen.findByLabelText('Margen mínimo')).toHaveValue('')
    })

    it('con el campo vacío la etiqueta queda arriba y «Sin mínimo» se ve', async () => {
      mocks.regla.mockResolvedValue(conMinimo(null))
      abrir()
      const campo = await screen.findByLabelText('Margen mínimo')
      expect(campo).toHaveAttribute('placeholder', 'Sin mínimo')
      expect(screen.getByText('Margen mínimo', { selector: 'label' })).toHaveAttribute('data-shrink', 'true')
    })

    it('guardar manda el mínimo escrito con coma decimal y quedan marcadas las tres banderas', async () => {
      mocks.regla.mockResolvedValue(conMinimo(null))
      abrir()
      fireEvent.change(await screen.findByLabelText('Margen mínimo'), { target: { value: '30,5' } })
      expect(mocks.setWarnWhen).toHaveBeenLastCalledWith(true)
      fireEvent.click(screen.getByRole('button', { name: 'Guardar' }))
      await waitFor(() => expect(guardados()).toHaveLength(1))
      expect(guardados()[0][1]).toMatchObject({ p_margen_minimo: 30.5, p_cambiar_margen_minimo: true, p_confirmo_bajo_minimo: false })
    })

    it('vaciar el mínimo lo quita (nulo) y 0 se guarda como 0', async () => {
      mocks.regla.mockResolvedValue(conMinimo(30))
      abrir()
      const campo = await screen.findByLabelText('Margen mínimo')
      fireEvent.change(campo, { target: { value: '' } })
      fireEvent.click(screen.getByRole('button', { name: 'Guardar' }))
      await waitFor(() => expect(guardados()).toHaveLength(1))
      expect(guardados()[0][1]).toMatchObject({ p_margen_minimo: null, p_cambiar_margen_minimo: true })
      fireEvent.change(campo, { target: { value: '0' } })
      fireEvent.click(screen.getByRole('button', { name: 'Guardar' }))
      await waitFor(() => expect(guardados()).toHaveLength(2))
      expect(guardados()[1][1]).toMatchObject({ p_margen_minimo: 0 })
    })

    it('un mínimo inválido no llama al servidor y deja el mensaje en el campo', async () => {
      mocks.regla.mockResolvedValue(conMinimo(null))
      abrir()
      fireEvent.change(await screen.findByLabelText('Margen mínimo'), { target: { value: '12.345' } })
      fireEvent.click(screen.getByRole('button', { name: 'Guardar' }))
      expect(await screen.findByText('Ingresá un porcentaje de 0 o más.')).toBeInTheDocument()
      expect(guardados()).toHaveLength(0)
    })

    it('sin edición en Empresas el campo se ve deshabilitado y no hay Guardar', async () => {
      mocks.nivel.mockReturnValue('lectura')
      mocks.regla.mockResolvedValue(conMinimo(30))
      abrir()
      const campo = await screen.findByLabelText('Margen mínimo')
      expect(campo).toBeDisabled()
      expect(campo).toHaveValue('30')
      expect(screen.queryByRole('button', { name: 'Guardar' })).not.toBeInTheDocument()
    })

    it('subir el mínimo avisa cuántos productos quedan bajo el mínimo y «Guardar igual» guarda confirmado', async () => {
      respuesta(12)
      mocks.regla.mockResolvedValue(conMinimo(30))
      abrir()
      fireEvent.change(await screen.findByLabelText('Margen mínimo'), { target: { value: '50' } })
      fireEvent.click(screen.getByRole('button', { name: 'Guardar' }))
      expect(await screen.findByRole('dialog', { name: 'Queda bajo el margen mínimo' })).toBeInTheDocument()
      expect(screen.getByText(/12 productos quedan bajo el margen mínimo en Mundo JC/)).toBeInTheDocument()
      expect(mocks.rpc).toHaveBeenCalledWith('previsualizar_margen_minimo_regla', { p_empresa: 'e-2', p_base: 'central', p_ajuste_pct: 0, p_margen_minimo: 50 })
      expect(guardados()).toHaveLength(0)
      fireEvent.click(screen.getByRole('button', { name: 'Guardar igual' }))
      await waitFor(() => expect(guardados()).toHaveLength(1))
      expect(guardados()[0][1]).toMatchObject({ p_margen_minimo: 50, p_confirmo_bajo_minimo: true })
    })

    it('«Volver» no guarda nada y deja lo escrito', async () => {
      respuesta(3)
      mocks.regla.mockResolvedValue(conMinimo(30))
      abrir()
      fireEvent.change(await screen.findByLabelText('Margen mínimo'), { target: { value: '50' } })
      fireEvent.click(screen.getByRole('button', { name: 'Guardar' }))
      fireEvent.click(await screen.findByRole('button', { name: 'Volver' }))
      await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
      expect(guardados()).toHaveLength(0)
      expect(screen.getByLabelText('Margen mínimo')).toHaveValue('50')
      expect(screen.getByRole('button', { name: 'Guardar' })).toBeEnabled()
    })

    it('sin productos bajo el mínimo guarda directo, sin diálogo', async () => {
      respuesta(0)
      mocks.regla.mockResolvedValue(conMinimo(30))
      abrir()
      fireEvent.change(await screen.findByLabelText('Margen mínimo'), { target: { value: '10' } })
      fireEvent.click(screen.getByRole('button', { name: 'Guardar' }))
      await waitFor(() => expect(guardados()).toHaveLength(1))
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
      expect(guardados()[0][1]).toMatchObject({ p_confirmo_bajo_minimo: false })
    })

    it('si lo único que cambia es «Con IVA incluido» no consulta el aviso: el precio neto no cambia', async () => {
      mocks.regla.mockResolvedValue(conMinimo(30))
      abrir()
      fireEvent.click(await screen.findByRole('button', { name: 'Con IVA incluido' }))
      fireEvent.click(screen.getByRole('button', { name: 'Guardar' }))
      await waitFor(() => expect(guardados()).toHaveLength(1))
      expect(mocks.rpc).not.toHaveBeenCalledWith('previsualizar_margen_minimo_regla', expect.anything())
    })

    it('sin permiso de costos (Rentabilidad) no consulta el aviso y guarda sin pantalla extra', async () => {
      respuesta(12)
      mocks.nivel.mockImplementation((seccion: string) => (seccion === 'rentabilidad' ? 'ninguno' : 'edicion'))
      mocks.regla.mockResolvedValue(conMinimo(30))
      abrir()
      fireEvent.change(await screen.findByLabelText('Margen mínimo'), { target: { value: '50' } })
      fireEvent.click(screen.getByRole('button', { name: 'Guardar' }))
      await waitFor(() => expect(guardados()).toHaveLength(1))
      expect(mocks.rpc).not.toHaveBeenCalledWith('previsualizar_margen_minimo_regla', expect.anything())
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    })

    it('un fallo de la consulta de aviso no bloquea el guardado', async () => {
      vi.spyOn(console, 'error').mockImplementation(() => undefined)
      mocks.rpc.mockImplementation((nombre: string, args: { p_empresa: string; p_base: string; p_ajuste_pct: number }) =>
        nombre === 'previsualizar_precios_empresa'
          ? Promise.resolve({ data: filasPara(args), error: null })
          : nombre === 'previsualizar_margen_minimo_regla'
            ? Promise.resolve({ data: null, error: { code: '42501' } })
            : Promise.resolve({ data: { base: args.p_base, ajuste_pct: args.p_ajuste_pct, updated_at: '2026-10-22T11:00:00.000Z' }, error: null }),
      )
      mocks.regla.mockResolvedValue(conMinimo(30))
      abrir()
      fireEvent.change(await screen.findByLabelText('Margen mínimo'), { target: { value: '50' } })
      fireEvent.click(screen.getByRole('button', { name: 'Guardar' }))
      await waitFor(() => expect(guardados()).toHaveLength(1))
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    })

    it('al abrir otra empresa con el aviso abierto se cierra y nunca guarda con los datos de la anterior (Principio VIII)', async () => {
      respuesta(12)
      mocks.regla.mockImplementation((id: string) => Promise.resolve(id === 'e-2' ? conMinimo(30) : conMinimo(null)))
      abrir()
      fireEvent.change(await screen.findByLabelText('Margen mínimo'), { target: { value: '50' } })
      fireEvent.click(screen.getByRole('button', { name: 'Guardar' }))
      expect(await screen.findByRole('dialog', { name: 'Queda bajo el margen mínimo' })).toBeInTheDocument()

      // El diálogo oculta el resto a los lectores de pantalla: se navega al enlace oculto, como lo haría la barra de empresas.
      fireEvent.click(screen.getByRole('link', { name: 'Cambiar a San Javucho ↔', hidden: true }))

      expect(await screen.findByRole('heading', { name: 'Precio de venta de San Javucho' })).toBeInTheDocument()
      await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
      expect(screen.getByLabelText('Margen mínimo')).toHaveValue('')
      expect(guardados()).toHaveLength(0)
    })
  })
})
