import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { avisarCambioEmpresaActiva } from '../../lib/cambioEmpresaActiva'

const mocks = vi.hoisted(() => ({
  rpc: vi.fn(),
  capacidades: { preciosMasivos: true, edicionEnTodasLasTiendas: true, promociones: false, nivelesProductos: {} } as Record<string, unknown>,
}))
vi.mock('../../lib/supabase', () => ({ supabaseClient: { rpc: mocks.rpc } }))
vi.mock('../../hooks/useCapacidadesPrecios', () => ({
  useCapacidadesPrecios: () => ({ capacidades: mocks.capacidades, cargando: false, hayError: false }),
}))
vi.mock('../../hooks/useCategorias', () => ({
  useCategorias: () => ({ categorias: [{ id: 'cat1', nombre: 'Joysticks', padre_id: null }], isLoading: false, isError: false, refetch: vi.fn() }),
}))
vi.mock('../../hooks/useProveedoresBasico', () => ({
  useProveedoresBasico: () => ({ proveedores: [{ id: 'prov1', razon_social: 'Proveedor Blue', activo: true }], cargando: false, hayError: false, recargar: vi.fn() }),
}))

import { SimularCostos } from './SimularCostos'

const fila = (extra: Record<string, unknown>) => ({
  fila: null, producto_id: 'p1', sku: 'S1', nombre: 'Joystick', moneda: 'USD', proveedor_id: 'prov1', proveedor_nombre: 'Proveedor Blue', modo: 'calculado',
  costo_antes: 10, costo_despues: 10.5, lista_antes: 14.5, lista_despues: 15.23, actualizado: '2027-01-01T00:00:00Z', huella: 'h1', error: null,
  no_calculable: null, omitido: null, cambia: true, ...extra,
})

const VISTA = {
  afectados: 2, sin_cambio: 0, con_error: 0, no_calculables: 1, bajo_minimo: null,
  filas: [
    fila({}),
    fila({ producto_id: 'p2', sku: 'S2', nombre: 'Cable a mano', modo: 'mano', moneda: 'ARS', costo_antes: 100, costo_despues: 105, lista_antes: 300, lista_despues: 300, huella: 'h2', actualizado: '2027-01-02T00:00:00Z' }),
    fila({ producto_id: 'p3', sku: 'S3', nombre: 'Sin margen', costo_despues: 10, lista_despues: 20, lista_antes: 20, huella: 'h3', cambia: false, no_calculable: 'Cargá un margen en el producto o en su categoría' }),
  ],
}

function llamadas(nombre: string) {
  return mocks.rpc.mock.calls.filter(([n]) => n === nombre)
}

async function simular(pct = '5') {
  render(<SimularCostos puedeEditar />)
  fireEvent.change(await screen.findByLabelText('Cambio del costo'), { target: { value: pct } })
  fireEvent.click(screen.getByRole('button', { name: 'Simular' }))
}

