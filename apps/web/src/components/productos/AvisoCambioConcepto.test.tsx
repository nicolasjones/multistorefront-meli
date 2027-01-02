import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { AvisoCambioConcepto } from './AvisoCambioConcepto'
import type { ConceptoEscala, DatosConcepto, FilaImpacto } from '../../lib/conceptosEscala'

const caja: ConceptoEscala = { id: 'c-1', nombre: 'Caja', unidades: 10, descuentoPct: 10, enUso: 123 }
const datos: DatosConcepto = { nombre: 'Caja', unidades: 12, descuentoPct: 12 }

const fila = (n: number, cambio: Partial<FilaImpacto> = {}): FilaImpacto => ({
  productoId: `p-${String(n).padStart(3, '0')}`, sku: `SKU-${n}`, nombre: `Producto ${n}`,
  hoyUnidades: 20 + n, hoyUnidadesPropias: true, hoyDescuento: 30, hoyDescuentoPropio: false,
  quedariaUnidades: 12, quedariaDescuento: 12, ...cambio,
})

function montar(sobrescribir: Partial<Parameters<typeof AvisoCambioConcepto>[0]> = {}) {
  const props = {
    concepto: caja,
    datos,
    escribiendo: false,
    onContar: vi.fn().mockResolvedValue({ usan: 120, propios: 3, actualizadoEn: 't1' }),
    onListar: vi.fn().mockResolvedValue([fila(1), fila(2), fila(3)]),
    onAplicar: vi.fn().mockResolvedValue({ ok: true }),
    onCancelar: vi.fn(),
    onVolver: vi.fn(),
    ...sobrescribir,
  }
  render(<AvisoCambioConcepto {...props} />)
  return props
}

const aplicar = () => fireEvent.click(screen.getByRole('button', { name: 'Aplicar' }))
const esperarConteo = () => waitFor(() => expect(screen.getByRole('button', { name: 'Aplicar' })).toBeEnabled())

