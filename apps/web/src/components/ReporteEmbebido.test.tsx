import { render, screen, waitFor } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { embedDashboard } from '@superset-ui/embedded-sdk'
import { supabaseClient } from '../lib/supabase'
import { violacionesAxe } from '../test/axe'
import { ReporteEmbebido } from './ReporteEmbebido'

// El SDK real intenta cargar un iframe de verdad — no hay señal en
// mockearlo más allá de confirmar que no se llama cuando la Edge Function
// ya falló (research.md #8, mismo criterio que el resto del repo).
vi.mock('@superset-ui/embedded-sdk', () => ({
  embedDashboard: vi.fn(),
}))

vi.mock('../lib/supabase', () => ({
  supabaseClient: {
    auth: { getSession: vi.fn() },
    functions: { invoke: vi.fn() },
  },
}))

describe('ReporteEmbebido', () => {
  it('muestra el mensaje de no disponibilidad cuando la Edge Function devuelve 503', async () => {
    vi.mocked(supabaseClient.auth.getSession).mockResolvedValue({
      data: { session: { access_token: 'token-de-prueba' } },
      error: null,
    } as never)

    vi.mocked(supabaseClient.functions.invoke).mockResolvedValue({
      data: null,
      error: { message: 'analitica_no_disponible' },
    } as never)

    render(<ReporteEmbebido reporteId="reporte-1" />)

    expect(
      await screen.findByText('Analítica no disponible en este momento.'),
    ).toBeInTheDocument()
  })

  it('con alFallar, avisa el motivo en vez de dibujar su propio aviso: 403 → prohibido', async () => {
    vi.mocked(supabaseClient.auth.getSession).mockResolvedValue({
      data: { session: { access_token: 'token-de-prueba' } },
      error: null,
    } as never)
    vi.mocked(supabaseClient.functions.invoke).mockResolvedValue({
      data: null,
      error: { message: 'forbidden', context: { status: 403 } },
    } as never)
    const alFallar = vi.fn()

    render(<ReporteEmbebido reporteId="reporte-1" alFallar={alFallar} />)

    await waitFor(() => expect(alFallar).toHaveBeenCalledWith('prohibido'))
    expect(screen.queryByText('Analítica no disponible en este momento.')).not.toBeInTheDocument()
  })

  it('FR-009: sin acceso al reporte (403) no monta el tablero ni ofrece descarga propia', async () => {
    vi.mocked(embedDashboard).mockClear()
    vi.mocked(supabaseClient.auth.getSession).mockResolvedValue({
      data: { session: { access_token: 'token-de-prueba' } },
      error: null,
    } as never)
    vi.mocked(supabaseClient.functions.invoke).mockResolvedValue({
      data: null,
      error: { message: 'forbidden', context: { status: 403 } },
    } as never)
    const alFallar = vi.fn()

    render(<ReporteEmbebido reporteId="reporte-1" alFallar={alFallar} />)

    await waitFor(() => expect(alFallar).toHaveBeenCalledWith('prohibido'))
    expect(embedDashboard).not.toHaveBeenCalled()
    expect(screen.queryByRole('link', { name: /descargar|exportar|csv/i })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /descargar|exportar|csv/i })).not.toBeInTheDocument()
  })

  it('con alFallar, una falla de servicio (503) llega como no_disponible', async () => {
    vi.mocked(supabaseClient.auth.getSession).mockResolvedValue({
      data: { session: { access_token: 'token-de-prueba' } },
      error: null,
    } as never)
    vi.mocked(supabaseClient.functions.invoke).mockResolvedValue({
      data: null,
      error: { message: 'analitica_no_disponible', context: { status: 503 } },
    } as never)
    const alFallar = vi.fn()

    render(<ReporteEmbebido reporteId="reporte-1" alFallar={alFallar} />)

    await waitFor(() => expect(alFallar).toHaveBeenCalledWith('no_disponible'))
  })

  it('sin sesión avisa no_disponible y no pide token', async () => {
    vi.mocked(supabaseClient.functions.invoke).mockClear()
    vi.mocked(supabaseClient.auth.getSession).mockResolvedValue({ data: { session: null }, error: null } as never)
    const alFallar = vi.fn()

    render(<ReporteEmbebido reporteId="reporte-1" alFallar={alFallar} />)

    await waitFor(() => expect(alFallar).toHaveBeenCalledWith('no_disponible'))
    expect(supabaseClient.functions.invoke).not.toHaveBeenCalled()
  })

  it('pasa urlParams al embebido (filtro nativo inicial) y sin ellos no manda ninguno', async () => {
    vi.mocked(supabaseClient.auth.getSession).mockResolvedValue({
      data: { session: { access_token: 'token-de-prueba' } },
      error: null,
    } as never)
    vi.mocked(supabaseClient.functions.invoke).mockResolvedValue({
      data: { guest_token: 'g', dashboard_uuid: 'uuid', superset_url: 'http://superset' },
      error: null,
    } as never)
    vi.mocked(embedDashboard).mockResolvedValue(undefined as never)

    const { unmount } = render(<ReporteEmbebido reporteId="reporte-1" urlParams={{ native_filters: '(x:1)' }} />)
    await waitFor(() => expect(embedDashboard).toHaveBeenCalledTimes(1))
    expect(vi.mocked(embedDashboard).mock.calls[0][0].dashboardUiConfig).toEqual({
      hideTitle: true,
      urlParams: { native_filters: '(x:1)' },
    })
    unmount()

    render(<ReporteEmbebido reporteId="reporte-1" />)
    await waitFor(() => expect(embedDashboard).toHaveBeenCalledTimes(2))
    expect(vi.mocked(embedDashboard).mock.calls[1][0].dashboardUiConfig?.urlParams).toBeUndefined()
  })

  it('fetchGuestToken usa el token ya emitido una vez y luego pide uno nuevo en cada renovación', async () => {
    vi.mocked(embedDashboard).mockClear()
    vi.mocked(supabaseClient.auth.getSession).mockResolvedValue({
      data: { session: { access_token: 'token-de-prueba' } },
      error: null,
    } as never)
    const invoke = vi.mocked(supabaseClient.functions.invoke)
    invoke.mockReset()
    invoke
      .mockResolvedValueOnce({ data: { guest_token: 'g1', dashboard_uuid: 'uuid', superset_url: 'http://superset' }, error: null } as never)
      .mockResolvedValueOnce({ data: { guest_token: 'g2', dashboard_uuid: 'uuid', superset_url: 'http://superset' }, error: null } as never)
    vi.mocked(embedDashboard).mockResolvedValue(undefined as never)

    render(<ReporteEmbebido reporteId="reporte-1" />)
    await waitFor(() => expect(embedDashboard).toHaveBeenCalledTimes(1))
    const { fetchGuestToken } = vi.mocked(embedDashboard).mock.calls[0][0]

    expect(await fetchGuestToken()).toBe('g1')
    expect(invoke).toHaveBeenCalledTimes(1)
    expect(await fetchGuestToken()).toBe('g2')
    expect(invoke).toHaveBeenCalledTimes(2)
    expect(invoke).toHaveBeenLastCalledWith('emitir-acceso-reporte', { body: { reporte_id: 'reporte-1' } })
  })

  it('si la renovación del token falla, avisa y no devuelve un token vencido', async () => {
    vi.mocked(embedDashboard).mockClear()
    vi.mocked(supabaseClient.auth.getSession).mockResolvedValue({
      data: { session: { access_token: 'token-de-prueba' } },
      error: null,
    } as never)
    const invoke = vi.mocked(supabaseClient.functions.invoke)
    invoke.mockReset()
    invoke
      .mockResolvedValueOnce({ data: { guest_token: 'g1', dashboard_uuid: 'uuid', superset_url: 'http://superset' }, error: null } as never)
      .mockResolvedValueOnce({ data: null, error: { message: 'forbidden', context: { status: 403 } } } as never)
    vi.mocked(embedDashboard).mockResolvedValue(undefined as never)
    const alFallar = vi.fn()

    render(<ReporteEmbebido reporteId="reporte-1" alFallar={alFallar} />)
    await waitFor(() => expect(embedDashboard).toHaveBeenCalledTimes(1))
    const { fetchGuestToken } = vi.mocked(embedDashboard).mock.calls[0][0]

    await fetchGuestToken()
    await expect(fetchGuestToken()).rejects.toThrow('No se pudo renovar')
    expect(alFallar).toHaveBeenCalledWith('prohibido')
  })

  it('si se desmonta mientras el SDK responde, no deja un intervalo de re-chequeo colgado', async () => {
    vi.mocked(embedDashboard).mockClear()
    vi.mocked(supabaseClient.auth.getSession).mockResolvedValue({
      data: { session: { access_token: 'token-de-prueba' } },
      error: null,
    } as never)
    const invoke = vi.mocked(supabaseClient.functions.invoke)
    invoke.mockReset()
    invoke.mockResolvedValueOnce({ data: { guest_token: 'g1', dashboard_uuid: 'uuid', superset_url: 'http://superset' }, error: null } as never)
    let desmontar: () => void = () => {}
    const getScrollSize = vi.fn(async () => {
      desmontar()
      return { height: 900 }
    })
    vi.mocked(embedDashboard).mockResolvedValue({ getScrollSize } as never)
    const setIntervalEspia = vi.spyOn(globalThis, 'setInterval')

    const { unmount } = render(<ReporteEmbebido reporteId="reporte-1" />)
    desmontar = unmount
    await waitFor(() => expect(getScrollSize).toHaveBeenCalledTimes(1))
    await new Promise((resolver) => setTimeout(resolver, 20))

    // waitFor de Testing Library también usa setInterval: se cuentan solo los de re-chequeo de alto (2 s).
    expect(setIntervalEspia.mock.calls.filter(([, ms]) => ms === 2000)).toHaveLength(0)
    setIntervalEspia.mockRestore()
  })

  it('con anchoMinimo, el tablero queda en un recuadro con desplazamiento horizontal propio y foco de teclado', async () => {
    vi.mocked(supabaseClient.auth.getSession).mockResolvedValue({ data: { session: null }, error: null } as never)
    const { container } = render(<ReporteEmbebido reporteId="reporte-1" anchoMinimo={960} etiqueta="Tablero de prueba" alFallar={() => {}} />)

    const recuadro = screen.getByRole('region', { name: 'Tablero de prueba' })
    expect(recuadro).toHaveAttribute('tabindex', '0')
    const estilo = getComputedStyle(recuadro)
    expect(estilo.overflowX).toBe('auto')
    expect(estilo.minWidth).toBe('0px')
    expect(getComputedStyle(recuadro.firstElementChild as Element).minWidth).toBe('960px')
    expect(await violacionesAxe(container)).toEqual([])
  })

  it('sin anchoMinimo no agrega recuadro (Analítica sigue igual)', () => {
    vi.mocked(supabaseClient.auth.getSession).mockResolvedValue({ data: { session: null }, error: null } as never)
    render(<ReporteEmbebido reporteId="reporte-1" alFallar={() => {}} />)
    expect(screen.queryByRole('region')).not.toBeInTheDocument()
  })
})