describe('SimularCostos · simulación y recálculo (F-PRE-20)', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.capacidades = { preciosMasivos: true, edicionEnTodasLasTiendas: true, promociones: false, nivelesProductos: {} }
    mocks.rpc.mockImplementation(async (nombre: string) => {
      if (nombre === 'previsualizar_actualizacion_precios') return { data: VISTA, error: null }
      if (nombre === 'aplicar_actualizacion_precios') return { data: { lote_id: 'l1', aplicados: 2, repetido: false }, error: null }
      return { data: null, error: null }
    })
  })

  it('no simula hasta que el porcentaje es válido', async () => {
    render(<SimularCostos puedeEditar />)
    const boton = await screen.findByRole('button', { name: 'Simular' })
    expect(boton).toBeDisabled()
    fireEvent.change(screen.getByLabelText('Cambio del costo'), { target: { value: 'abc' } })
    expect(boton).toBeDisabled()
    expect(screen.getByText(/Ingresá un número mayor a −100/)).toBeInTheDocument()
    fireEvent.change(screen.getByLabelText('Cambio del costo'), { target: { value: '-100' } })
    expect(boton).toBeDisabled()
    fireEvent.change(screen.getByLabelText('Cambio del costo'), { target: { value: '0' } })
    expect(boton).toBeEnabled()
  })

  it('simula y muestra «Revisar antes de aplicar» con costo, precio y modo de cada producto, sin escribir', async () => {
    await simular('5')
    expect(await screen.findByRole('heading', { name: 'Revisar antes de aplicar' })).toBeInTheDocument()
    expect(llamadas('previsualizar_actualizacion_precios')[0][1]).toEqual({ p_modo: 'costo', p_parametros: { porcentaje: 5 } })
    const tabla = screen.getByRole('table', { name: 'Revisar antes de aplicar' })
    for (const encabezado of ['Producto', 'Proveedor', 'Costo hoy', 'Costo nuevo', 'Precio hoy', 'Precio nuevo', 'Modo']) {
      expect(within(tabla).getByRole('columnheader', { name: encabezado })).toBeInTheDocument()
    }
    expect(within(tabla).getByText('Cable a mano')).toBeInTheDocument()
    expect(within(tabla).getByText('A mano')).toBeInTheDocument()
    expect(within(tabla).getAllByText('Calculado')).toHaveLength(2)
    expect(screen.getByRole('button', { name: 'Aplicar 2 precios' })).toBeEnabled()
    expect(llamadas('aplicar_actualizacion_precios')).toHaveLength(0)
  })

  it('una fila que no se puede calcular lo dice y no impide aplicar las demás', async () => {
    await simular('5')
    expect(await screen.findByText('No se puede calcular: Cargá un margen en el producto o en su categoría')).toBeInTheDocument()
    expect(screen.getByText('1 no se pueden calcular')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Aplicar 2 precios' })).toBeEnabled()
  })

  it('el alcance por proveedor y por categoría se manda como un solo dato, elegido con píldoras', async () => {
    render(<SimularCostos puedeEditar />)
    fireEvent.change(await screen.findByLabelText('Cambio del costo'), { target: { value: '-3,5' } })
    fireEvent.click(screen.getByRole('button', { name: 'Un proveedor' }))
    expect(screen.getByRole('button', { name: 'Simular' })).toBeDisabled()
    fireEvent.mouseDown(screen.getByLabelText('Proveedor'))
    fireEvent.click(await screen.findByRole('option', { name: 'Proveedor Blue' }))
    fireEvent.click(screen.getByRole('button', { name: 'Simular' }))
    await waitFor(() => expect(llamadas('previsualizar_actualizacion_precios')).toHaveLength(1))
    expect(llamadas('previsualizar_actualizacion_precios')[0][1].p_parametros).toEqual({ porcentaje: -3.5, proveedor: 'prov1' })
    fireEvent.click(screen.getByRole('button', { name: 'Una categoría' }))
    fireEvent.mouseDown(screen.getByLabelText('Categoría'))
    fireEvent.click(await screen.findByRole('option', { name: 'Joysticks' }))
    fireEvent.click(screen.getByRole('button', { name: 'Simular' }))
    await waitFor(() => expect(llamadas('previsualizar_actualizacion_precios')).toHaveLength(2))
    expect(llamadas('previsualizar_actualizacion_precios')[1][1].p_parametros).toEqual({ porcentaje: -3.5, categoria: 'cat1' })
  })

  it('con 0 % y todo al día explica que no hay nada para recalcular', async () => {
    mocks.rpc.mockResolvedValueOnce({ data: { afectados: 0, sin_cambio: 0, con_error: 0, no_calculables: 0, bajo_minimo: null, filas: [] }, error: null })
    await simular('0')
    expect(await screen.findByText('Todos los precios calculados están al día.')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Aplicar 0 precios' })).toBeDisabled()
  })

  it('aplicar pide confirmación, manda solo lo que cambia con su huella y avisa el resultado', async () => {
    await simular('5')
    fireEvent.click(await screen.findByRole('button', { name: 'Aplicar 2 precios' }))
    const dialogo = await screen.findByRole('dialog')
    expect(within(dialogo).getByText('¿Aplicar 2 precios?')).toBeInTheDocument()
    expect(llamadas('aplicar_actualizacion_precios')).toHaveLength(0)
    fireEvent.click(within(dialogo).getByRole('button', { name: 'Aplicar' }))
    expect(await screen.findByText('Listo: se aplicaron 2 precios.')).toBeInTheDocument()
    const [, cuerpo] = llamadas('aplicar_actualizacion_precios')[0]
    expect(cuerpo.p_modo).toBe('costo')
    expect(cuerpo.p_parametros.ids).toEqual(['p1', 'p2'])
    expect(cuerpo.p_parametros.versiones).toEqual({ p1: { u: '2027-01-01T00:00:00Z', h: 'h1' }, p2: { u: '2027-01-02T00:00:00Z', h: 'h2' } })
    expect(cuerpo.p_clave).toMatch(/^[0-9a-f-]{36}$/)
    expect(screen.queryByRole('heading', { name: 'Revisar antes de aplicar' })).not.toBeInTheDocument()
  })

  it('cancelar la confirmación no escribe nada', async () => {
    await simular('5')
    fireEvent.click(await screen.findByRole('button', { name: 'Aplicar 2 precios' }))
    fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Cancelar' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    expect(llamadas('aplicar_actualizacion_precios')).toHaveLength(0)
  })

  it('si un producto cambió desde la vista previa avisa el conflicto y pide simular de nuevo', async () => {
    mocks.rpc.mockImplementation(async (nombre: string) => (nombre === 'aplicar_actualizacion_precios'
      ? { data: null, error: { code: 'PT412', message: 'x' } }
      : { data: VISTA, error: null }))
    await simular('5')
    fireEvent.click(await screen.findByRole('button', { name: 'Aplicar 2 precios' }))
    fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Aplicar' }))
    expect(await screen.findByText(/Un producto cambió desde la vista previa/)).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /^Aplicar \d/ })).not.toBeInTheDocument()
  })

  it('el tope de productos se informa y no deja aplicar', async () => {
    mocks.rpc.mockResolvedValueOnce({ data: null, error: { code: '54000', message: 'La actualización admite hasta 1.500 productos por vez; acotá el alcance' } })
    await simular('5')
    expect(await screen.findByText(/hasta 1.500 productos por vez/)).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /^Aplicar \d/ })).not.toBeInTheDocument()
  })

  it('con Rentabilidad solo en lectura se puede simular pero no aplicar', async () => {
    render(<SimularCostos puedeEditar={false} />)
    fireEvent.change(await screen.findByLabelText('Cambio del costo'), { target: { value: '5' } })
    fireEvent.click(screen.getByRole('button', { name: 'Simular' }))
    expect(await screen.findByRole('button', { name: 'Aplicar 2 precios' })).toBeDisabled()
    expect(screen.getByText(/podés simular, pero no aplicar/)).toBeInTheDocument()
  })

  it('con la bandera apagada o sin permiso en todas las tiendas ve el mismo bloqueo de «Actualizar precios»', async () => {
    mocks.capacidades = { ...mocks.capacidades, preciosMasivos: false }
    const { unmount } = render(<SimularCostos puedeEditar />)
    expect(await screen.findByText(/actualización masiva de precios está desactivada/)).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Simular' })).not.toBeInTheDocument()
    unmount()
    mocks.capacidades = { ...mocks.capacidades, preciosMasivos: true, edicionEnTodasLasTiendas: false }
    render(<SimularCostos puedeEditar />)
    expect(await screen.findByText(/permiso de edición de productos en todas las tiendas/)).toBeInTheDocument()
  })

  it('al cambiar de empresa activa se cierra el diálogo con aviso y no se aplica nada con los datos anteriores', async () => {
    await simular('5')
    fireEvent.click(await screen.findByRole('button', { name: 'Aplicar 2 precios' }))
    expect(await screen.findByRole('dialog')).toBeInTheDocument()
    act(() => avisarCambioEmpresaActiva())
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    expect(screen.getByText(/Cambiaste de empresa: descartamos la simulación/)).toBeInTheDocument()
    expect(screen.queryByRole('heading', { name: 'Revisar antes de aplicar' })).not.toBeInTheDocument()
    expect(llamadas('aplicar_actualizacion_precios')).toHaveLength(0)
  })

  it('una simulación que vuelve después de cambiar de empresa se ignora', async () => {
    let resolver: (valor: unknown) => void = () => undefined
    mocks.rpc.mockImplementationOnce(() => new Promise((r) => { resolver = r }))
    await simular('5')
    act(() => avisarCambioEmpresaActiva())
    await act(async () => { resolver({ data: VISTA, error: null }) })
    expect(screen.queryByRole('heading', { name: 'Revisar antes de aplicar' })).not.toBeInTheDocument()
  })

  it('ante un corte de red conserva la vista previa y reintenta con la MISMA clave, sin duplicar el cambio', async () => {
    let intentos = 0
    mocks.rpc.mockImplementation(async (nombre: string) => {
      if (nombre === 'previsualizar_actualizacion_precios') return { data: VISTA, error: null }
      intentos += 1
      return intentos === 1 ? { data: null, error: { message: 'Failed to fetch' } } : { data: { lote_id: 'l1', aplicados: 2, repetido: true }, error: null }
    })
    await simular('5')
    fireEvent.click(await screen.findByRole('button', { name: 'Aplicar 2 precios' }))
    fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Aplicar' }))
    await waitFor(() => expect(llamadas('aplicar_actualizacion_precios')).toHaveLength(1))
    expect(await screen.findByRole('heading', { name: 'Revisar antes de aplicar' })).toBeInTheDocument()
    fireEvent.click(await screen.findByRole('button', { name: 'Aplicar 2 precios' }))
    fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Aplicar' }))
    expect(await screen.findByText('Listo: se aplicaron 2 precios.')).toBeInTheDocument()
    const [primera, segunda] = llamadas('aplicar_actualizacion_precios')
    expect(segunda[1].p_clave).toBe(primera[1].p_clave)
    expect(llamadas('previsualizar_actualizacion_precios')).toHaveLength(1)
  })

  it('cambiar «A quién» o el porcentaje mientras simula descarta esa respuesta: no se muestra lo que no se pidió', async () => {
    let resolver: (valor: unknown) => void = () => undefined
    mocks.rpc.mockImplementationOnce(() => new Promise((r) => { resolver = r }))
    await simular('5')
    fireEvent.change(screen.getByLabelText('Cambio del costo'), { target: { value: '7' } })
    await act(async () => { resolver({ data: VISTA, error: null }) })
    expect(screen.queryByRole('heading', { name: 'Revisar antes de aplicar' })).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Simular' })).toBeEnabled()
  })

  it('avisa cuántos quedan bajo el margen mínimo, lo repite al confirmar y lo declara al aplicar sin bloquear', async () => {
    mocks.rpc.mockImplementation(async (nombre: string) => (nombre === 'previsualizar_actualizacion_precios'
      ? { data: { ...VISTA, bajo_minimo: 2 }, error: null }
      : { data: { lote_id: 'l1', aplicados: 2, repetido: false }, error: null }))
    await simular('-20')
    expect(await screen.findByText('2 quedan bajo el margen mínimo')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Aplicar 2 precios' }))
    const dialogo = await screen.findByRole('dialog')
    expect(within(dialogo).getByText(/Quedan 2 productos bajo el margen mínimo\. Se aplica igual/)).toBeInTheDocument()
    fireEvent.click(within(dialogo).getByRole('button', { name: 'Aplicar' }))
    expect(await screen.findByText('Listo: se aplicaron 2 precios.')).toBeInTheDocument()
    expect(llamadas('aplicar_actualizacion_precios')[0][1].p_confirmo_bajo_minimo).toBe(true)
  })

  it('sin productos bajo el mínimo no manda la confirmación', async () => {
    await simular('5')
    fireEvent.click(await screen.findByRole('button', { name: 'Aplicar 2 precios' }))
    fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Aplicar' }))
    await screen.findByText('Listo: se aplicaron 2 precios.')
    expect(llamadas('aplicar_actualizacion_precios')[0][1].p_confirmo_bajo_minimo).toBe(false)
  })

  it('dibuja la revisión por tandas con contador y «Cargar más» accesible', async () => {
    const filas = Array.from({ length: 60 }, (_, i) => fila({ producto_id: `p${i}`, sku: `S${i}`, nombre: `Producto ${i}`, huella: `h${i}` }))
    mocks.rpc.mockImplementation(async (nombre: string) => (nombre === 'previsualizar_actualizacion_precios'
      ? { data: { ...VISTA, afectados: 60, no_calculables: 0, filas }, error: null }
      : { data: null, error: null }))
    await simular('5')
    expect(await screen.findByText('Mostrando 25 de 60')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: /Cargar más/ }))
    expect(await screen.findByText('Mostrando 50 de 60')).toBeInTheDocument()
  })

  describe('aplicar en tandas de hasta 200', () => {
    const muchas = (n: number) => Array.from({ length: n }, (_, i) => fila({ producto_id: `p${i}`, sku: `S${i}`, nombre: `Producto ${i}`, huella: `h${i}` }))
    const vistaDe = (n: number) => ({ ...VISTA, afectados: n, no_calculables: 0, filas: muchas(n) })
    const aplicarTodo = async () => {
      fireEvent.click(await screen.findByRole('button', { name: /^Aplicar \d/ }))
      fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Aplicar' }))
    }

    it('aplica 500 productos en 3 tandas de 200 con claves derivadas y suma el resultado', async () => {
      mocks.rpc.mockImplementation(async (nombre: string, cuerpo: { p_parametros: { ids?: string[] } }) => (nombre === 'previsualizar_actualizacion_precios'
        ? { data: vistaDe(500), error: null }
        : { data: { lote_id: 'l', aplicados: cuerpo.p_parametros.ids?.length ?? 0, repetido: false }, error: null }))
      await simular('5')
      fireEvent.click(await screen.findByRole('button', { name: 'Aplicar 500 precios' }))
      expect(within(await screen.findByRole('dialog')).getByText(/Se aplica en 3 tandas de hasta 200 productos/)).toBeInTheDocument()
      fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Aplicar' }))
      expect(await screen.findByText('Listo: se aplicaron 500 precios.')).toBeInTheDocument()
      const llamadasAplicar = llamadas('aplicar_actualizacion_precios')
      expect(llamadasAplicar.map(([, c]) => c.p_parametros.ids.length)).toEqual([200, 200, 100])
      expect(new Set(llamadasAplicar.map(([, c]) => c.p_clave)).size).toBe(3)
      expect(Object.keys(llamadasAplicar[2][1].p_parametros.versiones)).toHaveLength(100)
    })

    it('si una tanda falla por la red, reintentar retoma desde esa tanda con su misma clave', async () => {
      let tanda = 0
      mocks.rpc.mockImplementation(async (nombre: string, cuerpo: { p_parametros: { ids?: string[] } }) => {
        if (nombre === 'previsualizar_actualizacion_precios') return { data: vistaDe(700), error: null }
        tanda += 1
        if (tanda === 2) return { data: null, error: { message: 'Failed to fetch' } }
        return { data: { lote_id: 'l', aplicados: cuerpo.p_parametros.ids?.length ?? 0, repetido: false }, error: null }
      })
      await simular('5')
      await aplicarTodo()
      expect(await screen.findByText(/Se aplicaron 200 de 700 productos antes del error: podés reintentar la tanda que falló/)).toBeInTheDocument()
      await aplicarTodo()
      expect(await screen.findByText('Listo: se aplicaron 700 precios.')).toBeInTheDocument()
      const [primera, segunda, reintento] = llamadas('aplicar_actualizacion_precios')
      expect(llamadas('aplicar_actualizacion_precios')).toHaveLength(5)
      expect(reintento[1].p_clave).toBe(segunda[1].p_clave)
      expect(segunda[1].p_clave).not.toBe(primera[1].p_clave)
    })

    it('un conflicto en una tanda frena las siguientes, dice cuántos se aplicaron y pide simular de nuevo', async () => {
      let tanda = 0
      mocks.rpc.mockImplementation(async (nombre: string, cuerpo: { p_parametros: { ids?: string[] } }) => {
        if (nombre === 'previsualizar_actualizacion_precios') return { data: vistaDe(1100), error: null }
        tanda += 1
        if (tanda === 2) return { data: null, error: { code: 'PT412', message: 'x' } }
        return { data: { lote_id: 'l', aplicados: cuerpo.p_parametros.ids?.length ?? 0, repetido: false }, error: null }
      })
      await simular('5')
      await aplicarTodo()
      expect(await screen.findByText(/Se aplicaron 200 de 1100 productos antes del error; el resto no se aplicó/)).toBeInTheDocument()
      expect(llamadas('aplicar_actualizacion_precios')).toHaveLength(2)
      expect(screen.queryByRole('button', { name: /^Aplicar \d/ })).not.toBeInTheDocument()
    })

    it('si cambia la empresa mientras se aplica avisa que la aplicación estaba en curso y no la da por descartada', async () => {
      let liberar: (valor: unknown) => void = () => undefined
      mocks.rpc.mockImplementation((nombre: string) => (nombre === 'previsualizar_actualizacion_precios'
        ? Promise.resolve({ data: VISTA, error: null })
        : new Promise((r) => { liberar = r })))
      await simular('5')
      await aplicarTodo()
      await waitFor(() => expect(llamadas('aplicar_actualizacion_precios')).toHaveLength(1))
      act(() => avisarCambioEmpresaActiva())
      expect(await screen.findByText(/la aplicación estaba en curso y pudo haberse aplicado en parte/)).toBeInTheDocument()
      expect(screen.queryByText(/descartamos la simulación/)).not.toBeInTheDocument()
      await act(async () => { liberar({ data: { lote_id: 'l', aplicados: 2, repetido: false }, error: null }) })
      expect(screen.queryByText(/Listo: se aplicaron/)).not.toBeInTheDocument()
    })
  })
})