describe('AvisoCambioConcepto (F-PRE-28)', () => {
  beforeEach(() => vi.clearAllMocks())

  it('titula con lo que cambia y muestra los conteos y las tres opciones con la primera marcada (CA-PRE-28-3)', async () => {
    const props = montar()
    expect(screen.getByRole('dialog', { name: 'Caja cambia: 10 → 12 unidades y 10 → 12 %' })).toBeInTheDocument()
    await esperarConteo()
    expect(props.onContar).toHaveBeenCalledWith('c-1', datos)
    expect(screen.getByText(/120 productos/)).toBeInTheDocument()
    expect(screen.getByText(/3 productos/)).toBeInTheDocument()
    expect(screen.getByText(/¿Qué hacemos con esos\?/)).toBeInTheDocument()
    expect(screen.getByRole('radio', { name: 'Dejarlos como están' })).toBeChecked()
    expect(screen.getByRole('radio', { name: 'Pasarlos todos al valor general' })).not.toBeChecked()
    expect(screen.getByRole('radio', { name: 'Elegir uno por uno' })).not.toBeChecked()
  })

  it('el título nombra solo el campo que cambia', async () => {
    montar({ datos: { ...datos, descuentoPct: 10 } })
    expect(screen.getByRole('dialog', { name: 'Caja cambia: 10 → 12 unidades' })).toBeInTheDocument()
    await esperarConteo()
  })

  it('«Dejarlos como están» aplica sin ids con la versión leída (CA-PRE-28-1)', async () => {
    const props = montar()
    await esperarConteo()
    aplicar()
    await waitFor(() => expect(props.onAplicar).toHaveBeenCalledWith('dejar', [], 't1'))
    expect(props.onListar).not.toHaveBeenCalled()
  })

  it('«Pasarlos todos al valor general» aplica el modo «todos»', async () => {
    const props = montar()
    await esperarConteo()
    fireEvent.click(screen.getByRole('radio', { name: 'Pasarlos todos al valor general' }))
    aplicar()
    await waitFor(() => expect(props.onAplicar).toHaveBeenCalledWith('todos', [], 't1'))
  })

  it('«Elegir uno por uno» lista los productos con «Hoy (propio)» y «Quedaría» y aplica solo los tildados (CA-PRE-28-2)', async () => {
    const props = montar()
    await esperarConteo()
    fireEvent.click(screen.getByRole('radio', { name: 'Elegir uno por uno' }))
    expect(await screen.findByText('Producto 1')).toBeInTheDocument()
    expect(props.onListar).toHaveBeenCalledWith('c-1', datos, '', null)
    expect(screen.getByText('Hoy (propio)')).toBeInTheDocument()
    expect(screen.getByText('Quedaría')).toBeInTheDocument()
    const filas = screen.getAllByRole('row')
    // Sin tildar: las unidades propias se conservan y el % que usaba el general toma el nuevo.
    expect(within(filas[1]).getByText('21 u. · 30 % (general)')).toBeInTheDocument()
    expect(within(filas[1]).getByText('21 u. · 12 % (general)')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('checkbox', { name: 'Elegir Producto 1' }))
    fireEvent.click(screen.getByRole('checkbox', { name: 'Elegir Producto 3' }))
    expect(screen.getByText('2 tildados para cambiar')).toBeInTheDocument()
    // Tildado: pasa al general nuevo en lo que cambia.
    expect(within(screen.getAllByRole('row')[1]).getByText('12 u. (general) · 12 % (general)')).toBeInTheDocument()
    aplicar()
    await waitFor(() => expect(props.onAplicar).toHaveBeenCalledWith('elegidos', ['p-001', 'p-003'], 't1'))
  })

  it('«Tildar todos» y «Destildar todos» marcan y desmarcan los productos cargados', async () => {
    montar()
    await esperarConteo()
    fireEvent.click(screen.getByRole('radio', { name: 'Elegir uno por uno' }))
    await screen.findByText('Producto 1')
    fireEvent.click(screen.getByRole('button', { name: 'Tildar todos' }))
    expect(screen.getByText('3 tildados para cambiar')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Destildar todos' }))
    expect(screen.getByText('0 tildados para cambiar')).toBeInTheDocument()
  })

  it('el buscador vuelve a pedir la lista desde el principio con el texto', async () => {
    const props = montar()
    await esperarConteo()
    fireEvent.click(screen.getByRole('radio', { name: 'Elegir uno por uno' }))
    await screen.findByText('Producto 1')
    fireEvent.change(screen.getByLabelText('Buscar producto por nombre o código'), { target: { value: 'SKU-2' } })
    await waitFor(() => expect(props.onListar).toHaveBeenCalledWith('c-1', datos, 'SKU-2', null))
  })

  it('la lista carga por tandas: «Cargar más» pide la siguiente después del último id', async () => {
    const tanda = Array.from({ length: 50 }, (_, i) => fila(i + 1))
    const props = montar({ onListar: vi.fn().mockResolvedValueOnce(tanda).mockResolvedValueOnce([fila(51)]) })
    await esperarConteo()
    fireEvent.click(screen.getByRole('radio', { name: 'Elegir uno por uno' }))
    await screen.findByText('Producto 50')
    fireEvent.click(screen.getByRole('button', { name: 'Cargar más' }))
    await waitFor(() => expect(props.onListar).toHaveBeenLastCalledWith('c-1', datos, '', 'p-050'))
    expect(await screen.findByText('Producto 51')).toBeInTheDocument()
  })

  it('el tope de 200 tildados avisa y no deja tildar uno más', async () => {
    const tanda = (desde: number) => Array.from({ length: 50 }, (_, i) => fila(desde + i))
    const onListar = vi.fn()
      .mockResolvedValueOnce(tanda(1)).mockResolvedValueOnce(tanda(51)).mockResolvedValueOnce(tanda(101)).mockResolvedValueOnce(tanda(151))
      .mockResolvedValueOnce([fila(201)])
    montar({ onListar })
    await esperarConteo()
    fireEvent.click(screen.getByRole('radio', { name: 'Elegir uno por uno' }))
    for (const ultimo of ['Producto 50', 'Producto 100', 'Producto 150', 'Producto 200']) {
      await screen.findByText(ultimo)
      if (ultimo !== 'Producto 200') fireEvent.click(screen.getByRole('button', { name: 'Cargar más' }))
    }
    fireEvent.click(screen.getByRole('button', { name: 'Tildar todos' }))
    expect(screen.getByText('200 tildados para cambiar')).toBeInTheDocument()
    expect(screen.getByRole('status')).toHaveTextContent('máximo de 200 productos')
    fireEvent.click(screen.getByRole('button', { name: 'Cargar más' }))
    const extra = await screen.findByRole('checkbox', { name: 'Elegir Producto 201' })
    fireEvent.click(extra)
    expect(extra).not.toBeChecked()
    expect(screen.getByText('200 tildados para cambiar')).toBeInTheDocument()
  })

  it('cancelar no aplica nada (CA-PRE-28-4)', async () => {
    const props = montar()
    await esperarConteo()
    fireEvent.click(screen.getByRole('button', { name: 'Cancelar' }))
    expect(props.onCancelar).toHaveBeenCalled()
    expect(props.onAplicar).not.toHaveBeenCalled()
  })

  it('un error al aplicar se muestra y el aviso sigue abierto', async () => {
    const props = montar({ onAplicar: vi.fn().mockResolvedValue({ ok: false, mensaje: 'El concepto cambió mientras mirabas el aviso: cerralo y tocá «Listo» otra vez.' }) })
    await esperarConteo()
    aplicar()
    expect(await screen.findByRole('alert')).toHaveTextContent('El concepto cambió')
    expect(props.onCancelar).not.toHaveBeenCalled()
  })

  it('sin productos con valores propios no hay opciones y alcanza con aplicar', async () => {
    const props = montar({ onContar: vi.fn().mockResolvedValue({ usan: 5, propios: 0, actualizadoEn: 't2' }) })
    await esperarConteo()
    expect(screen.queryByRole('radio')).not.toBeInTheDocument()
    expect(screen.getByText(/0 productos/)).toBeInTheDocument()
    aplicar()
    await waitFor(() => expect(props.onAplicar).toHaveBeenCalledWith('dejar', [], 't2'))
  })

  it('si no se pudo contar ofrece reintentar y no deja aplicar', async () => {
    const onContar = vi.fn().mockRejectedValueOnce(new Error('x')).mockResolvedValueOnce({ usan: 1, propios: 0, actualizadoEn: 't3' })
    vi.spyOn(console, 'error').mockImplementation(() => undefined)
    montar({ onContar })
    expect(await screen.findByText(/No pudimos calcular a cuántos productos afecta el cambio/)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Aplicar' })).toBeDisabled()
    fireEvent.click(screen.getByRole('button', { name: 'Reintentar' }))
    await esperarConteo()
  })
})
